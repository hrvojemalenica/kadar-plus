// HTML escaping for the string-built UI in app.js.
//
// This lives in its own module for one reason: so it can be tested without a
// DOM. The previous version was written by a script that decoded the entities
// on the way in, leaving `{"&":"&","<":"<",">":">"}` — an identity map that
// escaped nothing. It survived for days because nothing tested it.
// See test/escape.test.js.

const entities = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#039;"
};

// `&` must be listed first in the map, but the regex order does not matter
// because each character is replaced exactly once in a single pass.
export function esc(value) {
  if (value === null || value === undefined) return "";
  return String(value).replace(/[&<>"']/g, (char) => entities[char]);
}
