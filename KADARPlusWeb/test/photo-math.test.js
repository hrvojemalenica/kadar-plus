import assert from "node:assert/strict";
import test from "node:test";
import {
  evFromSettings,
  formatShutter,
  handheldShutterLimit,
  nearest,
  parseShutter,
  widestApertureAt
} from "../photo-math.js";

test("parseShutter reads the notations that actually appear", () => {
  assert.equal(parseShutter("1/250"), 1 / 250);
  assert.equal(parseShutter("1 / 250"), 1 / 250);
  assert.equal(parseShutter("2"), 2);
  assert.equal(parseShutter('2"'), 2);
  assert.equal(parseShutter(0.004), 0.004);
});

test("parseShutter refuses anything it cannot read instead of guessing", () => {
  assert.equal(parseShutter("1/0"), null);
  assert.equal(parseShutter(""), null);
  assert.equal(parseShutter(null), null);
  assert.equal(parseShutter(undefined), null);
  assert.equal(parseShutter(-1), null);
  assert.equal(parseShutter({}), null);
});

test("parseShutter does not execute what it is given", () => {
  // This is the whole reason it exists: the previous code called eval() on
  // shutter values that came out of a user's photo file.
  globalThis.__kadarPwned = false;
  assert.equal(parseShutter("globalThis.__kadarPwned = true"), null);
  assert.equal(parseShutter("1/250; globalThis.__kadarPwned = true"), null);
  assert.equal(globalThis.__kadarPwned, false);
  delete globalThis.__kadarPwned;
});

test("formatShutter round-trips with parseShutter", () => {
  assert.equal(formatShutter(1 / 250), "1/250");
  assert.equal(formatShutter(2), '2"');
  assert.equal(formatShutter(0.5), "1/2");
  assert.equal(parseShutter(formatShutter(1 / 125)), 1 / 125);
});

test("formatShutter shows an em dash rather than NaN for missing data", () => {
  assert.equal(formatShutter(null), "—");
  assert.equal(formatShutter(undefined), "—");
  assert.equal(formatShutter(0), "—");
});

test("evFromSettings matches the textbook values", () => {
  // Sunny 16: f/16, 1/100 at ISO 100 is EV 15.
  assert.equal(Math.round(evFromSettings(16, 1 / 100, 100)), 15);
  // f/1.4, 1/60, ISO 1600: av 0.97 + tv 5.91 - sv 4 = EV 3, a dim interior.
  assert.equal(Math.round(evFromSettings(1.4, 1 / 60, 1600)), 3);
  // Doubling ISO drops the EV of the scene the settings suit by exactly one stop.
  assert.equal(
    evFromSettings(4, 1 / 125, 200) + 1,
    evFromSettings(4, 1 / 125, 100)
  );
});

test("evFromSettings returns null on incomplete input rather than NaN", () => {
  assert.equal(evFromSettings(null, 1 / 250, 100), null);
  assert.equal(evFromSettings(4, null, 100), null);
  assert.equal(evFromSettings(4, 1 / 250, 0), null);
});

test("nearest snaps to the closest full stop", () => {
  assert.equal(nearest([1.4, 2, 2.8, 4, 5.6], 3), 2.8);
  assert.equal(nearest([100, 200, 400], 250), 200);
});

test("nearest returns null on an empty list instead of throwing", () => {
  // reduce() with no initial value throws on []; a restrictive lens could
  // filter the full-stop list down to nothing.
  assert.equal(nearest([], 8), null);
  assert.equal(nearest(null, 8), null);
});

test("handheldShutterLimit applies the crop factor", () => {
  // 50mm on APS-C behaves like 75mm, so the limit is 1/75, not 1/50.
  assert.equal(handheldShutterLimit(50, 1.5, false), 1 / 75);
  // Stabilised bodies buy roughly two stops.
  assert.equal(handheldShutterLimit(50, 1.5, true), 4 / 75);
});

// --- variable-aperture zooms ----------------------------------------------


const kitZoom = {                 // the classic 18-135mm f/3.5-5.6
  focalLengthMinimum: 18, focalLengthMaximum: 135,
  maximumApertureValue: 3.5, maximumApertureValueLong: 5.6
};
const constantZoom = {            // the Sigma 18-50mm f/2.8
  focalLengthMinimum: 18, focalLengthMaximum: 50,
  maximumApertureValue: 2.8, maximumApertureValueLong: 2.8
};
const prime = {
  focalLengthMinimum: 35, focalLengthMaximum: 35,
  maximumApertureValue: 1.8, maximumApertureValueLong: 1.8
};

test("a variable zoom reports its real widest aperture at each end", () => {
  assert.equal(widestApertureAt(kitZoom, 18), 3.5);
  assert.equal(widestApertureAt(kitZoom, 135), 5.6);
});

test("in between, it is narrower than the wide end and wider than the long end", () => {
  const middle = widestApertureAt(kitZoom, 50);
  assert.ok(middle > 3.5, `at 50mm it reported f/${middle}, no narrower than the wide end`);
  assert.ok(middle < 5.6, `at 50mm it reported f/${middle}, no wider than the long end`);
});

test("it never reports wider than the lens opens, at any focal length", () => {
  for (let f = 18; f <= 135; f += 1) {
    const value = widestApertureAt(kitZoom, f);
    assert.ok(value >= 3.5 && value <= 5.6, `f/${value} at ${f}mm is outside the lens's range`);
  }
});

test("focal lengths outside the range are clamped, not extrapolated", () => {
  assert.equal(widestApertureAt(kitZoom, 5), 3.5);
  assert.equal(widestApertureAt(kitZoom, 400), 5.6);
});

test("a constant-aperture zoom and a prime are unaffected", () => {
  assert.equal(widestApertureAt(constantZoom, 18), 2.8);
  assert.equal(widestApertureAt(constantZoom, 50), 2.8);
  assert.equal(widestApertureAt(prime, 35), 1.8);
});

test("a lens with no long-end figure is treated as constant aperture", () => {
  // Every lens saved before this change has only the one value.
  const legacy = { focalLengthMinimum: 16, focalLengthMaximum: 80, maximumApertureValue: 4 };
  assert.equal(widestApertureAt(legacy, 16), 4);
  assert.equal(widestApertureAt(legacy, 80), 4);
});

test("nonsense input returns null rather than NaN", () => {
  assert.equal(widestApertureAt(null, 50), null);
  assert.equal(widestApertureAt({}, 50), null);
});
