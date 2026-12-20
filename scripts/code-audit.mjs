#!/usr/bin/env node
/* Undula · 静态代码审计（无需浏览器）
 * 用法：node scripts/code-audit.mjs
 * 检查：脚本/样式引用完整性、功能页注册唯一性、视图函数存在性、接口路由合法性、
 *       接口元数据参数一致性、XK 工具方法存在性、DOM id 重复、views 重复定义等。
 */
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const web = path.join(root, 'web')
const results = []
function add(level, name, detail) { results.push({ level, name, detail }); console.log((level === 'PASS' ? 'PASS ' : level === 'WARN' ? 'WARN ' : 'FAIL ') + name + (detail ? '  ' + detail : '')) }
function read(p) { return fs.readFileSync(p, 'utf8') }
function loadGlobal(file, key) {
  const ctx = { window: {} }
  vm.runInNewContext(read(file), ctx)
  return ctx.window[key]
}

/* 1) 语法检查 */
const jsFiles = []
function walk(dir) {
  for (const f of fs.readdirSync(dir)) {
    if (f === 'node_modules' || f === 'dist') continue
    const p = path.join(dir, f)
    const st = fs.statSync(p)
    if (st.isDirectory()) walk(p)
    else if (/\.(js|mjs)$/.test(f) && !/feature-meta\.js$/.test(f) && !/endpoints\.js$/.test(f)) jsFiles.push(p)
  }
}
walk(path.join(web, 'js')); walk(path.join(root, 'scripts')); walk(path.join(root, 'electron'))
walk(path.join(root, 'api', 'module')); walk(path.join(root, 'api', 'util'))
let syntaxBad = []
for (const f of jsFiles) {
  const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' })
  if (r.status !== 0) syntaxBad.push(path.relative(root, f) + ': ' + String(r.stderr || '').split('\n').slice(0, 2).join(' ').slice(0, 120))
}
add(syntaxBad.length ? 'FAIL' : 'PASS', 'JS 语法检查', syntaxBad.length ? syntaxBad.slice(0, 3).join(' | ') : jsFiles.length + ' 个文件')

