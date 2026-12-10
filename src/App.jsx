import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  Sparkles,
  Plus,
  Search,
  ArrowUp,
  ArrowRight,
  ChevronRight,
  Layers,
  PanelLeftClose,
  LayoutGrid,
  Code2,
  History,
  Download,
  Monitor,
  Keyboard,
  Smartphone,
  RotateCcw,
  Check,
  Loader2,
  Square,
  Trash2,
  ExternalLink,
  Command,
  ArrowUpRight,
  FlaskConical,
  FolderOpen,
  Menu,
  X,
  AlertCircle,
  CheckCircle2,
} from "lucide-react";
import { buildPreview } from "./preview";
const isBusy = (j) => j && ["queued", "running"].includes(j.status);
const time = (s) =>
  new Date(s).toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
  });
const examplePrompts = [
  "做一个项目看板，可以添加任务和切换状态",
  "做一个番茄钟，可以开始暂停和重置",
  "做一个记账工具，可以记录收支",
];
async function api(path, method = "GET", body) {
  const r = await fetch("/api" + path, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let data;
  try {
    data = await r.json();
  } catch {
    throw new Error("服务暂时不可用，请稍后重试");
  }
  if (!r.ok) throw new Error(data.error || "请求失败");
  return data;
}
function Logo() {
  return (
    <div className="brand-mark">
      <span />
      <span />
    </div>
  );
}
function Source({ mode }) {
  return (
    <span className={"source " + (mode === "model" ? "live" : "")}>
      <i />
      {mode === "model" ? "模型生成" : "模板演示"}
    </span>
  );
}
function Miniature({ type = 0 }) {
  return (
    <div className={"miniature type-" + type}>
      <div className="mini-top">
        <i />
        <i />
        <i />
        <span />
      </div>
      {type === 0 ? (
        <>
          <div className="mini-heading" />
          <div className="mini-sub" />
          <div className="mini-columns">
            {[0, 1, 2].map((n) => (
              <div key={n}>
                <b />
                {Array.from({ length: n === 1 ? 2 : 1 }, (_, i) => (
                  <section key={i}>
                    <span />
                    <span />
                    <em />
                  </section>
                ))}
              </div>
            ))}
          </div>
        </>
      ) : type === 1 ? (
        <div className="mini-clock">
          <span>25:00</span>
          <i />
          <b />
        </div>
      ) : (
        <>
          <div className="mini-balance">
            <small>本月结余</small>
            <strong>¥ 2,680.00</strong>
          </div>
          <div className="mini-lines">
            {[1, 2, 3].map((n) => (
              <div key={n}>
                <i />
                <span />
                <b />
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
export default function App() {
  const [projects, setProjects] = useState([]),
    [project, setProject] = useState(null),
    [config, setConfig] = useState(null);
  const [selected, setSelected] = useState(location.hash.slice(1) || null),
    [loading, setLoading] = useState(true),
    [draft, setDraft] = useState(""),
    [edit, setEdit] = useState("");
  const [job, setJob] = useState(null),
    [submitting, setSubmitting] = useState(false),
    [tab, setTab] = useState("preview"),
    [device, setDevice] = useState("desktop");
  const [query, setQuery] = useState(""),
    [notice, setNotice] = useState(""),
    [error, setError] = useState(""),
    [menu, setMenu] = useState(false),
    [mobilePreview, setMobilePreview] = useState(false);
  const [refresh, setRefresh] = useState(0),
    [storageStatus, setStorageStatus] = useState(""),
    [previewError, setPreviewError] = useState(""),
    [deleteTarget, setDeleteTarget] = useState(null);
  const frame = useRef(null),
    draftRef = useRef(null),
    chatEnd = useRef(null),
    stateQueue = useRef(Promise.resolve()),
    selectionRef = useRef(selected);
  selectionRef.current = selected;
  const busy = submitting || isBusy(job);
  const canRetry =
    job &&
    !busy &&
    (["failed", "interrupted", "cancelled"].includes(job.status) ||
      (config?.hasModel &&
        job.operation === "generate" &&
        job.mode === "template" &&
        job.status === "succeeded"));
  const canUseFlash =
    canRetry &&
    config?.hasFlash &&
    job.model !== "deepseek-flash" &&
    !["auth", "balance", "filtered"].includes(job.errorCode);
  const preview = useMemo(
    () => (project?.html ? buildPreview(project.html, project.state) : null),
    [project?.id, project?.versions?.[0]?.id, refresh, tab],
  );
  async function loadList() {
    const list = await api("/projects");
    setProjects(list);
    return list;
  }
  useEffect(() => {
    api("/config")
      .then((c) => {
        setConfig(c);
        return loadList();
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
    const change = () => setSelected(location.hash.slice(1) || null);
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  useEffect(() => {
    let cancelled = false;
    setError("");
    setNotice("");
    setPreviewError("");
    setStorageStatus("");
    setEdit("");
    setJob(null);
    setTab("preview");
    if (!selected) {
      setProject(null);
      return;
    }
    setProject(null);
    api("/projects/" + selected)
      .then((p) => {
        if (!cancelled) {
          setProject(p);
          setJob(p.activeJob || p.lastJob);
        }
      })
      .catch((e) => {
        if (!cancelled) setError(e.message);
      });
    return () => {
      cancelled = true;
    };
  }, [selected]);
  useEffect(() => {
    const keyboard = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        location.hash = "";
        setTimeout(() => draftRef.current?.focus(), 60);
      }
      if (e.key === "Escape") {
        setMenu(false);
        setDeleteTarget(null);
      }
    };
    window.addEventListener("keydown", keyboard);
    return () => window.removeEventListener("keydown", keyboard);
  }, []);
  function open(id) {
    setMenu(false);
    setMobilePreview(false);
    location.hash = id || "";
    if (selected === id && id)
      api("/projects/" + id)
        .then(setProject)
        .catch((e) => setError(e.message));
  }
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 4500);
    return () => clearTimeout(t);
  }, [notice]);
  useEffect(() => {
    if (!job?.id) return;
    let finished = false;
    const id = job.id,
      projectId = job.projectId;
    const stream = new EventSource("/api/jobs/" + id + "/events");
    async function update(next) {
      if (finished || selectionRef.current !== projectId) return;
      setJob(next);
      if (!isBusy(next)) {
        finished = true;
        stream.close();
        clearInterval(poll);
        if (next.status === "succeeded") {
          try {
            const p = await api("/projects/" + projectId);
            if (selectionRef.current === projectId) setProject(p);
            await loadList();
          } catch (e) {
            setError(e.message);
          }
        } else {
          loadList().catch(() => {});
        }
      }
    }
    stream.addEventListener("job", (e) => {
      try {
        update(JSON.parse(e.data));
      } catch {}
    });
    const poll = setInterval(
      () =>
        api("/jobs/" + id)
          .then(update)
          .catch(() => {}),
      2500,
    );
    return () => {
      finished = true;
      stream.close();
      clearInterval(poll);
    };
  }, [job?.id, selected]);
  useEffect(() => {
    chatEnd.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [job?.events?.length, job?.status]);
  useEffect(() => {
    function receive(e) {
      if (
        e.source !== frame.current?.contentWindow ||
        e.data?.bridgeId !== preview?.bridgeId
      )
        return;
      if (e.data.type === "mini-dw:error") {
        setPreviewError(String(e.data.message).slice(0, 180));
        return;
      }
      if (e.data.type !== "mini-dw:storage" || !project) return;
      const state = e.data.state;
      if (
        !state ||
        typeof state !== "object" ||
        Array.isArray(state) ||
        JSON.stringify(state).length > 64000
      )
        return;
      setStorageStatus("正在保存应用数据…");
      const id = project.id;
      setProject((current) =>
        current?.id === id ? { ...current, state } : current,
      );
      stateQueue.current = stateQueue.current
        .catch(() => {})
        .then(() => api("/projects/" + id + "/state", "PUT", { state }))
        .then(() => {
          if (selectionRef.current === id) setStorageStatus("应用数据已保存");
        })
        .catch((e) => setError("应用数据保存失败：" + e.message));
    }
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [preview?.bridgeId, project?.id]);
  async function create(e) {
    e?.preventDefault();
    if (!draft.trim() || submitting) return;
    setSubmitting(true);
    setError("");
    try {
      const r = await api("/projects", "POST", { prompt: draft });
      location.hash = r.project.id;
      setSelected(r.project.id);
      setProject(r.project);
      setJob(r.job);
      setDraft("");
      await loadList(); // selection effect reloads persisted active job
      const p = await api("/projects/" + r.project.id);
      if (selectionRef.current === r.project.id) {
        setProject(p);
        setJob(p.activeJob || p.lastJob || r.job);
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setSubmitting(false);
    }
  }
  async function refine(e) {
    e.preventDefault();
    if (!edit.trim() || busy) return;
    setSubmitting(true);
    setError("");
    try {
      const j = await api("/projects/" + project.id + "/jobs", "POST", {
        prompt: edit,
      });
      setJob(j);
      setEdit("");
    } catch (e) {
      setError(e.message);
    } finally {
      setSubmitting(false);
    }
  }
  async function retry(useFlash = false) {
    if (!canRetry || !project) return;
    const id = project.id;
    setSubmitting(true);
    setError("");
    try {
      const next = await api("/projects/" + id + "/retry", "POST", {
        jobId: job.id,
        useFlash,
      });
      if (selectionRef.current === id) setJob(next);
    } catch (e) {
      if (selectionRef.current === id) setError(e.message);
    } finally {
      setSubmitting(false);
    }
  }
  async function cancel() {
    try {
      setJob(await api("/jobs/" + job.id + "/cancel", "POST", {}));
      await loadList();
    } catch (e) {
      setError(e.message);
    }
  }
  async function restore(v) {
    try {
      await stateQueue.current;
      const p = await api("/projects/" + project.id + "/restore", "POST", {
        versionId: v.id,
      });
      setProject(p);
      setNotice("已恢复版本");
      setPreviewError("");
      await loadList();
    } catch (e) {
      setError(e.message);
    }
  }
  async function remove() {
    try {
      await api("/projects/" + deleteTarget.id, "DELETE");
      if (selected === deleteTarget.id) open(null);
      await loadList();
      setDeleteTarget(null);
    } catch (e) {
      setError(e.message);
      setDeleteTarget(null);
    }
  }
  function download() {
    const blob = new Blob([project.html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = project.title.replace(/[\\/:*?"<>|]/g, "-") + ".html";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setNotice("已导出 HTML，可在浏览器中独立打开");
  }
  const filtered = projects.filter((p) =>
    (p.title + p.prompt).toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <div className={"shell " + (selected ? "in-workspace" : "")}>
      {menu && <div className="sidebar-scrim" onClick={() => setMenu(false)} />}
      <aside className={"sidebar " + (menu ? "is-open" : "")}>
        <a className="brand" href="#" onClick={() => open(null)}>
          <Logo />
          <span>
            mini-dw<span className="brand-dot">.</span>
          </span>
          <span className="beta">BETA</span>
        </a>
        <button
          aria-label="新建应用"
          className="new-project"
          onClick={() => {
            open(null);
            setTimeout(() => draftRef.current?.focus(), 50);
          }}
        >
          <Plus size={17} />
          新建应用<span>⌘ K</span>
        </button>
        <label className="search">
          <Search size={15} />
          <input
            aria-label="搜索项目"
            placeholder="搜索项目…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <div className="nav-label">
          工作空间 <span>{projects.length}</span>
        </div>
        <button
          className={"nav-link " + (!selected ? "active" : "")}
          onClick={() => open(null)}
        >
          <LayoutGrid size={16} />
          全部项目
        </button>
        <div className="nav-label recent-label">最近的项目</div>
        <div className="project-list">
          {filtered.map((p, i) => (
            <div
              key={p.id}
              className={
                "project-link " + (selected === p.id ? "selected" : "")
              }
            >
              <button className="project-main" onClick={() => open(p.id)}>
                <span className={"project-icon icon-" + (i % 3)}>
                  {p.title.includes("专注")
                    ? "◷"
                    : p.title.includes("账")
                      ? "↗"
                      : "▤"}
                </span>
                <span>{p.title}</span>
                {p.activeJob && <Loader2 size={12} className="spin" />}
              </button>
              <button
                className="delete-project"
                aria-label={"删除 " + p.title}
                onClick={() => setDeleteTarget(p)}
              >
                <Trash2 size={13} />
              </button>
            </div>
          ))}
          {!filtered.length && !loading && (
            <p className="side-empty">没有匹配的项目</p>
          )}
        </div>
        <div className="sidebar-bottom">
          <div className="mode-card">
            <span className="mode-spark">
              <Sparkles size={17} />
            </span>
            <div>
              <strong>
                {config?.hasModel ? "模型已配置" : "演示模式已就绪"}
              </strong>
              <p>
                {config?.hasModel ? config.model : "无需 Key，也能体验完整流程"}
              </p>
            </div>
            <i className={config?.hasModel ? "green" : "amber"} />
          </div>
          <div className="profile">
            <div className="avatar">M</div>
            <div>
              <strong>我的工作空间</strong>
              <span>想法，从这里开始</span>
            </div>
            <span className="local-label">个人</span>
          </div>
        </div>
      </aside>
      <main className="main">
        <header className="topbar">
          <div className="breadcrumbs">
            <button
              className="icon-btn mobile-menu"
              aria-label="打开项目菜单"
              onClick={() => setMenu(true)}
            >
              <Menu size={18} />
            </button>
            <span>工作空间</span>
            <ChevronRight size={13} />
            <strong>{selected ? project?.title || "正在加载…" : "概览"}</strong>
          </div>
          <div className="topbar-right">
            <span className="private-pill">
              <span />
              个人空间
            </span>
            <a
              href="https://github.com"
              target="_blank"
              rel="noreferrer"
              className="about-link"
              onClick={(e) => {
                e.preventDefault();
                setNotice(
                  "mini-dw · 从想法到可运行应用。模型 Key 由服务端环境变量配置。",
                );
              }}
            >
              关于 mini-dw <ArrowUpRight size={13} />
            </a>
            <div className="tiny-avatar">M</div>
          </div>
        </header>
        {!selected ? (
          <div className="home">
            <div className="hero">
              <div className="hero-kicker">
                <span className="kicker-dot" /> YOUR NEXT IDEA STARTS HERE
              </div>
              <h1>
                让想法，
                <br className="mobile-break" />
                即刻<span>发生。</span>
                <span className="hero-asterisk">✳</span>
              </h1>
              <p className="hero-description">
                描述你的灵感，构建属于你的应用。
                <br />
                从一句话，到一个真正能用的作品。
              </p>
              <form className="composer" onSubmit={create}>
                <textarea
                  ref={draftRef}
                  aria-label="应用需求"
                  placeholder="描述你想创建的应用，例如：一个能记录每日习惯的小工具…"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  maxLength={2000}
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === "Enter")
                      create(e);
                  }}
                />
                <div className="composer-bottom">
                  <span>
                    <Sparkles size={14} />
                    {config?.hasModel
                      ? "AI 为你构建"
                      : "模板体验 · 可随时接入模型"}
                  </span>
                  <button
                    type="submit"
                    disabled={submitting || draft.trim().length < 2}
                  >
                    {submitting ? (
                      <Loader2 size={14} className="spin" />
                    ) : (
                      <Sparkles size={14} />
                    )}
                    开始构建
                    <ArrowRight size={15} />
                  </button>
                </div>
              </form>
              <div className="suggestions">
                <span>试试这些</span>
                {["项目看板", "专注番茄钟", "个人记账本"].map((s, i) => (
                  <button
                    key={s}
                    onClick={() => {
                      setDraft(examplePrompts[i]);
                      draftRef.current?.focus();
                    }}
                  >
                    {s}
                    <ArrowUpRight size={12} />
                  </button>
                ))}
              </div>
            </div>
            {error && (
              <div className="alert home-alert">
                <AlertCircle size={16} />
                {error}
                <button onClick={() => setError("")} aria-label="关闭错误">
                  <X size={14} />
                </button>
              </div>
            )}
            <section className="your-projects">
              <div className="section-head">
                <div>
                  <h2>
                    我的项目{" "}
                    <span>{projects.length.toString().padStart(2, "0")}</span>
                  </h2>
                  <p>每一个小想法，都值得有一个开始。</p>
                </div>
                <span className="sort-label">
                  最近更新 <Layers size={14} />
                </span>
              </div>
              {loading ? (
                <div className="loading-panel">
                  <Loader2 className="spin" />
                  正在打开你的工作空间…
                </div>
              ) : (
                <div className="project-grid">
                  {filtered.map((p, i) => (
                    <article className="project-card" key={p.id}>
                      <button
                        className="card-preview"
                        onClick={() => open(p.id)}
                        aria-label={"打开 " + p.title}
                      >
                        <Miniature
                          type={
                            p.title.includes("专注")
                              ? 1
                              : p.title.includes("账")
                                ? 2
                                : 0
                          }
                        />
                        <span className="open-project">
                          打开项目
                          <ArrowUpRight size={14} />
                        </span>
                      </button>
                      <div className="card-info">
                        <div className="card-title-row">
                          <button onClick={() => open(p.id)}>{p.title}</button>
                          <Source mode={p.mode} />
                        </div>
                        <p>{p.description || p.prompt}</p>
                        <div className="card-footer">
                          <span>
                            <span className="saved-dot" />
                            {p.versionCount} 个版本
                          </span>
                          <span>
                            {new Date(p.updatedAt).toLocaleDateString("zh-CN", {
                              month: "short",
                              day: "numeric",
                            })}
                          </span>
                        </div>
                      </div>
                    </article>
                  ))}
                  <button
                    className="empty-project"
                    onClick={() => draftRef.current?.focus()}
                  >
                    <span>
                      <Plus size={24} />
                    </span>
                    <strong>下一个作品，等你开启</strong>
                    <p>把脑海中的想法变成现实</p>
                  </button>
                </div>
              )}
            </section>
            <footer className="home-footer">
              <div>
                <Logo />
                <span>Small ideas. Real possibilities.</span>
              </div>
              <span>
                Built with curiosity <span className="footer-star">✦</span>
              </span>
            </footer>
          </div>
        ) : (
          <div className={"workspace " + (mobilePreview ? "show-preview" : "")}>
            <section className="conversation">
              <div className="conversation-heading">
                <div className="agent-avatar">
                  <Sparkles size={18} />
                </div>
                <div>
                  <strong>一起，把想法做出来</strong>
                  <p>mini-dw 构建助手</p>
                </div>
                <span className="online-dot" />
              </div>
              <div className="messages">
                <div className="message message-user">
                  <div className="message-label">
                    你 <span>{project && time(project.createdAt)}</span>
                  </div>
                  <p>{project?.prompt || "正在读取项目…"}</p>
                </div>
                {project?.html && (
                  <div className="message message-assistant">
                    <div className="assistant-label">
                      <Logo />
                      <strong>mini-dw</strong>
                      <Source mode={project.mode} />
                    </div>
                    <p>
                      {project.mode === "model"
                        ? "应用已生成并保存，你可以直接在右侧使用。"
                        : "这是一个可直接操作的模板应用。接入模型后，可以按你的需求自由生成。"}
                    </p>
                    <div className="artifact-card">
                      <div className="artifact-icon">
                        <Code2 size={19} />
                      </div>
                      <div>
                        <strong>{project.title}</strong>
                        <span>
                          HTML 应用 · {project.versions.length} 个版本
                        </span>
                      </div>
                      <CheckCircle2 size={16} />
                    </div>
                    <div className="check-list">
                      {(project.checks || []).map((c) => (
                        <span key={c.name}>
                          <Check size={12} />
                          {c.name}
                        </span>
                      ))}
                    </div>
                    <p className="check-note">
                      以上为结构检查，交互效果请在预览中实际体验。
                    </p>
                  </div>
                )}
                {job && (
                  <div className="message message-assistant job-message">
                    <div className="assistant-label">
                      <Logo />
                      <strong>
                        {job.operation === "refine" ? "修改应用" : "构建进度"}
                      </strong>
                      {job.model && (
                        <span className="job-model">{job.model}</span>
                      )}
                      {isBusy(job) && <Loader2 size={14} className="spin" />}
                    </div>
                    {job.operation === "refine" && (
                      <div className="change-request">“{job.prompt}”</div>
                    )}
                    <div className="timeline">
                      {job.events.map((ev, i) => (
                        <div key={i}>
                          <span
                            className={
                              i === job.events.length - 1 && isBusy(job)
                                ? "current"
                                : ""
                            }
                          >
                            {i === job.events.length - 1 && isBusy(job) ? (
                              <Loader2 size={12} className="spin" />
                            ) : (
                              <Check size={11} />
                            )}
                          </span>
                          <p>{ev.message}</p>
                        </div>
                      ))}
                    </div>
                    {job.reason && (
                      <p className="fallback-note">
                        <FlaskConical size={13} />
                        {job.reason}
                      </p>
                    )}
                    {job.error && (
                      <div className="job-error">
                        <AlertCircle size={14} />
                        <span>{job.error}</span>
                      </div>
                    )}
                    {canRetry && (
                      <div className="job-actions">
                        <button
                          className="cancel-button"
                          onClick={() => retry()}
                        >
                          重试原需求
                        </button>
                        {canUseFlash && (
                          <button
                            className="cancel-button"
                            onClick={() => retry(true)}
                          >
                            用 Flash 重试
                          </button>
                        )}
                      </div>
                    )}
                    {isBusy(job) && (
                      <button className="cancel-button" onClick={cancel}>
                        <Square size={10} />
                        取消任务
                      </button>
                    )}
                  </div>
                )}
                {error && (
                  <div className="alert">
                    <AlertCircle size={16} />
                    <span>{error}</span>
                  </div>
                )}
                <div ref={chatEnd} />
              </div>
              <form className="refine-composer" onSubmit={refine}>
                <textarea
                  aria-label={project?.html ? "修改需求" : "生成需求"}
                  placeholder={
                    project?.html
                      ? "继续描述修改，例如：把主色调改成蓝色…"
                      : "也可以补充需求后重新生成…"
                  }
                  value={edit}
                  onChange={(e) => setEdit(e.target.value)}
                  maxLength={2000}
                  disabled={busy}
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === "Enter")
                      refine(e);
                  }}
                />
                <div>
                  <span>
                    {project?.html
                      ? config?.hasModel
                        ? "精确修改 · 自动保留历史"
                        : "修改功能需要配置模型"
                      : "重新描述需要生成的应用"}
                  </span>
                  <button
                    aria-label={project?.html ? "发送修改" : "发送生成需求"}
                    disabled={!project || busy || edit.trim().length < 2}
                  >
                    {busy ? (
                      <Loader2 size={16} className="spin" />
                    ) : (
                      <ArrowUp size={17} />
                    )}
                  </button>
                </div>
              </form>
              <p className="composer-caption">
                {project?.html
                  ? "修改失败保留原版本 · 所有成果自动保存"
                  : "失败时保留原需求，可直接重试"}
              </p>
            </section>
            <section className="output-panel">
              <div className="output-toolbar">
                <div className="output-tabs">
                  <button
                    className={tab === "preview" ? "active" : ""}
                    onClick={() => setTab("preview")}
                  >
                    <Monitor size={14} />
                    预览
                  </button>
                  <button
                    className={tab === "code" ? "active" : ""}
                    onClick={() => setTab("code")}
                  >
                    <Code2 size={14} />
                    代码
                  </button>
                  <button
                    className={tab === "versions" ? "active" : ""}
                    onClick={() => setTab("versions")}
                  >
                    <History size={14} />
                    版本
                  </button>
                </div>
                <button
                  className="export-button"
                  disabled={!project?.html}
                  onClick={download}
                >
                  <Download size={14} />
                  <span>导出 HTML</span>
                </button>
              </div>
              {tab === "preview" ? (
                <>
                  <div className="browser-bar">
                    <div className="browser-dots">
                      <i />
                      <i />
                      <i />
                    </div>
                    <div className="preview-address">
                      <span className="saved-dot" />
                      preview / {project?.title || "untitled"}
                    </div>
                    <div className="device-switch">
                      <button
                        aria-label="桌面预览"
                        className={device === "desktop" ? "active" : ""}
                        onClick={() => setDevice("desktop")}
                      >
                        <Monitor size={14} />
                      </button>
                      <button
                        aria-label="手机预览"
                        className={device === "mobile" ? "active" : ""}
                        onClick={() => setDevice("mobile")}
                      >
                        <Smartphone size={14} />
                      </button>
                      <button
                        aria-label="刷新预览"
                        onClick={() => {
                          setRefresh((n) => n + 1);
                          setPreviewError("");
                        }}
                      >
                        <RotateCcw size={13} />
                      </button>
                    </div>
                  </div>
                  {previewError && (
                    <div className="alert preview-error">
                      <AlertCircle size={14} />
                      预览运行异常：{previewError}
                    </div>
                  )}
                  <div
                    className={
                      "preview-canvas " +
                      (device === "mobile" ? "mobile-device" : "")
                    }
                  >
                    {preview ? (
                      <iframe
                        key={preview.bridgeId}
                        ref={frame}
                        title="应用预览"
                        tabIndex={0}
                        sandbox="allow-scripts allow-forms"
                        srcDoc={preview.html}
                      />
                    ) : (
                      <div className="preview-empty">
                        <div>
                          <Sparkles size={30} />
                        </div>
                        <h3>{busy ? "你的想法，正在成形" : "准备开始构建"}</h3>
                        <p>
                          {busy
                            ? "应用生成后会显示在这里，你可以直接体验。"
                            : "在左侧描述需求，生成一个属于你的应用。"}
                        </p>
                        {busy && <Loader2 className="spin" size={20} />}
                      </div>
                    )}
                  </div>
                  <div className="preview-status">
                    <span>
                      <i className="saved-dot" />
                      {storageStatus || "项目已自动保存"}
                    </span>
                    {preview && (
                      <button
                        type="button"
                        className="focus-preview"
                        title="让预览接收键盘输入"
                        onClick={() => frame.current?.focus()}
                      >
                        <Keyboard size={14} />
                        操作预览
                      </button>
                    )}
                    <span>
                      独立沙箱预览
                      <Check size={11} />
                    </span>
                  </div>
                </>
              ) : tab === "code" ? (
                <div className="code-panel">
                  <div>
                    <span>index.html</span>
                    <span>
                      {Math.round((project?.html.length || 0) / 1024)} KB
                    </span>
                  </div>
                  <pre>
                    <code>
                      {project?.html || "// 应用生成后，源代码将在这里展示。"}
                    </code>
                  </pre>
                </div>
              ) : (
                <div className="versions-panel">
                  <h3>每一步，都有迹可循。</h3>
                  <p>恢复历史版本会创建一份新记录，应用数据保持不变。</p>
                  {project?.versions.map((v, i) => (
                    <article key={v.id} className="version-card">
                      <div>
                        <span className="version-number">
                          V{project.versions.length - i}
                        </span>
                        <Source mode={v.mode} />
                        {i === 0 && (
                          <span className="current-version">当前版本</span>
                        )}
                      </div>
                      <h4>{v.prompt}</h4>
                      <p>{new Date(v.createdAt).toLocaleString("zh-CN")}</p>
                      <button disabled={busy} onClick={() => restore(v)}>
                        <RotateCcw size={13} />
                        恢复此版本
                      </button>
                    </article>
                  ))}
                </div>
              )}
            </section>
            <button
              className="mobile-panel-toggle"
              aria-label="切换预览面板"
              onClick={() => setMobilePreview((v) => !v)}
            >
              {mobilePreview ? <Command size={15} /> : <Monitor size={15} />}{" "}
              {mobilePreview ? "返回对话" : "查看应用"}
            </button>
          </div>
        )}
      </main>
      {notice && (
        <div className="toast" role="status">
          <CheckCircle2 size={16} />
          {notice}
        </div>
      )}
      {deleteTarget && (
        <div className="modal-backdrop">
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-title"
          >
            <span className="modal-icon">
              <Trash2 size={23} />
            </span>
            <h3 id="delete-title">删除这个项目？</h3>
            <p>“{deleteTarget.title}”的代码、历史版本和应用数据将一并删除。</p>
            <div>
              <button onClick={() => setDeleteTarget(null)}>保留项目</button>
              <button className="danger" onClick={remove}>
                确认删除
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
