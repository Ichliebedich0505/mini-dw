# mini-dw

一个把自然语言需求变成可运行网页应用的工作台。支持真实模型生成、交互式沙箱预览、服务器持久化、局部修改、版本恢复和单文件 HTML 导出。没有配置模型时提供明确标识的模板演示，包含看板、番茄钟和记账工具。

## 本地运行

需要 Node.js 24 或更高版本。生产容器使用 Node.js 24。

```bash
cp .env.example .env
npm ci
npm run dev
```

开发前端：http://localhost:5173；后端：http://localhost:3000。生产模式：

```bash
npm run build
npm start
```

然后访问 http://localhost:3000。数据库默认保存到 `data/mini-dw.sqlite`，不要删除该目录。停止程序后再次运行，项目仍在。

## 一键部署到 Linux 服务器

在目标服务器克隆仓库并启动：

```bash
git clone https://github.com/Ichliebedich0505/mini-dw.git
cd mini-dw
bash deploy.sh
```

私有仓库需要 GitHub 读取权限。如果已将源代码复制到服务器，可在项目目录直接执行 `bash deploy.sh`。脚本从系统软件源补装 Docker Engine、Compose 和 Buildx，启动 Docker，生成 `.env`，构建镜像并等待应用与 Nginx 均通过健康检查。服务器无需单独安装 Node.js 或 Nginx。安装软件或访问 Docker 服务时需要 root 或 sudo 权限。

自动安装支持 Ubuntu、Debian、TencentOS 和使用 Docker CE 软件源的 RHEL、Rocky Linux、AlmaLinux、CentOS Stream。建议使用仍受 Docker 或系统发行方支持的系统版本及 `amd64`/`arm64` 架构。其他 Linux 发行版可预装 Docker Engine、支持 `up --wait-timeout` 的 Docker Compose 插件和 Buildx，再用同一个命令部署。

### 访问与配置

- 默认通过 `http://服务器公网IP` 访问。云服务器安全组需允许访问 TCP 80。端口被占用时，可在首次部署前执行 `cp .env.example .env`，将 `APP_PORT` 改为 `8080`，开放对应端口后访问 `http://服务器公网IP:8080`。脚本会打印实际监听端口。
- 反向代理与应用在同一台机器时，可在 `.env` 中配置 `APP_BIND=127.0.0.1`。默认对外提供 HTTP，域名和 HTTPS 由上游反向代理配置。启用 HTTPS 后再设置 `COOKIE_SECURE=true`。
- 留空 `LLM_API_KEY` 和 `LLM_MODEL` 可直接体验模板。接入模型时修改服务器上的 `.env`，再运行 `bash deploy.sh`。已有配置会被复用。
- 首次创建 `.env` 时，若服务器能访问腾讯云内网镜像，脚本会选用该镜像源。如果拉取基础镜像超时，可在 `.env` 设置可达的 `DOCKER_IMAGE_PREFIX`，末尾加 `/`。该镜像源需提供 `node:24-bookworm-slim` 和 `nginx:stable-alpine`。应用的构建还需要访问 npm registry。

### 迁移已有项目与数据

只迁移应用时，复制源码或发布包后直接执行 `bash deploy.sh`。若需要保留原模型配置、项目和应用数据，先在旧服务器生成 SQLite 一致性备份，并通过 SSH 单独传输备份与 `.env`。正式切换时暂停旧站写入后再做最后一份备份。

在旧服务器进入部署目录，运行以下命令生成备份：

```bash
(umask 077; set -o noclobber
 docker compose exec -T app node --input-type=module -e '
   import { DatabaseSync, backup } from "node:sqlite";
   import { createReadStream, mkdtempSync, rmSync } from "node:fs";
   import { pipeline } from "node:stream/promises";
   const dir = mkdtempSync("/tmp/mini-dw-backup-");
   const db = new DatabaseSync("/app/data/mini-dw.sqlite", { readOnly: true });
   try {
     const file = `${dir}/backup.sqlite`;
     await backup(db, file);
     await pipeline(createReadStream(file), process.stdout);
   } finally {
     db.close();
     rmSync(dir, { recursive: true, force: true });
   }
 ' </dev/null > mini-dw-backup.sqlite)
```

