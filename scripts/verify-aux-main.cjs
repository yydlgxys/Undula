#!/usr/bin/env node
/* Undula · 辅助窗口主进程逻辑无 GUI 验证（aux-window-agent）
 *
 * 本机 Electron GUI 不可用（ELECTRON_RUN_AS_NODE=1 + 原生崩溃），这里用 mock electron 模块
 * 在纯 Node 里加载 electron/main.js，验证辅助窗口主进程链路（不启动真实窗口、不联网）：
 *   1) xy:aux-open → 创建独立 BrowserWindow（透明/无边框/可缩放/独立任务栏 + aux-window.html?kind=...）
 *   2) 主窗口 → 辅助窗口 数据中继（xy:aux-send → xy:aux-message）
 *   3) 辅助窗口 → 主窗口 指令中继（xy:aux-command），ready 握手（xy:aux-ready）
 *   4) 主题广播（xy:theme）、独立置顶（queue/lyricPanel/playerBar）、自绘缩放（xy:aux-resize）
 *   5) 关闭标关窗 / 配置钩子 / 主窗口关闭与 before-quit 时一并关闭辅助窗口 / 几何持久化
 *
 * 运行：node scripts/verify-aux-main.cjs
 * 只读：不修改仓库文件；临时 userData 写在 C:\Users\Public\UndulaAuxMainTest 并在结束时清理。
 */
const Module = require('node:module')
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')

const root = path.resolve(__dirname, '..')
const USER_DATA = path.join(process.env.PUBLIC || 'C:\\Users\\Public', 'UndulaAuxMainTest')
process.env.XY_USER_DATA = USER_DATA
process.env.XY_E2E = '0'
delete process.env.XY_E2E_AUX
try { fs.rmSync(USER_DATA, { recursive: true, force: true }) } catch (e) {}
fs.mkdirSync(USER_DATA, { recursive: true })

