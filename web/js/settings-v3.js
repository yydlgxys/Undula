/* Undula v3 · 设置弹窗 / 我的 / 更多（shell-agent 维护）
 * 1) 设置改为液态玻璃弹窗，左侧分类按名称拼音首字母排序，合并 XY.registerSettingsTab 注册的分类；
 *    对外入口：window.XY.Settings.open() / close() / toggle() / isOpen()。
 * 2) 覆盖 Views.me（我的）、Views.more（更多），并注册 #/tutorial 使用教程页。
 * 3) 所有设置项即时保存，错误统一用 X.errorDialog 提示；长说明只放在教程页。
 */
(function () {
  'use strict';

  var X = window.XY;
  var esc = X.esc;
  var attr = X.attr;
  var Views = (window.Views = window.Views || {});

  function api() { return window.API; }
  function player() { return window.Player; }
  function cfg() { return X.cfg(); }
  function ico(id, cls) {
    var name = String(id || 'more').replace(/^#/, '');
    if (name.indexOf('i-') === 0) name = name.slice(2);
    return '<svg class="ico' + (cls ? ' ' + cls : '') + '"><use href="#i-' + name + '"></use></svg>';
  }

  /* 设置统一保存入口：写入 config 并广播 xy:cfg，其它模块可即时响应 */
  function save(patch) {
    X.saveCfg(patch || {});
    try { document.dispatchEvent(new CustomEvent('xy:cfg', { detail: patch })); } catch (e) {}
    return X.cfg();
  }

  function toast(msg, type) { X.toast(msg, type); }

  /* ---------- 主题属性修正 ----------
   * 1.1.0 起该修复已下沉到 core.js（saveCfg 内部用 themeDataId，兼容主题包），
   * 此处不再需要包装 saveCfg。 */

  /* ---------- 字体（优先使用 web/js/fonts.js 的 XY.Fonts） ---------- */
  var FONT_BASE = [
    { id: 'system', name: '系统', note: '跟随系统', stack: '' },
    { id: 'inter', name: 'Inter', note: '拉丁无衬线', stack: '"Inter","Noto Sans SC","PingFang SC","Microsoft YaHei",sans-serif' },
    { id: 'manrope', name: 'Manrope', note: '几何标题', stack: '"Manrope","Inter","Noto Sans SC","PingFang SC",sans-serif' },
    { id: 'noto-sans-sc', name: '思源黑体', note: '中文黑体', stack: '"Noto Sans SC","PingFang SC","Microsoft YaHei",sans-serif' }
  ];
  function fontList() {
    var out = [];
    var reg = window.XY && window.XY.Fonts && window.XY.Fonts.list;
    if (Array.isArray(reg) && reg.length) {
      reg.forEach(function (f) {
        if (!f || !f.id) return;
        out.push({
          id: f.id,
          name: f.name || f.id,
          note: f.note || '',
          stack: f.sans || f.stack || f.family || ''
        });
      });
    } else {
      FONT_BASE.forEach(function (f) { out.push({ id: f.id, name: f.name, note: f.note, stack: f.stack }); });
    }
    var extra = window.XY_FONTS;
    if (Array.isArray(extra)) {
      extra.forEach(function (f) {
        if (!f || !f.id || !f.name) return;
        var stack = f.stack || f.family || f.css || '';
        var hit = null;
        out.forEach(function (x) { if (x.id === f.id) hit = x; });
        if (hit) { hit.name = f.name; if (stack) hit.stack = stack; if (f.note) hit.note = f.note; }
        else out.push({ id: f.id, name: f.name, note: f.note || '', stack: stack });
      });
    }
    return out;
  }
  function fontStackOf(id) {
    if (!id || id === 'system') return '';
    var hit = null;
    fontList().forEach(function (x) { if (x.id === id) hit = x; });
    if (hit) return hit.stack || '';
    if (typeof id === 'string' && id.indexOf(',') >= 0) return id;
    return '';
  }
  function applyFont(id) {
    var F = window.XY && window.XY.Fonts;
    if (F && typeof F.apply === 'function') {
      try { F.apply(id || 'system'); return; } catch (e) {}
    }
    var html = document.documentElement;
    var stack = fontStackOf(id);
    html.style.removeProperty('--font-serif');
    if (!stack) {
      html.style.removeProperty('--font-sans');
      html.style.removeProperty('--font-display');
      html.removeAttribute('data-font');
      return;
    }
    html.style.setProperty('--font-sans', stack);
    html.style.setProperty('--font-display', stack);
    html.setAttribute('data-font', id);
  }

  /* ---------- 控件片段 ---------- */
  function sec(title, en, body) {
    return '<section class="stg-sec"><div class="stg-sec-head"><h2>' + esc(title) + '</h2>' +
      (en ? '<span class="stg-sec-en">' + esc(en) + '</span>' : '') + '</div>' + body + '</section>';
  }
  function btn(act, label, solid) {
    return '<button class="btn small' + (solid ? ' solid' : '') + '" type="button" data-act="' + attr(act) + '">' + esc(label) + '</button>';
  }
  function seg(key, items, active) {
    return '<div class="seg stg-seg" data-seg="' + attr(key) + '">' + items.map(function (it) {
      return '<button type="button" data-val="' + attr(it[0]) + '" class="' + (String(active) === String(it[0]) ? 'on' : '') + '">' + esc(it[1]) + '</button>';
    }).join('') + '</div>';
  }
  function segLine(key, label, items, active) {
    return '<div class="stg-line"><span class="stg-line-label">' + esc(label) + '</span>' + seg(key, items, active) + '</div>';
  }
  function swLine(key, label, on) {
    return '<div class="stg-line" data-sw="' + attr(key) + '"><span class="stg-line-label">' + esc(label) + '</span>' +
      '<span class="switch' + (on ? ' on' : '') + '" role="switch" aria-checked="' + (!!on) + '"></span></div>';
  }
  function slider(key, label, value, min, max, step, unit) {
    return '<div class="stg-slider" data-slider="' + attr(key) + '">' +
      '<div class="stg-slider-head"><span>' + esc(label) + '</span><b>' + value + (unit || '') + '</b></div>' +
      '<input class="range" type="range" min="' + min + '" max="' + max + '" step="' + step + '" value="' + value + '"></div>';
  }
  function note(html) { return '<div class="stg-note">' + html + '</div>'; }

  function bindSeg(panel, key, cb) {
    var box = panel.querySelector('[data-seg="' + key + '"]');
    if (!box) return;
    box.addEventListener('click', function (e) {
      var b = e.target.closest('[data-val]');
      if (!b) return;
      Array.prototype.forEach.call(box.querySelectorAll('[data-val]'), function (x) { x.classList.toggle('on', x === b); });
      cb(b.getAttribute('data-val'));
    });
  }
  function bindSwitches(panel, map) {
    Array.prototype.forEach.call(panel.querySelectorAll('[data-sw]'), function (line) {
      var fn = map[line.getAttribute('data-sw')];
      if (!fn) return;
      line.addEventListener('click', function (e) {
        if (e.target.closest('input,select,textarea,a,button')) return;
        var sw = line.querySelector('.switch');
        if (!sw) return;
        var on = !sw.classList.contains('on');
        sw.classList.toggle('on', on);
        sw.setAttribute('aria-checked', on ? 'true' : 'false');
        fn(on);
      });
    });
  }
  function bindSlider(panel, key, cb, fmt) {
    var box = panel.querySelector('[data-slider="' + key + '"]');
    if (!box) return;
    var input = box.querySelector('input');
    var out = box.querySelector('b');
    if (!input) return;
    input.addEventListener('input', function () {
      var v = Number(input.value);
      if (out) out.textContent = fmt ? fmt(v) : String(v);
      cb(v);
    });
  }
  function onAct(panel, handler) {
    panel.onclick = function (e) {
      var b = e.target.closest('[data-act]');
      if (!b) return;
      handler(b.getAttribute('data-act'), b, e);
    };
  }

  /* ---------- 账号动作（auth-agent 提供 window.XY.Accounts） ---------- */
  function accountHost() { return (window.XY && window.XY.Accounts) || window.Accounts || null; }
  function accountError(title, err) {
    var fn = window.XY && window.XY.accountActionError;
    if (typeof fn === 'function') { try { fn(err); return; } catch (e) {} }
    X.errorDialog(title, err);
  }
  function openAccountSwitch() {
    var A = accountHost();
    if (A) {
      var names = ['openSwitch', 'openSwitcher', 'open', 'show'];
      for (var i = 0; i < names.length; i++) {
        if (typeof A[names[i]] === 'function') {
          try { A[names[i]](); } catch (err) { accountError('切换账号失败', err); }
          return true;
        }
      }
    }
    return false;
  }
  function reloginHash() { return '#/login?relogin=1'; }
  function doLogout(done) {
    X.confirm('退出登录', '退出后收藏、每日推荐与云盘需要重新登录才能使用。', '退出登录').then(function (ok) {
      if (!ok) return;
      api().logout().then(function () {
        toast('已退出登录');
        if (typeof done === 'function') done();
      }).catch(function (err) { X.errorDialog('退出登录失败', err); });
    });
  }
  function doSwitch(done) {
    if (openAccountSwitch()) return;
    toast('在登录页登录或切换账号');
    if (typeof done === 'function') done();
    location.hash = reloginHash();
  }
  function doRelogin(done) {
    var A = accountHost();
    if (A && typeof A.relogin === 'function') { try { A.relogin(); return; } catch (e) {} }
    api().api('/login/refresh', {}).then(function () {
      return api().verifySession();
    }).then(function (ok) {
      if (ok === false) {
        X.errorDialog('登录已失效', '请重新登录');
        if (typeof done === 'function') done();
        location.hash = reloginHash();
      } else {
        toast('登录状态已刷新');
        if (typeof done === 'function') done();
      }
    }).catch(function (err) { accountError('重新登录失败', err); });
  }
  function copyCookie() {
    var s = api().getSession ? api().getSession() : {};
    var cookie = s && s.cookie;
    if (!cookie) { X.errorDialog('复制 Cookie', '当前没有登录凭据'); return; }
    var done = function () { toast('Cookie 已复制'); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(cookie).then(done).catch(function (err) { X.errorDialog('复制失败', err); });
      return;
    }
    try {
      var t = document.createElement('textarea');
      t.value = cookie;
      t.style.position = 'fixed';
      t.style.opacity = '0';
      document.body.appendChild(t);
      t.select();
      document.execCommand('copy');
      t.remove();
      done();
    } catch (err) { X.errorDialog('复制失败', err); }
  }

  /* ---------- 各分类渲染 ---------- */
  function renderAccount(panel) {
    var s = (api().getSession ? api().getSession() : {}) || {};
    var logged = api().isLoggedIn();
    var prof = s.profile || {};
    var title = logged ? (prof.nickname || '网易云用户') : '未登录';
    var sub = logged ? ('UID ' + (s.userId || '-')) : '可以浏览、搜索与试听';
    panel.innerHTML =
      sec('身份', 'ACCOUNT',
        '<div class="stg-identity">' +
          '<div class="stg-avatar">' + X.cover(prof.avatarUrl || '', { size: 200, title: prof.nickname || 'U' }) + '</div>' +
          '<div class="stg-identity-main"><b>' + esc(title) + '</b><span>' + esc(sub) + '</span></div>' +
        '</div>' +
        '<div class="stg-actions">' +
          (logged
            ? btn('logout', '退出登录') + btn('switch', '切换账号') + btn('relogin', '重新登录') + btn('copycookie', '复制 Cookie')
            : btn('login', '登录账号', true) + btn('register', '注册账号') + btn('switch', '切换账号')) +
        '</div>') +
      sec('登录方式', 'LOGIN', note('Cookie 登录，不保存账号密码；登录凭据只保存在本机。'));
    onAct(panel, function (act) {
      if (act === 'login') { close(); location.hash = '#/login'; }
      else if (act === 'register') { close(); location.hash = '#/register'; }
      else if (act === 'logout') doLogout(function () { close(); if (window.XY.rerender) window.XY.rerender(); });
      else if (act === 'switch') doSwitch(close);
      else if (act === 'relogin') doRelogin(close);
      else if (act === 'copycookie') copyCookie();
    });
  }

  function renderAppearance(panel) {
    var c = cfg();
    var current = c.fontFamily || 'system';
    var fonts = fontList();
    var curStack = fontStackOf(current);
    panel.innerHTML =
      sec('主题', 'THEME', '<div class="theme-grid" id="stgTheme">' + X.themeList().map(function (t) {
        return '<div class="theme-card' + (c.theme === t.id ? ' on' : '') + '" data-theme-id="' + attr(t.id) + '">' +
          '<div class="theme-swatch" style="background:' + t.swatch + '"></div>' +
          '<b>' + esc(t.name) + '</b><span>' + esc(t.en || '自定义') + '</span></div>';
      }).join('') + '</div>' +
        '<div class="stg-theme-actions">' +
        '<button class="btn small" type="button" data-theme-center="1">' +
        '<svg class="ico" viewBox="0 0 24 24"><path fill="currentColor" d="M12 2.6C6.8 2.6 2.6 6.8 2.6 12s4.2 9.4 9.4 9.4c.9 0 1.6-.7 1.6-1.6 0-.4-.1-.8-.4-1.1-.3-.3-.4-.7-.4-1 0-.9.7-1.6 1.6-1.6h1.9c2.8 0 5.1-2.3 5.1-5.1C21.4 6.4 17.2 2.6 12 2.6z"/><circle cx="7.8" cy="10" r="1.2" fill="var(--bg, #071019)"/><circle cx="12" cy="7.6" r="1.2" fill="var(--bg, #071019)"/><circle cx="16.2" cy="10" r="1.2" fill="var(--bg, #071019)"/></svg>主题中心</button>' +
        '<span class="stg-inline-note">上传 zip 主题包 · 快捷键 Ctrl+Alt+C+J</span></div>') +
      sec('字体', 'FONT',
        '<div class="stg-font-list" id="stgFonts">' + fonts.map(function (f) {
          return '<button class="stg-font' + (f.id === current ? ' on' : '') + '" type="button" data-font="' + attr(f.id) + '"' +
            (f.note ? ' title="' + attr(f.note) + '"' : '') + '>' +
            '<b>' + esc(f.name) + '</b><span style="font-family:' + attr(f.stack || 'inherit') + '">潮起潮落 Undula</span></button>';
        }).join('') + '</div>' +
        '<div class="stg-font-preview" id="stgFontPreview"><span style="font-family:' + attr(curStack || 'inherit') + '">Undula 潮起潮落，声音的形状</span></div>') +
      sec('性能', 'PERFORMANCE',
        swLine('powersaver', '节能模式', c.powerSaver === true) +
        '<p class="stg-inline-note">关闭背景视频、玻璃模糊与高开销动画，降低 CPU / GPU 占用</p>');
    var themeBox = panel.querySelector('#stgTheme');
    if (themeBox) themeBox.onclick = function (e) {
      var card = e.target.closest('[data-theme-id]');
      if (!card) return;
      X.setTheme(card.getAttribute('data-theme-id'));
      Array.prototype.forEach.call(themeBox.children, function (x) { x.classList.toggle('on', x === card); });
    };
    var themeCenterBtn = panel.querySelector('[data-theme-center]');
    if (themeCenterBtn) themeCenterBtn.onclick = function () {
      if (window.UndulaThemePack && window.UndulaThemePack.openCenter) window.UndulaThemePack.openCenter();
      else toast('主题中心模块未加载');
    };
    var fontBox = panel.querySelector('#stgFonts');
    if (fontBox) fontBox.onclick = function (e) {
      var b = e.target.closest('[data-font]');
      if (!b) return;
      var id = b.getAttribute('data-font');
      if (window.XY && window.XY.Fonts && window.XY.Fonts.apply) applyFont(id);
      else { save({ fontFamily: id }); applyFont(id); }
      Array.prototype.forEach.call(fontBox.children, function (x) { x.classList.toggle('on', x === b); });
      var pv = panel.querySelector('#stgFontPreview span');
      if (pv) pv.style.fontFamily = fontStackOf(id) || 'inherit';
      toast('已切换字体');
    };
    bindSwitches(panel, {
      powersaver: function (on) {
        save({ powerSaver: on });
        if (X.applyPowerSaver) X.applyPowerSaver(on);
        toast(on ? '节能模式已开启' : '节能模式已关闭');
      }
    });
  }

  function bgBlockHTML(page, title) {
    var conf = X.Bg ? X.Bg.conf() : null;
    var cf = conf ? (page === 'lyrics' && conf.lyrics.useHome ? conf.home : conf[page]) : { type: 'none', src: '', blur: 0, dim: 0.3 };
    return '<div class="bg-block" data-bg="' + page + '">' +
      '<div class="bg-block-head"><b>' + esc(title) + '</b>' +
      (page === 'lyrics' ? '<button class="btn small" data-bg-home type="button">跟随主页</button>' : '') +
      '<span class="bg-name hint"></span>' +
      '<button class="btn small" data-bgpick type="button">选择文件</button></div>' +
      '<div class="seg" style="margin:8px 0">' +
      [['none', '无'], ['image', '图片'], ['video', '视频']].map(function (p) {
        return '<button type="button" data-bgt="' + p[0] + '" class="' + (cf.type === p[0] ? 'on' : '') + '">' + p[1] + '</button>';
      }).join('') + '</div>' +
      '<div class="bg-sliders">' +
      '<label>模糊<input type="range" min="0" max="30" step="1" data-bgf="blur" value="' + (cf.blur || 0) + '"></label>' +
      '<label>暗度<input type="range" min="0" max="0.85" step="0.02" data-bgf="dim" value="' + (cf.dim == null ? 0.3 : cf.dim) + '"></label>' +
      '</div></div>';
  }
  function isWanderTheme() {
  try { return cfg().theme === 'wandering-earth' || document.documentElement.classList.contains('le-theme'); } catch (e) { return false; }
}
function renderBackground(panel) {
    if (!X.Bg) { panel.innerHTML = note('背景模块尚未加载'); return; }
    panel.innerHTML = sec('主页背景', 'HOME', bgBlockHTML('home', '主页')) +
      sec('歌词页背景', 'LYRICS', bgBlockHTML('lyrics', '歌词页')) +
      (isWanderTheme() ? sec('三维建模', '3D SCENE', swLine('scene3d', '使用三维建模场景作为动态背景（主题支持时生效）', cfg().scene3dBackdrop !== false)) : sec('MV 背景', 'MV BACKDROP', swLine('mvbg', '播放 MV 时使用 MV 画面作为歌词页动态背景（歌曲含 MV 时生效）', cfg().mvBackdrop === true)));
    Array.prototype.forEach.call(panel.querySelectorAll('[data-bg]'), function (wrap) {
      var page = wrap.getAttribute('data-bg');
      function paint() {
        var conf = X.Bg.conf();
        var cf = page === 'lyrics' && conf.lyrics.useHome ? conf.home : conf[page];
        Array.prototype.forEach.call(wrap.querySelectorAll('[data-bgt]'), function (b) {
          b.classList.toggle('on', b.getAttribute('data-bgt') === (cf.type || 'none'));
        });
        var name = wrap.querySelector('.bg-name');
        if (name) name.textContent = cf.src ? cf.src.split(/[\\/]/).pop() : '未选择';
        var useHome = wrap.querySelector('[data-bg-home]');
        if (useHome) useHome.classList.toggle('on', !!conf.lyrics.useHome);
        Array.prototype.forEach.call(wrap.querySelectorAll('[data-bgf]'), function (r) {
          if (r.getAttribute('data-bgf') === 'blur') r.value = cf.blur || 0;
          if (r.getAttribute('data-bgf') === 'dim') r.value = cf.dim == null ? 0.3 : cf.dim;
        });
      }
      wrap.addEventListener('click', function (e) {
        var t = e.target.closest('[data-bgt]');
        if (t) { X.Bg.set(page, { type: t.getAttribute('data-bgt') }); paint(); return; }
        var pick = e.target.closest('[data-bgpick]');
        if (pick) {
          if (!window.xyDesktop || !window.xyDesktop.media) { X.errorDialog('无法选择文件', '仅桌面版支持选择背景文件'); return; }
          var type = (X.Bg.conf()[page] || {}).type;
          var kind = type === 'video' ? 'bg-video' : 'bg-image';
          window.xyDesktop.media.pickFolder(kind).then(function (file) {
            if (!file) return;
            X.Bg.set(page, { src: file, type: kind === 'bg-video' ? 'video' : 'image' });
            paint();
            toast('背景已更新');
          }).catch(function (err) { X.errorDialog('设置背景失败', err); });
          return;
        }
        var home = e.target.closest('[data-bg-home]');
        if (home) { X.Bg.sameAsHome(!X.Bg.conf().lyrics.useHome); paint(); }
      });
      wrap.addEventListener('input', function (e) {
        var r = e.target.closest('[data-bgf]');
        if (!r) return;
        var patch = {};
        patch[r.getAttribute('data-bgf')] = Number(r.value);
        X.Bg.set(page, patch);
      });
      paint();
    });
    bindSwitches(panel, {
      scene3d: function (on) {
        save({ scene3dBackdrop: on });
        try { document.dispatchEvent(new CustomEvent('xy:scene3d', { detail: { id: 0, url: '' } })); } catch (e) {}
        toast(on ? '已开启三维建模背景' : '已关闭三维建模背景');
      },
      mvbg: function (on) {
        save({ mvBackdrop: on });
        try { document.dispatchEvent(new CustomEvent('xy:lyricmv', { detail: { id: 0, url: '' } })); } catch (e) {}
        toast(on ? '已开启 MV 背景' : '已关闭 MV 背景');
      }
    });
    document.addEventListener('xy:bg', function () { /* 其它入口改背景后重绘由下次打开保证 */ });
  }

  function lyricPreviewHTML() {
    var c = cfg();
    var scale = Number(c.lyricFontSize) || 1;
    var pronOn = c.showPron !== false;
    var trOn = c.showTranslation !== false;
    var line = '这是一句歌词';
    var tr = '这是歌词翻译';
    var pron = 'zhè shì yī jù gē cí';
    var st = player() && window.Player.state;
    if (st && st.track && st.lyric && st.lyric.length) {
      var i = st.lyricIndex >= 0 ? st.lyricIndex : 0;
      var cur = st.lyric[i] || st.lyric[0] || {};
      if (cur.s) line = cur.s;
      if (cur.tr) tr = cur.tr;
      var pr = cur.pron || cur.roman || cur.pronunciation || '';
      if (pr) pron = pr;
    }
    return '<div class="stg-lyric-preview" style="--stg-lyric-scale:' + scale + '">' +
      (pronOn ? '<div class="stgp-pron">' + esc(pron) + '</div>' : '') +
      '<div class="stgp-line">' + esc(line) + '</div>' +
      (trOn ? '<div class="stgp-tr">' + esc(tr) + '</div>' : '') + '</div>';
  }
  /* 优先使用 lyrics-v3.js 提供的完整歌词设置块（含 5 种歌词调整与同款预览），失败时回退内置控件 */
  function renderLyrics(panel) {
    if (typeof window.XY_LYRICS_SETTINGS === 'function') {
      try {
        panel.innerHTML = '<div class="stg-lyrics-ext"></div>';
        var ext = panel.querySelector('.stg-lyrics-ext');
        window.XY_LYRICS_SETTINGS(ext);
        if (ext && ext.firstChild && ext.innerHTML.length > 40) {
          panel.__stgCleanup = function () { try { if (ext && ext.__lyrDestroy) ext.__lyrDestroy(); } catch (e) {} };
          return;
        }
      } catch (e) { /* 回退到内置控件 */ }
    }
    renderLyricsNative(panel);
  }
  function renderLyricsNative(panel) {
    var c = cfg();
    var mode = c.lyricMode === 'elastic' ? 'elastic' : 'smooth';
    var size = Math.round(((Number(c.lyricFontSize) || 1) * 100));
    panel.innerHTML =
      sec('滚动', 'SCROLL',
        segLine('lry-mode', '滚动模式', [['smooth', '平滑'], ['elastic', '弹性']], mode) +
        slider('lry-size', '字号', size, 70, 160, 5, '%') +
        slider('lry-delay', '延迟', Number(c.lyricDelay) || 0, 0, 800, 20, 'ms')) +
      sec('显示', 'DISPLAY',
        swLine('yrc', '逐字歌词', c.yrc !== false) +
        swLine('pron', '发音', c.showPron !== false) +
        swLine('tr', '翻译', c.showTranslation !== false) +
        swLine('mvbg', isWanderTheme() ? '三维建模背景' : 'MV 背景', isWanderTheme() ? c.scene3dBackdrop !== false : c.mvBackdrop === true)) +
      sec('预览', 'PREVIEW', lyricPreviewHTML());
    bindSeg(panel, 'lry-mode', function (v) { save({ lyricMode: v }); });
    bindSlider(panel, 'lry-size', function (v) {
      save({ lyricFontSize: v / 100 });
      var pv = panel.querySelector('.stg-lyric-preview');
      if (pv) pv.style.setProperty('--stg-lyric-scale', v / 100);
    }, function (v) { return v + '%'; });
    bindSlider(panel, 'lry-delay', function (v) { save({ lyricDelay: v }); }, function (v) { return v + 'ms'; });
    bindSwitches(panel, {
      yrc: function (on) { save({ yrc: on }); if (player() && player().reloadLyric) player().reloadLyric(); },
      pron: function (on) { save({ showPron: on }); },
      tr: function (on) { save({ showTranslation: on }); if (player() && player().reloadLyric) player().reloadLyric(); },
      mvbg: function (on) {
      if (isWanderTheme()) {
        save({ scene3dBackdrop: on });
        try { document.dispatchEvent(new CustomEvent('xy:scene3d', { detail: { on: on } })); } catch (e) {}
      } else {
        save({ mvBackdrop: on });
        try { document.dispatchEvent(new CustomEvent('xy:lyricmv', { detail: { id: 0, url: '' } })); } catch (e) {}
      }
    }
    });
  }

  function renderPlayback(panel) {
    var c = cfg();
    var p = player();
    var vol = Math.round((c.volume == null ? 0.75 : Number(c.volume)) * 100);
    var speed = String(Number(c.speed) || 1);
    panel.innerHTML =
      sec('切换', 'SWITCH',
        swLine('crossfade', '切歌淡入淡出', c.crossfade !== false) +
        segLine('preload', '预加载', [['0', '关'], ['1', '1 首'], ['2', '2 首'], ['3', '3 首']], String(c.preloadCount == null ? 2 : c.preloadCount)) +
        swLine('progressCache', '缓存播放进度', c.progressCache !== false)) +
      sec('播放', 'PLAY',
        slider('volume', '默认音量', vol, 0, 100, 1, '%') +
        segLine('speed', '倍速', [['0.75', '0.75x'], ['1', '1.0x'], ['1.25', '1.25x'], ['1.5', '1.5x'], ['2', '2.0x']], speed) +
        segLine('srcmode', '播放来源', [['online', '在线'], ['local', '本地']], (c.sourceMode === 'local' ? 'local' : 'online'))) +
      sec('音效', 'EFFECT',
        '<div class="stg-actions"><button class="btn small" type="button" data-act="eq">打开均衡器</button>' +
        '<span class="stg-inline-note">' + (c.eqEnabled ? '已启用' : '未启用') + '</span></div>');
    bindSwitches(panel, {
      crossfade: function (on) { save({ crossfade: on }); },
      progressCache: function (on) { save({ progressCache: on }); }
    });
    bindSeg(panel, 'preload', function (v) { save({ preloadCount: Number(v) }); });
    bindSeg(panel, 'speed', function (v) {
      var r = Number(v);
      save({ speed: r });
      if (p && p.setSpeed) p.setSpeed(r, true);
    });
    bindSeg(panel, 'srcmode', function (v) {
      save({ sourceMode: v });
      toast(v === 'local' ? '已切换到本地音乐' : '已切换到在线音乐');
    });
    bindSlider(panel, 'volume', function (v) {
      if (p && p.setVolume) p.setVolume(v / 100);
      else save({ volume: v / 100 });
    }, function (v) { return v + '%'; });
    onAct(panel, function (act) {
      if (act !== 'eq') return;
      if (p && p.openEq) p.openEq();
      else X.errorDialog('均衡器不可用', '播放内核尚未就绪');
    });
  }

  function renderSource(panel) {
    var c = cfg();
    var mode = c.mode === 'custom' ? 'custom' : (c.mode === 'remote' ? 'remote' : 'local');
    var modes = [['local', '本地服务'], ['custom', '自建服务'], ['remote', '公共服务']];
    panel.innerHTML =
      sec('接口地址', 'SERVER',
        '<div class="stg-mode-list">' + modes.map(function (m) {
          return '<div class="radio-line stg-mode' + (mode === m[0] ? ' on' : '') + '" data-mode="' + m[0] + '"><span class="dot"></span>' +
            '<span class="rl-main"><b>' + esc(m[1]) + '</b></span></div>';
        }).join('') + '</div>' +
        '<div class="field"><label>本地</label><input class="input" id="stgLocalBase" value="' + attr(X.BOOT.isElectron ? '/api' : (c.localBase || '')) + '"' + (X.BOOT.isElectron ? ' readonly' : '') + '></div>' +
        '<div class="field"><label>自建</label><input class="input" id="stgCustomBase" value="' + attr(c.customBase || '') + '" placeholder="https://your-api.example.com"></div>' +
        '<div class="field"><label>公共</label><input class="input" id="stgRemoteBase" value="' + attr(c.remoteBase || '') + '" placeholder="https://zm.wwoyun.cn"></div>' +
        '<div class="stg-actions"><button class="btn small solid" type="button" data-act="save">保存并应用</button>' +
        '<button class="btn small" type="button" data-act="test">测试连接</button><span class="stg-inline-note" id="stgTestOut"></span></div>') +
      sec('音质', 'QUALITY', segLine('quality', '默认音质',
        [['standard', '标准'], ['higher', '较高'], ['exhigh', '极高'], ['lossless', '无损'], ['hires', 'Hi-Res']], c.quality || 'exhigh')) +
      sec('当前', 'CURRENT', note('接口：' + esc(X.baseUrl() || '未配置') + '<br>身份：' + (api().isLoggedIn() ? '已登录' : '游客')));
    var current = mode;
    Array.prototype.forEach.call(panel.querySelectorAll('[data-mode]'), function (line) {
      line.addEventListener('click', function () {
        current = line.getAttribute('data-mode');
        Array.prototype.forEach.call(panel.querySelectorAll('[data-mode]'), function (x) { x.classList.toggle('on', x === line); });
      });
    });
    bindSeg(panel, 'quality', function (v) { save({ quality: v }); });
    function val(id) { var n = panel.querySelector(id); return n ? String(n.value || '').trim() : ''; }
    function baseFor(m) {
      if (m === 'custom') return val('#stgCustomBase');
      if (m === 'remote') return val('#stgRemoteBase');
      return val('#stgLocalBase');
    }
    onAct(panel, function (act) {
      if (act === 'save') {
        var patch = {
          mode: current,
          localBase: val('#stgLocalBase') || 'http://127.0.0.1:3000',
          customBase: val('#stgCustomBase'),
          remoteBase: val('#stgRemoteBase') || 'https://zm.wwoyun.cn'
        };
        save(patch);
        api().clearSession();
        api().ensureGuest(true).then(function () {
          toast('已保存，游客凭据已刷新');
        }).catch(function (err) { X.errorDialog('刷新游客凭据失败', err); });
      } else if (act === 'test') {
        var out = panel.querySelector('#stgTestOut');
        if (out) out.textContent = '测试中…';
        api().ping(baseFor(current)).then(function () {
          if (out) out.textContent = '连接成功';
        }).catch(function (err) {
          if (out) out.textContent = '连接失败';
          X.errorDialog('连接失败', err);
        });
      }
    });
  }

  function localConf() {
    var L = window.XY.Local;
    var lc = (L && L.config) ? L.config() : { playDir: '', downloadDir: '' };
    var c = cfg();
    return { playDir: lc.playDir || c.localFolder || '', downloadDir: lc.downloadDir || c.downloadFolder || '' };
  }
  function downloadHash() {
    var routes = window.XY_ROUTES || [];
    for (var i = 0; i < routes.length; i++) {
      var r = routes[i];
      if (!r || !r.re) continue;
      var src = String(r.re.source || '');
      if (!/download/i.test(src)) continue;
      if (r.hash) return r.hash;
      var plain = src.replace(/^\^/, '').replace(/\$$/, '').replace(/\\\//g, '/');
      if (/^\/[a-z0-9\-_]+$/i.test(plain)) return '#' + plain;
    }
    return '';
  }
  function renderHistory(panel) {
    function paint() {
      var list = (window.History && History.searches) ? History.searches() : [];
      panel.innerHTML =
        sec('搜索历史', 'SEARCH HISTORY',
          list.length
            ? '<div class="stg-hist">' + list.map(function (k, i) {
                return '<div class="stg-hist-row"><span class="stg-hist-k">' + esc(k) + '</span>' +
                  '<button class="icon-btn sm stg-hist-del" type="button" data-hist-del="' + attr(k) + '" aria-label="删除">' +
                  '<svg class="ico"><use href="#i-close"></use></svg></button></div>';
              }).join('') + '</div>' +
              '<div class="stg-actions"><button class="btn small" type="button" data-hist-clear>清空搜索历史</button></div>'
            : '<div class="stg-inline-note">暂无搜索历史</div>' +
              '<div class="stg-actions"><a class="btn small" href="#/search" data-goto="#/search">去搜索</a></div>');
      var del = panel.querySelector('[data-hist-del]');
      panel.onclick = function (e) {
        var d = e.target.closest('[data-hist-del]');
        if (d && window.History && History.removeSearch) {
          History.removeSearch(d.getAttribute('data-hist-del'));
          paint();
          return;
        }
        if (e.target.closest('[data-hist-clear]') && window.History && History.clearSearches) {
          History.clearSearches();
          paint();
          toast('搜索历史已清空');
        }
      };
    }
    paint();
  }

  function renderDownloads(panel) {
    var lc = localConf();
    var c = cfg();
    var avail = !!(window.XY.Local && window.XY.Local.available && window.XY.Local.available());
    var dl = downloadHash();
    panel.innerHTML =
      sec('文件夹', 'FOLDER',
        '<div class="field"><label>音频播放文件夹</label><div class="stg-input-row">' +
        '<input class="input" id="stgPlayDir" readonly value="' + attr(lc.playDir) + '" placeholder="未选择">' +
        '<button class="btn small" type="button" data-act="pick-play">选择</button></div></div>' +
        '<div class="field"><label>音乐下载文件夹</label><div class="stg-input-row">' +
        '<input class="input" id="stgDlDir" readonly value="' + attr(lc.downloadDir) + '" placeholder="默认系统下载目录">' +
        '<button class="btn small" type="button" data-act="pick-dl">选择</button></div></div>' +
        '<div class="stg-actions"><button class="btn small" type="button" data-act="scan">扫描本地音乐</button>' +
        '<button class="btn small" type="button" data-act="open-local">打开本地音乐</button></div>' +
        (avail ? '' : note('文件夹选择仅在桌面版可用。'))) +
      sec('下载', 'DOWNLOAD',
        swLine('downloadTag', '写入封面与歌词标签', c.downloadTag !== false) +
        '<div class="stg-actions"><button class="btn small" type="button" data-act="clear-cache">清除播放缓存</button>' +
        (dl ? '<button class="btn small" type="button" data-act="open-downloads">下载管理</button>' : '') + '</div>');
    bindSwitches(panel, {
      downloadTag: function (on) { save({ downloadTag: on }); }
    });
    onAct(panel, function (act) {
      if (act === 'pick-play' || act === 'pick-dl') {
        if (!window.XY.Local || !window.XY.Local.available()) { X.errorDialog('无法选择文件夹', '仅桌面版支持选择文件夹'); return; }
        var kind = act === 'pick-play' ? 'play' : 'download';
        window.XY.Local.pickFolder(kind).then(function (dir) {
          if (!dir) return;
          var input = panel.querySelector(kind === 'play' ? '#stgPlayDir' : '#stgDlDir');
          if (input) input.value = dir;
          save(kind === 'play' ? { localFolder: dir } : { downloadFolder: dir });
          toast('已保存文件夹');
        }).catch(function (err) { X.errorDialog('选择文件夹失败', err); });
      } else if (act === 'scan') {
        if (!window.XY.Local || !window.XY.Local.available()) { X.errorDialog('无法扫描本地音乐', '仅桌面版支持本地音乐'); return; }
        toast('正在扫描…');
        window.XY.Local.scan().then(function (list) { toast('已扫描 ' + list.length + ' 首'); })
          .catch(function (err) { X.errorDialog('扫描失败', err); });
      } else if (act === 'open-local') { close(); location.hash = '#/local'; }
      else if (act === 'open-downloads') { if (dl) { close(); location.hash = dl; } }
      else if (act === 'clear-cache') {
        try { localStorage.removeItem(X.keys.queue); } catch (e) {}
        toast('播放缓存已清除');
      }
    });
  }

  function renderDeskLyric(panel) {
    var c = cfg();
    var p = player();
    var ao = Object.assign({}, c.alwaysOnTop || {});
    var avail = !!(p && p.deskLyricAvailable);
    panel.innerHTML =
      sec('桌面歌词', 'DESKTOP LYRIC',
        '<div class="stg-actions"><button class="btn small' + (avail ? '' : ' debug') + '" type="button" data-act="toggle">' +
        (avail ? '开启 / 关闭' : '桌面版可用') + '</button><span class="stg-inline-note" id="stgDeskState">' + (avail ? '已就绪' : '当前环境不支持独立歌词窗') + '</span></div>') +
      sec('置顶', 'ON TOP', swLine('ao-desk', '桌面歌词置顶', ao.desktopLyric !== false) +
        note('其它窗口的置顶在「窗口」分类中设置。'));
    bindSwitches(panel, {
      'ao-desk': function (on) {
        var next = Object.assign({}, cfg().alwaysOnTop || {}, { desktopLyric: on });
        save({ alwaysOnTop: next });
        try { document.dispatchEvent(new CustomEvent('xy:alwaysontop', { detail: next })); } catch (e) {}
        toast(on ? '桌面歌词已置顶' : '桌面歌词取消置顶');
      }
    });
    onAct(panel, function (act) {
      if (act !== 'toggle') return;
      if (!p || !p.toggleDesktopLyric) { X.errorDialog('桌面歌词不可用', '桌面歌词需要桌面版环境'); return; }
      p.toggleDesktopLyric();
      setTimeout(function () {
        var out = panel.querySelector('#stgDeskState');
        if (out) out.textContent = '已切换';
      }, 260);
    });
  }

  function renderWindow(panel) {
    var c = cfg();
    var ao = Object.assign({}, c.alwaysOnTop || {});
    var pin = Object.assign({}, c.windowPin || {});
    function pinBadge(name, on) {
      return '<div class="stg-pin' + (on ? ' on' : '') + '"><span>' + esc(name) + '</span><i>' + (on ? '已分离' : '未分离') + '</i></div>';
    }
    panel.innerHTML =
      sec('置顶', 'ON TOP',
        swLine('ao-main', '主窗口', !!ao.main) +
        swLine('ao-queue', '播放列表', !!ao.queue) +
        swLine('ao-lyric', '歌词侧栏', !!ao.lyricPanel) +
        swLine('ao-bar', '底栏播放控件', !!ao.playerBar) +
        swLine('ao-desk', '桌面歌词', ao.desktopLyric !== false)) +
      sec('分离', 'DETACH',
        '<div class="stg-pin-row">' + pinBadge('播放列表', !!pin.queue) + pinBadge('歌词侧栏', !!pin.lyric) + pinBadge('底栏封面', !!pin.player) + '</div>' +
        note('图钉分离与收回在对应窗口标题处操作。'));
    var map = {
      'ao-main': 'main', 'ao-queue': 'queue', 'ao-lyric': 'lyricPanel', 'ao-bar': 'playerBar', 'ao-desk': 'desktopLyric'
    };
    var handlers = {};
    Object.keys(map).forEach(function (key) {
      handlers[key] = function (on) {
        var next = Object.assign({}, cfg().alwaysOnTop || {});
        next[map[key]] = on;
        save({ alwaysOnTop: next });
        try { document.dispatchEvent(new CustomEvent('xy:alwaysontop', { detail: next })); } catch (e) {}
      };
    });
    bindSwitches(panel, handlers);
  }

  function renderShortcuts(panel) {
    var sc = Object.assign({ topWindow: 'Ctrl+Alt+T', favorite: 'Ctrl+Alt+F' }, cfg().shortcuts || {});
    panel.innerHTML =
      sec('快捷键', 'SHORTCUTS',
        '<div class="field"><label>置顶并唤起主窗口</label><input class="input" id="stgScTop" value="' + attr(sc.topWindow) + '" placeholder="Ctrl+Alt+T"></div>' +
        '<div class="field"><label>收藏当前歌曲</label><input class="input" id="stgScFav" value="' + attr(sc.favorite) + '" placeholder="Ctrl+Alt+F"></div>' +
        '<div class="stg-actions"><button class="btn small solid" type="button" data-act="save">保存</button></div>') +
      sec('说明', 'NOTE', note('组合键写法示例：Ctrl+Alt+T。修改后立即生效。'));
    onAct(panel, function (act) {
      if (act !== 'save') return;
      var top = panel.querySelector('#stgScTop');
      var fav = panel.querySelector('#stgScFav');
      save({ shortcuts: { topWindow: (top ? top.value : '').trim(), favorite: (fav ? fav.value : '').trim() } });
      toast('已保存快捷键');
    });
  }

  function renderDeveloper(panel) {
    var v = X.BOOT.versions || {};
    panel.innerHTML =
      sec('接口日志', 'LOG',
        '<div class="stg-line"><span class="stg-line-label">记录接口日志</span><span class="switch' + (window.DevLog && window.DevLog.isEnabled() ? ' on' : '') + '" data-log-switch role="switch"></span></div>' +
        '<div class="stg-actions"><button class="btn small" type="button" data-act="log">调试日志</button>' +
        '<button class="btn small" type="button" data-act="console">控制台</button>' +
        '<button class="btn small" type="button" data-act="export">导出日志</button>' +
        '<button class="btn small" type="button" data-act="diag">复制诊断信息</button></div>') +
      sec('运行环境', 'RUNTIME',
        '<div class="stg-note" id="stgDevInfo"></div>' +
        (X.BOOT.isElectron ? '<div class="stg-actions"><button class="btn small" type="button" data-act="restart">重启内置接口</button></div>' : '') +
        '<div class="stg-note" id="stgDevPorts"></div>');
    function paintDevInfo() {
      var info = panel.querySelector('#stgDevInfo');
      var ports = panel.querySelector('#stgDevPorts');
      var p = X.ports() || {};
      if (info) {
        info.innerHTML = '环境：' + (X.BOOT.isElectron ? '桌面版' : '浏览器') +
          '<br>接口：' + esc(X.baseUrl() || '未配置') +
          '<br>身份：' + (api().isLoggedIn() ? 'UID ' + (api().getSession().userId || '-') : '游客') +
          '<br>UA：' + esc(String(navigator.userAgent || '').slice(0, 96));
      }
      if (ports) {
        ports.textContent = X.BOOT.isElectron
          ? '端口：页面 ' + (p.uiPort || '-') + ' · 接口 ' + (p.apiPort || '-')
          : '端口：浏览器直连';
      }
    }
    paintDevInfo();
    var logSwitch = panel.querySelector('[data-log-switch]');
    if (logSwitch) {
      logSwitch.addEventListener('click', function () {
        var on = !logSwitch.classList.contains('on');
        logSwitch.classList.toggle('on', on);
        if (window.DevLog) window.DevLog.setEnabled(on);
        toast(on ? '已开启接口日志' : '已暂停接口日志');
      });
    }
    function exportLogs() {
      var text = (window.DevLog && window.DevLog.text()) || '暂无日志';
      var blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'undula-log-' + Date.now() + '.log';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 3000);
      toast('日志已导出');
    }
    onAct(panel, function (act) {
      if (act === 'export') { exportLogs(); return; }
      if (act === 'diag') {
        var info = ['Undula', 'base: ' + X.baseUrl(), 'mode: ' + cfg().mode,
          'electron: ' + !!X.BOOT.isElectron, 'ua: navigator.userAgent',
          'session: ' + (api().isLoggedIn() ? 'uid ' + api().getSession().userId : 'guest')].join('\n');
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(info).then(function () { toast('诊断信息已复制'); })
            .catch(function (err) { X.errorDialog('复制失败', err); });
        } else X.errorDialog('复制失败', '当前环境不支持剪贴板');
        return;
      }
      if (act === 'restart') {
        if (!window.xyDesktop || !window.xyDesktop.restartApi) return;
        window.xyDesktop.restartApi().then(function (st) {
          X.setPorts(st);
          paintDevInfo();
          toast('接口已重启，端口 ' + st.apiPort);
        }).catch(function (err) { X.errorDialog('重启接口失败', err); });
        return;
      }
      if (act === 'log') {
        X.modal({
          html: '<div class="modal-head"><b>调试日志</b><span class="hint" id="devCount" style="margin-left:auto"></span>' +
            '<button class="icon-btn sm" data-close="1">' + ico('close') + '</button></div>' +
            '<div class="modal-body" style="padding:0"><pre class="api-out" id="devLogBody" style="max-height:52vh"></pre></div>' +
            '<div class="modal-foot"><button class="btn small" id="devLogClear" type="button">清空</button>' +
            '<button class="btn small" id="devLogExport" type="button">导出</button></div>',
          onMount: function (box) {
            var body = box.querySelector('#devLogBody');
            var count = box.querySelector('#devCount');
            var off = null;
            function paint() {
              if (!window.DevLog) return;
              var list = window.DevLog.entries || [];
              if (count) count.textContent = list.length + ' 条';
              if (body) {
                body.textContent = list.length ? list.map(window.DevLog.format).join('\n') : '暂无日志';
                body.scrollTop = body.scrollHeight;
              }
            }
            paint();
            if (window.DevLog) off = window.DevLog.onChange(paint);
            function closeAll() { if (off) off(); X.closeModal(); }
            var closeBtn = box.querySelector('[data-close]');
            if (closeBtn) closeBtn.onclick = closeAll;
            var clearBtn = box.querySelector('#devLogClear');
            if (clearBtn) clearBtn.onclick = function () { if (window.DevLog) window.DevLog.clear(); paint(); };
            var expBtn = box.querySelector('#devLogExport');
            if (expBtn) expBtn.onclick = exportLogs;
            off = (window.DevLog && window.DevLog.onChange) ? window.DevLog.onChange(paint) : null;
          }
        });
        return;
      }
      if (act === 'console') {
        X.modal({
          html: '<div class="modal-head"><b>控制台</b><span class="hint" style="margin-left:auto">在页面上下文中执行 JS</span>' +
            '<button class="icon-btn sm" data-close="1">' + ico('close') + '</button></div>' +
            '<div class="modal-body"><div class="field"><label>代码</label>' +
            '<textarea class="input" id="devCode" rows="5" placeholder="XY.baseUrl()"></textarea></div>' +
            '<div class="stg-actions"><button class="btn small solid" id="devRun" type="button">执行</button></div>' +
            '<pre class="api-out" id="devOut" style="max-height:32vh;margin-top:12px">// 输出</pre></div>',
          onMount: function (box) {
            var closeBtn = box.querySelector('[data-close]');
            if (closeBtn) closeBtn.onclick = function () { X.closeModal(); };
            var run = box.querySelector('#devRun');
            if (run) run.onclick = function () {
              var code = box.querySelector('#devCode').value;
              var out = box.querySelector('#devOut');
              try {
                var res = (0, eval)(code);
                out.textContent = typeof res === 'string' ? res : JSON.stringify(res, null, 2);
              } catch (err) {
                out.textContent = 'ERROR: ' + (err && err.stack ? err.stack : err);
                X.errorDialog('执行失败', err);
              }
            };
          }
        });
      }
    });
  }

  function renderAbout(panel) {
    var c = cfg();
    panel.innerHTML =
      sec('Undula', 'ABOUT',
        '<div class="stg-about"><div class="stg-about-mark">Un</div>' +
        '<div class="stg-about-main"><b>Undula</b><span>本地优先的网易云音乐播放器</span></div></div>' +
        note('主题、字体、歌词与音源设置保存在本机；播放与账号数据通过配置的接口服务获取。')) +
      sec('开发者', 'DEVELOPER',
        '<div class="stg-about-main"><b>忧郁的流光仙莹伞</b><span>DeepSeek-V4.1-Flash</span></div>' +
        note('开发者：忧郁的流光仙莹伞  ·  DeepSeek-V4.1-Flash')) +
      sec('更多', 'MORE',
        '<div class="stg-actions">' +
        '<button class="btn small" type="button" data-goto="#/tutorial">使用教程</button>' +
        '<button class="btn small" type="button" data-goto="#/features">功能大全</button>' +
        '<button class="btn small" type="button" data-goto="#/api">接口中心</button>' +
        '</div>' +
        note('当前主题：' + esc((X.themeList().filter(function (t) { return t.id === c.theme; })[0] || {}).name || c.theme) +
          '<br>当前字体：' + esc((fontList().filter(function (f) { return f.id === (c.fontFamily || 'system'); })[0] || {}).name || '系统默认')));
  }

  /* ---------- 分类表 ---------- */
  function baseTabs() {
    return [
      { id: 'account', name: '账号', icon: 'i-user', render: renderAccount },
      { id: 'appearance', name: '外观', icon: 'i-sun', render: renderAppearance },
      { id: 'background', name: '背景', icon: 'i-image', render: renderBackground },
      { id: 'lyrics', name: '歌词', icon: 'i-edit', render: renderLyrics },
      { id: 'playback', name: '播放', icon: 'i-play', render: renderPlayback },
      { id: 'source', name: '音源', icon: 'i-cloud', render: renderSource },
      { id: 'downloads', name: '下载与本地', icon: 'i-download', render: renderDownloads },
      { id: 'history', name: '历史', icon: 'i-clock', render: renderHistory },
      { id: 'desklyric', name: '桌面歌词', icon: 'i-desktop', render: renderDeskLyric },
      { id: 'window', name: '窗口', icon: 'i-pip', render: renderWindow },
      { id: 'shortcuts', name: '快捷键', icon: 'i-keyboard', render: renderShortcuts },
      { id: 'developer', name: '开发者', icon: 'i-api', render: renderDeveloper },
      { id: 'about', name: '关于', icon: 'i-info', render: renderAbout }
    ];
  }
  function pinyinCompare(a, b) {
    a = String(a || '');
    b = String(b || '');
    try { return a.localeCompare(b, 'zh-Hans-CN-u-co-pinyin'); } catch (e) {}
    try { return a.localeCompare(b, 'zh'); } catch (e2) {}
    return a < b ? -1 : a > b ? 1 : 0;
  }
  function resolveTabs() {
    var list = baseTabs();
    var reg = (window.XY_SETTINGS_TABS || (X && X.settingsTabs) || []).slice();
    reg.forEach(function (t) {
      if (!t || !t.id || typeof t.render !== 'function') return;
      var name = t.name || t.id;
      var replaced = false;
      for (var i = 0; i < list.length; i++) {
        if (list[i].id === t.id) {
          list[i] = { id: t.id, name: name, icon: t.icon || list[i].icon, render: t.render };
          replaced = true;
          break;
        }
      }
      if (!replaced) list.push({ id: t.id, name: name, icon: t.icon || 'more', render: t.render });
    });
    list.sort(function (a, b) { return pinyinCompare(a.name, b.name); });
    /* 关于 / 开发者固定在设置菜单最下面（开发者在上、关于最后） */
    var BOTTOM = ['developer', 'about'];
    var tail = [];
    for (var bi = 0; bi < BOTTOM.length; bi++) {
      for (var bj = 0; bj < list.length; bj++) {
        if (list[bj].id === BOTTOM[bi]) { tail.push(list[bj]); list.splice(bj, 1); break; }
      }
    }
    list = list.concat(tail);
    return list;
  }

  /* ---------- 弹窗骨架 ---------- */
  var rootEl = null;
  var navEl = null;
  var panelEl = null;
  var openFlag = false;
  var activeTabId = '';
  var closeTimer = null;
  var panelCleanup = null;

  /* 切换/关闭分类前释放外部渲染器（如歌词预览的动画循环） */
  function runPanelCleanup() {
    if (panelCleanup) { try { panelCleanup(); } catch (e) {} panelCleanup = null; }
    if (!panelEl) return;
    try { if (panelEl.__lyrDestroy) { panelEl.__lyrDestroy(); panelEl.__lyrDestroy = null; } } catch (e) {}
    try { if (panelEl.__stgCleanup) { panelEl.__stgCleanup(); panelEl.__stgCleanup = null; } } catch (e) {}
  }

  function avatarHTML() {
    var s = (api() && api().getSession ? api().getSession() : {}) || {};
    var prof = s.profile || {};
    if (api() && api().isLoggedIn && api().isLoggedIn()) {
      return X.cover(prof.avatarUrl || '', { size: 120, title: prof.nickname || 'U' });
    }
    return '<span class="settings-avatar-fallback">U</span>';
  }
  function refreshHead() {
    if (!rootEl) return;
    var av = rootEl.querySelector('[data-go-me]');
    if (av) av.innerHTML = avatarHTML();
    var sub = rootEl.querySelector('.settings-head-sub');
    var s = (api() && api().getSession ? api().getSession() : {}) || {};
    var prof = s.profile || {};
    if (sub) sub.textContent = (api() && api().isLoggedIn && api().isLoggedIn()) ? (prof.nickname || '网易云用户') : '未登录';
  }
  function ensureRoot() {
    if (rootEl && rootEl.isConnected) return rootEl;
    rootEl = document.createElement('div');
    rootEl.id = 'settingsRoot';
    rootEl.className = 'settings-root';
    rootEl.hidden = true;
    rootEl.innerHTML =
      '<div class="settings-mask" data-settings-close="1"></div>' +
      '<div class="settings-dialog" role="dialog" aria-modal="true" aria-label="设置">' +
        '<header class="settings-head">' +
          '<button class="settings-avatar" type="button" data-go-me="1" title="我的">' + avatarHTML() + '</button>' +
          '<div class="settings-head-main"><b>设置</b><span class="settings-head-sub"></span></div>' +
          '<button class="icon-btn settings-close" type="button" data-settings-close="1" aria-label="关闭">' + ico('close') + '</button>' +
        '</header>' +
        '<div class="settings-main"><nav class="settings-nav" id="settingsNav"></nav>' +
        '<div class="settings-panel" id="settingsPanel"></div></div>' +
      '</div>';
    document.body.appendChild(rootEl);
    navEl = rootEl.querySelector('#settingsNav');
    panelEl = rootEl.querySelector('#settingsPanel');
    rootEl.addEventListener('click', function (e) {
      if (e.target.closest('[data-settings-close]')) { close(); return; }
      if (e.target.closest('[data-go-me]')) { close(); location.hash = '#/me'; return; }
      var go = e.target.closest('[data-goto]');
      if (go) { e.preventDefault(); close(); location.hash = go.getAttribute('data-goto'); }
    });
    navEl.addEventListener('click', function (e) {
      var b = e.target.closest('[data-tab]');
      if (!b) return;
      selectTab(b.getAttribute('data-tab'));
    });
    document.addEventListener('keydown', onKey);
  /* 主题切换（含从主题包切回自带主题）时重绘当前设置页：背景/歌词选项按新主题显示，避免残留三维建模/旧开关 */
  document.addEventListener('xy:theme', function () {
    if (!openFlag) return;
    try { refreshHead(); paintNav(resolveTabs()); if (activeTabId) selectTab(activeTabId); } catch (e) {}
  });
    return rootEl;
  }
  function onKey(e) {
    if (!openFlag) return;
    if (e.key !== 'Escape' && e.keyCode !== 27) return;
    var mr = document.getElementById('modalRoot');
    if (mr && mr.classList.contains('open')) return;
    close();
  }
  function paintNav(tabs) {
    if (!navEl) return;
    navEl.innerHTML = tabs.map(function (t) {
      return '<button class="settings-nav-item" type="button" data-tab="' + attr(t.id) + '" title="' + attr(t.name) + '">' +
        ico(t.icon || 'more') + '<span>' + esc(t.name) + '</span></button>';
    }).join('');
  }
  function selectTab(id) {
    if (!panelEl) return;
    var tabs = resolveTabs();
    var tab = null;
    tabs.forEach(function (t) { if (t.id === id) tab = t; });
    if (!tab) tab = tabs[0];
    if (!tab) return;
    activeTabId = tab.id;
    Array.prototype.forEach.call(navEl.children, function (b) {
      b.classList.toggle('on', b.getAttribute('data-tab') === tab.id);
    });
    runPanelCleanup();
    panelEl.innerHTML = '';
    panelEl.scrollTop = 0;
    panelEl.classList.remove('stg-enter');
    void panelEl.offsetWidth;
    panelEl.classList.add('stg-enter');
    try {
      var res = tab.render(panelEl);
      if (typeof res === 'string' && !panelEl.firstChild) panelEl.innerHTML = res;
      else if (res && typeof res.then === 'function') {
        res.then(function (html) {
          if (typeof html === 'string' && !panelEl.firstChild) panelEl.innerHTML = html;
        }).catch(function (err) { X.errorDialog('设置加载失败', err); });
      }
    } catch (err) {
      X.errorDialog('设置加载失败', err);
    }
    var onBtn = navEl.querySelector('[data-tab="' + tab.id + '"]');
    if (onBtn && onBtn.scrollIntoView) { try { onBtn.scrollIntoView({ block: 'nearest' }); } catch (e) {} }
  }
  function open(tabId) {
    ensureRoot();
    refreshHead();
    paintNav(resolveTabs());
    var want = tabId || activeTabId;
    var tabs = resolveTabs();
    if (!want || !tabs.some(function (t) { return t.id === want; })) want = tabs.length ? tabs[0].id : '';
    if (want) selectTab(want);
    rootEl.hidden = false;
    void rootEl.offsetWidth;
    rootEl.classList.add('open');
    document.body.classList.add('settings-open');
    openFlag = true;
  }
  function close() {
    if (!rootEl || !openFlag) return;
    openFlag = false;
    runPanelCleanup();
    rootEl.classList.remove('open');
    document.body.classList.remove('settings-open');
    if (closeTimer) clearTimeout(closeTimer);
    closeTimer = setTimeout(function () {
      if (rootEl && !openFlag) rootEl.hidden = true;
    }, 280);
  }
  function toggle() { if (openFlag) close(); else open(); }
  function isOpen() { return openFlag; }

  X.Settings = {
    open: open,
    close: close,
    toggle: toggle,
    isOpen: isOpen,
    tabs: resolveTabs,
    applyFont: applyFont
  };

  /* ---------- 我的 ---------- */
  function meBtn(act, label, solid) {
    return '<button class="btn' + (solid ? ' solid' : '') + '" type="button" data-me-act="' + attr(act) + '">' + esc(label) + '</button>';
  }
  function meEntries() {
    return [
      { href: '#/daily', icon: 'i-sun', name: '每日推荐', en: 'DAILY' },
      { href: '#/favorites', icon: 'i-heart', name: '收藏', en: 'LIKED' },
      { href: '#/cloud', icon: 'i-cloud', name: '云盘', en: 'CLOUD' },
      { href: '#/history', icon: 'i-list', name: '播放记录', en: 'HISTORY' },
      { href: '#/recent', icon: 'i-refresh', name: '最近播放', en: 'RECENT' },
      { href: '#/local', icon: 'i-disc', name: '本地音乐', en: 'LOCAL' },
      { href: '#/footprint', icon: 'i-home', name: '听歌足迹', en: 'FOOTPRINT' },
      { href: '#/yunbei', icon: 'i-disc', name: '云贝', en: 'YUNBEI' },
      { href: '#/vip', icon: 'i-star', name: '会员', en: 'VIP' },
      { href: '#/messages', icon: 'i-chat', name: '消息', en: 'MESSAGES' },
      { href: '#/topics', icon: 'i-chat', name: '话题', en: 'TOPICS' },
      { href: '#/podcast', icon: 'i-eq', name: '播客', en: 'PODCAST' },
      { href: '#/listen', icon: 'i-eq', name: '听歌识曲', en: 'LISTEN' },
      { href: '#/tutorial', icon: 'i-menu', name: '使用教程', en: 'GUIDE' },
      { href: '#/features', icon: 'i-menu', name: '功能大全', en: 'FEATURES' },
      { href: '#/api', icon: 'i-api', name: '接口中心', en: 'API' },
      { act: 'settings', icon: 'i-settings', name: '设置', en: 'SETTINGS' }
    ];
  }
  function paintMe(el) {
    if (!el) return;
    var logged = api() && api().isLoggedIn && api().isLoggedIn();
    var s = (api() && api().getSession ? api().getSession() : {}) || {};
    var prof = s.profile || {};
    var acts = logged
      ? meBtn('logout', '退出登录', true) + meBtn('switch', '切换账号') + meBtn('relogin', '重新登录')
      : meBtn('login', '登录账号', true) + meBtn('register', '注册账号') + meBtn('switch', '切换账号');
    var cards = meEntries().map(function (it) {
      var inner = '<span class="mc-ico">' + ico(it.icon) + '</span><span><b>' + esc(it.name) + '</b><i>' + esc(it.en || '') + '</i></span>';
      if (it.act) return '<button class="more-card" type="button" data-me-act="' + attr(it.act) + '">' + inner + '</button>';
      return '<a class="more-card" href="' + attr(it.href) + '">' + inner + '</a>';
    }).join('');
    el.innerHTML = '<div class="me-page">' +
      '<div class="me-head">' +
        '<div class="me-avatar">' + X.cover(prof.avatarUrl || '', { size: 240, title: prof.nickname || 'U' }) + '</div>' +
        '<div class="me-head-main"><h1 class="me-name">' + esc(logged ? (prof.nickname || '网易云用户') : '未登录') + '</h1>' +
        '<div class="me-sub">' + esc(logged ? ('UID ' + (s.userId || '-')) : '可以浏览、搜索与试听') + '</div></div>' +
      '</div>' +
      '<div class="me-actions">' + acts + '</div>' +
      '<button class="me-more-entry" type="button" data-me-act="more"><span>更多功能</span>' + ico('chevron') + '</button>' +
      '<div class="me-more" id="meMore"><div class="more-grid">' + cards + '</div></div>' +
      '</div>';
    el.onclick = function (e) {
      var b = e.target.closest('[data-me-act]');
      if (!b) return;
      var act = b.getAttribute('data-me-act');
      if (act === 'more') {
        var box = el.querySelector('#meMore');
        if (!box) return;
        var on = !box.classList.contains('open');
        box.classList.toggle('open', on);
        b.classList.toggle('open', on);
        return;
      }
      if (act === 'settings') { if (X.Settings) X.Settings.open(); return; }
      if (act === 'login') { location.hash = '#/login'; return; }
      if (act === 'register') { location.hash = '#/register'; return; }
      if (act === 'logout') { doLogout(function () { paintMe(el); }); return; }
      if (act === 'switch') { doSwitch(function () { paintMe(el); }); return; }
      if (act === 'relogin') { doRelogin(function () { paintMe(el); }); }
    };
  }
  Views.me = function (el) { paintMe(el); };

  /* ---------- 更多 ---------- */
  function routeExtraCards() {
    var out = [];
    var routes = window.XY_ROUTES || [];
    routes.forEach(function (r) {
      if (!r || !r.re || !r.title) return;
      var src = String(r.re.source || '');
      if (!/download/i.test(src)) return;
      var hash = '';
      if (r.hash) hash = r.hash;
      else {
        var plain = src.replace(/^\^/, '').replace(/\$$/, '').replace(/\\\//g, '/');
        if (/^\/[a-z0-9\-_]+$/i.test(plain)) hash = '#' + plain;
      }
      if (hash) out.push({ href: hash, icon: 'i-download', name: r.title, en: 'DOWNLOADS' });
    });
    return out;
  }
  Views.more = function (el) {
    var groups = [
      { title: '指南', items: [
        { href: '#/tutorial', icon: 'i-menu', name: '使用教程', en: 'GUIDE' }
      ] },
      { title: '音乐', items: [
        { href: '#/favorites', icon: 'i-heart', name: '收藏', en: 'LIKED' },
        { href: '#/daily', icon: 'i-sun', name: '每日推荐', en: 'DAILY' },
        { href: '#/local', icon: 'i-disc', name: '本地音乐', en: 'LOCAL' },
        { href: '#/cloud', icon: 'i-cloud', name: '云盘', en: 'CLOUD' },
        { href: '#/recent', icon: 'i-refresh', name: '最近播放', en: 'RECENT' },
        { href: '#/history', icon: 'i-list', name: '播放记录', en: 'RESUME' }
      ] },
      { title: '发现', items: [
        { href: '#/rank', icon: 'i-chart', name: '榜单', en: 'TOPLIST' },
        { href: '#/radio', icon: 'i-radio', name: '电台', en: 'RADIO' },
        { href: '#/video', icon: 'i-video', name: '视频', en: 'VIDEO' },
        { href: '#/podcast', icon: 'i-eq', name: '播客', en: 'PODCAST' },
        { href: '#/square', icon: 'i-disc', name: '歌单广场', en: 'SQUARE' },
        { href: '#/fm', icon: 'i-radio', name: '漫游', en: 'PERSONAL FM' }
      ] },
      { title: '社区', items: [
        { href: '#/messages', icon: 'i-chat', name: '消息', en: 'MESSAGES' },
        { href: '#/topics', icon: 'i-chat', name: '话题', en: 'TOPICS' },
        { href: '#/listen', icon: 'i-eq', name: '听歌识曲', en: 'LISTEN' },
        { href: '#/vip', icon: 'i-star', name: '会员', en: 'VIP' },
        { href: '#/yunbei', icon: 'i-disc', name: '云贝', en: 'YUNBEI' },
        { href: '#/footprint', icon: 'i-home', name: '听歌足迹', en: 'FOOTPRINT' }
      ] },
      { title: '系统', items: []
        .concat(routeExtraCards())
        .concat([
          { href: '#/features', icon: 'i-menu', name: '功能大全', en: 'FEATURES' },
          { href: '#/api', icon: 'i-api', name: '接口中心', en: 'API' }
        ]) }
    ];
    var html = '<div class="more-page"><div class="page-head"><h1>更多</h1><span class="sub">MORE</span></div>';
    groups.forEach(function (g) {
      if (!g.items.length) return;
      html += '<section class="more-group"><h2>' + esc(g.title) + '</h2><div class="more-grid">';
      g.items.forEach(function (it) {
        html += '<a class="more-card" href="' + attr(it.href) + '">' +
          '<span class="mc-ico">' + ico(it.icon) + '</span>' +
          '<span><b>' + esc(it.name) + '</b><i>' + esc(it.en) + '</i></span></a>';
      });
      html += '</div></section>';
    });
    html += '</div>';
    el.innerHTML = html;
  };

  /* ---------- 使用教程 ---------- */
  function tutCard(no, title, desc, steps) {
    return '<article class="tut-card"><div class="tut-k">' + esc(no) + '</div>' +
      '<h2>' + esc(title) + '</h2><p>' + desc + '</p><ol>' +
      steps.map(function (s) { return '<li>' + s + '</li>'; }).join('') + '</ol></article>';
  }
  Views.tutorial = function (el) {
    el.innerHTML = '<div class="page-head"><h1>使用教程</h1><span class="sub">GUIDE</span></div>' +
      '<div class="tut-list">' +
      tutCard('01', '设置弹窗',
        '设置改为弹窗形式，在任何页面都可以打开，不会打断播放与当前浏览位置。左侧分类按名称拼音首字母排序，其它模块注册的分类会自动并入同一菜单。',
        [
          '点击侧栏「设置」打开弹窗。',
          '弹窗顶部显示当前账号头像，点击头像会关闭设置并进入「我的」。',
          '左侧选择分类后，右侧修改即时生效并写入本机配置，无需额外保存。',
          '按 Esc 或点击弹窗外的遮罩区域可关闭弹窗。'
        ]) +
      tutCard('02', '队列拖拽排序',
        '播放列表支持长按拖动重排，松开后立即写入播放队列并保存到本机，重启后顺序保持不变。',
        [
          '打开播放列表（底栏列表按钮或侧栏「队列」）。',
          '在任一曲目上按住鼠标左键约 0.5 秒且保持不动，进入拖动状态。',
          '上下移动到目标位置；指针靠近列表顶部或底部 40 像素内时会自动滚动。',
          '松开鼠标完成排序，当前播放曲目索引会自动同步修正。'
        ]) +
      tutCard('03', '多窗口与图钉',
        '歌词侧栏、播放列表和底栏封面可以分离为独立浮动窗口，分离后可自由拖动与缩放，并可在设置中分别控制置顶。',
        [
          '在对应窗口标题处点击图钉按钮，窗口分离为浮动窗口。',
          '分离后图钉变为关闭标，点击即可收回原位置；底栏播放控件收回时会从下方弹回。',
          '设置 → 窗口 可分别控制主窗口、播放列表、歌词侧栏、底栏播放控件与桌面歌词的置顶。',
          '切换主题时所有窗口与桌面歌词会同步配色。'
        ]) +
      tutCard('04', '歌词与显示',
        '歌词滚动方式、字号、滚动延迟、发音与翻译都可以在设置中调整；歌词页的显示项与底栏可分离歌词窗互不影响。',
        [
          '滚动模式：平滑为匀速缓动，弹性带轻微回弹与过冲。',
          '字号与滚动延迟只作用于歌词页，不改变底栏歌词窗。',
          '发音显示在歌词行上方，翻译显示在歌词行下方。',
          '开启后使用三维建模场景作为动态背景（需主题支持）；关闭可降低 GPU 占用。'
        ]) +
      tutCard('05', '音源与网络',
        '播放器通过接口服务获取数据，可选用本机服务、自建服务或公共服务。',
        [
          '本地服务：在本机运行接口服务，速度与隐私最好。',
          '自建服务：填写自行部署的接口地址，例如 http 或 https 域名。',
          '公共服务：免部署即可使用，登录凭据会经过第三方服务器。',
          '开启「本地失败自动切换」后，本机接口不可用时自动改用公共服务，恢复后回到本地。',
          '多路探测会并行测试可用线路，仅在网络不稳定时开启。'
        ]) +
      tutCard('06', '账号与登录',
        '账号使用 Cookie 登录，不保存账号密码，登录凭据仅保存在本机。',
        [
          '未登录时「我的」只提供登录账号、注册账号与切换账号。',
          '已登录时「我的」提供退出登录、切换账号与重新登录。',
          '最多保存 5 个账号，切换流程与登录一致：校验、续期、再校验。',
          '重新登录会尝试续期凭据；续期失败会提示并删除失效记录。',
          '设置 → 账号 可复制当前 Cookie，便于在其它设备恢复登录。'
        ]) +
      tutCard('07', '下载与本地音乐',
        '下载时会写入封面、歌词与逐字歌词标签；本地音乐直接读取所选文件夹中的音频文件。',
        [
          '在设置 → 下载与本地 选择音频播放文件夹与下载文件夹。',
          '下载支持断点续传，异常中断后重新开始会从已下载部分继续。',
          '有缓存或下载任务进行时关闭应用会先等待写入完成，避免文件损坏。',
          '本地音乐优先读取音频标签中的封面与歌词，缺失时使用同名封面与歌词文件。'
        ]) +
      tutCard('08', '快捷键与定时关闭',
        '全局快捷键在应用位于后台时同样生效；定时关闭到点后音量淡出并暂停播放。',
        [
          '默认快捷键：置顶并唤起主窗口 Ctrl+Alt+T，收藏当前歌曲 Ctrl+Alt+F。',
          '在设置 → 快捷键 中修改组合键，保存后立即生效。',
          '顶栏时钟按钮可设置 15 至 90 分钟后的定时关闭。'
        ]) +
      '</div>';
  };
  if (X.registerRoute) {
    X.registerRoute({ re: /^\/tutorial$/, view: 'tutorial', title: '教程', nav: '' });
  }

  /* ---------- 启动：应用字体，监听字体注册 ---------- */
  function boot() {
    try { applyFont(cfg().fontFamily); } catch (e) {}
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
  document.addEventListener('xy:fonts', function () { try { applyFont(cfg().fontFamily); } catch (e) {} });
})();
