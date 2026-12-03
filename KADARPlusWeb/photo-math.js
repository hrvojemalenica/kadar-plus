// Exposure arithmetic and shutter formatting, shared by recreate.js, review.js
// and app.js. These used to be duplicated across all three and had already
// drifted apart.

export const fullStopApertures = [1.4, 2, 2.8, 4, 5.6, 8, 11, 16, 22, 32];
export const fullStopShutters = [30, 15, 8, 4, 2, 1, 1 / 2, 1 / 4, 1 / 8, 1 / 15, 1 / 30, 1 / 60, 1 / 125, 1 / 250, 1 / 500, 1 / 1000, 1 / 2000, 1 / 4000, 1 / 8000];
export const fullStopISOs = [50, 100, 200, 400, 800, 1600, 3200, 6400, 12800, 25600, 51200];

// Returns null rather than throwing when the list is empty. `reduce` with no
// initial value throws on an empty array, which was reachable through a lens
// whose aperture range excluded every full stop.
export function nearest(values, target) {
  if (!Array.isArray(values) || values.length === 0) return null;
  return values.reduce((best, value) => Math.abs(value - target) < Math.abs(best - target) ? value : best);
}

// Turns "1/250", "2", '2"' or a plain number into seconds.
// This exists to replace eval(), which was previously called on shutter values
// read out of a photo file.
export function parseShutter(value) {
  if (typeof value === "number") return Number.isFinite(value) && value > 0 ? value : null;
  if (typeof value !== "string") return null;

  const text = value.trim().replace(/["'s]+$/i, "");
  const match = /^(\d+(?:\.\d+)?)(?:\s*\/\s*(\d+(?:\.\d+)?))?$/.exec(text);
  if (!match) return null;

  const numerator = Number.parseFloat(match[1]);
  const denominator = match[2] === undefined ? 1 : Number.parseFloat(match[2]);
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator)) return null;
  if (denominator === 0 || numerator <= 0) return null;

  return numerator / denominator;
}

export function formatShutter(seconds) {
  const value = typeof seconds === "number" ? seconds : parseShutter(seconds);
  if (!Number.isFinite(value) || value <= 0) return "—";
  if (value >= 1) return (Number.isInteger(value) ? String(value) : value.toFixed(1)) + '"';
  return "1/" + Math.round(1 / value);
}

// The widest aperture a lens actually offers at a given focal length.
//
// A kit zoom marked "18-135mm f/3.5-5.6" opens to f/3.5 only at 18mm; by 135mm
// the most it will give is f/5.6. Storing one number meant the app could
// confidently recommend an aperture the lens cannot reach, which is the exact
// failure the whole product is meant to avoid.
//
// Aperture is interpolated geometrically in log-focal space, which is a
// reasonable model of how these lenses step down. It is an approximation, not
// a datasheet: real lenses often reach the long-end value sooner. Callers snap
// to the nearest full stop that is no wider than this, so the error lands on
// the safe side.
export function widestApertureAt(lens, focalLength) {
  if (!lens || typeof lens !== "object") return null;

  const wide = lens.maximumApertureValue;
  if (!(wide > 0)) return null;

  // Lenses saved before this existed carry only the one figure, and primes and
  // constant-aperture zooms genuinely have only one.
  const long = lens.maximumApertureValueLong > 0 ? lens.maximumApertureValueLong : wide;
  if (long === wide) return wide;

  const min = lens.focalLengthMinimum;
  const max = lens.focalLengthMaximum;
  if (!(max > min)) return wide;

  const clamped = Math.min(Math.max(focalLength, min), max);
  const position = (Math.log(clamped) - Math.log(min)) / (Math.log(max) - Math.log(min));
  return wide * Math.pow(long / wide, position);
}

export function evFromSettings(aperture, shutterSeconds, iso) {
  const shutter = typeof shutterSeconds === "number" ? shutterSeconds : parseShutter(shutterSeconds);
  if (!(aperture > 0) || !(shutter > 0) || !(iso > 0)) return null;
  const av = Math.log2(aperture * aperture);
  const tv = -Math.log2(shutter);
  const sv = Math.log2(iso / 100);
  return av + tv - sv;
}

// Slowest shutter that is safe handheld, from the reciprocal rule, corrected
// for the crop factor and relaxed when the body or lens is stabilised.
export function handheldShutterLimit(focalLengthMm, cropFactor = 1.5, stabilised = false) {
  if (!(focalLengthMm > 0)) return null;
  const equivalent = focalLengthMm * (cropFactor || 1);
  const base = 1 / equivalent;
  // Stabilisation buys roughly three stops in practice; be conservative at two.
  return stabilised ? base * 4 : base;
}
