import { activeGear, createInitialKit, describeKitProblem, isValidKit, normaliseKit } from "./core.js";
import { recommend } from "./engine.js";
import {
  deleteAllThumbnails,
  deleteThumbnail,
  loadKit,
  loadThumbnail,
  saveKit as persistKit,
  saveThumbnail,
  storageUsage
} from "./storage.js";
import { analyzeReferenceImage, readEXIF, adaptToGear } from "./recreate.js";
import { evaluatePhoto } from "./review.js";
import { esc } from "./escape.js";
import { formatShutter } from "./photo-math.js";
import {
  createCamera,
  createLens,
  describeCameraProblem,
  describeLensProblem,
  gearLabel,
  hasUsableGear,
  sensorFormats
} from "./gear.js";
import {
  cameras as catalogCameras,
  describeCatalogCamera,
  describeCatalogLens,
  lenses as catalogLenses,
  matchGear
} from "./catalog.js";

// Shown on the Settings screen. Keep in step with package.json — Settings used
// to claim 0.6.0 while package.json said 0.1.0.
const APP_VERSION = "0.7.0";

const app = document.querySelector("#app");
const fallback = createInitialKit(/iPhone/i.test(navigator.userAgent) ? "This iPhone" : "Your phone");
let kit = await loadKit(fallback);
if (!isValidKit(kit)) kit = fallback;
let currentScreen = "home";
let draft = { subject: "landscape", goal: "everything-sharp", light: "overcast", support: "handheld" };
let recreateState = { step: "import", file: null, analysis: null, exif: null, adaptation: null };
let reviewState = { step: "import", file: null, analysis: null, exif: null, feedback: null };
let historyFilter = "all";
// Raw form values live here so a validation error can re-render the form with
// what was typed still in it.
let setupState = { step: "welcome", error: null, values: {}, camera: null };
let kitState = { editing: null, error: null, values: {} };
// The field note currently open, plus the object URL for its photo. Object URLs
// hold the blob in memory until revoked, so every one created here is released
// before another takes its place.
let noteState = { session: null, photoUrl: null };
let storageLine = null;

function releaseObjectUrl(url) {
  if (!url) return;
  try { URL.revokeObjectURL(url); } catch { /* already gone */ }
}

function setPreview(state, file) {
  releaseObjectUrl(state.previewUrl);
  state.previewUrl = file ? URL.createObjectURL(file) : null;
}

function closeNote() {
  releaseObjectUrl(noteState.photoUrl);
  noteState = { session: null, photoUrl: null };
}

function photoPanel(url, caption) {
  if (!url) return "";
  return '<section class="reference-photo"><img src="' + esc(url) + '" alt="The photo you imported" />'
    + (caption ? '<p class="quiet-note">' + esc(caption) + "</p>" : "")
    + "</section>";
}

let isOnline = navigator.onLine;
let lastSaveFailed = false;

// There used to be a "pending writes" queue here that held back saves while
// offline and retried them on reconnect. It could not work, and did not need
// to: saveKit writes to IndexedDB, which is local and needs no network at all.
// The queue also stored an already-started promise and "retried" by awaiting
// the same settled promise again, so a failed write could never succeed.

function renderOfflineIndicator() {
  const node = document.querySelector("#connection-status");
  if (!node) return;

  if (lastSaveFailed) {
    node.textContent = "Not saving";
    node.classList.add("offline");
  } else if (!isOnline) {
    node.textContent = "Offline ready";
    node.classList.add("offline");
  } else if (navigator.serviceWorker?.controller) {
    node.textContent = "Offline cached";
    node.classList.add("offline");
  } else {
    node.textContent = "Setting up offline";
    node.classList.remove("offline");
  }
}

function handleShareTargetFile(file) {
  if (!file) return;
  const urlParams = new URLSearchParams(window.location.search);
  const target = urlParams.get("target") || "recreate";
  if (target === "review") {
    handleReviewFileSelect({ target: { files: [file] } });
    currentScreen = "review";
  } else {
    handleFileSelect({ target: { files: [file] } });
    currentScreen = "recreate";
  }
  history.replaceState({}, "", "./");
}

window.addEventListener("online", () => { isOnline = true; renderOfflineIndicator(); });
window.addEventListener("offline", () => { isOnline = false; renderOfflineIndicator(); });

let deferredInstallPrompt = null;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  showInstallButton();
});

function showInstallButton() {
  const existing = document.querySelector("#install-banner");
  if (existing) return;
  const banner = document.createElement("div");
  banner.id = "install-banner";
  banner.innerHTML = '<div style="display:flex;align-items:center;justify-content:space-between;padding:1rem;background:var(--moss);color:#fffdf5;border-radius:.6rem;margin:1rem 0;"><span>Install KADAR+ for offline access</span><button id="install-btn" style="background:#fffdf5;color:var(--moss);border:none;padding:.5rem 1rem;border-radius:.3rem;font-weight:700;">Install</button><button id="dismiss-install" style="background:transparent;border:none;color:#fffdf5;padding:.5rem;">\u2715</button></div>';
  const appEl = document.querySelector("#app");
  if (appEl) appEl.prepend(banner);
  document.querySelector("#install-btn")?.addEventListener("click", async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    const { outcome } = await deferredInstallPrompt.userChoice;
    if (outcome === "accepted") { banner.remove(); deferredInstallPrompt = null; }
  });
  document.querySelector("#dismiss-install")?.addEventListener("click", () => { banner.remove(); });
}

// The service worker is network-first for code, so a reload always picks up a
// new build on its own. There is deliberately no "a new version is available"
// prompt: the old one fired on a visitor's very first load, because
// clients.claim() raises controllerchange on a page that was not yet
// controlled, and it offered to reload an app that had only just opened.

if ("launchQueue" in window) {
  launchQueue.setConsumer((launchParams) => {
    if (launchParams.files && launchParams.files.length) {
      handleShareTargetFile(launchParams.files[0]);
    }
  });
}

// The manifest previously declared a share_target with method GET and enctype
// multipart/form-data, which browsers reject outright (it logged a warning on
// every load), and this block tried to recover a shared photo from a blob: URL
// in the query string, which is not how share targets deliver files. Receiving
// shared files needs a POST endpoint, which a static site does not have. Both
// are gone; launchQueue below still handles files opened with the installed app.

// esc() now lives in escape.js, imported at the top of this file, and is
// covered by test/escape.test.js.

function haptic(type = "light") {
  if ("vibrate" in navigator) {
    const patterns = { light: [10], medium: [20], heavy: [30], selection: [5] };
    navigator.vibrate(patterns[type] || patterns.light);
  }
}

async function save() {
  try {
    await persistKit(kit);
    lastSaveFailed = false;
  } catch (error) {
    lastSaveFailed = true;
    console.error("KADAR+ could not save:", error);
    alert("KADAR+ could not save this change. If you are in a private window, the browser may be blocking storage.");
  }
  renderOfflineIndicator();
}

function button(label, value, group) { return '<button class="choice ' + (draft[group] === value ? "selected" : "") + '" data-choice="' + group + '" data-value="' + value + '" aria-pressed="' + (draft[group] === value) + '">' + label + "</button>"; }
function header() { return '<header class="topbar"><button class="wordmark" data-screen="home"><span>KADAR+</span><small>FIELD ALPHA</small></button><span id="connection-status" class="status-pill">Checking offline kit...</span></header>'; }
function wrap(content) { return '<main class="shell">' + header() + content + "</main>"; }
function options(items, group) { return '<div class="choice-grid">' + items.map((item) => button(item[0], item[1], group)).join("") + "</div>"; }

function render() {
  // Gear presence is the real gate, not just the onboarding flag: a kit can be
  // structurally fine and still have nothing to recommend with, and every
  // screen below reads gear.camera.model without guarding.
  if (!kit.hasCompletedOnboarding || !hasUsableGear(kit)) app.innerHTML = setupScreen();
  else if (currentScreen === "shoot") app.innerHTML = shoot();
  else if (currentScreen === "result") app.innerHTML = result();
  else if (currentScreen === "note") app.innerHTML = noteView();
  else if (currentScreen === "history") app.innerHTML = historyView();
  else if (currentScreen === "kit") app.innerHTML = kitView();
  else if (currentScreen === "settings") app.innerHTML = settingsView();
  else if (currentScreen === "recreate") app.innerHTML = recreate();
  else if (currentScreen === "review") app.innerHTML = review();
  else app.innerHTML = home();
  bind();
  renderOfflineIndicator();
}

