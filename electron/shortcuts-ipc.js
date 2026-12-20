/* Undula v3 · 全局快捷键与定时退出 IPC（interaction-agent 维护）
 *
 * 主进程侧只做三件事：
 *   1) 注册 / 更新全局快捷键（置顶唤起、收藏当前媒体）；
 *   2) 把唤起请求转发给渲染层（渲染层通过 win-agent 的 window.xyDesktop.win 通道执行
 *      setAlwaysOnTop('main', true) / show()，本模块不直接调用 setAlwaysOnTop，避免与其冲突）；
 *   3) 提供定时关闭用的 xy:app-quit 通道。
 *
 * lead 在 electron/main.js 中集成（whenReady 内、registerIpc() 之后）：
 *   const { registerShortcutsIpc } = require('./shortcuts-ipc')
 *   registerShortcutsIpc({ getWindow: () => win })
 *
 * 渲染层通过 preload 暴露的 window.xyDesktop.shortcuts 使用：
 *   apply({ topWindow, favorite })  注册/更新快捷键，返回 { ok, results, shortcuts }
 *   get()                          读取主进程当前快捷键
 *   quit()                         退出应用（定时关闭）
 *   onTop(cb)                      置顶唤起请求回调（cb 内调用 win.setAlwaysOnTop('main', true) + win.show()）
 *   onFavorite(cb)                 收藏快捷键回调（cb 内调用 Player.likeCurrent()）
 */
const { app, BrowserWindow, globalShortcut, ipcMain } = require('electron')
const path = require('node:path')
const fs = require('node:fs')

const DEFAULT_SHORTCUTS = { topWindow: 'Ctrl+Alt+T', favorite: 'Ctrl+Alt+F' }
const CONFIG_KEY = 'undula.config.v1'
const OWN_IDS = ['topWindow', 'favorite']

let current = Object.assign({}, DEFAULT_SHORTCUTS)
let registered = {}      /* id -> { accelerator, electron } */
let started = false
let getWindow = null
let quitTimer = null

function stateFilePath () {
  try { return path.join(app.getPath('userData'), 'xy-state.json') } catch (err) { return '' }
}

/* 从主进程状态文件读取已保存的 config.shortcuts（渲染层 X.saveCfg 会双写到这里） */
function readPersistedShortcuts () {
  const out = Object.assign({}, DEFAULT_SHORTCUTS)
  const file = stateFilePath()
  if (!file) return out
  try {
    const obj = JSON.parse(fs.readFileSync(file, 'utf8'))
    const raw = obj && obj[CONFIG_KEY]
    if (!raw) return out
    const cfg = typeof raw === 'string' ? JSON.parse(raw) : raw
    const sc = cfg && cfg.shortcuts
    if (sc && typeof sc === 'object') {
      if (typeof sc.topWindow === 'string' && sc.topWindow.trim()) out.topWindow = sc.topWindow.trim()
      if (typeof sc.favorite === 'string' && sc.favorite.trim()) out.favorite = sc.favorite.trim()
    }
  } catch (err) {}
  return out
}

function normalizeCombo (combo) {
  const text = String(combo == null ? '' : combo).trim()
  if (!text) return { display: '', accelerator: '' }
  const parts = text.split('+')
  const flags = {}
  let key = ''
  const keyNames = {
    ESC: 'Escape', ESCAPE: 'Escape', RETURN: 'Enter', SPACE: 'Space', TAB: 'Tab',
    UP: 'Up', DOWN: 'Down', LEFT: 'Left', RIGHT: 'Right', ARROWUP: 'Up', ARROWDOWN: 'Down',
    ARROWLEFT: 'Left', ARROWRIGHT: 'Right', PAGEUP: 'PageUp', PAGEDOWN: 'PageDown',
    BACKSPACE: 'Backspace', DELETE: 'Delete', INSERT: 'Insert', HOME: 'Home', END: 'End'
  }
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i].trim()
    if (!p) continue
    const low = p.toLowerCase()
    if (low === 'ctrl' || low === 'control' || low === 'cmdorctrl' || low === 'commandorcontrol') {
      flags.ctrl = true
    } else if (low === 'alt' || low === 'option' || low === 'opt') {
      flags.alt = true
    } else if (low === 'shift') {
      flags.shift = true
    } else if (low === 'meta' || low === 'super' || low === 'cmd' || low === 'command' || low === 'win') {
      flags.meta = true
    } else if (/^[a-z]$/i.test(p)) {
      key = p.toUpperCase()
    } else if (/^[0-9]$/.test(p)) {
      key = p
    } else if (/^f([1-9]|1[0-9]|2[0-4])$/i.test(p)) {
      key = 'F' + p.slice(1)
    } else if (keyNames[p.toUpperCase()]) {
      key = keyNames[p.toUpperCase()]
    } else if (p.length === 1 && p.charCodeAt(0) >= 33 && p.charCodeAt(0) <= 126) {
      key = p
    }
  }
  const labels = []
  if (flags.ctrl) labels.push('Ctrl')
  if (flags.alt) labels.push('Alt')
  if (flags.shift) labels.push('Shift')
  if (flags.meta) labels.push('Meta')
  if (!key || !labels.length) return { display: '', accelerator: '' }
  const accelMods = []
  if (flags.ctrl) accelMods.push('Control')
  if (flags.alt) accelMods.push('Alt')
  if (flags.shift) accelMods.push('Shift')
  if (flags.meta) accelMods.push(process.platform === 'darwin' ? 'Command' : 'Super')
  return { display: labels.concat([key]).join('+'), accelerator: accelMods.concat([key]).join('+') }
}

