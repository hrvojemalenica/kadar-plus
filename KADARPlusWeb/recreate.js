import {
  evFromSettings,
  fullStopApertures,
  fullStopISOs,
  nearest,
  parseShutter,
  widestApertureAt
} from "./photo-math.js";

const decodeTimeoutMs = 15000;

// A saved field note keeps a downscaled copy of the reference, not the photo.
// An untouched frame off a modern body is 10-25MB; this is a few tens of KB,
// which is what makes keeping one per note affordable.
const thumbnailLongEdge = 480;
const thumbnailQuality = 0.72;

// ---------------------------------------------------------------------------
// Pixel analysis
// ---------------------------------------------------------------------------

function analyzePixels(data, width, height) {
  let redSum = 0, greenSum = 0, blueSum = 0, lumSum = 0;
  let lumMin = 255, lumMax = 0;
  let edgeSum = 0, edgeCount = 0, sampled = 0;

  const step = Math.max(1, Math.floor(Math.min(width, height) / 100));

  // One pass, no intermediate arrays. The previous version built two
  // million-element arrays and then did Math.max(...array), which throws
  // "Maximum call stack size exceeded" on anything above roughly 300x300 —
  // i.e. on every real photo, since images are downsampled to 1024px.
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const i = (y * width + x) * 4;
      const r = data[i], g = data[i + 1], b = data[i + 2];

      redSum += r; greenSum += g; blueSum += b;

      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      lumSum += lum;
      if (lum < lumMin) lumMin = lum;
      if (lum > lumMax) lumMax = lum;
      sampled += 1;

      if (x > 0 && y > 0 && x < width - 1 && y < height - 1) {
        const right = (y * width + (x + 1)) * 4;
        const down = ((y + 1) * width + x) * 4;
        const dx = Math.abs(r - data[right]) + Math.abs(g - data[right + 1]) + Math.abs(b - data[right + 2]);
        const dy = Math.abs(r - data[down]) + Math.abs(g - data[down + 1]) + Math.abs(b - data[down + 2]);
        edgeSum += Math.sqrt(dx * dx + dy * dy);
        edgeCount += 1;
      }
    }
  }

  if (sampled === 0) sampled = 1;

  const avgLum = lumSum / sampled;
  const edgeStrength = edgeCount ? edgeSum / edgeCount : 0;
  // Luminance range across the frame, not the range of the red channel alone.
  const contrast = lumMax - lumMin;

  return {
    // A coarse bucket. Real exposure comes from EXIF when the file carries it;
    // see evidence.ev in describeReference().
    estimatedEV: evFromLuminance(avgLum),
    dofCharacter: edgeStrength > 80 ? "shallow" : edgeStrength > 40 ? "medium" : "deep",
    motionCharacter: edgeStrength < 20 && contrast < 100 ? "blurred" : edgeStrength < 40 ? "slight-blur" : "frozen",
    avgLuminance: Math.round(avgLum),
    contrast: Math.round(contrast),
    edgeStrength: Math.round(edgeStrength),
    dominantColor: {
      r: Math.round(redSum / sampled),
      g: Math.round(greenSum / sampled),
      b: Math.round(blueSum / sampled)
    },
    aspectRatio: (width / height).toFixed(2)
  };
}

function evFromLuminance(avgLum) {
  if (avgLum > 200) return 14;
  if (avgLum > 150) return 12;
  if (avgLum > 100) return 10;
  if (avgLum > 60) return 8;
  if (avgLum > 30) return 6;
  if (avgLum > 15) return 4;
  return 2;
}

