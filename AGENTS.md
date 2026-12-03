# KADAR+ — rules for coding agents

Read this before touching anything.

Every rule below is the generalisation of a real failure in this repo. On
2026-09-08 the app rendered as a blank background on every device for a day.
The faults have been fixed and are described here in the past tense; the rules
that prevent them are not optional.

## 0. The shape of the project

- `KADARPlusWeb/` — the app people actually use. Plain ES modules, no build
  step, no framework. `npm start` serves it; `node --test` runs the suite.

## 0a. Deploys happen on push

Changes from outside the project come in as pull requests.

`main` is connected to Vercel, so **pushing to main puts it on
kadar-plus-seven.vercel.app**. There is no separate deploy step and no approval
between your commit and the people using it. Run the gates in rule 1 before you
push, not after.

`vercel.json` points Vercel at `KADARPlusWeb/`, since the repo root has no
index.html. `.vercelignore` keeps the test suite and the dev server off the
public site — the folder is served as-is, so anything not excluded is reachable
by URL.

Pull requests get their own preview URL, which is the safe place to look at
something before it is live.

## 1. You do not get to say "fixed". You show it running.

A change is finished when you have **loaded the actual page and looked at it**,
not when you have written the code:

```sh
cd KADARPlusWeb
node --test                  # the whole suite; all must pass
npm run smoke                # boots the app in a real browser and checks it draws
npm start                    # then OPEN http://localhost:4173 and look at it
```

`npm run smoke` is the important one, and CI runs it too. `app.js` is a single
`<script type="module">`, so **one syntax error anywhere in it means the browser
runs none of it**, `#app` stays empty, and the user sees the CSS background and
nothing else — with a fully green unit suite, because no unit test loads a page.
That is exactly what shipped, and nine "fixes" were written on top of it without
anyone ever opening the page.

The smoke run opens the app, walks first-run setup, asks for a recommendation,
and fails on any uncaught error, console error or failed request. It has been
checked in the failing direction: put a syntax error in app.js and it reports
"timed out waiting for the app to render" and exits non-zero.

It is still not a substitute for looking at the screen yourself. It proves the
app runs; it cannot tell you the layout is wrong or the wording is confusing.

## 2. Never write a script to edit one line of code.

The repo accumulated `fix-esc.cjs`, `fix-esc2.cjs` … `fix-esc7.cjs`,
`fix-esc-final.cjs`, `fix-final.cjs` and `fix.py` — ten throwaway scripts,
eight byte-identical, all rewriting the same line, all writing the same broken
string.

Edit the file directly. A generator script puts a second layer of quoting and
escaping between you and the code, which is how the original bug was made: the
escape map came out as `{"&":"&","<":"<",">":">"}` — every entity decoded, so
the function escaped nothing.

If you are writing a script whose job is "replace line N of a source file",
stop and edit line N.

## 3. If the same fix fails twice, the approach is wrong. Stop and re-plan.

Nine identical attempts is a loop, not persistence. After the second failure,
change what you are doing: read the file, run the code in isolation, print the
actual value. Do not retry harder.

## 4. Delete your scratch files.

`KADARPlusWeb/` is deployed as-is, so anything left there is served publicly —
`fix.py` and friends were all downloadable from the live site. Stray
`test-*.js` files in the root also get collected by `node --test` and counted
as passing tests while asserting nothing, which makes the suite lie.

## 5. HTML escaping lives in `escape.js`. Use it, and never weaken it.

The UI is built by concatenating strings into `innerHTML`, so `esc()` is the
only thing between user data and the DOM. Untrusted text arrives from the
device name, imported JSON backups, and EXIF strings read byte-by-byte out of
photo files.

`test/escape.test.js` fails if `esc()` ever returns its input unchanged. Keep
it that way. If you touch rendering, prefer `textContent` and
`document.createElement` for anything derived from data.

## 6. Never use `eval()`. Not once.

`eval()` was called on shutter values read out of the user's photo file, in
five places — arbitrary code execution from opening an image. Use
`parseShutter()` from `photo-math.js`, which is tested against input that would
have executed.

## 7. Every Promise that wraps a callback API needs all three exits.

```js
new Promise((resolve) => { img.onload = ...; img.src = url; })   // WRONG
```

Required every time: the success handler, the **error handler** (`onerror`,
`onblocked`), and a **timeout**. And note that a `throw` inside an `onload`
handler does not reject the surrounding promise — it escapes into the event
loop and the promise stays pending forever. Wrap handler bodies in `try/catch`
and call `reject`.

This bit twice. `analyzeReferenceImage` had no `onerror`, so every iPhone HEIC
file left the "Analyzing…" spinner running forever with no error, because
browsers cannot decode HEIC to a canvas. And `app.js` awaits `loadKit()` at the
**top level of the module**, so when `openDatabase()` hung — no `onblocked`
handler, and Safari in private browsing throws from `indexedDB.open()` instead
of firing `onerror` — the module never finished and the app never rendered.

