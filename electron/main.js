/* Undula · Electron 主进程 */
const { app, BrowserWindow, shell, Menu, dialog, ipcMain, globalShortcut, screen, crashReporter } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
const services = require('./services.js')
const { registerWindowIpc } = require('./window-ipc')

/* ---------- 控制台管道保护 ----------
 * 打包后没有控制台，或从「已关闭 stdout 的父进程」启动时，任何 console.* 写入都会抛 EPIPE，
 * 冒泡成 uncaughtException 弹「运行错误」框。这里直接吞掉管道错误，日志只写文件。 */
try {
  process.stdout.on('error', (e) => { if (e && e.code === 'EPIPE') return })
  process.stderr.on('error', () => {})
} catch (err) {}
;['log', 'info', 'warn', 'error', 'debug'].forEach((k) => {
  const orig = console[k]
  console[k] = function () {
    try { return orig.apply(console, arguments) } catch (err) { return undefined }
  }
})

/* ---------- 运行日志与崩溃保护（打包后偶发退出的排查入口） ---------- */
function logFile () {
  try { return path.join(app.getPath('userData'), 'undula-main.log') } catch (err) { return '' }
}
function applyCompatClass (win) {
  if (!win || win.isDestroyed()) return
  if (!safeMode) return
  try { win.webContents.executeJavaScript("document.addEventListener('DOMContentLoaded',function(){document.body.classList.add('compat')});if(document.body)document.body.classList.add('compat');", true).catch(function () {}) } catch (err) {}
}
function logHint () {
  return '%APPDATA%\\Undula\\undula-main.log'
}
/* 日志隐私：绝不写入用户名、主目录/安装/文件路径、主机名、屏幕坐标等本机细节 */
function sanitizeLog (msg) {
  var out = String(msg == null ? '' : msg)
  try {
    var reps = [
      [os.homedir(), '<home>'],
      [process.env.USERPROFILE, '<home>'],
      [process.env.APPDATA, '<appdata>'],
      [process.env.LOCALAPPDATA, '<localappdata>'],
      [process.env.TEMP, '<temp>'],
      [process.env.TMP, '<temp>'],
      [process.env.USERNAME, '<user>'],
      [process.env.USERDOMAIN, '<domain>'],
      [process.env.COMPUTERNAME, '<host>'],
      [os.hostname(), '<host>'],
      [process.execPath, '<exe>'],
      [path.join(__dirname, '..'), '<app>']
    ]
    reps.forEach(function (pair) {
      if (!pair[0]) return
      out = out.split(String(pair[0])).join(pair[1])
    })
  } catch (err) {}
  out = out.replace(/[A-Za-z]:\\Users\\[^\\\s"'<>]+/gi, 'C:\\Users\\<user>')
  out = out.replace(/[A-Za-z]:\\[^\r\n"'<>]*?\\Undula(?:Data|App\d*)[^\r\n"'<>]*/gi, '<undula-data>')
  out = out.replace(/[A-Za-z]:\\[^\r\n"'<>]*?\.asar[^\r\n"'<>]*/gi, '<app-asar>')
  out = out.replace(/[A-Za-z]:\\[^\r\n"'<>]{2,}/g, '<path>')
  out = out.replace(/\\\\[^\r\n"'<>]{2,}/g, '<unc-path>')
  return out
}
function mainLog (msg) {
  var line = '[' + new Date().toISOString() + '] ' + sanitizeLog(msg) + '\n'
  var file = logFile()
  if (file) { try { fs.appendFileSync(file, line); } catch (err) {} }
}
function diagLog (msg) {
  if (process.env.XY_E2E === '1' || process.argv.indexOf('--dev') >= 0) mainLog(msg)
}
/* ---------- 路径与稳定性：避免中文用户名/安装路径引发的 Chromium 子进程崩溃 ---------- */
/* 测试/多实例隔离：XY_USER_DATA 优先于单实例锁与中文路径兜底（须在 requestSingleInstanceLock 之前） */
try { if (process.env.XY_USER_DATA) app.setPath('userData', path.resolve(process.env.XY_USER_DATA)) } catch (err) {}
try {
  var userDataNow = app.getPath('userData')
  if (/[^\x00-\x7F]/.test(userDataNow)) {
    var asciiBase = process.env.PUBLIC || 'C:\\Users\\Public'
    var asciiData = path.join(asciiBase, 'UndulaData')
    try { fs.mkdirSync(asciiData, { recursive: true }) } catch (err) {}
    app.setPath('userData', asciiData)
  }
} catch (err) {}
/* 音频 / 网络服务在部分 Windows 安全软件/驱动环境下会崩溃：优先进程内处理，降低随机闪退 */
try { app.commandLine.appendSwitch('disable-features', 'AudioServiceOutOfProcess,NetworkServiceSandbox') } catch (err) {}

/* ---------- 官方单实例锁 + Chromium 原生日志 ---------- */
var instanceLocked = true
var secondInstancePending = false
try { instanceLocked = app.requestSingleInstanceLock() } catch (err) { instanceLocked = true }
if (!instanceLocked) { try { app.quit() } catch (err) {} }
else {
  app.on('second-instance', () => {
    diagLog('second instance requested')
    if (win && !win.isDestroyed()) {
      try { if (win.isMinimized()) win.restore(); win.show(); win.focus() } catch (err) {}
    } else { secondInstancePending = true }
  })
}
process.on('exit', (code) => { try { mainLog('exit code=' + code) } catch (err) {} })

try { crashReporter.start({ productName: 'Undula', companyName: 'Undula', submitURL: '', uploadToServer: false, compress: false }) } catch (err) {}

/* ---------- 连续闪退检测与兼容模式 ----------
 * Electron/Chromium 在部分路径/显卡/缓存环境下会原生崩溃（进程直接消失，JS 无法捕获）。
 * 这里记录异常退出次数：连续两次在启动后 90 秒内异常退出，就自动关闭硬件加速与 GPU 缓存重试。 */
var crashState = { cleanExit: true, lastStartAt: 0, consecutiveCrashes: 0, safeMode: false, pathWarned: false }
function crashStateFile () {
  try { return path.join(app.getPath('userData'), 'undula-crash-state.json') } catch (err) { return path.join(os.tmpdir(), 'undula-crash-state.json') }
}
function readCrashState () {
  try { var o = JSON.parse(fs.readFileSync(crashStateFile(), 'utf8')); if (o && typeof o === 'object') crashState = Object.assign(crashState, o) } catch (err) {}
}
function writeCrashState (patch) {
  if (patch) Object.assign(crashState, patch)
  try { fs.writeFileSync(crashStateFile(), JSON.stringify(crashState), 'utf8') } catch (err) {}
}
readCrashState()
var crashNow = Date.now()
var prevCrashUnclean = crashState.cleanExit === false
var consecutiveCrash = prevCrashUnclean ? (Number(crashState.consecutiveCrashes) || 0) + 1 : 0
var safeMode = !!crashState.safeMode || consecutiveCrash >= 1
writeCrashState({ cleanExit: false, lastStartAt: crashNow, consecutiveCrashes: consecutiveCrash, safeMode: safeMode })
if (safeMode) {
  try { app.disableHardwareAcceleration() } catch (err) {}
  try { app.commandLine.appendSwitch('disable-gpu') } catch (err) {}
  try { app.commandLine.appendSwitch('disable-gpu-compositing') } catch (err) {}
  try { app.commandLine.appendSwitch('disable-gpu-shader-disk-cache') } catch (err) {}
}

/* 判断「程序所在目录」是否包含中文等非 ASCII 字符（用户主目录本身的中文用户名不算） */
function riskyInstallPath () {
  if (process.platform !== 'win32' || !app.isPackaged) return null
  var dir = path.dirname(process.execPath)
  var home = process.env.USERPROFILE || ''
  var rel = (home && dir.toLowerCase().indexOf(home.toLowerCase()) === 0) ? dir.slice(home.length) : dir
  if (/[^\x20-\x7E]/.test(rel)) return dir
  return null
}

process.on('uncaughtException', (err) => {
  mainLog('uncaughtException: ' + (err && err.stack ? err.stack : err))
  // 管道/控制台这类非致命错误不弹窗，避免打断播放
  const code = err && (err.code || (err.syscall && 'EPIPE'))
  if (code === 'EPIPE' || code === 'ERR_STREAM_DESTROYED' || code === 'EIO') return
  try { dialog.showErrorBox('Undula 运行错误', String(err && err.message ? err.message : err)) } catch (e) {}
})
process.on('unhandledRejection', (reason) => { mainLog('unhandledRejection: ' + (reason && reason.stack ? reason.stack : reason)) })

/* ---------- 本机状态持久化（登录 Cookie / 配置 / 队列等） ----------
 * 页面 localStorage 与主进程文件双写：固定端口时由 localStorage 生效，
 * 端口变化或清理缓存时由文件恢复，保证登录态不会因重启丢失。 */
const STORAGE_KEYS = [
  'undula.session.v1', 'undula.config.v1', 'undula.queue.v1', 'undula.likes.v1',
  'undula.play.history.v1', 'undula.search.history.v1',
  'undula.history.plays.v1', 'undula.history.searches.v1',
  /* v3：多账号 / 下载 / 子窗口浮窗几何（win-agent） */
  'undula.accounts.v1', 'undula.accounts.current',
  'undula.downloads.v1', 'undula.download.progress.v1', 'undula.pins.v1'
]
let stateCache = null
let stateTimer = null

function stateFile () {
  return path.join(app.getPath('userData'), 'xy-state.json')
}

function readState () {
  if (stateCache) return stateCache
  stateCache = {}
  try {
    const raw = fs.readFileSync(stateFile(), 'utf8')
    const obj = JSON.parse(raw)
    if (obj && typeof obj === 'object') stateCache = obj
  } catch (err) {}
  return stateCache
}

function flushState () {
  if (!stateCache) return
  try {
    fs.mkdirSync(path.dirname(stateFile()), { recursive: true })
    fs.writeFileSync(stateFile(), JSON.stringify(stateCache), 'utf8')
  } catch (err) {}
}

function saveState (patch) {
  if (!patch || typeof patch !== 'object') return false
  const cache = readState()
  Object.keys(patch).forEach((key) => {
    if (STORAGE_KEYS.indexOf(key) < 0) return
    if (patch[key] == null) delete cache[key]
    else cache[key] = String(patch[key])
  })
  clearTimeout(stateTimer)
  stateTimer = setTimeout(flushState, 400)
  return true
}

/* 测试/多实例调试：允许用独立 userData 目录启动，避免与已运行实例共用单实例锁 */
if (process.env.XY_USER_DATA) {
  try { app.setPath('userData', path.resolve(process.env.XY_USER_DATA)) } catch (err) {}
}

const isDev = !app.isPackaged || process.argv.includes('--dev')
let win = null
let pendingDownloadName = ''

function broadcastStatus () {
  if (win && !win.isDestroyed()) {
    win.webContents.send('xy:status', services.status())
  }
}

/* ---------- 桌面歌词窗口（无边框 / 透明 / 置顶 / 可锁定鼠标穿透） ---------- */
let lyricWin = null
let lyricData = null
let lastLyricLoadError = ''
const lyricMeta = { locked: false, bounds: null, alwaysOnTop: true }

/* ---------- 主题 / 置顶（配置以主进程状态缓存为准，页面与桌面歌词共用） ---------- */
const THEME_ALIAS = { night: 'tide', day: 'dawn', jade: 'abyss', rouge: 'dusk', mountain: 'aurora' }
let lastTheme = ''
function normalizeThemeId (id) {
  const key = String(id || '').trim()
  if (THEME_ALIAS[key]) return THEME_ALIAS[key]
  return key || 'tide'
}
function readConfigCache () {
  try {
    const raw = (readState() || {})['undula.config.v1']
    const obj = raw ? JSON.parse(String(raw)) : null
    return obj && typeof obj === 'object' ? obj : {}
  } catch (err) { return {} }
}
function currentTheme () {
  const fromCfg = normalizeThemeId(readConfigCache().theme)
  lastTheme = fromCfg
  return lastTheme
}
function currentAlwaysOnTop () {
  const a = readConfigCache().alwaysOnTop
  return a && typeof a === 'object' ? a : {}
}
function applyMainAlwaysOnTop (on) {
  if (!win || win.isDestroyed()) return false
  try { win.setAlwaysOnTop(!!on) } catch (err) { mainLog('main setAlwaysOnTop failed: ' + (err && err.message)) }
  return !!on
}
function applyLyricAlwaysOnTop () {
  if (!lyricWin || lyricWin.isDestroyed()) return false
  const on = lyricMeta.alwaysOnTop !== false
  try { lyricWin.setAlwaysOnTop(on, 'screen-saver') } catch (err) { mainLog('lyric setAlwaysOnTop failed: ' + (err && err.message)) }
  return on
}
function broadcastTheme () {
  const theme = lastTheme || currentTheme()
  if (lyricWin && !lyricWin.isDestroyed()) {
    try { lyricWin.webContents.send('xy:theme', theme) } catch (err) {}
  }
  /* 辅助窗口同样只跟随主窗口主题（无独立配色） */
  AUX_KINDS.forEach((kind) => {
    const w = auxWins[kind]
    if (w && !w.isDestroyed()) { try { w.webContents.send('xy:theme', theme) } catch (err) {} }
  })
  return theme
}
function showMainWindow () {
  if (!win || win.isDestroyed()) return false
  try { if (win.isMinimized()) win.restore() } catch (err) {}
  try { win.show(); win.focus() } catch (err) {}
  return true
}

function lyricStateFile () {
  return path.join(app.getPath('userData'), 'xy-desktop-lyric.json')
}
function readLyricState () {
  try {
    const obj = JSON.parse(fs.readFileSync(lyricStateFile(), 'utf8'))
    if (obj && typeof obj === 'object') {
      if (typeof obj.locked === 'boolean') lyricMeta.locked = obj.locked
      if (typeof obj.alwaysOnTop === 'boolean') lyricMeta.alwaysOnTop = obj.alwaysOnTop
      if (obj.bounds && Number.isFinite(obj.bounds.x)) lyricMeta.bounds = obj.bounds
    }
  } catch (err) {}
}
function writeLyricState () {
  try {
    fs.mkdirSync(path.dirname(lyricStateFile()), { recursive: true })
    fs.writeFileSync(lyricStateFile(), JSON.stringify(lyricMeta), 'utf8')
  } catch (err) {}
}
function defaultLyricBounds () {
  const wa = screen.getPrimaryDisplay().workArea
  const width = Math.min(960, Math.max(560, wa.width - 160))
  const height = 180
  return { width, height, x: Math.round(wa.x + (wa.width - width) / 2), y: wa.y + wa.height - 270 }
}
function lyricState () {
  return {
    open: !!(lyricWin && !lyricWin.isDestroyed()),
    locked: !!lyricMeta.locked,
    alwaysOnTop: lyricMeta.alwaysOnTop !== false
  }
}
function broadcastLyricState () {
  const st = lyricState()
  if (win && !win.isDestroyed()) win.webContents.send('xy:lyric-state', st)
  if (lyricWin && !lyricWin.isDestroyed()) lyricWin.webContents.send('xy:lyric-state', st)
}
/* 锁定态鼠标穿透：整窗 setIgnoreMouseEvents(true,{forward:true})，事件仍转发渲染层；
 * 渲染层 mousemove 命中锁定按钮热区时通过 xy:lyric-hover 临时关闭穿透，离开后恢复。
 * 所有穿透切换都走 setLyricIgnoreMouse()，集中打点 undula-main.log 便于 E2E/排查。 */
let lyricMouseIgnore = false       // 主进程视角当前是否处于鼠标穿透
let lyricHoverRect = null          // 渲染层上报的锁定按钮热区（CSS px，相对窗口内容区）
let lyricHoverAt = 0               // 最近一次热区保活时间；超时未续约则恢复穿透
let lyricHoverPoll = null          // 热区期间游标巡检定时器（兜底渲染层丢失 mouseleave）
const lyricMouseTrace = []         // setIgnoreMouseEvents 调用序列（XY_E2E 自检用）

function traceLyricMouse (ignore, reason) {
  lyricMouseTrace.push({ at: Date.now(), ignore: !!ignore, forward: !!ignore, reason: String(reason || '') })
  if (lyricMouseTrace.length > 80) lyricMouseTrace.shift()
  diagLog('lyric passthrough=' + (ignore ? 'true(forward)' : 'false') + ' reason=' + reason)
}

function stopLyricHoverPoll () {
  if (lyricHoverPoll) { clearInterval(lyricHoverPoll); lyricHoverPoll = null }
  lyricHoverAt = 0
}
/* 热区期间每 200ms 巡检一次真实游标位置：
 * 1) 超过 1.5s 没有渲染层保活（渲染层卡死/失联）→ 恢复穿透；
 * 2) 游标离开歌词窗或离开锁定按钮热区 → 立即恢复穿透。
 * 这是对“穿透态下渲染层收不到 mouseleave”的兜底，避免窗口长时间处于可交互状态挡住点击。 */
function startLyricHoverPoll () {
  if (lyricHoverPoll) return
  lyricHoverPoll = setInterval(() => {
    if (!lyricWin || lyricWin.isDestroyed() || !lyricMeta.locked) { stopLyricHoverPoll(); return }
    if (lyricHoverAt && Date.now() - lyricHoverAt > 1500) {
      stopLyricHoverPoll()
      setLyricIgnoreMouse(true, 'hover-timeout')
      notifyLyricHoverReset()
      return
    }
    let pt = null
    let b = null
    try { pt = screen.getCursorScreenPoint(); b = lyricWin.getBounds() } catch (err) {}
    if (!pt || !b) return
    const insideWindow = pt.x >= b.x && pt.x <= b.x + b.width && pt.y >= b.y && pt.y <= b.y + b.height
    if (!insideWindow) {
      stopLyricHoverPoll()
      setLyricIgnoreMouse(true, 'cursor-left-window')
      notifyLyricHoverReset()
      return
    }
    if (lyricHoverRect) {
      const rx = pt.x - b.x
      const ry = pt.y - b.y
      const pad = 2
      const insideRect = rx >= lyricHoverRect.x - pad && rx <= lyricHoverRect.x + lyricHoverRect.w + pad &&
        ry >= lyricHoverRect.y - pad && ry <= lyricHoverRect.y + lyricHoverRect.h + pad
      if (!insideRect) {
        stopLyricHoverPoll()
        setLyricIgnoreMouse(true, 'cursor-left-hotspot')
        notifyLyricHoverReset()
      }
    }
  }, 200)
  try { if (lyricHoverPoll.unref) lyricHoverPoll.unref() } catch (err) {}
}

function notifyLyricHoverReset () {
  if (!lyricWin || lyricWin.isDestroyed()) return
  try { lyricWin.webContents.send('xy:lyric-hover-reset', '') } catch (err) {}
}

function setLyricIgnoreMouse (ignore, reason) {
  if (!lyricWin || lyricWin.isDestroyed()) return false
  const next = !!ignore
  if (lyricMouseIgnore === next) return true
  lyricMouseIgnore = next
  try {
    if (next) lyricWin.setIgnoreMouseEvents(true, { forward: true })
    else lyricWin.setIgnoreMouseEvents(false)
  } catch (err) {
    mainLog('lyric setIgnoreMouseEvents failed: ' + (err && err.stack ? err.stack : err))
  }
  traceLyricMouse(next, reason)
  return true
}

function applyLyricLock (reason) {
  if (!lyricWin || lyricWin.isDestroyed()) return
  stopLyricHoverPoll()
  try { lyricWin.setFocusable(true) } catch (err) {}
  if (lyricMeta.locked) {
    // 锁定：默认整窗穿透；热区交互由渲染层 mousemove 通知后临时关闭
    setLyricIgnoreMouse(true, reason || 'lock')
  } else {
    setLyricIgnoreMouse(false, reason || 'unlock')
  }
}
function closeLyricWindow () {
  const w = lyricWin
  lyricWin = null
  stopLyricHoverPoll()
  lyricMouseIgnore = false
  if (w && !w.isDestroyed()) { try { w.close() } catch (err) {} }
  broadcastLyricState()
}
function ensureLyricWindow () {
  if (lyricWin && !lyricWin.isDestroyed()) {
    if (lyricWin.isMinimized()) lyricWin.restore()
    lyricWin.show()
    return lyricWin
  }
  const uiPort = services.status().uiPort
  if (!uiPort) return null
  stopLyricHoverPoll()
  lyricMouseIgnore = false
  const b = lyricMeta.bounds || defaultLyricBounds()
  lyricWin = new BrowserWindow({
    x: b.x, y: b.y, width: b.width, height: b.height,
    minWidth: 520, minHeight: 120,
    frame: false, transparent: true, resizable: true, skipTaskbar: true,
    alwaysOnTop: lyricMeta.alwaysOnTop !== false, hasShadow: false, show: false, backgroundColor: '#00000000',
    title: 'Undula · 桌面歌词',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false
    }
  })
  applyLyricAlwaysOnTop()
  lyricWin.loadURL('http://127.0.0.1:' + uiPort + '/desktop-lyric.html')
  lyricWin.webContents.on('did-fail-load', (e, code, desc, url) => {
    lastLyricLoadError = code + ' ' + desc + ' ' + url
    mainLog('lyric page load failed: ' + lastLyricLoadError)
  })
  lyricWin.webContents.on('console-message', (e, level, msg) => { if (level >= 2) mainLog('lyric console: ' + msg) })
  lyricWin.once('ready-to-show', () => {
    if (!lyricWin || lyricWin.isDestroyed()) return
    lyricWin.show()
    if (lyricData) lyricWin.webContents.send('xy:lyric-data', lyricData)
    lyricWin.webContents.send('xy:lyric-state', lyricState())
    /* 桌面歌词只跟随主窗口主题：窗口就绪即推一次当前主题（页面也会读 localStorage 兜底） */
    try { lyricWin.webContents.send('xy:theme', currentTheme()) } catch (err) {}
    broadcastLyricState()
  })
  const saveBounds = () => {
    if (!lyricWin || lyricWin.isDestroyed()) return
    const bounds = lyricWin.getBounds()
    lyricMeta.bounds = { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height }
    writeLyricState()
  }
  lyricWin.on('moved', saveBounds)
  lyricWin.on('resized', saveBounds)
  lyricWin.on('closed', () => {
    lyricWin = null
    stopLyricHoverPoll()
    lyricMouseIgnore = false
    broadcastLyricState()
  })
  applyLyricLock('window-created')
  return lyricWin
}
function toggleLyricWindow () {
  if (lyricWin && !lyricWin.isDestroyed()) closeLyricWindow()
  else ensureLyricWindow()
  return lyricState()
}
function toggleLyricLock () {
  lyricMeta.locked = !lyricMeta.locked
  writeLyricState()
  applyLyricLock()
  broadcastLyricState()
  return lyricState()
}

/* ---------- 辅助窗口（播放列表 / 歌词侧栏 / 底栏播放控件）----------
 * 图钉分离在 Electron 下走这里：创建真正的独立 BrowserWindow（透明 / 无边框 / 可缩放 / 可置顶），
 * 页面 web/aux-window.html?kind=... 只渲染对应组件；音频仍只在主窗口播放，辅助窗口不发声音。
 * 与桌面歌词一致：主题跟随主窗口；窗口几何单独持久化；关闭即销毁 webContents，不常驻内存。 */
const AUX_KINDS = ['queue', 'lyricPanel', 'playerBar']
const AUX_DEF = {
  queue: {
    title: 'Undula · 播放列表', page: 'aux-window.html?kind=queue', aotKey: 'queue',
    width: 376, height: 520, minWidth: 300, minHeight: 280
  },
  lyricPanel: {
    title: 'Undula · 歌词侧栏', page: 'aux-window.html?kind=lyric', aotKey: 'lyricPanel',
    width: 404, height: 580, minWidth: 320, minHeight: 320
  },
  playerBar: {
    title: 'Undula · 底栏播放控件', page: 'aux-window.html?kind=player', aotKey: 'playerBar',
    width: 920, height: 124, minWidth: 660, minHeight: 104
  }
}
const auxWins = { queue: null, lyricPanel: null, playerBar: null }
const auxAotOverride = {}
let auxBoundsCache = null
let lastAuxLoadError = ''

function normalizeAuxKind (kind) {
  const key = String(kind || '')
  if (key === 'lyric' || key === 'lyricPanel') return 'lyricPanel'
  if (key === 'player' || key === 'playerBar') return 'playerBar'
  if (key === 'queue') return 'queue'
  return ''
}
function auxStateFile () {
  try { return path.join(app.getPath('userData'), 'xy-aux-windows.json') } catch (err) { return path.join(os.tmpdir(), 'xy-aux-windows.json') }
}
function readAuxBounds () {
  if (auxBoundsCache) return auxBoundsCache
  auxBoundsCache = {}
  try {
    const obj = JSON.parse(fs.readFileSync(auxStateFile(), 'utf8'))
    if (obj && typeof obj === 'object' && obj.bounds && typeof obj.bounds === 'object') auxBoundsCache = obj.bounds
  } catch (err) {}
  return auxBoundsCache
}
function saveAuxBounds (kind, bounds) {
  if (!kind || !bounds) return
  const all = readAuxBounds()
  all[kind] = { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height }
  try {
    fs.mkdirSync(path.dirname(auxStateFile()), { recursive: true })
    fs.writeFileSync(auxStateFile(), JSON.stringify({ bounds: all }), 'utf8')
  } catch (err) {}
}
function clampAuxBounds (kind, b) {
  const def = AUX_DEF[kind]
  const wa = screen.getPrimaryDisplay().workArea
  const width = Math.max(def.minWidth, Math.min(Math.round(Number(b && b.width) || def.width), wa.width))
  const height = Math.max(def.minHeight, Math.min(Math.round(Number(b && b.height) || def.height), wa.height))
  let x = Number.isFinite(b && b.x) ? Math.round(b.x) : Math.round(wa.x + (wa.width - width) / 2)
  let y = Number.isFinite(b && b.y) ? Math.round(b.y) : Math.round(wa.y + (wa.height - height) / 2)
  x = Math.max(wa.x - 8, Math.min(x, wa.x + wa.width - 120))
  y = Math.max(wa.y - 8, Math.min(y, wa.y + wa.height - 80))
  return { x: x, y: y, width: width, height: height }
}
function defaultAuxBounds (kind) {
  const def = AUX_DEF[kind]
  const saved = readAuxBounds()[kind]
  if (saved && Number.isFinite(saved.x)) return clampAuxBounds(kind, saved)
  let base = null
  try { if (win && !win.isDestroyed()) base = win.getBounds() } catch (err) {}
  if (!base) base = screen.getPrimaryDisplay().workArea
  const width = kind === 'playerBar'
    ? Math.min(def.width, Math.max(def.minWidth, Math.round(base.width * 0.7)))
    : Math.min(def.width, Math.max(def.minWidth, Math.round(base.width * 0.36)))
  const height = def.height
  let x = Math.round(base.x + (base.width - width) / 2)
  let y = Math.round(base.y + 96)
  if (kind === 'playerBar') y = Math.round(base.y + base.height - height - 72)
  else x = Math.round(base.x + base.width - width - 24)
  return clampAuxBounds(kind, { x: x, y: y, width: width, height: height })
}
/* alwaysOnTop 以配置为准；只有渲染层刚通过 IPC 改过值时用 override 抢在状态文件落盘之前生效 */
function auxAotOn (kind) {
  const key = AUX_DEF[kind] ? AUX_DEF[kind].aotKey : kind
  const cfg = readConfigCache()
  const aot = cfg && cfg.alwaysOnTop
  let on = false
  if (aot && typeof aot === 'object' && typeof aot[key] === 'boolean') on = !!aot[key]
  if (typeof auxAotOverride[kind] === 'boolean') on = auxAotOverride[kind]
  return on
}
function applyAuxAlwaysOnTop (kind) {
  const w = auxWins[kind]
  if (!w || w.isDestroyed()) return false
  const on = auxAotOn(kind)
  try { w.setAlwaysOnTop(on) } catch (err) { mainLog('aux setAlwaysOnTop failed (' + kind + '): ' + (err && err.message)) }
  return on
}
function auxStateObj () {
  const out = { open: {}, bounds: {}, alwaysOnTop: {} }
  AUX_KINDS.forEach((kind) => {
    const w = auxWins[kind]
    const alive = !!(w && !w.isDestroyed())
    out.open[kind] = alive
    out.alwaysOnTop[kind] = auxAotOn(kind)
    if (alive) { try { out.bounds[kind] = w.getBounds() } catch (err) {} }
  })
  try { out.uiPort = services.status().uiPort } catch (err) {}
  return out
}
function broadcastAuxState () {
  if (!win || win.isDestroyed()) return
  try { win.webContents.send('xy:aux-state', auxStateObj()) } catch (err) {}
}
function ensureAuxWindow (kind, opts) {
  kind = normalizeAuxKind(kind)
  if (!kind) return null
  opts = opts || {}
  diagLog('aux ensure kind=' + kind)
  const old = auxWins[kind]
  if (old && !old.isDestroyed()) {
    try { if (old.isMinimized()) old.restore() } catch (err) {}
    try { if (opts.focus) { old.show(); old.focus() } else old.showInactive() } catch (err) { try { old.show() } catch (e) {} }
    applyAuxAlwaysOnTop(kind)
    broadcastAuxState()
    return old
  }
  const uiPort = services.status().uiPort
  if (!uiPort) return null
  const def = AUX_DEF[kind]
  const b = defaultAuxBounds(kind)
  const w = new BrowserWindow({
    x: b.x, y: b.y, width: b.width, height: b.height,
    minWidth: def.minWidth, minHeight: def.minHeight,
    frame: false, transparent: true, resizable: true, maximizable: false, fullscreenable: false,
    skipTaskbar: false, alwaysOnTop: auxAotOn(kind), hasShadow: false, show: false,
    backgroundColor: '#00000000', title: def.title,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false
    }
  })
  auxWins[kind] = w
  diagLog('aux create kind=' + kind + ' id=' + w.id)
  try { w.setMenuBarVisibility(false) } catch (err) {}
  applyAuxAlwaysOnTop(kind)
  w.loadURL('http://127.0.0.1:' + uiPort + '/' + def.page)
  w.webContents.on('did-fail-load', (e, code, desc, url) => {
    lastAuxLoadError = kind + ' ' + code + ' ' + desc + ' ' + url
    mainLog('aux page load failed: ' + lastAuxLoadError)
  })
  w.webContents.on('console-message', (e, level, msg) => { if (level >= 2) mainLog('aux console[' + kind + ']: ' + msg) })
  w.once('ready-to-show', () => {
    if (auxWins[kind] !== w || w.isDestroyed()) return
    try {
      if (opts.focus) { w.show(); w.focus() } else w.showInactive()
    } catch (err) { try { w.show() } catch (e) {} }
    try { w.webContents.send('xy:theme', currentTheme()) } catch (err) {}
    broadcastAuxState()
  })
  const saveBounds = () => {
    if (!w || w.isDestroyed()) return
    try { saveAuxBounds(kind, w.getBounds()) } catch (err) {}
  }
  w.on('moved', saveBounds)
  w.on('resized', saveBounds)
  w.on('closed', () => {
    diagLog('aux closed kind=' + kind + ' id=' + w.id)
    if (auxWins[kind] === w) auxWins[kind] = null
    broadcastAuxState()
  })
  broadcastAuxState()
  return w
}
function closeAuxWindow (kind) {
  kind = normalizeAuxKind(kind)
  const w = auxWins[kind]
  if (!w || w.isDestroyed()) {
    if (kind) auxWins[kind] = null
    broadcastAuxState()
    return Promise.resolve(false)
  }
  return new Promise((resolve) => {
    let done = false
    const finish = () => { if (done) return; done = true; resolve(true) }
    w.once('closed', finish)
    try { w.close() } catch (err) { finish() }
    setTimeout(finish, 1500)
    try { if (typeof w.unref === 'function') w.unref() } catch (err) {}
  })
}
function closeAllAuxWindows () {
  AUX_KINDS.forEach((kind) => {
    const w = auxWins[kind]
    auxWins[kind] = null
    if (w && !w.isDestroyed()) { try { w.destroy() } catch (err) {} }
  })
  broadcastAuxState()
}
function focusAuxWindow (kind) {
  kind = normalizeAuxKind(kind)
  if (!kind) return false
  const w = auxWins[kind]
  if (!w || w.isDestroyed()) return false
  try { if (w.isMinimized()) w.restore() } catch (err) {}
  try { w.show(); w.focus() } catch (err) {}
  return true
}
function resizeAuxWindow (kind, size) {
  kind = normalizeAuxKind(kind)
  const w = auxWins[kind]
  if (!kind || !w || w.isDestroyed()) return false
  const def = AUX_DEF[kind]
  const width = Math.max(def.minWidth, Math.min(Math.round(Number(size && size.width) || def.width), 2400))
  const height = Math.max(def.minHeight, Math.min(Math.round(Number(size && size.height) || def.height), 1600))
  try { w.setSize(width, height) } catch (err) { return false }
  return true
}

/* ---------- 启动自检（仅 XY_E2E=1 时启用，用于验证打包后的桌面歌词链路） ---------- */
async function runE2E () {
  const out = process.env.XY_E2E_OUT || path.join(app.getPath('userData'), 'xy-e2e.json')
  const result = { steps: {}, errors: [] }
  try {
    await new Promise((r) => { if (win.webContents.isLoading()) win.webContents.once('did-finish-load', r); else r() })
    await new Promise((r) => setTimeout(r, 1500))
    result.steps.mainDom = await win.webContents.executeJavaScript('({ desk: !!(window.xyDesktop && window.xyDesktop.desktopLyric), btn: !!document.querySelector("#btnDeskLyric"), btnHidden: (document.querySelector("#btnDeskLyric") || {}).hidden, playerAvail: typeof Player !== "undefined" && !!Player.deskLyricAvailable })')
    result.steps.uiPort = services.status().uiPort
    result.steps.lyricHtmlExists = fs.existsSync(path.join(__dirname, '..', 'web', 'desktop-lyric.html'))
    try { ensureLyricWindow() } catch (err) { result.steps.ensureError = String(err && err.stack ? err.stack : err) }
    await new Promise((r) => setTimeout(r, 3000))
    const ok = !!(lyricWin && !lyricWin.isDestroyed())
    result.steps.lyricWindowCreated = ok
    result.steps.lyricLoadError = lastLyricLoadError || ''
    if (ok) {
      result.steps.lyricDom = await lyricWin.webContents.executeJavaScript('({ preload: !!(window.xyDesktop && window.xyDesktop.desktopLyric), app: !!document.querySelector("#app"), line: (document.querySelector("#line") || {}).textContent || "" })')
      lyricWin.webContents.send('xy:lyric-data', { title: 'E2E歌曲', artist: 'E2E歌手', line: '测试桌面歌词第一句', tr: 'translation line', next: '下一句', playing: true, progress: 0.5 })
      await new Promise((r) => setTimeout(r, 600))
      result.steps.lyricAfterSend = await lyricWin.webContents.executeJavaScript('({ line: (document.querySelector("#line") || {}).textContent || "", tr: (document.querySelector("#tr") || {}).textContent || "", meta: (document.querySelector("#meta") || {}).textContent || "" })')
      /* 锁定态鼠标穿透自检：锁定 → 热区(外扩8px)进入/离开 → 热区内真实点击解锁 */
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
      const snapTrace = () => lyricMouseTrace.map((t) => (t.ignore ? 'ignore(true,forward)' : 'interactive(false)') + ':' + t.reason)
      try {
        // 先确保基线为未锁定/未穿透，再清空轨迹，保证序列可判定
        lyricMeta.locked = false
        writeLyricState()
        applyLyricLock('e2e-pre-unlock')
        broadcastLyricState()
        await sleep(350)
        lyricMouseTrace.length = 0
        lyricMeta.locked = true
        writeLyricState()
        applyLyricLock('e2e-lock')
        broadcastLyricState()
        await sleep(700)
        result.steps.lockedUi = await lyricWin.webContents.executeJavaScript('(() => { var chip = document.getElementById("unlockChip"); var cs = getComputedStyle(chip); var r = chip.getBoundingClientRect(); return { display: cs.display, opacity: cs.opacity, title: chip.getAttribute("title") || "", w: r.width, h: r.height } })()')
        result.steps.lockTraceAfterLock = snapTrace()
        // 指针故意落在按钮右缘外 5px（按钮 rect 之外、8px 热区之内）
        result.steps.hoverProbe = await lyricWin.webContents.executeJavaScript('(() => { var chip = document.getElementById("unlockChip"); var r = chip.getBoundingClientRect(); var x = r.right + 5; var y = r.top + r.height / 2; document.dispatchEvent(new MouseEvent("mousemove", { clientX: x, clientY: y, bubbles: true })); return { x: x, y: y } })()')
        await sleep(500)
        result.steps.lockTraceAfterHover = snapTrace()
        // 离开热区 → 应恢复穿透
        await lyricWin.webContents.executeJavaScript('document.dispatchEvent(new MouseEvent("mousemove", { clientX: 4, clientY: 4, bubbles: true }))')
        await sleep(350)
        // 再进入按钮中心，注入真实鼠标点击验证按钮可点
        const chipCenter = await lyricWin.webContents.executeJavaScript('(() => { var chip = document.getElementById("unlockChip"); var r = chip.getBoundingClientRect(); var x = r.left + r.width / 2; var y = r.top + r.height / 2; document.dispatchEvent(new MouseEvent("mousemove", { clientX: x, clientY: y, bubbles: true })); return { x: Math.round(x), y: Math.round(y) } })()')
        await sleep(450)
        try {
          lyricWin.webContents.sendInputEvent({ type: 'mouseDown', x: chipCenter.x, y: chipCenter.y, button: 'left', clickCount: 1 })
          lyricWin.webContents.sendInputEvent({ type: 'mouseUp', x: chipCenter.x, y: chipCenter.y, button: 'left', clickCount: 1 })
          await sleep(600)
        } catch (err) { result.steps.clickInjectError = String(err && err.message ? err.message : err) }
        result.steps.lockTraceAfterClick = snapTrace()
        result.steps.lockedAfterClick = !!lyricMeta.locked
        if (lyricMeta.locked) {
          // 注入点击不可用时退回 DOM 点击（仍能清场；轨迹已记录热区交互态）
          await lyricWin.webContents.executeJavaScript('document.getElementById("unlockChip").click()')
          await sleep(400)
          result.steps.unlockFallback = true
          result.steps.lockedAfterClick = !!lyricMeta.locked
        } else {
          result.steps.unlockFallback = false
        }
        // 断言抓关键不变量（真实鼠标恰好停在热区会产生额外的 hover/leave 往返，属正常现象）
        const seq = result.steps.lockTraceAfterClick
        const hoverSeq = result.steps.lockTraceAfterHover || []
        const isRestore = (s) => /^ignore\(true,forward\):(leave-lock-button|cursor-left-window|cursor-left-hotspot|hover-timeout)$/.test(s)
        result.steps.lockTraceExpected = [
          '...ignore(true,forward) 曾出现（锁定即穿透）',
          'interactive(false):hover-lock-button（进入热区临时关穿透）',
          'interactive(false):unlock（解锁后恢复交互）',
          'last=interactive(false):unlock'
        ]
        result.steps.lockRestoreReasons = seq.filter(isRestore)
        result.steps.passthroughOk = (
          JSON.stringify(result.steps.lockTraceAfterLock) === JSON.stringify(['ignore(true,forward):e2e-lock']) &&
          hoverSeq[0] === 'ignore(true,forward):e2e-lock' &&
          hoverSeq.indexOf('interactive(false):hover-lock-button') >= 0 &&
          seq.indexOf('interactive(false):hover-lock-button') >= 0 &&
          seq.some(isRestore) &&
          seq[seq.length - 1] === 'interactive(false):unlock' &&
          result.steps.lockedAfterClick === false &&
          result.steps.unlockFallback === false
        )
        result.steps.lockedUiOk = !!(result.steps.lockedUi && result.steps.lockedUi.display !== 'none' && Number(result.steps.lockedUi.opacity) < 1 && /解锁/.test(result.steps.lockedUi.title))
      } catch (err) {
        result.steps.lyricPassthroughError = String(err && err.stack ? err.stack : err)
      }
      result.steps.lyricState = lyricState()
      closeLyricWindow()
      await new Promise((r) => setTimeout(r, 800))
      result.steps.afterClose = !(lyricWin && !lyricWin.isDestroyed())
    }
    /* 辅助窗口 E2E（XY_E2E_AUX=1）：主窗口渲染层 → preload/IPC → 独立 BrowserWindow 全链路 */
    if (process.env.XY_E2E_AUX === '1') {
      const aux = (result.steps.aux = {})
      try {
        const auxSleep = (ms) => new Promise((r) => setTimeout(r, ms))
        aux.mainHasHost = await win.webContents.executeJavaScript('!!(window.XY && window.XY.AuxHost && window.XY.AuxHost.available && window.XY.AuxHost.available())')
        aux.detachReturned = await win.webContents.executeJavaScript('window.XY.Windows.detach("queue")')
        await auxSleep(2600)
        const q = auxWins.queue
        aux.queueWindowCreated = !!(q && !q.isDestroyed())
        aux.queueLoadError = lastAuxLoadError || ''
        if (q && !q.isDestroyed()) {
          aux.queueDom = await q.webContents.executeJavaScript('({ preload: !!(window.xyDesktop && window.xyDesktop.aux), kind: (document.body && document.body.getAttribute("data-kind")) || "", list: !!document.getElementById("queueList"), root: !!document.getElementById("auxRoot"), title: document.title })')
          aux.mainDomHidden = await win.webContents.executeJavaScript('document.getElementById("queue").classList.contains("xy-aux-hidden")')
          /* 主窗口切主题 → 主进程广播 → 辅助窗口 data-theme 跟随 */
          await win.webContents.executeJavaScript('window.XY.setTheme("dusk")')
          await auxSleep(600)
          aux.queueTheme = await q.webContents.executeJavaScript('document.documentElement.getAttribute("data-theme")')
          /* 辅助窗口真实点击关闭标 → 主窗口收回组件 */
          aux.beforeClose = await win.webContents.executeJavaScript('({ hidden: document.getElementById("queue").classList.contains("xy-aux-hidden"), pin: !!(window.XY.Windows.state().windowPin || {}).queue })')
          await q.webContents.executeJavaScript('document.querySelector("[data-act=close]").click()')
          await auxSleep(1400)
          aux.afterCloseWindowGone = !(auxWins.queue && !auxWins.queue.isDestroyed())
          aux.afterCloseMain = await win.webContents.executeJavaScript('({ hidden: document.getElementById("queue").classList.contains("xy-aux-hidden"), pin: !!(window.XY.Windows.state().windowPin || {}).queue, embedded: !document.getElementById("queue").hidden })')
          /* 置顶配置 → 重新分离后 aux window isAlwaysOnTop 应为 true */
          aux.setAlwaysOnTopReturned = await win.webContents.executeJavaScript('window.XY.Windows.setAlwaysOnTop("queue", true)')
          await auxSleep(200)
          aux.reopenDetachReturned = await win.webContents.executeJavaScript('window.XY.Windows.detach("queue")')
          await auxSleep(2600)
          aux.reopenMainState = await win.webContents.executeJavaScript('window.XY.Windows.state()')
          aux.reopenAuxState = await win.webContents.executeJavaScript('window.xyDesktop.aux.state()')
          const q2 = auxWins.queue
          aux.reopenCreated = !!(q2 && !q2.isDestroyed())
          aux.alwaysOnTop = q2 && !q2.isDestroyed() ? q2.isAlwaysOnTop() : null
          await win.webContents.executeJavaScript('window.XY.Windows.setAlwaysOnTop("queue", false)')
          await closeAuxWindow('queue')
          await auxSleep(400)
        }
        aux.stateAfter = auxStateObj()
      } catch (err) {
        aux.error = String(err && err.stack ? err.stack : err)
      }
    }
    result.ok = true
  } catch (err) {
    result.ok = false
    result.error = String(err && err.stack ? err.stack : err)
  }
  try { fs.writeFileSync(out, JSON.stringify(result, null, 2), 'utf8') } catch (err) {}
  setTimeout(() => { try { app.quit() } catch (err) {} }, 900)
}

/* ---------- 主窗口大小 / 位置持久化（重启还原，避免每次都回到默认尺寸） ---------- */
function mainBoundsFile () {
  return path.join(app.getPath('userData'), 'xy-window.json')
}
function readMainBounds () {
  try {
    const obj = JSON.parse(fs.readFileSync(mainBoundsFile(), 'utf8'))
    if (obj && Number.isFinite(obj.width) && Number.isFinite(obj.height)) return obj
  } catch (err) {}
  return null
}
let mainBoundsTimer = null
function writeMainBounds () {
  if (!win || win.isDestroyed()) return
  try {
    const maximized = win.isMaximized()
    const b = win.getNormalBounds ? win.getNormalBounds() : win.getBounds()
    fs.mkdirSync(path.dirname(mainBoundsFile()), { recursive: true })
    fs.writeFileSync(mainBoundsFile(), JSON.stringify({
      x: b.x, y: b.y, width: b.width, height: b.height, maximized: maximized
    }), 'utf8')
  } catch (err) {}
}
function scheduleWriteMainBounds () {
  clearTimeout(mainBoundsTimer)
  mainBoundsTimer = setTimeout(writeMainBounds, 500)
  if (mainBoundsTimer.unref) mainBoundsTimer.unref()
}
function mainWindowOptions () {
  const base = {
    width: 1320, height: 860, minWidth: 1000, minHeight: 640,
    backgroundColor: '#161617', show: false, autoHideMenuBar: true, title: 'Undula',
    frame: false, roundedCorners: true
  }
  const saved = readMainBounds()
  if (!saved) return base
  try {
    const wa = screen.getPrimaryDisplay().workArea
    base.width = Math.max(1000, Math.min(saved.width, wa.width))
    base.height = Math.max(640, Math.min(saved.height, wa.height))
    /* 保证窗口仍落在可见工作区内（换显示器/分辨率后不至于跑到屏幕外） */
    base.x = Math.max(wa.x - 8, Math.min(saved.x, wa.x + wa.width - 160))
    base.y = Math.max(wa.y - 8, Math.min(saved.y, wa.y + wa.height - 80))
  } catch (err) {}
  return base
}

async function createWindow () {
  await services.boot({ port: 0 })
  const uiPort = services.status().uiPort

  win = new BrowserWindow(Object.assign(mainWindowOptions(), {
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
      spellcheck: false, backgroundThrottling: true
    }
  }))

  const savedBounds = readMainBounds()
  win.once('ready-to-show', () => {
    win.show()
    if (secondInstancePending) { secondInstancePending = false; try { win.focus() } catch (err) {} }
    if (savedBounds && savedBounds.maximized) { try { win.maximize() } catch (err) {} }
  })
  win.on('resized', scheduleWriteMainBounds)
  win.on('moved', scheduleWriteMainBounds)
  win.on('close', writeMainBounds)
  win.loadURL('http://127.0.0.1:' + uiPort + '/')

  /* 启动时按配置恢复「主界面 / 桌面歌词」置顶（页面 XY.Windows.onChange 也会再校准一次） */
  setTimeout(() => {
    try {
      const aot = currentAlwaysOnTop()
      if (typeof aot.main === 'boolean') applyMainAlwaysOnTop(aot.main)
      if (typeof aot.desktopLyric === 'boolean') {
        lyricMeta.alwaysOnTop = !!aot.desktopLyric
        applyLyricAlwaysOnTop()
      }
    } catch (err) { mainLog('restore alwaysOnTop failed: ' + (err && err.message)) }
  }, 600)

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('http://127.0.0.1:' + uiPort)) e.preventDefault()
  })
  win.webContents.on('did-finish-load', () => { broadcastStatus(); broadcastLyricState(); broadcastAuxState() })
  win.on('closed', () => { closeLyricWindow(); closeAllAuxWindows(); win = null })

  /* 下载：统一由 electron/download-ipc.js 的 'xy:download' 通道处理（断点续传 + 标签写入 + 进度事件）。
   * 这里不再注册同名 handler，否则 Electron 会抛 "second handler for xy:download" 导致启动失败；
   * preload 的 xyDesktop.download / xyDownloads 都转发到该通道。 */
  win.webContents.session.on('will-download', (event, item) => {
    const safe = String(pendingDownloadName || item.getFilename()).replace(/[\\/:*?"<>|]/g, '_')
    pendingDownloadName = ''
    var targetDir = ''
    try { targetDir = services.downloadDir() } catch (e) {}
    if (!targetDir) targetDir = app.getPath('downloads')
    try { fs.mkdirSync(targetDir, { recursive: true }); item.setSavePath(path.join(targetDir, safe)) } catch (err) {}
  })

  win.webContents.on('did-finish-load', () => applyCompatClass(win))
  win.webContents.on('unresponsive', () => mainLog('main renderer unresponsive'))
  var rendererReloads = 0
  win.webContents.on('render-process-gone', (event, details) => {
    mainLog('main renderer gone: ' + JSON.stringify(details))
    try { writeCrashState({ safeMode: true }) } catch (err) {}
    if (rendererReloads++ < 2) {
      if (win && !win.isDestroyed()) setTimeout(() => { try { win.reload() } catch (err) {} }, 800)
    } else {
      try { dialog.showErrorBox('界面进程崩溃', '请重新启动 Undula。\n\n日志位置：' + logHint()) } catch (err) {}
    }
  })
  if (process.argv.includes('--dev')) win.webContents.openDevTools({ mode: 'detach' })
  if (process.env.XY_E2E === '1') setTimeout(() => runE2E(), 1500)
}

/* ---------- 主进程 <-> 页面：端口与状态 ---------- */
function registerIpc () {
  ipcMain.on('xy:status-sync', (event) => {
    event.returnValue = services.status()
  })
  ipcMain.on('xy:state-sync', (event) => {
    event.returnValue = readState()
  })
  ipcMain.handle('xy:state-save', (event, patch) => {
    const ok = saveState(patch)
    /* 配置变更后立刻同步「桌面歌词主题 / 置顶」，避免设置弹窗保存后要重启 */
    if (ok && patch && typeof patch === 'object' && patch['undula.config.v1']) {
      try {
        const cfgNow = readConfigCache()
        const theme = normalizeThemeId(cfgNow.theme)
        if (theme !== lastTheme) { lastTheme = theme; broadcastTheme() }
        const aot = cfgNow.alwaysOnTop || {}
        if (typeof aot.desktopLyric === 'boolean') {
          lyricMeta.alwaysOnTop = !!aot.desktopLyric
          writeLyricState()
          applyLyricAlwaysOnTop()
          broadcastLyricState()
        }
        if (typeof aot.main === 'boolean') applyMainAlwaysOnTop(aot.main)
        /* 辅助窗口置顶：queue / lyricPanel / playerBar 分别控制 */
        AUX_KINDS.forEach((kind) => {
          const key = AUX_DEF[kind].aotKey
          if (typeof aot[key] === 'boolean') { auxAotOverride[kind] = !!aot[key]; applyAuxAlwaysOnTop(kind) }
        })
      } catch (err) { mainLog('state-save config hook failed: ' + (err && err.message)) }
    }
    return ok
  })
  ipcMain.handle('xy:status', () => services.status())
  ipcMain.handle('xy:restart-api', async () => {
    const s = await services.restartApi({ port: 0 })
    broadcastStatus()
    return s
  })
  ipcMain.handle('xy:open-external', (e, url) => {
    if (/^https?:/i.test(url)) shell.openExternal(url)
    return true
  })
  /* ---------- 子窗口置顶 / 主窗口唤起 / 主题（win-agent；全局快捷键可复用） ---------- */
  ipcMain.handle('xy:always-on-top', (event, scope, flag) => {
    const target = String(scope || 'main')
    const on = !!flag
    if (target === 'main') {
      applyMainAlwaysOnTop(on)
      return { ok: true, target: target, on: on }
    }
    if (target === 'desktopLyric') {
      lyricMeta.alwaysOnTop = on
      writeLyricState()
      applyLyricAlwaysOnTop()
      broadcastLyricState()
      return { ok: true, target: target, on: on }
    }
    /* queue / lyricPanel / playerBar：Electron 下是独立辅助窗口（aux-window.html），
     * 页面浮窗回退时层级由渲染层 z-index 决定；这里统一记录 override 并作用到已打开的辅助窗口。 */
    const auxKind = normalizeAuxKind(target)
    if (auxKind) {
      auxAotOverride[auxKind] = on
      const aw = auxWins[auxKind]
      if (aw && !aw.isDestroyed()) { try { aw.setAlwaysOnTop(on) } catch (err) {} }
      return { ok: true, target: auxKind, on: on, aux: true, open: !!(aw && !aw.isDestroyed()) }
    }
    return { ok: true, target: target, on: on, renderer: true }
  })
  ipcMain.handle('xy:win-show', () => showMainWindow())
  /* 主窗口切主题：记录并广播到桌面歌词窗口（桌面歌词删除独立配色，只跟主题） */
  ipcMain.on('xy:theme', (event, theme) => {
    lastTheme = normalizeThemeId(theme)
    broadcastTheme()
  })
  ipcMain.handle('xy:theme-get', () => ({ theme: currentTheme() }))
  /* 桌面歌词 */
  ipcMain.handle('xy:lyric-open', () => { ensureLyricWindow(); return lyricState() })
  ipcMain.handle('xy:lyric-close', () => { closeLyricWindow(); return lyricState() })
  ipcMain.handle('xy:lyric-toggle', () => toggleLyricWindow())
  ipcMain.handle('xy:lyric-is-open', () => lyricState())
  ipcMain.handle('xy:lyric-lock', (e, locked) => {
    lyricMeta.locked = !!locked
    writeLyricState()
    applyLyricLock()
    broadcastLyricState()
    return lyricState()
  })
  /* 锁定态穿透切换：渲染层 mousemove 判定是否处于锁定按钮热区（按钮 rect 外扩 8px）。
   * 热区内 → 临时关闭穿透，保证按钮能收到 mousedown/click；离开 → 恢复整窗穿透。 */
  ipcMain.on('xy:lyric-hover', (event, hovering, rect) => {
    if (!lyricWin || lyricWin.isDestroyed()) return
    if (event.sender !== lyricWin.webContents) return
    if (!lyricMeta.locked) return
    if (hovering) {
      if (rect && Number.isFinite(rect.x) && Number.isFinite(rect.y) && Number.isFinite(rect.w) && Number.isFinite(rect.h)) {
        lyricHoverRect = { x: rect.x, y: rect.y, w: rect.w, h: rect.h }
      }
      lyricHoverAt = Date.now()
      setLyricIgnoreMouse(false, 'hover-lock-button')
      startLyricHoverPoll()
    } else {
      stopLyricHoverPoll()
      setLyricIgnoreMouse(true, 'leave-lock-button')
    }
  })
  ipcMain.on('xy:lyric-data', (e, data) => {
    lyricData = data
    if (lyricWin && !lyricWin.isDestroyed()) lyricWin.webContents.send('xy:lyric-data', data)
  })
  ipcMain.on('xy:lyric-control', (e, action) => {
    if (action === 'close') { closeLyricWindow(); return }
    if (action === 'lock' || action === 'unlock') {
      lyricMeta.locked = action === 'lock'
      writeLyricState(); applyLyricLock(); broadcastLyricState()
      return
    }
    if (win && !win.isDestroyed()) win.webContents.send('xy:lyric-control', action)
  })
  ipcMain.on('xy:lyric-ready', () => {
    if (!lyricWin || lyricWin.isDestroyed()) return
    if (lyricData) lyricWin.webContents.send('xy:lyric-data', lyricData)
    lyricWin.webContents.send('xy:lyric-state', lyricState())
  })

  /* ---------- 辅助窗口 IPC（aux-window-agent）----------
   * 主窗口 → 主进程 → 辅助窗口：xy:aux-send 转发为 xy:aux-message；
   * 辅助窗口 → 主进程 → 主窗口：xy:aux-command 转发为 xy:aux-command；
   * 辅助窗口加载完成后发 xy:aux-ready，主进程转发给主窗口以便补发完整状态快照。 */
  const senderIsMain = (event) => !!(win && !win.isDestroyed() && event.sender === win.webContents)
  const senderIsAux = (event, kind) => {
    const w = auxWins[kind]
    return !!(w && !w.isDestroyed() && event.sender === w.webContents)
  }
  ipcMain.handle('xy:aux-open', (event, kind, opts) => {
    const key = normalizeAuxKind(kind)
    if (!key) return { ok: false, kind: '', state: auxStateObj() }
    /* 仅主窗口可创建；辅助窗口之间不允许互相拉起 */
    if (!senderIsMain(event) && !(opts && opts.fromMain)) {
      const cur = auxWins[key]
      if (!cur) return { ok: false, kind: key, state: auxStateObj() }
    }
    const w = ensureAuxWindow(key, { focus: !!(opts && opts.focus) })
    const st = auxStateObj()
    diagLog('aux ipc open kind=' + key + ' created=' + !!(w && !w.isDestroyed()) + ' state=' + JSON.stringify(st.open))
    return { ok: !!(w && !w.isDestroyed()), kind: key, state: st }
  })
  ipcMain.handle('xy:aux-close', async (event, kind) => {
    const key = normalizeAuxKind(kind)
    if (!key) return { ok: false, state: auxStateObj() }
    await closeAuxWindow(key)
    return { ok: true, kind: key, state: auxStateObj() }
  })
  ipcMain.handle('xy:aux-focus', (event, kind) => {
    const key = normalizeAuxKind(kind)
    const ok = key ? focusAuxWindow(key) : false
    return { ok: ok, kind: key, state: auxStateObj() }
  })
  ipcMain.handle('xy:aux-state', () => auxStateObj())
  ipcMain.handle('xy:aux-always-on-top', (event, kind, flag) => {
    const key = normalizeAuxKind(kind)
    if (!key) return { ok: false }
    auxAotOverride[key] = !!flag
    const on = applyAuxAlwaysOnTop(key)
    broadcastAuxState()
    return { ok: true, kind: key, on: on }
  })
  ipcMain.on('xy:aux-send', (event, kind, channel, payload) => {
    const key = normalizeAuxKind(kind)
    if (!key || !senderIsMain(event)) return
    const w = auxWins[key]
    if (!w || w.isDestroyed()) return
    try { w.webContents.send('xy:aux-message', { kind: key, channel: String(channel || ''), payload: payload }) } catch (err) {}
  })
  ipcMain.on('xy:aux-command', (event, kind, action, value) => {
    const key = normalizeAuxKind(kind)
    if (!key || !senderIsAux(event, key)) return
    const act = String(action || '')
    /* 关闭/收回：辅助窗口自己点关闭标时，直接关窗；主窗口收到 xy:aux-state 后把组件嵌回布局 */
    if (act === 'close') { closeAuxWindow(key); return }
    if (win && !win.isDestroyed()) {
      try { win.webContents.send('xy:aux-command', { kind: key, action: act, value: value }) } catch (err) {}
    }
  })
  ipcMain.on('xy:aux-ready', (event, kind) => {
    const key = normalizeAuxKind(kind)
    if (!key || !senderIsAux(event, key)) return
    const w = auxWins[key]
    if (w && !w.isDestroyed()) {
      try { w.webContents.send('xy:theme', currentTheme()) } catch (err) {}
    }
    if (win && !win.isDestroyed()) {
      try { win.webContents.send('xy:aux-ready', { kind: key }) } catch (err) {}
    }
  })
  /* 辅助窗口自己拖右下角/边缘缩放（透明无边框窗口在部分 Windows 上原生边缘缩放不可靠） */
  ipcMain.on('xy:aux-resize', (event, kind, size) => {
    const key = normalizeAuxKind(kind)
    if (!key || !senderIsAux(event, key)) return
    resizeAuxWindow(key, size)
  })

}

function buildMenu () {
  const run = (code) => win && win.webContents.executeJavaScript(code).catch(() => {})
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Undula', submenu: [
      { label: '重新载入', role: 'reload' },
      { label: '开发者工具', role: 'toggleDevTools' },
      { type: 'separator' },
      { label: '重启内置接口', click: async () => {
        try {
          const st = await services.restartApi({ port: 0 })
          broadcastStatus()
          dialog.showMessageBox({ type: 'info', message: '接口已重启', detail: '新端口：' + st.apiPort })
        } catch (err) {
          dialog.showErrorBox('重启失败', String(err && err.message ? err.message : err))
        }
      } },
      { type: 'separator' },
      { label: '退出', role: 'quit' }
    ] },
    { label: '编辑', submenu: [
      { label: '撤销', role: 'undo' }, { label: '重做', role: 'redo' },
      { type: 'separator' },
      { label: '剪切', role: 'cut' }, { label: '复制', role: 'copy' },
      { label: '粘贴', role: 'paste' }, { label: '全选', role: 'selectAll' }
    ] },
    { label: '播放', submenu: [
      { label: '播放 / 暂停', accelerator: 'Space', click: () => run('Player.toggle()') },
      { label: '下一首', accelerator: 'CommandOrControl+Right', click: () => run('Player.next()') },
      { label: '上一首', accelerator: 'CommandOrControl+Left', click: () => run('Player.prev()') },
      { type: 'separator' },
      { label: '桌面歌词（显示 / 隐藏）', accelerator: 'CommandOrControl+Shift+D', click: () => toggleLyricWindow() },
      { label: '锁定 / 解锁桌面歌词', accelerator: 'CommandOrControl+Shift+L', click: () => { if (lyricWin && !lyricWin.isDestroyed()) toggleLyricLock() } }
    ] }
  ]))
}

app.whenReady().then(async () => {
  try {
    mainLog('app start ' + app.getVersion() + ' packaged=' + app.isPackaged + ' safeMode=' + safeMode)
    if (!instanceLocked) return
    registerWindowIpc()
    registerIpc()
    readLyricState()
    buildMenu()
    /* 连续闪退后进入兼容模式提示 */
    if (safeMode && consecutiveCrash >= 1) {
      mainLog('SAFE MODE enabled after ' + consecutiveCrash + ' consecutive crashes')
      setTimeout(function () {
        try { dialog.showMessageBox({ type: 'info', title: 'Undula 兼容模式', message: '检测到上次异常退出，已自动启用兼容模式', detail: '本次已关闭硬件加速以降低闪退概率。若仍不稳定，请把程序安装到默认目录（或纯英文路径），并将 %APPDATA%\\Undula\\undula-main.log 反馈给开发者。' }) } catch (err) {}
      }, 1200)
    }
    /* 中文/特殊字符路径提醒（不阻断启动） */
    var risky = riskyInstallPath()
    if (risky) {
      mainLog('WARN non-ascii install path (path redacted)')
      if (!crashState.pathWarned) {
        writeCrashState({ pathWarned: true })
        setTimeout(function () {
          try { dialog.showMessageBox({ type: 'warning', title: '建议移动到英文路径', message: '程序所在路径包含中文或特殊字符', detail: '这可能导致随机闪退。建议使用安装包安装到默认目录，或把整个程序文件夹移动到纯英文路径（如 C:\\Undula）后再运行。' }) } catch (err) {}
        }, 1600)
      }
    }
    /* 下载管理 IPC（play-agent 的 download-ipc.js）：注册 xy:download / xy:download-event */
    try {
      const dlIpc = require('./download-ipc')
      if (dlIpc && typeof dlIpc.registerDownloadIpc === 'function') {
        dlIpc.registerDownloadIpc({ services: services })
        diagLog('download-ipc mounted')
      }
    } catch (err) { mainLog('download-ipc load failed: ' + (err && err.stack ? err.stack : err)) }
    /* 全局快捷键 IPC（interaction-agent 的 shortcuts-ipc.js）：文件尚未生成时跳过，不影响启动 */
    try {
      const scPath = path.join(__dirname, 'shortcuts-ipc.js')
      if (fs.existsSync(scPath)) {
        const scIpc = require('./shortcuts-ipc')
        if (scIpc && typeof scIpc.registerShortcutsIpc === 'function') {
          scIpc.registerShortcutsIpc({
            getWindow: () => win,
            showMainWindow: showMainWindow,
            setAlwaysOnTop: (target, on) => {
              if (String(target) === 'desktopLyric') { lyricMeta.alwaysOnTop = !!on; applyLyricAlwaysOnTop(); broadcastLyricState() }
              else applyMainAlwaysOnTop(!!on)
            }
          })
          diagLog('shortcuts-ipc mounted')
        }
      }
    } catch (err) { mainLog('shortcuts-ipc load failed: ' + (err && err.stack ? err.stack : err)) }
    await createWindow()
    const shortcutOk = globalShortcut.register('CommandOrControl+Shift+L', () => {
      if (lyricWin && !lyricWin.isDestroyed()) toggleLyricLock()
    })
    if (!shortcutOk) mainLog('global shortcut Ctrl+Shift+L register failed')
  } catch (err) {
    mainLog('startup failed: ' + (err && err.stack ? err.stack : err))
    dialog.showErrorBox('Undula 启动失败', sanitizeLog(err && err.stack ? err.stack : err))
    app.quit()
  }
})

var childCrashNotified = false
app.on('child-process-gone', (event, details) => {
  mainLog('child-process-gone: ' + JSON.stringify(details))
  if (details && details.reason && details.reason !== 'clean-exit') {
    mainLog('child process crashed (' + details.type + '/' + details.reason + '); next launch will use compatibility mode')
    try { writeCrashState({ safeMode: true }) } catch (err) {}
    if (!childCrashNotified) {
      childCrashNotified = true
      setTimeout(function () {
        try {
          var label = details.type === 'GPU' ? '图形进程' : (details.type === 'Utility' ? '后台服务' : details.type)
          dialog.showMessageBox({ type: 'warning', title: 'Undula 后台进程异常', message: label + '发生异常，已自动恢复', detail: '如果之后界面异常，请重新启动 Undula。\n\n日志位置：' + logHint() }).catch(function () {})
        } catch (err) {}
      }, 1500)
    }
  }
})

app.on('window-all-closed', () => {
  services.closeAll()
  if (process.platform !== 'darwin') app.quit()
})
app.on('before-quit', () => {
  try { writeCrashState({ cleanExit: true, safeMode: false, consecutiveCrashes: 0 }) } catch (err) {}
  try { globalShortcut.unregisterAll() } catch (err) {}
  closeLyricWindow()
  closeAllAuxWindows()
  flushState()
  services.closeAll()
})
