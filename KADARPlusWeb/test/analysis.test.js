import assert from "node:assert/strict";
import test from "node:test";
import { analyzePixels, describeReference } from "../recreate.js";

function solidImage(width, height, [r, g, b]) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255;
  }
  return data;
}

test("a full-size photo does not blow the stack", () => {
  // The previous implementation did Math.max(...data.filter(...)), spreading a
  // million-element array into a call. Measured: fine at 200x200, RangeError at
  // 400x400 and above. Images are downsampled to 1024px, so every real photo
  // hit it, and because the throw happened inside img.onload the promise never
  // settled and the spinner ran forever.
  for (const [w, h] of [[400, 400], [800, 600], [1024, 768], [1024, 1024]]) {
    assert.doesNotThrow(
      () => analyzePixels(solidImage(w, h, [128, 128, 128]), w, h),
      `analyzePixels threw at ${w}x${h}`
    );
  }
});

test("analysis of a large image returns usable numbers, not NaN", () => {
  const result = analyzePixels(solidImage(1024, 768, [200, 200, 200]), 1024, 768);
  assert.ok(Number.isFinite(result.avgLuminance), "avgLuminance was not a number");
  assert.ok(Number.isFinite(result.contrast), "contrast was not a number");
  assert.ok(Number.isFinite(result.edgeStrength), "edgeStrength was not a number");
  assert.ok(Number.isFinite(result.estimatedEV), "estimatedEV was not a number");
});

test("a flat image reports no contrast and no edges", () => {
  const result = analyzePixels(solidImage(512, 512, [100, 100, 100]), 512, 512);
  assert.equal(result.contrast, 0);
  assert.equal(result.edgeStrength, 0);
  assert.equal(result.dominantColor.r, 100);
});

test("contrast measures luminance range, not the red channel alone", () => {
  // Half black, half pure blue. The red channel is 0 everywhere, so the old
  // "max red minus min red" reported zero contrast for a high-contrast frame.
  const w = 400, h = 400;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4;
      if (x > w / 2) data[i + 2] = 255; // blue
      data[i + 3] = 255;
    }
  }
  const result = analyzePixels(data, w, h);
  assert.ok(result.contrast > 0, "a black-to-blue split was reported as flat");
});

test("a 1x1 image does not divide by zero", () => {
  const result = analyzePixels(solidImage(1, 1, [50, 50, 50]), 1, 1);
  assert.ok(Number.isFinite(result.avgLuminance));
});

test("focal length is reported as unknown when the file does not state it", () => {
  const analysis = analyzePixels(solidImage(400, 400, [128, 128, 128]), 400, 400);

  const withoutExif = describeReference(analysis, null);
  assert.equal(withoutExif.focalSource, "unknown");
  assert.equal(withoutExif.focalLength, null);

  // The old code inferred "wide" or "telephoto" from the aspect ratio, so a
  // vertical frame was reported as telephoto regardless of the lens used.
  assert.ok(!("focalClass" in withoutExif));
});

test("EXIF exposure is preferred over the brightness guess", () => {
  const analysis = analyzePixels(solidImage(400, 400, [20, 20, 20]), 400, 400);
  const guess = describeReference(analysis, null);
  assert.equal(guess.evSource, "estimated from image brightness");

  const measured = describeReference(analysis, {
    aperture: 16, shutter: 1 / 100, iso: 100, focalLength: 35
  });
  assert.equal(measured.evSource, "read from EXIF");
  assert.equal(Math.round(measured.ev), 15); // sunny 16
  assert.equal(measured.focalSource, "read from EXIF");
});