// --- gear form building blocks, shared by setup and the Kit screen ----------
//
// These render once and are read from the DOM on submit. They deliberately do
// not re-render as you type: render() replaces the whole of #app, which would
// throw away focus and the caret on every keystroke.

function textField(id, label, value, placeholder, hint) {
  return '<div class="field"><label for="' + id + '">' + esc(label) + '</label>'
    + '<input type="text" id="' + id + '" value="' + esc(value ?? "") + '" placeholder="' + esc(placeholder ?? "") + '" autocomplete="off" autocapitalize="words" />'
    + (hint ? '<span class="field-hint">' + esc(hint) + '</span>' : '')
    + '</div>';
}

function numberField(id, label, value, placeholder, step) {
  return '<div class="field"><label for="' + id + '">' + esc(label) + '</label>'
    + '<input type="number" inputmode="decimal" step="' + (step || "1") + '" id="' + id + '" value="' + esc(value ?? "") + '" placeholder="' + esc(placeholder ?? "") + '" />'
    + '</div>';
}

function toggleField(id, label, checked, hint) {
  return '<div class="field field-toggle"><label for="' + id + '">'
    + '<input type="checkbox" id="' + id + '"' + (checked ? " checked" : "") + ' /> <span>' + esc(label) + '</span></label>'
    + (hint ? '<span class="field-hint">' + esc(hint) + '</span>' : '')
    + '</div>';
}

function sensorField(id, selected) {
  const options = Object.entries(sensorFormats).map(([key, format]) =>
    '<option value="' + esc(key) + '"' + (key === selected ? " selected" : "") + '>' + esc(format.label) + ' \u00b7 ' + format.cropFactor + '\u00d7 crop</option>'
  ).join("");
  return '<div class="field"><label for="' + id + '">Sensor size</label>'
    + '<select id="' + id + '"><option value="">Choose\u2026</option>' + options + '</select>'
    + '<span class="field-hint">This is where the crop factor comes from, so you never have to know it.</span></div>';
}

function formError(message) {
  return message ? '<p class="form-error">' + esc(message) + '</p>' : '';
}

// A search over catalog.js that fills the form below it. Deliberately a
// prefill and not a replacement: whatever is chosen lands in editable fields,
// so a wrong catalogue value is visible rather than silently shaping every
// recommendation afterwards.
function gearSearch(label, placeholder) {
  return '<div class="gear-search">'
    + '<label for="gear-search">' + esc(label) + '</label>'
    + '<input type="text" id="gear-search" placeholder="' + esc(placeholder) + '" autocomplete="off" autocapitalize="off" spellcheck="false" />'
    + '<ul id="gear-matches" class="gear-matches"></ul>'
    + '<span class="field-hint">Not in the list? Type it in below instead — nothing here is required.</span>'
    + '</div>';
}

function cameraFields(values) {
  const format = sensorFormats[values.sensorFormat];
  return gearSearch("Find your camera", "Start typing, e.g. a6700")
    + textField("gear-name", "Camera", values.name, "Sony a6700")
    + sensorField("gear-sensor", values.sensorFormat)
    + toggleField("gear-ibis", "It has in-body stabilisation", values.hasStabilisation,
        "If you are not sure, leave it off. KADAR+ will just be a little more cautious about slow shutter speeds.")
    + '<div class="field-row">'
    + numberField("gear-iso-min", "Lowest ISO", values.isoMinimum, String(format ? format.isoMinimum : 100))
    + numberField("gear-iso-max", "Highest ISO", values.isoMaximum, String(format ? format.isoMaximum : 25600))
    + '</div>'
    // KADAR+ never suggests an ISO outside this range, so a body with an
    // unusual ceiling has to be able to say so. Blank uses the sensor default.
    + '<span class="field-hint">Optional. The standard range, not the extended one. Leave blank if you are not sure.</span>';
}

function lensFields(values) {
  const isZoom = values.focalMinimum !== undefined
    && values.focalMaximum !== undefined
    && values.focalMinimum !== values.focalMaximum;

  return gearSearch("Find your lens", "Start typing, e.g. 18-50")
    + textField("lens-name", "Lens", values.name, "Sigma 18-50mm F2.8")
    + '<div class="field-row">'
    + numberField("lens-min", "Shortest mm", values.focalMinimum, "18")
    + numberField("lens-max", "Longest mm", values.focalMaximum, "50")
    + '</div>'
    + '<span class="field-hint">For a prime lens, put the same number in both.</span>'
    + '<div class="field-row">'
    + numberField("lens-aperture", "Widest f/", values.widestAperture, "2.8", "0.1")
    + numberField("lens-aperture-long", "Widest f/ at the long end", values.widestApertureLong, isZoom ? "5.6" : "—", "0.1")
    + '</div>'
    // A zoom marked f/3.5-5.6 only gives f/3.5 at the wide end. Without the
    // second number the app would promise f/3.5 across the whole range.
    + '<span class="field-hint">Only if the lens says two apertures, like "18-135mm f/3.5-5.6". Leave blank if it holds one aperture throughout.</span>'
    + toggleField("lens-ois", "The lens itself is stabilised", values.hasStabilisation);
}

function readCameraFields() {
  return {
    name: document.querySelector("#gear-name")?.value ?? "",
    sensorFormat: document.querySelector("#gear-sensor")?.value ?? "",
    hasStabilisation: document.querySelector("#gear-ibis")?.checked === true,
    isoMinimum: readNumber("#gear-iso-min"),
    isoMaximum: readNumber("#gear-iso-max")
  };
}

function readNumber(selector) {
  const raw = document.querySelector(selector)?.value;
  if (raw === undefined || raw.trim() === "") return undefined;
  const value = Number.parseFloat(raw);
  return Number.isNaN(value) ? undefined : value;
}

function readLensFields() {
  return {
    name: document.querySelector("#lens-name")?.value ?? "",
    focalMinimum: readNumber("#lens-min"),
    focalMaximum: readNumber("#lens-max"),
    widestAperture: readNumber("#lens-aperture"),
    widestApertureLong: readNumber("#lens-aperture-long"),
    hasStabilisation: document.querySelector("#lens-ois")?.checked === true
  };
}

// --- first-run setup -------------------------------------------------------

function setupScreen() {
  if (setupState.step === "camera") return setupCamera();
  if (setupState.step === "lens") return setupLens();
  return setupWelcome();
}

function setupWelcome() {
  return '<main class="onboarding shell"><p class="eyebrow">KADAR+ / FIELD ALPHA</p><div class="aperture-mark">\u25C9</div><h1>Make the next frame count.</h1><p class="lede">One reliable starting point, one reason, and one thing to try\u2014built for when the signal disappears.</p><section class="kit-slip"><span class="slip-label">FIRST</span><strong>Tell KADAR+ what you shoot with</strong><span class="slip-rule"></span><span>Two short questions: your camera, then a lens. Everything KADAR+ suggests is limited to what that gear can actually do, so it is worth getting right \u2014 and you can change it later.</span></section><button class="primary-action" data-action="setup-start">SET UP MY KIT <span>\u2192</span></button></main>';
}

function setupCamera() {
  return '<main class="onboarding shell"><p class="eyebrow">KADAR+ / SETUP 1 OF 2</p><h1>Your camera.</h1>'
    + '<section class="gear-form">' + formError(setupState.error) + cameraFields(setupState.values) + '</section>'
    + '<button class="primary-action" data-action="setup-camera">CONTINUE <span>\u2192</span></button></main>';
}

function setupLens() {
  return '<main class="onboarding shell"><p class="eyebrow">KADAR+ / SETUP 2 OF 2</p><h1>A lens.</h1>'
    + '<p class="lede">Whichever you use most. You can add the rest later.</p>'
    + '<section class="gear-form">' + formError(setupState.error) + lensFields(setupState.values) + '</section>'
    + '<button class="primary-action" data-action="setup-lens">START SHOOTING <span>\u2192</span></button>'
    + '<button class="secondary-action" data-action="setup-back">\u2190 Back to the camera</button></main>';
}

