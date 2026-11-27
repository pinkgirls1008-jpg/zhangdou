#!/bin/bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT"

PYTHON_BIN="${PYTHON_BIN:-python3.12}"

if ! command -v "$PYTHON_BIN" >/dev/null 2>&1; then
  echo "未找到 Python 3.12。"
  echo "请先从 https://www.python.org/downloads/macos/ 安装 Python 3.12，然后重新运行本脚本。"
  read -r -p "按回车关闭窗口..."
  exit 1
fi

if [ ! -d ".venv" ]; then
  "$PYTHON_BIN" -m venv .venv
fi

source .venv/bin/activate
python -m pip install --upgrade pip
python -m pip install -r server/requirements-presentation-macos.txt

echo
echo "账豆 Mac 演示依赖安装完成。"
echo "现在可以运行：bash start-local.command"
read -r -p "按回车关闭窗口..."
