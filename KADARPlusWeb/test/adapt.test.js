import assert from "node:assert/strict";
import test from "node:test";
import { adaptToGear } from "../recreate.js";
import { seedGear } from "../core.js";

const camera = seedGear.camera;               // X-T5, APS-C, crop 1.5, ISO 125-12800
const zoom = seedGear.lenses[0];              // XF 16-80mm f/4
const prime = seedGear.lenses[1];             // XF 35mm f/2

// A neutral pixel analysis, so these tests exercise the exposure maths rather
// than the estimator.
const flatAnalysis = {
  estimatedEV: 10,
  dofCharacter: "medium",
  motionCharacter: "frozen",
  avgLuminance: 110,
  contrast: 80,
  edgeStrength: 50,
  aspectRatio: "1.50"
};

test("keeping the reference's aperture and shutter reproduces its ISO", () => {
  // This is the regression that shipped: Sv was computed as EV - Av - Tv
  // instead of Av + Tv - EV, so a photo shot at ISO 800 came back as ISO 125.
  const exif = { aperture: 5.6, shutter: 1 / 500, iso: 800, focalLength: 50 };
  const result = adaptToGear(flatAnalysis, exif, camera, zoom);

  assert.equal(result.recommendedAperture, 5.6);
  assert.equal(result.recommendedShutter, 1 / 500);
  assert.equal(result.recommendedISO, 800);
});

test("the same holds at the other end of the range", () => {
  const bright = adaptToGear(flatAnalysis, { aperture: 16, shutter: 1 / 100, iso: 100 }, camera, zoom);
  assert.equal(bright.recommendedISO, 100 < camera.standardISOMinimum ? camera.standardISOMinimum : 125);

  const dim = adaptToGear(flatAnalysis, { aperture: 2.8, shutter: 1 / 60, iso: 6400 }, camera, prime);
  assert.equal(dim.recommendedISO, 6400);
});

test("a darker scene asks for more ISO, never less", () => {
  const bright = adaptToGear({ ...flatAnalysis, estimatedEV: 14 }, null, camera, zoom);
  const dark = adaptToGear({ ...flatAnalysis, estimatedEV: 4 }, null, camera, zoom);
  assert.ok(
    dark.recommendedISO > bright.recommendedISO,
    `dark scene got ISO ${dark.recommendedISO}, bright scene got ISO ${bright.recommendedISO}`
  );
});

test("ISO stays inside what the body actually offers", () => {
  const result = adaptToGear({ ...flatAnalysis, estimatedEV: -2 }, null, camera, zoom);
  assert.ok(result.recommendedISO <= camera.standardISOMaximum);
  assert.ok(result.recommendedISO >= camera.standardISOMinimum);
  assert.ok(
    result.compromises.some((c) => c.includes("above this body")),
    "an unreachable exposure should be called out, not silently clamped"
  );
});

test("focal length is clamped to the fitted lens and the gap is stated", () => {
  // 300mm equivalent is far beyond the 16-80 (24-120mm equivalent).
  const result = adaptToGear(flatAnalysis, { focalLength35mm: 300, aperture: 5.6, shutter: 1 / 500, iso: 400 }, camera, zoom);
  assert.equal(result.recommendedFL, zoom.focalLengthMaximum);
  assert.ok(result.compromises.some((c) => c.includes("equivalent")), "no note about the framing gap");
});

test("an aperture the lens cannot open to is reported, not silently used", () => {
  const result = adaptToGear(flatAnalysis, { aperture: 1.2, shutter: 1 / 250, iso: 400, focalLength: 35 }, camera, prime);
  assert.equal(result.recommendedAperture, prime.maximumApertureValue); // f/2
  assert.ok(result.compromises.some((c) => c.includes("opens only")));
});

test("with no EXIF the result says so instead of inventing a focal length", () => {
  const result = adaptToGear(flatAnalysis, null, camera, zoom);
  assert.equal(result.reference.focalSource, "unknown");
  assert.ok(result.notes.some((n) => n.includes("no focal length")));
  assert.ok(result.notes.some((n) => n.includes("estimated from overall image brightness")));
  // It still has to produce a usable starting point.
  assert.ok(result.recommendedFL >= zoom.focalLengthMinimum && result.recommendedFL <= zoom.focalLengthMaximum);
});

test("shutter is returned as seconds, not a pre-formatted string", () => {
  const result = adaptToGear(flatAnalysis, null, camera, zoom);
  assert.equal(typeof result.recommendedShutter, "number");
  assert.ok(result.recommendedShutter > 0);
});
