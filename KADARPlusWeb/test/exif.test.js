import assert from "node:assert/strict";
import test from "node:test";
import { parseExifBuffer } from "../recreate.js";

// Builds a minimal but structurally real JPEG carrying an APP1/Exif segment.
// Make and Model sit in IFD0; exposure data sits in the Exif SubIFD behind tag
// 0x8769, and the rationals live in the data area rather than inline. Those two
// facts are exactly what the previous parser got wrong.
function buildJpegWithExif({ make, model, exposureTime, fNumber, iso, focalLength, endian = "II" }) {
  const little = endian === "II";
  const makeBytes = Buffer.from(make + "\0", "latin1");
  const modelBytes = Buffer.from(model + "\0", "latin1");

  const IFD0_AT = 8;
  const IFD0_SIZE = 2 + 3 * 12 + 4;
  const MAKE_AT = IFD0_AT + IFD0_SIZE;
  const MODEL_AT = MAKE_AT + makeBytes.length;
  const SUBIFD_AT = MODEL_AT + modelBytes.length;
  const SUBIFD_SIZE = 2 + 4 * 12 + 4;
  const EXPOSURE_AT = SUBIFD_AT + SUBIFD_SIZE;
  const FNUMBER_AT = EXPOSURE_AT + 8;
  const FOCAL_AT = FNUMBER_AT + 8;
  const TIFF_SIZE = FOCAL_AT + 8;

  const tiff = Buffer.alloc(TIFF_SIZE);
  const u16 = (value, at) => little ? tiff.writeUInt16LE(value, at) : tiff.writeUInt16BE(value, at);
  const u32 = (value, at) => little ? tiff.writeUInt32LE(value, at) : tiff.writeUInt32BE(value, at);

  tiff.write(endian, 0, "latin1");
  u16(0x002a, 2);
  u32(IFD0_AT, 4);

  // --- IFD0 ---
  let p = IFD0_AT;
  u16(3, p); p += 2;
  const entry = (tag, type, count, valueOrOffset) => {
    u16(tag, p);
    u16(type, p + 2);
    u32(count, p + 4);
    // A SHORT that fits inline is written into the first two bytes of the
    // value field, which on a big-endian file is not where a UInt32 would put
    // a small number.
    if (type === 3 && count === 1) u16(valueOrOffset, p + 8);
    else u32(valueOrOffset, p + 8);
    p += 12;
  };
  entry(0x010f, 2, makeBytes.length, MAKE_AT);   // Make, ASCII, stored at offset
  entry(0x0110, 2, modelBytes.length, MODEL_AT); // Model
  entry(0x8769, 4, 1, SUBIFD_AT);                // Exif SubIFD pointer
  tiff.writeUInt32LE(0, p);                      // no IFD1

  makeBytes.copy(tiff, MAKE_AT);
  modelBytes.copy(tiff, MODEL_AT);

  // --- Exif SubIFD ---
  p = SUBIFD_AT;
  tiff.writeUInt16LE(4, p); p += 2;
  entry(0x829a, 5, 1, EXPOSURE_AT);  // ExposureTime, RATIONAL
  entry(0x829d, 5, 1, FNUMBER_AT);   // FNumber, RATIONAL
  entry(0x8827, 3, 1, iso);          // ISO, SHORT, small enough to sit inline
  entry(0x920a, 5, 1, FOCAL_AT);     // FocalLength, RATIONAL
  u32(0, p);

  u32(exposureTime[0], EXPOSURE_AT);
  u32(exposureTime[1], EXPOSURE_AT + 4);
  u32(fNumber[0], FNUMBER_AT);
  u32(fNumber[1], FNUMBER_AT + 4);
  u32(focalLength[0], FOCAL_AT);
  u32(focalLength[1], FOCAL_AT + 4);

  const app1Payload = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff]);
  const app1Header = Buffer.alloc(4);
  app1Header.writeUInt16BE(0xffe1, 0);
  app1Header.writeUInt16BE(app1Payload.length + 2, 2);

  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),          // SOI
    app1Header, app1Payload,
    Buffer.from([0xff, 0xda, 0x00, 0x02]), // SOS
    Buffer.from([0x00, 0x11, 0x22]),       // pretend image data
    Buffer.from([0xff, 0xd9])              // EOI
  ]);
}

