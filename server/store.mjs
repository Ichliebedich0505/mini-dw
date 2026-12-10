import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

export class Store {
  constructor(path) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(
      "PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY, owner TEXT NOT NULL, data TEXT NOT NULL); CREATE INDEX IF NOT EXISTS project_owner ON projects(owner); CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY, owner TEXT NOT NULL, data TEXT NOT NULL);",
    );
  }
  close() {
    this.db.close();
  }
  list(owner) {
    return this.db
      .prepare("SELECT data FROM projects WHERE owner=?")
      .all(owner)
      .map((r) => JSON.parse(r.data))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
  project(owner, id) {
    const r = this.db
      .prepare("SELECT data FROM projects WHERE id=? AND owner=?")
      .get(id, owner);
    return r ? JSON.parse(r.data) : null;
  }
  require(owner, id) {
    const p = this.project(owner, id);
    if (!p) throw Object.assign(new Error("项目不存在"), { status: 404 });
    return p;
  }
  write(owner, p) {
    this.db
      .prepare("UPDATE projects SET data=? WHERE id=? AND owner=?")
      .run(JSON.stringify(p), p.id, owner);
    return p;
  }
  createProject(owner, title, prompt) {
    const now = new Date().toISOString();
    const p = {
      id: randomUUID(),
      title,
      prompt,
      html: "",
      description: "",
      mode: "template",
      versions: [],
      state: {},
      createdAt: now,
      updatedAt: now,
    };
    this.db
      .prepare("INSERT INTO projects VALUES(?,?,?)")
      .run(p.id, owner, JSON.stringify(p));
    return p;
  }
  addVersion(owner, id, v) {
    const p = this.require(owner, id);
    const version = {
      ...v,
      id: randomUUID(),
      createdAt: new Date().toISOString(),
    };
    p.versions.unshift(version);
    p.versions = p.versions.slice(0, 20);
    Object.assign(p, {
      html: v.html,
      mode: v.mode,
      checks: v.checks,
      description: v.description ?? p.description,
      title: v.title || p.title,
      updatedAt: version.createdAt,
    });
    return this.write(owner, p);
  }
  restore(owner, id, versionId) {
    const p = this.require(owner, id);
    const v = p.versions.find((x) => x.id === versionId);
    if (!v) throw Object.assign(new Error("版本不存在"), { status: 404 });
    return this.addVersion(owner, id, {
      ...v,
      prompt: `恢复版本：${v.prompt}`,
      title: p.title,
    });
  }
  saveState(owner, id, state) {
    const p = this.require(owner, id);
    p.state = state;
    return this.write(owner, p);
  }
  delete(owner, id) {
    this.require(owner, id);
    this.db
      .prepare("DELETE FROM projects WHERE id=? AND owner=?")
      .run(id, owner);
  }
  putJob(owner, job) {
    this.db
      .prepare("INSERT OR REPLACE INTO jobs VALUES(?,?,?)")
      .run(job.id, owner, JSON.stringify(job));
    return job;
  }
  job(owner, id) {
    const r = this.db
      .prepare("SELECT data FROM jobs WHERE id=? AND owner=?")
      .get(id, owner);
    return r ? JSON.parse(r.data) : null;
  }
  jobs(owner) {
    return this.db
      .prepare("SELECT data FROM jobs WHERE owner=?")
      .all(owner)
      .map((r) => JSON.parse(r.data));
  }
  interruptJobs() {
    for (const r of this.db.prepare("SELECT owner,data FROM jobs").all()) {
      const j = JSON.parse(r.data);
      if (["queued", "running"].includes(j.status)) {
        Object.assign(j, {
          status: "interrupted",
          error: "服务重启，任务已中断。已保存的版本不受影响。",
          updatedAt: new Date().toISOString(),
        });
        this.putJob(r.owner, j);
      }
    }
  }
}
