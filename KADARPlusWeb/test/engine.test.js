import test from "node:test";
import assert from "node:assert/strict";
import { seedGear } from "../core.js";
import { recommend } from "../engine.js";

function request(overrides = {}) {
  return {
    subject: "landscape",
    goal: "everything-sharp",
    light: "overcast",
    support: "handheld",
    camera: seedGear.camera,
    lens: seedGear.lenses[0],
    ...overrides
  };
}

test("landscape recommendation stays within the selected zoom's verified range", () => {
  const result = recommend(request());

  assert.equal(result.focalLength, 16);
  assert.equal(result.aperture, 8);
  assert.equal(result.shutter, "1/250");
  assert.equal(result.isoStrategy, "Auto ISO 125–800");
  assert.equal(result.equivalentFocalLengthDisplay, "24mm equivalent");
});

test("isolation with the 35mm prime uses its verified widest aperture", () => {
  const result = recommend(request({
    subject: "people",
    goal: "subject-isolated",
    lens: seedGear.lenses[1]
  }));

  assert.equal(result.focalLength, 35);
  assert.equal(result.apertureDisplay, "f/2");
  assert.equal(result.equivalentFocalLength, 53);
  assert.equal(result.compromises.length, 0);
});

test("freeze motion prioritizes a fast shutter and continuous autofocus", () => {
  const result = recommend(request({ subject: "wildlife", goal: "freeze-motion", light: "low-light" }));

  assert.equal(result.shutter, "1/2000");
  assert.equal(result.focusMode, "Continuous AF");
  assert.match(result.isoStrategy, /6400/);
  assert.match(result.stabilization, /shutter speed/);
});

test("intentional motion warns when requested handheld", () => {
  const result = recommend(request({ subject: "water", goal: "show-motion", support: "handheld" }));

  assert.equal(result.shutter, "1/15");
  assert.equal(result.compromises.length, 1);
  assert.match(result.compromises[0], /tripod/);
});

test("intentional motion on a tripod can recommend a longer shutter", () => {
  const result = recommend(request({ subject: "water", goal: "show-motion", support: "tripod" }));

  assert.equal(result.shutter, "1/4");
  assert.equal(result.compromises.length, 0);
});

test("the engine never returns an aperture outside a restrictive lens", () => {
  const restrictiveLens = { ...seedGear.lenses[0], maximumApertureValue: 5.6, minimumApertureValue: 16 };
  const result = recommend(request({ goal: "subject-isolated", lens: restrictiveLens }));

  assert.equal(result.aperture, 5.6);
});

test("the engine rejects incomplete requests instead of guessing", () => {
  assert.throws(
    () => recommend(request({ goal: "not-a-goal" })),
    /supported visual goal/
  );
});

// --- variable-aperture zooms ----------------------------------------------

const kitZoom = {
  id: "kit-18-135",
  model: "18-135mm F3.5-5.6",
  focalLength: "18–135mm",
  focalLengthMinimum: 18,
  focalLengthMaximum: 135,
  maximumAperture: "f/3.5",
  maximumApertureValue: 3.5,
  maximumApertureValueLong: 5.6,
  minimumApertureValue: 22,
  hasOpticalStabilization: true
};

function apertureOf(result) {
  return Number.parseFloat(result.apertureDisplay.replace("f/", ""));
}

test("a kit zoom is never told to shoot wide open at the long end", () => {
  // subject-isolated drives the engine to the longest focal length and the
  // widest aperture. On an 18-135mm f/3.5-5.6 that used to produce f/3.5 at
  // 135mm, which the lens physically cannot do.
  const result = recommend(request({ goal: "subject-isolated", lens: kitZoom }));

  assert.equal(result.focalLength, 135);
  assert.ok(
    apertureOf(result) >= 5.6,
    `recommended f/${apertureOf(result)} at 135mm, wider than the lens's f/5.6 there`
  );
});

test("the same lens can still use its wide end properly", () => {
  // landscape picks the wide end, where f/3.5 really is available.
  const result = recommend(request({ subject: "landscape", goal: "subject-isolated", lens: kitZoom }));
  assert.ok(apertureOf(result) >= 3.5);
});

test("the zoom-position compromise is stated, not left implicit", () => {
  const result = recommend(request({ goal: "subject-isolated", lens: kitZoom }));
  assert.ok(
    result.compromises.some((line) => line.includes("135mm") && line.includes("3.5")),
    "nothing told the user the aperture is limited by where the zoom is set"
  );
});

test("a constant-aperture zoom gains no spurious compromise", () => {
  const sigma = { ...kitZoom, model: "18-50mm F2.8", focalLengthMaximum: 50, maximumApertureValue: 2.8, maximumApertureValueLong: 2.8 };
  const result = recommend(request({ goal: "subject-isolated", lens: sigma }));

  assert.equal(apertureOf(result), 2.8);
  assert.ok(
    !result.compromises.some((line) => line.includes("Zoom back")),
    "a constant f/2.8 zoom was told its aperture varies"
  );
});

test("lenses saved before the long-end figure existed behave as constant aperture", () => {
  const legacy = { ...kitZoom };
  delete legacy.maximumApertureValueLong;
  const explicit = { ...kitZoom, maximumApertureValueLong: 3.5 };

  const fromLegacy = recommend(request({ goal: "subject-isolated", lens: legacy }));
  const fromExplicit = recommend(request({ goal: "subject-isolated", lens: explicit }));

  assert.equal(apertureOf(fromLegacy), apertureOf(fromExplicit));
  // f/3.5 is not a full stop, so the engine snaps to f/4 — the nearest stop
  // that is not wider than the lens opens. Never wider is the property here.
  assert.ok(apertureOf(fromLegacy) >= 3.5);
  assert.ok(!fromLegacy.compromises.some((line) => line.includes("Zoom back")));
});

test("wide open means the lens's real maximum, not the next full stop narrower", () => {
  // f/6.3 is a third of a stop more light than f/8, and it is what the lens
  // actually gives at 150mm.
  const zoom = { ...kitZoom, focalLengthMaximum: 150, maximumApertureValue: 3.5, maximumApertureValueLong: 6.3 };
  const result = recommend(request({ goal: "subject-isolated", lens: zoom }));

  assert.equal(result.focalLength, 150);
  assert.equal(apertureOf(result), 6.3);
});

test("a lens whose maximum is already a full stop is unchanged", () => {
  const sigma = { ...kitZoom, focalLengthMaximum: 50, maximumApertureValue: 2.8, maximumApertureValueLong: 2.8 };
  assert.equal(apertureOf(recommend(request({ goal: "subject-isolated", lens: sigma }))), 2.8);
});

test("wide open is still never wider than the lens allows", () => {
  for (const long of [2.8, 3.5, 4, 5.6, 6.3, 8]) {
    const zoom = { ...kitZoom, maximumApertureValueLong: long };
    const value = apertureOf(recommend(request({ goal: "subject-isolated", lens: zoom })));
    assert.ok(value >= long - 0.05, `recommended f/${value} where the lens gives f/${long}`);
  }
});
