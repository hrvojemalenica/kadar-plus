// Describing a camera and a lens.
//
// The recommendation engine is already generic — across engine.js, recreate.js
// and review.js it only ever reads cropFactor, the ISO range, the stabilisation
// flags and the lens's focal and aperture ranges. Nothing in it is specific to
// any brand. What was missing was a way to say what gear you actually own, so
// the app assumed a Fujifilm X-T5 forever.
//
// The design goal here is to ask for as little as possible. A crop factor is
// not a thing most people know, but everyone knows whether their camera is
// full frame or APS-C, so the sensor format supplies it. Focal range and
// widest aperture are printed on the barrel. Everything else is defaulted and
// editable later.

export const sensorFormats = {
  "full-frame": { label: "Full frame", cropFactor: 1, isoMinimum: 100, isoMaximum: 25600 },
  "aps-c": { label: "APS-C", cropFactor: 1.5, isoMinimum: 100, isoMaximum: 32000 },
  "aps-c-canon": { label: "APS-C (Canon)", cropFactor: 1.6, isoMinimum: 100, isoMaximum: 25600 },
  "micro-four-thirds": { label: "Micro Four Thirds", cropFactor: 2, isoMinimum: 200, isoMaximum: 25600 },
  "one-inch": { label: "1-inch", cropFactor: 2.7, isoMinimum: 125, isoMaximum: 12800 }
};

// A slipped decimal point — 1800mm for 18mm, f/280 for f/2.8 — silently
// corrupts every recommendation rather than failing loudly, so both ends of
// each range are bounded.
const limits = {
  focalMin: 1,
  focalMax: 2000,
  apertureMin: 0.7,
  apertureMax: 64,
  isoMin: 25,
  isoMax: 409600
};

function newId(prefix) {
  const random = typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2) + Date.now().toString(36);
  return `${prefix}-${random}`;
}

function trimmed(value) {
  return typeof value === "string" ? value.trim() : "";
}

function isNumberInRange(value, min, max) {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}

// Joins the brand and model without leaving a stray space when, as with
// anything typed into the setup form, there is no separate brand field.
export function gearLabel(item) {
  if (!item) return "";
  return [item.manufacturer, item.model].map(trimmed).filter(Boolean).join(" ");
}

export function describeCameraProblem(input) {
  if (!input || typeof input !== "object") return "Tell KADAR+ which camera this is.";
  if (!trimmed(input.name)) return "Give the camera a name, for example “Sony a6700”.";
  if (!sensorFormats[input.sensorFormat]) return "Choose the sensor format — it is what sets the crop factor.";

  const { isoMinimum, isoMaximum } = input;
  if (isoMinimum !== undefined && !isNumberInRange(isoMinimum, limits.isoMin, limits.isoMax)) {
    return "That lowest ISO does not look right.";
  }
  if (isoMaximum !== undefined && !isNumberInRange(isoMaximum, limits.isoMin, limits.isoMax)) {
    return "That highest ISO does not look right.";
  }
  if (isoMinimum !== undefined && isoMaximum !== undefined && isoMinimum >= isoMaximum) {
    return "The lowest ISO has to be below the highest.";
  }
  return null;
}

