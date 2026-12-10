import { createServer } from "node:http";
import { randomBytes, randomUUID } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";
import { Store } from "./store.mjs";
import { generate, validateHtml } from "./generator.mjs";
import { template, examples } from "./templates.mjs";
const terminal = (s) => !["queued", "running"].includes(s);
const error = (message, status = 400) =>
  Object.assign(new Error(message), { status });
export function createApp({
  dbPath = "data/mini-dw.sqlite",
  config = {},
  distDir = "dist",
  generateFn = generate,
} = {}) {
  const store = new Store(dbPath);
  store.interruptJobs();
  const running = new Map(),
    subscribers = new Map();
  const emit = (job) => {
    for (const res of subscribers.get(job.id) || [])
      res.write(`event: job\ndata: ${JSON.stringify(job)}\n\n`);
  };
  const save = (owner, j) => {
    j.updatedAt = new Date().toISOString();
    store.putJob(owner, j);
    emit(j);
  };
  const active = (owner, id) =>
    store.jobs(owner).find((j) => j.projectId === id && !terminal(j.status));
  const lastJob = (owner, id) =>
    store
      .jobs(owner)
      .filter((j) => j.projectId === id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] || null;
  const detail = (owner, id) => ({
    ...store.require(owner, id),
    activeJob: active(owner, id) || null,
    lastJob: lastJob(owner, id),
  });
  const hasModel = Boolean(config.apiKey && config.model);
  const hasFlash =
    hasModel &&
    config.model !== "deepseek-flash" &&
    /^https:\/\/api\.deepseek\.com(?:\/|$)/i.test(config.baseUrl || "");
  function seed(owner) {
    for (const e of examples) {
      const p = store.createProject(owner, e.title, e.prompt);
      const t = template(e.prompt, e.kind);
      store.addVersion(owner, p.id, {
        ...t,
        mode: "template",
        prompt: e.prompt,
        reason: "预置示例项目",
        checks: validateHtml(t.html),
      });
    }
  }
  function startJob(
    owner,
    p,
    prompt,
    { operation = p.html ? "refine" : "generate", model = config.model } = {},
  ) {
    if (active(owner, p.id)) throw error("这个项目已有任务正在运行", 409);
    if (running.size >= 2) throw error("当前生成任务较多，请稍后重试", 429);
    const recent = store
      .jobs(owner)
      .filter((j) => Date.now() - Date.parse(j.createdAt) < 3600000);
    if (recent.length >= 12)
      throw error("每小时最多生成 12 次，请稍后再试", 429);
    const j = {
      id: randomUUID(),
      projectId: p.id,
      prompt,
      operation,
      ...(model ? { model } : {}),
      status: "queued",
      events: [{ message: "任务已创建", time: Date.now() }],
      createdAt: new Date().toISOString(),
    };
    const controller = new AbortController();
    running.set(j.id, controller);
    save(owner, j);
    setImmediate(async () => {
      if (controller.signal.aborted) {
        running.delete(j.id);
        return;
      }
      j.status = "running";
      save(owner, j);
      const timer = setTimeout(
        () => controller.abort(new Error("任务等待超时，请重试")),
        config.jobTimeoutMs ?? 180_000,
      );
      const progress = (message) => {
        if (controller.signal.aborted) return;
        j.events.push({ message, time: Date.now() });
        j.events = j.events.slice(-30);
        save(owner, j);
      };
      const waiting = setTimeout(() => {
        progress("模型仍在生成，可以继续等待、取消或稍后回来查看");
      }, config.slowAfterMs ?? 45_000);
      try {
        const result = await generateFn({
          prompt,
          previousHtml: operation === "refine" ? p.html : undefined,
          config: { ...config, model },
          signal: controller.signal,
          onProgress: progress,
        });
        if (controller.signal.aborted) throw controller.signal.reason;
        store.addVersion(owner, p.id, {
          ...result,
          prompt,
          title: operation === "refine" ? p.title : result.title,
        });
        j.status = "succeeded";
        j.mode = result.mode;
        j.reason = result.reason;
        j.checks = result.checks;
        j.events.push({
          message:
            result.mode === "model" ? "模型生成已保存" : "模板应用已保存",
          time: Date.now(),
        });
      } catch (e) {
        const persisted = store.job(owner, j.id);
        if (persisted?.status === "cancelled") {
          j.status = "cancelled";
          j.error = persisted.error;
        } else {
          j.status = "failed";
          j.errorCode = controller.signal.aborted ? "timeout" : e.code;
          j.error = controller.signal.aborted
            ? controller.signal.reason?.message || "任务已取消"
            : e.message;
        }
      } finally {
        clearTimeout(timer);
        clearTimeout(waiting);
        running.delete(j.id);
        save(owner, j);
      }
    });
    return j;
  }
  async function body(req) {
    if (!req.headers["content-type"]?.startsWith("application/json"))
      throw error("请求需要 application/json", 415);
    let chunks = [],
      bytes = 0;
    for await (const chunk of req) {
      bytes += chunk.length;
      if (bytes > 250000) throw error("请求内容过大", 413);
      chunks.push(chunk);
    }
    let value;
    try {
      value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      throw error("JSON 格式无效");
    }
    if (!value || typeof value !== "object" || Array.isArray(value))
      throw error("请求内容需要 JSON 对象");
    return value;
  }
  const promptOf = (b) => {
    if (
      typeof b?.prompt !== "string" ||
      b.prompt.trim().length < 2 ||
      b.prompt.length > 2000
    )
      throw error("请填写 2–2000 字的需求");
    return b.prompt.trim();
  };
  function session(req, res) {
    let token = req.headers.cookie?.match(
      /(?:^|;\s*)mini_dw_session=([a-f0-9]{64})(?:;|$)/,
    )?.[1];
    if (!token) {
      token = randomBytes(32).toString("hex");
      res.setHeader(
        "Set-Cookie",
        `mini_dw_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000${config.secureCookie ? "; Secure" : ""}`,
      );
    }
    return token;
  }
  const server = createServer(async (req, res) => {
    const json = (status, value) => {
      res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify(value));
    };
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "same-origin");
    try {
      const url = new URL(req.url, "http://localhost");
      const path = url.pathname;
      const method = req.method;
      if (path === "/api/health") return json(200, { ok: true });
      if (path.startsWith("/api/")) {
        const owner = session(req, res);
        if (!["GET", "HEAD"].includes(method)) {
          if (req.headers.origin) {
            let origin;
            try {
              origin = new URL(req.headers.origin);
            } catch {
              throw error("请求来源无效", 403);
            }
            if (
              origin.host !== req.headers.host ||
              !["http:", "https:"].includes(origin.protocol)
            )
              throw error("不允许跨站写入", 403);
          }
        }
        if (path === "/api/config" && method === "GET")
          return json(200, {
            hasModel,
            hasFlash,
            model: config.model || null,
            examples,
            limits: { prompt: 2000, jobsPerHour: 12 },
          });
        if (path === "/api/projects" && method === "GET") {
          if (!store.list(owner).length && !store.jobs(owner).length)
            seed(owner);
          return json(
            200,
            store.list(owner).map(({ html, versions, state, ...p }) => ({
              ...p,
              versionCount: versions.length,
              activeJob: active(owner, p.id) || null,
            })),
          );
        }
        if (path === "/api/projects" && method === "POST") {
          const prompt = promptOf(await body(req));
          if (running.size >= 2)
            throw error("当前生成任务较多，请稍后重试", 429);
          if (
            store
              .jobs(owner)
              .filter((j) => Date.now() - Date.parse(j.createdAt) < 3600000)
              .length >= 12
          )
            throw error("每小时最多生成 12 次，请稍后再试", 429);
          const p = store.createProject(owner, prompt.slice(0, 24), prompt);
          const job = startJob(owner, p, prompt);
          return json(201, { project: p, job });
        }
        const pm = path.match(
          /^\/api\/projects\/([a-f0-9-]+)(?:\/(jobs|retry|restore|state))?$/,
        );
        if (pm) {
          const [, id, action] = pm;
          const p = store.require(owner, id);
          if (!action && method === "GET") return json(200, detail(owner, id));
          if (!action && method === "DELETE") {
            if (active(owner, id)) throw error("请先取消正在执行的任务", 409);
            store.delete(owner, id);
            return json(200, { ok: true });
          }
          if (action === "jobs" && method === "POST") {
            const prompt = promptOf(await body(req));
            return json(202, startJob(owner, p, prompt));
          }
          if (action === "retry" && method === "POST") {
            const { jobId, useFlash = false } = await body(req);
            if (typeof useFlash !== "boolean") throw error("重试参数无效");
            const previous = lastJob(owner, id);
            const legacyTemplate =
              previous?.operation === "generate" &&
              previous.status === "succeeded" &&
              previous.mode === "template";
            if (
              !previous ||
              previous.id !== jobId ||
              (!legacyTemplate &&
                !["failed", "cancelled", "interrupted"].includes(
                  previous.status,
                ))
            ) {
              throw error("任务状态已变化，请刷新后重试", 409);
            }
            if (
              useFlash &&
              (!hasFlash ||
                ["auth", "balance", "filtered"].includes(previous.errorCode))
            )
              throw error("当前任务无法切换到 Flash");
            const model =
              useFlash || (hasFlash && previous.model === "deepseek-flash")
                ? "deepseek-flash"
                : config.model;
            return json(
              202,
              startJob(owner, p, previous.prompt, {
                operation: previous.operation,
                model,
              }),
            );
          }
          if (action === "restore" && method === "POST") {
            if (active(owner, id))
              throw error("请等待任务结束或取消任务后再恢复", 409);
            const b = await body(req);
            return json(200, store.restore(owner, id, b.versionId));
          }
          if (action === "state" && method === "PUT") {
            const b = await body(req);
            if (
              !b.state ||
              Array.isArray(b.state) ||
              typeof b.state !== "object" ||
              Object.keys(b.state).length > 100 ||
              Object.values(b.state).some((v) => typeof v !== "string") ||
              Buffer.byteLength(JSON.stringify(b.state)) > 64000
            )
              throw error("应用数据无效或超过 64 KB");
            store.saveState(owner, id, b.state);
            return json(200, { ok: true });
          }
        }
        const jm = path.match(
          /^\/api\/jobs\/([a-f0-9-]+)(?:\/(events|cancel))?$/,
        );
        if (jm) {
          const [, id, action] = jm;
          const j = store.job(owner, id);
          if (!j) throw error("任务不存在", 404);
          if (!action && method === "GET") return json(200, j);
          if (action === "cancel" && method === "POST") {
            await body(req);
            if (!terminal(j.status)) {
              j.status = "cancelled";
              j.error = "任务已取消，已有成果保留";
              const controller = running.get(id);
              if (controller) {
                controller.abort(new Error(j.error));
              }
              save(owner, j);
            }
            return json(200, j);
          }
          if (action === "events" && method === "GET") {
            res.writeHead(200, {
              "Content-Type": "text/event-stream; charset=utf-8",
              "Cache-Control": "no-cache",
              Connection: "keep-alive",
              "X-Accel-Buffering": "no",
            });
            res.write(`event: job\ndata: ${JSON.stringify(j)}\n\n`);
            if (terminal(j.status)) return res.end();
            if (!subscribers.has(id)) subscribers.set(id, new Set());
            subscribers.get(id).add(res);
            const timer = setInterval(() => {
              res.write(": heartbeat\n\n");
              if (terminal(store.job(owner, id)?.status)) {
                res.end();
              }
            }, 10000);
            req.on("close", () => {
              clearInterval(timer);
              subscribers.get(id)?.delete(res);
              if (!subscribers.get(id)?.size) subscribers.delete(id);
            });
            return;
          }
        }
        throw error("接口不存在", 404);
      }
      if (!["GET", "HEAD"].includes(method)) throw error("方法不允许", 405);
      const root = resolve(distDir),
        requested = resolve(root, "." + decodeURIComponent(path));
      if (requested !== root && !requested.startsWith(root + sep))
        throw error("资源不存在", 404);
      let file = requested;
      try {
        if (!(await stat(file)).isFile()) file = resolve(root, "index.html");
      } catch {
        if (extname(path)) throw error("资源不存在", 404);
        file = resolve(root, "index.html");
      }
      const data = await readFile(file);
      const types = {
        ".html": "text/html; charset=utf-8",
        ".js": "text/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".svg": "image/svg+xml",
        ".png": "image/png",
      };
      res.writeHead(200, {
        "Content-Type": types[extname(file)] || "application/octet-stream",
        "Cache-Control": file.includes("/assets/")
          ? "public, max-age=31536000, immutable"
          : "no-cache",
        "Content-Security-Policy":
          "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
      });
      res.end(method === "HEAD" ? undefined : data);
    } catch (e) {
      if (!res.headersSent)
        json(e.status || 500, {
          error: e.status ? e.message : "服务处理失败，请重试",
        });
      else res.end();
    }
  });
  return {
    server,
    store,
    shutdown: async () => {
      for (const c of running.values()) c.abort(new Error("服务正在停止"));
      for (const set of subscribers.values()) for (const res of set) res.end();
      await new Promise((r) => server.close(r));
      store.close();
    },
  };
}
