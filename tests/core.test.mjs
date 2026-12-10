import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../server/store.mjs";
import { generate, validateHtml, applyPatch } from "../server/generator.mjs";

test("projects, app data and versions survive reopening, and ownership is enforced", () => {
  const dir = mkdtempSync(join(tmpdir(), "mini-dw-"));
  let s = new Store(join(dir, "db.sqlite"));
  const p = s.createProject("alice", "my app", "make a board");
  s.addVersion("alice", p.id, {
    html: "<html>v1</html>",
    mode: "template",
    prompt: "a",
    checks: [],
  });
  s.saveState("alice", p.id, { tasks: "[1]" });
  assert.equal(s.project("bob", p.id), null);
  assert.throws(() => s.saveState("bob", p.id, {}));
  s.close();
  s = new Store(join(dir, "db.sqlite"));
  assert.equal(s.project("alice", p.id).versions.length, 1);
  assert.deepEqual(s.project("alice", p.id).state, { tasks: "[1]" });
  s.addVersion("alice", p.id, {
    html: "<html>v2</html>",
    mode: "model",
    prompt: "b",
    checks: [],
  });
  const v1 = s.project("alice", p.id).versions.at(-1);
  s.restore("alice", p.id, v1.id);
  assert.equal(s.project("alice", p.id).html, "<html>v1</html>");
  assert.equal(s.project("alice", p.id).versions.length, 3);
  s.close();
  rmSync(dir, { recursive: true });
});

test("no key generates a complete interactive template and explicitly marks its source", async () => {
  const r = await generate({
    prompt: "我要一个可以添加任务的看板",
    config: {},
  });
  assert.equal(r.mode, "template");
  assert.match(r.html, /<script>/);
  assert.match(r.html, /localStorage/);
  assert.equal(
    validateHtml(r.html).every((c) => c.ok),
    true,
  );
});

test("transient model errors are retried once and surface as failures", async () => {
  let calls = 0;
  const config = {
    apiKey: "test",
    baseUrl: "http://unused",
    model: "test",
    fetcher: async () => {
      calls++;
      return new Response("{}", { status: 429 });
    },
    retryDelay: 1,
  };
  await assert.rejects(generate({ prompt: "番茄钟", config }), {
    code: "busy",
  });
  assert.equal(calls, 2);
  await assert.rejects(
    generate({ prompt: "改成蓝色", previousHtml: "<html>old</html>", config }),
    { code: "busy" },
  );
  assert.equal(calls, 4);
});

test("a real compatible model response is used and truncated output is rejected", async () => {
  const html =
    "<!DOCTYPE html><html><head><title>X</title></head><body><button>Hi</button><script>let x=1;</script></body></html>";
  const config = {
    apiKey: "test",
    baseUrl: "http://unused",
    model: "test",
    fetcher: async () =>
      Response.json({
        choices: [{ finish_reason: "stop", message: { content: html } }],
      }),
  };
  assert.equal((await generate({ prompt: "test app", config })).mode, "model");
  config.fetcher = async () =>
    Response.json({
      choices: [{ finish_reason: "length", message: { content: html } }],
    });
  await assert.rejects(generate({ prompt: "test app", config }), {
    code: "invalid_output",
  });
});

test("DeepSeek requests use JSON output and leave compatible providers unchanged", async () => {
  const requests = [];
  const config = {
    apiKey: "fake-test-key",
    model: "deepseek-v4-pro",
    fetcher: async (url, init) => {
      requests.push({ url, body: JSON.parse(init.body) });
      const html = "<!DOCTYPE html><html><body>Demo</body></html>";
      const content =
        new URL(url).hostname === "api.deepseek.com"
          ? JSON.stringify({ html })
          : html;
      return Response.json({
        choices: [{ finish_reason: "stop", message: { content } }],
      });
    },
  };
  for (const baseUrl of [
    "https://api.deepseek.com/",
    "https://api.example.com/v1",
  ]) {
    const result = await generate({
      prompt: "Create an app",
      config: { ...config, baseUrl },
    });
    assert.equal(result.mode, "model");
  }
  assert.equal(requests[0].url, "https://api.deepseek.com/chat/completions");
  assert.deepEqual(requests[0].body.thinking, { type: "disabled" });
  assert.deepEqual(requests[0].body.response_format, { type: "json_object" });
  assert.match(requests[0].body.messages[0].content, /"html":/);
  assert.equal(requests[1].body.thinking, undefined);
  assert.equal(requests[1].body.response_format, undefined);
});

