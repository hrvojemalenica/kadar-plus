// A starting list of common gear, so setup is a search rather than a form.
//
// IMPORTANT, and the reason this file is deliberately short:
//
// Every entry here is a prefill for the setup form, never a replacement for
// it. Choosing an item fills the fields and leaves them editable, so a wrong
// value is visible and correctable rather than silently shaping every
// recommendation. Nothing is gated behind this list — "my gear isn't listed"
// is always available.
//
// What is trustworthy here and what is not:
//
//   Lenses are safe. A lens's specification is its name: "18-50mm F2.8" says
//   the focal range and the aperture, and OSS/OIS/IS/VR in the name says it is
//   stabilised. These entries are transcription, not recall.
//
//   Cameras are less safe. Sensor format is reliable. In-body stabilisation is
//   from knowledge rather than a datasheet, so check it against your camera —
//   it changes how cautious KADAR+ is about slow handheld shutter speeds.
//
//   ISO ranges are mostly ABSENT ON PURPOSE. A wrong ceiling silently caps
//   every recommendation, and it is the figure I am least sure of. Where it is
//   omitted the sensor-size default applies and you can correct it on the Kit
//   screen. Only add one here if you have checked it.
//
// To add gear: copy a nearby line. Cameras take the sensorFormat keys from
// gear.js. Lens numbers come straight off the barrel.

export const cameras = [
  // --- Sony APS-C ---
  { name: "Sony a6700", sensorFormat: "aps-c", hasStabilisation: true },
  { name: "Sony a6600", sensorFormat: "aps-c", hasStabilisation: true },
  { name: "Sony a6400", sensorFormat: "aps-c", hasStabilisation: false },
  { name: "Sony a6100", sensorFormat: "aps-c", hasStabilisation: false },
  { name: "Sony a6000", sensorFormat: "aps-c", hasStabilisation: false },
  { name: "Sony ZV-E10", sensorFormat: "aps-c", hasStabilisation: false },

  // --- Sony full frame ---
  { name: "Sony a7 IV", sensorFormat: "full-frame", hasStabilisation: true },
  { name: "Sony a7 III", sensorFormat: "full-frame", hasStabilisation: true },
  { name: "Sony a7C II", sensorFormat: "full-frame", hasStabilisation: true },
  { name: "Sony a7R V", sensorFormat: "full-frame", hasStabilisation: true },
  { name: "Sony a7S III", sensorFormat: "full-frame", hasStabilisation: true },
  { name: "Sony a9 III", sensorFormat: "full-frame", hasStabilisation: true },
  { name: "Sony a1", sensorFormat: "full-frame", hasStabilisation: true },

  // --- Canon APS-C (1.6x, not 1.5x) ---
  { name: "Canon EOS R7", sensorFormat: "aps-c-canon", hasStabilisation: true },
  { name: "Canon EOS R10", sensorFormat: "aps-c-canon", hasStabilisation: false },
  { name: "Canon EOS R50", sensorFormat: "aps-c-canon", hasStabilisation: false },
  { name: "Canon EOS R100", sensorFormat: "aps-c-canon", hasStabilisation: false },
  { name: "Canon EOS 90D", sensorFormat: "aps-c-canon", hasStabilisation: false },
  { name: "Canon EOS M50 Mark II", sensorFormat: "aps-c-canon", hasStabilisation: false },

  // --- Canon full frame ---
  { name: "Canon EOS R5", sensorFormat: "full-frame", hasStabilisation: true },
  { name: "Canon EOS R6 Mark II", sensorFormat: "full-frame", hasStabilisation: true },
  { name: "Canon EOS R3", sensorFormat: "full-frame", hasStabilisation: true },
  { name: "Canon EOS R8", sensorFormat: "full-frame", hasStabilisation: false },
  { name: "Canon EOS RP", sensorFormat: "full-frame", hasStabilisation: false },
  { name: "Canon EOS 5D Mark IV", sensorFormat: "full-frame", hasStabilisation: false },

  // --- Nikon APS-C ---
  { name: "Nikon Z50", sensorFormat: "aps-c", hasStabilisation: false },
  { name: "Nikon Z fc", sensorFormat: "aps-c", hasStabilisation: false },
  { name: "Nikon Z30", sensorFormat: "aps-c", hasStabilisation: false },
  { name: "Nikon D7500", sensorFormat: "aps-c", hasStabilisation: false },

  // --- Nikon full frame ---
  { name: "Nikon Z8", sensorFormat: "full-frame", hasStabilisation: true },
  { name: "Nikon Z9", sensorFormat: "full-frame", hasStabilisation: true },
  { name: "Nikon Zf", sensorFormat: "full-frame", hasStabilisation: true },
  { name: "Nikon Z6 II", sensorFormat: "full-frame", hasStabilisation: true },
  { name: "Nikon Z7 II", sensorFormat: "full-frame", hasStabilisation: true },
  { name: "Nikon Z5", sensorFormat: "full-frame", hasStabilisation: true },
  { name: "Nikon D850", sensorFormat: "full-frame", hasStabilisation: false },

  // --- Fujifilm ---
  // The X-T5's ISO range is the one figure in this file taken from verified
  // data rather than recall: it is the seeded gear in core.js.
  { name: "Fujifilm X-T5", sensorFormat: "aps-c", hasStabilisation: true, isoMinimum: 125, isoMaximum: 12800 },
  { name: "Fujifilm X-T50", sensorFormat: "aps-c", hasStabilisation: true },
  { name: "Fujifilm X-T4", sensorFormat: "aps-c", hasStabilisation: true },
  { name: "Fujifilm X-H2", sensorFormat: "aps-c", hasStabilisation: true },
  { name: "Fujifilm X-H2S", sensorFormat: "aps-c", hasStabilisation: true },
  { name: "Fujifilm X-S20", sensorFormat: "aps-c", hasStabilisation: true },
  { name: "Fujifilm X-T30 II", sensorFormat: "aps-c", hasStabilisation: false },
  { name: "Fujifilm X-E4", sensorFormat: "aps-c", hasStabilisation: false },
  { name: "Fujifilm X100V", sensorFormat: "aps-c", hasStabilisation: false },
  { name: "Fujifilm X100VI", sensorFormat: "aps-c", hasStabilisation: true },

  // --- Micro Four Thirds ---
  { name: "OM System OM-1", sensorFormat: "micro-four-thirds", hasStabilisation: true },
  { name: "OM System OM-5", sensorFormat: "micro-four-thirds", hasStabilisation: true },
  { name: "Olympus OM-D E-M10 Mark IV", sensorFormat: "micro-four-thirds", hasStabilisation: true },
  { name: "Panasonic Lumix G9 II", sensorFormat: "micro-four-thirds", hasStabilisation: true },
  { name: "Panasonic Lumix GH6", sensorFormat: "micro-four-thirds", hasStabilisation: true },
  { name: "Panasonic Lumix GH5 II", sensorFormat: "micro-four-thirds", hasStabilisation: true },

  // --- Panasonic full frame ---
  { name: "Panasonic Lumix S5 II", sensorFormat: "full-frame", hasStabilisation: true }
];

