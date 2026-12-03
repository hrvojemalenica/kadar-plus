import assert from "node:assert/strict";
import test from "node:test";
import { cameras, describeCatalogCamera, describeCatalogLens, lenses, matchGear } from "../catalog.js";
import { createCamera, createLens, describeCameraProblem, describeLensProblem, sensorFormats } from "../gear.js";
import { recommend } from "../engine.js";
import { widestApertureAt } from "../photo-math.js";

// The catalogue is hand-entered, which is the thing I was most worried about
// when it was chosen. These tests are the mitigation: nothing gets in that the
// app itself would refuse, and a lens's numbers are cross-checked against its
// own name, so a transcription slip fails the build rather than quietly
// shaping recommendations.

test("every camera in the catalogue passes the app's own validation", () => {
  for (const camera of cameras) {
    assert.equal(describeCameraProblem(camera), null, `${camera.name}: ${describeCameraProblem(camera)}`);
  }
});

test("every lens in the catalogue passes the app's own validation", () => {
  for (const lens of lenses) {
    assert.equal(describeLensProblem(lens), null, `${lens.name}: ${describeLensProblem(lens)}`);
  }
});

test("a lens's numbers match the numbers printed in its own name", () => {
  // "Sigma 18-50mm F2.8" has to carry focalMinimum 18, focalMaximum 50 and
  // widestAperture 2.8. This is the check that catches a mistyped catalogue
  // entry, which is otherwise invisible.
  for (const lens of lenses) {
    const zoom = lens.name.match(/(\d+)-(\d+)\s*mm/i);
    const prime = lens.name.match(/(?:^|\s)(\d+)\s*mm/i);

    if (zoom) {
      assert.equal(lens.focalMinimum, Number(zoom[1]), `${lens.name}: shortest focal length`);
      assert.equal(lens.focalMaximum, Number(zoom[2]), `${lens.name}: longest focal length`);
    } else if (prime) {
      assert.equal(lens.focalMinimum, Number(prime[1]), `${lens.name}: focal length`);
      assert.equal(lens.focalMaximum, Number(prime[1]), `${lens.name}: a prime must have one focal length`);
    } else {
      assert.fail(`${lens.name}: no focal length in the name to check against`);
    }

    const variable = lens.name.match(/F([\d.]+)-([\d.]+)/i);
    const constant = lens.name.match(/F([\d.]+)/i);

    if (variable) {
      assert.equal(lens.widestAperture, Number(variable[1]), `${lens.name}: widest aperture`);
      assert.equal(lens.widestApertureLong, Number(variable[2]), `${lens.name}: aperture at the long end`);
    } else if (constant) {
      assert.equal(lens.widestAperture, Number(constant[1]), `${lens.name}: widest aperture`);
      assert.ok(
        lens.widestApertureLong === undefined || lens.widestApertureLong === lens.widestAperture,
        `${lens.name}: the name states one aperture but the entry has two`
      );
    } else {
      assert.fail(`${lens.name}: no aperture in the name to check against`);
    }
  }
});

test("a lens marked stabilised in its name says so, and vice versa", () => {
  // OSS, OIS, IS and VR all mean optical stabilisation. Getting this wrong
  // changes how harshly Review judges a slow handheld shutter.
  for (const lens of lenses) {
    const namedStabilised = /\b(OSS|OIS|IS|VR)\b/.test(lens.name);
    assert.equal(
      lens.hasStabilisation, namedStabilised,
      `${lens.name}: name says ${namedStabilised ? "stabilised" : "not stabilised"}, entry says ${lens.hasStabilisation}`
    );
  }
});

test("every catalogue camera builds gear the engine accepts", () => {
  const anyLens = createLens(lenses[0]);
  for (const entry of cameras) {
    const camera = createCamera(entry);
    assert.ok(camera.cropFactor > 0, `${entry.name} has no crop factor`);
    assert.ok(camera.standardISOMaximum > camera.standardISOMinimum, `${entry.name} has a broken ISO range`);
    assert.doesNotThrow(
      () => recommend({ camera, lens: anyLens, subject: "landscape", goal: "everything-sharp", light: "overcast", support: "handheld" }),
      `${entry.name} broke the engine`
    );
  }
});