test("patches are atomic, unique and structurally checked", () => {
  const html =
    "<!DOCTYPE html><html><head><title>Old</title></head><body><button>Go</button><script>let a=1;</script></body></html>";
  assert.match(applyPatch(html, [{ search: "Old", replace: "New" }]), /New/);
  assert.throws(
    () => applyPatch(html, [{ search: "button", replace: "div" }]),
    /唯一/,
  );
  assert.throws(
    () => applyPatch(html, [{ search: "let a=1;", replace: "let = ;" }]),
    /检查/,
  );
  assert.throws(() =>
    applyPatch(html, [
      { search: "Old", replace: "New" },
      { search: "missing", replace: "x" },
    ]),
  );
  assert.match(html, /Old/);
});

test("abort is terminal rather than silently falling back", async () => {
  const c = new AbortController();
  c.abort();
  await assert.rejects(
    generate({ prompt: "test", config: {}, signal: c.signal }),
    /取消|abort/i,
  );
});

test("real HTTP compatible endpoint supports generation, surgical refinement and explicit timeout", async (t) => {
  const { createServer } = await import("node:http");
  const requests = [];
  const html =
    '<!DOCTYPE html><html><head><title>Network app</title></head><body><button id="add">Old label</button><script>let a=1;</script></body></html>';
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const c of req) raw += c;
    const data = JSON.parse(raw);
    requests.push(data);
    const refine = data.messages[0].content.includes("replacements");
    const content = refine
      ? JSON.stringify({
          replacements: [{ search: "Old label", replace: "New label" }],
        })
      : html;
    if (data.model === "slow") await new Promise((r) => setTimeout(r, 100));
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        choices: [{ finish_reason: "stop", message: { content } }],
      }),
    );
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => new Promise((r) => server.close(r)));
  const config = {
    apiKey: "fake-test-key",
    baseUrl: `http://127.0.0.1:${server.address().port}/v1`,
    model: "test",
  };
  const initial = await generate({ prompt: "Create an app", config });
  assert.equal(initial.mode, "model");
  assert.equal(initial.html, html);
  const refined = await generate({
    prompt: "Rename label",
    previousHtml: html,
    config,
  });
  assert.equal(refined.mode, "model");
  assert.match(refined.html, /New label/);
  assert.doesNotMatch(refined.html, /Old label/);
  assert.equal(requests.length, 2);
  assert.equal(requests[1].max_tokens, 5000);
  await assert.rejects(
    generate({
      prompt: "Slow app",
      config: { ...config, model: "slow", timeoutMs: 20 },
    }),
    { code: "timeout" },
  );
});

test("malformed unclosed scripts must not pass structural validation", () => {
  const broken =
    "<!DOCTYPE html><html><head><title>Broken</title></head><body><script>const x = 1;</body></html>";
  assert.equal(
    validateHtml(broken).every((c) => c.ok),
    false,
  );
});

test("a complete HTML document surrounded by explanations is accepted", async () => {
  const html =
    "<!DOCTYPE html><html><body><button>Play</button><script>let count = 0;</script></body></html>";
  const result = await generate({
    prompt: "Build an original puzzle",
    config: {
      apiKey: "test",
      model: "test",
      fetcher: async () =>
        Response.json({
          choices: [
            {
              finish_reason: "stop",
              message: {
                content:
                  "Here is the app:\n\x60\x60\x60html\n" +
                  html +
                  "\n\x60\x60\x60\nInstructions follow.",
              },
            },
          ],
        }),
    },
  });
  assert.equal(result.mode, "model");
  assert.equal(result.html, html);
});

