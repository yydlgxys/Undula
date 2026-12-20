#!/usr/bin/env node
/* Undula · 辅助窗口（图钉分离）浏览器验证（aux-window-agent）
 *
 * 本机 Electron GUI 不可用（ELECTRON_RUN_AS_NODE / 原生崩溃），这里用 Edge headless + playwright-core
 * 覆盖渲染层可验证的全部链路：
 *   A. 浏览器回退：无 preload 时图钉分离仍走 win-shell.js 的 DOM 浮窗，不被破坏
 *   B. 辅助页面独立渲染：aux-window.html?kind=queue|lyric|player&demo=1 只渲染对应组件
 *   C. BroadcastChannel 回退协议：宿主 <-> 客户端 双向（数据下行 / 控制上行）
 *   D. 模拟 Electron preload（window.xyDesktop.aux 的 BroadcastChannel 版 mock）：
 *      主窗口 detach 隐藏 DOM + 打开辅助页 / 状态推送 / 主题同步 / 控制指令回主 / 关闭后重新嵌入
 *
 * 运行：node scripts/verify-aux-window.mjs
 * 依赖：playwright-core（%TEMP%\xy-ui-test\node_modules 或 PLAYWRIGHT_CORE），Edge/Chrome。
 * 只读测试：不修改 web/ 下任何文件，退出码 0=全部通过。
 */
