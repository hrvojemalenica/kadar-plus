import assert from "node:assert/strict";
import test from "node:test";
import { esc } from "../escape.js";

test("every dangerous character is turned into an entity", () => {
  assert.equal(esc("&"), "&amp;");
  assert.equal(esc("<"), "&lt;");
  assert.equal(esc(">"), "&gt;");
  assert.equal(esc('"'), "&quot;");
  assert.equal(esc("'"), "&#039;");
});

test("the identity-map regression cannot come back", () => {
  // The broken version returned its input unchanged for &, < and >.
  const input = `& < > " '`;
  const output = esc(input);
  assert.notEqual(output, input, "esc() returned its input unchanged");
  assert.equal(output, "&amp; &lt; &gt; &quot; &#039;");
});

test("a tag in user data cannot open an element", () => {
  const hostile = '<img src=x onerror="alert(1)">';
  const output = esc(hostile);
  assert.ok(!output.includes("<"), "an unescaped < survived");
  assert.ok(!output.includes(">"), "an unescaped > survived");
  assert.equal(output, "&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
});

test("ampersands are escaped once, not twice", () => {
  assert.equal(esc("Zeiss & Sons"), "Zeiss &amp; Sons");
  // Escaping an already-escaped string double-encodes; that is expected and is
  // why esc() must be applied exactly once, at render time.
  assert.equal(esc("&amp;"), "&amp;amp;");
});

test("ordinary gear names are left readable", () => {
  assert.equal(esc("XF 16–80mm F4 R OIS WR"), "XF 16–80mm F4 R OIS WR");
  assert.equal(esc("Fujifilm X-T5"), "Fujifilm X-T5");
});

test("null and undefined render as empty, not as the word null", () => {
  assert.equal(esc(null), "");
  assert.equal(esc(undefined), "");
});

test("numbers and booleans are stringified", () => {
  assert.equal(esc(125), "125");
  assert.equal(esc(false), "false");
});
