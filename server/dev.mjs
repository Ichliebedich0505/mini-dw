import { spawn } from "node:child_process";
import { createServer } from "vite";
const child = spawn(
  process.execPath,
  ["--watch", "--env-file-if-exists=.env", "server/index.mjs"],
  {
    stdio: "inherit",
    env: { ...process.env, PORT: process.env.PORT || "3000" },
  },
);
const vite = await createServer({
  server: {
    host: "0.0.0.0",
    port: 5173,
    proxy: { "/api": `http://127.0.0.1:${process.env.PORT || 3000}` },
  },
});
await vite.listen();
vite.printUrls();
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, async () => {
    child.kill(signal);
    await vite.close();
    process.exit(0);
  });