import { createRequire } from 'node:module'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function loadPlaywright () {
  const candidates = [
    process.env.PLAYWRIGHT_CORE,
    path.join(os.tmpdir(), 'xy-ui-test', 'node_modules', 'playwright-core'),
    path.join(root, 'node_modules', 'playwright-core')
  ].filter(Boolean)
  for (const c of candidates) {
    try { return require(c) } catch (e) {}
  }
  throw new Error('未找到 playwright-core：npm i -D playwright-core，或设置 PLAYWRIGHT_CORE')
}
function findEdge () {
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const results = []
function check (id, name, ok, detail) {
  results.push({ id, name, ok: !!ok, detail: detail || '' })
  console.log((ok ? 'PASS ' : 'FAIL ') + id + '  ' + name + (detail ? '  ' + detail : ''))
}

/* ============ 模拟 Electron preload：window.xyDesktop（BroadcastChannel 中继） ============ */
function mockInit (arg) {
  try {
    const cfg = JSON.parse(localStorage.getItem('undula.config.v1') || '{}')
    cfg.mode = 'local'
    cfg.localBase = arg.apiBase
    localStorage.setItem('undula.config.v1', JSON.stringify(cfg))
  } catch (e) {}
  if (!arg.mock) return
  const isAux = String(location.pathname || '').indexOf('aux-window') >= 0
  let BC = null
  try { BC = new BroadcastChannel('undula-aux-mock') } catch (e) { BC = null }
  const openKinds = { queue: false, lyricPanel: false, playerBar: false }
  const popups = {}
  const stateListeners = []
  const handlers = { data: [], control: [], ready: [], theme: [], state: [] }
  let currentTheme = 'tide'
  try { currentTheme = JSON.parse(localStorage.getItem('undula.config.v1') || '{}').theme || 'tide' } catch (e) {}
  if (BC) {
    BC.onmessage = function (ev) {
      const m = ev.data
      if (!m || !m.type) return
      const list = handlers[m.type] || []
      list.slice().forEach(function (fn) { try { fn(m) } catch (e) {} })
    }
  }
  function subscribe (type, fn) { (handlers[type] = handlers[type] || []).push(fn) }
  function post (msg) { try { if (BC) BC.postMessage(msg) } catch (e) {} }
  function stateObj () {
    return {
      open: { queue: !!openKinds.queue, lyricPanel: !!openKinds.lyricPanel, playerBar: !!openKinds.playerBar },
      alwaysOnTop: { queue: false, lyricPanel: false, playerBar: false }
    }
  }
  function broadcastState () {
    const st = stateObj()
    post({ type: 'state', state: st })
    stateListeners.slice().forEach(function (cb) { try { cb(st) } catch (e) {} })
  }
  function auxKindOf () {
    const m = /[?&]kind=([^&]+)/.exec(String(location.search || ''))
    return m ? decodeURIComponent(m[1]) : ''
  }
  const aux = {
    available: true,
    kind: isAux ? auxKindOf() : '',
    query: function (name) {
      const m = new RegExp('[?&]' + name + '=([^&]*)').exec(String(location.search || ''))
      return m ? decodeURIComponent(m[1]) : ''
    },
    open: function (kind) {
      if (isAux) return Promise.resolve({ ok: false, kind: kind, state: stateObj() })
      let p = null
      const feat = kind === 'playerBar' ? 'width=920,height=220' : 'width=430,height=600'
      try { p = window.open('/aux-window.html?kind=' + encodeURIComponent(kind), 'aux-' + kind, feat + ',popup=yes') } catch (e) { p = null }
      popups[kind] = p
      openKinds[kind] = true
      setTimeout(broadcastState, 0)
      return Promise.resolve({ ok: true, kind: kind, state: stateObj() })
    },
    close: function (kind) {
      if (isAux) return Promise.resolve({ ok: true, state: stateObj() })
      const p = popups[kind]
      try { if (p && !p.closed) p.close() } catch (e) {}
      popups[kind] = null
      openKinds[kind] = false
      setTimeout(broadcastState, 0)
      return Promise.resolve({ ok: true, kind: kind, state: stateObj() })
    },
    focus: function () { return Promise.resolve({ ok: true }) },
    state: function () { return Promise.resolve(stateObj()) },
    setAlwaysOnTop: function (kind, on) { return Promise.resolve({ ok: true, kind: kind, on: !!on }) },
    send: function (kind, channel, payload) { post({ type: 'data', kind: kind, channel: channel, payload: payload }) },
    control: function (kind, action, value) { post({ type: 'control', kind: kind, action: action, value: value }) },
    ready: function (kind) { post({ type: 'ready', kind: kind }) },
    resize: function () {},
    onMessage: function (cb) { subscribe('data', function (m) { cb({ kind: m.kind, channel: m.channel, payload: m.payload }) }) },
    onCommand: function (cb) {
      subscribe('control', function (m) {
        if (m.action === 'closed') { openKinds[m.kind] = false; broadcastState() }
        cb({ kind: m.kind, action: m.action, value: m.value })
      })
    },
    onState: function (cb) { stateListeners.push(cb) },
    onReady: function (cb) { subscribe('ready', function (m) { cb({ kind: m.kind }) }) },
    setTheme: function (theme) { currentTheme = theme; post({ type: 'theme', theme: theme }) },
    getTheme: function () { return Promise.resolve({ theme: currentTheme }) },
    onTheme: function (cb) { subscribe('theme', function (m) { cb(m.theme) }) }
  }
  window.xyDesktop = {
    isMock: true,
    aux: aux,
    saveState: function () { return Promise.resolve(true) },
    status: function () { return Promise.resolve({}) },
    download: function () { return Promise.resolve(false) },
    openExternal: function () { return Promise.resolve(true) },
    window: { alwaysOnTop: function () { return Promise.resolve(true) }, close: function () {}, min: function () {}, max: function () {}, fullscreen: function () {}, show: function () {} },
    windows: { setAlwaysOnTop: function () { return Promise.resolve({}) }, show: function () {} },
    win: { setAlwaysOnTop: function () { return Promise.resolve({}) }, show: function () {}, close: function () {}, min: function () {}, max: function () {} },
    shortcuts: { apply: function () { return Promise.resolve({}) }, get: function () { return Promise.resolve({}) }, onTop: function () { return function () {} }, onFavorite: function () { return function () {} } },
    media: { toUrl: function (p) { return '/xy-media?path=' + encodeURIComponent(String(p || '')) }, config: function () { return Promise.resolve({}) }, setConfig: function () { return Promise.resolve(true) }, pickFolder: function () { return Promise.resolve('') }, scan: function () { return Promise.resolve([]) } },
    desktopLyric: {
      open: function () { return Promise.resolve({}) },
      close: function () { return Promise.resolve({}) },
      toggle: function () { return Promise.resolve({}) },
      isOpen: function () { return Promise.resolve({ open: false }) },
      setLocked: function () { return Promise.resolve({}) },
      setTheme: function (theme) { currentTheme = theme; post({ type: 'theme', theme: theme }) },
      getTheme: function () { return Promise.resolve({ theme: currentTheme }) },
      onTheme: function (cb) { subscribe('theme', function (m) { cb(m.theme) }) },
      onData: function () { return function () {} },
      onState: function () { return function () {} },
      onControl: function () { return function () {} },
      onLockHoverReset: function () { return function () {} },
      send: function () {}, control: function () {}, ready: function () {}, setLockHover: function () {}
    }
  }
}

async function main () {
  const st = await services.boot({ port: 0 })
  const apiBase = 'http://127.0.0.1:' + st.apiPort
  const uiBase = 'http://127.0.0.1:' + st.uiPort
  console.log('API ' + apiBase + ' | UI ' + uiBase)
  const browser = await chromium.launch({
    executablePath: edge,
    headless: true,
    args: ['--no-sandbox', '--disable-gpu', '--disable-popup-blocking', '--autoplay-policy=no-user-gesture-required']
  })
  try {
    /* ---------------- A. 浏览器回退（无 preload，保持 DOM 浮窗） ---------------- */
    const ctxA = await browser.newContext({ viewport: { width: 1280, height: 880 } })
    await ctxA.addInitScript(mockInit, { apiBase, mock: false })
    const pageA = await ctxA.newPage()
    const errorsA = []
    pageA.on('pageerror', (e) => errorsA.push(String(e && e.message || e)))
    await pageA.goto(uiBase + '/', { waitUntil: 'domcontentloaded' })
    await pageA.waitForFunction(() => !!(window.XY && window.XY.Windows && document.getElementById('app') && !document.getElementById('app').hidden), null, { timeout: 30000 })
    const fallback = await pageA.evaluate(() => {
      const born = { host: !!(window.XY.AuxHost), desktop: !!(window.xyDesktop) }
      const ret = window.XY.Windows.detach('queue')
      const el = document.getElementById('queue')
      return {
        born: born,
        ret: ret,
        mode: window.XY.Windows.state().mode,
        detached: el.classList.contains('xy-detached'),
        display: getComputedStyle(el).display,
        pin: window.XY.Windows.state().windowPin.queue
      }
    })
    check('A1', '浏览器无 preload 时不启用 AuxHost', !fallback.born.host && !fallback.born.desktop, JSON.stringify(fallback.born))
    check('A2', '浏览器 detach 仍走 DOM 浮窗', fallback.ret === true && fallback.mode === 'float' && fallback.detached && fallback.display !== 'none', JSON.stringify(fallback))
    await pageA.evaluate(() => window.XY.Windows.reattach('queue'))
    await sleep(700)
    const reattachA = await pageA.evaluate(() => {
      const el = document.getElementById('queue')
      return { detached: el.classList.contains('xy-detached'), pin: window.XY.Windows.state().windowPin.queue }
    })
    check('A3', '浏览器收回恢复布局且不残留 pin', !reattachA.detached && reattachA.pin === false, JSON.stringify(reattachA))
    check('A4', '浏览器回退无脚本错误', errorsA.length === 0, errorsA.slice(0, 3).join(' | '))
    await ctxA.close()

    /* ---------------- B. 辅助页面独立渲染（demo） ---------------- */
    const ctxB = await browser.newContext({ viewport: { width: 460, height: 620 } })
    const errorsB = []
    async function openAux (query) {
      const p = await ctxB.newPage()
      p.on('pageerror', (e) => errorsB.push(query + ': ' + String(e && e.message || e)))
      await p.goto(uiBase + '/aux-window.html?' + query, { waitUntil: 'domcontentloaded' })
      return p
    }
    const qPage = await openAux('kind=queue&demo=1')
    await qPage.waitForFunction(() => document.querySelectorAll('.q-row').length === 5, null, { timeout: 8000 })
    const qInfo = await qPage.evaluate(() => ({
      kind: document.body.getAttribute('data-kind'),
      view: !!document.getElementById('viewQueue') && !document.getElementById('viewQueue').hidden,
      rows: document.querySelectorAll('.q-row').length,
      playing: (document.querySelector('.q-row.playing') || {}).getAttribute ? document.querySelector('.q-row.playing').getAttribute('data-qi') : '',
      count: (document.getElementById('queueCount') || {}).textContent,
      theme: document.documentElement.getAttribute('data-theme'),
      audio: document.querySelectorAll('audio').length
    }))
    check('B1', '播放列表辅助页只渲染队列组件', qInfo.kind === 'queue' && qInfo.view && qInfo.rows === 5 && qInfo.count === '5 首' && qInfo.audio === 0, JSON.stringify(qInfo))
    check('B2', '队列当前播放行正确', qInfo.playing === '1', 'playing=' + qInfo.playing)
    await qPage.click('.q-row[data-qi="3"]')
    await sleep(350)
    const qAfter = await qPage.evaluate(() => (document.querySelector('.q-row.playing') || {}).getAttribute ? document.querySelector('.q-row.playing').getAttribute('data-qi') : '')
    check('B3', '队列点歌交互（demo 本地）', qAfter === '3', 'playing=' + qAfter)

    const lPage = await openAux('kind=lyric&demo=1')
    await lPage.waitForFunction(() => document.querySelectorAll('.l-line').length === 5, null, { timeout: 8000 })
    await sleep(700)
    const lInfo = await lPage.evaluate(() => ({
      kind: document.body.getAttribute('data-kind'),
      view: !!document.getElementById('viewLyric') && !document.getElementById('viewLyric').hidden,
      lines: document.querySelectorAll('.l-line').length,
      active: (document.querySelector('.l-line.on .l-s') || {}).textContent || '',
      title: (document.getElementById('lyricTitle') || {}).textContent,
      audio: document.querySelectorAll('audio').length
    }))
    check('B4', '歌词辅助页只渲染歌词组件', lInfo.kind === 'lyricPanel' && lInfo.view && lInfo.lines === 5 && lInfo.title === '演示曲目 · Undula' && lInfo.audio === 0, JSON.stringify(lInfo))
    check('B5', '歌词当前行高亮', lInfo.active === '跟随主窗口的主题与置顶', lInfo.active)

    const pPage = await openAux('kind=player&demo=1')
    await pPage.setViewportSize({ width: 920, height: 170 })
    await pPage.waitForFunction(() => (document.getElementById('pbTitle') || {}).textContent === '演示曲目 · Undula', null, { timeout: 8000 })
    await sleep(700)
    const pInfo = await pPage.evaluate(() => ({
      kind: document.body.getAttribute('data-kind'),
      view: !!document.getElementById('viewPlayer') && !document.getElementById('viewPlayer').hidden,
      title: (document.getElementById('pbTitle') || {}).textContent,
      sub: (document.getElementById('pbSub') || {}).textContent,
      progress: parseFloat(((document.querySelector('#pbProgress > i') || {}).style || {}).width || '0'),
      playIcon: (document.querySelector('#pbPlay use') || {}).getAttribute ? document.querySelector('#pbPlay use').getAttribute('href') : '',
      like: !!(document.getElementById('pbLike') || {}).classList && document.getElementById('pbLike').classList.contains('on'),
      audio: document.querySelectorAll('audio').length
    }))
    check('B6', '底栏播放控件辅助页渲染', pInfo.kind === 'playerBar' && pInfo.view && pInfo.title === '演示曲目 · Undula' && pInfo.sub.indexOf('演示歌手') >= 0 && pInfo.audio === 0, JSON.stringify(pInfo))
    check('B7', '播放进度 tick 有推进', pInfo.progress > 0, 'width=' + pInfo.progress + '%')
    check('B8', '播放/暂停图标与收藏态正确', pInfo.playIcon.indexOf('i-pause') >= 0 && pInfo.like === true, JSON.stringify({ icon: pInfo.playIcon, like: pInfo.like }))
    await pPage.click('#pbMode')
    await sleep(250)
    const pMode = await pPage.evaluate(() => (document.getElementById('pbMode') || {}).title)
    check('B9', '播放模式按钮可切换', pMode.indexOf('单曲循环') >= 0, pMode)
    const themeQ = await openAux('kind=queue&demo=1&theme=dusk')
    await themeQ.waitForFunction(() => document.documentElement.getAttribute('data-theme') === 'dusk', null, { timeout: 5000 })
    check('B10', '辅助页跟随 theme 参数', true)
    check('B11', '辅助页无脚本错误', errorsB.length === 0, errorsB.slice(0, 3).join(' | '))
    await ctxB.close()

    /* ---------------- C. BroadcastChannel 回退协议 ---------------- */
    const ctxC = await browser.newContext()
    const client = await ctxC.newPage()
    await client.goto(uiBase + '/aux-window.html?kind=queue', { waitUntil: 'domcontentloaded' })
    await sleep(400)
    const host = await ctxC.newPage()
    await host.goto(uiBase + '/aux-window.html?kind=queue&host=1', { waitUntil: 'domcontentloaded' })
    await sleep(2600)
    const c1 = await client.evaluate(() => ({
      transport: (window.__AUX_VIEW__ || {}).transport,
      count: window.__AUX_COUNT__ || 0,
      rows: document.querySelectorAll('.q-row').length,
      active: (document.querySelector('.q-row.playing') || {}).getAttribute ? document.querySelector('.q-row.playing').getAttribute('data-qi') : ''
    }))
    check('C1', 'BC 客户端收到宿主快照', c1.transport === 'bc' && c1.count > 0 && c1.rows === 5 && c1.active === '1', JSON.stringify(c1))
    await host.evaluate(() => window.__AUX_HOST_SEND__('state', {
      theme: 'dusk', playing: true, mode: 'one', speed: 1, volume: 0.5, muted: false,
      index: 3, liked: false, loggedIn: true,
      track: { id: 'bc', name: 'BC 主题测试', artist: 'Host', album: '', cover: '', duration: 200000 }
    }))
    await sleep(600)
    const c2 = await client.evaluate(() => ({
      theme: document.documentElement.getAttribute('data-theme'),
      mode: (document.getElementById('pbMode') || {}).title || '',
      count: window.__AUX_COUNT__ || 0
    }))
    check('C2', 'BC 状态下行（主题）', c2.theme === 'dusk', JSON.stringify(c2))
    await client.click('.q-row[data-qi="3"]')
    await sleep(500)
    const hlog = await host.evaluate(() => (window.__AUX_HOST_LOG__ || []).slice(-6))
    check('C3', 'BC 控制上行（队列点歌）', hlog.some((e) => e.action === 'queue-play' && Number(e.value) === 3), JSON.stringify(hlog))
    await ctxC.close()

    /* ---------------- D. 模拟 Electron preload 的主窗口集成 ---------------- */
    const ctxD = await browser.newContext({ viewport: { width: 1280, height: 880 } })
    await ctxD.addInitScript(mockInit, { apiBase, mock: true })
    const pageD = await ctxD.newPage()
    const errorsD = []
    pageD.on('pageerror', (e) => errorsD.push(String(e && e.message || e)))
    await pageD.goto(uiBase + '/', { waitUntil: 'domcontentloaded' })
    await pageD.waitForFunction(() => !!(window.XY && window.XY.Windows && window.XY.AuxHost && document.getElementById('app') && !document.getElementById('app').hidden), null, { timeout: 30000 })
    await pageD.evaluate(() => {
      const P = window.Player
      const list = [1, 2, 3].map(function (i) {
        return { id: 'test-' + i, name: '测试曲目 ' + i, artist: '测试歌手 ' + i, album: '专辑', cover: '', duration: 200000 }
      })
      P.state.queue = list
      P.state.index = 1
      P.state.track = list[1]
      P.state.repeat = 'list'
      P.state.speed = 1
      P.state.playing = false
      P.state.lyric = [{ t: 0, s: '第一句' }, { t: 5, s: '第二句' }]
      P.state.lyricIndex = 0
    })
    const popQ = ctxD.waitForEvent('page')
    const detachQueue = await pageD.evaluate(() => window.XY.Windows.detach('queue'))
    const popupQueue = await popQ
    await popupQueue.waitForLoadState('domcontentloaded')
    try { await popupQueue.setViewportSize({ width: 430, height: 600 }) } catch (e) {}
    const popP = ctxD.waitForEvent('page')
    const detachPlayer = await pageD.evaluate(() => window.XY.Windows.detach('player'))
    const popupPlayer = await popP
    await popupPlayer.waitForLoadState('domcontentloaded')
    try { await popupPlayer.setViewportSize({ width: 900, height: 200 }) } catch (e) {}
    await popupQueue.waitForFunction(() => document.querySelectorAll('.q-row').length === 3, null, { timeout: 8000 })
    await sleep(400)
    const d1 = await pageD.evaluate(() => {
      const q = document.getElementById('queue')
      const bar = document.getElementById('playerBar')
      return {
        mode: window.XY.Windows.state().mode,
        detached: window.XY.Windows.state().detached,
        queueDisplay: getComputedStyle(q).display,
        queueHidden: q.classList.contains('xy-aux-hidden'),
        barDisplay: getComputedStyle(bar).display,
        barHidden: bar.classList.contains('xy-aux-hidden')
      }
    })
    check('D1', '分离=隐藏主窗口 DOM 组件', detachQueue === true && detachPlayer === true && d1.mode === 'window' && d1.queueHidden && d1.barHidden && d1.queueDisplay === 'none' && d1.barDisplay === 'none', JSON.stringify(d1))
    const d2 = await popupQueue.evaluate(() => ({
      kind: document.body.getAttribute('data-kind'),
      rows: document.querySelectorAll('.q-row').length,
      active: (document.querySelector('.q-row.playing') || {}).getAttribute ? document.querySelector('.q-row.playing').getAttribute('data-qi') : '',
      transport: (window.__AUX_VIEW__ || {}).transport,
      audio: document.querySelectorAll('audio').length
    }))
    check('D2', '独立辅助页收到主窗口队列状态', d2.kind === 'queue' && d2.rows === 3 && d2.active === '1' && d2.transport === 'ipc' && d2.audio === 0, JSON.stringify(d2))
    /* 辅助窗口删除队列曲目 → 主窗口状态变化 → 回推辅助窗口 */
    await popupQueue.click('.q-row[data-qi="2"] [data-qdel]')
    await sleep(800)
    const d2b = await popupQueue.evaluate(() => document.querySelectorAll('.q-row').length)
    const d2c = await pageD.evaluate(() => window.Player.state.queue.length)
    check('D2b', '辅助窗口删除队列曲目回写主窗口', d2b === 2 && d2c === 2, JSON.stringify({ popupRows: d2b, mainQueue: d2c }))
    await pageD.evaluate(() => window.XY.setTheme('dusk'))
    await sleep(700)
    const d3 = await popupQueue.evaluate(() => document.documentElement.getAttribute('data-theme'))
    check('D3', '主窗口主题同步到辅助窗口', d3 === 'dusk', 'theme=' + d3)
    await popupPlayer.click('#pbMode')
    await sleep(700)
    const d4 = await pageD.evaluate(() => window.Player.state.repeat)
    const d4b = await popupPlayer.evaluate(() => (document.getElementById('pbMode') || {}).title)
    check('D4', '辅助窗口控制上传主窗口（模式切换）', d4 === 'one' && d4b.indexOf('单曲循环') >= 0, JSON.stringify({ mainMode: d4, popupTitle: d4b }))
    await popupPlayer.click('#pbLike')
    await sleep(700)
    const d5 = await popupPlayer.evaluate(() => (document.getElementById('auxToast') || {}).textContent || '')
    check('D5', '辅助窗口收藏指令回主窗口（未登录提示）', d5.indexOf('登录') >= 0, d5)
    const beforeClose = await pageD.evaluate(() => window.XY.Windows.state().windowPin.player)
    await popupPlayer.click('#viewPlayer [data-act=close]')
    await sleep(1200)
    const d6 = await pageD.evaluate(() => {
      const bar = document.getElementById('playerBar')
      return {
        hidden: bar.classList.contains('xy-aux-hidden'),
        display: getComputedStyle(bar).display,
        pin: window.XY.Windows.state().windowPin.player,
        detached: window.XY.Windows.state().detached.player
      }
    })
    check('D6', '辅助窗口关闭标=收回并重新嵌入主窗口', beforeClose === true && !d6.hidden && d6.display !== 'none' && d6.pin === false && d6.detached === false, JSON.stringify(d6))
    check('D7', '辅助窗口关闭即销毁（popup 已关闭）', popupPlayer.isClosed(), 'closed=' + popupPlayer.isClosed())
    await popupQueue.click('#viewQueue [data-act=close]')
    await sleep(1200)
    const d8 = await pageD.evaluate(() => {
      const q = document.getElementById('queue')
      return {
        hidden: q.classList.contains('xy-aux-hidden'),
        display: getComputedStyle(q).display,
        pin: window.XY.Windows.state().windowPin.queue,
        state: window.XY.Windows.state().mode
      }
    })
    check('D8', '播放列表辅助窗口收回后恢复嵌入', !d8.hidden && d8.display !== 'none' && d8.pin === false, JSON.stringify(d8))
    check('D9', '主窗口集成无脚本错误', errorsD.length === 0, errorsD.slice(0, 3).join(' | '))
    await ctxD.close()
  } finally {
    try { await browser.close() } catch (e) {}
    try { services.closeAll() } catch (e) {}
  }
  const failed = results.filter((r) => !r.ok)
  console.log('\n' + (results.length - failed.length) + '/' + results.length + ' PASS' + (failed.length ? ' | FAIL: ' + failed.map((r) => r.id).join(',') : ''))
  process.exit(failed.length ? 1 : 0)
}

main().catch((err) => {
  console.error('verify failed:', err && err.stack ? err.stack : err)
  try { services.closeAll() } catch (e) {}
  process.exit(1)
})
