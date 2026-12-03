// Does the app actually draw?
//
// The unit suite can be entirely green while the page renders nothing. That is
// not hypothetical — it is exactly what shipped on 2026-09-08: a syntax error in
// app.js meant the browser ran none of it, #app stayed empty, and every test
// still passed because no test has ever loaded a page.
//
// So this boots the real app in a real browser and asserts it puts something on
// screen. It is the only check that can fail for the reason that outage
// happened.
//
// Deliberately no dependencies: it drives headless Chrome over the DevTools
// protocol with Node's built-in WebSocket. Run it with `npm run smoke`.

import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PORT = Number(process.env.SMOKE_PORT ?? 4188);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const DEBUG_PORT = Number(process.env.SMOKE_DEBUG_PORT ?? 9444);

// --- finding a browser -----------------------------------------------------

function findChrome() {
  // Absolute paths are checked by existence, never by running them: on Windows
  // `chrome.exe --version` opens a browser process that never exits, which hung
  // this script for as long as it was allowed to run. Only names that have to be
  // resolved through PATH get probed, and then with a timeout.
  const cacheRoots = [
    process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, "ms-playwright") : null,
    process.env.HOME ? join(process.env.HOME, ".cache", "ms-playwright") : null
  ].filter((dir) => dir && existsSync(dir));

  // The headless shell first: it is built for exactly this and starts faster.
  const relativePaths = [
    "chrome-headless-shell-win64/chrome-headless-shell.exe",
    "chrome-headless-shell-linux64/chrome-headless-shell",
    "chrome-win64/chrome.exe",
    "chrome-linux/chrome",
    "chrome-mac/Chromium.app/Contents/MacOS/Chromium"
  ];

  const cached = [];
  for (const root of cacheRoots) {
    for (const entry of readdirSync(root).sort().reverse()) {
      if (!entry.startsWith("chromium")) continue;
      for (const relative of relativePaths) {
        const candidate = join(root, entry, relative);
        if (existsSync(candidate)) cached.push(candidate);
      }
    }
  }

  for (const path of [process.env.CHROME_PATH, process.env.PUPPETEER_EXECUTABLE_PATH, ...cached]) {
    if (path && existsSync(path)) return path;
  }

  // CI runners have one of these on PATH.
  for (const name of ["google-chrome-stable", "google-chrome", "chromium-browser", "chromium"]) {
    const probe = spawnSync(name, ["--version"], { stdio: "ignore", timeout: 5000 });
    if (!probe.error && probe.status === 0) return name;
  }
  return null;
}

// --- the smallest CDP client that does the job -----------------------------

