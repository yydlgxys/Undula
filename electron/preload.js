const { contextBridge, ipcRenderer } = require('electron')

// 主进程启动完成后才能拿到端口；同步取一次，保证页面首屏即可用
let ports = {}
try { ports = ipcRenderer.sendSync('xy:status-sync') || {} } catch (e) { ports = {} }

// 用主进程状态文件恢复页面存储（端口变化 / 浏览器缓存被清理时登录态不丢）
try {
  const saved = ipcRenderer.sendSync('xy:state-sync') || {}
  if (saved && typeof saved === 'object') {
    Object.keys(saved).forEach((key) => {
      try {
        if (typeof saved[key] === 'string' && localStorage.getItem(key) == null) localStorage.setItem(key, saved[key])
      } catch (err) {}
    })
  }
} catch (err) {}

contextBridge.exposeInMainWorld('__APP_BOOT__', {
  isElectron: true,
  localBase: '/api',
  ports: ports,
  platform: process.platform,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node
  }
})

/* ---------- 下载管理桥（play-agent 的 electron/download-ipc.js） ----------
 * 主进程通道：xy:download（action, payload），进度事件：xy:download-event
 * 渲染层用法：window.xyDownloads.send('task'|'list'|'busy'|'cancel'|'resume'|'remove'|'clear-done', payload) */
contextBridge.exposeInMainWorld('xyDownloads', {
  available: true,
  send: (action, payload) => ipcRenderer.invoke('xy:download', String(action || 'list'), payload || {}),
  on: (cb) => {
    const handler = (event, d) => { try { cb(d) } catch (e) {} }
    ipcRenderer.on('xy:download-event', handler)
    return () => ipcRenderer.removeListener('xy:download-event', handler)
  }
})