test("every catalogue lens builds gear the engine accepts, at both ends", () => {
  const anyCamera = createCamera(cameras[0]);
  for (const entry of lenses) {
    const lens = createLens(entry);

    for (const goal of ["everything-sharp", "subject-isolated", "freeze-motion", "show-motion"]) {
      const result = recommend({ camera: anyCamera, lens, subject: "people", goal, light: "overcast", support: "handheld" });

      assert.ok(
        result.focalLength >= lens.focalLengthMinimum && result.focalLength <= lens.focalLengthMaximum,
        `${entry.name}: ${result.focalLength}mm is outside the lens`
      );

      const available = widestApertureAt(lens, result.focalLength);
      assert.ok(
        result.aperture >= available - 0.05,
        `${entry.name}: recommended f/${result.aperture} at ${result.focalLength}mm where the lens gives f/${available.toFixed(1)}`
      );
    }
  }
});

test("sensor formats referenced by the catalogue all exist", () => {
  for (const camera of cameras) {
    assert.ok(sensorFormats[camera.sensorFormat], `${camera.name} uses unknown sensor format ${camera.sensorFormat}`);
  }
});

test("no duplicate names in either list", () => {
  for (const [label, list] of [["camera", cameras], ["lens", lenses]]) {
    const names = list.map((item) => item.name);
    assert.equal(new Set(names).size, names.length, `duplicate ${label} name in the catalogue`);
  }
});

// --- search ---------------------------------------------------------------

test("search finds gear the way someone would actually type it", () => {
  assert.ok(matchGear(cameras, "a6700").some((c) => c.name === "Sony a6700"));
  assert.ok(matchGear(cameras, "A6700").some((c) => c.name === "Sony a6700"));
  assert.ok(matchGear(cameras, "x-t5").some((c) => c.name === "Fujifilm X-T5"));
  assert.ok(matchGear(cameras, "xt5").some((c) => c.name === "Fujifilm X-T5"));
  assert.ok(matchGear(cameras, "r6").some((c) => c.name.includes("R6")));
  assert.ok(matchGear(lenses, "18-50").some((l) => l.name.includes("18-50mm")));
  assert.ok(matchGear(lenses, "1850").some((l) => l.name.includes("18-50mm")));
  assert.ok(matchGear(lenses, "sigma").length > 0);
});

test("search stays quiet until there is something to go on", () => {
  assert.deepEqual(matchGear(cameras, ""), []);
  assert.deepEqual(matchGear(cameras, "a"), []);
  assert.deepEqual(matchGear(cameras, "zzzzz"), []);
});

test("search returns a short list, best match first", () => {
  const results = matchGear(cameras, "sony", 6);
  assert.ok(results.length > 0 && results.length <= 6);
  assert.ok(results[0].name.startsWith("Sony"));
});

test("the picker's summary lines describe the entry accurately", () => {
  const sigma = lenses.find((l) => l.name.includes("Sigma 18-50"));
  assert.equal(describeCatalogLens(sigma), "18–50mm · f/2.8");

  const kitZoom = lenses.find((l) => l.name.includes("18-150mm"));
  assert.ok(describeCatalogLens(kitZoom).includes("f/3.5–6.3"));
  assert.ok(describeCatalogLens(kitZoom).includes("stabilised"));

  const prime = lenses.find((l) => l.name.includes("56mm F1.4"));
  assert.ok(describeCatalogLens(prime).startsWith("56mm"));

  const a6700 = cameras.find((c) => c.name === "Sony a6700");
  assert.equal(describeCatalogCamera(a6700, sensorFormats), "APS-C · 1.5× crop · stabilised body");
});

test("Canon APS-C uses the 1.6x crop, not 1.5x", () => {
  const r7 = cameras.find((c) => c.name === "Canon EOS R7");
  assert.equal(createCamera(r7).cropFactor, 1.6);
});
