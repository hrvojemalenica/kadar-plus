import assert from "node:assert/strict";
import test from "node:test";
import {
  createCamera,
  createLens,
  describeCameraProblem,
  describeLensProblem,
  gearLabel,
  hasUsableGear,
  sensorFormats
} from "../gear.js";
import { recommend } from "../engine.js";
import { adaptToGear } from "../recreate.js";
import { evaluatePhoto } from "../review.js";

// The kit this is being built for.
const a6700 = { name: "Sony a6700", sensorFormat: "aps-c", hasStabilisation: true };
const sigma1850 = {
  name: "Sigma 18-50mm F2.8 DC DN",
  focalMinimum: 18,
  focalMaximum: 50,
  widestAperture: 2.8,
  hasStabilisation: false
};

test("picking a sensor format supplies the crop factor, so nobody types one", () => {
  assert.equal(createCamera(a6700).cropFactor, 1.5);
  assert.equal(createCamera({ ...a6700, sensorFormat: "full-frame" }).cropFactor, 1);
  assert.equal(createCamera({ ...a6700, sensorFormat: "micro-four-thirds" }).cropFactor, 2);
});

test("a created camera carries every field the engine reads", () => {
  const camera = createCamera(a6700);
  for (const field of ["id", "model", "sensorFormat", "cropFactor",
                       "hasInBodyStabilization", "standardISOMinimum", "standardISOMaximum"]) {
    assert.ok(camera[field] !== undefined, `camera is missing ${field}`);
  }
  assert.equal(camera.hasInBodyStabilization, true);
  assert.ok(camera.standardISOMaximum > camera.standardISOMinimum);
});

test("a created lens carries every field the engine reads", () => {
  const lens = createLens(sigma1850);
  for (const field of ["id", "model", "focalLength", "focalLengthMinimum", "focalLengthMaximum",
                       "maximumAperture", "maximumApertureValue", "minimumApertureValue",
                       "hasOpticalStabilization"]) {
    assert.ok(lens[field] !== undefined, `lens is missing ${field}`);
  }
  assert.equal(lens.focalLengthMinimum, 18);
  assert.equal(lens.focalLengthMaximum, 50);
  assert.equal(lens.maximumApertureValue, 2.8);
  assert.equal(lens.hasOpticalStabilization, false);
});

test("a zoom and a prime get readable focal length labels", () => {
  assert.equal(createLens(sigma1850).focalLength, "18–50mm");
  assert.equal(createLens({ ...sigma1850, focalMinimum: 35, focalMaximum: 35 }).focalLength, "35mm");
});

test("narrowest aperture defaults rather than being asked for on first run", () => {
  const lens = createLens(sigma1850);
  assert.ok(lens.minimumApertureValue >= 16, "expected a sane default like f/22");
  assert.ok(lens.minimumApertureValue > lens.maximumApertureValue);
  // But it can be given explicitly.
  assert.equal(createLens({ ...sigma1850, narrowestAperture: 16 }).minimumApertureValue, 16);
});

test("ids are unique, so two lenses cannot collide in the picker", () => {
  const a = createLens(sigma1850);
  const b = createLens(sigma1850);
  assert.notEqual(a.id, b.id);
});

// --- validation -----------------------------------------------------------

test("a good camera and lens report no problem", () => {
  assert.equal(describeCameraProblem(a6700), null);
  assert.equal(describeLensProblem(sigma1850), null);
});

test("camera problems are stated in words a person can act on", () => {
  assert.match(describeCameraProblem({ ...a6700, name: "" }), /name/i);
  assert.match(describeCameraProblem({ ...a6700, name: "   " }), /name/i);
  assert.match(describeCameraProblem({ ...a6700, sensorFormat: "medium-format" }), /sensor/i);
  assert.match(describeCameraProblem(null), /camera/i);
});

test("lens problems are stated in words a person can act on", () => {
  assert.match(describeLensProblem({ ...sigma1850, name: "" }), /name/i);
  assert.match(describeLensProblem({ ...sigma1850, focalMinimum: 0 }), /focal/i);
  assert.match(describeLensProblem({ ...sigma1850, focalMinimum: 50, focalMaximum: 18 }), /shortest|longest/i);
  assert.match(describeLensProblem({ ...sigma1850, widestAperture: 0 }), /aperture/i);
  assert.match(describeLensProblem({ ...sigma1850, widestAperture: 2.8, narrowestAperture: 1.4 }), /aperture/i);
  assert.match(describeLensProblem(null), /lens/i);
});

test("absurd but typo-shaped numbers are refused", () => {
  // 1800mm instead of 18mm, f/280 instead of f/2.8 — a slipped decimal point
  // silently corrupts every recommendation, so it is worth catching.
  assert.ok(describeLensProblem({ ...sigma1850, focalMaximum: 5000 }));
  assert.ok(describeLensProblem({ ...sigma1850, widestAperture: 280 }));
});

// --- the empty state ------------------------------------------------------

test("hasUsableGear is false until there is a camera AND a lens selected", () => {
  assert.equal(hasUsableGear(null), false);
  assert.equal(hasUsableGear({}), false);
  assert.equal(hasUsableGear({ cameras: [], lenses: [] }), false);

  const camera = createCamera(a6700);
  const lens = createLens(sigma1850);
  assert.equal(hasUsableGear({ cameras: [camera], lenses: [], activeCameraID: camera.id }), false);
  assert.equal(
    hasUsableGear({ cameras: [camera], lenses: [lens], activeCameraID: camera.id, activeLensID: lens.id }),
    true
  );
  // A selection pointing at gear that is not there is not usable gear.
  assert.equal(
    hasUsableGear({ cameras: [camera], lenses: [lens], activeCameraID: camera.id, activeLensID: "gone" }),
    false
  );
});

