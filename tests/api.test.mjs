import { test } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../server/app.mjs";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function setup(t, opts = {}) {
  const app = createApp({ dbPath: ":memory:", config: {}, ...opts });
  await new Promise((r) => app.server.listen(0, "127.0.0.1", r));
  t.after(() => app.shutdown());
  const base = `http://127.0.0.1:${app.server.address().port}`;
  function client() {
    let cookie;
    return async (path, method = "GET", body, headers = {}) => {
      const r = await fetch(base + path, {
        method,
        headers: {
          ...(cookie ? { cookie } : {}),
          ...(body ? { "Content-Type": "application/json" } : {}),
          ...headers,
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (r.headers.get("set-cookie"))
        cookie = r.headers.get("set-cookie").split(";")[0];
      return {
        status: r.status,
        data: r.headers.get("content-type")?.includes("json")
          ? await r.json()
          : await r.text(),
      };
    };
  }
  return { app, client, base };
}
async function done(c, id) {
  for (let i = 0; i < 100; i++) {
    const { data: j } = await c("/api/jobs/" + id);
    if (!["queued", "running"].includes(j.status)) return j;
    await wait(10);
  }
  throw new Error("task stuck");
}

test("HTTP isolates anonymous visitors and persists generated apps and app state", async (t) => {
  const { client } = await setup(t);
  const alice = client(),
    bob = client();
  const list = await alice("/api/projects");
  assert.equal(list.data.length, 3);
  const id = list.data[0].id;
  assert.equal((await bob("/api/projects/" + id)).status, 404);
  assert.equal(
    (
      await alice("/api/projects/" + id + "/state", "PUT", {
        state: { tasks: "hello" },
      })
    ).status,
    200,
  );
  assert.deepEqual((await alice("/api/projects/" + id)).data.state, {
    tasks: "hello",
  });
  const result = await alice("/api/projects", "POST", {
    prompt: "生成一个番茄钟",
  });
  assert.equal(result.status, 201);
  const j = await done(alice, result.data.job.id);
  assert.equal(j.status, "succeeded");
  const p = (await alice("/api/projects/" + result.data.project.id)).data;
  assert.equal(p.mode, "template");
  assert.match(p.html, /专注/);
  assert.equal(p.lastJob.id, j.id);
  assert.equal(p.lastJob.status, "succeeded");
  assert.equal((await bob("/api/jobs/" + j.id)).status, 404);
  assert.equal(
    (
      await alice("/api/projects/" + p.id + "/jobs", "POST", {
        prompt: "改成蓝色",
      })
    ).status,
    202,
  );
  const job = (await alice("/api/projects/" + p.id)).data.activeJob;
  if (job) assert.equal((await done(alice, job.id)).status, "failed");
  assert.equal((await alice("/api/projects/" + p.id)).data.versions.length, 1);
});

test("cross-site writes, invalid data and missing routes return clear errors", async (t) => {
  const { client } = await setup(t);
  const c = client();
  assert.equal(
    (
      await c(
        "/api/projects",
        "POST",
        { prompt: "test" },
        { origin: "https://evil.example" },
      )
    ).status,
    403,
  );
  assert.equal((await c("/api/projects", "POST", { prompt: "" })).status, 400);
  assert.equal((await c("/api/not-real")).status, 404);
});

test("cancelled jobs cannot save a late result; duplicate jobs are rejected", async (t) => {
  const generateFn = async ({ signal }) => {
    await new Promise((resolve) => {
      signal.addEventListener("abort", resolve, { once: true });
    });
    return { html: "late", mode: "model", checks: [] };
  };
  const { client } = await setup(t, { generateFn });
  const c = client();
  const { data: r } = await c("/api/projects", "POST", { prompt: "test" });
  await wait(20);
  assert.equal(
    (
      await c("/api/projects/" + r.project.id + "/jobs", "POST", {
        prompt: "change",
      })
    ).status,
    409,
  );
  assert.equal(
    (await c("/api/jobs/" + r.job.id + "/cancel", "POST", {})).status,
    200,
  );
  assert.equal((await done(c, r.job.id)).status, "cancelled");
  assert.equal(
    (await c("/api/projects/" + r.project.id)).data.versions.length,
    0,
  );
});

test("restoring a version appends history and restart terminates pending jobs", async (t) => {
  const { app, client } = await setup(t);
  const c = client();
  const p = (await c("/api/projects")).data[0];
  const full = (await c("/api/projects/" + p.id)).data;
  const v = full.versions[0];
  const restored = await c("/api/projects/" + p.id + "/restore", "POST", {
    versionId: v.id,
  });
  assert.equal(restored.data.versions.length, 2);
  app.store.putJob("owner", {
    id: "restart",
    status: "running",
    projectId: "x",
  });
  app.store.interruptJobs();
  assert.equal(app.store.job("owner", "restart").status, "interrupted");
});

test("UTF-8 Chinese characters split across HTTP chunks are preserved exactly", async (t) => {
  const { base } = await setup(t);
  const { request } = await import("node:http");
  const prompt = "生成一个看板";
  const bytes = Buffer.from(JSON.stringify({ prompt }));
  const split = bytes.indexOf(Buffer.from("生")) + 1;
  const result = await new Promise((resolve, reject) => {
    const req = request(
      base + "/api/projects",
      { method: "POST", headers: { "Content-Type": "application/json" } },
      (res) => {
        let raw = "";
        res.setEncoding("utf8");
        res.on("data", (c) => (raw += c));
        res.on("end", () => resolve(JSON.parse(raw)));
      },
    );
    req.on("error", reject);
    req.write(bytes.subarray(0, split));
    setTimeout(() => req.end(bytes.subarray(split)), 15);
  });
  assert.equal(result.project.prompt, prompt);
});

test("HTTP session and project data survive application restart", async (t) => {
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "mini-dw-restart-"));
  let app;
  const launch = async () => {
    app = createApp({ dbPath: join(dir, "db.sqlite"), config: {} });
    await new Promise((r) => app.server.listen(0, "127.0.0.1", r));
    return `http://127.0.0.1:${app.server.address().port}`;
  };
  let base = await launch();
  t.after(async () => {
    await app.shutdown();
    rmSync(dir, { recursive: true });
  });
  const first = await fetch(base + "/api/projects");
  const cookie = first.headers.get("set-cookie").split(";")[0];
  const p = (await first.json())[0];
  await fetch(base + "/api/projects/" + p.id + "/state", {
    method: "PUT",
    headers: { cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ state: { task: "跨重启数据" } }),
  });
  await app.shutdown();
  base = await launch();
  const restored = await fetch(base + "/api/projects/" + p.id, {
    headers: { cookie },
  });
  assert.equal(restored.status, 200);
  assert.deepEqual((await restored.json()).state, { task: "跨重启数据" });
});