contextBridge.exposeInMainWorld('xyDesktop', {
  /* 直接下载（player.js 的兜底入口）：转成 download-ipc 的 task 动作，统一走断点续传/标签写入 */
  download: (url, name) => {
    const raw = String(name || '')
    const m = /\.(mp3|flac|m4a|aac|ogg|opus|wav|ape|wma|aiff)$/i.exec(raw)
    const ext = m ? m[0].toLowerCase() : ''
    const base = ext ? raw.slice(0, -ext.length) : raw
    return ipcRenderer.invoke('xy:download', 'task', {
      url: String(url || ''),
      name: base || 'undula-track',
      ext: ext || undefined
    })
  },
  saveState: (patch) => ipcRenderer.invoke('xy:state-save', patch),
  status: () => ipcRenderer.invoke('xy:status'),
  restartApi: () => ipcRenderer.invoke('xy:restart-api'),
  openExternal: (url) => ipcRenderer.invoke('xy:open-external', url),

  /* ---------- 无边框窗口的交通灯 ---------- */
  window: {
    close: () => ipcRenderer.invoke('xy:win', 'close'),
    min: () => ipcRenderer.invoke('xy:win', 'min'),
    max: () => ipcRenderer.invoke('xy:win', 'max'),
    fullscreen: () => ipcRenderer.invoke('xy:win', 'fullscreen'),
    /* 主窗口强制置顶（设置里的「主界面」开关） */
    alwaysOnTop: (on) => ipcRenderer.invoke('xy:always-on-top', 'main', !!on),
    show: () => ipcRenderer.invoke('xy:win-show', '')
  },

  /* ---------- 子窗口统一入口（win-agent 维护；供 XY.Windows / 全局快捷键调用） ---------- */
  win: {
    /* scope: 'main' | 'desktopLyric' | 'queue' | 'lyricPanel' | 'playerBar'（后三者写页面浮窗层级） */
    setAlwaysOnTop: (scope, flag) => ipcRenderer.invoke('xy:always-on-top', String(scope || 'main'), !!flag),
    show: () => ipcRenderer.invoke('xy:win-show', ''),
    close: () => ipcRenderer.invoke('xy:win', 'close'),
    min: () => ipcRenderer.invoke('xy:win', 'min'),
    max: () => ipcRenderer.invoke('xy:win', 'max')
  },

  windows: {
    setAlwaysOnTop: (scope, flag) => ipcRenderer.invoke('xy:always-on-top', String(scope || 'main'), !!flag),
    show: () => ipcRenderer.invoke('xy:win-show', '')
  },

  /* ---------- 全局快捷键（interaction-agent 的 electron/shortcuts-ipc.js） ---------- */
  shortcuts: {
    /* 下发快捷键配置：{ topWindow: 'Ctrl+Alt+T', favorite: 'Ctrl+Alt+F', ... } */
    apply: (cfg) => ipcRenderer.invoke('xy:shortcuts-apply', cfg || {}),
    get: () => ipcRenderer.invoke('xy:shortcuts-get'),
    quit: () => ipcRenderer.invoke('xy:app-quit'),
    /* 主进程触发「置顶并唤起主窗口」 */
    onTop: (cb) => {
      const h = () => { try { cb() } catch (e) {} }
      ipcRenderer.on('xy:shortcut-top', h)
      return () => ipcRenderer.removeListener('xy:shortcut-top', h)
    },
    /* 主进程触发「收藏当前媒体」 */
    onFavorite: (cb) => {
      const h = () => { try { cb() } catch (e) {} }
      ipcRenderer.on('xy:shortcut-favorite', h)
      return () => ipcRenderer.removeListener('xy:shortcut-favorite', h)
    }
  },

  /* ---------- 本地媒体（用户自选文件夹） ---------- */
  media: {
    toUrl: (p) => '/xy-media?path=' + encodeURIComponent(String(p || '')),
    config: () => ipcRenderer.invoke('xy:media-config'),
    setConfig: (patch) => ipcRenderer.invoke('xy:media-config-set', patch),
    pickFolder: (kind) => ipcRenderer.invoke('xy:media-pick', kind),
    scan: (dir) => ipcRenderer.invoke('xy:media-scan', dir)
  },

  /* ---------- 桌面歌词（Electron 独立置顶窗口） ---------- */
  desktopLyric: {
    open: () => ipcRenderer.invoke('xy:lyric-open'),
    close: () => ipcRenderer.invoke('xy:lyric-close'),
    toggle: () => ipcRenderer.invoke('xy:lyric-toggle'),
    isOpen: () => ipcRenderer.invoke('xy:lyric-is-open'),
    setLocked: (locked) => ipcRenderer.invoke('xy:lyric-lock', !!locked),
    lock: () => ipcRenderer.invoke('xy:lyric-lock', true),
    unlock: () => ipcRenderer.invoke('xy:lyric-lock', false),

    /* 锁定态鼠标穿透热区：true=指针进入锁定按钮热区（临时关闭穿透，并上报热区 rect 供主进程巡检），
     * false=离开（恢复穿透） */
    setLockHover: (hovering, rect) => {
      const r = rect && typeof rect === 'object'
        ? { x: Number(rect.x), y: Number(rect.y), w: Number(rect.w), h: Number(rect.h) }
        : null
      ipcRenderer.send('xy:lyric-hover', !!hovering, r)
    },
    send: (data) => ipcRenderer.send('xy:lyric-data', data),
    control: (action) => ipcRenderer.send('xy:lyric-control', action),
    ready: () => ipcRenderer.send('xy:lyric-ready'),
    onData: (cb) => {
      const handler = (event, data) => { try { cb(data) } catch (e) {} }
      ipcRenderer.on('xy:lyric-data', handler)
      return () => ipcRenderer.removeListener('xy:lyric-data', handler)
    },
    onState: (cb) => {
      const handler = (event, st) => { try { cb(st) } catch (e) {} }
      ipcRenderer.on('xy:lyric-state', handler)
      return () => ipcRenderer.removeListener('xy:lyric-state', handler)
    },
    onControl: (cb) => {
      const handler = (event, action) => { try { cb(action) } catch (e) {} }
      ipcRenderer.on('xy:lyric-control', handler)
      return () => ipcRenderer.removeListener('xy:lyric-control', handler)
    },
    /* 主进程兜底恢复穿透（游标已离开热区/渲染层心跳超时）时通知渲染层清掉 hover 状态 */
    onLockHoverReset: (cb) => {
      const handler = () => { try { cb() } catch (e) {} }
      ipcRenderer.on('xy:lyric-hover-reset', handler)
      return () => ipcRenderer.removeListener('xy:lyric-hover-reset', handler)
    },

    /* ---------- 主题同步（桌面歌词只跟主窗口主题走，无独立配色） ---------- */
    /* 主窗口调用：把当前主题推给主进程，再广播到桌面歌词窗口 */
    setTheme: (theme) => ipcRenderer.send('xy:theme', String(theme || '')),
    /* 桌面歌词窗口调用：启动时取一次当前主题 */
    getTheme: () => ipcRenderer.invoke('xy:theme-get'),
    /* 桌面歌词窗口调用：订阅主题切换 */
    onTheme: (cb) => {
      const handler = (event, theme) => { try { cb(theme) } catch (e) {} }
      ipcRenderer.on('xy:theme', handler)
      return () => ipcRenderer.removeListener('xy:theme', handler)
    }
  },
  /* ---------- 辅助窗口（播放列表 / 歌词侧栏 / 底栏播放控件，aux-window-agent） ----------
   * 主窗口：open / close / focus / state / setAlwaysOnTop / send / onCommand / onState / onReady
   * 辅助窗口：ready / control / resize / onMessage / onTheme / getTheme / query(kind)
   * 运行在 BrowserWindow（web/aux-window.html?kind=...）时通过 preload 与主进程通信，
   * 浏览器直接打开 aux-window.html 时 preload 不存在，页面自动退回 BroadcastChannel（演示/验证用）。 */
  aux: (function () {
    let pageKind = ''
    try {
      const m = /[?&]kind=([^&]+)/.exec(String(window.location.search || ''))
      pageKind = m ? decodeURIComponent(m[1]) : ''
    } catch (err) { pageKind = '' }
    return {
      available: true,
      kind: pageKind,
      query: (name) => {
        try {
          const key = String(name || '').replace(/[^a-zA-Z0-9_-]/g, '')
          const m = new RegExp('[?&]' + key + '=([^&]*)').exec(String(window.location.search || ''))
          return m ? decodeURIComponent(m[1]) : ''
        } catch (err) { return '' }
      },
      open: (kind, opts) => ipcRenderer.invoke('xy:aux-open', String(kind || ''), opts || {}),
      close: (kind) => ipcRenderer.invoke('xy:aux-close', String(kind || '')),
      focus: (kind) => ipcRenderer.invoke('xy:aux-focus', String(kind || '')),
      state: () => ipcRenderer.invoke('xy:aux-state'),
      setAlwaysOnTop: (kind, flag) => ipcRenderer.invoke('xy:aux-always-on-top', String(kind || ''), !!flag),
      send: (kind, channel, payload) => ipcRenderer.send('xy:aux-send', String(kind || ''), String(channel || ''), payload),
      control: (kind, action, value) => ipcRenderer.send('xy:aux-command', String(kind || ''), String(action || ''), value),
      ready: (kind) => ipcRenderer.send('xy:aux-ready', String(kind || pageKind)),
      resize: (kind, size) => ipcRenderer.send('xy:aux-resize', String(kind || pageKind), size || {}),
      onMessage: (cb) => {
        const handler = (event, msg) => { try { cb(msg) } catch (e) {} }
        ipcRenderer.on('xy:aux-message', handler)
        return () => ipcRenderer.removeListener('xy:aux-message', handler)
      },
      onCommand: (cb) => {
        const handler = (event, msg) => { try { cb(msg) } catch (e) {} }
        ipcRenderer.on('xy:aux-command', handler)
        return () => ipcRenderer.removeListener('xy:aux-command', handler)
      },
      onState: (cb) => {
        const handler = (event, st) => { try { cb(st) } catch (e) {} }
        ipcRenderer.on('xy:aux-state', handler)
        return () => ipcRenderer.removeListener('xy:aux-state', handler)
      },
      onReady: (cb) => {
        const handler = (event, msg) => { try { cb(msg) } catch (e) {} }
        ipcRenderer.on('xy:aux-ready', handler)
        return () => ipcRenderer.removeListener('xy:aux-ready', handler)
      },
      setTheme: (theme) => ipcRenderer.send('xy:theme', String(theme || '')),
      getTheme: () => ipcRenderer.invoke('xy:theme-get'),
      onTheme: (cb) => {
        const handler = (event, theme) => { try { cb(theme) } catch (e) {} }
        ipcRenderer.on('xy:theme', handler)
        return () => ipcRenderer.removeListener('xy:theme', handler)
      }
    }
  })(),

  onStatus: (cb) => {
    const handler = (event, s) => { try { cb(s) } catch (e) {} }
    ipcRenderer.on('xy:status', handler)
    return () => ipcRenderer.removeListener('xy:status', handler)
  }
})
