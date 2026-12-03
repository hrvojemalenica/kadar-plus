import assert from "node:assert/strict";
import test from "node:test";
import { createInitialKit, describeKitProblem, isValidKit, normaliseKit } from "../core.js";
import { createCamera, createLens } from "../gear.js";

function goodBackup() {
  const kit = createInitialKit("Test iPhone");
  // A new kit is empty now, so a backup worth restoring has to be given gear
  // the way setup gives it.
  const camera = createCamera({ name: "Sony a6700", sensorFormat: "aps-c", hasStabilisation: true });
  const lens = createLens({ name: "Sigma 18-50mm F2.8", focalMinimum: 18, focalMaximum: 50, widestAperture: 2.8, hasStabilisation: false });
  kit.cameras = [camera];
  kit.lenses = [lens];
  kit.activeCameraID = camera.id;
  kit.activeLensID = lens.id;
  kit.hasCompletedOnboarding = true;
  kit.sessions = [{
    id: "1", createdAt: new Date().toISOString(), subject: "landscape", goal: "everything-sharp",
    recommendation: { focalLengthDisplay: "35mm", apertureDisplay: "f/8", shutter: "1/250", isoStrategy: "ISO 400" }
  }];
  return JSON.parse(JSON.stringify(kit));
}

test("a real backup is accepted", () => {
  assert.equal(describeKitProblem(goodBackup()), null);
});

test("things that are not backups are rejected with a readable reason", () => {
  // The previous check was `imported.cameras && imported.lenses` and nothing
  // else, so all of these were accepted and assigned straight to the live kit.
  for (const value of [null, undefined, 42, "text", [], {}]) {
    assert.ok(describeKitProblem(value), `${JSON.stringify(value)} was accepted`);
  }
});

test("a backup whose selected lens is not in its own list is rejected", () => {
  const kit = goodBackup();
  kit.activeLensID = "a-lens-that-does-not-exist";
  const problem = describeKitProblem(kit);
  assert.ok(problem);
  assert.match(problem, /selected lens/);

  // This is exactly the state that made the app unusable: activeGear() returns
  // an undefined lens and every screen throws while rendering.
  assert.equal(isValidKit(kit), false);
});

test("a backup with a camera list but no ids is rejected", () => {
  const kit = goodBackup();
  kit.cameras = [{ model: "X-T5" }];
  assert.match(describeKitProblem(kit), /no id/);
});

test("field notes that are not a list are rejected", () => {
  const kit = goodBackup();
  kit.sessions = "lots";
  assert.match(describeKitProblem(kit), /field notes/);
});

test("normaliseKit fills in what an older backup is missing", () => {
  const kit = goodBackup();
  delete kit.sessions;
  delete kit.schemaVersion;
  delete kit.deviceName;

  const fixed = normaliseKit(kit);
  assert.deepEqual(fixed.sessions, []);
  assert.equal(fixed.schemaVersion, 1);
  assert.equal(fixed.deviceName, "This device");
  assert.equal(fixed.hasCompletedOnboarding, true);
});

test("normaliseKit repairs a field note that would crash the history screen", () => {
  const kit = goodBackup();
  kit.sessions = [{ id: "x", createdAt: "2026-01-01T00:00:00.000Z" }]; // no subject, goal or recommendation

  const fixed = normaliseKit(kit);
  const note = fixed.sessions[0];
  assert.equal(typeof note.subject, "string");
  assert.equal(typeof note.goal, "string");
  assert.equal(typeof note.recommendation, "object");
  // historyView() calls .replace() on subject and goal, and reads four fields
  // off recommendation, without guarding any of them.
  assert.doesNotThrow(() => note.subject.replace("-", " ") + note.recommendation.shutter);
});

test("normaliseKit discards junk entries rather than keeping them", () => {
  const kit = goodBackup();
  kit.sessions = [null, "nope", 7, { id: "keep", recommendation: {} }];
  assert.equal(normaliseKit(kit).sessions.length, 1);
});
