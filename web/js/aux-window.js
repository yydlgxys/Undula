/* Undula v3 · 辅助窗口页面（aux-window-agent）
 * 独立 BrowserWindow 内只渲染一个组件（播放列表 / 歌词侧栏 / 底栏播放控件），
 * 不加载 player.js / api.js 等播放器模块，本身不构造任何音频对象。
 *
 * 通信：
 *  - Electron：preload 的 window.xyDesktop.aux（IPC <-> 主进程 <-> 主窗口）
 *      收：{ kind, channel: 'state'|'tick'|'queue'|'lyrics'|'toast', payload }
 *      发：control(kind, action, value)
 *  - 浏览器（无 preload）：同源 BroadcastChannel('undula-aux') 回退，便于本地验证页面与协议。
 *    ?demo=1 本地演示数据；?host=1 内置测试宿主（发数据 + 记录收到的控制，供 E2E/手工验证）。
 */
(function () {
  'use strict'

  var THEME_ALIAS = { night: 'tide', day: 'dawn', jade: 'abyss', rouge: 'dusk', mountain: 'aurora' }
  var THEMES = { tide: 1, dawn: 1, dusk: 1, abyss: 1, aurora: 1 }
  var MODE_LABEL = { list: '列表循环', one: '单曲循环', shuffle: '随机播放' }
  var KIND_LABEL = { queue: '播放列表', lyricPanel: '歌词侧栏', playerBar: '底栏播放控件' }
  var KIND_ALIAS = {
    queue: 'queue', lyric: 'lyricPanel', lyricpanel: 'lyricPanel', lyricPanel: 'lyricPanel',
    player: 'playerBar', playerbar: 'playerBar', playerBar: 'playerBar'
  }
  var CFG_KEY = 'undula.config.v1'

  function parseQuery () {
    var out = {}
    try {
      String(location.search || '').replace(/^\?/, '').split('&').forEach(function (kv) {
        if (!kv) return
        var i = kv.indexOf('=')
        var k = i < 0 ? kv : kv.slice(0, i)
        var v = i < 0 ? '' : kv.slice(i + 1)
        if (k) out[decodeURIComponent(k)] = decodeURIComponent(v)
      })
    } catch (e) {}
    return out
  }
  var PARAMS = parseQuery()
  var KIND = KIND_ALIAS[PARAMS.kind] || 'queue'
  var MODE = PARAMS.demo === '1' ? 'demo' : (PARAMS.host === '1' ? 'host' : 'live')
  var API = window.xyDesktop && window.xyDesktop.aux
  var BC = null
  var LOCAL = null

  function $ (sel) { return document.querySelector(sel) }
  function esc (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
    })
  }
  function normalizeTheme (id) {
    id = String(id == null ? '' : id).trim()
    if (THEME_ALIAS[id]) id = THEME_ALIAS[id]
    if (THEMES[id]) return id
    /* 1.1.0 主题包：已安装的自定义主题 id 原样保留，交由 UndulaThemePack.apply 注入样式 */
    if (window.UndulaThemePack && typeof window.UndulaThemePack.isPack === 'function' && window.UndulaThemePack.isPack(id)) return id
    return 'tide'
  }
  function fmtTime (sec) {
    sec = Math.max(0, Math.floor(Number(sec) || 0))
    var m = Math.floor(sec / 60)
    var s = sec % 60
    return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s
  }
  function fallbackChar (title) {
    var t = String(title || '').trim()
    return t ? t.slice(0, 1) : '音'
  }
  function picUrl (u, size) {
    if (!u) return ''
    var s = String(u).trim()
    if (!s) return ''
    if (/^(data:|blob:|\/xy-media)/i.test(s)) return s
    if (s.indexOf('//') === 0) s = 'https:' + s
    s = s.replace(/^http:\/\//i, 'https://')
    if (!/[?]/.test(s) && size) s += '?param=' + size + 'y' + size
    return s
  }
  function coverHTML (src, name, cls) {
    var url = picUrl(src, 80)
    return '<div class="' + cls + '">' +
      (url ? '<img src="' + esc(url) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">' : '') +
      '<span>' + esc(fallbackChar(name)) + '</span></div>'
  }
  function wireImages (root) {
    if (!root) return
    var imgs = root.querySelectorAll('img')
    for (var i = 0; i < imgs.length; i++) wireImg(imgs[i])
  }
  function wireImg (img) {
    if (!img || img.__auxWired) return
    img.__auxWired = true
    var done = function () { if (img.naturalWidth > 0) img.classList.add('ok') }
    img.addEventListener('load', done)
    img.addEventListener('error', function () { img.removeAttribute('src') })
    if (img.complete) { done() } else { setTimeout(done, 600) }
  }

  /* ================= 主题 ================= */
  function readCfgTheme () {
    try {
      var cfg = JSON.parse(localStorage.getItem(CFG_KEY) || '{}')
      return normalizeTheme(cfg && cfg.theme)
    } catch (e) { return 'tide' }
  }
  function applyTheme (id) {
    /* 1.1.0 主题包：由 UndulaThemePack.apply 注入包样式并返回 base 主题 id */
    var base = id
    if (window.UndulaThemePack && window.UndulaThemePack.apply) base = window.UndulaThemePack.apply(id)
    document.documentElement.setAttribute('data-theme', base)
  }

  /* ================= 视图 ================= */
  function showView () {
    var map = { queue: '#viewQueue', lyricPanel: '#viewLyric', playerBar: '#viewPlayer' }
    Object.keys(map).forEach(function (kind) {
      var el = $(map[kind])
      if (el) el.hidden = kind !== KIND
    })
    document.body.setAttribute('data-kind', KIND)
    document.title = 'Undula · ' + (KIND_LABEL[KIND] || '辅助窗口')
    var hint = $('#auxHint')
    if (hint) hint.hidden = true
  }

  /* ================= 状态缓存 ================= */
  var state = {
    track: null, queue: [], index: -1, lyrics: [], lyricIndex: -1,
    playing: false, position: 0, duration: 0, progress: 0,
    volume: 0.75, muted: false, mode: 'list', liked: false,
    theme: '', alwaysOnTop: {}, loggedIn: false
  }
  var lastPaint = { pct: -1, cur: '', dur: '', playing: null, mode: null, vol: -1, muted: null, index: -2, lyricIndex: -2 }

  /* ================= 渲染：共用 ================= */
  function paintPlaying (playing) {
    if (lastPaint.playing === playing) return
    lastPaint.playing = !!playing
    /* 主题（aux-theme.css）用：播放/暂停态驱动 HUD 呼吸灯与按钮状态 */
    document.body.classList.toggle('is-playing', !!playing)
    document.body.classList.toggle('is-paused', !playing)
    var icon = playing ? '#i-pause' : '#i-play'
    var ids = ['#pbPlay', '#lyricPlay']
    ids.forEach(function (sel) {
      var b = $(sel)
      if (b) b.innerHTML = '<svg class="ico"><use href="' + icon + '"></use></svg>'
    })
  }
  function paintProgress (progress, position, duration) {
    var pct = Math.max(0, Math.min(1, Number(progress) || 0))
    var cur = fmtTime(position)
    var dur = fmtTime(duration)
    if (Math.abs(pct - lastPaint.pct) > 0.002) {
      lastPaint.pct = pct
      var fills = document.querySelectorAll('.aux-progress > i')
      for (var i = 0; i < fills.length; i++) fills[i].style.width = (pct * 100).toFixed(2) + '%'
    }
    if (lastPaint.cur !== cur) {
      lastPaint.cur = cur
      var a = $('#pbCur'); if (a) a.textContent = cur
      var c = $('#lyricTime'); if (c) c.textContent = cur
    }
    if (lastPaint.dur !== dur) {
      lastPaint.dur = dur
      var b = $('#pbDur'); if (b) b.textContent = dur
    }
  }
  function paintVolume (volume, muted) {
    var v = muted ? 0 : Math.max(0, Math.min(1, Number(volume)))
    if (Math.abs(v - lastPaint.vol) > 0.005) {
      lastPaint.vol = v
      var fill = $('#pbVol > i')
      if (fill) fill.style.width = (v * 100).toFixed(1) + '%'
    }
    if (lastPaint.muted !== !!muted) {
      lastPaint.muted = !!muted
      var btn = $('#pbMute')
      if (btn) {
        btn.innerHTML = '<svg class="ico"><use href="' + (muted ? '#i-mute' : '#i-volume') + '"></use></svg>'
        btn.classList.toggle('on', !!muted)
      }
    }
  }
  function paintMode (mode) {
    if (lastPaint.mode === mode) return
    lastPaint.mode = mode
    var btn = $('#pbMode')
    if (!btn) return
    var icon = mode === 'one' ? '#i-repeat-one' : mode === 'shuffle' ? '#i-shuffle' : '#i-repeat'
    var label = MODE_LABEL[mode] || MODE_LABEL.list
    btn.innerHTML = '<svg class="ico"><use href="' + icon + '"></use></svg>'
    btn.title = label + '（点击切换）'
    btn.classList.toggle('on', mode !== 'list')
  }
  function paintAot (aot) {
    if (!aot) return
    var on = !!aot[KIND]
    var btn = document.querySelector('.aux-aot')
    if (btn) {
      btn.classList.toggle('on', on)
      btn.title = on ? '取消置顶此窗口' : '置顶此窗口'
      btn.setAttribute('aria-label', btn.title)
    }
  }
  function paintLike (liked) {
    var btn = $('#pbLike')
    if (!btn) return
    btn.classList.toggle('on', !!liked)
    btn.innerHTML = '<svg class="ico"><use href="#i-heart' + (liked ? '-fill' : '') + '"></use></svg>'
  }
  function paintTrack (track, liked) {
    state.track = track || null
    if (typeof liked === 'boolean') state.liked = liked
    if (KIND === 'playerBar') {
      var img = $('#pbImg')
      var fallback = $('#pbFallback')
      if (img) {
        var url = picUrl(track && track.cover, 200)
        if (url) {
          if (img.getAttribute('src') !== url) img.setAttribute('src', url)
          img.hidden = false
          wireImg(img)
        } else {
          img.removeAttribute('src')
          img.hidden = true
        }
      }
      if (fallback) fallback.textContent = fallbackChar(track && track.name)
      var title = $('#pbTitle')
      if (title) title.textContent = track ? track.name : '未在播放'
      var sub = $('#pbSub')
      if (sub) sub.textContent = track ? (track.artist + (track.album ? ' · ' + track.album : '')) : 'Undula'
      paintLike(!!state.liked)
    } else if (KIND === 'lyricPanel') {
      var head = $('#lyricTitle')
      if (head) head.textContent = track ? track.name : '歌词'
    }
  }

  /* ================= 渲染：播放列表 ================= */
  function renderQueue (queue, index) {
    if (!Array.isArray(queue)) queue = []
    state.queue = queue
    if (typeof index === 'number') state.index = index
    var list = $('#queueList')
    var count = $('#queueCount')
    if (count) count.textContent = queue.length + ' 首'
    if (!list) return
    if (!queue.length) {
      list.innerHTML = '<div class="aux-empty">播放列表是空的<br>在主窗口里点歌后会出现在这里</div>'
      return
    }
    list.innerHTML = queue.map(function (s, i) {
      var title = (s && s.name) || '未知曲目'
      var artist = (s && s.artist) || ''
      return '<div class="q-row' + (i === state.index ? ' playing' : '') + '" data-qi="' + i + '" role="option" aria-selected="' + (i === state.index) + '">' +
        '<span class="q-idx"><span class="q-eq"><i></i><i></i><i></i></span><span class="q-num">' + (i + 1) + '</span></span>' +
        coverHTML(s && s.cover, title, 'q-cover') +
        '<div class="q-main"><div class="q-t">' + esc(title) + '</div><div class="q-s">' + esc(artist) + '</div></div>' +
        '<button class="q-del" data-qdel="' + i + '" type="button" title="从播放列表移除" aria-label="移除"><svg class="ico"><use href="#i-trash"></use></svg></button>' +
        '</div>'
    }).join('')
    wireImages(list)
  }
  function paintQueueIndex (index, force) {
    if (typeof index !== 'number') return
    if (!force && lastPaint.index === index) return
    var list = $('#queueList')
    if (!list) return
    var old = list.querySelector('.q-row.playing')
    if (old) { old.classList.remove('playing'); old.setAttribute('aria-selected', 'false') }
    var row = list.querySelector('.q-row[data-qi="' + index + '"]')
    if (row) {
      row.classList.add('playing')
      row.setAttribute('aria-selected', 'true')
      var box = list.getBoundingClientRect()
      var rect = row.getBoundingClientRect()
      if (rect.top < box.top + 4 || rect.bottom > box.bottom - 4) {
        try { row.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) } catch (e) { row.scrollIntoView() }
      }
    }
    lastPaint.index = index
  }

  /* ================= 渲染：歌词 ================= */
  function renderLyrics (payload) {
    payload = payload || {}
    var lines = Array.isArray(payload.lyrics) ? payload.lyrics : []
    state.lyrics = lines
    var body = $('#lyricBody')
    if (!body) return
    if (!lines.length) {
      body.innerHTML = '<div class="aux-empty">暂无歌词<br>播放有歌词的歌曲后会显示在这里</div>'
      return
    }
    body.innerHTML = lines.map(function (l, i) {
      return '<div class="l-line" data-li="' + i + '" data-t="' + (Number(l.t) || 0) + '">' +
        '<span class="l-s">' + esc(l.s || '') + '</span>' +
        (l.tr ? '<span class="l-tr">' + esc(l.tr) + '</span>' : '') +
        '</div>'
    }).join('')
    lastPaint.lyricIndex = -2
    if (typeof payload.index === 'number') paintLyricIndex(payload.index, true)
  }
  var userScrollAt = 0
  function paintLyricIndex (index, force) {
    if (typeof index !== 'number') return
    if (!force && lastPaint.lyricIndex === index) return
    var body = $('#lyricBody')
    if (!body) return
    var old = body.querySelector('.l-line.on')
    if (old) old.classList.remove('on')
    var node = body.querySelector('.l-line[data-li="' + index + '"]')
    if (node) {
      node.classList.add('on')
      if (Date.now() - userScrollAt > 2600) {
        var target = node.offsetTop - body.clientHeight / 2 + node.clientHeight / 2
        try { body.scrollTo({ top: Math.max(0, target), behavior: 'smooth' }) } catch (e) { body.scrollTop = Math.max(0, target) }
      }
    }
    lastPaint.lyricIndex = index
  }

  /* ================= 消息入口 ================= */
  window.__AUX_VIEW__ = { kind: KIND, mode: MODE }
  window.__AUX_LAST__ = {}
  window.__AUX_COUNT__ = 0
  function applyState (p) {
    if (!p) return
    if (p.theme) { state.theme = p.theme; applyTheme(p.theme) }
    if (p.alwaysOnTop) { state.alwaysOnTop = p.alwaysOnTop; paintAot(p.alwaysOnTop) }
    if ('track' in p) paintTrack(p.track, p.liked)
    if (typeof p.playing === 'boolean') { state.playing = p.playing; paintPlaying(p.playing) }
    if (typeof p.volume === 'number') { state.volume = p.volume; state.muted = !!p.muted; paintVolume(p.volume, p.muted) }
    if (p.mode) { state.mode = p.mode; paintMode(p.mode) }
    if (typeof p.index === 'number') { state.index = p.index; paintQueueIndex(p.index) }
    if (typeof p.loggedIn === 'boolean') state.loggedIn = p.loggedIn
  }
  function applyTick (p) {
    if (!p) return
    if (typeof p.playing === 'boolean') { state.playing = p.playing; paintPlaying(p.playing) }
    if (typeof p.progress === 'number') {
      state.progress = p.progress
      state.position = Number(p.position) || 0
      state.duration = Number(p.duration) || 0
      paintProgress(p.progress, p.position, p.duration)
    }
    if (typeof p.index === 'number') { state.index = p.index; paintQueueIndex(p.index) }
    if (typeof p.lyricIndex === 'number') paintLyricIndex(p.lyricIndex)
    if (typeof p.volume === 'number') paintVolume(p.volume, p.muted)
    if (p.mode) paintMode(p.mode)
  }
  function handleMessage (msg) {
    if (!msg || typeof msg !== 'object') return
    if (msg.kind && msg.kind !== KIND) return
    window.__AUX_COUNT__++
    window.__AUX_LAST__[msg.channel] = msg.payload
    if (msg.channel === 'state') applyState(msg.payload)
    else if (msg.channel === 'tick') applyTick(msg.payload)
    else if (msg.channel === 'queue') renderQueue((msg.payload && msg.payload.queue) || [], msg.payload && msg.payload.index)
    else if (msg.channel === 'lyrics') renderLyrics(msg.payload)
    else if (msg.channel === 'toast') toast(msg.payload && msg.payload.text)
  }

  /* ================= 控制发送 ================= */
  var transport = null
  if (API && API.onMessage) {
    transport = {
      mode: 'ipc',
      onMessage: function (cb) { if (API.onMessage) API.onMessage(cb) },
      control: function (action, value) { try { API.control(KIND, action, value) } catch (e) {} },
      ready: function () { try { API.ready(KIND) } catch (e) {} },
      onTheme: function (cb) { if (API.onTheme) API.onTheme(cb) },
      getTheme: function () { try { return API.getTheme() } catch (e) { return null } },
      resize: function (size) { try { API.resize(KIND, size) } catch (e) {} }
    }
  } else {
    try { BC = new BroadcastChannel('undula-aux') } catch (e) { BC = null }
    transport = {
      mode: BC ? 'bc' : 'none',
      onMessage: function (cb) {
        if (!BC) return
        BC.onmessage = function (ev) {
          var m = ev.data
          if (!m) return
          if (m.type === 'data') cb(m.msg)
          else if (m.type === 'control') { /* host 自己处理 */ }
        }
      },
      control: function (action, value) {
        if (BC) { try { BC.postMessage({ type: 'control', kind: KIND, action: action, value: value }) } catch (e) {} }
      },
      ready: function () {},
      onTheme: function () {},
      getTheme: function () { return null },
      resize: function () {}
    }
  }
  function control (action, value) {
    if (MODE === 'live') { transport.control(action, value); return }
    localControl(action, value)
  }

  /* ================= 本地演示 / 测试宿主 ================= */
  function demoData () {
    return {
      state: {
        theme: normalizeTheme(PARAMS.theme || readCfgTheme()),
        alwaysOnTop: { queue: true, lyricPanel: false, playerBar: false },
        track: { id: 'demo-1', name: '演示曲目 · Undula', artist: '演示歌手', album: '独立辅助窗口', cover: '', duration: 245000, local: false },
        liked: true, playing: true, mode: 'list', speed: 1, volume: 0.72, muted: false, index: 1, loggedIn: true
      },
      queue: [
        { id: '1', name: '第一首歌', artist: '歌手 A', duration: 200000 },
        { id: '2', name: '第二首歌（正在播放）', artist: '歌手 B', duration: 230000 },
        { id: '3', name: '第三首歌', artist: '歌手 C', duration: 180000 },
        { id: '4', name: '第四首歌', artist: '歌手 D', duration: 260000 },
        { id: '5', name: '第五首歌', artist: '歌手 E', duration: 210000 }
      ],
      lyrics: [
        { t: 0, s: '这是一句演示歌词', tr: 'This is a demo lyric line' },
        { t: 8, s: '辅助窗口只渲染歌词', tr: 'The auxiliary window renders lyrics only' },
        { t: 16, s: '跟随主窗口的主题与置顶', tr: 'It follows the main window theme and pin state' },
        { t: 24, s: '播放音频仍然只在主窗口', tr: 'Audio still plays in the main window only' },
        { t: 32, s: '不会发出任何声音', tr: 'This window never makes a sound' }
      ]
    }
  }
  function broadcastLocal (channel, payload) {
    if (!BC) return
    try { BC.postMessage({ type: 'data', msg: { kind: KIND, channel: channel, payload: payload } }) } catch (e) {}
  }
  function paintLocalAll () {
    if (!LOCAL) return
    applyState(LOCAL.state)
    renderQueue(LOCAL.queue, LOCAL.state.index)
    renderLyrics({ lyrics: LOCAL.lyrics, index: LOCAL.state.index >= 0 ? Math.min(LOCAL.state.index, LOCAL.lyrics.length - 1) : -1 })
  }
  function localControl (action, value) {
    if (!LOCAL) return
    var s = LOCAL.state
    if (action === 'toggle') s.playing = !s.playing
    else if (action === 'play') s.playing = true
    else if (action === 'pause') s.playing = false
    else if (action === 'like') s.liked = !s.liked
    else if (action === 'mode' || action === 'mode-cycle') s.mode = s.mode === 'list' ? 'one' : s.mode === 'one' ? 'shuffle' : 'list'
    else if (action === 'seek') { /* 本地演示仅记录 */ }
    else if (action === 'volume') { s.volume = Math.max(0, Math.min(1, Number(value) || 0)); s.muted = s.volume === 0 }
    else if (action === 'mute') s.muted = !s.muted
    else if (action === 'next') s.index = Math.min(LOCAL.queue.length - 1, s.index + 1)
    else if (action === 'prev') s.index = Math.max(0, s.index - 1)
    else if (action === 'queue-play') s.index = Math.max(0, Math.min(LOCAL.queue.length - 1, Number(value) || 0))
    else if (action === 'queue-remove') {
      LOCAL.queue.splice(Number(value) || 0, 1)
      if (s.index >= LOCAL.queue.length) s.index = LOCAL.queue.length - 1
    } else if (action === 'aot-toggle') {
      s.alwaysOnTop[KIND] = !s.alwaysOnTop[KIND]
    } else if (action === 'close') {
      try { window.close() } catch (e) {}
    }
    paintLocalAll()
    broadcastLocal('state', s)
    broadcastLocal('queue', { queue: LOCAL.queue, index: s.index })
  }
  function startLocal (hostMode) {
    LOCAL = demoData()
    paintLocalAll()
    window.__AUX_VIEW__.transport = hostMode ? 'host' : 'demo'
    /* 先把完整快照广播一次，供 BroadcastChannel 端（浏览器验证）收到队列/歌词 */
    broadcastLocal('state', LOCAL.state)
    broadcastLocal('queue', { queue: LOCAL.queue, index: LOCAL.state.index })
    broadcastLocal('lyrics', { lyrics: LOCAL.lyrics, index: 2 })
    if (hostMode) {
      /* 客户端可能晚于宿主加载：周期性重播完整快照（仅浏览器验证模式） */
      window.__AUX_HOST_RESEND__ = setInterval(function () {
        broadcastLocal('state', LOCAL.state)
        broadcastLocal('queue', { queue: LOCAL.queue, index: LOCAL.state.index })
        broadcastLocal('lyrics', { lyrics: LOCAL.lyrics, index: 2 })
      }, 2000)
      window.__AUX_HOST_LOG__ = []
      window.__AUX_HOST_READY__ = true
      if (BC) {
        BC.onmessage = function (ev) {
          var m = ev.data
          if (!m || m.type !== 'control') return
          if (m.kind && m.kind !== KIND) return
          window.__AUX_HOST_LOG__.push({ kind: m.kind, action: m.action, value: m.value == null ? null : m.value, at: Date.now() })
          localControl(m.action, m.value)
        }
      }
      window.__AUX_HOST_SEND__ = function (channel, payload) { broadcastLocal(channel, payload) }
      window.__AUX_HOST_STATE__ = function () { return { state: LOCAL.state, queue: LOCAL.queue, lyrics: LOCAL.lyrics } }
    } else {
      transport.onMessage(handleMessage)
    }
    var t = 42
    var timer = setInterval(function () {
      t = (t + 0.4) % 245
      var tick = {
        playing: LOCAL.state.playing, position: t, duration: 245, progress: t / 245,
        index: LOCAL.state.index, lyricIndex: 2, volume: LOCAL.state.volume,
        muted: LOCAL.state.muted, mode: LOCAL.state.mode
      }
      applyTick(tick)
      broadcastLocal('tick', tick)
    }, 250)
    window.__AUX_LOCAL_TIMER__ = timer
  }

  /* ================= 交互：按钮 ================= */
  var ACT_MAP = {
    close: 'close', aot: 'aot-toggle', toggle: 'toggle', prev: 'prev', next: 'next',
    like: 'like', mode: 'mode-cycle', mute: 'mute'
  }
  function onAct (act) {
    if (act === 'cover') return
    if (act === 'mode' || act === 'mode-cycle') { control('mode-cycle'); return }
    var mapped = ACT_MAP[act] || act
    control(mapped)
  }
  document.addEventListener('click', function (e) {
    var del = e.target.closest('[data-qdel]')
    if (del) {
      e.preventDefault(); e.stopPropagation()
      control('queue-remove', Number(del.getAttribute('data-qdel')))
      return
    }
    var row = e.target.closest('[data-qi]')
    if (row) {
      control('queue-play', Number(row.getAttribute('data-qi')))
      return
    }
    var line = e.target.closest('.l-line[data-li]')
    if (line) {
      control('seek-time', Number(line.getAttribute('data-t')) || 0)
      return
    }
    var actEl = e.target.closest('[data-act]')
    if (actEl) {
      e.preventDefault()
      onAct(actEl.getAttribute('data-act'))
    }
  })

  /* 用户手动滚歌词时，短时间内不强制把当前行居中 */
  var lrc = $('#lyricBody')
  if (lrc) {
    lrc.addEventListener('wheel', function () { userScrollAt = Date.now() }, { passive: true })
    lrc.addEventListener('touchstart', function () { userScrollAt = Date.now() }, { passive: true })
  }

  /* ================= 交互：进度 / 音量拖动 ================= */
  function bindRange (el, onRatio) {
    if (!el) return
    var dragging = false
    var lastAt = 0
    function ratio (ev) {
      var r = el.getBoundingClientRect()
      return Math.max(0, Math.min(1, (ev.clientX - r.left) / Math.max(1, r.width)))
    }
    function send (r, force) {
      var now = Date.now()
      if (!force && now - lastAt < 90) { paintLocalRange(el, r); return }
      lastAt = now
      paintLocalRange(el, r)
      onRatio(r)
    }
    function paintLocalRange (root, r) {
      var fill = root.querySelector('i')
      if (fill) fill.style.width = (r * 100).toFixed(1) + '%'
    }
    el.addEventListener('pointerdown', function (ev) {
      if (ev.button !== 0) return
      ev.preventDefault()
      dragging = true
      try { el.setPointerCapture(ev.pointerId) } catch (e) {}
      send(ratio(ev), true)
    })
    el.addEventListener('pointermove', function (ev) {
      if (!dragging) return
      send(ratio(ev), false)
    })
    function up (ev) {
      if (!dragging) return
      dragging = false
      send(ratio(ev), true)
      try { el.releasePointerCapture(ev.pointerId) } catch (e) {}
    }
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
  }
  bindRange($('#pbProgress'), function (r) { control('seek', r) })
  bindRange($('#lyricProgress'), function (r) { control('seek', r) })
  bindRange($('#pbVol'), function (r) { control('volume', r) })

  /* ================= 交互：自绘缩放把手（Electron 透明窗口） ================= */
  function bindResizeGrips () {
    if (!API || !API.resize) return
    var grips = document.querySelectorAll('[data-rs]')
    for (var i = 0; i < grips.length; i++) bindResizeGrip(grips[i])
  }
  function bindResizeGrip (grip) {
    var dir = grip.getAttribute('data-rs')
    var start = null
    grip.addEventListener('pointerdown', function (ev) {
      if (ev.button !== 0) return
      ev.preventDefault(); ev.stopPropagation()
      start = {
        x: ev.screenX, y: ev.screenY,
        w: window.outerWidth || window.innerWidth,
        h: window.outerHeight || window.innerHeight
      }
      try { grip.setPointerCapture(ev.pointerId) } catch (e) {}
    })
    grip.addEventListener('pointermove', function (ev) {
      if (!start) return
      var width = start.w + (dir.indexOf('e') >= 0 ? ev.screenX - start.x : 0)
      var height = start.h + (dir.indexOf('s') >= 0 ? ev.screenY - start.y : 0)
      transport.resize({ width: Math.round(width), height: Math.round(height) })
    })
    function up (ev) {
      if (!start) return
      start = null
      try { grip.releasePointerCapture(ev.pointerId) } catch (e) {}
    }
    grip.addEventListener('pointerup', up)
    grip.addEventListener('pointercancel', up)
  }

  /* ================= 键盘 ================= */
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { control('close'); return }
    if (e.code === 'Space') { e.preventDefault(); control('toggle'); return }
    if (e.code === 'ArrowRight' && e.altKey) { e.preventDefault(); control('next') }
    if (e.code === 'ArrowLeft' && e.altKey) { e.preventDefault(); control('prev') }
  })

  /* ================= toast ================= */
  var toastTimer = null
  function toast (text) {
    var el = $('#auxToast')
    if (!el || !text) return
    el.textContent = String(text)
    el.classList.add('show')
    clearTimeout(toastTimer)
    toastTimer = setTimeout(function () { el.classList.remove('show') }, 1700)
  }

  /* ================= 启动 ================= */
  function startLive () {
    showView()
    applyTheme(PARAMS.theme || readCfgTheme())
    window.__AUX_VIEW__.transport = transport.mode
    transport.onMessage(handleMessage)
    transport.onTheme(function (t) { applyTheme(t) })
    var themeRes = transport.getTheme()
    if (themeRes && themeRes.then) {
      themeRes.then(function (res) { if (res && res.theme) applyTheme(res.theme) }).catch(function () {})
    } else if (themeRes && themeRes.theme) {
      applyTheme(themeRes.theme)
    }
    window.addEventListener('storage', function (e) {
      if (e.key === CFG_KEY) applyTheme(readCfgTheme())
    })
    bindResizeGrips()
    /* 通知主窗口：页面 DOM/监听已就绪，可以发完整快照了 */
    transport.ready()
    if (transport.mode === 'none') {
      var hint = $('#auxHint')
      if (hint) { hint.hidden = false; hint.textContent = '当前环境无法连接到主窗口。\n请从主窗口图钉分离打开，或使用 ?demo=1 查看演示。' }
    }
    /* 页面被系统关闭时通知主窗口（Electron 里由窗体的 closed 事件兜底） */
    window.addEventListener('beforeunload', function () {
      if (API && API.control) { try { API.control(KIND, 'closed') } catch (e) {} }
    })
  }
  function start () {
    if (MODE === 'live') startLive()
    else {
      showView()
      applyTheme(PARAMS.theme || readCfgTheme())
      bindResizeGrips()
      startLocal(MODE === 'host')
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start)
  else start()
})();
