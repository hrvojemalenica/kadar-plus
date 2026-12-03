import test from "node:test";
import assert from "node:assert/strict";
import { activeGear, createInitialKit, isValidKit, seedGear } from "../core.js";
import { createCamera, createLens, hasUsableGear } from "../gear.js";

// A kit with gear in it, built the way setup builds one.
function kitWithGear() {
  const kit = createInitialKit("Test device");
  const camera = createCamera({ name: "Sony a6700", sensorFormat: "aps-c", hasStabilisation: true });
  const zoom = createLens({ name: "Sigma 18-50mm F2.8", focalMinimum: 18, focalMaximum: 50, widestAperture: 2.8, hasStabilisation: false });
  const prime = createLens({ name: "Sony 35mm F1.8", focalMinimum: 35, focalMaximum: 35, widestAperture: 1.8, hasStabilisation: true });
  kit.cameras = [camera];
  kit.lenses = [zoom, prime];
  kit.activeCameraID = camera.id;
  kit.activeLensID = zoom.id;
  return { kit, camera, zoom, prime };
}

test("a new kit starts with no gear at all", () => {
  const kit = createInitialKit("This iPhone");

  // It used to be seeded with the owner's Fujifilm X-T5, so anyone else's
  // install silently recommended settings for a lens they did not own.
  assert.deepEqual(kit.cameras, []);
  assert.deepEqual(kit.lenses, []);
  assert.equal(kit.activeCameraID, null);
  assert.equal(kit.activeLensID, null);
  assert.equal(kit.hasCompletedOnboarding, false);
  assert.deepEqual(kit.sessions, []);
});

test("an empty kit is structurally valid but has no usable gear", () => {
  const kit = createInitialKit();
  // These are two different questions and the distinction matters: an empty
  // kit must survive a reload, but must not reach a screen that reads
  // gear.camera.model.
  assert.equal(isValidKit(kit), true);
  assert.equal(hasUsableGear(kit), false);
});

test("a kit part-way through setup survives a reload", () => {
  const kit = createInitialKit();
  const camera = createCamera({ name: "Sony a6700", sensorFormat: "aps-c", hasStabilisation: true });
  kit.cameras = [camera];
  kit.activeCameraID = camera.id;

  // Camera saved, no lens yet. The old isValidKit called this corrupt and the
  // app threw the camera away on the next load, mid-setup.
  assert.equal(isValidKit(kit), true);
  assert.equal(hasUsableGear(kit), false);
});

test("active gear follows the saved lens selection", () => {
  const { kit, prime } = kitWithGear();
  kit.activeLensID = prime.id;

  assert.equal(activeGear(kit).lens.model, "Sony 35mm F1.8");
  assert.equal(activeGear(kit).camera.model, "Sony a6700");
});

test("a selection pointing at gear that is not there is rejected", () => {
  const { kit } = kitWithGear();
  kit.activeLensID = "missing-lens";

  assert.equal(isValidKit(kit), false);
  assert.equal(hasUsableGear(kit), false);
});

test("things that are not kits at all are rejected", () => {
  for (const value of [null, undefined, 42, "kit", []]) {
    assert.equal(isValidKit(value), false, `${JSON.stringify(value)} was accepted`);
  }
  assert.equal(isValidKit({ cameras: [], lenses: [], sessions: "no" }), false);
});

test("the seeded Fujifilm gear is still valid reference data", () => {
  // No longer used to build a kit, but it is real verified gear and the
  // fixture several tests are written against.
  assert.equal(seedGear.camera.model, "X-T5");
  assert.equal(seedGear.camera.cropFactor, 1.5);
  assert.equal(seedGear.lenses.length, 2);
});
