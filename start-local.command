#!/bin/bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT"

if [ ! -x ".venv/bin/python" ]; then
  echo "尚未安装运行依赖。请先运行：bash setup-macos.command"
  read -r -p "按回车关闭窗口..."
  exit 1
fi

source .venv/bin/activate
export APP_ENV="development"
export OCR_PROVIDER="rapidocr"
export PORT="${PORT:-8765}"

IP_ADDRESS="$(python - <<'PY'
import socket

sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
try:
    sock.connect(("1.1.1.1", 80))
    print(sock.getsockname()[0])
except OSError:
    print("")
finally:
    sock.close()
PY
)"

echo "账豆 Mac 本地演示："
echo "  电脑：http://127.0.0.1:${PORT}/"
if [ -n "$IP_ADDRESS" ]; then
  echo "  iPhone：http://${IP_ADDRESS}:${PORT}/"
  mkdir -p tmp/iphone
  QR_PATH="${ROOT}/tmp/iphone/zhangdou-access-qr.png"
  python - "$IP_ADDRESS" "$PORT" "$QR_PATH" <<'PY'
import sys
import segno

ip, port, path = sys.argv[1], sys.argv[2], sys.argv[3]
segno.make(f"http://{ip}:{port}/", error="m").save(
    path,
    scale=10,
    border=4,
    dark="#12664f",
    light="#f3f4ee",
)
print(f"iPhone 二维码：{path}")
PY
fi

open "http://127.0.0.1:${PORT}/" 2>/dev/null || true
echo "保持此终端窗口打开。按 Control+C 才会停止服务。"
exec python -m server.app