export const lenses = [
  // --- Sony E, APS-C ---
  { name: "Sony E 16-50mm F3.5-5.6 PZ OSS", focalMinimum: 16, focalMaximum: 50, widestAperture: 3.5, widestApertureLong: 5.6, hasStabilisation: true },
  { name: "Sony E 18-135mm F3.5-5.6 OSS", focalMinimum: 18, focalMaximum: 135, widestAperture: 3.5, widestApertureLong: 5.6, hasStabilisation: true },
  { name: "Sony E 55-210mm F4.5-6.3 OSS", focalMinimum: 55, focalMaximum: 210, widestAperture: 4.5, widestApertureLong: 6.3, hasStabilisation: true },
  { name: "Sony E 35mm F1.8 OSS", focalMinimum: 35, focalMaximum: 35, widestAperture: 1.8, hasStabilisation: true },
  { name: "Sony E 50mm F1.8 OSS", focalMinimum: 50, focalMaximum: 50, widestAperture: 1.8, hasStabilisation: true },
  { name: "Sony E 11mm F1.8", focalMinimum: 11, focalMaximum: 11, widestAperture: 1.8, hasStabilisation: false },
  { name: "Sony E 15mm F1.4 G", focalMinimum: 15, focalMaximum: 15, widestAperture: 1.4, hasStabilisation: false },

  // --- Sigma, APS-C mirrorless ---
  { name: "Sigma 18-50mm F2.8 DC DN", focalMinimum: 18, focalMaximum: 50, widestAperture: 2.8, hasStabilisation: false },
  { name: "Sigma 16mm F1.4 DC DN", focalMinimum: 16, focalMaximum: 16, widestAperture: 1.4, hasStabilisation: false },
  { name: "Sigma 30mm F1.4 DC DN", focalMinimum: 30, focalMaximum: 30, widestAperture: 1.4, hasStabilisation: false },
  { name: "Sigma 56mm F1.4 DC DN", focalMinimum: 56, focalMaximum: 56, widestAperture: 1.4, hasStabilisation: false },

  // --- Sony FE, full frame ---
  { name: "Sony FE 28-70mm F3.5-5.6 OSS", focalMinimum: 28, focalMaximum: 70, widestAperture: 3.5, widestApertureLong: 5.6, hasStabilisation: true },
  { name: "Sony FE 24-70mm F2.8 GM II", focalMinimum: 24, focalMaximum: 70, widestAperture: 2.8, hasStabilisation: false },
  { name: "Sony FE 70-200mm F2.8 GM OSS II", focalMinimum: 70, focalMaximum: 200, widestAperture: 2.8, hasStabilisation: true },
  { name: "Sony FE 50mm F1.8", focalMinimum: 50, focalMaximum: 50, widestAperture: 1.8, hasStabilisation: false },
  { name: "Sony FE 85mm F1.8", focalMinimum: 85, focalMaximum: 85, widestAperture: 1.8, hasStabilisation: false },
  { name: "Sony FE 20mm F1.8 G", focalMinimum: 20, focalMaximum: 20, widestAperture: 1.8, hasStabilisation: false },

  // --- Canon RF ---
  { name: "Canon RF-S 18-45mm F4.5-6.3 IS STM", focalMinimum: 18, focalMaximum: 45, widestAperture: 4.5, widestApertureLong: 6.3, hasStabilisation: true },
  { name: "Canon RF-S 18-150mm F3.5-6.3 IS STM", focalMinimum: 18, focalMaximum: 150, widestAperture: 3.5, widestApertureLong: 6.3, hasStabilisation: true },
  { name: "Canon RF 24-105mm F4 L IS USM", focalMinimum: 24, focalMaximum: 105, widestAperture: 4, hasStabilisation: true },
  { name: "Canon RF 24-105mm F4-7.1 IS STM", focalMinimum: 24, focalMaximum: 105, widestAperture: 4, widestApertureLong: 7.1, hasStabilisation: true },
  { name: "Canon RF 70-200mm F2.8 L IS USM", focalMinimum: 70, focalMaximum: 200, widestAperture: 2.8, hasStabilisation: true },
  { name: "Canon RF 50mm F1.8 STM", focalMinimum: 50, focalMaximum: 50, widestAperture: 1.8, hasStabilisation: false },
  { name: "Canon RF 85mm F2 IS STM", focalMinimum: 85, focalMaximum: 85, widestAperture: 2, hasStabilisation: true },

  // --- Nikon Z ---
  { name: "Nikon Z DX 16-50mm F3.5-6.3 VR", focalMinimum: 16, focalMaximum: 50, widestAperture: 3.5, widestApertureLong: 6.3, hasStabilisation: true },
  { name: "Nikon Z DX 50-250mm F4.5-6.3 VR", focalMinimum: 50, focalMaximum: 250, widestAperture: 4.5, widestApertureLong: 6.3, hasStabilisation: true },
  { name: "Nikon Z 24-70mm F4 S", focalMinimum: 24, focalMaximum: 70, widestAperture: 4, hasStabilisation: false },
  { name: "Nikon Z 24-70mm F2.8 S", focalMinimum: 24, focalMaximum: 70, widestAperture: 2.8, hasStabilisation: false },
  { name: "Nikon Z 35mm F1.8 S", focalMinimum: 35, focalMaximum: 35, widestAperture: 1.8, hasStabilisation: false },
  { name: "Nikon Z 50mm F1.8 S", focalMinimum: 50, focalMaximum: 50, widestAperture: 1.8, hasStabilisation: false },

  // --- Fujifilm XF ---
  { name: "Fujifilm XF 16-80mm F4 R OIS WR", focalMinimum: 16, focalMaximum: 80, widestAperture: 4, hasStabilisation: true },
  { name: "Fujifilm XF 18-55mm F2.8-4 R LM OIS", focalMinimum: 18, focalMaximum: 55, widestAperture: 2.8, widestApertureLong: 4, hasStabilisation: true },
  { name: "Fujifilm XF 15-45mm F3.5-5.6 OIS PZ", focalMinimum: 15, focalMaximum: 45, widestAperture: 3.5, widestApertureLong: 5.6, hasStabilisation: true },
  { name: "Fujifilm XF 55-200mm F3.5-4.8 R LM OIS", focalMinimum: 55, focalMaximum: 200, widestAperture: 3.5, widestApertureLong: 4.8, hasStabilisation: true },
  { name: "Fujifilm XF 10-24mm F4 R OIS WR", focalMinimum: 10, focalMaximum: 24, widestAperture: 4, hasStabilisation: true },
  { name: "Fujifilm XF 35mm F2 R WR", focalMinimum: 35, focalMaximum: 35, widestAperture: 2, hasStabilisation: false },
  { name: "Fujifilm XF 23mm F1.4 R", focalMinimum: 23, focalMaximum: 23, widestAperture: 1.4, hasStabilisation: false },
  { name: "Fujifilm XF 56mm F1.2 R", focalMinimum: 56, focalMaximum: 56, widestAperture: 1.2, hasStabilisation: false },

  // --- Micro Four Thirds ---
  { name: "M.Zuiko 12-40mm F2.8 PRO", focalMinimum: 12, focalMaximum: 40, widestAperture: 2.8, hasStabilisation: false },
  { name: "M.Zuiko 14-42mm F3.5-5.6 EZ", focalMinimum: 14, focalMaximum: 42, widestAperture: 3.5, widestApertureLong: 5.6, hasStabilisation: false },
  { name: "M.Zuiko 45mm F1.8", focalMinimum: 45, focalMaximum: 45, widestAperture: 1.8, hasStabilisation: false },
  { name: "Panasonic Lumix G 12-60mm F3.5-5.6 OIS", focalMinimum: 12, focalMaximum: 60, widestAperture: 3.5, widestApertureLong: 5.6, hasStabilisation: true },
  { name: "Leica DG 12-60mm F2.8-4 OIS", focalMinimum: 12, focalMaximum: 60, widestAperture: 2.8, widestApertureLong: 4, hasStabilisation: true }
];