test("gearLabel does not leave a stray space when there is no brand field", () => {
  assert.equal(gearLabel({ manufacturer: "", model: "Sony a6700" }), "Sony a6700");
  assert.equal(gearLabel({ manufacturer: "Fujifilm", model: "X-T5" }), "Fujifilm X-T5");
  assert.equal(gearLabel(null), "");
});

// --- the whole point: the engine must accept it ---------------------------

test("the engine produces a recommendation for the a6700 and the Sigma", () => {
  const camera = createCamera(a6700);
  const lens = createLens(sigma1850);
  const result = recommend({
    camera, lens, subject: "landscape", goal: "everything-sharp",
    light: "overcast", support: "handheld"
  });

  assert.ok(result.focalLength >= 18 && result.focalLength <= 50, "focal length outside the Sigma's range");
  assert.ok(result.apertureDisplay, "no aperture returned");
  assert.equal(result.equivalentFocalLengthDisplay.includes(String(Math.round(result.focalLength * 1.5))), true);
});

test("the engine never suggests an aperture the Sigma cannot open to", () => {
  const camera = createCamera(a6700);
  const lens = createLens(sigma1850);
  const isolate = recommend({
    camera, lens, subject: "people", goal: "subject-isolated",
    light: "overcast", support: "handheld"
  });
  const value = Number.parseFloat(isolate.apertureDisplay.replace("f/", ""));
  assert.ok(value >= 2.8, `suggested f/${value}, wider than the lens opens`);
});

test("recreate and review accept created gear without special-casing", () => {
  const camera = createCamera(a6700);
  const lens = createLens(sigma1850);
  const analysis = {
    estimatedEV: 10, dofCharacter: "medium", motionCharacter: "frozen",
    avgLuminance: 110, contrast: 80, edgeStrength: 50, aspectRatio: "1.50"
  };
  const exif = { aperture: 2.8, shutter: 1 / 250, iso: 400, focalLength: 35 };

  const adaptation = adaptToGear(analysis, exif, camera, lens);
  assert.equal(adaptation.recommendedISO, 400);
  assert.equal(adaptation.equivalentFL, Math.round(adaptation.recommendedFL * 1.5));

  const feedback = evaluatePhoto(analysis, exif, camera, lens);
  assert.ok(Array.isArray(feedback.whatYouDid) && feedback.whatYouDid.length > 0);
});

test("the body's IBIS is credited even though this lens has no stabilisation", () => {
  const camera = createCamera(a6700);
  const lens = createLens(sigma1850);
  assert.equal(camera.hasInBodyStabilization, true);
  assert.equal(lens.hasOpticalStabilization, false);

  // A slow handheld shutter should not be flagged as harshly as on an
  // unstabilised body: the a6700 has IBIS even though the Sigma does not.
  const feedback = evaluatePhoto(
    { estimatedEV: 8, dofCharacter: "medium", motionCharacter: "frozen",
      avgLuminance: 90, contrast: 80, edgeStrength: 50, aspectRatio: "1.50" },
    { aperture: 2.8, shutter: 1 / 40, iso: 800, focalLength: 35 },
    camera, lens
  );
  const shakeWarnings = feedback.potentialIssues.filter((t) => /shake|handheld guideline/i.test(t));
  assert.equal(shakeWarnings.length, 0, "1/40 at 35mm on a stabilised body should not be called shaky");
});

test("every sensor format is usable, not just the two kits we own", () => {
  for (const key of Object.keys(sensorFormats)) {
    const camera = createCamera({ name: "Test body", sensorFormat: key, hasStabilisation: false });
    assert.equal(describeCameraProblem({ name: "Test body", sensorFormat: key, hasStabilisation: false }), null);
    assert.ok(camera.cropFactor > 0, `${key} has no crop factor`);
    assert.ok(sensorFormats[key].label, `${key} has no label for the dropdown`);
  }
});

test("an explicit ISO range is kept, not overwritten by the sensor default", () => {
  // The X-T5 is APS-C but tops out at 12800, not the 32000 the APS-C default
  // assumes. Editing that camera's name must not quietly widen its ISO range,
  // or the app starts recommending ISO the body does not have.
  const camera = createCamera({ ...a6700, isoMinimum: 125, isoMaximum: 12800 });
  assert.equal(camera.standardISOMinimum, 125);
  assert.equal(camera.standardISOMaximum, 12800);

  // Blank still falls back to the sensor default.
  const defaulted = createCamera(a6700);
  assert.equal(defaulted.standardISOMinimum, sensorFormats["aps-c"].isoMinimum);
  assert.equal(defaulted.standardISOMaximum, sensorFormats["aps-c"].isoMaximum);
});

test("a nonsensical ISO range is refused rather than silently ignored", () => {
  assert.ok(describeCameraProblem({ ...a6700, isoMinimum: 12800, isoMaximum: 100 }));
  assert.ok(describeCameraProblem({ ...a6700, isoMaximum: 99999999 }));
});