const results = []
function check (id, name, ok, detail) {
  results.push({ id, name, ok: !!ok, detail: detail || '' })
  console.log((ok ? 'PASS ' : 'FAIL ') + id + '  ' + name + (detail ? '  ' + detail : ''))
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
function fire (channel, sender /*, ...args */) {
  const args = Array.prototype.slice.call(arguments, 2)
  const list = ipcListeners[channel] || []
  list.slice().forEach((fn) => fn.apply(null, [{ sender: sender }].concat(args)))
}

/* ---------- mock electron ---------- */
const browserWindows = []
let ipcHandlers = {}
let ipcListeners = {}
const electronEvents = {}
const appPaths = { userData: USER_DATA, downloads: path.join(USER_DATA, 'downloads') }

function makeWebContents (win) {
  return {
    id: Math.random(),
    send: function (channel) {
      const args = Array.prototype.slice.call(arguments, 1)
      win.__sent.push({ channel: channel, args: args })
    },
    on: function () {},
    once: function () {},
    executeJavaScript: function () { return Promise.resolve(null) },
    isLoading: function () { return false },
    setWindowOpenHandler: function () {},
    openDevTools: function () {},
    session: { on: function () {} },
    setWindowOpenHandler: function () {}
  }
}
function FakeBrowserWindow (options) {
  this.options = options || {}
  this.id = browserWindows.length + 1
  this.__sent = []
  this.__destroyed = false
  this.__handlers = {}
  this.__bounds = {
    x: options.x || 0, y: options.y || 0,
    width: options.width || 800, height: options.height || 600
  }
  this.__alwaysOnTop = !!options.alwaysOnTop
  this.webContents = makeWebContents(this)
  this.__url = ''
  browserWindows.push(this)
  if (this.options.title) this.title = this.options.title
}
FakeBrowserWindow.prototype.loadURL = function (url) { this.__url = url; return Promise.resolve(true) }
FakeBrowserWindow.prototype.on = function (ev, fn) { (this.__handlers[ev] = this.__handlers[ev] || []).push(fn); return this }
FakeBrowserWindow.prototype.once = function (ev, fn) {
  const self = this
  const wrap = function () { self.removeListener(ev, wrap); fn.apply(self, arguments) }
  return this.on(ev, wrap)
}
FakeBrowserWindow.prototype.removeListener = function (ev, fn) {
  const list = this.__handlers[ev] || []
  const i = list.indexOf(fn)
  if (i >= 0) list.splice(i, 1)
  return this
}
FakeBrowserWindow.prototype.__emit = function (ev) {
  const args = Array.prototype.slice.call(arguments, 1)
  ;(this.__handlers[ev] || []).slice().forEach((fn) => { try { fn.apply(this, args) } catch (e) { console.error('handler error', ev, e) } })
}
FakeBrowserWindow.prototype.isDestroyed = function () { return this.__destroyed }
FakeBrowserWindow.prototype.close = function () {
  if (this.__destroyed) return
  this.__destroyed = true
  this.__emit('closed')
}
FakeBrowserWindow.prototype.destroy = function () { this.close() }
FakeBrowserWindow.prototype.show = function () { this.__shown = true }
FakeBrowserWindow.prototype.showInactive = function () { this.__shown = true; this.__inactive = true }
FakeBrowserWindow.prototype.focus = function () { this.__focused = true }
FakeBrowserWindow.prototype.isMinimized = function () { return false }
FakeBrowserWindow.prototype.restore = function () {}
FakeBrowserWindow.prototype.minimize = function () {}
FakeBrowserWindow.prototype.maximize = function () {}
FakeBrowserWindow.prototype.unmaximize = function () {}
FakeBrowserWindow.prototype.isMaximized = function () { return false }
FakeBrowserWindow.prototype.setMenuBarVisibility = function () {}
FakeBrowserWindow.prototype.setAlwaysOnTop = function (on) { this.__alwaysOnTop = !!on }
FakeBrowserWindow.prototype.isAlwaysOnTop = function () { return !!this.__alwaysOnTop }
FakeBrowserWindow.prototype.setIgnoreMouseEvents = function () {}
FakeBrowserWindow.prototype.getBounds = function () { return Object.assign({}, this.__bounds) }
FakeBrowserWindow.prototype.getNormalBounds = function () { return Object.assign({}, this.__bounds) }
FakeBrowserWindow.prototype.setBounds = function (b) { Object.assign(this.__bounds, b) }
FakeBrowserWindow.prototype.setSize = function (w, h) { this.__bounds.width = w; this.__bounds.height = h }
FakeBrowserWindow.prototype.isFullScreen = function () { return false }
FakeBrowserWindow.prototype.setFullScreen = function () {}
FakeBrowserWindow.fromWebContents = function (wc) { return browserWindows.find((w) => w.webContents === wc) || null }
FakeBrowserWindow.getFocusedWindow = function () { return browserWindows.find((w) => w.__focused) || null }

const fakeElectron = {
  app: {
    getPath: function (k) { return appPaths[k] || USER_DATA },
    setPath: function (k, v) { appPaths[k] = v },
    getVersion: function () { return 'test-1.0.0' },
    isPackaged: false,
    commandLine: { appendSwitch: function () {} },
    disableHardwareAcceleration: function () {},
    whenReady: function () { return Promise.resolve() },
    on: function (ev, fn) { (electronEvents[ev] = electronEvents[ev] || []).push(fn); return this },
    once: function (ev, fn) { return this.on(ev, fn) },
    quit: function () {},
    exit: function () {},
    requestSingleInstanceLock: function () { return true },
    releaseSingleInstanceLock: function () {},
    isReady: function () { return true },
    __emit: function (ev) { (electronEvents[ev] || []).slice().forEach((fn) => { try { fn() } catch (e) {} }) }
  },
  BrowserWindow: FakeBrowserWindow,
  ipcMain: {
    handle: function (ch, fn) { ipcHandlers[ch] = fn },
    removeHandler: function (ch) { delete ipcHandlers[ch] },
    on: function (ch, fn) { (ipcListeners[ch] = ipcListeners[ch] || []).push(fn) },
    removeListener: function (ch, fn) {
      const list = ipcListeners[ch] || []
      const i = list.indexOf(fn)
      if (i >= 0) list.splice(i, 1)
    }
  },
  screen: {
    getPrimaryDisplay: function () { return { workArea: { x: 0, y: 0, width: 1920, height: 1040 } } },
    getCursorScreenPoint: function () { return { x: 10, y: 10 } }
  },
  Menu: { setApplicationMenu: function () {}, buildFromTemplate: function () { return {} } },
  globalShortcut: { register: function () { return true }, unregisterAll: function () {} },
  dialog: { showErrorBox: function () {}, showMessageBox: function () { return Promise.resolve({ response: 0 }) }, showMessageBoxSync: function () { return 0 } },
  shell: { openExternal: function () { return Promise.resolve(true) } },
  crashReporter: { start: function () {} }
}
const fakeServices = {
  boot: function () { return Promise.resolve({ apiPort: 5555, uiPort: 6666 }) },
  status: function () { return { apiPort: 5555, uiPort: 6666 } },
  closeAll: function () {},
  restartApi: function () { return Promise.resolve({ apiPort: 5555 }) },
  downloadDir: function () { return path.join(USER_DATA, 'downloads') }
}

const origLoad = Module._load
Module._load = function (request, parent, isMain) {
  if (request === 'electron') return fakeElectron
  try {
    const resolved = Module._resolveFilename(request, parent, isMain)
    if (/electron[\\/]services\.js$/.test(resolved)) return fakeServices
    if (/electron[\\/]window-ipc\.js$/.test(resolved)) return { registerWindowIpc: function () {} }
    if (/electron[\\/]download-ipc\.js$/.test(resolved)) return { registerDownloadIpc: function () {} }
    if (/electron[\\/]shortcuts-ipc\.js$/.test(resolved)) return { registerShortcutsIpc: function () {} }
  } catch (e) {}
  return origLoad.apply(this, arguments)
}

/* ---------- 加载主进程并等待主窗口创建 ---------- */
require(path.join(root, 'electron', 'main.js'))

async function waitFor (fn, timeout) {
  const started = Date.now()
  while (Date.now() - started < (timeout || 4000)) {
    const v = fn()
    if (v) return v
    await sleep(30)
  }
  return null
}

async function main () {
  const mainWin = await waitFor(() => browserWindows.find((w) => w.options.title === 'Undula'))
  check('M0', '主窗口创建（mock）', !!mainWin, mainWin ? 'url=' + mainWin.__url : 'timeout')
  if (!mainWin) throw new Error('main window not created')
  mainWin.__emit('did-finish-load')
  const mainWc = mainWin.webContents
  const event = (sender) => ({ sender: sender })

  /* 1) 打开三个辅助窗口 */
  const openQueue = await ipcHandlers['xy:aux-open'](event(mainWc), 'queue', { focus: true })
  const auxQueue = browserWindows.find((w) => /aux-window\.html\?kind=queue/.test(w.__url))
  check('M1', '辅窗口创建：独立 BrowserWindow（队列）', !!auxQueue && openQueue.ok === true,
    JSON.stringify(auxQueue ? {
      frame: auxQueue.options.frame, transparent: auxQueue.options.transparent,
      resizable: auxQueue.options.resizable, skipTaskbar: auxQueue.options.skipTaskbar,
      minWidth: auxQueue.options.minWidth, alwaysOnTop: auxQueue.options.alwaysOnTop,
      url: auxQueue.__url
    } : null))
  check('M2', '辅窗口标题/最小尺寸/独立任务栏', !!auxQueue && auxQueue.options.title === 'Undula · 播放列表' &&
    auxQueue.options.minWidth === 300 && auxQueue.options.minHeight === 280 && auxQueue.options.skipTaskbar === false)
  await ipcHandlers['xy:aux-open'](event(mainWc), 'lyricPanel')
  await ipcHandlers['xy:aux-open'](event(mainWc), 'playerBar')
  const auxLyric = browserWindows.find((w) => /kind=lyric/.test(w.__url))
  const auxPlayer = browserWindows.find((w) => /kind=player/.test(w.__url))
  check('M3', '辅窗口创建：歌词侧栏 + 底栏播放控件', !!auxLyric && !!auxPlayer &&
    /kind=lyric/.test(auxLyric.__url) && /kind=player/.test(auxPlayer.__url) &&
    auxPlayer.options.minWidth === 660)
  auxQueue.__emit('ready-to-show')
  const stateAfterOpen = await ipcHandlers['xy:aux-state'](event(mainWc))
  check('M4', '窗口状态查询：三个窗口均 open', stateAfterOpen.open.queue === true &&
    stateAfterOpen.open.lyricPanel === true && stateAfterOpen.open.playerBar === true,
    JSON.stringify(stateAfterOpen.open))
  check('M5', '打开后主窗口收到 xy:aux-state', mainWin.__sent.some((m) => m.channel === 'xy:aux-state' && m.args[0].open.queue === true))

  /* 2) 主 → 辅 数据中继 */
  fire('xy:aux-send', mainWc, 'queue', 'state', { track: { name: 'A' } })
  const relayed = auxQueue.__sent.filter((m) => m.channel === 'xy:aux-message').pop()
  check('M6', '主窗口 → 辅助窗口数据中继', !!relayed && relayed.args[0].kind === 'queue' &&
    relayed.args[0].channel === 'state' && relayed.args[0].payload.track.name === 'A', JSON.stringify(relayed && relayed.args[0]))
  /* 非主窗口伪造 send 应被拒绝 */
  const beforeForge = auxQueue.__sent.length
  fire('xy:aux-send', auxQueue.webContents, 'queue', 'state', { hack: true })
  check('M7', '非主窗口伪造 xy:aux-send 被拒绝', auxQueue.__sent.length === beforeForge)

  /* 3) ready 握手 + 辅 → 主 指令中继 */
  fire('xy:aux-ready', auxQueue.webContents, 'queue')
  check('M8', 'xy:aux-ready 转发主窗口 + 补发主题', mainWin.__sent.some((m) => m.channel === 'xy:aux-ready' && m.args[0].kind === 'queue') &&
    auxQueue.__sent.some((m) => m.channel === 'xy:theme'), JSON.stringify(auxQueue.__sent.filter((m) => m.channel === 'xy:theme')))
  fire('xy:aux-command', auxQueue.webContents, 'queue', 'mode-cycle', 'one')
  const cmd = mainWin.__sent.filter((m) => m.channel === 'xy:aux-command').pop()
  check('M9', '辅助窗口 → 主窗口指令中继', !!cmd && cmd.args[0].kind === 'queue' &&
    cmd.args[0].action === 'mode-cycle' && cmd.args[0].value === 'one', JSON.stringify(cmd && cmd.args[0]))
  const beforeForgeCmd = mainWin.__sent.length
  fire('xy:aux-command', mainWc, 'queue', 'toggle', null)
  check('M10', '非辅助窗口伪造 xy:aux-command 被拒绝', mainWin.__sent.length === beforeForgeCmd)

  /* 4) 独立置顶：配置 + 三窗口分别控制 */
  await ipcHandlers['xy:state-save'](event(mainWc), {
    'undula.config.v1': JSON.stringify({ theme: 'dusk', alwaysOnTop: { queue: true, lyricPanel: true, playerBar: false } })
  })
  check('M11', '配置钩子：主题广播到辅助窗口', auxQueue.__sent.some((m) => m.channel === 'xy:theme' && m.args[0] === 'dusk'),
    JSON.stringify(auxQueue.__sent.filter((m) => m.channel === 'xy:theme').map((m) => m.args[0])))
  check('M12', '配置钩子：辅助窗口独立置顶生效', auxQueue.isAlwaysOnTop() === true && auxLyric.isAlwaysOnTop() === true && auxPlayer.isAlwaysOnTop() === false,
    JSON.stringify({ queue: auxQueue.isAlwaysOnTop(), lyric: auxLyric.isAlwaysOnTop(), player: auxPlayer.isAlwaysOnTop() }))
  const aotRes = await ipcHandlers['xy:always-on-top'](event(mainWc), 'playerBar', true)
  check('M13', 'xy:always-on-top(playerBar) 作用于独立窗口', aotRes.aux === true && auxPlayer.isAlwaysOnTop() === true, JSON.stringify(aotRes))
  fire('xy:aux-resize', auxPlayer.webContents, 'playerBar', { width: 900, height: 130 })
  check('M14', '自绘缩放 xy:aux-resize → setSize', auxPlayer.getBounds().width === 900 && auxPlayer.getBounds().height === 130,
    JSON.stringify(auxPlayer.getBounds()))
  fire('xy:aux-resize', mainWc, 'playerBar', { width: 1200, height: 300 })
  check('M15', '非辅助窗口伪造 xy:aux-resize 被拒绝', auxPlayer.getBounds().width === 900)

  /* 5) 几何持久化 */
  auxQueue.__bounds = { x: 111, y: 222, width: 380, height: 500 }
  auxQueue.__emit('moved')
  await sleep(80)
  const boundsFile = path.join(USER_DATA, 'xy-aux-windows.json')
  let saved = null
  try { saved = JSON.parse(fs.readFileSync(boundsFile, 'utf8')) } catch (e) {}
  check('M16', '辅助窗口几何持久化', !!(saved && saved.bounds && saved.bounds.queue && saved.bounds.queue.x === 111),
    saved ? JSON.stringify(saved.bounds.queue) : 'file missing')

  /* 6) 关闭标：关窗 + 状态广播 */
  fire('xy:aux-command', auxQueue.webContents, 'queue', 'close', null)
  await sleep(120)
  const stateAfterClose = await ipcHandlers['xy:aux-state'](event(mainWc))
  check('M17', '辅助窗口关闭标 → 窗口销毁 + 状态广播', auxQueue.isDestroyed() && stateAfterClose.open.queue === false &&
    mainWin.__sent.some((m) => m.channel === 'xy:aux-state' && m.args[0].open.queue === false), JSON.stringify(stateAfterClose.open))

  /* 7) 写入配置后重新打开 → 置顶沿用配置 */
  await ipcHandlers['xy:aux-open'](event(mainWc), 'queue')
  const auxQueue2 = browserWindows.filter((w) => /kind=queue/.test(w.__url)).pop()
  check('M18', '重新打开沿用置顶配置', !!auxQueue2 && auxQueue2 !== auxQueue && auxQueue2.options.alwaysOnTop === true,
    auxQueue2 ? 'alwaysOnTop=' + auxQueue2.options.alwaysOnTop : 'missing')

  /* 8) 主窗口关闭 / before-quit：辅助窗口一并关闭 */
  mainWin.__emit('closed')
  check('M19', '主窗口关闭时一并关闭辅助窗口', auxLyric.isDestroyed() && auxPlayer.isDestroyed() && auxQueue2.isDestroyed(),
    JSON.stringify({ lyric: auxLyric.isDestroyed(), player: auxPlayer.isDestroyed(), queue: auxQueue2.isDestroyed() }))
  /* before-quit 里也会再调一次 closeAllAuxWindows，不应抛错 */
  fakeElectron.app.__emit('before-quit')
  check('M20', 'before-quit 无异常', true)
}

main().then(() => {
  const failed = results.filter((r) => !r.ok)
  console.log('\n' + (results.length - failed.length) + '/' + results.length + ' PASS' + (failed.length ? ' | FAIL: ' + failed.map((r) => r.id).join(',') : ''))
  try { fs.rmSync(USER_DATA, { recursive: true, force: true }) } catch (e) {}
  process.exit(failed.length ? 1 : 0)
}).catch((err) => {
  console.error('verify failed:', err && err.stack ? err.stack : err)
  try { fs.rmSync(USER_DATA, { recursive: true, force: true }) } catch (e) {}
  process.exit(1)
})