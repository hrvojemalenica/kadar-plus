export const seedGear = Object.freeze({
  camera: {
    id: "fujifilm-x-t5",
    manufacturer: "Fujifilm",
    model: "X-T5",
    sensorFormat: "APS-C",
    cropFactor: 1.5,
    hasInBodyStabilization: true,
    standardISOMinimum: 125,
    standardISOMaximum: 12800
  },
  lenses: [
    {
      id: "fujifilm-xf16-80-f4",
      manufacturer: "Fujifilm",
      model: "XF 16–80mm F4 R OIS WR",
      focalLength: "16–80mm",
      focalLengthMinimum: 16,
      focalLengthMaximum: 80,
      maximumAperture: "f/4",
      maximumApertureValue: 4,
      minimumApertureValue: 22,
      hasOpticalStabilization: true
    },
    {
      id: "fujifilm-xf35-f2",
      manufacturer: "Fujifilm",
      model: "XF 35mm F2 R WR",
      focalLength: "35mm",
      focalLengthMinimum: 35,
      focalLengthMaximum: 35,
      maximumAperture: "f/2",
      maximumApertureValue: 2,
      minimumApertureValue: 16,
      hasOpticalStabilization: false
    }
  ]
});

// A new install starts with NO gear. It used to be seeded with the owner's
// Fujifilm X-T5, which made the app silently wrong for anybody else — it would
// recommend apertures and focal lengths for a lens they did not own. Setup asks
// instead; see gear.js.
export function createInitialKit(deviceName = "This device") {
  return {
    schemaVersion: 1,
    hasCompletedOnboarding: false,
    deviceName,
    cameras: [],
    lenses: [],
    activeCameraID: null,
    activeLensID: null,
    sessions: []
  };
}

// Structural validity only: is this object safe to load and work with?
// It deliberately does NOT require gear to be present. A kit part-way through
// setup — a camera saved but no lens yet — is legitimate, and the previous
// version treated it as corrupt and threw it away on the next reload.
// Whether there is enough gear to make a recommendation is hasUsableGear() in
// gear.js, which is a different question asked at a different moment.
export function isValidKit(kit) {
  if (!kit || typeof kit !== "object" || Array.isArray(kit)) return false;
  if (!Array.isArray(kit.cameras) || !Array.isArray(kit.lenses)) return false;
  if (kit.sessions !== undefined && !Array.isArray(kit.sessions)) return false;
  // A selection may be absent, but if present it must point at real gear.
  if (kit.activeCameraID && !kit.cameras.some((camera) => camera && camera.id === kit.activeCameraID)) return false;
  if (kit.activeLensID && !kit.lenses.some((lens) => lens && lens.id === kit.activeLensID)) return false;
  return true;
}

// Returns a plain-English reason the value is not a usable kit, or null if it
// is. Used to vet imported backup files before they replace live data.
export function describeKitProblem(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return "it is not a KADAR+ backup object.";
  if (!Array.isArray(value.cameras) || value.cameras.length === 0) return "it lists no cameras.";
  if (!Array.isArray(value.lenses) || value.lenses.length === 0) return "it lists no lenses.";
  if (value.cameras.some((camera) => !camera || typeof camera.id !== "string")) return "one of its cameras has no id.";
  if (value.lenses.some((lens) => !lens || typeof lens.id !== "string")) return "one of its lenses has no id.";
  if (!value.cameras.some((camera) => camera.id === value.activeCameraID)) return "its selected camera is not in its own camera list.";
  if (!value.lenses.some((lens) => lens.id === value.activeLensID)) return "its selected lens is not in its own lens list.";
  if (value.sessions !== undefined && !Array.isArray(value.sessions)) return "its field notes are not a list.";
  return null;
}

// Fills in what an older or hand-edited backup may be missing, so the rest of
// the app can assume the shape it expects.
export function normaliseKit(value) {
  const sessions = Array.isArray(value.sessions) ? value.sessions.filter((s) => s && typeof s === "object") : [];
  return {
    ...value,
    schemaVersion: typeof value.schemaVersion === "number" ? value.schemaVersion : 1,
    hasCompletedOnboarding: value.hasCompletedOnboarding === true,
    deviceName: typeof value.deviceName === "string" && value.deviceName ? value.deviceName : "This device",
    sessions: sessions.map((session) => ({
      ...session,
      // history() reads these unconditionally; a note missing them used to
      // throw while rendering the list.
      subject: typeof session.subject === "string" ? session.subject : "unknown",
      goal: typeof session.goal === "string" ? session.goal : "unknown",
      recommendation: session.recommendation && typeof session.recommendation === "object"
        ? session.recommendation
        : { focalLengthDisplay: "—", apertureDisplay: "—", shutter: "—", isoStrategy: "—" }
    }))
  };
}

export function activeGear(kit) {
  return {
    camera: kit.cameras.find((camera) => camera.id === kit.activeCameraID),
    lens: kit.lenses.find((lens) => lens.id === kit.activeLensID)
  };
}