// Loose matching so "a6700", "A6700" and "sony a 6700" all find the same body,
// and "18-50" finds the Sigma. Punctuation and spacing vary too much between
// how gear is named and how people type it to match literally.
function normalise(text) {
  return String(text).toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function matchGear(list, query, limit = 6) {
  const needle = normalise(query);
  if (needle.length < 2) return [];

  const scored = [];
  for (const item of list) {
    const haystack = normalise(item.name);
    const at = haystack.indexOf(needle);
    if (at === -1) continue;
    // Earlier matches rank higher, so typing "z5" surfaces the Z5 before the
    // lenses whose names merely contain it.
    scored.push({ item, score: at });
  }

  return scored
    .sort((a, b) => a.score - b.score || a.item.name.length - b.item.name.length)
    .slice(0, limit)
    .map((entry) => entry.item);
}

// A one-line summary for the picker, built from the entry itself so it cannot
// drift from the values that will be filled in.
export function describeCatalogLens(lens) {
  const range = lens.focalMinimum === lens.focalMaximum
    ? `${lens.focalMinimum}mm`
    : `${lens.focalMinimum}–${lens.focalMaximum}mm`;
  const aperture = lens.widestApertureLong && lens.widestApertureLong !== lens.widestAperture
    ? `f/${lens.widestAperture}–${lens.widestApertureLong}`
    : `f/${lens.widestAperture}`;
  return [range, aperture, lens.hasStabilisation ? "stabilised" : null].filter(Boolean).join(" · ");
}

export function describeCatalogCamera(camera, sensorFormats) {
  const format = sensorFormats?.[camera.sensorFormat];
  return [
    format ? `${format.label} · ${format.cropFactor}× crop` : camera.sensorFormat,
    camera.hasStabilisation ? "stabilised body" : "no stabilisation"
  ].join(" · ");
}
