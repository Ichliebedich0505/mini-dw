export const escapeHtml = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
export const examples = [
  {
    kind: "board",
    title: "灵感看板",
    description: "给想法一个落点，让每一步都有进展。",
    prompt: "做一个项目看板，可以添加任务、切换状态和删除任务，清爽紫色风格。",
  },
  {
    kind: "focus",
    title: "专注时刻",
    description: "把注意力留给眼前这一件事。",
    prompt: "做一个番茄钟，可以开始暂停、重置和选择专注时长，记录完成次数。",
  },
  {
    kind: "budget",
    title: "轻记账",
    description: "记下每一笔，让日常开销清晰可见。",
    prompt: "做一个记账工具，可以添加收支、查看余额和删除记录。",
  },
];
function runtime() {
  const root = document.getElementById("app");
  const kind = document.body.dataset.kind;
  const key = "mini-dw-data";
  let data;
  try {
    data = JSON.parse(localStorage.getItem(key) || "null");
  } catch {}
  const el = (tag, text, cls) => {
    const n = document.createElement(tag);
    if (text !== undefined) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  };
  const save = () => localStorage.setItem(key, JSON.stringify(data));
  const button = (text, fn, cls) => {
    const b = el("button", text, cls);
    b.type = "button";
    b.onclick = fn;
    return b;
  };
  if (kind === "board") {
    if (!Array.isArray(data))
      data = [
        { id: "1", text: "写下第一个想法", status: 0 },
        { id: "2", text: "做出可以体验的原型", status: 1 },
        { id: "3", text: "为自己迈出的一步鼓掌", status: 2 },
      ];
    const form = el("form");
    form.className = "entry";
    const input = el("input");
    input.placeholder = "添加一个新任务…";
    input.maxLength = 200;
    input.required = true;
    form.append(input, el("button", "＋ 添加任务"));
    root.append(form);
    const board = el("div", undefined, "board");
    root.append(board);
    function render() {
      board.replaceChildren();
      ["待开始", "进行中", "已完成"].forEach((label, status) => {
        const column = el("section", undefined, "column");
        column.append(
          el(
            "h3",
            label + "  ·  " + data.filter((x) => x.status === status).length,
          ),
        );
        data
          .filter((x) => x.status === status)
          .forEach((item) => {
            const card = el("article", undefined, "task");
            card.append(el("p", item.text));
            const actions = el("div", undefined, "actions");
            actions.append(
              button(status === 2 ? "↶ 重新开始" : "→ 下一步", () => {
                item.status = (status + 1) % 3;
                save();
                render();
              }),
              button(
                "删除",
                () => {
                  data = data.filter((x) => x.id !== item.id);
                  save();
                  render();
                },
                "quiet",
              ),
            );
            card.append(actions);
            column.append(card);
          });
        board.append(column);
      });
    }
    form.onsubmit = (e) => {
      e.preventDefault();
      if (!input.value.trim()) return;
      data.push({
        id: Date.now().toString(36) + Math.random().toString(36).slice(2),
        text: input.value.trim(),
        status: 0,
      });
      input.value = "";
      save();
      render();
    };
    render();
  } else if (kind === "focus") {
    if (!data || Array.isArray(data)) data = { minutes: 25, completed: 0 };
    let remaining = data.minutes * 60,
      timer = null;
    const panel = el("div", undefined, "timer");
    const label = el("p", "留一段时间，认真做一件事", "muted");
    const clock = el("div", undefined, "clock");
    const status = el("p", "准备好就开始吧", "muted");
    const controls = el("div", undefined, "timer-controls");
    const start = button("开始专注", () => {
      if (timer) {
        clearInterval(timer);
        timer = null;
        start.textContent = "继续专注";
        status.textContent = "已暂停";
        return;
      }
      start.textContent = "暂停";
      status.textContent = "专注进行中";
      timer = setInterval(() => {
        remaining--;
        draw();
        if (remaining <= 0) {
          clearInterval(timer);
          timer = null;
          data.completed++;
          save();
          start.textContent = "再来一次";
          status.textContent = "做得很好，休息一下吧";
          remaining = data.minutes * 60;
          draw();
        }
      }, 1000);
    });
    const reset = button(
      "重置",
      () => {
        clearInterval(timer);
        timer = null;
        remaining = data.minutes * 60;
        start.textContent = "开始专注";
        status.textContent = "准备好就开始吧";
        draw();
      },
      "secondary",
    );
    controls.append(start, reset);
    const choices = el("div", undefined, "choices");
    [1, 15, 25, 45].forEach((n) =>
      choices.append(
        button(
          n + " 分钟",
          () => {
            data.minutes = n;
            save();
            reset.click();
          },
          "secondary",
        ),
      ),
    );
    const count = el("p", undefined, "muted");
    function draw() {
      clock.textContent =
        String(Math.floor(remaining / 60)).padStart(2, "0") +
        ":" +
        String(remaining % 60).padStart(2, "0");
      count.textContent = "已完成 " + data.completed + " 次专注";
    }
    panel.append(label, clock, status, controls, choices, count);
    root.append(panel);
    draw();
  } else {
    if (!Array.isArray(data))
      data = [{ id: "seed", name: "今日咖啡", amount: -18 }];
    const summary = el("div", undefined, "summary");
    const form = el("form");
    form.className = "entry";
    const name = el("input");
    name.placeholder = "收支说明";
    name.required = true;
    name.maxLength = 100;
    const amount = el("input");
    amount.type = "number";
    amount.step = "0.01";
    amount.placeholder = "金额，支出填负数";
    amount.required = true;
    const list = el("div", undefined, "records");
    form.append(name, amount, el("button", "＋ 记一笔"));
    root.append(summary, form, list);
    function render() {
      const sum = data.reduce((s, x) => s + x.amount, 0);
      summary.replaceChildren(
        el("span", "当前结余", "muted"),
        el("strong", "¥ " + sum.toFixed(2)),
      );
      list.replaceChildren();
      data.forEach((item) => {
        const row = el("article", undefined, "record");
        row.append(
          el("span", item.name),
          el("strong", (item.amount > 0 ? "+" : "") + item.amount.toFixed(2)),
          button(
            "删除",
            () => {
              data = data.filter((x) => x.id !== item.id);
              save();
              render();
            },
            "quiet",
          ),
        );
        list.append(row);
      });
      if (!data.length)
        list.append(el("p", "还没有记录，记下第一笔吧。", "muted"));
    }
    form.onsubmit = (e) => {
      e.preventDefault();
      const n = Number(amount.value);
      if (!name.value.trim() || !Number.isFinite(n) || Math.abs(n) > 1e9)
        return;
      data.unshift({
        id: Date.now().toString(36) + Math.random().toString(36).slice(2),
        name: name.value.trim(),
        amount: n,
      });
      name.value = "";
      amount.value = "";
      save();
      render();
    };
    render();
  }
}
export function template(prompt, specifiedKind) {
  const kind =
    specifiedKind ||
    (/番茄|专注|timer|focus/i.test(prompt)
      ? "focus"
      : /记账|收支|账本|expense|budget/i.test(prompt)
        ? "budget"
        : "board");
  const meta = examples.find((e) => e.kind === kind);
  const title = meta.title;
  const html = `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>
:root{--accent:#7860dc;--ink:#2a2938;--muted:#8a879c;--line:#e9e7f0;--bg:#faf9fd}*{box-sizing:border-box}body{margin:0;background:var(--bg);font-family:system-ui,-apple-system,sans-serif;color:var(--ink)}main{max-width:1060px;margin:0 auto;padding:48px 32px}.eyebrow{font-size:11px;letter-spacing:3px;color:var(--accent);font-weight:700}h1{font-size:34px;letter-spacing:-1px;margin:12px 0}header>p{color:var(--muted);font-size:14px;margin-bottom:36px}button,input{font:inherit}button{border:0;border-radius:9px;background:var(--accent);color:white;padding:12px 18px;cursor:pointer;font-size:13px;font-weight:600}button:hover{filter:brightness(.95)}input{min-width:0;border:1px solid var(--line);border-radius:9px;padding:12px 15px;background:white;outline:none;flex:1}input:focus{border-color:var(--accent);box-shadow:0 0 0 3px #7860dc12}.entry{display:flex;gap:10px;margin-bottom:26px}.board{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}.column{background:#efedf5;border-radius:14px;padding:16px;min-height:260px}.column h3{font-size:12px;font-weight:600;color:#827c99;margin:0 0 20px}.task{background:white;padding:18px;border-radius:10px;margin-bottom:12px;box-shadow:0 3px 8px #29243804}.task p{font-size:14px;margin:0 0 20px;overflow-wrap:anywhere}.actions{display:flex;justify-content:space-between;gap:8px}.actions button{font-size:11px;padding:6px 9px;background:#f0ebff;color:var(--accent)}.quiet{background:transparent!important;color:var(--muted)!important;padding:6px!important}.muted{color:var(--muted);font-size:13px}.timer{max-width:550px;margin:10px auto;text-align:center;padding:35px;border:1px solid var(--line);border-radius:20px;background:white}.clock{font-size:80px;letter-spacing:-4px;font-variant-numeric:tabular-nums;margin:30px 0;color:var(--accent)}.timer-controls,.choices{display:flex;justify-content:center;gap:10px;margin:26px 0}.choices button{font-size:11px;padding:8px}.secondary{background:#efedf5;color:#6f668b}.summary{display:flex;flex-direction:column;gap:12px;background:#eee9fc;border-radius:14px;padding:28px;margin-bottom:25px}.summary strong{font-size:36px;color:var(--accent)}.record{display:flex;align-items:center;gap:16px;padding:20px;background:white;border-bottom:1px solid var(--line)}.record>span{flex:1}.record strong{font-size:14px}footer{margin-top:38px;text-align:center;color:#aaa4b9;font-size:11px}@media(max-width:620px){main{padding:25px 16px}.board{grid-template-columns:1fr}.column{min-height:100px}.entry{flex-wrap:wrap}.entry input{flex-basis:100%}.clock{font-size:64px}}
</style></head><body data-kind="${kind}"><main><header><span class="eyebrow">A LITTLE SPACE FOR YOUR DAY</span><h1>${title}</h1><p>${meta.description}</p></header><div id="app"></div><footer>每一个小小的行动，都值得被记录。</footer></main><script>(${runtime.toString()})();</script></body></html>`;
  return { html, title, description: meta.description, kind };
}
