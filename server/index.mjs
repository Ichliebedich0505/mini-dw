import { createApp } from "./app.mjs";
const config = {
  apiKey: process.env.LLM_API_KEY,
  baseUrl: process.env.LLM_BASE_URL,
  model: process.env.LLM_MODEL,
  secureCookie: process.env.COOKIE_SECURE === "true",
};
const app = createApp({
  dbPath: process.env.DATABASE_PATH || "data/mini-dw.sqlite",
  config,
});
const port = Number(process.env.PORT) || 3000;
app.server.listen(port, "0.0.0.0", () =>
  console.log(
    `mini-dw listening on http://0.0.0.0:${port} (${config.apiKey && config.model ? "model configured" : "template mode"})`,
  ),
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => app.shutdown().then(() => process.exit(0)));
