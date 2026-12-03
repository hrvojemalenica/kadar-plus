import { widestApertureAt } from "./photo-math.js";

const validSubjects = new Set(["landscape", "architecture", "people", "water", "plants", "food", "wildlife", "night"]);
const validGoals = new Set(["everything-sharp", "subject-isolated", "freeze-motion", "show-motion", "dramatic", "natural", "minimal", "cinematic"]);
const validLightLevels = new Set(["bright-sun", "overcast", "golden-hour", "indoor-daylight", "indoor-artificial", "low-light"]);
const validSupport = new Set(["handheld", "tripod"]);
const fullStopApertures = [2, 2.8, 4, 5.6, 8, 11, 16, 22];

const staticShutterByLight = {
  "bright-sun": "1/250",
  overcast: "1/250",
  "golden-hour": "1/125",
  "indoor-daylight": "1/125",
  "indoor-artificial": "1/60",
  "low-light": "1/30"
};

const isoMaximumByLight = {
  "bright-sun": 400,
  overcast: 800,
  "golden-hour": 1600,
  "indoor-daylight": 1600,
  "indoor-artificial": 3200,
  "low-light": 6400
};

function assertInput(input) {
  if (!input || typeof input !== "object") throw new Error("A structured shooting request is required.");
  if (!validSubjects.has(input.subject)) throw new Error("Choose a supported subject before requesting a recommendation.");
  if (!validGoals.has(input.goal)) throw new Error("Choose a supported visual goal before requesting a recommendation.");
  if (!validLightLevels.has(input.light)) throw new Error("Choose a light level before requesting a recommendation.");
  if (!validSupport.has(input.support)) throw new Error("Choose handheld or tripod support before requesting a recommendation.");
  if (!input.camera || !input.lens) throw new Error("Select both a camera and a lens before requesting a recommendation.");
  if (!Number.isFinite(input.lens.focalLengthMinimum) || !Number.isFinite(input.lens.focalLengthMaximum)) {
    throw new Error("The selected lens does not have a verified focal-length range.");
  }
  if (!Number.isFinite(input.lens.maximumApertureValue) || !Number.isFinite(input.lens.minimumApertureValue)) {
    throw new Error("The selected lens does not have verified aperture limits.");
  }
}

// The widest usable stop depends on where the zoom is set: an 18-135mm
// f/3.5-5.6 cannot give f/3.5 at 135mm. Filtering on the aperture available at
// THIS focal length means the snapped stop is never wider than the lens opens.
function nearestSupportedAperture(target, lens, focalLength) {
  const widestHere = widestApertureAt(lens, focalLength) ?? lens.maximumApertureValue;
  const viableStops = fullStopApertures.filter((stop) => (
    stop >= widestHere && stop <= lens.minimumApertureValue
  ));
  // A lens whose range excludes every full stop would otherwise throw here,
  // because reduce has no initial value.
  if (viableStops.length === 0) return Math.max(widestHere, lens.minimumApertureValue);
  return viableStops.reduce((best, stop) => Math.abs(stop - target) < Math.abs(best - target) ? stop : best);
}

function selectFocalLength(subject, goal, lens) {
  const wide = lens.focalLengthMinimum;
  const long = lens.focalLengthMaximum;
  const middle = Math.round((wide + long) / 2);

  if (goal === "subject-isolated" || subject === "wildlife") return long;
  if (["landscape", "architecture"].includes(subject)) return wide;
  if (subject === "plants" || subject === "food") return long === wide ? long : middle;
  if (goal === "minimal") return long;
  return long === wide ? long : middle;
}

function selectAperture(goal, lens, focalLength) {
  const widestHere = widestApertureAt(lens, focalLength) ?? lens.maximumApertureValue;
  // "Wide open" means the lens's actual maximum at this focal length, not the
  // nearest full stop narrower. Snapping f/6.3 to f/8 throws away a third of a
  // stop of the separation the user explicitly asked for.
  if (goal === "subject-isolated") return Number(widestHere.toFixed(1));
  if (goal === "everything-sharp") return nearestSupportedAperture(8, lens, focalLength);
  if (goal === "show-motion") return nearestSupportedAperture(8, lens, focalLength);
  if (goal === "freeze-motion") return nearestSupportedAperture(5.6, lens, focalLength);
  return nearestSupportedAperture(5.6, lens, focalLength);
}

