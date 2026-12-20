/* Undula v3 · 辅助窗口宿主（aux-window-agent）
 * Electron 下图钉分离 = 真正的独立 OS 窗口（BrowserWindow，可移出主窗口 / 置顶 / 缩放），
 * 本文件负责主窗口侧的全部桥接工作：
 *   1) 分离时隐藏主窗口内对应组件（#queue / #lyricPanel / #playerBar），收回时重新嵌入；
 *   2) 主 → 辅：主题、置顶、曲目、队列、歌词、播放状态、进度、音量、模式、收藏（IPC 中继）；
 *   3) 辅 → 主：播放/暂停、上一首/下一首、seek、音量、模式、收藏、队列点歌/删除、置顶、收回；
 *   4) 辅助窗口被系统关闭（Alt+F4 / 任务栏）时把组件嵌回主窗口。
 * 浏览器（无 preload）不启用本文件：win-shell.js 继续使用原有 DOM 浮窗回退。
 * 依赖：core.js 的 X、player.js 的 Player、win-shell.js 的 XY.Windows（__restoreAuxDom）。
 */
(function () {
  'use strict'

  var X = window.XY
  if (!X) return
  var API = window.xyDesktop && window.xyDesktop.aux
  if (!API || !API.available) return

  /* kind 使用系统内部命名；win-shell 使用 queue/lyric/player 三个窗口名 */
  var KINDS = ['queue', 'lyricPanel', 'playerBar']
  var SEL = { queue: '#queue', lyricPanel: '#lyricPanel', playerBar: '#playerBar' }
  var AOT_KEY = { queue: 'queue', lyricPanel: 'lyricPanel', playerBar: 'playerBar' }
  var PIN_KEY = { queue: 'queue', lyricPanel: 'lyric', playerBar: 'player' }
  var WIN_NAME = { queue: 'queue', lyricPanel: 'lyric', playerBar: 'player' }
  var ALIAS = {
    queue: 'queue', lyric: 'lyricPanel', lyricpanel: 'lyricPanel', lyricPanel: 'lyricPanel',
    player: 'playerBar', playerbar: 'playerBar', playerBar: 'playerBar'
  }
  var THEME_ALIAS = { night: 'tide', day: 'dawn', jade: 'abyss', rouge: 'dusk', mountain: 'aurora' }
  var THEMES = { tide: 1, dawn: 1, dusk: 1, abyss: 1, aurora: 1 }
  var TICK_MS = 250

  var mounted = { queue: false, lyricPanel: false, playerBar: false }
  var pumpTimer = null
  var queueDirty = true
  var lastBaseSig = ''
  var lastLyricRef = null
  var lastLyricLen = -1
  var styleInjected = false
  var listenersBound = false
  var lastTrackId = ''

  function normalizeKind (name) {
    var key = String(name == null ? '' : name)
    return ALIAS[key] || ALIAS[key.toLowerCase()] || ''
  }
  function cfg () { return (X.cfg && X.cfg()) || {} }
  function pinCfg () { return cfg().windowPin || {} }
  function aotCfg () { return cfg().alwaysOnTop || {} }
  function player () { return window.Player }
  function anyMounted () {
    for (var i = 0; i < KINDS.length; i++) if (mounted[KINDS[i]]) return true
    return false
  }
  function normalizeTheme (id) {
    id = String(id == null ? '' : id).trim()
    if (THEME_ALIAS[id]) id = THEME_ALIAS[id]
    if (THEMES[id]) return id
    /* 1.1.0 主题包：已安装的自定义主题 id 原样保留，子窗口收到 id 后自行注入包样式 */
    if (window.UndulaThemePack && typeof window.UndulaThemePack.isPack === 'function' && window.UndulaThemePack.isPack(id)) return id
    return 'tide'
  }
  function clamp01 (v) { return Math.max(0, Math.min(1, Number(v) || 0)) }

  /* ================= DOM 隐藏 / 恢复 ================= */
  function injectStyle () {
    if (styleInjected || !document.head) return
    styleInjected = true
    var style = document.createElement('style')
    style.setAttribute('data-xy-aux-style', '1')
    style.textContent = '.xy-aux-hidden{display:none!important}'
    document.head.appendChild(style)
  }
  function mainEl (kind) { return document.querySelector(SEL[kind] || '') }
  function hideMainDom (kind) {
    injectStyle()
    var el = mainEl(kind)
    if (el) el.classList.add('xy-aux-hidden')
    if (kind === 'playerBar') document.body.classList.add('xy-pin-player')
  }
  function showMainDom (kind) {
    var el = mainEl(kind)
    if (el) el.classList.remove('xy-aux-hidden')
    if (kind === 'playerBar') document.body.classList.remove('xy-pin-player')
  }

  /* ================= 状态采集 ================= */
  function currentVolume () {
    var P = player()
    var c = cfg()
    var kind = P && P.state ? P.state.kind : 'music'
    var v = kind === 'radio' ? c.volumeRadio : kind === 'video' ? c.volumeVideo : c.volumeMusic
    if (v == null) v = c.volume
    return clamp01(v == null ? 0.75 : v)
  }
  function normalizeTrack (t) {
    if (!t) return null
    return {
      id: t.id == null ? '' : String(t.id),
      name: t.name || '未知曲目',
      artist: t.artist || '',
      album: t.album || '',
      cover: t.cover || '',
      duration: Number(t.duration) || 0,
      local: !!t.local
    }
  }
  function likedFor (track) {
    if (!track) return false
    try { if (window.Fav && window.Fav.has && window.Fav.has(track.id)) return true } catch (e) {}
    try { return !!(window.XY_LIKES && window.XY_LIKES[track.id]) } catch (e) { return false }
  }
  function isLoggedIn () {
    try { return !!(window.API && window.API.isLoggedIn && window.API.isLoggedIn()) } catch (e) { return false }
  }
  function basePayload () {
    var P = player()
    var st = (P && P.state) || {}
    var track = normalizeTrack(P && P.current ? P.current() : null)
    var aot = aotCfg()
    return {
      theme: normalizeTheme(cfg().theme),
      alwaysOnTop: {
        queue: !!aot.queue,
        lyricPanel: !!aot.lyricPanel,
        playerBar: !!aot.playerBar
      },
      track: track,
      liked: likedFor(track),
      playing: !!(P && P.audio && !P.audio.paused),
      mode: st.repeat || 'list',
      speed: Number(st.speed) || 1,
      volume: currentVolume(),
      muted: !!st.muted,
      index: typeof st.index === 'number' ? st.index : -1,
      loggedIn: isLoggedIn()
    }
  }
  function tickPayload () {
    var P = player()
    var audio = P && P.audio
    var st = (P && P.state) || {}
    var position = 0
    var duration = 0
    try { position = Math.max(0, Number(audio && audio.currentTime) || 0) } catch (e) {}
    try { duration = Math.max(0, Number(audio && audio.duration) || 0) } catch (e) {}
    if (!duration && st.track) duration = Math.max(0, Number(st.track.duration) || 0) / 1000
    return {
      playing: !!(audio && !audio.paused),
      position: position,
      duration: duration,
      progress: duration > 0 ? Math.max(0, Math.min(1, position / duration)) : 0,
      index: typeof st.index === 'number' ? st.index : -1,
      lyricIndex: typeof st.lyricIndex === 'number' ? st.lyricIndex : -1,
      volume: currentVolume(),
      muted: !!st.muted,
      mode: st.repeat || 'list',
      at: Date.now()
    }
  }
  function queuePayload () {
    var P = player()
    var st = (P && P.state) || {}
    var list = (st.queue || []).map(function (s) {
      return {
        id: s && s.id != null ? String(s.id) : '',
        name: (s && s.name) || '未知曲目',
        artist: (s && s.artist) || '',
        cover: (s && s.cover) || '',
        duration: Number(s && s.duration) || 0,
        local: !!(s && s.local)
      }
    })
    return { queue: list, index: typeof st.index === 'number' ? st.index : -1 }
  }
  function lyricsPayload () {
    var P = player()
    var st = (P && P.state) || {}
    var list = (st.lyric || []).map(function (l) {
      return { t: Number(l && l.t) || 0, s: (l && l.s) || '', tr: (l && l.tr) || '' }
    })
    return {
      lyrics: list,
      index: typeof st.lyricIndex === 'number' ? st.lyricIndex : -1,
      hasYrc: !!st.hasYrc,
      track: normalizeTrack(P && P.current ? P.current() : null)
    }
  }

  /* ================= 发送 ================= */
  function send (kind, channel, payload) {
    try { API.send(kind, channel, payload) } catch (e) {}
  }
  function sendToMounted (channel, payload, only) {
    KINDS.forEach(function (kind) {
      if (!mounted[kind]) return
      if (only && only !== kind) return
      send(kind, channel, payload)
    })
  }
  function sendBase (kind) {
    var payload = basePayload()
    if (kind) send(kind, 'state', payload)
    else sendToMounted('state', payload)
  }
  function sendTick (kind) { send(kind, 'tick', tickPayload()) }
  function sendQueue (kind) {
    kind = kind || 'queue'
    queueDirty = false
    send(kind, 'queue', queuePayload())
  }
  function sendLyrics (kind) {
    kind = kind || 'lyricPanel'
    send(kind, 'lyrics', lyricsPayload())
  }
  function sendAllTo (kind) {
    sendBase(kind)
    if (kind === 'queue') sendQueue(kind)
    if (kind === 'lyricPanel') sendLyrics(kind)
    sendTick(kind)
  }
  function notify (kind, text) {
    if (!kind) return
    send(kind, 'toast', { text: String(text || '') })
  }

  /* ================= 轮询推送（进度 tick + 低频状态 diff） ================= */
  function pump () {
    if (!anyMounted()) return
    var base = basePayload()
    var sig = JSON.stringify(base)
    if (sig !== lastBaseSig) {
      lastBaseSig = sig
      sendToMounted('state', base)
      if (base.track) lastTrackId = base.track.id
    }
    if (mounted.queue && queueDirty) sendQueue('queue')
    if (mounted.lyricPanel) {
      var P = player()
      var lyric = (P && P.state && P.state.lyric) || []
      if (lyric !== lastLyricRef || lyric.length !== lastLyricLen) {
        lastLyricRef = lyric
        lastLyricLen = lyric.length
        sendLyrics('lyricPanel')
      }
    }
    sendToMounted('tick', tickPayload())
  }
  function startPump () {
    if (pumpTimer) return
    pumpTimer = setInterval(pump, TICK_MS)
    if (pumpTimer.unref) { try { pumpTimer.unref() } catch (e) {} }
    pump()
  }
  function stopPumpIfIdle () {
    if (anyMounted() || !pumpTimer) return
    clearInterval(pumpTimer)
    pumpTimer = null
    lastBaseSig = ''
  }

  /* ================= 分离 / 收回 ================= */
  function detach (name, opts) {
    opts = opts || {}
    var kind = normalizeKind(name)
    if (!kind) return false
    if (mounted[kind]) {
      /* 已挂载但窗口可能已被系统关闭（关闭标/Alt+F4/崩溃）：以主进程状态为准，
       * 如果实际没有窗口则清理陈旧状态后重新创建，避免第二次图钉分离无窗口。 */
      Promise.resolve(API.state && API.state()).then(function (state) {
        var open = !!(state && state.open && state.open[kind])
        if (open) { if (opts.focus !== false) { try { API.focus(kind) } catch (e) {} } return }
        mounted[kind] = false
        showMainDom(kind)
        stopPumpIfIdle()
        detach(name, opts)
      }).catch(function () {
        mounted[kind] = false
        detach(name, opts)
      })
      return true
    }
    mounted[kind] = true
    hideMainDom(kind)
    queueDirty = true
    lastLyricRef = null
    lastLyricLen = -1
    lastBaseSig = ''
    startPump()
    var focus = opts.focus !== false
    Promise.resolve(API.open(kind, { focus: focus })).then(function (res) {
      var state = res && res.state
      var open = !!(state && state.open && state.open[kind])
      /* 打开过程中用户又点了收回：丢弃这次打开结果，避免残留窗口 */
      if (!mounted[kind]) {
        try { API.close(kind) } catch (e) {}
        return
      }
      if (!open) {
        mounted[kind] = false
        showMainDom(kind)
        stopPumpIfIdle()
        restoreToLayout(kind)
        return
      }
      sendAllTo(kind)
    }).catch(function () {
      mounted[kind] = false
      showMainDom(kind)
      stopPumpIfIdle()
      restoreToLayout(kind)
    })
    return true
  }
  function restoreToLayout (kind) {
    var W = window.XY.Windows
    if (!W || typeof W.__restoreAuxDom !== 'function') return
    try { W.__restoreAuxDom(WIN_NAME[kind], { animate: kind === 'playerBar' }) } catch (e) {}
  }
  function finishRestore (kind) {
    if (!mounted[kind]) return
    mounted[kind] = false
    showMainDom(kind)
    stopPumpIfIdle()
    restoreToLayout(kind)
  }
  function reattach (kind) {
    kind = normalizeKind(kind)
    if (!kind) return false
    if (!mounted[kind]) {
      showMainDom(kind)
      return true
    }
    /* 先标记为已收回：主进程 xy:aux-state（closed）回调不再重复恢复 */
    mounted[kind] = false
    showMainDom(kind)
    stopPumpIfIdle()
    Promise.resolve(API.close(kind)).then(function () {
      restoreToLayout(kind)
    }).catch(function () {
      restoreToLayout(kind)
    })
    return true
  }
  function focus (kind) {
    kind = normalizeKind(kind)
    if (!kind) return false
    try { API.focus(kind) } catch (e) {}
    return true
  }

  /* ================= 辅助窗口指令 ================= */
  function ensureQueueRows () {
    var P = player()
    try { if (P && P.renderQueue) P.renderQueue() } catch (e) {}
  }
  function queueRow (index) {
    return document.querySelector('#queueList .row[data-qi="' + Number(index) + '"]')
  }
  function playQueueIndex (value) {
    var idx = Number(value)
    if (!(idx >= 0)) return
    if (!queueRow(idx)) ensureQueueRows()
    var row = queueRow(idx)
    if (row) { row.click(); return }
    var P = player()
    try {
      if (P && P.state && P.state.queue && P.state.queue[idx] && P.playList) {
        P.playList(P.state.queue, idx)
      }
    } catch (e) {}
  }
  function removeQueueIndex (value) {
    var idx = Number(value)
    if (!(idx >= 0)) return
    if (!queueRow(idx)) ensureQueueRows()
    var del = document.querySelector('#queueList [data-qdel="' + idx + '"]')
    if (del) { del.click(); return }
    var P = player()
    try {
      if (P && P.state && Array.isArray(P.state.queue) && idx < P.state.queue.length) {
        P.state.queue.splice(idx, 1)
        if (P.state.index >= P.state.queue.length) P.state.index = P.state.queue.length - 1
        if (P.renderQueue) P.renderQueue()
        queueDirty = true
      }
    } catch (e) {}
  }
  function toggleLike (kind) {
    var P = player()
    var track = P && P.current ? P.current() : null
    if (!track) { notify(kind, '当前没有播放歌曲'); return }
    if (!isLoggedIn()) { notify(kind, '登录后才能收藏歌曲'); return }
    if (P && P.likeCurrent) { try { P.likeCurrent() } catch (e) {} }
  }
  function toggleAot (kind) {
    var key = AOT_KEY[kind]
    if (!key) return
    var W = window.XY.Windows
    var cur = !!aotCfg()[key]
    if (W && W.setAlwaysOnTop) { try { W.setAlwaysOnTop(key, !cur) } catch (e) {} }
    else { try { API.setAlwaysOnTop(kind, !cur) } catch (e) {} }
  }
  function handleCommand (msg) {
    if (!msg || !msg.kind) return
    var kind = normalizeKind(msg.kind)
    if (!kind) return
    var action = String(msg.action || '')
    var value = msg.value
    var P = player()
    try {
      switch (action) {
        case 'toggle': if (P && P.toggle) P.toggle(); break
        case 'play': if (P && P.audio && P.audio.paused && P.toggle) P.toggle(); break
        case 'pause': if (P && P.audio && !P.audio.paused && P.toggle) P.toggle(); break
        case 'prev': if (P && P.prev) P.prev(); break
        case 'next': if (P && P.next) P.next(); break
        case 'seek': if (P && P.seek) P.seek(clamp01(value)); break
        case 'seek-time':
          if (P && P.audio && P.audio.duration > 0) {
            P.audio.currentTime = Math.max(0, Math.min(Number(value) || 0, P.audio.duration))
          }
          break
        case 'volume': if (P && P.setVolume) P.setVolume(clamp01(value)); break
        case 'mute': if (P && P.toggleMute) P.toggleMute(); break
        case 'mode-cycle': if (P && P.cyclePlayMode) P.cyclePlayMode(); break
        case 'set-mode': if (P && P.setRepeat) P.setRepeat(String(value || '')); break
        case 'like': toggleLike(kind); break
        case 'queue-play': playQueueIndex(value); break
        case 'queue-remove': removeQueueIndex(value); break
        case 'aot-toggle': toggleAot(kind); break
        case 'close': {
          var W = window.XY.Windows
          if (W && W.close) W.close(WIN_NAME[kind])
          else reattach(kind)
          break
        }
        /* 辅助窗口 beforeunload 时主动上报（系统关闭/刷新兜底）：立即把组件嵌回主窗口 */
        case 'closed': finishRestore(kind); break
        default: break
      }
    } catch (e) {}
    pump()
  }

  /* ================= 主进程窗口状态（打开/关闭） ================= */
  function handleState (state, initial) {
    if (!state || !state.open) return
    KINDS.forEach(function (kind) {
      var open = !!state.open[kind]
      if (initial) {
        if (open && !mounted[kind]) {
          /* 主窗口刷新后辅助窗口仍开着：重新挂载（继续隐藏组件 + 恢复通信） */
          mounted[kind] = true
          hideMainDom(kind)
          startPump()
          sendAllTo(kind)
        } else if (!open && mounted[kind]) {
          finishRestore(kind)
        }
        return
      }
      if (!open && mounted[kind]) finishRestore(kind)
    })
    /* 空转时停止轮询 */
    stopPumpIfIdle()
  }

  /* ================= 初始化 ================= */
  function bind () {
    if (listenersBound) return
    listenersBound = true
    if (API.onReady) {
      API.onReady(function (msg) {
        var kind = normalizeKind(msg && msg.kind)
        if (!kind || !mounted[kind]) return
        sendAllTo(kind)
      })
    }
    if (API.onState) API.onState(function (state) { handleState(state, false) })
    if (API.onCommand) API.onCommand(handleCommand)
    var P = player()
    if (P && P.on) {
      try {
        P.on('queue', function () { queueDirty = true; if (mounted.queue) pump() })
        P.on('track', function () { lastBaseSig = ''; pump() })
        P.on('play', function () { pump() })
        P.on('pause', function () { pump() })
      } catch (e) {}
    }
    document.addEventListener('xy:like', function () { pump() })
    document.addEventListener('xy:theme', function () { pump() })
    document.addEventListener('xy:alwaysontop', function () { pump() })
    if (API.state) {
      Promise.resolve(API.state()).then(function (state) {
        handleState(state, true)
        /* 上次渲染进程异常退出遗留的孤儿辅助窗口：配置里没分离就关掉 */
        KINDS.forEach(function (kind) {
          if (state && state.open && state.open[kind] && !pinCfg()[PIN_KEY[kind]]) {
            try { API.close(kind) } catch (e) {}
          }
        })
      }).catch(function () {})
    }
  }

  window.XY.AuxHost = {
    available: function () { return true },
    detach: detach,
    reattach: reattach,
    restore: finishRestore,
    focus: focus,
    isDetached: function (name) { var kind = normalizeKind(name); return !!(kind && mounted[kind]) },
    applyAlwaysOnTop: function (aot) {
      aot = aot || aotCfg()
      KINDS.forEach(function (kind) {
        try { API.setAlwaysOnTop(kind, !!aot[AOT_KEY[kind]]) } catch (e) {}
      })
    },
    command: handleCommand,
    state: function () {
      return {
        mounted: { queue: !!mounted.queue, lyricPanel: !!mounted.lyricPanel, playerBar: !!mounted.playerBar },
        base: basePayload()
      }
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind)
  else bind()
})();