async function connect(browser) {
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      const response = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`);
      const page = (await response.json()).find((target) => target.type === "page");
      if (page?.webSocketDebuggerUrl) {
        const socket = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((resolve, reject) => {
          socket.addEventListener("open", resolve, { once: true });
          socket.addEventListener("error", reject, { once: true });
        });
        return socket;
      }
    } catch { /* not listening yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  browser.kill("SIGKILL");
  throw new Error("headless Chrome never opened its debugging port");
}

// --- the checks ------------------------------------------------------------

const failures = [];
const passes = [];

function check(description, condition, detail = "") {
  if (condition) passes.push(description);
  else failures.push(description + (detail ? ` — ${detail}` : ""));
}

const server = spawn(process.execPath, [join("scripts", "serve.mjs")], {
  env: { ...process.env, PORT: String(PORT) },
  stdio: "ignore"
});

const chromePath = findChrome();
if (!chromePath) {
  server.kill("SIGKILL");
  console.error("No Chrome or Chromium found. Set CHROME_PATH to one.");
  process.exit(1);
}

const profile = mkdtempSync(join(tmpdir(), "kadar-smoke-"));
const browser = spawn(chromePath, [
  `--remote-debugging-port=${DEBUG_PORT}`,
  `--user-data-dir=${profile}`,
  "--headless=new",
  "--no-sandbox",
  "--no-first-run",
  "--no-default-browser-check",
  "--disable-gpu",
  "about:blank"
], { stdio: "ignore" });

let exitCode = 0;
try {
  await new Promise((r) => setTimeout(r, 1200));
  const socket = await connect(browser);

  let nextId = 1;
  const pending = new Map();
  const consoleErrors = [];
  const pageErrors = [];
  const failedRequests = [];

  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);

    if (message.method === "Runtime.exceptionThrown") {
      const details = message.params.exceptionDetails;
      pageErrors.push(details.exception?.description ?? details.text ?? "unknown error");
    }
    if (message.method === "Runtime.consoleAPICalled" && message.params.type === "error") {
      consoleErrors.push(message.params.args.map((a) => a.value ?? a.description ?? "").join(" "));
    }
    if (message.method === "Network.loadingFailed") {
      failedRequests.push(message.params.errorText);
    }

    const entry = pending.get(message.id);
    if (!entry) return;
    pending.delete(message.id);
    if (message.error) entry.reject(new Error(message.error.message));
    else entry.resolve(message.result);
  });

  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });

  const evaluate = async (body) => {
    const result = await send("Runtime.evaluate", {
      expression: `(async () => { ${body} })()`,
      awaitPromise: true,
      returnByValue: true
    });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description ?? "evaluation failed");
    }
    return result.result.value;
  };

  const waitFor = async (expression, label, timeoutMs = 20000) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const value = await evaluate(`return ${expression}`).catch(() => false);
      if (value) return true;
      await new Promise((r) => setTimeout(r, 100));
    }
    failures.push(`timed out waiting for ${label}`);
    return false;
  };

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Network.enable");

  await send("Page.navigate", { url: ORIGIN + "/" });

  // THE check. Everything else here is a bonus; this is the one that fails for
  // the reason the app was dead for a day.
  const drew = await waitFor("document.querySelector('#app')?.children.length > 0", "the app to render");
  check("the app renders something", drew);

  if (drew) {
    const first = await evaluate("return (document.querySelector('#app').innerText || '').trim();");
    check("the first screen has text on it", first.length > 20, `only ${first.length} characters`);

    // Walk the first-run path, so this covers more than the first paint.
    await evaluate(`document.querySelector("[data-action='setup-start']")?.click(); return true;`);
    await waitFor("!!document.querySelector('#gear-name')", "the camera form");

    await evaluate(`
      document.querySelector('#gear-name').value = 'Smoke Test Camera';
      document.querySelector('#gear-sensor').value = 'aps-c';
      document.querySelector("[data-action='setup-camera']").click();
      return true;
    `);
    await waitFor("!!document.querySelector('#lens-name')", "the lens form");

    await evaluate(`
      document.querySelector('#lens-name').value = 'Smoke Test 18-50mm F2.8';
      document.querySelector('#lens-min').value = '18';
      document.querySelector('#lens-max').value = '50';
      document.querySelector('#lens-aperture').value = '2.8';
      document.querySelector("[data-action='setup-lens']").click();
      return true;
    `);
    const reachedHome = await waitFor(
      "document.querySelector('#app').innerText.includes('What do you want to make?')",
      "the home screen"
    );
    check("setup completes and reaches home", reachedHome);

    if (reachedHome) {
      await evaluate(`document.querySelector("[data-screen='shoot']").click(); return true;`);
      await waitFor("!!document.querySelector(\"[data-action='recommend']\")", "the shoot form");
      await evaluate(`document.querySelector("[data-action='recommend']").click(); return true;`);
      const gotRecommendation = await waitFor(
        "!!document.querySelector('.recommendation-card')",
        "a recommendation"
      );
      check("a recommendation is produced", gotRecommendation);

      if (gotRecommendation) {
        const card = await evaluate("return document.querySelector('.recommendation-card').innerText;");
        check("the recommendation has real values in it", /f\//.test(card) && /mm/.test(card), card.slice(0, 60));
      }
    }
  }

  check("no uncaught errors", pageErrors.length === 0, pageErrors.join(" | "));
  check("no console errors", consoleErrors.length === 0, consoleErrors.join(" | "));
  check("every request the page made succeeded", failedRequests.length === 0, failedRequests.join(" | "));

} catch (error) {
  failures.push("the smoke run itself threw: " + error.message);
} finally {
  try { browser.kill("SIGKILL"); } catch { /* gone */ }
  try { server.kill("SIGKILL"); } catch { /* gone */ }
  try { rmSync(profile, { recursive: true, force: true }); } catch { /* fine */ }
}

for (const pass of passes) console.log("  ok    " + pass);
for (const failure of failures) console.error("  FAIL  " + failure);

if (failures.length) {
  console.error(`\n${failures.length} smoke check(s) failed. The app does not work in a browser.`);
  exitCode = 1;
} else {
  console.log(`\nAll ${passes.length} smoke checks passed against ${chromePath.split(/[\\/]/).pop()}.`);
}
process.exit(exitCode);