function analyzeReferenceImage(file) {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();
    let settled = false;

    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      URL.revokeObjectURL(objectUrl); // the old version leaked one URL per image
      fn(value);
    };

    // Without this the promise simply never settles and the "Analyzing..."
    // spinner runs forever. That is what happens today for iPhone HEIC files,
    // which browsers cannot decode into a canvas.
    const timer = setTimeout(
      () => finish(reject, new Error("Timed out reading this image. HEIC photos often cannot be opened by the browser — try exporting as JPEG.")),
      decodeTimeoutMs
    );

    image.onerror = () => finish(reject, new Error("This image could not be opened. If it is a HEIC file, export it as JPEG first."));

    image.onload = () => {
      try {
        const maxDim = 1024;
        let w = image.naturalWidth || image.width;
        let h = image.naturalHeight || image.height;
        if (!w || !h) throw new Error("This image reported no dimensions.");

        if (w > h) {
          if (w > maxDim) { h = Math.round(h * maxDim / w); w = maxDim; }
        } else if (h > maxDim) {
          w = Math.round(w * maxDim / h); h = maxDim;
        }

        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (!context) throw new Error("This browser would not provide a canvas to analyse the image.");
        context.drawImage(image, 0, 0, w, h);

        const imageData = context.getImageData(0, 0, w, h);
        const analysis = analyzePixels(imageData.data, w, h);
        const result = {
          ...analysis,
          width: image.naturalWidth || image.width,
          height: image.naturalHeight || image.height
        };

        // Same decode, second smaller canvas. toBlob is asynchronous, so the
        // promise settles from inside its callback — and settles anyway if the
        // browser hands back nothing, because a missing picture must never
        // cost the analysis.
        const scale = thumbnailLongEdge / Math.max(result.width, result.height);
        const thumb = document.createElement("canvas");
        thumb.width = Math.max(1, Math.round(result.width * Math.min(scale, 1)));
        thumb.height = Math.max(1, Math.round(result.height * Math.min(scale, 1)));
        thumb.getContext("2d").drawImage(image, 0, 0, thumb.width, thumb.height);

        if (typeof thumb.toBlob === "function") {
          thumb.toBlob(
            (blob) => finish(resolve, { ...result, thumbnail: blob ?? null }),
            "image/jpeg",
            thumbnailQuality
          );
        } else {
          finish(resolve, { ...result, thumbnail: null });
        }
      } catch (error) {
        // A throw inside onload does NOT reject the surrounding promise; it
        // escapes into the event loop and leaves it pending forever.
        finish(reject, error instanceof Error ? error : new Error(String(error)));
      }
    };

    image.src = objectUrl;
  });
}

// ---------------------------------------------------------------------------
// EXIF
// ---------------------------------------------------------------------------

const TYPE_SIZES = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8 };

const TAG_MAKE = 0x010f;
const TAG_MODEL = 0x0110;
const TAG_EXIF_IFD_POINTER = 0x8769;
const TAG_EXPOSURE_TIME = 0x829a;
const TAG_F_NUMBER = 0x829d;
const TAG_ISO = 0x8827;
const TAG_ISO_ALT = 0x8833;
const TAG_DATE_TIME_ORIGINAL = 0x9003;
const TAG_FOCAL_LENGTH = 0x920a;
const TAG_FOCAL_LENGTH_35MM = 0xa405;

function readTagValue(view, entryOffset, tiffStart, littleEndian) {
  const type = view.getUint16(entryOffset + 2, littleEndian);
  const count = view.getUint32(entryOffset + 4, littleEndian);
  const size = TYPE_SIZES[type];
  if (!size) return null;

  const total = size * count;
  // Values longer than four bytes are stored elsewhere and the entry holds an
  // offset. The previous version always read inline, so every RATIONAL — which
  // is every aperture, shutter and focal length — was read from the wrong bytes.
  const valueOffset = total <= 4
    ? entryOffset + 8
    : tiffStart + view.getUint32(entryOffset + 8, littleEndian);

  if (valueOffset < 0 || valueOffset + total > view.byteLength) return null;

  switch (type) {
    case 2: { // ASCII
      let text = "";
      for (let i = 0; i < count; i += 1) {
        const code = view.getUint8(valueOffset + i);
        if (code === 0) break;
        text += String.fromCharCode(code);
      }
      return text.trim();
    }
    case 1:
    case 7:
      return view.getUint8(valueOffset);
    case 3:
      return view.getUint16(valueOffset, littleEndian);
    case 4:
      return view.getUint32(valueOffset, littleEndian);
    case 9:
      return view.getInt32(valueOffset, littleEndian);
    case 5: {
      const numerator = view.getUint32(valueOffset, littleEndian);
      const denominator = view.getUint32(valueOffset + 4, littleEndian);
      return denominator ? numerator / denominator : null;
    }
    case 10: {
      const numerator = view.getInt32(valueOffset, littleEndian);
      const denominator = view.getInt32(valueOffset + 4, littleEndian);
      return denominator ? numerator / denominator : null;
    }
    default:
      return null;
  }
}