function home() {
  const gear = activeGear(kit);
  return wrap('<section class="hero"><p class="section-kicker">READY WHEN YOU ARE</p><h1>What do you want to make?</h1><p>Start with the scene in front of you. KADAR+ gives a practical setup for the gear in your hands.</p><button class="primary-action" data-screen="shoot">SHOOT NOW <span>\u2192</span></button><button class="primary-action secondary" data-screen="recreate">RECREATE <span>\u2192</span></button><button class="primary-action secondary" data-screen="review">REVIEW <span>\u2192</span></button></section><section class="kit-panel"><div class="section-heading"><p class="section-kicker">ACTIVE KIT</p><button class="text-action" data-screen="kit">Edit</button></div><h2>' + esc(gear.camera.model) + '</h2><p>' + esc(gear.lens.model) + '</p><p class="kit-detail">' + esc(gear.lens.focalLength) + " \u00b7 " + esc(gear.lens.maximumAperture) + '</p></section><section class="mountain-check"><div class="signal-glyph">\u2301</div><div><p class="section-kicker">FIELD PROMISE</p><h2>The recommendation runs here.</h2><p>No account, AI request, or signal is needed after KADAR+ is installed and cached.</p></div></section><button class="secondary-action" data-screen="history">VIEW SAVED FIELD NOTES <span>' + kit.sessions.length + '</span></button><button class="secondary-action" data-screen="settings">SETTINGS <span>\u2699</span></button>');
}

function shoot() {
  const subjects = [["Landscape","landscape"],["Architecture","architecture"],["People","people"],["Water","water"],["Plants / details","plants"],["Food","food"],["Wildlife","wildlife"],["Night","night"]];
  const goals = [["Everything sharp","everything-sharp"],["Subject isolated","subject-isolated"],["Freeze movement","freeze-motion"],["Show motion","show-motion"],["Dramatic","dramatic"],["Natural","natural"],["Minimal","minimal"],["Cinematic","cinematic"]];
  const lights = [["Bright sun","bright-sun"],["Overcast / shade","overcast"],["Golden hour","golden-hour"],["Indoor daylight","indoor-daylight"],["Indoor artificial","indoor-artificial"],["Low light / night","low-light"]];
  return wrap('<section class="flow-heading"><button class="back" data-screen="home">\u2190 Back</button><p class="section-kicker">SHOOT NOW / 4 QUICK CHOICES</p><h1>Set the intention.</h1><p>Your camera meter finishes exposure. This chooses the starting priorities.</p></section><section class="shoot-form"><fieldset><legend>What are you shooting?</legend>' + options(subjects,"subject") + "</fieldset><fieldset><legend>What should it feel like?</legend>" + options(goals,"goal") + "</fieldset><fieldset><legend>What is the light like?</legend>" + options(lights,"light") + '</fieldset><fieldset><legend>How are you shooting?</legend>' + options([["Handheld","handheld"],["Tripod","tripod"]],"support") + '</fieldset><button class="primary-action" data-action="recommend">GET A STARTING POINT <span>\u2192</span></button></section>');
}

function challenge() {
  if (draft.goal === "subject-isolated") return ["Separation check","Make one frame wide open, then one at f/5.6. Keep the subject in place and notice the background."];
  if (draft.goal === "freeze-motion") return ["Motion check","Make one frame at the suggested shutter and one two stops slower. Compare what still feels intentional."];
  if (draft.goal === "show-motion") return ["Blur check","Make three frames at the suggested shutter. Keep the one with deliberate blur."];
  return ["One-variable check","Make a second frame after changing just one setting. Keep everything the same."];
}

function result() {
  const gear = activeGear(kit), r = recommend({ ...draft, camera: gear.camera, lens: gear.lens }), c = challenge();
  const reasons = r.reasons.map((reason) => "<p>" + esc(reason) + "</p>").join("");
  const warnings = r.compromises.map((warning) => '<p class="caution">' + esc(warning) + "</p>").join("");
  return wrap('<section class="flow-heading"><button class="back" data-screen="shoot">\u2190 Change choices</button><p class="section-kicker">YOUR STARTING POINT</p><h1>Take this first.</h1><p>' + esc(gear.camera.model) + " \u00b7 " + esc(gear.lens.model) + '</p></section><section class="recommendation-card"><div class="setting"><span>FOCAL LENGTH</span><strong>' + r.focalLengthDisplay + "</strong><small>" + r.equivalentFocalLengthDisplay + '</small></div><div class="setting"><span>APERTURE</span><strong>' + r.apertureDisplay + '</strong></div><div class="setting"><span>SHUTTER</span><strong>' + r.shutter + '</strong></div><div class="setting"><span>ISO</span><strong>' + r.isoStrategy + '</strong></div><div class="setting wide"><span>FOCUS</span><strong>' + esc(r.focusMode) + '</strong></div></section><section class="why-card"><p class="section-kicker">WHY THIS IS A STARTING POINT</p>' + reasons + "<p>" + esc(r.stabilization) + "</p>" + warnings + '<p class="caveat">' + esc(r.caveat) + '</p></section><section class="experiment-card"><p class="section-kicker">UNDERSTAND ONE VARIABLE</p><h2>Aperture, shutter, ISO.</h2><p>Change only one variable for your second frame: aperture changes depth and light; shutter changes motion and light; ISO protects shutter and aperture when light runs out.</p></section><section class="challenge-card"><p class="section-kicker">FIELD CHALLENGE</p><h2>' + c[0] + "</h2><p>" + c[1] + '</p></section><button class="primary-action" data-action="save-session">SAVE FIELD NOTE <span>\u2713</span></button><button class="secondary-action" data-screen="shoot">START ANOTHER SETUP</button>');
}

function historyView() {
  const filter = historyFilter || "all";
  let sessions = [...kit.sessions].reverse();
  if (filter !== "all") sessions = sessions.filter(s => (s.type || "shoot") === filter);
  
  const patterns = detectPatterns(kit.sessions);
  
  const items = sessions.map((session) => {
    const typeLabel = session.type === "recreate"
      ? ' <span class="type-badge recreate">Recreate</span>'
      : session.type === "review"
        ? ' <span class="type-badge review">Review</span>'
        : ' <span class="type-badge shoot">Shoot</span>';
    const r = session.recommendation ?? {};
    const settings = [r.focalLengthDisplay, r.apertureDisplay, r.shutter, r.isoStrategy]
      .filter(Boolean).map(esc).join(" · ");

    // A whole row is the tap target: everything a note holds — the full EXIF,
    // the analysis, the compromises — used to be saved and then never shown.
    return '<li><button class="session-open" data-open-note="' + esc(session.id) + '">'
      + '<p class="session-date">' + new Date(session.createdAt).toLocaleDateString() + typeLabel + '</p>'
      + '<strong>' + esc(String(session.subject).replace("-", " ")) + " · " + esc(String(session.goal).replace("-", " ")) + '</strong>'
      + '<span>' + settings + '</span>'
      + '<span class="session-more">Open →</span>'
      + '</button></li>';
  }).join("");
  
  const filterTabs = '<div class="filter-tabs">' +
    '<button class="filter-tab ' + (filter === "all" ? "active" : "") + '" data-filter="all">All (' + kit.sessions.length + ')</button>' +
    '<button class="filter-tab ' + (filter === "shoot" ? "active" : "") + '" data-filter="shoot">Shoot (' + kit.sessions.filter(s => !s.type || s.type === "shoot").length + ')</button>' +
    '<button class="filter-tab ' + (filter === "recreate" ? "active" : "") + '" data-filter="recreate">Recreate (' + kit.sessions.filter(s => s.type === "recreate").length + ')</button>' +
    '<button class="filter-tab ' + (filter === "review" ? "active" : "") + '" data-filter="review">Review (' + kit.sessions.filter(s => s.type === "review").length + ')</button>' +
    '</div>';
  
  const patternsHtml = patterns.length ? '<section class="patterns-card"><p class="section-kicker">LEARNING PATTERNS</p>' + patterns.map(p => '<p>' + esc(p) + '</p>').join("") + '</section>' : '';
  
  return wrap('<section class="flow-heading"><button class="back" data-screen="home">\u2190 Back</button><p class="section-kicker">YOUR FIELD NOTES</p><h1>What you tried.</h1></section>' + filterTabs + (items ? '<ol class="session-list">' + items + '</ol>' : '<section class="empty-state"><p class="section-kicker">NOTHING SAVED YET</p><h2>Your first field note will appear here.</h2><p>Use Shoot Now, Recreate, or Review, then save.</p></section>') + patternsHtml + '<button class="secondary-action" data-screen="home">BACK HOME</button>');
}