function unregisterOwn () {
  Object.keys(registered).forEach((id) => {
    const item = registered[id]
    if (item && item.accelerator) {
      try { globalShortcut.unregister(item.accelerator) } catch (err) {}
    }
  })
  registered = {}
}

function focusMainWindow () {
  const win = resolveWindow()
  if (!win || win.isDestroyed()) return
  try { if (win.isMinimized()) win.restore() } catch (err) {}
  try { if (!win.isVisible()) win.show() } catch (err) {}
  try { if (!win.isFocused()) win.focus() } catch (err) {}
}

function sendToMain (channel, payload) {
  const win = resolveWindow()
  if (!win || win.isDestroyed()) return false
  try { win.webContents.send(channel, payload == null ? '' : payload) } catch (err) { return false }
  return true
}

/* 置顶唤起：只唤醒 + 通知渲染层走 win-agent 的置顶通道 */
function raiseMainWindow () {
  sendToMain('xy:shortcut-top', { at: Date.now() })
  setTimeout(focusMainWindow, 120)
}

function favoriteCurrent () {
  sendToMain('xy:shortcut-favorite', { at: Date.now() })
}

function resolveWindow () {
  if (typeof getWindow === 'function') {
    try {
      const win = getWindow()
      if (win && !win.isDestroyed()) return win
    } catch (err) {}
  }
  try {
    const focused = BrowserWindow.getFocusedWindow()
    if (focused && !focused.isDestroyed()) return focused
  } catch (err) {}
  try {
    const all = BrowserWindow.getAllWindows()
    for (let i = 0; i < all.length; i++) {
      if (all[i] && !all[i].isDestroyed()) return all[i]
    }
  } catch (err) {}
  return null
}

function registerOne (id, rawCombo, handler) {
  const parsed = normalizeCombo(rawCombo)
  const result = { id: id, accelerator: parsed.display || String(rawCombo || ''), ok: false, error: '' }
  if (!parsed.accelerator) {
    result.error = '快捷键格式无效'
    return result
  }
  const same = Object.keys(registered).filter((k) => registered[k].accelerator === parsed.accelerator)
  if (same.length) {
    result.error = '与 ' + same[0] + ' 快捷键重复'
    return result
  }
  let ok = false
  try {
    ok = globalShortcut.register(parsed.accelerator, handler)
  } catch (err) {
    result.error = err && err.message ? err.message : String(err)
  }
  if (ok) {
    registered[id] = { accelerator: parsed.accelerator, display: parsed.display }
    result.ok = true
  } else if (!result.error) {
    result.error = '可能已被其它程序占用'
  }
  return result
}

function applyShortcuts (cfg) {
  const wanted = {
    topWindow: cfg && typeof cfg.topWindow === 'string' && cfg.topWindow.trim() ? cfg.topWindow.trim() : DEFAULT_SHORTCUTS.topWindow,
    favorite: cfg && typeof cfg.favorite === 'string' && cfg.favorite.trim() ? cfg.favorite.trim() : DEFAULT_SHORTCUTS.favorite
  }
  current = wanted
  unregisterOwn()
  if (!app.isReady()) {
    return { ok: false, pending: true, shortcuts: current, results: [], message: '主进程尚未就绪' }
  }
  const results = [
    registerOne('topWindow', wanted.topWindow, raiseMainWindow),
    registerOne('favorite', wanted.favorite, favoriteCurrent)
  ]
  const ok = results.every((r) => r.ok)
  return {
    ok: ok,
    shortcuts: current,
    results: results,
    message: ok ? '' : results.filter((r) => !r.ok).map((r) => r.accelerator + '：' + r.error).join('；')
  }
}

function registerShortcutsIpc (options) {
  if (started) return registerShortcutsIpc.api
  started = true
  const opts = options || {}
  if (typeof opts.getWindow === 'function') getWindow = opts.getWindow

  ipcMain.handle('xy:shortcuts-apply', (event, cfg) => applyShortcuts(cfg || {}))
  ipcMain.handle('xy:shortcuts-get', () => ({ shortcuts: current, registered: registered }))
  ipcMain.handle('xy:app-quit', () => {
    if (quitTimer) return true
    // 留一点时间让渲染层 beforeunload 保存播放进度，再真正退出
    quitTimer = setTimeout(() => {
      quitTimer = null
      try { app.quit() } catch (err) {}
    }, 320)
    if (quitTimer.unref) quitTimer.unref()
    return true
  })

  const boot = () => {
    if (registerShortcutsIpc.booted) return
    registerShortcutsIpc.booted = true
    try { applyShortcuts(readPersistedShortcuts()) } catch (err) {}
  }
  if (app.isReady()) boot()
  else app.whenReady().then(boot).catch(() => {})

  app.on('will-quit', () => {
    if (quitTimer) { clearTimeout(quitTimer); quitTimer = null }
    unregisterOwn()
  })

  registerShortcutsIpc.api = {
    applyShortcuts: applyShortcuts,
    readPersistedShortcuts: readPersistedShortcuts,
    normalizeCombo: normalizeCombo,
    defaults: DEFAULT_SHORTCUTS,
    current: () => current,
    registered: () => registered,
    ids: OWN_IDS
  }
  return registerShortcutsIpc.api
}

module.exports = { registerShortcutsIpc }