function readIFD(view, ifdStart, tiffStart, littleEndian, into) {
  if (ifdStart + 2 > view.byteLength) return null;
  const entries = view.getUint16(ifdStart, littleEndian);
  let subIfdOffset = null;

  for (let i = 0; i < entries; i += 1) {
    const entryOffset = ifdStart + 2 + i * 12;
    if (entryOffset + 12 > view.byteLength) break;

    const tag = view.getUint16(entryOffset, littleEndian);
    if (tag === TAG_EXIF_IFD_POINTER) {
      subIfdOffset = tiffStart + view.getUint32(entryOffset + 8, littleEndian);
      continue;
    }

    const value = readTagValue(view, entryOffset, tiffStart, littleEndian);
    if (value === null || value === "") continue;

    switch (tag) {
      case TAG_MAKE: into.make = String(value); break;
      case TAG_MODEL: into.model = String(value); break;
      case TAG_EXPOSURE_TIME: into.shutter = value; break;
      case TAG_F_NUMBER: into.aperture = value; break;
      case TAG_ISO:
      case TAG_ISO_ALT: into.iso = value; break;
      case TAG_FOCAL_LENGTH: into.focalLength = value; break;
      case TAG_FOCAL_LENGTH_35MM: into.focalLength35mm = value; break;
      case TAG_DATE_TIME_ORIGINAL: into.datetime = String(value); break;
      default: break;
    }
  }

  return subIfdOffset;
}

function parseExifBuffer(buffer) {
  const view = new DataView(buffer);
  if (view.byteLength < 4) return null;
  if (view.getUint16(0, false) !== 0xffd8) return null; // not a JPEG

  let offset = 2;
  while (offset + 4 <= view.byteLength) {
    if (view.getUint8(offset) !== 0xff) { offset += 1; continue; }

    const marker = view.getUint8(offset + 1);
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { offset += 2; continue; }
    if (marker === 0xda || marker === 0xd9) break; // image data starts; no more metadata

    const length = view.getUint16(offset + 2, false);
    if (length < 2) break;

    if (marker === 0xe1 && offset + 4 + 6 <= view.byteLength) {
      const isExif =
        view.getUint32(offset + 4, false) === 0x45786966 && // "Exif"
        view.getUint16(offset + 8, false) === 0x0000;

      if (isExif) {
        const tiffStart = offset + 10;
        if (tiffStart + 8 > view.byteLength) return null;

        const endian = view.getUint16(tiffStart, false);
        if (endian !== 0x4949 && endian !== 0x4d4d) return null;
        const littleEndian = endian === 0x4949;
        if (view.getUint16(tiffStart + 2, littleEndian) !== 0x002a) return null;

        const result = {
          make: "", model: "", datetime: "",
          focalLength: null, focalLength35mm: null,
          aperture: null, shutter: null, iso: null
        };

        const ifd0 = tiffStart + view.getUint32(tiffStart + 4, littleEndian);
        const subIfd = readIFD(view, ifd0, tiffStart, littleEndian, result);
        // Aperture, shutter, ISO and focal length live in the Exif SubIFD, not
        // in IFD0. The previous parser never followed this pointer, so it could
        // only ever return the camera make and model.
        if (subIfd !== null && subIfd > 0) readIFD(view, subIfd, tiffStart, littleEndian, result);

        const foundSomething = result.make || result.model || result.aperture ||
          result.shutter || result.iso || result.focalLength;
        return foundSomething ? result : null;
      }
    }

    offset += 2 + length;
  }

  return null;
}

