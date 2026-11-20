#!/usr/bin/env bash
# 《防御协议》局域网服务器 —— macOS / Linux 一键启动
set -e
cd "$(dirname "$0")"

echo ""
echo "  ============================================"
echo "     防御协议 Defense Protocol - 局域网服务器"
echo "  ============================================"
echo ""

if ! command -v node >/dev/null 2>&1; then
  echo "  [!] 没有找到 Node.js。"
  echo ""
  echo "  联机模式需要 Node.js 才能启动局域网服务器。"
  echo "  请到 https://nodejs.org 安装后重新运行本脚本。"
  echo ""
  echo "  如果只想玩单机：直接用浏览器打开 index.html 即可。"
  echo ""
  exit 1
fi

PORT="${PORT:-8080}"
MAX="${MAX:-4}"

echo "  正在启动服务器..."
echo "  （按 Ctrl+C 停止）"
echo ""

# 尝试自动打开浏览器（不阻塞）
if command -v open >/dev/null 2>&1; then
  (sleep 1 && open "http://localhost:${PORT}") &
elif command -v xdg-open >/dev/null 2>&1; then
  (sleep 1 && xdg-open "http://localhost:${PORT}") &
fi

exec node server.js --port "$PORT" --max "$MAX"
