#!/usr/bin/env node
/**
 * Windows 打包脚本（规避 rcedit 在文件刚落盘时被占用导致的
 * "Unable to commit changes"）：
 *   1. electron-builder --dir（关闭 rcedit）
 *   2. 等待数秒后用 rcedit 写入图标/版本信息
 *   3. --prepackaged 生成 NSIS 安装包与 portable
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const root = process.cwd()
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const cli = path.join(root, 'node_modules', 'electron-builder', 'cli.js')
const exeName = (pkg.build?.win?.executableName || pkg.build?.productName || pkg.name) + '.exe'
const unpacked = path.join(root, 'dist', 'win-unpacked')
const exe = path.join(unpacked, exeName)
const ico = path.join(root, 'build', 'icon.ico')
const rcedit = path.join(process.env.LOCALAPPDATA || '', 'electron-builder', 'Cache', 'winCodeSign', 'winCodeSign-2.6.0', 'rcedit-x64.exe')

function run(args, opts = {}) {
  const r = spawnSync(process.execPath, [cli, ...args], { cwd: root, stdio: 'inherit', env: process.env, ...opts })
  if (r.status !== 0) process.exit(r.status || 1)
}
function sleep(ms) { return new Promise(r => setTimeout(r, ms)) }

async function main() {
  if (!fs.existsSync(cli)) {
    console.error('未找到 electron-builder，请先在工程根目录执行 npm install')
    process.exit(1)
  }
  console.log('[1/3] 打包应用目录（跳过 rcedit）')
  run(['--win', '--dir', '--config.win.signAndEditExecutable=false'])
  if (!fs.existsSync(exe)) {
    console.error('未找到打包后的 exe：' + exe)
    process.exit(1)
  }

  console.log('[2/3] 等待文件稳定后写入图标与版本信息')
  await sleep(8000)
  if (!fs.existsSync(rcedit)) {
    console.error('未找到 rcedit：' + rcedit)
    console.error('请先以管理员身份运行一次 npm run dist:official，或启用 Windows 开发者模式后重试')
    process.exit(1)
  }
  const icon = fs.existsSync(ico) ? ico : null
  const args = [exe,
    '--set-version-string', 'FileDescription', pkg.description || pkg.build.productName,
    '--set-version-string', 'ProductName', pkg.build.productName,
    '--set-version-string', 'LegalCopyright', 'Copyright © ' + new Date().getFullYear() + ' ' + (pkg.author || ''),
    '--set-file-version', pkg.version,
    '--set-product-version', pkg.version + '.0',
    '--set-version-string', 'InternalName', exeName.replace(/\.exe$/, ''),
    '--set-version-string', 'CompanyName', pkg.author || '',
  ]
  if (icon) args.push('--set-icon', icon)

  let ok = false
  for (let i = 0; i < 5 && !ok; i++) {
    const r = spawnSync(rcedit, args, { cwd: path.join(root, 'dist'), encoding: 'utf8' })
    ok = r.status === 0
    if (!ok) {
      console.log('  rcedit 重试 ' + (i + 1) + '/5：' + (r.stderr || '').trim().slice(0, 120))
      await sleep(4000)
    }
  }
  if (!ok) { console.error('写入 exe 信息失败'); process.exit(1) }
  console.log('  已写入：' + exeName)

  console.log('[3/3] 生成安装包与便携版')
  run(['--win', '--prepackaged', path.join('dist', 'win-unpacked'), '--config.win.signAndEditExecutable=false'])
  console.log('完成，产物位于 dist\\')
}

main().catch(e => { console.error(e); process.exit(1) })