function readEXIF(file) {
  return new Promise((resolve) => {
    // EXIF lives near the front, but the APP1 segment can carry a thumbnail, so
    // read enough to walk past it. Resolves null on any problem: missing EXIF is
    // a normal outcome, not an error worth failing the whole analysis over.
    const slice = file.slice(0, 512 * 1024);
    const reader = new FileReader();
    let settled = false;

    const finish = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };

    const timer = setTimeout(() => finish(null), decodeTimeoutMs);

    reader.onerror = () => finish(null);
    reader.onabort = () => finish(null);
    reader.onload = (event) => {
      try {
        finish(parseExifBuffer(event.target.result));
      } catch {
        // A malformed or truncated file must not leave the promise pending.
        finish(null);
      }
    };

    try {
      reader.readAsArrayBuffer(slice);
    } catch {
      finish(null);
    }
  });
}

// ---------------------------------------------------------------------------
// Adapting a reference to the user's gear
// ---------------------------------------------------------------------------

// What the reference was actually shot at, and how confident we are about it.
// Anything we cannot read is reported as unknown rather than invented.
function describeReference(analysis, exif) {
  const exifEV = exif ? evFromSettings(exif.aperture, exif.shutter, exif.iso) : null;

  let focalEquivalent = null;
  if (exif?.focalLength35mm > 0) focalEquivalent = exif.focalLength35mm;
  else if (exif?.focalLength > 0) focalEquivalent = null; // needs the source body's crop factor, which EXIF rarely states

  return {
    ev: exifEV ?? analysis.estimatedEV,
    evSource: exifEV === null ? "estimated from image brightness" : "read from EXIF",
    focalLength: exif?.focalLength ?? null,
    focalEquivalent,
    // Deliberately absent unless EXIF supplies it. The old code guessed focal
    // length from the image's aspect ratio, which carries no such information:
    // a 3:2 frame is 3:2 at 16mm and at 200mm, and a vertical crop was being
    // reported as "telephoto".
    focalSource: exif?.focalLength ? "read from EXIF" : "unknown",
    aperture: exif?.aperture ?? null,
    shutter: exif?.shutter ?? null,
    iso: exif?.iso ?? null
  };
}