test("invalid output is regenerated once with validation feedback and never saved as a template", async () => {
  const requests = [];
  const config = {
    apiKey: "test",
    model: "test",
    fetcher: async (_, init) => {
      requests.push(JSON.parse(init.body));
      return Response.json({
        choices: [
          {
            finish_reason: "stop",
            message: {
              content:
                "<!DOCTYPE html><html><body><script>let = ;</script></body></html>",
            },
          },
        ],
      });
    },
  };
  await assert.rejects(
    generate({ prompt: "Build an original puzzle", config }),
    { code: "invalid_output" },
  );
  assert.equal(requests.length, 2);
  assert.match(requests[1].messages[0].content, /内联脚本语法检查/);
});

test("a repaired result is saved and a billing error never triggers an automatic retry", async () => {
  let calls = 0;
  const html = "<!DOCTYPE html><html><body><button>Play</button></body></html>";
  const config = {
    apiKey: "test",
    model: "test",
    fetcher: async () => {
      calls++;
      return Response.json({
        choices: [
          {
            finish_reason: calls === 1 ? "length" : "stop",
            message: { content: calls === 1 ? "<!DOCTYPE html><html>" : html },
          },
        ],
      });
    },
  };
  assert.equal(
    (await generate({ prompt: "Build an original puzzle", config })).html,
    html,
  );
  assert.equal(calls, 2);
  config.fetcher = async () => {
    calls++;
    return new Response("{}", { status: 402 });
  };
  await assert.rejects(
    generate({ prompt: "Build an original puzzle", config }),
    { code: "balance" },
  );
  assert.equal(calls, 3);
});

test("valid HTML with optional page and list end tags is recovered", async () => {
  const result = await generate({
    prompt: "Build a list app",
    config: {
      apiKey: "test",
      model: "test",
      fetcher: async () =>
        Response.json({
          choices: [
            {
              finish_reason: "stop",
              message: {
                content:
                  "<!doctype html><title>List</title><ul><li>One<li>Two</ul>",
              },
            },
          ],
        }),
    },
  });
  assert.equal(result.mode, "model");
  assert.match(result.html, /<li>One<\/li><li>Two<\/li>/);
  assert.match(result.html, /<\/body><\/html>$/);
});

test("HTML5 parsing ignores markup inside comments but reports real external dependencies", () => {
  const html =
    "<!doctype html><html><head><!-- <script src='https://example.test/ignored'></script> --></head><body><p>Example</p></body></html>";
  assert.ok(validateHtml(html).every((check) => check.ok));
  const external = html.replace(
    "<p>Example</p>",
    "<script src='https://example.test/external.js'></script>",
  );
  assert.equal(validateHtml(external).at(-1).ok, false);
});

test("DeepSeek validates JSON fields and repairs a missing HTML field once", async () => {
  const requests = [];
  const html = "<main>Ready</main>";
  const config = {
    apiKey: "test",
    baseUrl: "https://api.deepseek.com",
    model: "deepseek-v4-pro",
    fetcher: async (_, init) => {
      const body = JSON.parse(init.body);
      requests.push(body);
      const output = requests.length === 1 ? { html: 42 } : { html };
      return Response.json({
        choices: [
          {
            finish_reason: "stop",
            message: { content: JSON.stringify(output) },
          },
        ],
      });
    },
  };
  const generated = await generate({ prompt: "Build an app", config });
  assert.match(
    generated.html,
    /<!DOCTYPE html><html><head><\/head><body><main>Ready<\/main>/i,
  );
  assert.equal(requests.length, 2);
  assert.match(requests[1].messages[0].content, /缺少有效的 html 字段/);
});
