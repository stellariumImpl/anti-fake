#!/usr/bin/env bash

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

info() {
  printf '\n\033[1;36m%s\033[0m\n' "$1"
}

fail() {
  printf '\n\033[1;31m错误：%s\033[0m\n' "$1" >&2
  exit 1
}

if [[ "$(uname -s)" != "Darwin" ]]; then
  fail "这个脚本仅支持 macOS。"
fi

info "1/6  检查 Homebrew"
if ! command -v brew >/dev/null 2>&1; then
  info "未找到 Homebrew，正在安装……"
  /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"

  if [[ -x /opt/homebrew/bin/brew ]]; then
    eval "$(/opt/homebrew/bin/brew shellenv)"
  elif [[ -x /usr/local/bin/brew ]]; then
    eval "$(/usr/local/bin/brew shellenv)"
  else
    fail "Homebrew 安装后仍无法找到 brew 命令。请重新打开终端后再运行脚本。"
  fi
fi

info "2/6  检查 Node.js 22"
node_is_compatible=false
if command -v node >/dev/null 2>&1; then
  if node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22 || (a===22 && b>=13) ? 0 : 1)'; then
    node_is_compatible=true
  fi
fi

if [[ "$node_is_compatible" != "true" ]]; then
  info "正在安装 Node.js 22……"
  brew install node@22
  NODE_BIN_DIR="$(brew --prefix node@22)/bin"
  export PATH="$NODE_BIN_DIR:$PATH"
fi

node -e 'const [a,b]=process.versions.node.split(".").map(Number); if (!(a>22 || (a===22 && b>=13))) process.exit(1)' \
  || fail "Node.js 版本必须不低于 22.13。"

info "Node.js $(node --version) / npm $(npm --version)"

info "3/6  检查 Python"
PYTHON_CMD=""
for candidate in python3.13 python3.12 python3.11 python3; do
  if command -v "$candidate" >/dev/null 2>&1; then
    if "$candidate" -c 'import sys; raise SystemExit(0 if sys.version_info >= (3, 9) else 1)'; then
      PYTHON_CMD="$candidate"
      break
    fi
  fi
done

if [[ -z "$PYTHON_CMD" ]]; then
  info "正在安装 Python 3.11……"
  brew install python@3.11
  PYTHON_CMD="$(brew --prefix python@3.11)/bin/python3.11"
fi

info "Python $($PYTHON_CMD --version 2>&1)"

cd "$PROJECT_DIR"

info "4/6  安装前端依赖"
npm ci

info "5/6  创建 Python 虚拟环境并安装依赖"
if [[ ! -x "$PROJECT_DIR/.venv/bin/python" ]]; then
  "$PYTHON_CMD" -m venv "$PROJECT_DIR/.venv"
fi

"$PROJECT_DIR/.venv/bin/python" -m pip install --upgrade pip
"$PROJECT_DIR/.venv/bin/python" -m pip install -r "$PROJECT_DIR/requirements.txt"

info "6/6  启动前端和 Python 服务"

frontend_pid=""
backend_pid=""

cleanup() {
  info "正在停止本地服务……"
  if [[ -n "$frontend_pid" ]]; then
    kill "$frontend_pid" 2>/dev/null || true
  fi
  if [[ -n "$backend_pid" ]]; then
    kill "$backend_pid" 2>/dev/null || true
  fi
}

trap cleanup EXIT INT TERM

"$PROJECT_DIR/.venv/bin/python" "$PROJECT_DIR/answer_server.py" &
backend_pid=$!

npm run dev &
frontend_pid=$!

printf '\n\033[1;32m启动完成\033[0m\n'
printf '前端：http://localhost:3000\n'
printf 'Python 统计接口：http://127.0.0.1:5000/stats\n'
printf '按 Ctrl+C 可同时停止两个服务。\n\n'

(
  sleep 3
  open "http://localhost:3000"
) &

wait "$frontend_pid" "$backend_pid"