function adaptToGear(analysis, exif, camera, lens) {
  const compromises = [];
  const notes = [];
  const reference = describeReference(analysis, exif);
  const cropFactor = camera.cropFactor || 1.5;

  // --- focal length ---
  let recommendedFL;
  if (reference.focalEquivalent > 0) {
    const wanted = reference.focalEquivalent / cropFactor;
    recommendedFL = Math.round(Math.max(lens.focalLengthMinimum, Math.min(lens.focalLengthMaximum, wanted)));
    if (wanted > lens.focalLengthMaximum) {
      compromises.push("Reference framing is about " + Math.round(reference.focalEquivalent) + "mm equivalent; your longest is " + Math.round(lens.focalLengthMaximum * cropFactor) + "mm equivalent. Move closer or crop.");
    } else if (wanted < lens.focalLengthMinimum) {
      compromises.push("Reference framing is about " + Math.round(reference.focalEquivalent) + "mm equivalent; your widest is " + Math.round(lens.focalLengthMinimum * cropFactor) + "mm equivalent. Step back or stitch.");
    }
  } else if (reference.focalLength > 0) {
    recommendedFL = Math.round(Math.max(lens.focalLengthMinimum, Math.min(lens.focalLengthMaximum, reference.focalLength)));
    notes.push("Matched the reference's " + Math.round(reference.focalLength) + "mm directly. EXIF did not state the sensor size, so the framing may differ if it was shot on a different format.");
  } else {
    recommendedFL = Math.round((lens.focalLengthMinimum + lens.focalLengthMaximum) / 2);
    notes.push("The photo carries no focal length, and it cannot be recovered from the pixels. Starting at " + recommendedFL + "mm — frame it by eye.");
  }

  // --- aperture ---
  // Taken at the focal length chosen just above, not at the lens's headline
  // figure: a zoom marked f/3.5-5.6 does not give f/3.5 at the long end.
  const widest = widestApertureAt(lens, recommendedFL) ?? lens.maximumApertureValue;
  const narrowest = lens.minimumApertureValue;
  if (widest > lens.maximumApertureValue + 0.05) {
    compromises.push("At " + recommendedFL + "mm this lens opens to about f/" + Number(widest.toFixed(1))
      + ", not the f/" + lens.maximumApertureValue + " it manages at " + lens.focalLengthMinimum + "mm.");
  }
  const usable = fullStopApertures.filter((a) => a >= widest && a <= narrowest);

  let recommendedAperture;
  if (reference.aperture > 0) {
    recommendedAperture = Math.min(Math.max(reference.aperture, widest), narrowest);
    if (reference.aperture < widest) {
      compromises.push("Reference was shot at f/" + reference.aperture.toFixed(1) + "; this lens opens only to f/" + Number(widest.toFixed(1)) + " here, so the background will be less separated.");
    }
  } else if (analysis.dofCharacter === "shallow") {
    recommendedAperture = widest;
    if (widest >= 4) compromises.push("This lens opens to f/" + Number(widest.toFixed(1)) + " here, so separation will be modest compared with a faster prime.");
    notes.push("Depth of field was estimated from edge detail, not read from the file. Treat it as a starting point.");
  } else {
    recommendedAperture = nearest(usable, analysis.dofCharacter === "deep" ? 8 : 5.6) ?? widest;
    notes.push("Depth of field was estimated from edge detail, not read from the file. Treat it as a starting point.");
  }

  // --- shutter ---
  let recommendedShutter;
  if (reference.shutter > 0) {
    recommendedShutter = reference.shutter;
  } else if (analysis.motionCharacter === "blurred") {
    recommendedShutter = 1 / 15;
  } else if (analysis.motionCharacter === "slight-blur") {
    recommendedShutter = 1 / 60;
  } else {
    recommendedShutter = 1 / 250;
  }

  // --- ISO, from the exposure triangle ---
  const isoFloor = camera.standardISOMinimum || 125;
  const isoCeiling = Math.min(12800, camera.standardISOMaximum || 12800);
  const av = Math.log2(recommendedAperture * recommendedAperture);
  const tv = -Math.log2(recommendedShutter);
  // Av + Tv = EV + Sv, so Sv = Av + Tv - EV. The original had this inverted,
  // which flipped the ISO around base: a reference shot at ISO 800 came back
  // as ISO 125 at the same aperture and shutter, and dim scenes were told to
  // shoot at minimum ISO.
  const sv = av + tv - reference.ev;
  const rawISO = Math.pow(2, sv) * 100;
  const snappedISO = nearest(fullStopISOs, rawISO) ?? isoFloor;
  const recommendedISO = Math.min(isoCeiling, Math.max(isoFloor, snappedISO));

  if (reference.iso > isoCeiling) {
    compromises.push("Reference used ISO " + reference.iso + "; this body tops out at ISO " + isoCeiling + ".");
  }
  if (rawISO > isoCeiling) {
    compromises.push("Matching that exposure needs about ISO " + Math.round(rawISO) + ", above this body's ISO " + isoCeiling + ". Open up, slow down, or accept underexposure.");
  }
  if (reference.evSource !== "read from EXIF") {
    notes.push("Exposure was estimated from overall image brightness, which cannot tell a dark subject in bright light from a bright subject in dim light. Meter the scene.");
  }

  return {
    recommendedFL,
    recommendedAperture,
    recommendedShutter,       // seconds
    recommendedISO,
    equivalentFL: Math.round(recommendedFL * cropFactor),
    compromises,
    notes,
    reference,
    analysis,
    exif
  };
}

export {
  analyzeReferenceImage,
  readEXIF,
  parseExifBuffer,
  adaptToGear,
  describeReference,
  analyzePixels,
  evFromSettings,
  nearest,
  parseShutter,
  fullStopApertures,
  fullStopISOs
};
