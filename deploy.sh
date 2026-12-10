#!/usr/bin/env bash
set -euo pipefail

fail() { printf '部署失败：%s\n' "$*" >&2; exit 1; }

pull=false
restore_file=''
while (( $# )); do
  case "$1" in
    --pull) pull=true; shift ;;
    --restore)
      (( $# >= 2 )) || fail '--restore 需要一个 SQLite 备份路径。'
      [[ -f "$2" && -r "$2" && -s "$2" ]] || fail 'SQLite 备份必须是可读的非空文件。'
      restore_file="$(cd -- "$(dirname -- "$2")" && pwd -P)/$(basename -- "$2")"
      shift 2 ;;
    -h|--help)
      cat <<'HELP'
用法：bash deploy.sh [--pull] [--restore <SQLite 备份路径>]

自动补装 Docker/Compose/Buildx，构建镜像并等待服务健康。
--pull      从当前项目的 Git 远端快进更新源码。
--restore   在空数据卷上恢复备份，然后启动服务。
配置文件为项目目录的 .env，首次运行从 .env.example 创建。
HELP
      exit 0 ;;
    *) fail "未知参数 $1。请运行 bash deploy.sh --help。" ;;
  esac
done

cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
if $pull; then
  [[ -e .git ]] || fail '--pull 仅用于 Git 克隆目录。'
  [[ -z "$(git status --porcelain)" ]] || fail '请先处理工作区改动。'
  git pull --ff-only
  args=()
  if [[ -n "$restore_file" ]]; then args+=(--restore "$restore_file"); fi
  exec bash ./deploy.sh "${args[@]}"
fi

[[ -f docker-compose.yml && -f .env.example ]] || fail '请完整解压项目。'
source deploy/docker.sh
ensure_docker

if [[ ! -e .env && ! -L .env ]]; then
  (umask 077; set -o noclobber; cat .env.example > .env)
  if command -v curl >/dev/null &&
     curl -fsS --connect-timeout 3 --max-time 5 https://mirror.ccs.tencentyun.com/v2/ >/dev/null; then
    printf '\nDOCKER_IMAGE_PREFIX=mirror.ccs.tencentyun.com/library/\n' >> .env
  fi
  printf '已创建 .env。\n'
fi
[[ -r .env ]] || fail '无法读取项目的 .env，请检查权限和软链接目标。'

compose=("${docker_cmd[@]}" compose --env-file .env)
compose_help=$("${compose[@]}" up --help)
[[ "$compose_help" == *--wait-timeout* ]] || fail '请升级 Docker Compose 插件，使其支持 up --wait-timeout。'
"${compose[@]}" config --quiet

if [[ -n "$restore_file" ]]; then
  "${compose[@]}" build app
  "${compose[@]}" run --rm --no-deps -T app \
    node --input-type=module -e "$(cat deploy/restore.mjs)" < "$restore_file"
fi

if ! "${compose[@]}" up -d --build --wait --wait-timeout 180; then
  "${compose[@]}" ps -a >&2 || true
  fail '构建或启动未通过。请检查上面的报错与 docker compose logs --tail=100 app nginx。'
fi
"${compose[@]}" ps
printf '部署成功，Nginx 监听 %s。请用服务器 IP 和该端口访问。\n' "$("${compose[@]}" port nginx 80)"

if [[ $("${compose[@]}" exec -T app node -p 'Boolean(process.env.LLM_API_KEY && process.env.LLM_MODEL)' </dev/null) == false ]]; then
  printf '当前为演示模式。要启用模型，请编辑 `%s`，填入 `LLM_API_KEY`、`LLM_BASE_URL`、`LLM_MODEL`，然后重新运行 `bash deploy.sh`。\n' \
    "$(realpath -- .env)"
fi
