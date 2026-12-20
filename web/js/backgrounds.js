/* Undula · 背景层：主页 / 歌词页 可分别使用图片或视频，支持「相同」或「不同」 */
(function () {
  'use strict';
  var X = window.XY;
  var state = { route: 'home', curKey: '', layers: [], video: null, token: 0 };

  function defs() {
    return {
      home: { type: 'none', src: '', blur: 26, dim: 0.30, fit: 'cover' },
      lyrics: { useHome: true, type: 'none', src: '', blur: 26, dim: 0.38, fit: 'cover' }
    };
  }
  function conf() {
    var c = X.cfg();
    if (!c.bg || typeof c.bg !== 'object') c.bg = defs();
    if (!c.bg.home) c.bg.home = defs().home;
    if (!c.bg.lyrics) c.bg.lyrics = defs().lyrics;
    return c.bg;
  }
  function activeFor(route) {
    var b = conf();
    if (route === 'lyrics') return b.lyrics.useHome ? b.home : b.lyrics;
    return b.home;
  }

  /* 本地绝对路径走主进程的 /xy-media 静态通道，远程地址直接用 */
  function toSrc(src) {
    if (!src) return '';
    if (/^(https?:|data:|blob:)/i.test(src)) return src;
    if (window.xyDesktop && window.xyDesktop.media && window.xyDesktop.media.toUrl) {
      return window.xyDesktop.media.toUrl(src);
    }
    return '';
  }

  function ensure() {
    if (state.root) return state.root;
    var root = document.createElement('div');
    root.className = 'xy-bg';
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = '<div class="xy-bg-layer a"></div><div class="xy-bg-layer b"></div><div class="xy-bg-veil"></div>';
    document.body.insertBefore(root, document.body.firstChild);
    state.root = root;
    state.layers = [root.querySelector('.a'), root.querySelector('.b')];
    state.front = 0;
    return root;
  }

  function stopVideo() {
    if (state.video) {
      try { state.video.pause(); } catch (e) {}
      state.video.removeAttribute('src');
      try { state.video.load(); } catch (e) {}
      state.video.remove();
      state.video = null;
    }
  }

  function paint(cfg) {
    var eco = !!(X.cfg && X.cfg().powerSaver);
    if (eco && cfg && cfg.type === 'video') { try { stopVideo(); } catch (e) {} cfg = { type: 'none', src: '', fit: cfg.fit }; }
    var root = ensure();
    var veil = root.querySelector('.xy-bg-veil');
    var src = toSrc(cfg.src);
    var key = cfg.type + '|' + src + '|' + cfg.fit;
    if (src) root.classList.add('on'); else root.classList.remove('on');
    veil.style.background = 'rgba(0,0,0,' + (Number(cfg.dim) || 0) + ')';
    /* 高斯模糊直接作用在背景层（图片/视频都走 CSS filter），可视化用的是原图，不受影响 */
    var blurPx = cfg.blur == null ? 26 : Number(cfg.blur);
    state.layers.forEach(function (l) {
      l.style.filter = blurPx > 0 ? 'blur(' + blurPx + 'px) saturate(112%)' : 'none';
      l.style.transform = blurPx > 0 ? 'scale(1.12)' : 'none';
    });
    if (key === state.curKey) return;
    state.curKey = key;
    stopVideo();
    if (!src || cfg.type === 'none') {
      state.layers.forEach(function (l) { l.style.backgroundImage = ''; l.classList.remove('show'); });
      return;
    }
    if (cfg.type === 'video') {
      var v = document.createElement('video');
      v.className = 'xy-bg-video';
      v.src = src; v.muted = true; v.loop = true; v.autoplay = true; v.playsInline = true;
      v.style.objectFit = cfg.fit || 'cover';
      v.addEventListener('error', function () { console.warn('[bg] video failed'); });
      var play = function () { var p = v.play(); if (p && p.catch) p.catch(function () {}); };
      v.addEventListener('loadeddata', play);
      state.layers[0].appendChild(v);
      state.video = v;
      play();
      // 视频层直接显示，图片层淡出
      state.layers[0].classList.add('show');
      state.layers[1].classList.remove('show');
      state.front = 0;
      return;
    }
    var next = state.layers[1 - state.front];
    next.style.backgroundImage = 'url("' + String(src).replace(/"/g, '\\"') + '")';
    next.style.backgroundSize = cfg.fit || 'cover';
    next.classList.add('show');
    state.layers[state.front].classList.remove('show');
    state.front = 1 - state.front;
  }

  function apply(route) {
    state.route = route === 'lyrics' ? 'lyrics' : 'home';
    paint(activeFor(state.route));
  }
  function refresh() { apply(state.route); }
  function set(page, patch) {
    var b = conf();
    b[page] = Object.assign({}, b[page], patch || {});
    X.saveCfg({ bg: b });
    refresh();
    document.dispatchEvent(new CustomEvent('xy:bg', { detail: { page: page } }));
    return b[page];
  }
  function sameAsHome(on) {
    var b = conf();
    b.lyrics.useHome = !!on;
    X.saveCfg({ bg: b });
    refresh();
    return b.lyrics.useHome;
  }
  /* 全屏可视化打开时暂停页面背景视频，避免同一段视频被解码两次 */
  function pauseVideo () {
    if (state.video) { try { state.video.pause() } catch (e) {} }
  }
  function resumeVideo () {
    if (state.video) { try { var pr = state.video.play(); if (pr && pr.catch) pr.catch(function () {}) } catch (e) {} }
  }

  function init() {
    ensure();
    apply(/^#\/lyrics/.test(location.hash) ? 'lyrics' : 'home');
    window.addEventListener('hashchange', function () {
      apply(/^#\/lyrics/.test(location.hash) ? 'lyrics' : 'home');
    });
    document.addEventListener('xy:theme', refresh);
    document.addEventListener('xy:powersaver', refresh);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) pauseVideo();
      else resumeVideo();
    });
  }
  window.XY = window.XY || {};
  XY.Bg = { init: init, apply: apply, refresh: refresh, set: set, sameAsHome: sameAsHome, conf: conf, defs: defs, toSrc: toSrc, pauseVideo: pauseVideo, resumeVideo: resumeVideo };
})();