// A saved field note, in full. Everything below was already being written to
// storage on every save and then never shown again — the whole EXIF block, the
// analysis with its read-versus-estimated labels, the compromises, and for a
// Review the complete feedback.
function noteView() {
  const session = noteState.session;
  if (!session) { currentScreen = "history"; return historyView(); }

  const r = session.recommendation ?? {};
  const exif = session.referenceExif ?? session.reviewExif ?? null;
  const analysis = session.referenceAnalysis ?? session.reviewAnalysis ?? null;
  const feedback = session.reviewFeedback ?? null;

  const kind = session.type === "recreate" ? "RECREATE"
    : session.type === "review" ? "REVIEW" : "SHOOT";

  const settingRow = (label, value) => value
    ? '<div class="setting"><span>' + esc(label) + '</span><strong>' + esc(value) + '</strong></div>'
    : "";

  const list = (title, entries, className) => {
    const rows = (entries ?? []).filter(Boolean)
      .map((line) => '<p' + (className ? ' class="' + className + '"' : "") + '>' + esc(line) + '</p>').join("");
    return rows ? '<section class="why-card"><p class="section-kicker">' + esc(title) + '</p>' + rows + '</section>' : "";
  };

  const exifParts = [];
  if (exif) {
    const name = [exif.make, exif.model].filter(Boolean).join(" ").trim();
    if (name) exifParts.push(name);
    if (exif.focalLength) exifParts.push(Math.round(exif.focalLength) + "mm");
    if (exif.aperture) exifParts.push("f/" + exif.aperture.toFixed(1));
    if (exif.shutter) exifParts.push(formatShutter(exif.shutter));
    if (exif.iso) exifParts.push("ISO " + exif.iso);
    if (exif.datetime) exifParts.push(exif.datetime);
  }

  const analysisRows = analysis
    ? '<section class="why-card"><p class="section-kicker">WHAT THE IMAGE SHOWED</p>'
      + (analysis.estimatedEV !== undefined ? '<p><strong>Estimated EV:</strong> ' + esc(analysis.estimatedEV) + '</p>' : "")
      + (analysis.dofCharacter ? '<p><strong>Depth of field:</strong> ' + esc(analysis.dofCharacter) + ' <small>(estimated from edge detail)</small></p>' : "")
      + (analysis.motionCharacter ? '<p><strong>Motion:</strong> ' + esc(analysis.motionCharacter) + ' <small>(estimated from edge detail)</small></p>' : "")
      + (analysis.avgLuminance !== undefined ? '<p><strong>Average brightness:</strong> ' + esc(analysis.avgLuminance) + ' of 255</p>' : "")
      + (analysis.aspectRatio ? '<p><strong>Aspect ratio:</strong> ' + esc(analysis.aspectRatio) + '</p>' : "")
      + '</section>'
    : "";

  return wrap('<section class="flow-heading"><button class="back" data-action="close-note">← Field notes</button>'
    + '<p class="section-kicker">' + esc(kind) + ' · ' + esc(new Date(session.createdAt).toLocaleString()) + '</p>'
    + '<h1>' + esc(String(session.subject).replace("-", " ")) + '</h1>'
    + '<p>' + esc(String(session.goal).replace("-", " ")) + '</p></section>'
    + photoPanel(noteState.photoUrl, "The photo you imported, kept at a smaller size.")
    + '<section class="recommendation-card">'
    + settingRow("FOCAL LENGTH", r.focalLengthDisplay)
    + settingRow("APERTURE", r.apertureDisplay)
    + settingRow("SHUTTER", r.shutter)
    + settingRow("ISO", r.isoStrategy)
    + (r.focusMode && r.focusMode !== "—" ? '<div class="setting wide"><span>FOCUS</span><strong>' + esc(r.focusMode) + '</strong></div>' : "")
    + '</section>'
    // A Shoot note never involved a file, so an EXIF section would be talking
    // about something that never existed.
    + (exifParts.length
        ? '<section class="why-card"><p class="section-kicker">EXIF</p><p>' + esc(exifParts.join(" · ")) + '</p></section>'
        : (session.type === "recreate" || session.type === "review")
          ? '<section class="why-card"><p class="section-kicker">EXIF</p><p class="caveat">That file carried no exposure data.</p></section>'
          : '')
    + analysisRows
    + list("WHY", r.reasons)
    + list("WHAT WORKED", feedback?.whatWorked)
    + list("COMPROMISES", r.compromises, "caution")
    + list("POTENTIAL ISSUES", feedback?.potentialIssues, "caution")
    + list("WHAT TO TRY NEXT", feedback?.nextExperiments)
    + (r.caveat ? '<section class="why-card"><p class="caveat">' + esc(r.caveat) + '</p></section>' : "")
    + '<button class="primary-action danger" data-action="delete-note">DELETE THIS NOTE</button>'
    + '<button class="secondary-action" data-action="close-note">BACK TO FIELD NOTES</button>');
}

function detectPatterns(sessions) {
  const patterns = [];
  if (sessions.length < 3) return patterns;
  
  const shootSessions = sessions.filter(s => !s.type || s.type === "shoot");
  if (shootSessions.length >= 3) {
    const isoValues = shootSessions.map(s => {
      const m = s.recommendation.isoStrategy.match(/ISO (\d+)/);
      return m ? parseInt(m[1]) : null;
    }).filter(v => v);
    if (isoValues.length >= 3) {
      const avgIso = isoValues.reduce((a,b)=>a+b,0)/isoValues.length;
      if (avgIso > 1600) patterns.push('You often shoot at high ISO (avg ~' + Math.round(avgIso) + '). Try faster lenses or tripod for cleaner files.');
      if (avgIso < 400) patterns.push('You mostly shoot at low ISO \u2014 good for dynamic range. Consider pushing ISO for faster shutters in marginal light.');
    }
    
    const apertures = shootSessions.map(s => {
      const m = s.recommendation.apertureDisplay.match(/f\/([\d.]+)/);
      return m ? parseFloat(m[1]) : null;
    }).filter(v => v);
    if (apertures.length >= 3) {
      const wideCount = apertures.filter(a => a <= 2.8).length;
      const narrowCount = apertures.filter(a => a >= 8).length;
      if (wideCount > apertures.length * 0.6) patterns.push('You favor wide apertures for separation. Try f/5.6\u2013f/8 for more context in environmental shots.');
      if (narrowCount > apertures.length * 0.6) patterns.push('You favor deep depth of field. Try wide open for subject isolation and creative blur.');
    }
    
    const shutters = shootSessions.map(s => {
      const m = s.recommendation.shutter.match(/(\d+)(?:\/(\d+))?/);
      if (m) {
        if (m[2]) return parseInt(m[1]) / parseInt(m[2]);
        return parseInt(m[1]);
      }
      return null;
    }).filter(v => v && v < 1);
    if (shutters.length >= 3) {
      const fastCount = shutters.filter(s => s <= 1/250).length;
      if (fastCount > shutters.length * 0.7) patterns.push('You frequently use fast shutters (\u22641/250). For static subjects, try 1/125\u20131/60 to lower ISO.');
    }
  }
  
  const recreateCount = sessions.filter(s => s.type === "recreate").length;
  const reviewCount = sessions.filter(s => s.type === "review").length;
  if (recreateCount > 0 && reviewCount === 0) patterns.push('You\'ve used Recreate but not Review. Try importing your own shots to close the learning loop.');
  if (reviewCount > 0 && recreateCount === 0) patterns.push('You\'ve used Review but not Recreate. Try analyzing reference photos to expand your visual vocabulary.');
  
  return patterns;
}

