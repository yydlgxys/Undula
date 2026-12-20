#!/usr/bin/env node
/* Undula · 浏览器冒烟测试（Edge headless + playwright-core）
 * 用途：验证页面能正常启动、功能大全/全功能运行台/扫码登录/新增功能页没有 JS 报错。
 * 运行：node scripts/dev-ui-smoke.mjs
 * 依赖：playwright-core（默认从 %TEMP%\xy-ui-test\node_modules 读取，可用 PLAYWRIGHT_CORE 覆盖）
 */
import { createRequire } from 'node:module'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function loadPlaywright() {
  const candidates = [
    process.env.PLAYWRIGHT_CORE,
    path.join(os.tmpdir(), 'xy-ui-test', 'node_modules', 'playwright-core'),
    path.join(root, 'node_modules', 'playwright-core')
  ].filter(Boolean)
  for (const c of candidates) {
    try { return require(c) } catch (e) {}
  }
  throw new Error('未找到 playwright-core，请先安装：npm i -D playwright-core，或设置 PLAYWRIGHT_CORE')
}
function findEdge() {
  const list = [
    process.env.EDGE_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  ].filter(Boolean)
  for (const p of list) if (fs.existsSync(p)) return p
  return ''
}

const { chromium } = loadPlaywright()
const edge = findEdge()
if (!edge) { console.error('未找到 Edge/Chrome'); process.exit(1) }

const services = require(path.join(root, 'electron', 'services.js'))
// 静音接口服务自身的请求日志，避免 cookie 长串刷屏（真实日志仍由服务端输出到控制台）
const realLog = console.log
console.log = function () {
  const first = String(arguments[0] == null ? '' : arguments[0])
  if (/^\[(OK|ERR)\]|^server running|^\[register_anonimous\]|^deviceId/.test(first)) return
  realLog.apply(console, arguments)
}

