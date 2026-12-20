// 首次使用 / 升级增强版 API：为 api/ 安装生产依赖
// 增强版（@neteasecloudmusicapienhanced/api 4.42.0）依赖 Express 5 等新版包，
// 旧 4.30.0 的 api/node_modules 与它不兼容，检测到不兼容时会自动清理后重装。
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import fs from 'node:fs'

const root = path.resolve(process.argv[2] || process.cwd())
const apiDir = path.join(root, 'api')
const pkgPath = path.join(apiDir, 'package.json')
if (!fs.existsSync(pkgPath)) {
  console.error('未找到 api/package.json')
  process.exit(1)
}

let pkg
try {
  pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'))
} catch (e) {
  console.error('api/package.json 解析失败：' + e.message)
  process.exit(1)
}

console.log('[setup-api] API: ' + (pkg.name || 'unknown') + ' ' + (pkg.version || ''))

// 增强版 app.js 有 Node >= 22 的检查；但 Electron 主进程只 require('api/server.js')，
// 不受该检查影响。这里只在直接用 node 启动 app.js 时提示。
const nodeMajor = Number(process.versions.node.split('.')[0])
if (nodeMajor < 22) {
  console.warn(
    '[setup-api] 当前 Node ' + process.versions.node +
    '，直接运行 node api/app.js 需要 >= 22；Electron 内嵌（require api/server.js）不受影响。'
  )
}

function majorOf(spec) {
  const m = /(\d+)/.exec(String(spec || ''))
  return m ? m[1] : ''
}

// 依赖兼容检查：Express 大版本不一致时直接清理 api/node_modules
const requiredExpressMajor = majorOf(pkg.dependencies && pkg.dependencies.express)
const expressPkg = path.join(apiDir, 'node_modules', 'express', 'package.json')
let installedExpressMajor = ''
try {
  installedExpressMajor = String(
    JSON.parse(fs.readFileSync(expressPkg, 'utf-8')).version
  ).split('.')[0]
} catch (e) {}
if (
  installedExpressMajor &&
  requiredExpressMajor &&
  installedExpressMajor !== requiredExpressMajor
) {
  console.log(
    '[setup-api] 检测到 Express ' + installedExpressMajor +
    ' 与增强版要求的 ' + requiredExpressMajor + ' 不兼容，清理 api/node_modules 后重装'
  )
  fs.rmSync(path.join(apiDir, 'node_modules'), { recursive: true, force: true })
}

// 定位 npm：优先用随 node 安装的 npm-cli.js（避免 PowerShell 执行策略拦截 npm.ps1）
function findNpm() {
  const nodeDir = path.dirname(process.execPath)
  const candidates = [
    path.join(nodeDir, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    path.join(nodeDir, '..', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    path.join(nodeDir, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ]
  for (const c of candidates) {
    if (fs.existsSync(c)) return { cmd: process.execPath, args: [c] }
  }
  if (process.platform === 'win32') {
    return { cmd: 'npm.cmd', args: [], shell: true }
  }
  return { cmd: 'npm', args: [], shell: false }
}

const npm = findNpm()
// --ignore-scripts：跳过 package.json 的 prepare(husky install)，避免 --omit=dev 下缺 husky 导致安装失败
const installArgs = [
  ...npm.args,
  'install',
  '--omit=dev',
  '--ignore-scripts',
  '--no-audit',
  '--no-fund',
]
console.log('[setup-api] ' + npm.cmd + ' ' + installArgs.join(' '))
const r = spawnSync(npm.cmd, installArgs, {
  cwd: apiDir,
  stdio: 'inherit',
  shell: !!npm.shell,
  env: { ...process.env, npm_config_update_notifier: 'false' },
})
if (r.error) {
  console.error('[setup-api] 启动 npm 失败：' + r.error.message)
  process.exit(1)
}
process.exit(r.status === null ? 1 : r.status)
