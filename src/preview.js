import { parse, parseFragment, serialize } from "parse5";

function bootstrap(initial, bridgeId) {
  let state = Object.assign(Object.create(null), initial);
  function send() {
    parent.postMessage(
      { type: "mini-dw:storage", bridgeId, state: { ...state } },
      "*",
    );
  }
  const storage = {
    getItem: (key) =>
      Object.hasOwn(state, String(key)) ? state[String(key)] : null,
    setItem: (key, value) => {
      const next = { ...state, [String(key)]: String(value) };
      if (JSON.stringify(next).length > 60000)
        throw new Error("应用数据超过存储上限");
      state = Object.assign(Object.create(null), next);
      send();
    },
    removeItem: (key) => {
      delete state[String(key)];
      send();
    },
    clear: () => {
      state = Object.create(null);
      send();
    },
    key: (index) => Object.keys(state)[index] ?? null,
    get length() {
      return Object.keys(state).length;
    },
  };
  Object.defineProperty(window, "localStorage", { value: storage });
  window.addEventListener("error", (e) =>
    parent.postMessage(
      { type: "mini-dw:error", bridgeId, message: e.message },
      "*",
    ),
  );
}
export function buildPreview(html, state = {}) {
  const bridgeId = Math.random().toString(36).slice(2) + Date.now();
  const safe = JSON.stringify(state).replace(/</g, "\\u003c");
  const policy =
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'";
  const head = `<meta http-equiv="Content-Security-Policy" content="${policy}"><script>(${bootstrap.toString()})(${safe},${JSON.stringify(bridgeId)});</script>`;
  const document = parse(html);
  const root = document.childNodes.find((node) => node.tagName === "html");
  const realHead = root.childNodes.find((node) => node.tagName === "head");
  const pending = [document];
  while (pending.length) {
    const node = pending.pop();
    if (node.content) pending.push(node.content);
    if (!node.childNodes) continue;
    node.childNodes = node.childNodes.filter(
      (child) =>
        child.tagName !== "base" &&
        !(
          child.tagName === "meta" &&
          child.attrs.some(
            ({ name, value }) =>
              name === "http-equiv" && value.trim().toLowerCase() === "refresh",
          )
        ),
    );
    pending.push(...node.childNodes);
  }
  const injected = parseFragment(realHead, head).childNodes;
  for (const node of injected) node.parentNode = realHead;
  realHead.childNodes.unshift(...injected);
  return { bridgeId, html: serialize(document) };
}