function toArrayBuffer(buffer) {
  return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
}

const sample = {
  make: "FUJIFILM",
  model: "X-T5",
  exposureTime: [1, 250],
  fNumber: [28, 10],
  iso: 400,
  focalLength: [35, 1]
};

test("aperture and shutter are read from the Exif SubIFD", () => {
  const exif = parseExifBuffer(toArrayBuffer(buildJpegWithExif(sample)));
  assert.ok(exif, "no EXIF was returned at all");

  // The old parser left these null on every photo ever opened: it never
  // followed tag 0x8769, and it assigned to result.fNumber / result.exposureTime
  // while the whole app read exif.aperture / exif.shutter.
  assert.equal(exif.aperture, 2.8);
  assert.equal(exif.shutter, 1 / 250);
  assert.equal(exif.iso, 400);
  assert.equal(exif.focalLength, 35);
});

test("make and model are read from IFD0 and not truncated to four bytes", () => {
  const exif = parseExifBuffer(toArrayBuffer(buildJpegWithExif(sample)));
  assert.equal(exif.make, "FUJIFILM");
  assert.equal(exif.model, "X-T5");
});

test("big-endian (MM) files parse identically to little-endian (II) ones", () => {
  // Canon and Nikon commonly write MM. Reading these with a hardcoded byte
  // order yields garbage rather than an error, so it must be exercised.
  const little = parseExifBuffer(toArrayBuffer(buildJpegWithExif({ ...sample, endian: "II" })));
  const big = parseExifBuffer(toArrayBuffer(buildJpegWithExif({ ...sample, endian: "MM" })));

  assert.ok(big, "big-endian file produced no EXIF");
  assert.deepEqual(big, little);
  assert.equal(big.aperture, 2.8);
  assert.equal(big.shutter, 1 / 250);
  assert.equal(big.iso, 400);
  assert.equal(big.make, "FUJIFILM");
});

test("a file with no EXIF returns null instead of throwing", () => {
  const plain = Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    Buffer.from([0xff, 0xda, 0x00, 0x02]),
    Buffer.from([0x01, 0x02, 0x03]),
    Buffer.from([0xff, 0xd9])
  ]);
  assert.equal(parseExifBuffer(toArrayBuffer(plain)), null);
});

test("something that is not a JPEG returns null instead of throwing", () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.equal(parseExifBuffer(toArrayBuffer(png)), null);
});

test("a truncated file returns null instead of throwing", () => {
  const full = buildJpegWithExif(sample);
  for (const cut of [4, 12, 30, 60, 90, 120]) {
    const truncated = full.subarray(0, cut);
    assert.doesNotThrow(
      () => parseExifBuffer(toArrayBuffer(truncated)),
      `parser threw on a file truncated to ${cut} bytes`
    );
  }
});

test("an entry pointing outside the buffer is ignored, not read", () => {
  const corrupt = buildJpegWithExif(sample);
  // Point the Make tag's value offset far beyond the end of the file.
  const tiffStart = 2 + 4 + 6;
  const makeEntry = tiffStart + 8 + 2;
  corrupt.writeUInt32LE(0xffffff, makeEntry + 8);
  assert.doesNotThrow(() => parseExifBuffer(toArrayBuffer(corrupt)));
  const exif = parseExifBuffer(toArrayBuffer(corrupt));
  assert.equal(exif.make, "", "an out-of-bounds offset should yield nothing");
  assert.equal(exif.aperture, 2.8, "the other tags should still parse");
});