/* 2) index.html 引用完整性 */
const html = read(path.join(web, 'index.html'))
const refs = [...html.matchAll(/(?:src|href)="([^"#]+\.(?:js|css))"/g)].map(m => m[1])
const missing = refs.filter(r => !fs.existsSync(path.join(web, r)))
add(missing.length ? 'FAIL' : 'PASS', 'index.html 资源引用存在', missing.length ? missing.join(', ') : refs.length + ' 个引用')
// 关键顺序：video.js 在 views.js 前；app.js 最后
const idx = (f) => html.indexOf('src="' + f + '"')
const orderOk = idx('js/player.js') < idx('js/video.js') && idx('js/video.js') < idx('js/views.js') && idx('js/kit.js') < idx('js/feature-runner.js') && idx('js/app.js') > idx('js/feature-runner.js')
add(orderOk ? 'PASS' : 'WARN', '脚本加载顺序', orderOk ? 'player < video < views < kit < feature-runner < app' : '顺序异常')

/* 3) 接口清单与元数据 */
const endpoints = loadGlobal(path.join(web, 'js', 'endpoints.js'), 'NCM_ENDPOINTS')
const meta = loadGlobal(path.join(web, 'js', 'feature-meta.js'), 'NCM_FEATURE_META')
const routeSet = new Set(endpoints.map(e => e.route))
add(endpoints.length === 366 ? 'PASS' : 'WARN', '接口数量', String(endpoints.length))
const metaRoutes = Object.keys(meta)
const missingMeta = endpoints.filter(e => !meta[e.route])
add(missingMeta.length === 0 ? 'PASS' : 'WARN', '每个接口都有中文元数据', missingMeta.length ? missingMeta.map(e => e.route).slice(0, 5).join(', ') : metaRoutes.length + ' 条元数据')
// 元数据必选参数必须来自模块实际参数
const paramBad = []
for (const e of endpoints) {
  const m = meta[e.route]
  if (!m) continue
  const allowed = new Set(e.params || [])
  for (const k of Object.keys(m.req || {})) if (!allowed.has(k)) paramBad.push(e.route + ':' + k)
}
add(paramBad.length === 0 ? 'PASS' : 'FAIL', '接口必选参数与模块一致', paramBad.length ? paramBad.slice(0, 8).join(', ') : 'ok')

/* 4) 功能页注册表检查 */
const featFiles = fs.readdirSync(path.join(web, 'js')).filter(f => /^feat-.*\.js$/.test(f))
let pages = []
let viewDefs = new Set()
for (const f of featFiles) {
  const src = read(path.join(web, 'js', f))
  for (const m of src.matchAll(/path:\s*'([^']+)'[\s\S]{0,160}?view:\s*'([^']+)'/g)) {
    const after = src.slice(m.index, m.index + 400)
    const titleM = /title:\s*'([^']+)'/.exec(after)
    pages.push({ path: m[1], view: m[2], title: titleM ? titleM[1] : '', file: f })
  }
  for (const m of src.matchAll(/(?:Views|views)\[['"]([A-Za-z0-9_-]+)['"]\]\s*=|(?:Views|views)\.([A-Za-z0-9_]+)\s*=/g)) viewDefs.add(m[1] || m[2])
}
const pagePaths = pages.map(p => p.path)
const dupPaths = pagePaths.filter((p, i) => pagePaths.indexOf(p) !== i)
add(dupPaths.length ? 'FAIL' : 'PASS', '功能页 path 唯一', dupPaths.length ? [...new Set(dupPaths)].join(', ') : pages.length + ' 个页面')
const pageViews = pages.map(p => p.view)
const dupViews = pageViews.filter((p, i) => pageViews.indexOf(p) !== i)
add(dupViews.length ? 'FAIL' : 'PASS', '功能页 view 唯一', dupViews.length ? [...new Set(dupViews)].join(', ') : 'ok')
const missingViews = pages.filter(p => !viewDefs.has(p.view))
add(missingViews.length ? 'FAIL' : 'PASS', '功能区注册的视图函数存在', missingViews.length ? missingViews.map(p => p.file + ':' + p.view).join(', ') : 'ok')

/* 5) 所有路由引用的 views 都存在（app.js ROUTES + 动态注册） */
const appSrc = read(path.join(web, 'js', 'app.js'))
const routeViews = [...appSrc.matchAll(/view:\s*'([^']+)'/g)].map(m => m[1])
const viewsJs = read(path.join(web, 'js', 'views.js'))
const settingsJs = read(path.join(web, 'js', 'settings.js'))
const allDefs = new Set([...viewDefs])
for (const f of fs.readdirSync(path.join(web, 'js')).filter(x => x.endsWith('.js'))) {
  const src = read(path.join(web, 'js', f))
  for (const m of src.matchAll(/Views\[['"]([A-Za-z0-9_-]+)['"]\]\s*=|Views\.([A-Za-z0-9_]+)\s*=|views\[['"]([A-Za-z0-9_-]+)['"]\]\s*=|views\.([A-Za-z0-9_]+)\s*=/g)) {
    const name = m[1] || m[2] || m[3] || m[4]
    if (name) allDefs.add(name)
  }
}
const missingRouteViews = routeViews.filter(v => !allDefs.has(v))
add(missingRouteViews.length ? 'FAIL' : 'PASS', '路由引用的视图函数存在', missingRouteViews.length ? missingRouteViews.join(', ') : routeViews.length + ' 个路由')

/* 6) views 重复定义 */
const defCount = {}
for (const m of viewsJs.matchAll(/views\.([A-Za-z0-9_]+)\s*=\s*(?:async\s+)?function/g)) defCount[m[1]] = (defCount[m[1]] || 0) + 1
const dupDefs = Object.keys(defCount).filter(k => defCount[k] > 1)
add(dupDefs.length ? 'WARN' : 'PASS', 'views.js 视图重复定义', dupDefs.length ? dupDefs.join(', ') : 'ok')

/* 7) XK 方法使用与导出 */
const kitSrc = read(path.join(web, 'js', 'kit.js'))
const kitExportBlock = kitSrc.slice(kitSrc.lastIndexOf('window.XK = {'))
const kitKeys = new Set([...kitExportBlock.matchAll(/([A-Za-z0-9_]+)\s*:/g)].map(m => m[1]))
const xkUsed = new Map()
for (const f of [...featFiles.map(f => 'js/' + f), 'js/feature-runner.js', 'js/video.js', 'js/views.js', 'js/settings.js']) {
  const src = read(path.join(web, f))
  for (const m of src.matchAll(/XK\.([A-Za-z0-9_]+)/g)) {
    if (!xkUsed.has(m[1])) xkUsed.set(m[1], f)
  }
}
const kitMissing = [...xkUsed.keys()].filter(k => !kitKeys.has(k))
add(kitMissing.length ? 'FAIL' : 'PASS', 'XK 工具方法均已导出', kitMissing.length ? kitMissing.map(k => k + '(' + xkUsed.get(k) + ')').join(', ') : [...xkUsed.keys()].length + ' 个方法被使用')

/* 8) DOM id 重复 + 功能页路径与已有路由冲突 */
const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1])
const dupIds = ids.filter((x, i) => ids.indexOf(x) !== i)
add(dupIds.length ? 'WARN' : 'PASS', 'index.html id 唯一', dupIds.length ? [...new Set(dupIds)].join(', ') : 'ok')
const staticPaths = [...routeViews.length ? [] : [], ...[]]
const appRoutes = [...appSrc.matchAll(/\{\s*re:\s*(\/\^[^/]+\/),/g)].map(m => m[1])
add('PASS', '动态功能页数量', pages.length + ' 个')

/* 9) 接口 route 字符串合法性（feat 文件里出现的 /xxx 是否为真实接口） */
const knownExtra = new Set(['/', '/api', '/features', '/login', '/me', '/settings', '/search', '/song', '/playlist', '/album', '/artist', '/user', '/mv', '/dj', '/video', '/lyrics', '/favorites', '/history', '/recent', '/fm', '/daily', '/cloud', '/yunbei', '/podcast', '/square', '/messages', '/topics', '/topic', '/rank', '/radio', '/listen', '/register', '/vip', '/footprint', '/together', '/member', '/musicman', '/signin', '/broadcast', '/fans-center', '/profile'])
const bogus = new Set()
for (const f of featFiles) {
  const src = read(path.join(web, 'js', f))
  for (const m of src.matchAll(/['"](\/[a-zA-Z][a-zA-Z0-9_\-]*(?:\/[a-zA-Z0-9_\-{}:.$]+)+)['"]/g)) {
    const r = m[1]
    if (r.startsWith('/api/')) continue
    if (routeSet.has(r) || knownExtra.has(r)) continue
    // 允许前端页面路由
    if (/^\/(dj|mv|program|digital|voice|style|pl-manage|user-full|relationship|dm|video-detail)\//.test(r)) continue
    bogus.add(f + ':' + r)
  }
}
add([...bogus].length ? 'WARN' : 'PASS', '功能模块引用的接口路由都存在', [...bogus].length ? [...bogus].slice(0, 10).join(', ') : 'ok')

/* 10) 版本号应只存在于 package.json（网页 UI 不再显示） */
const versionHits = []
for (const f of ['js/app.js', 'js/settings.js', 'index.html']) {
  const src = read(path.join(web, f))
  const m = /v1\.[01]/.exec(src) || /版本：/.exec(src)
  if (m) versionHits.push(f + ':' + m[0])
}
add(versionHits.length ? 'WARN' : 'PASS', '网页 UI 不显示版本号', versionHits.length ? versionHits.join(', ') : 'ok')

/* 11) SVG 图标引用完整性 */
const spriteIds = new Set([...html.matchAll(/<symbol id="([^"]+)"/g)].map(m => m[1]))
const iconUsed = new Set()
for (const f of fs.readdirSync(path.join(web, 'js')).filter(x => x.endsWith('.js'))) {
  const src = read(path.join(web, 'js', f))
  for (const m of src.matchAll(/href=["']#(i-[A-Za-z0-9-]+)/g)) iconUsed.add(m[1])
}
const iconMissing = [...iconUsed].filter(x => !spriteIds.has(x))
add(iconMissing.length ? 'FAIL' : 'PASS', 'SVG 图标引用都存在', iconMissing.length ? iconMissing.join(', ') : iconUsed.size + ' 个图标')

/* 12) CSS 花括号平衡（粗检） */
let cssBad = []
for (const f of fs.readdirSync(path.join(web, 'css')).filter(x => x.endsWith('.css'))) {
  const src = read(path.join(web, 'css', f))
  const open = (src.match(/\{/g) || []).length
  const close = (src.match(/\}/g) || []).length
  if (open !== close) cssBad.push(f + ' {' + open + '} ' + close)
}
add(cssBad.length ? 'FAIL' : 'PASS', 'CSS 花括号平衡', cssBad.length ? cssBad.join(', ') : 'ok')

/* 13) 主进程持久化键与页面实际使用键一致 */
const mainSrc = read(path.join(root, 'electron', 'main.js'))
const persistKeys = new Set([...mainSrc.matchAll(/'(undula\.[a-zA-Z0-9_.]+)'/g)].map(m => m[1]))
const seedCtx = { window: {} }
let usedKeys = new Set()
for (const f of ['js/core.js', 'js/favorites.js', 'js/history.js']) {
  const src = read(path.join(web, f))
  for (const m of src.matchAll(/'(undula\.[a-zA-Z0-9_.]+)'/g)) usedKeys.add(m[1])
}
const unpersisted = [...usedKeys].filter(k => !persistKeys.has(k))
add(unpersisted.length ? 'WARN' : 'PASS', '页面存储键被主进程持久化', unpersisted.length ? unpersisted.join(', ') : usedKeys.size + ' 个键')

/* 14) 调试残留 */
const debugHits = []
for (const f of fs.readdirSync(path.join(web, 'js')).filter(x => /^(core|api|player|views|settings|app|video|kit|feature-runner)\\.js$/.test(x))) {
  const src = read(path.join(web, 'js', f))
  for (const m of src.matchAll(/console\.log\(/g)) debugHits.push(f)
}
add(debugHits.length ? 'WARN' : 'PASS', '正式页面无 console.log 残留', debugHits.length ? [...new Set(debugHits)].join(', ') : 'ok')
const todoHits = []
for (const f of [...fs.readdirSync(path.join(web, 'js')), ...fs.readdirSync(path.join(root, 'electron'))]) {
  const p = path.join(web, 'js', f)
  const q = path.join(root, 'electron', f)
  const file = fs.existsSync(p) ? p : (fs.existsSync(q) ? q : null)
  if (!file || !fs.statSync(file).isFile()) continue
  const src = read(file)
  if (/TODO|FIXME|HACK|XXX/.test(src)) todoHits.push(f)
}
add(todoHits.length ? 'WARN' : 'PASS', '无 TODO/FIXME 标记', todoHits.length ? todoHits.join(', ') : 'ok')

/* 15) 单文件产物完整性（若存在） */
const single = path.join(root, '..', 'undula.html')
if (fs.existsSync(single)) {
  const h = read(single)
  const need = ['features.css', '.vplayer', '.speed-btn', '逐字歌词高对比度', '/song/red/count', 'VideoPlayer', 'xy-stepper', 'fav-tabs', 'mac-titlebar', 'viz-controls', 'undula.config.v1']
  const miss = need.filter(x => h.indexOf(x) < 0)
  add(miss.length ? 'WARN' : 'PASS', '单文件产物包含最新功能', miss.length ? miss.join(', ') : (Buffer.byteLength(h) / 1024).toFixed(0) + ' KB')
} else add('WARN', '单文件产物', '未构建')

/* 汇总 */
const fail = results.filter(r => r.level === 'FAIL').length
const warn = results.filter(r => r.level === 'WARN').length
console.log('\n==== 审计汇总 ====')
console.log('FAIL ' + fail + '  WARN ' + warn + '  PASS ' + (results.length - fail - warn))
process.exit(fail ? 1 : 0)