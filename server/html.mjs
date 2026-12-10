import { Script } from "node:vm";
import { parse, serialize } from "parse5";

const maxBytes = 180_000;

export function inspectHtml(input) {
  let html = typeof input === "string" ? input.trim() : "";
  const sizeOk = Boolean(html) && Buffer.byteLength(html) <= maxBytes;
  let documentOk = false;
  let scriptsOk = false;
  let resourcesOk = false;

  if (sizeOk && html.startsWith("<")) {
    let incomplete = false;
    const document = parse(html, {
      sourceCodeLocationInfo: true,
      onParseError({ code }) {
        if (code.startsWith("eof-") || code === "misplaced-doctype")
          incomplete = true;
      },
    });
    const root = document.childNodes.find((node) => node.tagName === "html");
    const body = root.childNodes.find((node) => node.tagName === "body");
    const doctype = document.childNodes.find(
      (node) => node.nodeName === "#documentType",
    );
    documentOk =
      !incomplete &&
      Boolean(
        body?.childNodes.some((node) => node.tagName || node.value?.trim()),
      );
    scriptsOk = true;
    resourcesOk = true;
    const pending = [document];
    while (pending.length) {
      const node = pending.pop();
      for (const child of node.childNodes || []) pending.push(child);
      if (node.content) pending.push(node.content);
      if (
        node.tagName === "link" &&
        node.attrs.some(({ name }) => name === "href")
      )
        resourcesOk = false;
      if (node.tagName !== "script") continue;
      const external = node.attrs.some(
        ({ name }) => name === "src" || name === "href",
      );
      if (external) resourcesOk = false;
      const type = node.attrs
        .find(({ name }) => name === "type")
        ?.value.trim()
        .toLowerCase();
      if (external || type === "module" || !node.sourceCodeLocation?.endTag) {
        scriptsOk = false;
        continue;
      }
      const source = node.childNodes.map((child) => child.value ?? "").join("");
      try {
        if (type === "application/ld+json" || type === "application/json")
          JSON.parse(source);
        else new Script(source);
      } catch {
        scriptsOk = false;
      }
    }
    if (documentOk) {
      if (
        !doctype ||
        !root.sourceCodeLocation?.endTag ||
        !body.sourceCodeLocation?.endTag
      ) {
        html = (doctype ? "" : "<!DOCTYPE html>") + serialize(document);
      } else {
        html = html.slice(0, root.sourceCodeLocation.endTag.endOffset);
      }
    }
  }

  return {
    html,
    checks: [
      { name: "完整 HTML 文档", ok: documentOk },
      {
        name: "产物大小不超过 180 KB",
        ok: sizeOk && Buffer.byteLength(html) <= maxBytes,
      },
      { name: "内联脚本语法检查", ok: scriptsOk },
      { name: "自包含资源（不依赖外部脚本或样式）", ok: resourcesOk },
    ],
  };
}

export function validateHtml(html) {
  return inspectHtml(html).checks;
}