function kitView() {
  if (kitState.editing === "camera") return kitCameraForm();
  if (kitState.editing === "lens") return kitLensForm();

  const gear = activeGear(kit);
  const camera = gear.camera;

  const lensRows = kit.lenses.map((lens) => {
    const isActive = lens.id === kit.activeLensID;
    const detail = [
      lens.focalLength,
      lens.maximumAperture,
      lens.hasOpticalStabilization ? "stabilised" : null
    ].filter(Boolean).join(" \u00b7 ");

    return '<li class="lens-row' + (isActive ? " active" : "") + '">'
      + '<button class="lens-pick" data-select-lens="' + esc(lens.id) + '" aria-pressed="' + isActive + '">'
      + '<strong>' + esc(gearLabel(lens)) + '</strong><span>' + esc(detail) + '</span>'
      + (isActive ? '<span class="lens-flag">IN USE</span>' : '')
      + '</button>'
      // Removing the last lens would leave nothing to recommend with and drop
      // you back into setup, so it is not offered.
      + (kit.lenses.length > 1
          ? '<button class="lens-remove" data-remove-lens="' + esc(lens.id) + '" aria-label="Remove ' + esc(gearLabel(lens)) + '">\u2715</button>'
          : '')
      + '</li>';
  }).join("");

  return wrap('<section class="flow-heading"><button class="back" data-screen="home">\u2190 Back</button><p class="section-kicker">MY KIT</p><h1>Keep it honest.</h1><p>KADAR+ only recommends what this kit can actually do, so it is worth keeping accurate.</p></section>'
    + '<section class="kit-panel"><div class="section-heading"><p class="section-kicker">CAMERA</p><button class="text-action" data-action="edit-camera">Edit</button></div>'
    + '<h2>' + esc(gearLabel(camera)) + '</h2>'
    + '<p class="kit-detail">' + esc(camera.sensorFormat) + ' \u00b7 ' + camera.cropFactor + '\u00d7 crop \u00b7 '
    + (camera.hasInBodyStabilization ? "stabilised body" : "no stabilisation")
    + ' \u00b7 ISO ' + camera.standardISOMinimum + '\u2013' + camera.standardISOMaximum + '</p></section>'
    + '<section class="kit-editor"><div class="section-heading"><p class="section-kicker">LENSES</p><button class="text-action" data-action="add-lens">Add</button></div>'
    + '<ul class="lens-list">' + lensRows + '</ul>'
    + '<p>Tap a lens to use it for recommendations.</p></section>');
}

function kitCameraForm() {
  return wrap('<section class="flow-heading"><button class="back" data-action="cancel-edit">\u2190 Back</button><p class="section-kicker">MY KIT / CAMERA</p><h1>Your camera.</h1></section>'
    + '<section class="gear-form">' + formError(kitState.error) + cameraFields(kitState.values) + '</section>'
    + '<button class="primary-action" data-action="save-camera">SAVE CAMERA <span>\u2713</span></button>'
    + '<button class="secondary-action" data-action="cancel-edit">Cancel</button>');
}

function kitLensForm() {
  return wrap('<section class="flow-heading"><button class="back" data-action="cancel-edit">\u2190 Back</button><p class="section-kicker">MY KIT / ADD A LENS</p><h1>Another lens.</h1></section>'
    + '<section class="gear-form">' + formError(kitState.error) + lensFields(kitState.values) + '</section>'
    + '<button class="primary-action" data-action="save-lens">ADD LENS <span>\u2713</span></button>'
    + '<button class="secondary-action" data-action="cancel-edit">Cancel</button>');
}

function settingsView() {
  const gear = activeGear(kit);
  const json = JSON.stringify(kit, null, 2);
  return wrap('<section class="flow-heading"><button class="back" data-screen="home">\u2190 Back</button><p class="section-kicker">SETTINGS</p><h1>Data & Gear</h1></section>' +
    '<section class="settings-section"><h3>Export / Import</h3>' +
    '<button class="primary-action secondary" data-action="export">EXPORT ALL DATA (JSON)</button>' +
    '<input type="file" id="import-file" accept=".json" hidden>' +
    '<button class="primary-action secondary" id="import-btn" style="margin-top:.5rem">IMPORT JSON</button>' +
    '</section>' +
    '<section class="settings-section"><h3>App</h3>' +
    '<button class="primary-action secondary" data-action="force-update">FORCE UPDATE</button>' +
    '<p class="quiet-note">Clears the offline copy and reloads from the network. Your kit and field notes are kept.</p>' +
    '<p class="quiet-note">' + esc(kit.sessions.length) + ' field note' + (kit.sessions.length === 1 ? '' : 's') + ' saved' +
      (storageLine ? ' · ' + esc(storageLine) : '') + '.</p>' +
    '</section>' +
    '<section class="settings-section"><h3>Danger Zone</h3>' +
    '<button class="primary-action danger" data-action="clear-data">CLEAR ALL LOCAL DATA</button>' +
    '<p class="quiet-note">This deletes your kit, sessions, and preferences. Cannot be undone.</p>' +
    '</section>' +
    '<section class="settings-section"><h3>Active Gear</h3>' +
    '<p class="kit-detail">' + esc(gear.camera.model) + ' \u00b7 ' + esc(gear.lens.model) + '</p>' +
    '<button class="text-action" data-screen="kit">Manage Gear \u2192</button>' +
    '</section>' +
    '<section class="settings-section"><h3>About</h3>' +
    '<p class="quiet-note">KADAR+ Field Alpha \u2014 Offline photography coach</p>' +
    '<p class="quiet-note">Version ' + esc(APP_VERSION) + ' \u00b7 Built for iPhone</p>' +
    '</section>');
}

function recreate() {
  if (recreateState.step === "import") return recreateImport();
  if (recreateState.step === "analyzing") return recreateAnalyzing();
  if (recreateState.step === "result") return recreateResult();
  return recreateImport();
}

function recreateImport() {
  return wrap('<section class="flow-heading"><button class="back" data-screen="home">\u2190 Back</button><p class="section-kicker">RECREATE</p><h1>Import a reference photo.</h1><p>KADAR+ will analyze it and adapt the look to your actual gear.</p></section><section class="import-area"><input type="file" id="ref-import" accept="image/*" hidden><button class="primary-action" id="pick-file">CHOOSE PHOTO <span>\u2192</span></button><p class="import-hint">Photos stay on this device — nothing is uploaded.</p></section><section class="import-note"><p class="section-kicker">WHAT HAPPENS NEXT</p><ol><li>Visual analysis (brightness, contrast, edges, color)</li><li>EXIF read (if present: camera, lens, focal length, aperture, shutter, ISO)</li><li>Gear adaptation \u2014 closest achievable setup with your camera and selected lens</li><li>Honest compromises listed</li></ol></section>');
}

function recreateAnalyzing() {
  return wrap('<section class="flow-heading"><p class="section-kicker">RECREATE</p><h1>Analyzing\u2026</h1></section><section class="analyzing-card"><div class="spinner"></div><p>Reading pixels & EXIF\u2026</p><p class="analyzing-sub">This runs entirely on your device.</p></section>');
}

function recreateResult() {
  const { adaptation, analysis, exif } = recreateState;
  if (!adaptation) return recreateImport();
  
  const reference = adaptation.reference;
  const compromises = adaptation.compromises.map((c) => '<p class="caution">' + esc(c) + "</p>").join("");
  const notes = adaptation.notes.map((n) => '<p class="caveat">' + esc(n) + "</p>").join("");

  const exifParts = [];
  if (exif) {
    const name = [exif.make, exif.model].filter(Boolean).join(" ").trim();
    if (name) exifParts.push(esc(name));
    if (exif.focalLength) exifParts.push(Math.round(exif.focalLength) + "mm");
    if (exif.aperture) exifParts.push("f/" + exif.aperture.toFixed(1));
    if (exif.shutter) exifParts.push(esc(formatShutter(exif.shutter)));
    if (exif.iso) exifParts.push("ISO " + exif.iso);
  }
  const exifInfo = exifParts.length
    ? '<p><strong>Reference EXIF:</strong> ' + exifParts.join(" \u00b7 ") + '</p>'
    : '<p class="caution">This file carries no exposure data. Screenshots and most social-media exports strip it \u2014 the original will have it.</p>';

  return wrap('<section class="flow-heading"><button class="back" data-screen="recreate">\u2190 New photo</button><p class="section-kicker">ADAPTED FOR YOUR KIT</p><h1>Closest achievable setup.</h1></section>'
    + photoPanel(recreateState.previewUrl, "Your reference. Compare it against what you get.")
    + '<section class="recommendation-card">'
    + '<div class="setting"><span>FOCAL LENGTH</span><strong>' + adaptation.recommendedFL + 'mm</strong><small>' + adaptation.equivalentFL + 'mm equivalent</small></div>'
    + '<div class="setting"><span>APERTURE</span><strong>f/' + adaptation.recommendedAperture + '</strong></div>'
    + '<div class="setting"><span>SHUTTER</span><strong>' + esc(formatShutter(adaptation.recommendedShutter)) + '</strong></div>'
    + '<div class="setting"><span>ISO</span><strong>ISO ' + adaptation.recommendedISO + '</strong></div>'
    + '</section>'
    + '<section class="why-card"><p class="section-kicker">WHAT THE REFERENCE SHOWS</p>'
    + '<p><strong>Exposure:</strong> EV ' + (Math.round(reference.ev * 10) / 10) + ' <small>(' + esc(reference.evSource) + ')</small></p>'
    + '<p><strong>Focal length:</strong> ' + (reference.focalLength ? Math.round(reference.focalLength) + 'mm <small>(' + esc(reference.focalSource) + ')</small>' : '<small>not recorded, and it cannot be recovered from the pixels</small>') + '</p>'
    + '<p><strong>Depth of field:</strong> ' + esc(analysis.dofCharacter) + ' <small>(estimated from edge detail)</small></p>'
    + '<p><strong>Motion:</strong> ' + esc(analysis.motionCharacter) + ' <small>(estimated from edge detail)</small></p>'
    + '<p><strong>Average brightness:</strong> ' + analysis.avgLuminance + ' of 255 \u00b7 <strong>aspect</strong> ' + esc(analysis.aspectRatio) + '</p>'
    + exifInfo
    + '</section>'
    + (notes ? '<section class="why-card"><p class="section-kicker">HOW MUCH TO TRUST THIS</p>' + notes + '</section>' : '')
    + '<section class="why-card"><p class="section-kicker">COMPROMISES</p>' + (compromises || '<p class="caveat">Nothing in the reference is out of reach for this kit.</p>') + '</section>'
    + '<section class="challenge-card"><p class="section-kicker">TRY THIS</p><h2>Recreate challenge</h2><p>Shoot the same scene type with these settings, then compare with the reference. What differs is the learning signal.</p></section>'
    + '<button class="primary-action" data-action="save-recreate">SAVE TO FIELD NOTES <span>\u2713</span></button>'
    + '<button class="secondary-action" data-screen="recreate">ANALYZE ANOTHER</button>');
}

