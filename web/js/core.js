/* Undula · 基础工具 */
(function () {
  'use strict';

  var BOOT = window.__APP_BOOT__ || {};
  var PORTS = BOOT.ports || {};

  var DEFAULT_CONFIG = {
    mode: 'local',
    localBase: BOOT.localBase || 'http://127.0.0.1:3000',
    customBase: '',
    remoteBase: 'https://zm.wwoyun.cn',
    quality: 'exhigh',
    volume: 0.75,
    theme: 'tide',
    fontFamily: 'manrope',
    sourceMode: 'online',
    meting: false,
    guestFallback: true,
    autoFallback: true,
    eqEnabled: false,
    eqGains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    lyricFont: 1,
    lyricFontSize: 1,
    lyricMode: 'smooth',
    lyricDelay: -120,
    showPron: true,
    showTranslation: true,
    yrc: true,
    scene3dBackdrop: true,
    mvBackdrop: false,
    speed: 1,
    qrPlatform: 'pc',
    crossfade: true,
    preloadCount: 2,
    progressCache: true,
    localFolder: '',
    downloadFolder: '',
    downloadTag: true,
    multiProbe: false,
    alwaysOnTop: { main: false, desktopLyric: true, queue: false, lyricPanel: false, playerBar: false },
    windowPin: { queue: false, lyric: false, player: false },
    shortcuts: { topWindow: 'Ctrl+Alt+T', favorite: 'Ctrl+Alt+F' },
    sleepMinutes: 0,
    powerSaver: false
  };
  var CKEY = 'undula.config.v1';
  var SKEY = 'undula.session.v1';
  var QKEY = 'undula.queue.v1';

  function readJSON(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (!raw) return fallback;
      var v = JSON.parse(raw);
      return v == null ? fallback : v;
    } catch (e) { return fallback; }
  }
  function pushRemote(key, raw) {
    try {
      if (window.xyDesktop && window.xyDesktop.saveState) window.xyDesktop.saveState({ [key]: raw })
    } catch (e) {}
  }
  function writeJSON(key, val) {
    var raw = null
    try { raw = JSON.stringify(val); localStorage.setItem(key, raw); } catch (e) {}
    if (raw != null) pushRemote(key, raw)
  }
  // 供直接使用 localStorage 的模块（收藏 / 历史）同步到主进程状态文件
  function persist(key, val) {
    var raw = null
    try {
      if (val == null) { localStorage.removeItem(key); pushRemote(key, null) }
      else { raw = JSON.stringify(val); localStorage.setItem(key, raw); pushRemote(key, raw) }
    } catch (e) {}
  }

  var config = Object.assign({}, DEFAULT_CONFIG, readJSON(CKEY, {}));
  if (!config.localBase) config.localBase = DEFAULT_CONFIG.localBase;
  /* 新版默认：歌词提早 120ms、平滑滚动；旧配置迁移一次 */
  if (!config.lyricDefaultsMigrated) {
    if (config.lyricDelay == null || Number(config.lyricDelay) === 0) config.lyricDelay = -120;
    if (!config.lyricMode) config.lyricMode = 'smooth';
    config.lyricDefaultsMigrated = true;
  }

  function applyPowerSaver(on) {
    var flag = !!on;
    try {
      document.documentElement.classList.toggle('power-saver', flag);
      if (document.body) document.body.classList.toggle('power-saver', flag);
    } catch (e) {}
    try { document.dispatchEvent(new CustomEvent('xy:powersaver', { detail: flag })); } catch (e) {}
  }
  function cfg() { return config; }
  function saveCfg(patch) {
    Object.assign(config, patch || {});
    writeJSON(CKEY, config);
    /* 保存任意设置后保持主题属性正确：内置/别名归一化，主题包取 base（themeDataId 无副作用，不会重建注入样式） */
    document.documentElement.setAttribute('data-theme', themeDataId(config.theme));
    applyPowerSaver(config.powerSaver === true);
    return config;
  }

  try { applyPowerSaver(config.powerSaver === true); } catch (e) {}

  function baseUrl() {
    // Electron 内置 API 由主进程随机端口 + /api 代理提供，不依赖 3000
    if (config.mode === 'local' && BOOT.isElectron) return '/api';
    if (config.mode === 'custom') return String(config.customBase || '').replace(/\/+$/, '');
    if (config.mode === 'remote') return String(config.remoteBase || '').replace(/\/+$/, '');
    return String(config.localBase || '').replace(/\/+$/, '');
  }
  function isThirdParty() {
    var b = baseUrl();
    if (!b) return false;
    if (b.charAt(0) === '/') return false; // Electron 内置代理，同源
    return !/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(b);
  }
  function serverLabel() {
    if (config.mode === 'remote') return '公共服务器';
    if (config.mode === 'custom') return '自建服务器';
    return '本地服务';
  }

  /* ---------- DOM ---------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function on(el, ev, fn, opt) { if (el) el.addEventListener(ev, fn, opt); }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function attr(s) { return esc(s); }

  /* ---------- 格式化 ---------- */
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function fmtTime(sec) {
    sec = Math.max(0, Math.floor(Number(sec) || 0));
    var m = Math.floor(sec / 60), s = sec % 60;
    return pad2(m) + ':' + pad2(s);
  }
  function fmtDur(ms) { return fmtTime((Number(ms) || 0) / 1000); }
  function fmtCount(n) {
    n = Number(n) || 0;
    if (n >= 100000000) return (n / 100000000).toFixed(1).replace(/\.0$/, '') + '亿';
    if (n >= 10000) return (n / 10000).toFixed(1).replace(/\.0$/, '') + '万';
    return String(n);
  }
  function fmtDate(ts) {
    if (!ts) return '';
    var d = new Date(Number(ts));
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '.' + pad2(d.getMonth() + 1) + '.' + pad2(d.getDate());
  }
  function relTime(ts) {
    var t = Number(ts) || 0;
    if (!t) return '';
    var diff = Date.now() - t;
    if (diff < 60000) return '刚刚';
    if (diff < 3600000) return Math.floor(diff / 60000) + ' 分钟前';
    if (diff < 86400000) return Math.floor(diff / 3600000) + ' 小时前';
    if (diff < 2592000000) return Math.floor(diff / 86400000) + ' 天前';
    return fmtDate(t);
  }

  /* ---------- 图片 ---------- */
  function picUrl(url, size) {
    if (!url) return '';
    var u = String(url).trim();
    if (!u) return '';
    if (u.indexOf('//') === 0) u = 'https:' + u;
    u = u.replace(/^http:\/\//i, 'https://');
    if (/(param=\d+y\d+|\?)/.test(u) === false && size) {
      u += (u.indexOf('?') >= 0 ? '&' : '?') + 'param=' + size + 'y' + size;
    }
    return u;
  }
  function fallbackChar(title) {
    var t = String(title || '').trim();
    if (!t) return '音';
    return t.slice(0, 1);
  }
  /* 封面结构：外层 .cover，图片加载失败时保留渐变底与首字 */
  function cover(url, opts) {
    opts = opts || {};
    var size = opts.size || 300;
    var ch = fallbackChar(opts.title);
    var src = picUrl(url, size);
    return '<div class="cover' + (opts.cls ? ' ' + opts.cls : '') + '">' +
      (src ? '<img src="' + attr(src) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">' : '') +
      '<span class="cover-fallback">' + esc(ch) + '</span>' +
      (opts.badge ? '<span class="badge">' + esc(opts.badge) + '</span>' : '') +
      '</div>';
  }
  on(document, 'load', function (e) {
    var t = e.target;
    if (t && t.tagName === 'IMG') t.classList.add('ok');
  }, true);
  on(document, 'error', function (e) {
    var t = e.target;
    if (t && t.tagName === 'IMG') {
      t.classList.remove('ok');
      var box = t.closest ? t.closest('.cover') : null;
      if (box) box.classList.add('imgfail');
      t.setAttribute('data-broken', '1');
    }
  }, true);

  /* ---------- 提示 ---------- */
  function toast(msg, type, ms) {
    var root = $('#toastRoot');
    if (!root) return;
    var node = document.createElement('div');
    node.className = 'toast' + (type === 'err' ? ' err' : '');
    node.textContent = String(msg);
    root.appendChild(node);
    setTimeout(function () {
      node.classList.add('out');
      setTimeout(function () { node.remove(); }, 320);
    }, ms || 2400);
  }

  /* ---------- 弹层 ---------- */
  var modalTimer = null;
  function modal(opts) {
    opts = typeof opts === 'string' ? { html: opts } : (opts || {});
    var root = $('#modalRoot');
    clearTimeout(modalTimer);
    root.innerHTML = '<div class="mask" data-close="1"></div>' +
      '<div class="modal' + (opts.wide ? ' wide' : '') + '" role="dialog" aria-modal="true">' + (opts.html || '') + '</div>';
    requestAnimationFrame(function () { root.classList.add('open'); });
    on(root.querySelector('.mask'), 'click', closeModal);
    document.body.classList.add('modal-open');
    if (typeof opts.onMount === 'function') opts.onMount(root.querySelector('.modal'));
    return root.querySelector('.modal');
  }
  function closeModal() {
    var root = $('#modalRoot');
    if (!root) return;
    root.classList.remove('open');
    document.body.classList.remove('modal-open');
    clearTimeout(modalTimer);
    modalTimer = setTimeout(function () { root.innerHTML = ''; }, 260);
    if (typeof closeModal._after === 'function') { try { closeModal._after(); } catch (e) {} }
  }
  function confirmDialog(title, text, okText) {
    return new Promise(function (resolve) {
      modal({
        html: '<div class="modal-head"><b>' + esc(title) + '</b></div>' +
          '<div class="modal-body"><div class="hint" style="font-size:12.5px;line-height:1.9">' + text + '</div></div>' +
          '<div class="modal-foot"><button class="btn small" data-no="1">取消</button>' +
          '<button class="btn small solid" data-yes="1">' + esc(okText || '继续') + '</button></div>',
        onMount: function (el) {
          on(el.querySelector('[data-no]'), 'click', function () { closeModal(); resolve(false); });
          on(el.querySelector('[data-yes]'), 'click', function () { closeModal(); resolve(true); });
        }
      });
    });
  }

  /* ---------- 杂项 ---------- */
  function debounce(fn, wait) {
    var t = null;
    return function () {
      var args = arguments, self = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(self, args); }, wait);
    };
  }
  function throttle(fn, wait) {
    var last = 0, t = null;
    return function () {
      var now = Date.now(), self = this, args = arguments;
      if (now - last >= wait) { last = now; fn.apply(self, args); }
      else { clearTimeout(t); t = setTimeout(function () { last = Date.now(); fn.apply(self, args); }, wait - (now - last)); }
    };
  }
  function randomStr(n) {
    var s = '', chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
    for (var i = 0; i < (n || 8); i++) s += chars[Math.floor(Math.random() * chars.length)];
    return s;
  }
  function qs(obj) {
    var parts = [];
    Object.keys(obj || {}).forEach(function (k) {
      var v = obj[k];
      if (v === undefined || v === null || v === '') return;
      parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(v));
    });
    return parts.join('&');
  }
  function parseHash() {
    var h = location.hash.replace(/^#/, '') || '/';
    var q = '';
    var i = h.indexOf('?');
    if (i >= 0) { q = h.slice(i + 1); h = h.slice(0, i); }
    var query = {};
    q.split('&').forEach(function (kv) {
      if (!kv) return;
      var p = kv.split('=');
      query[decodeURIComponent(p[0])] = decodeURIComponent(p.slice(1).join('=') || '');
    });
    return { path: h.replace(/\/+$/, '') || '/', query: query };
  }
  function go(path) { location.hash = '#' + path; }

  var THEMES = [
    { id: 'tide', name: '潮汐', en: 'TIDE', swatch: 'linear-gradient(135deg,#071019,#0b2a4a 55%,#5ac8fa)' },
    { id: 'dawn', name: '晨曦', en: 'DAWN', swatch: 'linear-gradient(135deg,#f7f9fd,#e6eefb 55%,#0a84ff)' },
    { id: 'dusk', name: '暮色', en: 'DUSK', swatch: 'linear-gradient(135deg,#180f24,#301a40 55%,#b58cff)' },
    { id: 'abyss', name: '深海', en: 'ABYSS', swatch: 'linear-gradient(135deg,#03121a,#0a2c35 55%,#2dd4bf)' },
    { id: 'aurora', name: '极光', en: 'AURORA', swatch: 'linear-gradient(135deg,#0a0f1e,#1a1740 55%,#38e8b0)' }
  ];
  var THEME_ALIAS = { night: 'tide', day: 'dawn', jade: 'abyss', rouge: 'dusk', mountain: 'aurora' };
  function normalizeTheme(id) {
    if (THEMES.some(function (t) { return t.id === id; })) return id;
    if (THEME_ALIAS[id]) return THEME_ALIAS[id];
    /* 1.1.0 主题包：已安装的自定义主题 id 原样保留，交由 UndulaThemePack.apply 注入样式 */
    var tp = window.UndulaThemePack;
    if (tp && typeof tp.isPack === 'function' && tp.isPack(id)) return id;
    return 'tide';
  }
  function themeDataId(id) {
    var tp = window.UndulaThemePack;
    if (tp && typeof tp.getBase === 'function') { var b = tp.getBase(id); if (b) return b; }
    return normalizeTheme(id) || 'tide';
  }
  function ports() { return PORTS; }
  function setPorts(p) { PORTS = p || {}; BOOT.ports = PORTS; }
  function themeList() {
    var tp = window.UndulaThemePack;
    if (tp && typeof tp.list === 'function') { var l = tp.list(); if (l && l.length) return l; }
    return THEMES;
  }
  function themeIcon() { return themeDataId(cfg().theme) === 'dawn' ? 'sun' : 'moon'; }
  function applyThemeIcon() {
    var btn = $('#btnTheme');
    if (!btn) return;
    btn.innerHTML = '<svg class="ico"><use href="#i-' + themeIcon() + '"></use></svg>';
    var custom = isCustomTheme(cfg().theme);
    btn.title = custom ? '当前为自定义主题（明暗切换仅适用于自带主题，请在主题中心切换）' : '切换主题';
    btn.setAttribute('aria-label', btn.title);
  }
  function setTheme(id) {
    var base = id;
    var tp = window.UndulaThemePack;
    if (tp && typeof tp.apply === 'function') base = tp.apply(id);
    base = normalizeTheme(base) || 'tide';
    /* 失效/未知主题（如主题包已删除）不保存脏 id：回退保存实际生效主题，避免下次启动/顶栏切换落在失效主题 */
    var known = THEMES.some(function (t) { return t.id === id; }) || (THEME_ALIAS[id] && THEMES.some(function (t) { return t.id === THEME_ALIAS[id]; })) || isCustomTheme(id);
    var eff = known ? id : base;
    saveCfg({ theme: eff });
    document.documentElement.setAttribute('data-theme', base);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', base === 'dawn' ? '#f7f9fd' : '#071019');
    applyThemeIcon();
    try { document.dispatchEvent(new CustomEvent('xy:theme', { detail: eff })); } catch (e) {}
  }
  function isCustomTheme(id) {
    var tp = window.UndulaThemePack;
    return !!(tp && typeof tp.isPack === 'function' && tp.isPack(id));
  }
  /* 自定义主题（主题包）无明暗变体：cycleTheme 保持当前主题返回 false，不切回内置/原本主题；由调用方提示 */
  function cycleTheme() {
    if (isCustomTheme(cfg().theme)) return false;
    var idx = -1;
    THEMES.forEach(function (t, i) { if (t.id === cfg().theme) idx = i; });
    setTheme(THEMES[(idx + 1) % THEMES.length].id);
    return true;
  }

  function errText(err) {
    if (!err) return '未知错误';
    if (typeof err === 'string') return err;
    return err.message || err.msg || (err.body && (err.body.message || err.body.msg)) || '操作失败';
  }
  function errorDialog(title, err) {
    modal({
      html: '<div class="modal-head"><b>' + esc(title || '出错了') + '</b>' +
        '<button class="icon-btn sm" data-close="1"><svg class="ico"><use href="#i-close"></use></svg></button></div>' +
        '<div class="modal-body"><div class="error-text">' + esc(errText(err)) + '</div></div>',
      onMount: function (m) { m.querySelector('[data-close]').onclick = closeModal; }
    });
  }

  var REGISTRY = {
    routes: (window.XY_ROUTES = window.XY_ROUTES || []),
    settings: (window.XY_SETTINGS_TABS = window.XY_SETTINGS_TABS || []),
    topbar: (window.XY_TOPBAR = window.XY_TOPBAR || []),
    context: (window.XY_CONTEXT_ITEMS = window.XY_CONTEXT_ITEMS || [])
  };
  function registerRoute(d) { REGISTRY.routes.push(d); return d; }
  function registerSettingsTab(d) { REGISTRY.settings.push(d); return d; }
  function registerTopbar(d) { REGISTRY.topbar.push(d); return d; }
  function registerContextItem(d) { REGISTRY.context.push(d); return d; }

  window.XY = {
    BOOT: BOOT, ports: ports, setPorts: setPorts,
    cfg: cfg, saveCfg: saveCfg, applyPowerSaver: applyPowerSaver, baseUrl: baseUrl, isThirdParty: isThirdParty, serverLabel: serverLabel,
    $: $, $$: $$, on: on, esc: esc, attr: attr,
    fmtTime: fmtTime, fmtDur: fmtDur, fmtCount: fmtCount, fmtDate: fmtDate, relTime: relTime,
    picUrl: picUrl, cover: cover, fallbackChar: fallbackChar,
    toast: toast, modal: modal, closeModal: closeModal, confirm: confirmDialog,
    debounce: debounce, throttle: throttle, randomStr: randomStr, qs: qs,
    parseHash: parseHash, go: go,
    setTheme: setTheme, cycleTheme: cycleTheme, isCustomTheme: isCustomTheme, themeList: themeList, themeIcon: themeIcon, applyThemeIcon: applyThemeIcon, builtinThemes: THEMES,
    readJSON: readJSON, writeJSON: writeJSON, persist: persist,
    errorDialog: errorDialog, errText: errText,
    routes: REGISTRY.routes, settingsTabs: REGISTRY.settings,
    registerRoute: registerRoute, registerSettingsTab: registerSettingsTab,
    registerTopbar: registerTopbar, registerContextItem: registerContextItem,
    themeAlias: THEME_ALIAS, normalizeTheme: normalizeTheme,
    keys: { config: CKEY, session: SKEY, queue: QKEY }
  };
})();