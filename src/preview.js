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
  const clean = html
    .replace(/<base\b[^>]*>/gi, "")
    .replace(/<meta\b[^>]*http-equiv\s*=\s*["']?refresh[\s\S]*?>/gi, "");
  const prepared = /<head\b[^>]*>/i.test(clean)
    ? clean
    : clean.replace(/<html\b[^>]*>/i, (m) => m + "<head></head>");
  return {
    bridgeId,
    html: prepared.replace(/<head\b[^>]*>/i, (m) => m + head),
  };
}
