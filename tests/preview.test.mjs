import { test } from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { buildPreview } from "../src/preview.js";

test("preview storage preserves literal angle brackets without enabling script injection", () => {
  const state = { task: "<script>hello</script> & <one>" };
  const preview = buildPreview(
    "<!DOCTYPE html><html><head></head><body></body></html>",
    state,
  );
  const script = preview.html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const window = { addEventListener() {} };
  runInNewContext(script, { window, parent: { postMessage() {} } });
  assert.equal(window.localStorage.getItem("task"), state.task);
  assert.equal((preview.html.match(/<script>/g) || []).length, 1);
});

test("head-less documents receive CSP and storage bridge before application code", () => {
  const p = buildPreview(
    '<!DOCTYPE html><html><body><script>localStorage.getItem("x")</script></body></html>',
    { x: "1" },
  );
  assert.match(p.html, /<head><meta http-equiv="Content-Security-Policy"/);
  assert.ok(
    p.html.indexOf("Object.defineProperty(window") <
      p.html.indexOf('localStorage.getItem("x")'),
  );
});

test("the preview policy is injected into the real head despite a head tag inside a comment", () => {
  const { html } = buildPreview(
    '<!doctype html><!-- <head> --><main>Hello</main><meta content="0; url=/other" http-equiv="refresh"><base href="/other">',
  );
  assert.match(html, /<!-- <head> -->/);
  assert.match(html, /<html><head><meta http-equiv="Content-Security-Policy"/);
  assert.doesNotMatch(html, /http-equiv="refresh"|<base /);
});