export function describeLensProblem(input) {
  if (!input || typeof input !== "object") return "Tell KADAR+ which lens this is.";
  if (!trimmed(input.name)) return "Give the lens a name, for example “Sigma 18-50mm F2.8”.";

  const { focalMinimum, focalMaximum, widestAperture, narrowestAperture } = input;

  if (!isNumberInRange(focalMinimum, limits.focalMin, limits.focalMax)) {
    return `Enter the shortest focal length in mm, between ${limits.focalMin} and ${limits.focalMax}.`;
  }
  if (!isNumberInRange(focalMaximum, limits.focalMin, limits.focalMax)) {
    return `Enter the longest focal length in mm, between ${limits.focalMin} and ${limits.focalMax}. For a prime, repeat the same number.`;
  }
  if (focalMinimum > focalMaximum) {
    return "The shortest focal length has to be less than the longest.";
  }
  if (!isNumberInRange(widestAperture, limits.apertureMin, limits.apertureMax)) {
    return `Enter the widest aperture as a number, for example 2.8 for an f/2.8 lens.`;
  }

  // A zoom marked f/3.5-5.6 opens to f/3.5 only at the wide end. Without the
  // second figure the app would promise f/3.5 across the whole range.
  const { widestApertureLong } = input;
  if (widestApertureLong !== undefined && widestApertureLong !== null && widestApertureLong !== "") {
    if (!isNumberInRange(widestApertureLong, limits.apertureMin, limits.apertureMax)) {
      return "Enter the widest aperture at the long end as a number, for example 5.6.";
    }
    if (widestApertureLong < widestAperture) {
      return "A zoom cannot open wider at the long end than at the wide end. If it is the same all the way through, leave this blank.";
    }
    if (focalMinimum === focalMaximum && widestApertureLong !== widestAperture) {
      return "A prime lens has one focal length, so it cannot have two apertures.";
    }
  }
  if (narrowestAperture !== undefined && narrowestAperture !== null) {
    if (!isNumberInRange(narrowestAperture, limits.apertureMin, limits.apertureMax)) {
      return "Enter the narrowest aperture as a number, for example 22.";
    }
    if (narrowestAperture <= widestAperture) {
      return "The narrowest aperture has to be a bigger number than the widest — f/22 is narrower than f/2.8.";
    }
  }
  return null;
}

export function createCamera(input) {
  const format = sensorFormats[input.sensorFormat];
  if (!format) throw new Error(`Unknown sensor format: ${input.sensorFormat}`);

  return {
    id: newId("camera"),
    manufacturer: "",
    model: trimmed(input.name),
    sensorFormat: format.label,
    sensorFormatKey: input.sensorFormat,
    cropFactor: format.cropFactor,
    hasInBodyStabilization: input.hasStabilisation === true,
    standardISOMinimum: isNumberInRange(input.isoMinimum, limits.isoMin, limits.isoMax)
      ? input.isoMinimum
      : format.isoMinimum,
    standardISOMaximum: isNumberInRange(input.isoMaximum, limits.isoMin, limits.isoMax)
      ? input.isoMaximum
      : format.isoMaximum
  };
}

export function createLens(input) {
  const min = input.focalMinimum;
  const max = input.focalMaximum;
  const widest = input.widestAperture;

  // f/22 covers almost every modern lens, and the value only affects the
  // diffraction note, so it is not worth asking for during setup.
  const narrowest = isNumberInRange(input.narrowestAperture, limits.apertureMin, limits.apertureMax)
    ? input.narrowestAperture
    : 22;

  // Blank means the aperture does not change across the zoom range, which is
  // true of every prime and every constant-aperture zoom.
  const widestLong = isNumberInRange(input.widestApertureLong, limits.apertureMin, limits.apertureMax)
    ? input.widestApertureLong
    : widest;

  return {
    id: newId("lens"),
    manufacturer: "",
    model: trimmed(input.name),
    focalLength: min === max ? `${min}mm` : `${min}–${max}mm`,
    focalLengthMinimum: min,
    focalLengthMaximum: max,
    maximumAperture: widestLong === widest ? `f/${widest}` : `f/${widest}–${widestLong}`,
    maximumApertureValue: widest,
    maximumApertureValueLong: widestLong,
    minimumApertureValue: narrowest,
    hasOpticalStabilization: input.hasStabilisation === true
  };
}

// True only when there is a camera and a lens AND the active selections point
// at gear that is actually present. Every screen reads gear.camera.model
// without guarding, so this is what stands between an incomplete kit and a
// blank page.
export function hasUsableGear(kit) {
  if (!kit || typeof kit !== "object") return false;
  if (!Array.isArray(kit.cameras) || !Array.isArray(kit.lenses)) return false;
  if (kit.cameras.length === 0 || kit.lenses.length === 0) return false;
  return kit.cameras.some((camera) => camera && camera.id === kit.activeCameraID)
    && kit.lenses.some((lens) => lens && lens.id === kit.activeLensID);
}
