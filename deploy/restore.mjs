import { createWriteStream, existsSync, linkSync, mkdtempSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { DatabaseSync } from "node:sqlite";

const target = process.env.DATABASE_PATH;
if (!target) throw new Error("DATABASE_PATH 未配置。");
if ([target, `${target}-wal`, `${target}-shm`].some(existsSync)) {
  throw new Error("目标卷已有 SQLite 数据，恢复只允许在空卷上执行。");
}

const directory = mkdtempSync(join(dirname(target), ".restore-"));
const staged = join(directory, "mini-dw.sqlite");
try {
  await pipeline(process.stdin, createWriteStream(staged, { flags: "wx", mode: 0o600 }));
  const backup = new DatabaseSync(staged, { readOnly: true });
  try {
    if (backup.prepare("PRAGMA quick_check").get()?.quick_check !== "ok" ||
        !["projects", "jobs"].every((table) => backup.prepare(
          "SELECT name FROM sqlite_schema WHERE type = 'table' AND name = ?",
        ).get(table))) {
      throw new Error("无法验证 mini-dw 备份，请使用 SQLite backup API 生成的文件。");
    }
  } finally {
    backup.close();
  }
  linkSync(staged, target);
  console.log("SQLite 备份已恢复。");
} finally {
  rmSync(directory, { recursive: true, force: true });
}