function review() {
  if (reviewState.step === "import") return reviewImport();
  if (reviewState.step === "analyzing") return reviewAnalyzing();
  if (reviewState.step === "result") return reviewResult();
  return reviewImport();
}

function reviewImport() {
  return wrap('<section class="flow-heading"><button class="back" data-screen="home">\u2190 Back</button><p class="section-kicker">REVIEW</p><h1>Import your photo.</h1><p>KADAR+ reads EXIF, analyzes the image, and gives you technical feedback with a next experiment.</p></section><section class="import-area"><input type="file" id="review-import" accept="image/*" hidden><button class="primary-action" id="pick-review">CHOOSE PHOTO <span>\u2192</span></button><p class="import-hint">Supports JPEG with EXIF. Works offline.</p></section><section class="import-note"><p class="section-kicker">WHAT YOU GET</p><ol><li><strong>What you did</strong> \u2014 EXIF settings or visual estimate</li><li><strong>What worked</strong> \u2014 Technical choices that served the image</li><li><strong>Potential issues</strong> \u2014 Shake risk, diffraction, noise, exposure drift</li><li><strong>What to try next</strong> \u2014 One specific experiment for your next outing</li></ol></section>');
}

function reviewAnalyzing() {
  return wrap('<section class="flow-heading"><p class="section-kicker">REVIEW</p><h1>Analyzing\u2026</h1></section><section class="analyzing-card"><div class="spinner"></div><p>Reading EXIF & pixels\u2026</p><p class="analyzing-sub">This runs entirely on your device.</p></section>');
}

function reviewResult() {
  const { feedback, analysis, exif } = reviewState;
  if (!feedback) return reviewImport();
  
  const gear = activeGear(kit);
  const exifInfo = exif ? '<p><strong>Your EXIF:</strong> ' + esc(exif.make + ' ' + exif.model) + (exif.focalLength ? ' \u00b7 ' + exif.focalLength + 'mm' : '') + (exif.aperture ? ' \u00b7 f/' + exif.aperture.toFixed(1) : '') + (exif.shutter ? ' \u00b7 ' + formatShutter(exif.shutter) : '') + (exif.iso ? ' \u00b7 ISO ' + exif.iso : '') + '</p>' : '<p class="caution">No EXIF found \u2014 analysis is visual estimate only.</p>';
  
  const whatYouDid = feedback.whatYouDid.map(t => '<p>' + esc(t) + '</p>').join("");
  const whatWorked = feedback.whatWorked.map(t => '<p>' + esc(t) + '</p>').join("");
  const issues = feedback.potentialIssues.map(t => '<p class="caution">' + esc(t) + '</p>').join("");
  const nextExps = feedback.nextExperiments.map(t => '<p>' + esc(t) + '</p>').join("");
  
  return wrap('<section class="flow-heading"><button class="back" data-screen="review">\u2190 New photo</button><p class="section-kicker">YOUR REVIEW</p><h1>Technical feedback.</h1></section>'
    + photoPanel(reviewState.previewUrl, "The frame these notes are about.") + exifInfo + '<section class="why-card"><p class="section-kicker">WHAT YOU DID</p>' + whatYouDid + '</section><section class="why-card"><p class="section-kicker">WHAT WORKED</p>' + (whatWorked || '<p class="caveat">Add EXIF for detailed breakdown.</p>') + '</section><section class="why-card"><p class="section-kicker">POTENTIAL ISSUES</p>' + (issues || '<p class="caveat">No major technical issues detected.</p>') + '</section><section class="why-card"><p class="section-kicker">WHAT I\'D TRY NEXT</p>' + (nextExps || '<p class="caveat">No specific experiments generated.</p>') + '</section><section class="challenge-card"><p class="section-kicker">OPTIONAL EXPERIMENT</p><h2>' + esc(feedback.optionalExperiment) + '</h2></section><button class="primary-action" data-action="save-review">SAVE TO FIELD NOTES <span>\u2713</span></button><button class="secondary-action" data-screen="review">REVIEW ANOTHER</button>');
}

// formatShutter now comes from photo-math.js, imported at the top of this file.
// It used to be defined here and again in review.js, and the two had drifted.

// Maps a stored camera back onto the setup form's fields. Cameras created
// before gear.js have no sensorFormatKey, so the format is recovered from the
// crop factor rather than showing an empty dropdown.
function cameraToFields(camera) {
  const key = camera.sensorFormatKey
    || Object.keys(sensorFormats).find((name) => sensorFormats[name].cropFactor === camera.cropFactor)
    || "";
  return {
    name: gearLabel(camera),
    sensorFormat: key,
    hasStabilisation: camera.hasInBodyStabilization === true,
    // Carried through so editing the name never silently replaces a verified
    // ISO range with the generic default for the sensor size.
    isoMinimum: camera.standardISOMinimum,
    isoMaximum: camera.standardISOMaximum
  };
}

function setFieldValue(selector, value) {
  const element = document.querySelector(selector);
  if (element) element.value = value === undefined || value === null ? "" : String(value);
}

function setFieldChecked(selector, checked) {
  const element = document.querySelector(selector);
  if (element) element.checked = checked === true;
}

function applyCatalogChoice(kind, item) {
  if (kind === "camera") {
    setFieldValue("#gear-name", item.name);
    setFieldValue("#gear-sensor", item.sensorFormat);
    setFieldChecked("#gear-ibis", item.hasStabilisation);
    // Blank where the catalogue does not state one, so the sensor default
    // applies rather than a figure nobody checked.
    setFieldValue("#gear-iso-min", item.isoMinimum);
    setFieldValue("#gear-iso-max", item.isoMaximum);
    updateIsoPlaceholders();
  } else {
    setFieldValue("#lens-name", item.name);
    setFieldValue("#lens-min", item.focalMinimum);
    setFieldValue("#lens-max", item.focalMaximum);
    setFieldValue("#lens-aperture", item.widestAperture);
    setFieldValue("#lens-aperture-long", item.widestApertureLong);
    setFieldChecked("#lens-ois", item.hasStabilisation);
  }

  const search = document.querySelector("#gear-search");
  const matches = document.querySelector("#gear-matches");
  if (search) search.value = "";
  if (matches) {
    matches.innerHTML = '<li class="gear-filled">Filled in from the list. Check it against your gear and change anything that is wrong.</li>';
  }
}

// The ISO placeholders show the default for the chosen sensor size, so they
// have to follow the dropdown. Done by hand because re-rendering the form
// would throw away focus and the caret mid-typing.
function updateIsoPlaceholders() {
  const key = document.querySelector("#gear-sensor")?.value;
  const format = sensorFormats[key];
  const min = document.querySelector("#gear-iso-min");
  const max = document.querySelector("#gear-iso-max");
  if (min) min.placeholder = String(format ? format.isoMinimum : 100);
  if (max) max.placeholder = String(format ? format.isoMaximum : 25600);
}

