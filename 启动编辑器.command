#!/bin/zsh
set -eu
cd -- "$(dirname -- "$0")"
if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  echo '需要先安装 Node.js 22.12 或更新版本（推荐 24 LTS）。'
  exit 1
fi
if [ ! -d node_modules/electron/dist/Electron.app ]; then
  echo '请先在此目录运行 npm ci 安装 Mac 版依赖。不要复用 Windows 的 node_modules。'
  exit 1
fi
exec npm start