## 8. Never spread a large array into a function call.

```js
Math.max(...data.filter((_, i) => i % 4 === 0))   // RangeError above ~300x300px
```

Measured: fine at 200x200, "Maximum call stack size exceeded" at 400x400 and
up. Images are downsampled to 1024px, so this crashed on every real photo. Use
a loop or `reduce`.

## 9. The service worker can pin a broken build on every device forever.

This is the one that caused the outage. The old worker was cache-first with a
hardcoded cache name:

```js
caches.match(event.request).then((cached) => cached || fetch(event.request))
```

It never revalidated, and a service worker only reinstalls when **its own bytes
change**. Once a broken `app.js` was cached, deploying a fix did nothing: every
device that visited during the bad window kept serving the broken file from
cache, on every reload, indefinitely. Even `fetch(url, {cache: "reload"})` was
intercepted and answered from the cache — verified against production.

The worker is now network-first with a 3s timeout for js/css/html and
navigations, cache-first only for icons. The rules:

- **Bump `VERSION` in `service-worker.js` in the same commit as any change to a
  file in `appShell`.** CI fails if a module is missing from that list.
- Do not reintroduce a "new version available, reload?" prompt.
  `clients.claim()` raises `controllerchange` on a page that was not previously
  controlled, so the old prompt fired on a visitor's **first** load and offered
  to reload an app that had only just opened.
- After any service-worker change, test in a fresh private window **and** in a
  browser that already has the old worker installed. Different code paths.
- `window.kadarReset()` and the FORCE UPDATE button in Settings clear
  everything and reload. That is the escape hatch; keep it working.

## 10. Do not invent data and present it as measurement.

`focalClass` used to come from the image's aspect ratio:

```js
if (aspect > 1.5) focalClass = "wide"; else if (aspect < 0.7) focalClass = "telephoto";
```

Aspect ratio carries no information about focal length — a 3:2 frame is 3:2 at
16mm and at 200mm, and a vertical crop was reported as "telephoto". That value
then drove the focal length the app recommended.

Focal length now comes from EXIF or is stated as unknown, and every figure on
screen says whether it was **read from EXIF** or **estimated**. Keep that
labelling. If a value cannot be derived from the input, say so; a guess
presented as a reading is worse than an empty state.

## 11. Read the object you are filling in, and check your exposure maths.

`readEXIF()` built `{ make, model, focalLength, aperture, shutter, iso }` and
then assigned `result.exposureTime` and `result.fNumber`. Nothing read those
names, so aperture and shutter were `null` on every photo, forever, silently.
It also walked IFD0 only and never followed tag `0x8769` to the Exif SubIFD,
where all the exposure tags live, and treated every value as inline when
anything over four bytes — every RATIONAL — is stored at an offset.

Separately, Sv was computed as `EV - Av - Tv` instead of `Av + Tv - EV`, so a
reference shot at ISO 800 came back recommending ISO 125 at the same aperture
and shutter. That one was found by driving the real UI, not by reading the
code — see rule 1.

When you add a field, grep for its consumers. When you touch exposure
arithmetic, check it against a known case: sunny 16 is f/16, 1/100, ISO 100,
EV 15.

## 12. Do not shadow globals.

`function history()` shadowed `window.history` for the whole module, so
`history.replaceState(...)` threw "history.replaceState is not a function". It
is `historyView()` now, and the state variable is `currentScreen`, not
`screen`.

Avoid `history`, `status`, `name`, `location`, `top`, `origin`, `event` and
`screen` as top-level identifiers.

## 13. Validate anything you import from a file.

Settings → Import JSON used to check `imported.cameras && imported.lenses` and
assign the object straight to `kit`. A backup whose `activeLensID` was not in
its own lens list was accepted, and then `activeGear()` returned an undefined
lens and every screen threw on load, with no way to recover from the UI.

Use `describeKitProblem()` and `normaliseKit()` from `core.js`, and roll back to
the previous kit if the import fails.

## 14. Green tests do not automatically mean the app works.

A complete blank-screen regression once shipped with a fully green suite,
because the 11 tests then covered `core.js` and `engine.js` only. The suite is
much larger now — escaping, EXIF in both byte orders, the stack overflow, the
ISO sign, shutter parsing, import validation, variable-aperture zooms and every
catalogue entry — but there is still nothing that renders a screen, so a green
run does not mean the app draws anything.

When you fix a bug, add the test that would have caught it, and check it fails
without your change.

## 15. Commit before you experiment.

The project had no version control at all until 2026-09-08, which is why the
change that broke it could not be found. Small commits, one logical change
each, before you start the next thing.

## 16. Say what you did not verify.

If you could not open the page, could not test on iOS, or are guessing at a
cause, write it down in your summary. A confident wrong report costs more than
an honest "I could not check this".