function bindGearSearch(kind) {
  const search = document.querySelector("#gear-search");
  const list = document.querySelector("#gear-matches");
  if (!search || !list) return;

  const source = kind === "camera" ? catalogCameras : catalogLenses;

  // Rewrites only the results list. A full render() would replace #app and the
  // search box would lose focus on every keystroke.
  search.addEventListener("input", () => {
    const matches = matchGear(source, search.value);
    if (matches.length === 0) {
      list.innerHTML = search.value.trim().length >= 2
        ? '<li class="gear-none">Nothing matching. Type the details in below instead.</li>'
        : "";
      return;
    }

    list.innerHTML = matches.map((item, index) => {
      const detail = kind === "camera"
        ? describeCatalogCamera(item, sensorFormats)
        : describeCatalogLens(item);
      return '<li><button type="button" class="gear-match" data-match="' + index + '">'
        + '<strong>' + esc(item.name) + '</strong><span>' + esc(detail) + '</span></button></li>';
    }).join("");

    list.querySelectorAll("[data-match]").forEach((button) => {
      button.addEventListener("click", () => {
        haptic("selection");
        applyCatalogChoice(kind, matches[Number(button.dataset.match)]);
      });
    });
  });

  document.querySelector("#gear-sensor")?.addEventListener("change", updateIsoPlaceholders);
}

function bindSetup() {
  // Which catalogue the search uses depends on which form is on screen.
  if (document.querySelector("#gear-name")) bindGearSearch("camera");
  else if (document.querySelector("#lens-name")) bindGearSearch("lens");

  document.querySelector("[data-action='setup-start']")?.addEventListener("click", () => {
    haptic("medium");
    setupState = { step: "camera", error: null, values: {}, camera: null };
    render();
  });

  document.querySelector("[data-action='setup-camera']")?.addEventListener("click", () => {
    const values = readCameraFields();
    const problem = describeCameraProblem(values);
    setupState.values = values;
    if (problem) {
      setupState.error = problem;
      haptic("heavy");
      render();
      return;
    }
    haptic("medium");
    setupState = { step: "lens", error: null, values: {}, camera: values };
    render();
  });

  document.querySelector("[data-action='setup-back']")?.addEventListener("click", () => {
    haptic("light");
    setupState = { step: "camera", error: null, values: setupState.camera ?? {}, camera: setupState.camera };
    render();
  });

  document.querySelector("[data-action='setup-lens']")?.addEventListener("click", async () => {
    const values = readLensFields();
    const problem = describeLensProblem(values);
    setupState.values = values;
    if (problem) {
      setupState.error = problem;
      haptic("heavy");
      render();
      return;
    }

    const camera = createCamera(setupState.camera);
    const lens = createLens(values);
    kit.cameras = [camera];
    kit.lenses = [lens];
    kit.activeCameraID = camera.id;
    kit.activeLensID = lens.id;
    kit.hasCompletedOnboarding = true;

    haptic("medium");
    await save();
    setupState = { step: "welcome", error: null, values: {}, camera: null };
    currentScreen = "home";
    render();
  });
}

function bindKitEditing() {
  document.querySelector("[data-action='edit-camera']")?.addEventListener("click", () => {
    haptic("light");
    kitState = { editing: "camera", error: null, values: cameraToFields(activeGear(kit).camera) };
    render();
  });

  document.querySelector("[data-action='add-lens']")?.addEventListener("click", () => {
    haptic("light");
    kitState = { editing: "lens", error: null, values: {} };
    render();
  });

  document.querySelector("[data-action='cancel-edit']")?.addEventListener("click", () => {
    haptic("light");
    kitState = { editing: null, error: null, values: {} };
    render();
  });

  document.querySelector("[data-action='save-camera']")?.addEventListener("click", async () => {
    const values = readCameraFields();
    const problem = describeCameraProblem(values);
    kitState.values = values;
    if (problem) {
      kitState.error = problem;
      haptic("heavy");
      render();
      return;
    }
    // Keep the existing id so activeCameraID and saved field notes still resolve.
    const previous = activeGear(kit).camera;
    const updated = { ...createCamera(values), id: previous.id };
    kit.cameras = kit.cameras.map((camera) => (camera.id === previous.id ? updated : camera));

    haptic("medium");
    await save();
    kitState = { editing: null, error: null, values: {} };
    render();
  });

  document.querySelector("[data-action='save-lens']")?.addEventListener("click", async () => {
    const values = readLensFields();
    const problem = describeLensProblem(values);
    kitState.values = values;
    if (problem) {
      kitState.error = problem;
      haptic("heavy");
      render();
      return;
    }
    const lens = createLens(values);
    kit.lenses = [...kit.lenses, lens];
    kit.activeLensID = lens.id; // you almost certainly want to use what you just added

    haptic("medium");
    await save();
    kitState = { editing: null, error: null, values: {} };
    render();
  });

  document.querySelectorAll("[data-select-lens]").forEach((element) => {
    element.addEventListener("click", async () => {
      haptic("selection");
      kit.activeLensID = element.dataset.selectLens;
      await save();
      render();
    });
  });

  document.querySelectorAll("[data-remove-lens]").forEach((element) => {
    element.addEventListener("click", async () => {
      const id = element.dataset.removeLens;
      const lens = kit.lenses.find((item) => item.id === id);
      if (!lens) return;
      if (kit.lenses.length <= 1) return; // never leave the kit with no lens
      if (!confirm('Remove "' + gearLabel(lens) + '" from your kit?')) return;

      kit.lenses = kit.lenses.filter((item) => item.id !== id);
      if (kit.activeLensID === id) kit.activeLensID = kit.lenses[0].id;

      haptic("medium");
      await save();
      render();
    });
  });
}

function bindNotes() {
  document.querySelectorAll("[data-open-note]").forEach((element) => {
    element.addEventListener("click", async () => {
      const session = kit.sessions.find((item) => item.id === element.dataset.openNote);
      if (!session) return;
      haptic("selection");

      // The picture is read before rendering, because render() is synchronous
      // and an object URL cannot be conjured from a blob that has not arrived.
      closeNote();
      const blob = await loadThumbnail(session.id);
      noteState = {
        session,
        photoUrl: blob ? URL.createObjectURL(blob) : null
      };
      currentScreen = "note";
      render();
    });
  });

  document.querySelector("[data-action='close-note']")?.addEventListener("click", () => {
    haptic("light");
    closeNote();
    currentScreen = "history";
    render();
  });

  document.querySelector("[data-action='delete-note']")?.addEventListener("click", async () => {
    const session = noteState.session;
    if (!session) return;
    if (!confirm("Delete this field note? This cannot be undone.")) return;

    haptic("medium");
    kit.sessions = kit.sessions.filter((item) => item.id !== session.id);
    await save();
    // Only after the note is gone, so a failed image delete cannot leave a note
    // pointing at a picture that is no longer there.
    await deleteThumbnail(session.id);
    storageLine = null;

    closeNote();
    currentScreen = "history";
    render();
  });
}

// Real figures from the browser rather than an estimate. Read once and cached,
// because render() runs on every tap and this is an async call.
async function refreshStorageLine() {
  const usage = await storageUsage();
  if (!usage || !usage.quotaBytes) { storageLine = ""; return; }
  const usedMB = usage.usedBytes / 1024 / 1024;
  const quotaMB = usage.quotaBytes / 1024 / 1024;
  storageLine = usedMB < 1
    ? Math.round(usage.usedBytes / 1024) + " KB used of about " + Math.round(quotaMB) + " MB available"
    : usedMB.toFixed(1) + " MB used of about " + Math.round(quotaMB) + " MB available";
  if (currentScreen === "settings") render();
}