将旧 `.env` 放到新机器的项目目录并设置 `chmod 600 .env`。核对端口、主机绑定与 HTTPS 选项，然后在**首次启动前**运行：

```bash
bash deploy.sh --restore /path/to/mini-dw-backup.sqlite
```

脚本校验备份并写入空数据卷，然后启动服务。目标卷已有数据库时会停止并保留原数据。如果恢复成功后遇到端口或网络问题，修复后直接重跑 `bash deploy.sh`。线上备份应使用上面的 SQLite backup API，因为运行中的 SQLite 还可能有 WAL 文件。

匿名项目依赖浏览器保存的 Cookie。迁移后沿用原域名与同一浏览器可继续访问旧项目。改用新 IP 或域名时，浏览器会创建新空间。源码发布包不包含 `.env`、数据库或 API Key。

### 验证、更新与排障

```bash
curl -fsS http://服务器IP/api/health
docker compose ps
docker compose logs --tail=100 app nginx
```

健康接口应返回 `{"ok":true}`，两个容器均应为 `healthy`。打开页面，在示例看板新增任务并刷新，检查数据能否恢复。若服务器本机健康检查成功但公网打不开，检查云安全组和系统入站规则是否放行 `.env` 中的端口。非 Docker 用户组成员可在运维命令前加 `sudo`。

更新源码后重跑 `bash deploy.sh`。Git 克隆目录可使用 `bash deploy.sh --pull` 先快进拉取。SQLite 保存在 Docker 数据卷，`docker compose down` 会保留数据。`docker compose down -v` 会删除该卷和库中的项目。

