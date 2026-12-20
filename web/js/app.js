/* Undula · 应用入口 */
(function () {
  'use strict';
  var X = window.XY;
  var $ = X.$, $$ = X.$$;
  var viewEl = $('#view');
  var currentPath = '';

  var ROUTES = [
    { re: /^\/$/, view: 'home', title: '发现', nav: 'home' },
    { re: /^\/search$/, view: 'search', title: '搜索', nav: 'search' },
    /* 旧「搜索增强」地址并入统一搜索 */
    { re: /^\/search-plus$/, view: 'search', title: '搜索', nav: 'search' },
    { re: /^\/playlist\/(\d+)$/, view: 'playlist', title: '歌单', nav: '' },
    { re: /^\/album\/(\d+)$/, view: 'album', title: '专辑', nav: '' },
    { re: /^\/artist\/(\d+)$/, view: 'artist', title: '歌手', nav: '' },
    { re: /^\/rank$/, view: 'rank', title: '榜单', nav: 'rank' },
    { re: /^\/radio$/, view: 'radio', title: '电台', nav: 'radio' },
    { re: /^\/radio\/(\d+)$/, view: 'radio-detail', title: '电台', nav: 'radio' },
    { re: /^\/video$/, view: 'video', title: '视频', nav: 'video' },
    { re: /^\/daily$/, view: 'daily', title: '每日推荐', nav: '' },
    { re: /^\/fm$/, view: 'fm', title: '漫游', nav: 'fm' },
    { re: /^\/cloud$/, view: 'cloud', title: '云盘', nav: '' },
    { re: /^\/me$/, view: 'me', title: '我的', nav: 'me' },
    { re: /^\/login$/, view: 'login', title: '登录', nav: '' },
    { re: /^\/yunbei$/, view: 'yunbei', title: '云贝', nav: '' },
    { re: /^\/register$/, view: 'register', title: '注册', nav: '' },
    { re: /^\/recent$/, view: 'recent', title: '最近播放', nav: '' },
    { re: /^\/listen$/, view: 'listen', title: '听歌识曲', nav: '' },
    { re: /^\/lyrics$/, view: 'lyrics', title: '歌词', nav: 'lyrics' },
    { re: /^\/favorites$/, view: 'favorites', title: '收藏', nav: 'favorites' },
    { re: /^\/favorites\/([a-z]+)$/, view: 'favorites', title: '收藏', nav: 'favorites' },
    { re: /^\/history$/, view: 'history', title: '播放记录', nav: '' },
    { re: /^\/vip$/, view: 'vip', title: '会员', nav: '' },
    { re: /^\/footprint$/, view: 'footprint', title: '听歌足迹', nav: '' },
    { re: /^\/topics$/, view: 'topics', title: '话题', nav: '' },
    { re: /^\/topic\/(\d+)$/, view: 'topic', title: '话题详情', nav: '' },
    { re: /^\/podcast$/, view: 'podcast', title: '播客', nav: '' },
    { re: /^\/podcast\/(\d+)$/, view: 'podcast-detail', title: '播客详情', nav: '' },
    { re: /^\/song\/(\d+)$/, view: 'song', title: '歌曲', nav: '' },
    { re: /^\/square$/, view: 'square', title: '歌单广场', nav: '' },
    { re: /^\/user\/(\d+)$/, view: 'user', title: '用户', nav: '' },
    { re: /^\/more$/, view: 'more', title: '更多', nav: 'more' },
    { re: /^\/local$/, view: 'local', title: '本地音乐', nav: 'more' },
    { re: /^\/comments\/([a-z]+)\/(\d+)$/, view: 'comments', title: '评论', nav: '' },
    { re: /^\/settings$/, view: 'settings', title: '设置', nav: 'more' },
    { re: /^\/api$/, view: 'api', title: '接口中心', nav: 'api' },
    { re: /^\/features$/, view: 'features', title: '功能大全', nav: 'features' },
    { re: /^\/messages$/, view: 'messages', title: '消息', nav: '' },
    { re: /^\/fn\/(.+)$/, view: 'fn', title: '功能运行', nav: 'features' }
  ];

  function match(path) {
    for (var i = 0; i < ROUTES.length; i++) {
      var m = ROUTES[i].re.exec(path);
      if (m) return { def: ROUTES[i], params: m.slice(1) };
    }
    return matchCustom(path) || matchDynamic(path);
  }

  // 各模块可通过 XY.registerRoute({ re, view, title, nav }) 注册路由
  function matchCustom(path) {
    var list = window.XY_ROUTES || [];
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      if (!r || !r.re) continue;
      var m = r.re.exec(path);
      if (m) return { def: r, params: m.slice(1) };
    }
    return null;
  }

  // 动态功能页：由各 feat-*.js 注册到 window.XY_FEATURE_PAGES，路径支持 :参数
  function matchDynamic(path) {
    var pages = window.XY_FEATURE_PAGES || [];
    for (var i = 0; i < pages.length; i++) {
      var p = pages[i];
      if (!p || !p.path || !p.view) continue;
      var names = [];
      var pattern = p.path.split('/').map(function (seg) {
        var m = /^:([a-zA-Z0-9_]+)$/.exec(seg);
        if (m) { names.push(m[1]); return '([^/]+)'; }
        return seg.replace(/[.*+?^$()|[\]\\]/g, '\\$&');
      }).join('/');
      var re;
      try { re = new RegExp('^' + pattern + '$'); } catch (e) { continue; }
      var m = re.exec(path);
      if (!m) continue;
      var named = {};
      names.forEach(function (n, idx) {
        var raw = m[idx + 1];
        try { named[n] = decodeURIComponent(raw); } catch (e) { named[n] = raw; }
      });
      return { def: { view: p.view, title: p.title || '功能', nav: p.nav || '' }, params: [], named: named };
    }
    return null;
  }

  function setNav(nav) {
    $$('[data-nav]').forEach(function (a) { a.classList.toggle('on', a.getAttribute('data-nav') === nav); });
  }

  var renderToken = 0;
  async function render() {
    var loc = X.parseHash();
    var path = loc.path;
    var m = match(path);
    if (!m) { location.hash = '#/'; return; }
    if (window.Views.clearTimers) window.Views.clearTimers();
    if (window.XK && window.XK.clearAll) window.XK.clearAll();
    if (window.VideoPlayer && window.VideoPlayer.stopAll) window.VideoPlayer.stopAll();
    var token = ++renderToken;
    currentPath = path;
    var q = Object.assign({}, loc.query, {});
    m.params.forEach(function (p, i) { q[i === 0 ? 'id' : 'id' + i] = p; });
    if (m.named) Object.assign(q, m.named);
    $('#topTitle').textContent = m.def.title;
    var macTitle = $('#macTitle');
    if (macTitle) macTitle.textContent = m.def.title;
    // 只给不在菜单里的页面显示返回按钮（歌单/专辑/歌手/歌曲/用户/登录/注册/云贝/每日推荐/消息等）
    var back = $('#backBtn');
    if (back) back.hidden = !!m.def.nav;
    setNav(m.def.nav);
    viewEl.innerHTML = '';
    viewEl.scrollTop = 0;
    viewEl.classList.remove('enter');
    void viewEl.offsetWidth;
    viewEl.classList.add('enter');
    // 每次渲染使用独立容器：旧页面未完成的异步回调只会写入已分离的节点，不会覆盖新页面
    var page = document.createElement('div');
    page.className = 'view-page';
    viewEl.appendChild(page);
    document.title = m.def.title + ' · Undula';
    try {
      await window.Views[m.def.view](page, q);
    } catch (err) {
      console.error(err);
      if (token === renderToken && page.isConnected) page.innerHTML = '<div class="empty">页面加载失败，请稍后重试</div>';
    }
    if (token === renderToken) {
      var ticker = setInterval(function () {
        if (token !== renderToken) { clearInterval(ticker); return; }
      }, 1000);
    }
  }

  function refresh() { render(); }

  /* 首页预取：先拿数据与封面，再退出 ∞ 加载页 */
  var HOME_PRELOAD = [
    ['/banner', { type: 0 }],
    ['/personalized', { limit: 12 }],
    ['/personalized/newsong', { limit: 12 }],
    ['/personalized/mv', {}],
    ['/toplist', {}],
    ['/album/newest', {}]
  ];
  function preloadHome() {
    window.__HOME_PREFETCH__ = window.__HOME_PREFETCH__ || {};
    var requests = HOME_PRELOAD.map(function (p) {
      var pr = API.api(p[0], p[1]).catch(function () { return {}; });
      window.__HOME_PREFETCH__[p[0]] = pr;
      return pr;
    });
    return Promise.all(requests).then(function (res) { return preloadImages(res); });
  }
  function preloadImages(res) {
    var urls = [];
    var maxPreload = X.cfg().powerSaver ? 4 : 12;
    function add(u) { if (u && urls.length < maxPreload) urls.push(X.picUrl(u, 300)); }
    res.forEach(function (body) {
      if (!body) return;
      (body.banners || []).forEach(function (b) { add(b.imageUrl); });
      (body.result || body.albums || []).forEach(function (x) {
        add(x.picUrl || x.coverImgUrl || (x.song && x.song.al && x.song.al.picUrl) || (x.al && x.al.picUrl));
      });
      (body.list || []).forEach(function (x) { add(x.coverImgUrl); });
    });
    return Promise.all(urls.slice(0, X.cfg().powerSaver ? 4 : 10).map(function (u) {
      return new Promise(function (resolve) {
        var img = new Image();
        var done = false;
        var finish = function () { if (done) return; done = true; resolve(); };
        img.onload = finish; img.onerror = finish;
        img.src = u;
        setTimeout(finish, 1800);
      });
    }));
  }
  function finishBoot() {
    var boot = $('#boot');
    if (boot) { boot.classList.add('out'); setTimeout(function () { boot.remove(); }, 700); }
    var app = $('#app');
    if (app) app.hidden = false;
  }

  async function boot() {
    if (window.XY.Fonts && XY.Fonts.apply) XY.Fonts.apply(X.cfg().fontFamily || 'system');
    X.setTheme(X.cfg().theme);
    X.applyThemeIcon();
    document.body.classList.toggle('electron', !!X.BOOT.isElectron);
    if (X.Bg && X.Bg.init) X.Bg.init();
    if (window.__XY_SESSION_KEEPALIVE__) window.__XY_SESSION_KEEPALIVE__();
    var traffic = $('#traffic');
    if (traffic) traffic.addEventListener('click', function (e) {
      var b = e.target.closest('[data-win]');
      if (!b) return;
      var act = b.getAttribute('data-win');
      if (window.xyDesktop && window.xyDesktop.window) window.xyDesktop.window[act]();
    });

    Player.bindAll();
    Player.restore();

    var loginBtn = $('#sideLogin');
    var favLink = null; // 登录后动态插入侧栏的「收藏」入口
    function syncLogin() {
      var logged = API.isLoggedIn();
      if (loginBtn) {
        loginBtn.innerHTML = '<svg class="ico"><use href="#i-user"></use></svg><span>' + (logged ? '我的' : '登录') + '</span>';
      }
      // 登录后侧栏在「我的」后加入「收藏」，退出后移除；data-nav 由路由 setNav 自动高亮
      var nav = $('#nav');
      if (!nav) return;
      if (logged) {
        if (!favLink || !favLink.isConnected) {
          favLink = document.createElement('a');
          favLink.href = '#/favorites';
          favLink.setAttribute('data-nav', 'favorites');
          favLink.innerHTML = '<svg class="ico"><use href="#i-heart"></use></svg><span>收藏</span>';
          var me = nav.querySelector('[data-nav="me"]');
          if (me && me.nextSibling) nav.insertBefore(favLink, me.nextSibling);
          else nav.appendChild(favLink);
        }
      } else if (favLink) {
        favLink.remove();
        favLink = null;
      }
    }
    syncLogin();
    // 登录 / 退出 / 切换服务器后，侧栏文案与收藏入口立即同步（登录 -> 我的 + 收藏）
    document.addEventListener('xy:session', function () { syncLogin(); });
    X.on(loginBtn, 'click', function () { location.hash = API.isLoggedIn() ? '#/me' : '#/login'; });

    X.on($('#btnSearch'), 'click', function () { location.hash = '#/search'; });
    X.on($('#navQueue'), 'click', function () { Player.toggleQueue(); });
    var navSettings = $('#navSettings');
    if (navSettings) X.on(navSettings, 'click', function () {
      if (window.XY.Settings && window.XY.Settings.open) window.XY.Settings.open();
      else location.hash = '#/more';
    });
    var btnClock = $('#btnClock');
    if (btnClock && window.XY.Clock && window.XY.Clock.mount) window.XY.Clock.mount(btnClock);
    // 其它模块注册的顶栏按钮
    (window.XY_TOPBAR || []).forEach(function (item) {
      if (!item || !item.icon) return;
      var b = document.createElement('button');
      b.className = 'icon-btn';
      b.type = 'button';
      b.title = item.title || '';
      b.innerHTML = '<svg class="ico"><use href="' + item.icon + '"></use></svg>';
      b.addEventListener('click', function (e) { try { item.onClick(e, b); } catch (err) { X.errorDialog('操作失败', err); } });
      var actions = document.querySelector('.topbar-actions');
      if (actions) actions.appendChild(b);
    });
    X.on($('#btnRefresh'), 'click', function () {
      render();
      if (API.isLoggedIn() && window.Fav) window.Fav.refreshServerLikes();
      X.toast('已刷新当前页', '', 900);
    });
    document.addEventListener('click', function (e) {
      var a = e.target.closest('a[href^="#/"]');
      if (!a) return;
      if (a.getAttribute('href') === location.hash) { e.preventDefault(); render(); }
    });
    X.on($('#btnTheme'), 'click', function () {
      var changed = X.cycleTheme();
      if (changed === false) { X.toast('当前为自定义主题，无明暗变体；请在主题中心切换主题', '', 1900); return; }
      var t = X.cfg().theme;
      var name = (X.themeList().filter(function (x) { return x.id === t; })[0] || {}).name || t;
      X.toast('主题：' + name, '', 1200);
    });
    X.on($('#backBtn'), 'click', function () {
      if (history.length > 1) history.back();
      else location.hash = '#/';
    });

    document.addEventListener('click', function (e) {
      var go = e.target.closest('[data-go]');
      if (go) { e.preventDefault(); location.hash = go.getAttribute('data-go'); return; }
      var mv = e.target.closest('[data-mv]');
      if (mv) { e.preventDefault(); window.Views.openMv(mv.getAttribute('data-mv')); return; }
      var video = e.target.closest('[data-video]');
      if (video) { e.preventDefault(); window.Views.openVideo(video.getAttribute('data-video')); }
    });

    window.addEventListener('hashchange', render);
    try { await Promise.race([preloadHome(), new Promise(function (r) { setTimeout(r, 12000); })]); } catch (e) {}
    try { await render(); } catch (e) {}
    finishBoot();

    /* 游客 cookie / 登录态恢复：启动时优先复用已保存的登录 Cookie，只有没有 Cookie 时才注册游客 */
    API.ensureGuest().then(function (s) {
      if (!API.isLoggedIn()) syncLogin();
      document.dispatchEvent(new CustomEvent('xy:guest', { detail: s }));
      return API.verifySession().then(function (ok) {
        syncLogin();
        if (ok === false) X.toast('登录已过期，请重新登录', '', 3200);
      });
    });


  }

  var lastGlobalError = '';
  function globalError (title, err) {
    var text = X.errText(err || '未知错误');
    if (text === lastGlobalError) return;
    lastGlobalError = text;
    setTimeout(function () { lastGlobalError = ''; }, 4000);
    try { X.errorDialog(title, err); } catch (e) {}
  }
  window.addEventListener('unhandledrejection', function (e) {
    var r = e && e.reason;
    if (r && r.name === 'AbortError') return;
    globalError('操作失败', r);
  });

  window.XY = window.XY || {};
  window.XY.rerender = refresh;
  window.XY.globalError = globalError;

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