test("a timed-out project retains its original prompt and retries generation in place", async (t) => {
  const requestModels = [];
  const { client } = await setup(t, {
    config: {
      apiKey: "test",
      model: "deepseek-v4-pro",
      baseUrl: "https://api.deepseek.com",
      timeoutMs: 15,
      fetcher: async (_, { body, signal }) => {
        requestModels.push(JSON.parse(body).model);
        if (requestModels.length === 1) {
          await new Promise((_, reject) =>
            signal.addEventListener("abort", () => reject(signal.reason), {
              once: true,
            }),
          );
        }
        return Response.json({
          choices: [
            {
              finish_reason: "stop",
              message: {
                content: JSON.stringify({
                  html: "<!DOCTYPE html><html><body><button>Play</button></body></html>",
                }),
              },
            },
          ],
        });
      },
    },
  });
  const c = client();
  const prompt = "Build an original puzzle";
  const {
    data: { project, job },
  } = await c("/api/projects", "POST", { prompt });
  const failed = await done(c, job.id);
  assert.equal(failed.status, "failed");
  assert.equal(failed.errorCode, "timeout");
  const path = "/api/projects/" + project.id;
  assert.equal((await c(path)).data.versions.length, 0);
  const retry = await c(path + "/retry", "POST", {
    jobId: job.id,
    useFlash: true,
  });
  assert.equal(retry.status, 202);
  assert.equal(retry.data.prompt, prompt);
  assert.equal(retry.data.operation, "generate");
  assert.equal((await done(c, retry.data.id)).mode, "model");
  assert.equal((await c(path)).data.versions.length, 1);
  assert.deepEqual(requestModels, ["deepseek-v4-pro", "deepseek-flash"]);
  assert.equal(
    (await c(path + "/retry", "POST", { jobId: job.id })).status,
    409,
  );
});

test("retrying a historical failed generation does not edit its fallback template", async (t) => {
  const requests = [];
  const { client } = await setup(t, {
    config: { apiKey: "test", model: "test" },
    generateFn: async ({ prompt, previousHtml }) => {
      requests.push({ prompt, previousHtml });
      return requests.length === 1
        ? {
            title: "Old fallback",
            html: "<html>Old template</html>",
            mode: "template",
            reason: "模型请求超时",
            checks: [],
          }
        : {
            title: "New app",
            html: "<html>New app</html>",
            mode: "model",
            checks: [],
          };
    },
  });
  const c = client(),
    prompt = "Build an original puzzle";
  const {
    data: { project, job },
  } = await c("/api/projects", "POST", { prompt });
  assert.equal((await done(c, job.id)).mode, "template");
  const path = "/api/projects/" + project.id;
  const retry = await c(path + "/retry", "POST", { jobId: job.id });
  assert.equal(retry.status, 202);
  assert.equal((await done(c, retry.data.id)).mode, "model");
  const saved = (await c(path)).data;
  assert.equal(saved.title, "New app");
  assert.equal(saved.versions.length, 2);
  assert.deepEqual(
    requests,
    Array(2).fill({ prompt, previousHtml: undefined }),
  );
});

test("the overall deadline also applies during an automatic retry", async (t) => {
  let calls = 0;
  const { client } = await setup(t, {
    config: {
      apiKey: "test",
      model: "test",
      timeoutMs: 500,
      jobTimeoutMs: 60,
      slowAfterMs: 5,
      retryDelay: 1,
      fetcher: async (_, { signal }) => {
        if (++calls === 1) return new Response("{}", { status: 503 });
        return new Promise((_, reject) =>
          signal.addEventListener("abort", () => reject(signal.reason), {
            once: true,
          }),
        );
      },
    },
  });
  const c = client();
  const {
    data: { project, job },
  } = await c("/api/projects", "POST", { prompt: "Build an original puzzle" });
  const result = await done(c, job.id);
  assert.equal(calls, 2);
  assert.equal(result.status, "failed");
  assert.equal(result.errorCode, "timeout");
  assert.match(result.error, /任务等待超时/);
  assert.ok(
    result.events.some((event) => event.message.includes("模型仍在生成")),
  );
  assert.equal(
    (await c("/api/projects/" + project.id)).data.versions.length,
    0,
  );
});
