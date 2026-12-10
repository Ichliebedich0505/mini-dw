import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = process.env.PLAYWRIGHT_MODULE_ROOT
  ? require(process.env.PLAYWRIGHT_MODULE_ROOT + "/playwright")
  : await import("playwright");
const browser = await chromium.launch({
  headless: true,
  ...(process.env.CHROMIUM_PATH
    ? { executablePath: process.env.CHROMIUM_PATH }
    : {}),
});
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
});
const page = await context.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const base = process.env.TEST_BASE_URL || "http://127.0.0.1:3000";
try {
  await page.goto(base);
  await page.getByText("灵感看板", { exact: true }).first().waitFor();
  const shots = process.env.SCREENSHOT_DIR || "test-output/screenshots";
  mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: shots + "/home.png", fullPage: true });
  await page.getByText("灵感看板", { exact: true }).first().click();
  const frame = page.frameLocator('iframe[title="应用预览"]');
  await frame.locator("body").evaluate((body) => {
    body.ownerDocument.addEventListener("keydown", (event) => {
      body.dataset.testKey = event.key;
    });
  });
  await page.getByRole("button", { name: "操作预览" }).click();
  await page.keyboard.press("ArrowLeft");
  await frame.locator('body[data-test-key="ArrowLeft"]').waitFor();
  await frame.getByPlaceholder("添加一个新任务…").fill("浏览器持久化验收");
  await frame.getByRole("button", { name: "＋ 添加任务" }).click();
  await frame.getByText("浏览器持久化验收", { exact: true }).waitFor();
  await page.getByText("应用数据已保存", { exact: true }).waitFor();
  await page.getByRole("button", { name: "刷新预览" }).click();
  await page
    .frameLocator("iframe")
    .getByText("浏览器持久化验收", { exact: true })
    .waitFor();
  await page.getByRole("button", { name: "代码", exact: true }).click();
  await page.getByRole("button", { name: "预览", exact: true }).click();
  await page
    .frameLocator("iframe")
    .getByText("浏览器持久化验收", { exact: true })
    .waitFor();
  await page.reload();
  await page
    .frameLocator("iframe")
    .getByText("浏览器持久化验收", { exact: true })
    .waitFor();
  await page.getByRole("button", { name: "版本", exact: true }).click();
  await page.getByRole("button", { name: "恢复此版本" }).first().click();
  await page.getByText("已恢复版本", { exact: true }).waitFor();
  await page.getByRole("button", { name: "预览", exact: true }).click();
  await page
    .frameLocator("iframe")
    .getByText("浏览器持久化验收", { exact: true })
    .waitFor();
  await page.screenshot({ path: shots + "/workspace.png", fullPage: true });
  await page.getByRole("button", { name: "新建应用", exact: true }).click();
  await page
    .getByPlaceholder("描述你想创建的应用，例如：一个能记录每日习惯的小工具…")
    .fill("做一个番茄钟，可以开始暂停和重置");
  await page.getByRole("button", { name: "开始构建", exact: true }).click();
  await page.getByText("模板应用已保存", { exact: true }).waitFor();
  await page
    .frameLocator("iframe")
    .getByRole("button", { name: "开始专注", exact: true })
    .click();
  await page
    .frameLocator("iframe")
    .getByText("专注进行中", { exact: true })
    .waitFor();
  await page
    .getByPlaceholder("继续描述修改，例如：把主色调改成蓝色…")
    .fill("改成蓝色");
  await page.getByRole("button", { name: "发送修改" }).click();
  await page
    .getByText(/修改未保存/)
    .first()
    .waitFor();
  await page
    .frameLocator("iframe")
    .getByText("专注时刻", { exact: true })
    .waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "切换预览面板" }).click();
  await page.waitForFunction(
    () => document.querySelector(".sidebar").getBoundingClientRect().right <= 1,
  );
  await page
    .frameLocator("iframe")
    .getByText("专注时刻", { exact: true })
    .waitFor();
  await page.screenshot({ path: shots + "/mobile.png", fullPage: true });
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    ),
    false,
    "mobile has no horizontal overflow",
  );
  assert.deepEqual(errors, [], "no browser runtime errors");
  console.log(
    "PASS: template interaction, server persistence across refresh, version restore, generation, failed refine preservation, mobile layout, zero runtime errors",
  );
} finally {
  await browser.close();
}
