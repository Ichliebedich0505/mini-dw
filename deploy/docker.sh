# shellcheck shell=bash

read_os() {
  os_id=''
  os_version=''
  os_codename=''
  if [[ -r /etc/os-release ]]; then
    local ID='' VERSION_ID='' VERSION_CODENAME='' UBUNTU_CODENAME=''
    source /etc/os-release
    os_id=$ID
    os_version=$VERSION_ID
    os_codename=${UBUNTU_CODENAME:-$VERSION_CODENAME}
  fi
}

run_as_root() {
  if (( EUID == 0 )); then "$@"
  elif command -v sudo >/dev/null; then sudo -- "$@"
  else fail '安装或启动 Docker 需要 root 或 sudo 权限。'
  fi
}

install_deb_packages() {
  run_as_root apt-get update
  if ! command -v docker >/dev/null || dpkg-query -W -f='${db:Status-Status}' docker-ce-cli 2>/dev/null | grep -qx installed; then
    if ! apt-cache policy docker-ce | grep -E 'Candidate: .*[^[:space:]]' | grep -Fv 'Candidate: (none)' >/dev/null; then
      configure_docker_apt
      run_as_root apt-get update
    fi
    run_as_root env DEBIAN_FRONTEND=noninteractive apt-get install -y "$@"
  else
    install_deb_distro_plugins "$@"
  fi
}

configure_docker_apt() {
  [[ "$os_codename" =~ ^[a-z][a-z0-9-]*$ ]] || fail '无法识别 APT 发行版代号。'
  run_as_root env DEBIAN_FRONTEND=noninteractive apt-get install -y ca-certificates curl
  run_as_root install -d -m 0755 /etc/apt/keyrings
  local scratch_key apt_base selected=''
  scratch_key=$(mktemp)
  for apt_base in https://download.docker.com/linux https://mirrors.tencent.com/docker-ce/linux; do
    if curl -fsSL --connect-timeout 5 --max-time 15 "$apt_base/$os_id/dists/$os_codename/InRelease" -o /dev/null &&
       curl -fsSL --connect-timeout 5 --max-time 15 "$apt_base/$os_id/gpg" -o "$scratch_key"; then
      selected=$apt_base
      break
    fi
  done
  if [[ -z "$selected" ]] || ! run_as_root install -m 0644 "$scratch_key" /etc/apt/keyrings/docker.asc; then
    rm -f -- "$scratch_key"
    fail '无法访问 Docker APT 软件源或获取签名公钥。'
  fi
  rm -f -- "$scratch_key"
  printf 'Types: deb\nURIs: %s/%s\nSuites: %s\nComponents: stable\nArchitectures: %s\nSigned-By: /etc/apt/keyrings/docker.asc\n' \
    "$selected" "$os_id" "$os_codename" "$(dpkg --print-architecture)" |
    run_as_root tee /etc/apt/sources.list.d/mini-dw-docker.sources >/dev/null
}

install_deb_distro_plugins() {
  # Reuse the distribution packages when Docker Engine came from the OS repository.
  local package
  local -a distro_packages=()
  for package in "$@"; do
    case "$package" in
      docker-compose-plugin)
        if apt-cache show docker-compose-v2 >/dev/null 2>&1; then package=docker-compose-v2
        elif apt-cache show docker-compose >/dev/null 2>&1 &&
             apt-cache policy docker-compose | grep -Eq 'Candidate: (.*:)?2\.'; then package=docker-compose
        fi ;;
      docker-buildx-plugin)
        if apt-cache show docker-buildx >/dev/null 2>&1; then package=docker-buildx; fi ;;
    esac
    distro_packages+=("$package")
  done
  run_as_root env DEBIAN_FRONTEND=noninteractive apt-get install -y "${distro_packages[@]}"
}

install_rpm_packages() {
  local manager=yum
  if command -v dnf >/dev/null; then manager=dnf; fi
  if [[ "$os_id" == tencentos ]]; then
    if ! "$manager" repolist --enabled | grep '^docker-ce-stable[[:space:]]' >/dev/null; then
      run_as_root "$manager" install -y tencentos-release-docker-ce
    fi
  elif ! "$manager" repolist --enabled | grep '^docker-ce-stable[[:space:]]' >/dev/null; then
    local family=rhel
    if [[ "$os_id" == centos ]]; then family=centos; fi
    printf '[docker-ce-stable]\nname=Docker CE Stable\nbaseurl=https://download.docker.com/linux/%s/$releasever/$basearch/stable\nenabled=1\ngpgcheck=1\ngpgkey=https://download.docker.com/linux/%s/gpg\n' \
      "$family" "$family" | run_as_root tee /etc/yum.repos.d/docker-ce.repo >/dev/null
  fi
  run_as_root "$manager" install -y "$@"
}

install_packages() {
  printf '正在安装 Docker 组件：%s\n' "$*"
  case "$os_id" in
    ubuntu|debian) install_deb_packages "$@" ;;
    tencentos|rhel|rocky|almalinux|centos) install_rpm_packages "$@" ;;
    *) fail "当前系统 ${os_id:-未知} 暂不支持自动安装。请先安装 Docker Engine、Compose v2 和 Buildx，再运行本脚本。" ;;
  esac
}

ensure_docker() {
  read_os
  local -a missing=()
  if ! command -v docker >/dev/null; then
    install_packages docker-ce docker-ce-cli containerd.io docker-compose-plugin docker-buildx-plugin
    run_as_root systemctl enable --now docker
  fi

  docker_cmd=(docker)
  if ! docker info >/dev/null 2>&1; then
    if (( EUID != 0 )) && command -v sudo >/dev/null && sudo -- docker info >/dev/null 2>&1; then
      docker_cmd=(sudo -- docker)
    else
      command -v systemctl >/dev/null || fail 'Docker daemon 不可用，请先启动 Docker。'
      run_as_root systemctl start docker
      if (( EUID != 0 )) && ! docker info >/dev/null 2>&1; then
        docker_cmd=(sudo -- docker)
      fi
    fi
  fi
  "${docker_cmd[@]}" info >/dev/null || fail 'Docker daemon 不可用。'
  if ! "${docker_cmd[@]}" compose version >/dev/null 2>&1; then missing+=(docker-compose-plugin); fi
  if ! "${docker_cmd[@]}" buildx version >/dev/null 2>&1; then missing+=(docker-buildx-plugin); fi
  if (( ${#missing[@]} )); then install_packages "${missing[@]}"; fi
  "${docker_cmd[@]}" compose version
  "${docker_cmd[@]}" buildx version
}
