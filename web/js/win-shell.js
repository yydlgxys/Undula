/* Undula v3 · 多窗口（win-agent 维护）
 * 液态玻璃子窗口 / 图钉分离 / 置顶 / 主题同步
 * 对外接口：window.XY.Windows（别名 window.XY.Win）
 *   open(name) close(name) toggle(name) detach(name) reattach(name) isDetached(name) focus(name)
 *   setAlwaysOnTop(target, on) setPinned(name, on) refreshState()
 *   mountSettings(host) settingsTab() registerSettings() state() onChange(cb)
 * 依赖：core.js 的 X.cfg/saveCfg/toast/readJSON/writeJSON，player.js 的 Player.toggleQueue/toggleLyric，
 *       electron/preload.js 的 xyDesktop.window.alwaysOnTop / xyDesktop.windows / xyDesktop.desktopLyric.setTheme
 */
(function () {
  'use strict';

  var X = window.XY;
  if (!X) return;

  var VERSION = '3.0.0';
  var RECT_KEY = 'undula.pins.v1';           /* 浮窗几何缓存（lead 已加入主进程 STORAGE_KEYS） */
  var THEME_ALIAS = { night: 'tide', day: 'dawn', jade: 'abyss', rouge: 'dusk', mountain: 'aurora' };
  var AOT_KEYS = ['main', 'desktopLyric', 'queue', 'lyricPanel', 'playerBar'];
  var AOT_LABEL = { main: '主界面', desktopLyric: '桌面歌词', queue: '播放列表', lyricPanel: '歌词侧栏', playerBar: '底栏播放控件' };
  var WIN_KEYS = ['queue', 'lyric', 'player'];
  var WIN_ALIAS = {
    queue: 'queue', lyric: 'lyric', lyricpanel: 'lyric', lyricPanel: 'lyric',
    player: 'player', playerbar: 'player', playerBar: 'player'
  };

  /* 三个子窗口：pinKey=X.cfg().windowPin 的键；aotKey=X.cfg().alwaysOnTop 的键 */
  var WIN = {
    queue: {
      pinKey: 'queue', aotKey: 'queue', label: '播放列表', sel: '#queue', dragSel: '.queue-head',
      minW: 280, minH: 260,
      def: function (i) {
        var w = Math.min(384, vw() - 120);
        return { w: w, h: Math.min(484, vh() - 170), x: vw() - w - 30 - i * 46, y: 112 + i * 42 };
      }
    },
    lyric: {
      pinKey: 'lyric', aotKey: 'lyricPanel', label: '歌词侧栏', sel: '#lyricPanel', dragSel: '.lyric-head',
      minW: 300, minH: 300,
      def: function (i) {
        var w = Math.min(408, vw() - 120);
        return { w: w, h: Math.min(544, vh() - 170), x: vw() - w - 30 - i * 46, y: 112 + i * 42 };
      }
    },
    player: {
      pinKey: 'player', aotKey: 'playerBar', label: '底栏播放控件', sel: '#playerBar', dragSel: '.xy-grip',
      minW: 640, minH: 88,
      def: function () {
        var w = Math.min(940, Math.max(720, vw() - 200));
        return { w: w, h: 106, x: Math.round((vw() - w) / 2), y: vh() - 106 - 34 };
      }
    }
  };

  var detached = { queue: false, lyric: false, player: false };
  var rects = X.readJSON(RECT_KEY, {}) || {};
  var seq = { queue: 0, lyric: 0, player: 0 };
  var panelTimers = {};
  var listeners = [];
  var settingsRoots = [];
  var lastTheme = '';
  var lastFocusToast = 0;
  var inited = false;

  /* ================= 基础工具 ================= */
  function cfg () { return X.cfg() || {}; }
  function vw () { return window.innerWidth || document.documentElement.clientWidth || 1280; }
  function vh () { return window.innerHeight || document.documentElement.clientHeight || 800; }
  function isElectron () { return !!(document.body && document.body.classList.contains('electron')); }
  function topPad () { return isElectron() ? 46 : 10; }
  function esc (s) { return X.esc ? X.esc(s) : String(s == null ? '' : s); }
  function el (name) { return WIN[name] ? document.querySelector(WIN[name].sel) : null; }
  function pinCfg () { return cfg().windowPin || {}; }
  function aotCfg () { return cfg().alwaysOnTop || {}; }
  function normalizeWin (name) {
    var key = String(name || '');
    if (WIN[key]) return key;
    return WIN_ALIAS[key] || WIN_ALIAS[key.toLowerCase()] || '';
  }
  function normalizeAot (key) { return AOT_KEYS.indexOf(String(key || '')) >= 0 ? String(key) : ''; }
  /* Electron 独立辅助窗口宿主（aux-host.js）：存在且可用时，图钉分离走真正的 BrowserWindow，
   * 浏览器继续保持本文件原有的 DOM 浮窗回退。 */
  function auxHost () { return (window.XY && window.XY.AuxHost) || null; }
  function auxMode () { var h = auxHost(); return !!(h && h.available && h.available()); }
  function normalizeTheme (id) {
    id = String(id == null ? '' : id).trim();
    if (THEME_ALIAS[id]) id = THEME_ALIAS[id];
    return id || 'tide';
  }
  function toast (msg) { try { X.toast(String(msg), '', 1600); } catch (e) {} }
  function debounce (fn, wait) {
    if (X.debounce) return X.debounce(fn, wait);
    return function () {
      var args = arguments, self = this;
      setTimeout(function () { fn.apply(self, args); }, wait || 120);
    };
  }
  function readThemeFromStorage () {
    try {
      var c = JSON.parse(localStorage.getItem('undula.config.v1') || '{}');
      return normalizeTheme(c && c.theme);
    } catch (e) { return 'tide'; }
  }
  function saveRects () { try { X.writeJSON(RECT_KEY, rects); } catch (e) {} }
  function svgUse (href, cls) {
    return '<svg class="ico' + (cls ? ' ' + cls : '') + '" aria-hidden="true" focusable="false"><use href="' + href + '"></use></svg>';
  }
  function hasSymbol (id) { try { return !!document.getElementById(id); } catch (e) { return false; } }

  /* ================= 几何 ================= */
  function clampRect (name, r) {
    var def = WIN[name] || WIN.queue;
    var padX = 10, padT = topPad(), padB = 12;
    var maxW = Math.max(240, vw() - padX * 2);
    var maxH = Math.max(120, vh() - padT - padB);
    var minW = Math.min(def.minW || 240, maxW);
    var minH = Math.min(def.minH || 120, maxH);
    var w = Math.round(Math.max(minW, Math.min(Number(r && r.w) || minW, maxW)));
    var h = Math.round(Math.max(minH, Math.min(Number(r && r.h) || minH, maxH)));
    var x = Math.round(Math.max(padX, Math.min(Number(r && r.x) || 0, vw() - w - padX)));
    var y = Math.round(Math.max(padT, Math.min(Number(r && r.y) || 0, vh() - h - padB)));
    return { x: x, y: y, w: w, h: h };
  }
  /* 拖动时允许少量越界（橡皮筋），释放后由 clampRect 吸附回边界 */
  function elasticRect (name, r) {
    var c = clampRect(name, r);
    var padX = 10, padT = topPad(), padB = 12;
    var over = 42;
    var x = Number(r.x) || 0, y = Number(r.y) || 0;
    var maxX = vw() - c.w - padX, maxY = vh() - c.h - padB;
    if (x < padX) x = Math.max(padX - over, padX - (padX - x) * 0.3);
    else if (x > maxX) x = Math.min(maxX + over, maxX + (x - maxX) * 0.3);
    if (y < padT) y = Math.max(padT - over, padT - (padT - y) * 0.3);
    else if (y > maxY) y = Math.min(maxY + over, maxY + (y - maxY) * 0.3);
    return { x: x, y: y, w: c.w, h: c.h };
  }
  function applyRect (elx, r) {
    if (!elx || !r) return;
    elx.style.left = Math.round(r.x) + 'px';
    elx.style.top = Math.round(r.y) + 'px';
    elx.style.width = Math.round(r.w) + 'px';
    elx.style.height = Math.round(r.h) + 'px';
  }
  function snapTo (elx, r) {
    if (!elx) return;
    elx.classList.remove('xy-snap');
    void elx.offsetWidth;
    elx.classList.add('xy-snap');
    applyRect(elx, r);
    clearTimeout(elx.__xySnapT);
    elx.__xySnapT = setTimeout(function () { elx.classList.remove('xy-snap'); }, 300);
  }
  function curRect (name) {
    var elx = el(name);
    if (detached[name] && elx) {
      var b = elx.getBoundingClientRect();
      return { x: b.left, y: b.top, w: b.width, h: b.height };
    }
    return clampRect(name, rects[name] || WIN[name].def(0));
  }

  /* ================= 面板开合（沿用 player.js 的 .open/hidden 语义） ================= */
  function showPanel (name) {
    var p = el(name);
    if (!p) return;
    clearTimeout(panelTimers[name]);
    p.hidden = false;
    /* 强制回流后再加 .open：既保证滑入过渡真的跑起来，也不依赖 rAF 时序（窗口后台/节流时更稳） */
    void p.offsetWidth;
    p.classList.add('open');
    if (name === 'queue') {
      try { if (window.Player && Player.renderQueue) Player.renderQueue(); } catch (e) {}
    } else if (name === 'lyric') {
      try { if (window.Player && Player.refreshLyric) Player.refreshLyric(); } catch (e) {}
      var body = document.getElementById('lyricBody');
      if (body && !body.children.length) body.innerHTML = '<div class="lrc-empty">暂无歌词</div>';
    }
  }
  function hidePanel (name) {
    var p = el(name);
    if (!p) return;
    p.classList.remove('open');
    clearTimeout(panelTimers[name]);
    panelTimers[name] = setTimeout(function () { p.hidden = true; }, 380);
  }
  /* 嵌入态互斥：队列与歌词侧栏同时只留一个（浮窗不受影响） */
  function closeOtherEmbedded (name) {
    var other = name === 'queue' ? 'lyric' : 'queue';
    if (detached[other]) return;
    var o = el(other);
    if (o && !o.hidden) hidePanel(other);
  }
  function showEmbedded (name) {
    closeOtherEmbedded(name);
    showPanel(name);
  }

  /* ================= 图钉按钮 ================= */
  function pinIcon () { return hasSymbol('i-pin') ? '#i-pin' : '#i-pip'; }
  function closeIcon () { return hasSymbol('i-pin-off') ? '#i-pin-off' : '#i-close'; }

  function makePin (name, cls) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'xy-pin xy-no-drag' + (cls ? ' ' + cls : '');
    b.setAttribute('data-xy-pin', name);
    b.innerHTML = svgUse(pinIcon());
    b.title = WIN[name].label + '：分离为' + (auxMode() ? '独立桌面窗口' : '浮动窗口');
    b.setAttribute('aria-label', b.title);
    b.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      onPin(name);
    });
    return b;
  }

  function buildPins () {
    var q = el('queue');
    if (q && !q.querySelector('.xy-pin-queue')) {
      var head = q.querySelector('.qh-top');
      var pinQ = makePin('queue', 'xy-pin-queue');
      if (head) head.insertBefore(pinQ, document.getElementById('queueClose') || null);
      else q.insertBefore(pinQ, q.firstChild);
    }
    var lp = el('lyric');
    if (lp && !lp.querySelector('.xy-pin-lyric')) {
      lp.insertBefore(makePin('lyric', 'xy-pin-lyric'), lp.firstChild);
    }
    var bar = el('player');
    if (bar && !bar.querySelector('.xy-pin-player')) {
      var left = bar.querySelector('.pb-left');
      var pinP = makePin('player', 'xy-pin-player');
      if (left) left.appendChild(pinP); else bar.appendChild(pinP);
      var grip = document.createElement('div');
      grip.className = 'xy-grip xy-no-drag';
      grip.title = '拖动浮动播放控件';
      grip.setAttribute('aria-hidden', 'true');
      bar.appendChild(grip);
    }
    WIN_KEYS.forEach(paintPin);
  }

  function paintPin (name) {
    var pin = document.querySelector('.xy-pin[data-xy-pin="' + name + '"]');
    if (!pin) return;
    var det = !!detached[name];
    pin.classList.toggle('on', det);
    pin.setAttribute('aria-pressed', det ? 'true' : 'false');
    if (det) {
      if (name === 'player') {
        pin.innerHTML = svgUse('#i-chevron', 'xy-ico-down');
        pin.title = '收回底栏（重新从下方弹出）';
      } else {
        pin.innerHTML = svgUse(closeIcon());
        pin.title = (auxMode() ? '收回' : '关闭') + WIN[name].label;
      }
    } else {
      pin.innerHTML = svgUse(pinIcon());
      pin.title = WIN[name].label + '：分离为' + (auxMode() ? '独立桌面窗口' : '浮动窗口');
    }
    pin.setAttribute('aria-label', pin.title);
  }

  function onPin (name) {
    if (!detached[name]) detach(name);
    else closeDetached(name);
  }

  /* ================= 分离 / 收回 ================= */
  function flipFrom (elx, first, name) {
    if (!elx || !first) return;
    try {
      var last = elx.getBoundingClientRect();
      if (!last.width || !last.height) return;
      var dx = Math.round(first.left - last.left);
      var dy = Math.round(first.top - last.top);
      var sx = first.width / last.width, sy = first.height / last.height;
      sx = Math.max(0.94, Math.min(1.06, sx));
      sy = Math.max(0.94, Math.min(1.06, sy));
      var anim = elx.animate([
        { transform: 'translate(' + dx + 'px,' + dy + 'px) scale(' + sx.toFixed(4) + ',' + sy.toFixed(4) + ')', opacity: 0.55 },
        { transform: 'none', opacity: 1 }
      ], { duration: 470, easing: 'cubic-bezier(.22,1,.36,1)' });
      WIN[name]._anim = anim;
      anim.onfinish = function () {
        try { anim.cancel(); } catch (e) {}
        if (WIN[name]._anim === anim) WIN[name]._anim = null;
      };
    } catch (e) {}
  }

  function detach (name, opts) {
    opts = opts || {};
    name = normalizeWin(name);
    var def = WIN[name];
    var elx = el(name);
    if (!def || !elx || detached[name]) return false;
    var host = auxHost();
    if (host && host.available && host.available()) {
      /* Electron：分离 = 隐藏主窗口内的组件 + 由 aux-host 创建真正的独立 OS 窗口 */
      detached[name] = true;
      seq[name]++;
      elx.classList.remove('xy-snap', 'xy-focus');
      rects[name] = clampRect(name, rects[name] || def.def(0));
      saveRects();
      host.detach(name, { focus: !opts.silent });
      if (!opts.noSave) setPinCfg(name, true);
      paintPin(name);
      updateFloatBody();
      emitChange();
      return true;
    }
    var first = opts.silent ? null : elx.getBoundingClientRect();
    var index = WIN_KEYS.filter(function (n) { return !!detached[n]; }).length;
    if (name !== 'player') {
      closeOtherEmbedded(name);
      showPanel(name);
    }
    detached[name] = true;
    seq[name]++;
    elx.classList.remove('xy-snap', 'xy-focus');
    elx.classList.add('xy-detached');
    document.body.classList.add('xy-has-float');
    if (name === 'player') document.body.classList.add('xy-pin-player');
    var r = clampRect(name, rects[name] || def.def(index));
    rects[name] = r;
    applyRect(elx, r);
    saveRects();
    paintPin(name);
    if (!opts.silent) flipFrom(elx, first, name);
    if (!opts.noSave) setPinCfg(name, true);
    emitChange();
    return true;
  }

  function clearDetachedDom (name) {
    var elx = el(name);
    if (elx) {
      elx.classList.remove('xy-detached', 'xy-moving', 'xy-snap', 'xy-focus');
      elx.style.left = '';
      elx.style.top = '';
      elx.style.width = '';
      elx.style.height = '';
      var a = WIN[name]._anim;
      if (a) { try { a.cancel(); } catch (e) {} WIN[name]._anim = null; }
    }
    if (name === 'player') document.body.classList.remove('xy-pin-player');
    updateFloatBody();
    paintPin(name);
  }

  function updateFloatBody () {
    var any = WIN_KEYS.some(function (n) { return !!detached[n]; });
    document.body.classList.toggle('xy-has-float', any);
  }

  function closeDetached (name, opts) {
    opts = opts || {};
    name = normalizeWin(name);
    if (!name || !detached[name]) return false;
    var aux = auxHost();
    if (aux && aux.available && aux.available()) {
      /* Electron：收回 = 交给 aux-host 关闭独立窗口，由 restoreAuxDom 把组件嵌回主窗口 */
      detached[name] = false;
      seq[name]++;
      setPinCfg(name, false);
      paintPin(name);
      updateFloatBody();
      aux.reattach(name);
      emitChange();
      return true;
    }
    var def = WIN[name];
    var elx = el(name);
    detached[name] = false;
    seq[name]++;
    var mySeq = seq[name];
    setPinCfg(name, false);
    paintPin(name);
    updateFloatBody();
    if (name === 'player') {
      reattachPlayer(!opts.silent);
      emitChange();
      return true;
    }
    if (elx) {
      hidePanel(name);
      try {
        def._outAnim = elx.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 240, easing: 'ease-out', fill: 'forwards' });
      } catch (e) { def._outAnim = null; }
    }
    var finish = function () {
      if (seq[name] !== mySeq) return;
      if (def._outAnim) { try { def._outAnim.cancel(); } catch (e) {} def._outAnim = null; }
      clearDetachedDom(name);
      emitChange();
    };
    if (opts.silent) finish();
    else setTimeout(finish, 410);
    emitChange();
    return true;
  }

  /* 底栏收回：浮窗先下沉淡出，再回到布局并从下方弹出（播放器不会丢失） */
  function reattachPlayer (animate) {
    var elx = el('player');
    var mySeq = ++seq.player;
    var finish = function () {
      if (seq.player !== mySeq) return;
      clearDetachedDom('player');
      if (animate && elx) {
        try {
          elx.animate([
            { transform: 'translateY(96%)', opacity: 0.35 },
            { transform: 'none', opacity: 1 }
          ], { duration: 430, easing: 'cubic-bezier(.22,1.2,.36,1)' });
        } catch (e) {}
      }
      paintPin('player');
      emitChange();
    };
    if (!animate || !elx) { finish(); return; }
    var a = null;
    try {
      a = elx.animate([
        { transform: 'none', opacity: 1 },
        { transform: 'translateY(48%)', opacity: 0 }
      ], { duration: 170, easing: 'ease-in', fill: 'forwards' });
    } catch (e) { finish(); return; }
    var doneCalled = false;
    var done = function () {
      if (doneCalled) return;
      doneCalled = true;
      try { a.cancel(); } catch (e) {}
      finish();
    };
    if (a.finished && typeof a.finished.then === 'function') a.finished.then(done, done);
    /* 兜底：动画被系统/后台节流时不依赖 finished，保证一定回到布局 */
    setTimeout(done, 260);
  }

  /* Electron 辅助窗口关闭后把组件重新嵌回主窗口：底栏播放控件从下方弹出，面板重新打开 */
  function restoreAuxDom (name, opts) {
    opts = opts || {};
    name = normalizeWin(name);
    if (!name) return false;
    var def = WIN[name];
    var elx = el(name);
    if (!def || !elx) return false;
    detached[name] = false;
    seq[name]++;
    setPinCfg(name, false);
    elx.classList.remove('xy-aux-hidden');
    clearDetachedDom(name);
    if (name === 'player') {
      if (opts.animate && elx) {
        try {
          elx.animate([
            { transform: 'translateY(96%)', opacity: 0.35 },
            { transform: 'none', opacity: 1 }
          ], { duration: 430, easing: 'cubic-bezier(.22,1.2,.36,1)' });
        } catch (e) {}
      }
    } else {
      showPanel(name);
    }
    paintPin(name);
    emitChange();
    return true;
  }

  /* ================= 配置持久化 ================= */
  function setPinCfg (name, on) {
    var key = WIN[name].pinKey;
    var cur = pinCfg();
    if (!!cur[key] === !!on) return;
    var next = {};
    Object.keys(cur).forEach(function (k) { next[k] = cur[k]; });
    next[key] = !!on;
    try { X.saveCfg({ windowPin: next }); } catch (e) {}
  }
  function setPinned (name, on) {
    name = normalizeWin(name);
    if (!name) return false;
    if (on) {
      if (!detached[name]) {
        if (name !== 'player') showPanel(name);
        detach(name);
      } else {
        focusWindow(name, true);
      }
    } else if (detached[name]) {
      closeDetached(name);
    }
    return !!detached[name];
  }
  function syncPinsFromConfig () {
    var p = pinCfg();
    WIN_KEYS.forEach(function (name) {
      var want = !!p[WIN[name].pinKey];
      if (want === !!detached[name]) return;
      if (want) detach(name, { silent: true });
      else closeDetached(name, { silent: true });
    });
  }

  /* ================= 聚焦 / 入口防重复 ================= */
  function pulse (elx) {
    if (!elx) return;
    elx.classList.remove('xy-focus');
    void elx.offsetWidth;
    elx.classList.add('xy-focus');
    clearTimeout(elx.__xyFocusT);
    elx.__xyFocusT = setTimeout(function () { elx.classList.remove('xy-focus'); }, 950);
  }
  function focusWindow (name, silent) {
    name = normalizeWin(name);
    var host = auxHost();
    if (host && host.available && host.available() && host.isDetached && host.isDetached(name)) {
      host.focus(name);
      if (!silent) {
        var nowAux = Date.now();
        if (nowAux - lastFocusToast > 1200) {
          lastFocusToast = nowAux;
          toast(WIN[name].label + '已分离为独立窗口');
        }
      }
      return true;
    }
    var elx = el(name);
    if (!elx) return false;
    if (name !== 'player' && elx.hidden) showPanel(name);
    if (detached[name]) pulse(elx);
    if (!silent) {
      var now = Date.now();
      if (now - lastFocusToast > 1200) {
        lastFocusToast = now;
        toast(WIN[name].label + '已分离为浮窗');
      }
    }
    return true;
  }
  /* 统一的开关语义（替换 player.js 的 toggleQueue/toggleLyric）：
   * - 目标窗口已分离：打开/聚焦浮窗，绝不关闭它；
   * - 目标窗口嵌入布局：只开/关它自己，另一个「已分离」的浮窗不受牵连；
   * - 两个嵌入面板互斥（与 player.js 原行为一致）。
   * player.js 内部 toggleQueue(true) 会顺带 toggleLyric(false)，在歌词侧栏已分离时会误关浮窗，
   * 所以这里必须接管，而不是只在分离态拦截。 */
  function toggleEmbeddedEntry (name, force) {
    name = normalizeWin(name);
    if (!name) return false;
    clearTimeout(panelTimers[name]);
    if (detached[name]) {
      if (force === false) { focusWindow(name); return false; }
      var d = el(name);
      if (d && d.hidden) showPanel(name);
      focusWindow(name);
      return true;
    }
    var elx = el(name);
    var open = !!(elx && !elx.hidden && elx.classList.contains('open'));
    var show = typeof force === 'boolean' ? force : !open;
    if (show) showEmbedded(name);
    else hidePanel(name);
    return show;
  }

  /* 主窗口原始入口：接管点击，已分离时只聚焦/打开浮窗，不重复开关 */
  function onEntryCapture (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var hit = t.closest('#btnQueue,#navQueue,#pfQueue,#queueClose,#btnLyric,#lyricClose,#lyricPageBtn');
    if (!hit) return;
    var id = hit.id;
    if (id === 'lyricPageBtn') {
      e.preventDefault();
      e.stopPropagation();
      if (detached.lyric) focusWindow('lyric');
      else hidePanel('lyric');
      try { location.hash = '#/lyrics'; } catch (err) {}
      return;
    }
    if (id === 'btnQueue' || id === 'navQueue' || id === 'pfQueue') {
      e.preventDefault();
      e.stopPropagation();
      toggleEmbeddedEntry('queue');
      return;
    }
    if (id === 'queueClose') {
      e.preventDefault();
      e.stopPropagation();
      if (!detached.queue) hidePanel('queue');
      return;
    }
    if (id === 'btnLyric') {
      e.preventDefault();
      e.stopPropagation();
      toggleEmbeddedEntry('lyric');
      return;
    }
    if (id === 'lyricClose') {
      e.preventDefault();
      e.stopPropagation();
      if (!detached.lyric) hidePanel('lyric');
    }
  }

  /* 供其它模块（右键菜单/设置/快捷键）程序化调用的公开方法 */
  function patchPlayer () {
    var P = window.Player;
    if (!P || P.__xyWinPatched) return;
    P.toggleQueue = function (force) { return toggleEmbeddedEntry('queue', force); };
    P.toggleLyric = function (force) { return toggleEmbeddedEntry('lyric', force); };
    P.__xyWinPatched = true;
  }

  /* ================= 拖拽 / 缩放 ================= */
  function canDragTarget (name, target) {
    if (!target || !target.closest) return false;
    if (!target.closest(WIN[name].dragSel)) return false;
    if (target.closest('button,a,input,select,textarea,[contenteditable="true"],.range,.xy-pin,.xy-rh,.xy-handles')) return false;
    return true;
  }

  function cancelAnim (name) {
    var a = WIN[name]._anim;
    if (!a) return;
    WIN[name]._anim = null;
    try { a.cancel(); } catch (e) {}
  }

  function startDrag (e, name) {
    if (!detached[name] || e.button !== 0) return;
    if (!canDragTarget(name, e.target)) return;
    var elx = el(name);
    if (!elx) return;
    e.preventDefault();
    cancelAnim(name);
    elx.classList.remove('xy-snap');
    var r = curRect(name);
    var sx = e.clientX, sy = e.clientY, ox = r.x, oy = r.y;
    var moved = false;
    elx.classList.add('xy-moving');
    document.body.classList.add('xy-dragging');
    try { elx.setPointerCapture(e.pointerId); } catch (err) {}
    function move (ev) {
      var dx = ev.clientX - sx, dy = ev.clientY - sy;
      if (!moved && Math.abs(dx) + Math.abs(dy) < 2) return;
      moved = true;
      var b = elasticRect(name, { x: ox + dx, y: oy + dy, w: r.w, h: r.h });
      r.x = b.x; r.y = b.y;
      applyRect(elx, r);
    }
    function up () {
      elx.removeEventListener('pointermove', move);
      elx.removeEventListener('pointerup', up);
      elx.removeEventListener('pointercancel', up);
      try { elx.releasePointerCapture(e.pointerId); } catch (err) {}
      elx.classList.remove('xy-moving');
      document.body.classList.remove('xy-dragging');
      if (!moved) return;
      var fixed = clampRect(name, r);
      rects[name] = fixed;
      saveRects();
      snapTo(elx, fixed);
    }
    elx.addEventListener('pointermove', move);
    elx.addEventListener('pointerup', up);
    elx.addEventListener('pointercancel', up);
  }

  var HANDLE_DIRS = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];
  function buildHandles (elx) {
    if (!elx || elx.querySelector('.xy-handles')) return;
    var box = document.createElement('div');
    box.className = 'xy-handles';
    box.setAttribute('aria-hidden', 'true');
    HANDLE_DIRS.forEach(function (d) {
      var h = document.createElement('i');
      h.className = 'xy-rh xy-rh-' + d;
      h.setAttribute('data-xy-resize', d);
      box.appendChild(h);
    });
    elx.appendChild(box);
  }

  function startResize (e, name, dir) {
    var elx = el(name);
    if (!elx || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    cancelAnim(name);
    elx.classList.remove('xy-snap');
    var r0 = curRect(name);
    var start = { x: r0.x, y: r0.y, w: r0.w, h: r0.h };
    var sx = e.clientX, sy = e.clientY;
    var def = WIN[name];
    var minW = Math.min(def.minW || 240, vw() - 20);
    var minH = Math.min(def.minH || 120, vh() - 20);
    var padX = 10, padT = topPad(), padB = 12;
    var r = { x: start.x, y: start.y, w: start.w, h: start.h };
    document.body.classList.add('xy-resizing');
    elx.classList.add('xy-resizing-me');
    try { e.target.setPointerCapture(e.pointerId); } catch (err) {}
    function move (ev) {
      var dx = ev.clientX - sx, dy = ev.clientY - sy;
      var n = { x: start.x, y: start.y, w: start.w, h: start.h };
      if (dir.indexOf('e') >= 0) n.w = start.w + dx;
      if (dir.indexOf('w') >= 0) { n.w = start.w - dx; n.x = start.x + dx; }
      if (dir.indexOf('s') >= 0) n.h = start.h + dy;
      if (dir.indexOf('n') >= 0) { n.h = start.h - dy; n.y = start.y + dy; }
      if (n.w < minW) { if (dir.indexOf('w') >= 0) n.x = start.x + (start.w - minW); n.w = minW; }
      if (n.h < minH) { if (dir.indexOf('n') >= 0) n.y = start.y + (start.h - minH); n.h = minH; }
      var maxW = vw() - padX * 2, maxH = vh() - padT - padB;
      if (n.w > maxW) { if (dir.indexOf('w') >= 0) n.x = start.x + (start.w - maxW); n.w = maxW; }
      if (n.h > maxH) { if (dir.indexOf('n') >= 0) n.y = start.y + (start.h - maxH); n.h = maxH; }
      if (n.x < padX) { if (dir.indexOf('w') >= 0) n.w = Math.max(minW, n.w + (n.x - padX)); n.x = padX; }
      if (n.y < padT) { if (dir.indexOf('n') >= 0) n.h = Math.max(minH, n.h + (n.y - padT)); n.y = padT; }
      if (n.w < minW) n.w = minW;
      if (n.h < minH) n.h = minH;
      r = { x: n.x, y: n.y, w: n.w, h: n.h };
      applyRect(elx, r);
    }
    function up () {
      elx.removeEventListener('pointermove', move);
      elx.removeEventListener('pointerup', up);
      elx.removeEventListener('pointercancel', up);
      try { e.target.releasePointerCapture(e.pointerId); } catch (err) {}
      document.body.classList.remove('xy-resizing');
      elx.classList.remove('xy-resizing-me');
      var fixed = clampRect(name, r);
      rects[name] = fixed;
      saveRects();
      snapTo(elx, fixed);
    }
    elx.addEventListener('pointermove', move);
    elx.addEventListener('pointerup', up);
    elx.addEventListener('pointercancel', up);
  }

  function bindPointer () {
    WIN_KEYS.forEach(function (name) {
      var elx = el(name);
      if (!elx || elx.__xyPointerBound) return;
      elx.__xyPointerBound = true;
      buildHandles(elx);
      elx.addEventListener('pointerdown', function (e) {
        if (!detached[name]) return;
        var t = e.target;
        var dir = t && t.getAttribute && t.getAttribute('data-xy-resize');
        if (dir) { startResize(e, name, dir); return; }
        startDrag(e, name);
      });
    });
  }

  /* ================= 视口自适应 ================= */
  function onViewportResize () {
    WIN_KEYS.forEach(function (name) {
      if (!detached[name]) return;
      var elx = el(name);
      if (!elx) return;
      var r = curRect(name);
      var fixed = clampRect(name, r);
      if (Math.abs(fixed.x - r.x) < 1 && Math.abs(fixed.y - r.y) < 1 &&
          Math.abs(fixed.w - r.w) < 1 && Math.abs(fixed.h - r.h) < 1) return;
      rects[name] = fixed;
      snapTo(elx, fixed);
    });
    saveRects();
  }

  /* ================= 置顶 ================= */
  function applyAlwaysOnTop () {
    var a = aotCfg();
    var b = document.body;
    b.classList.toggle('xy-top-queue', !!a.queue);
    b.classList.toggle('xy-top-lyric', !!a.lyricPanel);
    b.classList.toggle('xy-top-player', !!a.playerBar);
    try {
      if (window.xyDesktop) {
        if (window.xyDesktop.window && window.xyDesktop.window.alwaysOnTop) {
          window.xyDesktop.window.alwaysOnTop(!!a.main);
        }
        if (window.xyDesktop.windows && window.xyDesktop.windows.setAlwaysOnTop) {
          window.xyDesktop.windows.setAlwaysOnTop('desktopLyric', !!a.desktopLyric);
        }
      }
    } catch (e) {}
    /* Electron 辅助窗口置顶：queue / lyricPanel / playerBar 分别下发到各自的独立窗口 */
    try {
      var host = auxHost();
      if (host && host.applyAlwaysOnTop && host.available && host.available()) host.applyAlwaysOnTop(a);
    } catch (e) {}
  }
  function setAlwaysOnTop (target, on) {
    var key = normalizeAot(String(target || ''));
    if (!key) return null;
    var next = {};
    var cur = aotCfg();
    AOT_KEYS.forEach(function (k) { next[k] = !!cur[k]; });
    next[key] = !!on;
    try { X.saveCfg({ alwaysOnTop: next }); } catch (e) {}
    applyAlwaysOnTop();
    refreshSettings();
    emitChange();
    toast(AOT_LABEL[key] + (on ? '已置顶' : '已取消置顶'));
    return next;
  }

  /* ================= 主题同步 ================= */
  function pushTheme (id) {
    id = normalizeTheme(id);
    var changed = id !== lastTheme;
    lastTheme = id;
    try {
      var dl = window.xyDesktop && window.xyDesktop.desktopLyric;
      if (dl && dl.setTheme) dl.setTheme(id);
    } catch (e) {}
    if (changed) {
      try { document.dispatchEvent(new CustomEvent('xy:window-theme', { detail: id })); } catch (e) {}
    }
  }
  function bindTheme () {
    document.addEventListener('xy:theme', function (e) { pushTheme(e.detail); });
    window.addEventListener('storage', function (e) {
      if (!e || e.key !== 'undula.config.v1') return;
      pushTheme(readThemeFromStorage());
      applyAlwaysOnTop();
      syncPinsFromConfig();
    });
  }

  /* 设置弹窗（shell-agent）保存后广播的事件：兜底再校准一次置顶/分离状态 */
  function bindSettingsEvents () {
    document.addEventListener('xy:alwaysontop', function () { applyAlwaysOnTop(); refreshSettings(); });
    document.addEventListener('xy:cfg', function (e) {
      var p = e && e.detail;
      if (p && typeof p === 'object') {
        if (p.alwaysOnTop) applyAlwaysOnTop();
        if (p.windowPin) syncPinsFromConfig();
      }
    });
  }

  /* ================= 配置钩子（设置弹窗保存后即时生效） ================= */
  function bindConfig () {
    if (X.__xyWinHooked || typeof X.saveCfg !== 'function') return;
    X.__xyWinHooked = true;
    var orig = X.saveCfg;
    X.saveCfg = function (patch) {
      var ret = orig.apply(X, arguments);
      try {
        if (patch && typeof patch === 'object') {
          if (patch.theme) pushTheme(patch.theme);
          if (patch.alwaysOnTop) applyAlwaysOnTop();
          if (patch.windowPin) syncPinsFromConfig();
        }
      } catch (e) {}
      return ret;
    };
  }

  /* ================= 设置块（XY.registerSettingsTab 注册） ================= */
  function rowHTML (kind, key, label, on, tag) {
    return '<div class="xy-win-row" data-toggle-' + kind + '="' + key + '">' +
      '<span class="xy-win-name">' + esc(label) + '</span>' +
      '<span class="xy-win-tag">' + esc(tag) + '</span>' +
      '<button class="switch' + (on ? ' on' : '') + '" type="button" role="switch" aria-checked="' + (on ? 'true' : 'false') + '" aria-label="' + esc(label) + '"></button>' +
      '</div>';
  }
  function buildSettingsHTML () {
    var a = aotCfg();
    var aux = auxMode();
    var html = '<div class="xy-win-set-h">子窗口 · 强制置顶</div>';
    AOT_KEYS.forEach(function (k) { html += rowHTML('aot', k, AOT_LABEL[k], !!a[k], '置顶'); });
    html += '<div class="xy-win-set-h">子窗口 · 图钉分离</div>';
    WIN_KEYS.forEach(function (n) {
      html += rowHTML('pin', n, WIN[n].label, !!detached[n], detached[n] ? (aux ? '独立窗口' : '已分离') : '附着布局');
    });
    html += '<p class="xy-win-hint">' + (aux
      ? '图钉位于播放列表标题栏、歌词侧栏标题栏与底栏封面左上角。点一下分离为独立桌面窗口（可移出主窗口、各自置顶/缩放、独立任务栏），再点收回；底栏播放控件收回时从下方弹回原位。'
      : '图钉位于播放列表标题栏、歌词侧栏标题栏与底栏封面左上角。点一下分离为可拖动/缩放的浮窗，再点关闭标收回；底栏播放控件收回时从下方弹回原位。') + '</p>';
    return html;
  }
  function bindSettingsRoot (root) {
    if (!root || root.__xyBound) return;
    root.__xyBound = true;
    root.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      var aot = t.closest('[data-toggle-aot]');
      if (aot) {
        var k = aot.getAttribute('data-toggle-aot');
        setAlwaysOnTop(k, !aotCfg()[k]);
        return;
      }
      var pin = t.closest('[data-toggle-pin]');
      if (pin) {
        var n = pin.getAttribute('data-toggle-pin');
        setPinned(n, !detached[n]);
      }
    });
  }
  function mountSettings (host) {
    var box = typeof host === 'string' ? document.querySelector(host) : host;
    var root = document.createElement('div');
    root.className = 'xy-win-set';
    root.setAttribute('data-xy-win-settings', '1');
    root.innerHTML = buildSettingsHTML();
    bindSettingsRoot(root);
    if (box && box.appendChild) box.appendChild(root);
    settingsRoots.push(root);
    return root;
  }
  function refreshSettings () {
    settingsRoots = settingsRoots.filter(function (r) { return r && r.isConnected; });
    settingsRoots.forEach(function (r) { r.innerHTML = buildSettingsHTML(); });
  }
  function settingsTab () {
    return {
      id: 'window',
      name: '窗口',
      icon: 'i-pip',
      render: function (page) { mountSettings(page); }
    };
  }
  function registerSettings () {
    try {
      var list = window.XY_SETTINGS_TABS || [];
      for (var i = 0; i < list.length; i++) {
        if (list[i] && list[i].id === 'window') return true;
      }
      if (typeof X.registerSettingsTab !== 'function') return false;
      X.registerSettingsTab(settingsTab());
      return true;
    } catch (e) { return false; }
  }

  /* ================= 对外接口 ================= */
  function apiState () {
    var a = {};
    var cur = aotCfg();
    AOT_KEYS.forEach(function (k) { a[k] = !!cur[k]; });
    var p = pinCfg();
    return {
      version: VERSION,
      mode: auxMode() ? 'window' : 'float',
      detached: { queue: !!detached.queue, lyric: !!detached.lyric, player: !!detached.player },
      windowPin: { queue: !!p.queue, lyric: !!p.lyric, player: !!p.player },
      alwaysOnTop: a
    };
  }
  function emitChange () {
    var st = apiState();
    listeners.slice().forEach(function (cb) {
      try { cb(st); } catch (e) {}
    });
    refreshSettings();
  }
  function openWindow (name) {
    name = normalizeWin(name);
    if (!name) return false;
    if (name === 'player') {
      if (detached.player) return focusWindow('player');
      pulse(el('player'));
      return true;
    }
    if (detached[name]) {
      var elx = el(name);
      if (elx && elx.hidden) showPanel(name);
      focusWindow(name);
      return true;
    }
    showEmbedded(name);
    return true;
  }
  function closeWindow (name) {
    name = normalizeWin(name);
    if (!name) return false;
    if (detached[name]) return closeDetached(name);
    if (name === 'player') return false;
    hidePanel(name);
    return true;
  }
  function toggleWindow (name) {
    name = normalizeWin(name);
    if (!name) return false;
    if (name === 'player') return detached.player ? closeDetached('player') : true;
    if (detached[name]) return closeDetached(name);
    var elx = el(name);
    if (elx && !elx.hidden && elx.classList.contains('open')) { hidePanel(name); return true; }
    showEmbedded(name);
    return true;
  }

  function expose () {
    var api = {
      version: VERSION,
      names: WIN_KEYS.slice(),
      open: openWindow,
      close: closeWindow,
      toggle: toggleWindow,
      detach: function (name) {
        name = normalizeWin(name);
        if (!name) return false;
        if (name !== 'player') showPanel(name);
        return detach(name);
      },
      reattach: function (name) {
        name = normalizeWin(name);
        return name && detached[name] ? closeDetached(name) : false;
      },
      isDetached: function (name) {
        var n = normalizeWin(name);
        return !!(n && detached[n]);
      },
      focus: function (name) { return focusWindow(name); },
      setAlwaysOnTop: setAlwaysOnTop,
      setPinned: setPinned,
      refreshState: function () {
        applyAlwaysOnTop();
        syncPinsFromConfig();
        refreshSettings();
        return apiState();
      },
      /* Electron 辅助窗口关闭回调：把被分离的组件重新嵌回主窗口（aux-host.js 调用） */
      __restoreAuxDom: restoreAuxDom,
      mountSettings: mountSettings,
      settingsTab: settingsTab,
      registerSettings: registerSettings,
      show: openWindow,
      hide: closeWindow,
      state: apiState,
      onChange: function (cb) {
        if (typeof cb !== 'function') return function () {};
        listeners.push(cb);
        return function () {
          var i = listeners.indexOf(cb);
          if (i >= 0) listeners.splice(i, 1);
        };
      }
    };
    window.XY.Windows = api;
    if (!window.XY.Win) window.XY.Win = api;
  }

  /* ================= 启动 ================= */
  function whenBooted (cb) {
    var app = document.getElementById('app');
    var boot = document.getElementById('boot');
    var done = false;
    var go = function () { if (done) return; done = true; cleanup(); try { cb(); } catch (e) {} };
    var check = function () {
      var b = document.getElementById('boot');
      var a = document.getElementById('app');
      if ((!b || b.classList.contains('out')) && a && !a.hidden) go();
    };
    var iv = setInterval(check, 220);
    var mo = null;
    if (window.MutationObserver) {
      mo = new MutationObserver(check);
      if (app) mo.observe(app, { attributes: true, attributeFilter: ['hidden'] });
      if (boot) mo.observe(boot, { attributes: true, attributeFilter: ['class'] });
    }
    function cleanup () {
      clearInterval(iv);
      if (mo) { try { mo.disconnect(); } catch (e) {} }
    }
    setTimeout(go, 12000);
    check();
  }

  function restorePins () {
    applyAlwaysOnTop();
    syncPinsFromConfig();
    WIN_KEYS.forEach(paintPin);
    emitChange();
  }

  function init () {
    if (inited) return;
    inited = true;
    try { document.body.classList.add('uv-glass'); } catch (e) {}
    expose();
    buildPins();
    bindPointer();
    document.addEventListener('click', onEntryCapture, true);
    patchPlayer();
    bindConfig();
    bindTheme();
    bindSettingsEvents();
    applyAlwaysOnTop();
    pushTheme(cfg().theme);
    /* 注册「窗口」设置分类：shell-agent 的 settings-v3.js 按 id 合并（同 id 覆盖内置分类，不会重复），
     * 因此置顶/图钉开关与浮窗状态能实时同步。*/ 
    registerSettings();
    window.addEventListener('resize', debounce(onViewportResize, 140));
    whenBooted(function () {
      restorePins();
      patchPlayer();
    });
    /* 字体/数据就绪后再校准一次（避免首次几何按旧字号计算） */
    setTimeout(function () {
      patchPlayer();
      applyAlwaysOnTop();
    }, 1600);
  }

  expose();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
    window.addEventListener('load', function () { init(); });
  } else {
    init();
  }
})();
