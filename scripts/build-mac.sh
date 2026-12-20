#!/usr/bin/env bash
# Undula · macOS 打包（必须在 macOS 上执行：dmg / 签名 / 公证都依赖 macOS 工具链）
set -euo pipefail
cd "$(dirname "$0")/.."

echo "==> 安装渲染层依赖"
npm install

echo "==> 安装内置 API 依赖"
npm run setup:api

echo "==> 打包 macOS（x64 + arm64，dmg + zip）"
npx electron-builder --mac dmg zip --x64 --arm64

echo "==> 产物"
ls -lh dist/*.dmg dist/*.zip 2>/dev/null || true