function selectShutter({ subject, goal, light, support }) {
  if (goal === "freeze-motion") {
    return subject === "wildlife" ? "1/2000" : "1/1000";
  }
  if (goal === "show-motion") {
    return support === "tripod" ? "1/4" : "1/15";
  }
  if (subject === "wildlife") return "1/1000";
  return staticShutterByLight[light];
}

function selectFocus(subject, goal) {
  if (subject === "wildlife" || goal === "freeze-motion") return "Continuous AF";
  if (subject === "plants" || subject === "food") return "Single AF · place the point on the detail you want sharp";
  return "Single AF · place the point on your main subject";
}

function selectStabilization(camera, lens, subject, goal) {
  if (goal === "show-motion") return "Stabilization can help camera shake, but it will not create or prevent subject motion.";
  if (subject === "wildlife" || goal === "freeze-motion") return "Keep stabilization on if you prefer, but shutter speed—not stabilization—freezes subject motion.";
  if (camera.hasInBodyStabilization && lens.hasOpticalStabilization) return "Keep IBIS and OIS on for static handheld frames.";
  if (camera.hasInBodyStabilization) return "Keep IBIS on for static handheld frames.";
  if (lens.hasOpticalStabilization) return "Keep OIS on for static handheld frames.";
  return "Use a conservative shutter speed; this setup has no stabilization support in the catalogue.";
}

function goalReason(goal, aperture, shutter) {
  switch (goal) {
    case "everything-sharp": return `f/${aperture} is a practical starting point for depth of field without defaulting to very small, diffraction-prone apertures.`;
    case "subject-isolated": return `The widest usable aperture gives this lens its strongest available background separation.`;
    case "freeze-motion": return `${shutter} prioritizes freezing movement; let ISO rise before accepting blur.`;
    case "show-motion": return `${shutter} deliberately introduces motion blur; make several frames and compare the amount of blur.`;
    default: return `This is a balanced starting point for the goal you selected, not a claim that one setting guarantees the final look.`;
  }
}

export function recommend(input) {
  assertInput(input);
  const { camera, lens, subject, goal, light, support } = input;
  // Focal length first: the aperture available depends on it.
  const focalLength = selectFocalLength(subject, goal, lens);
  const aperture = selectAperture(goal, lens, focalLength);
  const shutter = selectShutter({ subject, goal, light, support });
  const isoMaximum = Math.min(isoMaximumByLight[light], camera.standardISOMaximum ?? 12800);
  const equivalentFocalLength = Math.round(focalLength * (camera.cropFactor ?? 1));
  const compromises = [];

  if (goal === "show-motion" && support === "handheld") {
    compromises.push("1/15 is a handheld compromise. Brace yourself, make several frames, and use a tripod if the blur is not intentional.");
  }
  const widestHere = widestApertureAt(lens, focalLength) ?? lens.maximumApertureValue;
  if (goal === "subject-isolated" && widestHere >= 4) {
    compromises.push(`At f/${Number(widestHere.toFixed(1))} this lens can isolate a subject best at the long end with distance between subject and background, but it cannot match the separation of a faster lens.`);
  }
  // Say so plainly when the zoom position is what is costing the light, rather
  // than letting the number look like the lens's headline aperture.
  if (widestHere > lens.maximumApertureValue + 0.05) {
    compromises.push(`This lens opens to f/${lens.maximumApertureValue} at ${lens.focalLengthMinimum}mm, but only to about f/${Number(widestHere.toFixed(1))} at ${focalLength}mm. Zoom back if you need the light.`);
  }
  if (subject === "wildlife" && lens.focalLengthMaximum < 200) {
    compromises.push("Your longest focal length is useful for environmental wildlife frames, but distant wildlife will remain small in the frame.");
  }

  return {
    focalLength,
    focalLengthDisplay: `${focalLength}mm`,
    equivalentFocalLength,
    equivalentFocalLengthDisplay: `${equivalentFocalLength}mm equivalent`,
    aperture,
    apertureDisplay: `f/${aperture}`,
    shutter,
    isoStrategy: `Auto ISO ${camera.standardISOMinimum ?? 125}–${isoMaximum}`,
    focusMode: selectFocus(subject, goal),
    stabilization: selectStabilization(camera, lens, subject, goal),
    reasons: [
      `${focalLength}mm is within the selected lens's verified ${lens.focalLengthMinimum}–${lens.focalLengthMaximum}mm range.`,
      goalReason(goal, aperture, shutter)
    ],
    compromises,
    caveat: "Starting point only: confirm exposure with your camera's meter and histogram, then adjust for the actual scene."
  };
}