Docker 软件源参考 [Docker 官方安装文档](https://docs.docker.com/engine/install/) 和 [TencentOS 安装指南](https://cloud.tencent.com/document/product/1397/109602)。

## 模型接入

服务端直接调用 OpenAI 兼容 `/chat/completions`，无 Agent 框架依赖：

```dotenv
LLM_BASE_URL=https://你的服务商/v1
LLM_API_KEY=你的服务端Key
LLM_MODEL=控制台实际可用的模型标识
```

根地址不要包含 `/chat/completions`。Key、Base URL 和模型不进入前端构建，不回传给客户端。ChatGPT/Codex 等订阅不等于本应用可以使用的 API 额度；需要自己的 API 配置。

接入 DeepSeek 官方端点 `https://api.deepseek.com` 时，应用会关闭 API 默认的思考模式并启用 JSON Output。生成时读取 `html`，修改时读取 `replacements`，两者都会在服务端校验字段及结构。

- **新建生成**：从回复中提取单份 HTML，用 HTML5 解析器处理可省略的标签，再检查结构、大小和脚本语法。遇到产物校验失败、限流或服务繁忙时，在总时限内最多补发一次请求。余额不足和 Key 无效会直接显示。
- **局部修改**：最多接受 12 处精确 `search/replace`。所有替换与结构检查成功后才保存新版本，失败会保留原版。
- **超时与重试**：每次模型请求最多 120 秒，整个任务最多 180 秒。等待 45 秒后会显示继续等待、取消或稍后查看的提示。失败会保留原需求，可在同一个项目重试。使用 DeepSeek 官方接口时，用户也可主动选择 Flash 重试。
- **任务恢复**：关闭页面不会取消任务，重开即可看到状态。服务重启会把在途任务标记为中断。总超时或手动取消时会拒绝保存迟到结果。
- **真实来源**：界面只把实际模型结果标记为“模型生成”。结构检查不等于交互测试通过，界面不会输出虚构的自动化测试结果。

没有 Key 时，示例生成按关键词匹配看板、番茄钟、记账三种模板，不具有任意需求理解能力。演示模式的修改会清楚提示需要模型并保留原版。

## 功能与边界

- 项目搜索、新建、删除、历史版本（最多 20 份）、恢复、代码查看、HTML 导出。
- 桌面/手机预览与移动端工作台，任务 SSE 推送加轮询兜底。点击「操作预览」即可让 iframe 内的应用接收键盘输入。
- 项目、版本、任务、应用数据保存到 SQLite；应用数据最大 64 KB。
- 匿名 Cookie 隔离个人空间，无注册；Cookie 有效期 30 天。清除 Cookie 会失去原空间的访问凭证，当前未提供恢复和跨设备功能。
- iframe 使用 `allow-scripts allow-forms`，不授予 `allow-same-origin`。注入 CSP 禁止网络请求、外部资源和实际表单提交；localStorage 通过受限消息桥保存到当前项目。宿主校验消息来源和当前预览标识。
- 生成应用适合不依赖外部 API 的自包含小工具，不支持 npm 安装、多文件项目、任意外部图片/字体或联网应用。
- 每个匿名会话每小时最多 12 次任务；单进程最多 2 个生成任务。限制用于演示防误操作，清除 Cookie 可绕过会话配额，不能作为生产级防滥用。
- SQLite + 单应用实例适合此笔试规模。没有多副本调度、账号体系、计费或生产级执行沙箱。
- 应用数据不随代码版本恢复，避免回滚界面时删除用户操作数据；不兼容的数据结构修改需要另做迁移。

## 代码结构

```text
server/store.mjs       SQLite 存储、版本与任务
server/generator.mjs   模型调用、结构检查与原子 patch
server/templates.mjs   可独立运行的交互模板
server/app.mjs         HTTP API、匿名隔离、任务/SSE 生命周期
server/index.mjs       生产启动入口
src/App.jsx           工作台交互
src/preview.js        iframe CSP 与存储桥
src/styles.css        响应式界面
Dockerfile            多阶段构建，运行镜像不含前端开发依赖
部署目录与脚本          docker-compose.yml / deploy/nginx.conf / deploy.sh
```

## 测试

```bash
npm test
npm run build
# 首次运行浏览器验收：
npx playwright install chromium
npm start
# 另一个终端：
npm run test:browser
```

浏览器脚本默认访问 `http://127.0.0.1:3000`，可用 `TEST_BASE_URL` 修改，`SCREENSHOT_DIR` 指定截图目录。请用专用测试实例运行，它会创建并修改测试项目。测试使用独立临时浏览器上下文，不改变日常浏览器的项目。

API/核心测试覆盖持久化、会话隔离、模板降级、兼容模型响应、输出截断、原子修改、取消迟到结果、非法请求和版本恢复。浏览器验收覆盖真实模板操作与刷新恢复、生成、失败修改保留旧版、回滚和手机布局。

## 工程取舍和后续优先级

本版优先保证生成—预览—保存闭环，再增加修改/回滚。没有加入赛马与多角色编排，减少上游调用次数和演示故障点。采用 Node 内置 SQLite，避免另起数据库服务；用持久化卷承担容器重建后的数据保存。

后续优先级：① 真实模型的浏览器功能验证与有限修复循环；② 模型调用的全局配额和网关鉴权；③ 账号/跨设备项目；④ 独立域名的执行沙箱；⑤ 有可解释比较依据的双候选生成。

## 排障记录

- 首次访问的两个并发初始化请求各自创建匿名会话，后响应 Cookie 覆盖先前会话，导致列表项目无法打开：改为先完成会话初始化，再请求列表；浏览器从全新上下文完整验收。
- HTTP 多字节中文跨数据块时逐块解码造成乱码：用原始 Buffer 收集后统一 UTF-8 解码，增加真实分块请求回归测试。
- 合法 HTML 省略 head 时没有注入桥：预览构建时补齐 head，再在应用脚本之前注入 CSP 和存储桥。
- 刷新预览或切换代码页时重新使用旧应用状态：同步保存最新状态到工作台，并在预览重新挂载时加载最新快照；浏览器测试覆盖这两个入口。

- 取消任务后状态被异步处理覆盖为失败：API 与 runner 读取的是两个对象。用取消后迟到响应的回归测试复现，在 runner 终态处理时读取已持久化的取消状态；确认取消任务不落库新版本。
- iframe 运行于不透明来源，直接 localStorage 不可用：注入存储桥并校验当前 frame 与标识；以实际新增任务后刷新验证持久化。
