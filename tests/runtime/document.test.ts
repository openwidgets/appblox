import test from "node:test";
import assert from "node:assert/strict";
import { createRuntimeDocument } from "../../lib/runtime/document";

test("wraps source into a complete document", () => {
  const output = createRuntimeDocument({ html: "<main>Hello</main>", css: "main { color: red }", js: "window.ready = true;" });
  assert.match(output, /<main>Hello<\/main>/);
  assert.match(output, /<style>main \{ color: red \}<\/style>/);
  assert.match(output, /<script>window.ready = true;<\/script>/);
});

test("escapes closing style and script tags inside source blocks", () => {
  const output = createRuntimeDocument({
    html: "<main>safe</main>",
    css: "/* </style><script>alert(1)</script> */",
    js: "const marker = \"</script>\";",
  });
  assert.equal((output.match(/<\/style>/gi) ?? []).length, 1);
  assert.equal((output.match(/<\/script>/gi) ?? []).length, 1);
  assert.match(output, /<\\\/style>/);
  assert.match(output, /<\\\/script>/);
});