function bind() {
  document.querySelectorAll("[data-screen]").forEach((button) => button.addEventListener("click", () => { haptic("selection"); currentScreen = button.dataset.screen; render(); }));
  document.querySelectorAll("[data-filter]").forEach((button) => button.addEventListener("click", () => { haptic("selection"); historyFilter = button.dataset.filter; render(); }));
  bindSetup();
  bindKitEditing();
  bindNotes();
  if (currentScreen === "settings" && storageLine === null) refreshStorageLine();
  document.querySelectorAll("[data-choice]").forEach((button) => button.addEventListener("click", () => { haptic("light"); draft[button.dataset.choice] = button.dataset.value; render(); }));
  document.querySelector("[data-action='recommend']")?.addEventListener("click", () => { haptic("medium"); currentScreen = "result"; render(); });
  document.querySelector("[data-action='save-session']")?.addEventListener("click", async () => { haptic("medium"); const gear = activeGear(kit); kit.sessions.push({ id: crypto.randomUUID(), createdAt: new Date().toISOString(), ...draft, recommendation: recommend({ ...draft, camera: gear.camera, lens: gear.lens }) }); await save(); currentScreen = "history"; render(); });
  
  const pickBtn = document.querySelector("#pick-file");
  if (pickBtn) pickBtn.addEventListener("click", () => { haptic("light"); document.querySelector("#ref-import").click(); });
  const fileInput = document.querySelector("#ref-import");
  if (fileInput) fileInput.addEventListener("change", handleFileSelect);
  
  const pickReviewBtn = document.querySelector("#pick-review");
  if (pickReviewBtn) pickReviewBtn.addEventListener("click", () => { haptic("light"); document.querySelector("#review-import").click(); });
  const reviewInput = document.querySelector("#review-import");
  if (reviewInput) reviewInput.addEventListener("change", handleReviewFileSelect);
  
  document.querySelector("[data-action='save-recreate']")?.addEventListener("click", async () => {
    const { adaptation, analysis, exif } = recreateState;
    if (!adaptation) return;
    const sessionId = crypto.randomUUID();
    kit.sessions.push({
      id: sessionId,
      createdAt: new Date().toISOString(),
      type: "recreate",
      subject: "reference",
      goal: "recreate",
      light: "analyzed",
      support: "handheld",
      recommendation: {
        focalLengthDisplay: adaptation.recommendedFL + 'mm',
        equivalentFocalLengthDisplay: adaptation.equivalentFL + 'mm equivalent',
        apertureDisplay: 'f/' + adaptation.recommendedAperture,
        // recommendedShutter is seconds now, not a pre-formatted string.
        shutter: formatShutter(adaptation.recommendedShutter),
        isoStrategy: 'ISO ' + adaptation.recommendedISO,
        focusMode: 'Single AF',
        stabilization: 'As needed',
        reasons: ['Adapted from reference photo analysis'],
        compromises: adaptation.compromises,
        caveat: adaptation.reference.evSource === 'read from EXIF'
          ? 'Exposure read from the reference EXIF \u2014 confirm framing with your meter.'
          : 'Exposure estimated from image brightness \u2014 confirm with your meter.'
      },
      referenceAnalysis: analysis,
      referenceExif: exif
    });
    await save();
    if (analysis?.thumbnail) await saveThumbnail(sessionId, analysis.thumbnail);
    currentScreen = "history";
    render();
  });

  document.querySelector("[data-action='save-review']")?.addEventListener("click", async () => {
    const { feedback, analysis, exif } = reviewState;
    if (!feedback) return;
    const gear = activeGear(kit);
    const sessionId = crypto.randomUUID();
    kit.sessions.push({
      id: sessionId,
      createdAt: new Date().toISOString(),
      type: "review",
      subject: "review",
      goal: "review",
      light: "analyzed",
      support: "handheld",
      recommendation: {
        focalLengthDisplay: exif?.focalLength ? exif.focalLength + 'mm' : '\u2014',
        equivalentFocalLengthDisplay: exif?.focalLength ? Math.round(exif.focalLength * (gear.camera.cropFactor || 1)) + 'mm eq' : '\u2014',
        apertureDisplay: exif?.aperture ? 'f/' + exif.aperture.toFixed(1) : '\u2014',
        shutter: exif?.shutter ? formatShutter(exif.shutter) : '\u2014',
        isoStrategy: exif?.iso ? 'ISO ' + exif.iso : '\u2014',
        focusMode: '\u2014',
        stabilization: '\u2014',
        reasons: feedback.whatWorked,
        compromises: feedback.potentialIssues,
        caveat: feedback.optionalExperiment
      },
      reviewFeedback: feedback,
      reviewAnalysis: analysis,
      reviewExif: exif
    });
    await save();
    if (analysis?.thumbnail) await saveThumbnail(sessionId, analysis.thumbnail);
    currentScreen = "history";
    render();
  });
  
  document.querySelector("[data-action='export']")?.addEventListener("click", () => {
    const json = JSON.stringify(kit, null, 2);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "kadar-plus-backup-" + new Date().toISOString().slice(0,10) + ".json";
    a.click();
    URL.revokeObjectURL(url);
  });
  
  document.querySelector("#import-btn")?.addEventListener("click", () => document.querySelector("#import-file").click());
  document.querySelector("#import-file")?.addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    // The previous version checked only that `cameras` and `lenses` existed and
    // then assigned the parsed object straight to `kit`. Anything else in the
    // file — a missing activeLensID, sessions that are not an array — bricked
    // the app on the next load with no way to recover from inside the UI.
    const previous = kit;
    try {
      const imported = JSON.parse(await file.text());
      const problem = describeKitProblem(imported);
      if (problem) {
        alert("That file is not a KADAR+ backup: " + problem);
        return;
      }

      kit = normaliseKit(imported);
      await save();
      if (lastSaveFailed) {
        kit = previous;            // roll back rather than leave a half-applied state
        render();
        return;
      }
      // The incoming notes have their own ids, so anything still in the photo
      // store belongs to notes that no longer exist and would sit there forever.
      await deleteAllThumbnails();
      storageLine = null;
      render();
      alert("Imported " + kit.sessions.length + " field note" + (kit.sessions.length === 1 ? "" : "s")
        + ". Photos are not included in a backup file, so reopened notes will be text only.");
    } catch (err) {
      kit = previous;
      render();
      alert("Import failed: " + err.message);
    } finally {
      e.target.value = "";
    }
  });
  
  document.querySelector("[data-action='force-update']")?.addEventListener("click", async () => {
    haptic("medium");
    await window.kadarReset();
  });

  document.querySelector("[data-action='clear-data']")?.addEventListener("click", async () => {
    if (confirm("Delete ALL local data? This cannot be undone.")) {
      kit = createInitialKit(kit.deviceName);
      await save();
      await deleteAllThumbnails();
    storageLine = null;
      closeNote();
      currentScreen = "home";
      render();
    }
  });
  
}

async function handleFileSelect(e) {
  const file = e.target.files[0];
  if (!file) return;
  recreateState.step = "analyzing";
  recreateState.file = file;
  setPreview(recreateState, file);
  render();
  
  try {
    const [analysis, exif] = await Promise.all([
      analyzeReferenceImage(file),
      readEXIF(file)
    ]);
    const gear = activeGear(kit);
    const adaptation = adaptToGear(analysis, exif, gear.camera, gear.lens);
    recreateState.analysis = analysis;
    recreateState.exif = exif;
    recreateState.adaptation = adaptation;
    recreateState.step = "result";
    render();
  } catch (err) {
    console.error(err);
    alert("Could not analyze image: " + err.message);
    recreateState.step = "import";
    render();
  }
}

async function handleReviewFileSelect(e) {
  const file = e.target.files[0];
  if (!file) return;
  reviewState.step = "analyzing";
  reviewState.file = file;
  setPreview(reviewState, file);
  render();
  
  try {
    const [analysis, exif] = await Promise.all([
      analyzeReferenceImage(file),
      readEXIF(file)
    ]);
    const gear = activeGear(kit);
    const feedback = evaluatePhoto(analysis, exif, gear.camera, gear.lens);
    reviewState.analysis = analysis;
    reviewState.exif = exif;
    reviewState.feedback = feedback;
    reviewState.step = "result";
    render();
  } catch (err) {
    console.error(err);
    alert("Could not analyze image: " + err.message);
    reviewState.step = "import";
    render();
  }
}

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./service-worker.js").catch((error) => {
    console.warn("Service worker registration failed:", error);
  });
  navigator.serviceWorker.addEventListener("controllerchange", renderOfflineIndicator);
}

// Escape hatch: clears every cache and unregisters the worker, then reloads.
// Reachable from Settings, and from the console as kadarReset().
window.kadarReset = async function kadarReset() {
  if ("serviceWorker" in navigator) {
    const registrations = await navigator.serviceWorker.getRegistrations();
    await Promise.all(registrations.map((registration) => registration.unregister()));
  }
  if ("caches" in window) {
    const keys = await caches.keys();
    await Promise.all(keys.map((key) => caches.delete(key)));
  }
  window.location.reload();
};

render();