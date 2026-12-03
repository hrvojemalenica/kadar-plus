import {
  evFromSettings,
  formatShutter,
  handheldShutterLimit,
  parseShutter,
  widestApertureAt
} from "./photo-math.js";

function evaluatePhoto(analysis, exif, camera, lens) {
  const feedback = {
    whatYouDid: [],
    whatWorked: [],
    potentialIssues: [],
    nextExperiments: [],
    optionalExperiment: null
  };

  // parseShutter replaces eval(), which was previously called on a value read
  // straight out of the user's photo file.
  const shutter = exif ? parseShutter(exif.shutter) : null;
  const aperture = exif && exif.aperture > 0 ? exif.aperture : null;
  const iso = exif && exif.iso > 0 ? exif.iso : null;
  const focalLength = exif && exif.focalLength > 0 ? exif.focalLength : null;

  const cropFactor = camera?.cropFactor || 1.5;
  const stabilised = Boolean(camera?.hasInBodyStabilization || lens?.hasOpticalStabilization);

  // --- what you did ---
  if (focalLength || aperture || shutter || iso) {
    const parts = [];
    if (focalLength) parts.push(Math.round(focalLength) + "mm (" + Math.round(focalLength * cropFactor) + "mm equivalent)");
    if (aperture) parts.push("f/" + aperture.toFixed(1));
    if (shutter) parts.push(formatShutter(shutter));
    if (iso) parts.push("ISO " + iso);
    feedback.whatYouDid.push("Shot at " + parts.join(" · ") + ".");
  } else {
    feedback.whatYouDid.push(
      "This file carries no exposure data, so the notes below come from the pixels alone: " +
      "average brightness " + analysis.avgLuminance + " of 255, edge detail " + analysis.edgeStrength + ", " +
      "aspect ratio " + analysis.aspectRatio + "."
    );
    feedback.potentialIssues.push(
      "Without EXIF nothing here can be checked against what the camera actually did. " +
      "Screenshots and many social-media exports strip it; the original file will have it."
    );
  }

  // --- exposure ---
  const ev = evFromSettings(aperture, shutter, iso);
  if (ev !== null) {
    const drift = ev - analysis.estimatedEV;
    // The pixel estimate is coarse: a dark subject in bright light and a bright
    // subject in dim light look the same to it. Only flag a wide gap, and say
    // which side is the guess.
    if (Math.abs(drift) > 3) {
      feedback.potentialIssues.push(
        "Your settings suit a scene about " + Math.abs(drift).toFixed(1) + " EV " +
        (drift > 0 ? "brighter" : "darker") + " than this frame looks. " +
        "That is either deliberate exposure compensation or a metering surprise — the frame estimate is rough, so trust the histogram over this line."
      );
    } else {
      feedback.whatWorked.push("Exposure is consistent with how the frame reads. Nothing suggests the meter was fooled.");
    }
  }

  // --- camera shake ---
  if (shutter && focalLength) {
    const limit = handheldShutterLimit(focalLength, cropFactor, stabilised);
    if (shutter > limit) {
      const stops = Math.log2(shutter / limit).toFixed(1);
      feedback.potentialIssues.push(
        "At " + Math.round(focalLength * cropFactor) + "mm equivalent, " + formatShutter(shutter) +
        " is about " + stops + " stops slower than the handheld guideline of " + formatShutter(limit) +
        (stabilised ? " (already relaxed for stabilisation)" : "") +
        ". If this frame is soft, shake is the first suspect."
      );
      feedback.nextExperiments.push(
        "Reshoot the same subject at " + formatShutter(limit) + " and compare at 100%. Raise ISO to buy the shutter speed."
      );
    } else {
      feedback.whatWorked.push(
        formatShutter(shutter) + " is inside the handheld guideline for " +
        Math.round(focalLength * cropFactor) + "mm equivalent, so shake should not be limiting sharpness."
      );
    }
  }

  // --- ISO ---
  if (iso) {
    const ceiling = camera?.standardISOMaximum || 12800;
    if (iso > 3200) {
      feedback.potentialIssues.push(
        "ISO " + iso + " is high for this sensor — expect visible noise and reduced dynamic range."
      );
      feedback.nextExperiments.push(
        "If the subject was still, try ISO " + Math.round(iso / 2) + " at " +
        (shutter ? formatShutter(shutter * 2) : "one stop slower") + " and compare noise in the shadows."
      );
    } else if (iso <= 400) {
      feedback.whatWorked.push("ISO " + iso + " keeps dynamic range and noise where this sensor is strongest.");
    }
    if (iso > ceiling) {
      feedback.potentialIssues.push("ISO " + iso + " is above this body's standard maximum of " + ceiling + ", so it is an extended value with reduced quality.");
    }
  }

  // --- aperture ---
  if (aperture) {
    if (aperture >= 16) {
      feedback.potentialIssues.push(
        "f/" + aperture.toFixed(1) + " is past the diffraction limit on APS-C — fine detail softens across the whole frame, not just at the edges."
      );
      feedback.nextExperiments.push("Reshoot at f/8 or f/11 and compare 100% crops. Focus-stack if you needed the depth.");
    } else if (aperture >= 5.6 && aperture <= 11) {
      feedback.whatWorked.push("f/" + aperture.toFixed(1) + " sits in this lens's sharpest range.");
    }
    // "Wide open" depends on where the zoom was set. On an 18-135mm f/3.5-5.6,
    // f/5.6 at 135mm IS wide open; comparing against the headline f/3.5 would
    // never say so.
    const widestThere = focalLength ? widestApertureAt(lens, focalLength) : lens?.maximumApertureValue;
    if (widestThere && aperture <= widestThere + 0.1) {
      feedback.whatWorked.push(
        "That is wide open for this lens at " + (focalLength ? Math.round(focalLength) + "mm" : "this focal length")
        + ", so it is giving you all the subject separation it has."
      );
    }
  }

  // --- light ---
  if (analysis.avgLuminance < 30) {
    feedback.potentialIssues.push("The frame is very dark overall. If that was not the intent, a tripod or a faster lens buys more than pushing ISO.");
    feedback.nextExperiments.push("Try the same scene on a tripod at ISO 400 and compare sharpness and shadow noise.");
  } else if (analysis.avgLuminance > 225) {
    feedback.potentialIssues.push("The frame is very bright overall, so highlights may be clipped beyond recovery. Check the histogram's right edge.");
  }

  if (analysis.contrast < 40) {
    feedback.nextExperiments.push("Contrast is low across the frame. Either the light was flat or there is haze — try side light, or a moment when the sun is lower.");
  }

  feedback.optionalExperiment = feedback.nextExperiments.length
    ? feedback.nextExperiments[0]
    : "Change exactly one setting and shoot the frame again: aperture for depth, shutter for motion, ISO for noise. Comparing two frames that differ in one variable teaches more than ten that differ in three.";

  return feedback;
}

export { evaluatePhoto, formatShutter, evFromSettings };