const results = []
function check(name, ok, detail) {
  results.push({ name, ok, detail })
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? '  ' + detail : ''))
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function main() {
  const st = await services.boot({ port: 0 })
  const apiBase = 'http://127.0.0.1:' + st.apiPort
  const uiBase = 'http://127.0.0.1:' + st.uiPort
  console.log('API', apiBase, '| UI', uiBase)
  const browser = await chromium.launch({ executablePath: edge, headless: true, args: ['--no-sandbox', '--disable-gpu'] })
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  await context.addInitScript((base) => {
    try {
      const cur = JSON.parse(localStorage.getItem('undula.config.v1') || '{}')
      cur.mode = 'local'
      cur.localBase = base
      localStorage.setItem('undula.config.v1', JSON.stringify(cur))
    } catch (e) {}
  }, apiBase)
  const page = await context.newPage()
  const errors = []
  const failedRequests = []
  page.on('pageerror', (e) => errors.push(String(e && (e.stack || e.message) || e)))
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()) })
  page.on('requestfailed', (r) => failedRequests.push(r.url()))
  const qrCheckTimes = []
  page.on('request', (r) => { if (r.url().indexOf('/login/qr/check') >= 0) qrCheckTimes.push(Date.now()) })

  // 1) 启动
  await page.goto(uiBase + '/', { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('#app:not([hidden])', { timeout: 25000 })
  check('页面启动完成（#app 可见）', true)
  const globals = await page.evaluate(() => ({
    xk: !!(window.XK && window.XK.get), meta: !!(window.NCM_FEATURE_META), pages: (window.XY_FEATURE_PAGES || []).length,
    endpoints: (window.NCM_ENDPOINTS || []).length, viewsFn: typeof (window.Views || {}).fn,
    viewsFeatures: typeof (window.Views || {}).features
  }))
  check('基座脚本加载（XK / feature-meta / 注册表）', globals.xk && globals.meta && globals.endpoints > 300, JSON.stringify(globals))
  check('功能运行台视图已注册', globals.viewsFn === 'function')

  // 1.5) 搜索页搜索按钮
  await page.evaluate(() => { location.hash = '#/search' })
  await page.waitForSelector('#sGo', { timeout: 12000 })
  await page.fill('#sInput', '周杰伦')
  await page.click('#sGo')
  await sleep(3200)
  const sBtn = await page.evaluate(() => ({
    btn: !!document.querySelector('#sGo'),
    text: (document.querySelector('#sResult') || {}).textContent || '',
    rows: document.querySelectorAll('#sResult .row').length
  }))
  check('搜索页有搜索按钮且可点击搜索', sBtn.btn && sBtn.rows > 0, 'rows=' + sBtn.rows + ' text=' + String(sBtn.text || '').slice(0, 120))

  // 2) 功能大全
  await page.evaluate(() => { location.hash = '#/features' })
  await page.waitForSelector('#featBody .fn-item', { timeout: 20000 })
  const hub = await page.evaluate(() => ({
    fns: document.querySelectorAll('#featBody .fn-item').length,
    pages: document.querySelectorAll('#featBody .feature-card').length,
    cats: document.querySelectorAll('#featCats button').length
  }))
  check('功能大全列出全部接口', hub.fns >= 300, 'fn-items=' + hub.fns + ' feature-cards=' + hub.pages + ' cats=' + hub.cats)
  check('功能大全有深度集成页面卡片', hub.pages > 0, 'cards=' + hub.pages)

  // 3) 搜索并打开一个接口 -> 运行台
  await page.fill('#featFilter', '搜索')
  await sleep(300)
  const filtered = await page.evaluate(() => document.querySelectorAll('#featBody .fn-item').length)
  check('功能搜索可用', filtered > 0, 'matches=' + filtered)
  await page.evaluate(() => { location.hash = '#/fn/' + encodeURIComponent('/search') })
  await page.waitForSelector('#fnRun', { timeout: 15000 })
  await page.fill('[data-param="keywords"]', '周杰伦')
  await page.click('#fnRun')
  await page.waitForFunction(() => { const o = document.querySelector('#fnOut'); return o && (o.textContent.indexOf('执行成功') >= 0 || o.textContent.indexOf('执行失败') >= 0) }, { timeout: 30000 })
  const runOut = await page.evaluate(() => ({ text: (document.querySelector('#fnOut') || {}).textContent || '', rows: document.querySelectorAll('#fnOut .row').length }))
  check('功能运行台执行 /search 成功并渲染歌曲行', runOut.text.indexOf('执行成功') >= 0 && runOut.rows > 0, 'rows=' + runOut.rows)

  // 4) 自动执行的无必填参数接口
  await page.evaluate(() => { location.hash = '#/fn/' + encodeURIComponent('/toplist') })
  await page.waitForSelector('#fnOut', { timeout: 15000 })
  await page.waitForFunction(() => { const o = document.querySelector('#fnOut'); return o && (o.textContent.indexOf('执行成功') >= 0 || o.textContent.indexOf('执行失败') >= 0) }, { timeout: 30000 })
  const autoOut = await page.evaluate(() => (document.querySelector('#fnOut') || {}).textContent || '')
  check('无必填参数接口自动执行', autoOut.indexOf('执行成功') >= 0)

  // 5) 扫码登录
  await page.evaluate(() => { location.hash = '#/login' })
  await page.waitForSelector('#lgTabs [data-lt="qr"]', { timeout: 15000 })
  await page.click('#lgTabs [data-lt="qr"]')
  let qrOk = false
  try {
    await page.waitForFunction(() => { const i = document.querySelector('#lgQrImg'); return i && /^data:image/.test(i.getAttribute('src') || '') }, { timeout: 25000 })
    qrOk = true
  } catch (e) {}
  const qrState = await page.evaluate(() => ({ src: (document.querySelector('#lgQrImg') || {}).src || '', tip: (document.querySelector('#lgQrTip') || {}).textContent || '' }))
  check('扫码登录生成二维码图片', qrOk, 'tip=' + qrState.tip)
  check('二维码带时间戳轮询（已发请求）', qrCheckTimes.length > 0, 'checks=' + qrCheckTimes.length)
  const beforeLeave = qrCheckTimes.length
  await page.evaluate(() => { location.hash = '#/' })
  await sleep(6000)
  check('离开登录页后停止轮询', qrCheckTimes.length - beforeLeave <= 1, 'newChecks=' + (qrCheckTimes.length - beforeLeave))

  // 6) 动态功能页（无参数）逐个打开
  const dynPages = await page.evaluate(() => (window.XY_FEATURE_PAGES || []).filter((p) => p.path && p.path.indexOf(':') < 0).map((p) => p.path))
  let dynOk = 0
  let dynFail = []
  for (const p of dynPages) {
    const errBefore = errors.length
    await page.evaluate((path) => { location.hash = '#' + path }, p)
    await sleep(900)
    const state = await page.evaluate(() => ({ html: (document.querySelector('#view .view-page') || {}).textContent || '', fail: (document.querySelector('#view .view-page') || {}).className || '' }))
    const newErr = errors.slice(errBefore).filter((e) => e.indexOf('Failed to load resource') < 0)
    if (state.html.indexOf('页面加载失败') < 0 && newErr.length === 0) dynOk++
    else dynFail.push(p + (newErr.length ? ' ERR:' + newErr[0].slice(0, 120) : ' render-fail'))
  }
  check('所有无参功能页可打开（' + dynPages.length + ' 个）', dynFail.length === 0, 'ok=' + dynOk + ' fail=' + dynFail.length + (dynFail.length ? ' :: ' + dynFail.slice(0, 3).join(' | ') : ''))

  // 6.5) 带参功能页（公开样本 ID）
  const paramPages = [
    ['/pl-manage/3778678', '曲库管理'],
    ['/dj/336355127', '电台详情'],
    ['/program/1367665101', '节目详情'],
    ['/mv/5436712', 'MV 详情'],
    ['/digital/156507145', '数字专辑'],
    ['/style/1000', '曲风详情'],
    ['/user-full/32953014', '用户主页全量版']
  ]
  for (const [path, name] of paramPages) {
    const errBefore = errors.length
    await page.evaluate((p2) => { location.hash = '#' + p2 }, path)
    await sleep(1500)
    const html = await page.evaluate(() => (document.querySelector('#view .view-page') || {}).textContent || '')
    const newErr = errors.slice(errBefore).filter((e) => e.indexOf('Failed to load resource') < 0)
    check('带参功能页 ' + name + ' ' + path, html.indexOf('页面加载失败') < 0 && newErr.length === 0, (newErr.length ? 'ERR:' + newErr[0].slice(0, 140) : 'len=' + html.length))
  }

  // 7) 已有核心页面回归
  for (const p of ['/playlist/3778678', '/album/32311', '/artist/6452', '/song/347230', '/me', '/settings', '/api']) {
    const errBefore = errors.length
    await page.evaluate((path) => { location.hash = '#' + path }, p)
    await sleep(1100)
    const html = await page.evaluate(() => (document.querySelector('#view .view-page') || {}).textContent || '')
    const newErr = errors.slice(errBefore).filter((e) => e.indexOf('Failed to load resource') < 0)
    check('回归页面 ' + p, html.indexOf('页面加载失败') < 0 && newErr.length === 0, newErr.length ? 'ERR:' + newErr[0].slice(0, 140) : '')
  }

  const realErrors = errors.filter((e) => e.indexOf('Failed to load resource') < 0 && e.indexOf('the server responded with a status of 404') < 0)
  check('无页面 JS 异常', realErrors.length === 0, realErrors.length ? realErrors.slice(0, 4).join(' || ') : '')

  await browser.close()
  services.closeAll()
  const failed = results.filter((r) => !r.ok)
  console.log('\n==== UI SMOKE RESULT ====')
  console.log('PASS', results.length - failed.length, 'FAIL', failed.length)
  if (failed.length) { failed.forEach((f) => console.log('  -', f.name, f.detail || '')); process.exit(1) }
  process.exit(0)
}

main().catch((e) => { console.error('FATAL', e); try { services.closeAll() } catch (x) {} process.exit(2) })