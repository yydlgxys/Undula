/* Undula v3 · 歌词系统（lyric-agent 维护）
 * 歌词页（一屏 / 平滑与弹性滚动 / 逐字飞入 / 发音与翻译 / MV 背景）、歌词更多页、设置预览。
 * 依赖：XY、API、Player、Views（均在 index.html 中先于本文件加载）。
 */
(function () {
  'use strict';
  var X = window.XY;
  if (!X) return;
  var esc = X.esc;

  var STYLE_KEY = 'undula.lyrics.style.v1';
  var STYLE_LIST = [
    { id: 'default', name: '默认' },
    { id: 'immersive', name: '沉浸' },
    { id: 'glyph', name: '逐字' },
    { id: 'bilingual', name: '双语' },
    { id: 'plain', name: '极简' }
  ];
  var DEMO_LINE = { s: '这是一句歌词', pron: 'zhè shì yī jù gē cí', tr: '这是歌词翻译' };
  var DEMO_NEAR = [
    { s: '风把夜色轻轻吹亮', pron: 'fēng bǎ yè sè qīng qīng chuī liàng', tr: 'The wind lights up the night' },
    { s: '潮水留下回声', pron: 'cháo shuǐ liú xià huí shēng', tr: 'The tide leaves an echo' }
  ];

  var player = function () { return window.Player; };
  function audio() { var p = player(); return p && p.audio ? p.audio : null; }
  function cfg() { return X.cfg ? X.cfg() : {}; }

  function readStyle() {
    var v = X.readJSON ? X.readJSON(STYLE_KEY, 'default') : 'default';
    for (var i = 0; i < STYLE_LIST.length; i++) if (STYLE_LIST[i].id === v) return v;
    return 'default';
  }
  function saveStyle(id) {
    if (X.writeJSON) X.writeJSON(STYLE_KEY, id);
  }
  function styleName(id) {
    for (var i = 0; i < STYLE_LIST.length; i++) if (STYLE_LIST[i].id === id) return STYLE_LIST[i].name;
    return '默认';
  }

  function fontScale() {
    var v = Number(cfg().lyricFontSize);
    if (!(v > 0)) v = 1;
    return Math.max(0.8, Math.min(2, v));
  }
  function delaySec() {
    return (Number(cfg().lyricDelay) || 0) / 1000;
  }
  function showPron() { return cfg().showPron !== false; }
  function showTr() { return cfg().showTranslation !== false; }
  function yrcOn() { return cfg().yrc !== false; }
  function mvOn() { try { return !isWanderTheme() && cfg().mvBackdrop === true; } catch (e) { return false; } } /* MV 背景（原功能）：仅自带/非流浪地球主题下生效；流浪地球主题的三维建模背景见 scene3d 开关 */
function isWanderTheme() { try { return cfg().theme === 'wandering-earth' || document.documentElement.classList.contains('le-theme'); } catch (e) { return false; } }
  function scrollMode() { return X.LyricScroll ? X.LyricScroll.mode() : 'smooth'; }

  function displayTime() {
    var a = audio();
    return (a ? (a.currentTime || 0) : 0) - delaySec();
  }
  function track() { var p = player(); return p && p.current ? p.current() : null; }
  function state() { var p = player(); return p && p.state ? p.state : null; }

  /* 解析 LRC 文本（发音 romalrc 与普通歌词同一时间轴） */
  function parseLrc(text) {
    var out = [];
    if (!text) return out;
    String(text).split(/\r?\n/).forEach(function (raw) {
      var line = String(raw || '');
      if (!line) return;
      var stamps = [];
      var re = /\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g;
      var m;
      var content = line.replace(re, function (all, mm, ss) {
        var sec = Number(mm) * 60 + Number(String(ss).replace(':', '.'));
        if (!isNaN(sec)) stamps.push(sec);
        return '';
      }).trim();
      if (!stamps.length || !content) return;
      stamps.forEach(function (sec) { out.push({ t: sec, s: content }); });
    });
    out.sort(function (a, b) { return a.t - b.t; });
    return out;
  }

  function nearestLine(lines, time, tol) {
    var best = '', diff = tol || 0.8;
    if (!lines || !lines.length) return '';
    for (var i = 0; i < lines.length; i++) {
      var d = Math.abs(lines[i].t - time);
      if (d < diff) { diff = d; best = lines[i].s; }
    }
    return best;
  }

  /* ---------- 歌词发音（/lyric 的 romalrc / yromalrc，缺失时不出声） ---------- */
  var pronCache = {};

  function ensurePron(id) {
    if (!id || pronCache[id]) return;
    pronCache[id] = { state: 'loading', lines: [] };
    trimCache(pronCache, 60);
    if (!window.API || !API.api) { pronCache[id].state = 'none'; return; }
    API.api('/lyric', { id: id }).then(function (body) {
      var text = '';
      if (body) {
        text = (body.romalrc && body.romalrc.lyric) ||
          (body.yromalrc && body.yromalrc.lyric) ||
          (body.roma && body.roma.lyric) || '';
      }
      var lines = text ? parseLrc(text) : [];
      pronCache[id] = { state: lines.length ? 'ok' : 'none', lines: lines };
      document.dispatchEvent(new CustomEvent('xy:lyricpron', { detail: { id: id } }));
    }).catch(function () {
      pronCache[id] = { state: 'none', lines: [] };
      document.dispatchEvent(new CustomEvent('xy:lyricpron', { detail: { id: id } }));
    });
  }
  function pronOf(line, id) {
    if (!line) return '';
    var direct = X.LyricState ? X.LyricState.pronOf(line) : (line.pron || line.roma || '');
    if (direct) return direct;
    var c = pronCache[id];
    if (!c || c.state !== 'ok' || !c.lines.length) return '';
    var p = nearestLine(c.lines, line.t, 0.7);
    if (!p || p === line.s) return '';
    return p;
  }

  /* ---------- MV 地址（/mv/url，失败降级封面） ---------- */
  /* 简单上限，避免长时间切歌导致缓存无限增长 */
  function trimCache(obj, max) {
    try {
      var keys = Object.keys(obj);
      if (keys.length <= max) return;
      for (var i = 0; i < keys.length - max; i++) delete obj[keys[i]];
    } catch (e) {}
  }
  var mvCache = {};
  function ensureMv(id) {
    if (!id || mvCache[id]) return;
    mvCache[id] = { state: 'loading', url: '', waiters: [] };
    if (!window.API || !API.api) { mvCache[id].state = 'none'; return; }
    API.api('/mv/url', { id: id }).then(function (body) {
      var url = (body && body.data && body.data.url) || '';
      var rec = mvCache[id] || (mvCache[id] = {});
      rec.state = url ? 'ok' : 'none';
      rec.url = url;
      trimCache(mvCache, 40);
      (rec.waiters || []).forEach(function (fn) { try { fn(url); } catch (e) {} });
      rec.waiters = [];
      document.dispatchEvent(new CustomEvent('xy:lyricmv', { detail: { id: id, url: url } }));
    }).catch(function () {
      var rec = mvCache[id] || (mvCache[id] = {});
      rec.state = 'none'; rec.url = ''; rec.waiters = [];
      document.dispatchEvent(new CustomEvent('xy:lyricmv', { detail: { id: id, url: '' } }));
    });
  }
  function mvUrl(id) {
    var c = mvCache[id];
    return c && c.state === 'ok' ? c.url : '';
  }
  function onMvReady(id, fn) {
    var c = mvCache[id];
    if (!c) return;
    if (c.state === 'ok' || c.state === 'none') { fn(c.url || ''); return; }
    (c.waiters = c.waiters || []).push(fn);
  }

  /* 歌词页背景：有官方 MV 用 MV，否则用封面 */
  function pageBackdrop() {
    var t = track();
    if (!t) return null;
    if (mvOn() && t.mv) {
      ensureMv(t.mv);
      var u = mvUrl(t.mv);
      if (u) return { type: 'video', src: u };
    }
    if (t.cover) return { type: 'image', src: X.picUrl(t.cover, 900) };
    return null;
  }
  /* 可视化背景：只有当前歌曲有 MV 且开关开启时接管 */
  function vizBackdrop() {
    var t = track();
    if (!t || !t.mv || !mvOn()) return null;
    ensureMv(t.mv);
    var u = mvUrl(t.mv);
    if (u) return { type: 'video', src: u, fit: 'cover' };
    if (t.cover) return { type: 'image', src: X.picUrl(t.cover, 1000), fit: 'cover' };
    return null;
  }

  /* ---------- 歌词行渲染 ---------- */
  function isCharLine(line, style) {
    if (style === 'glyph') return true;
    return !!(line && line.words && line.words.length && yrcOn());
  }
  function charLineHTML(line, style) {
    var chars = X.LyricState ? X.LyricState.charsOf(line) : [];
    if (!chars.length) return esc(line.s);
    var mid = (chars.length - 1) / 2;
    return chars.map(function (c, i) {
      var dx = (i - mid) * 0.16;
      if (dx > 1.2) dx = 1.2; if (dx < -1.2) dx = -1.2;
      return '<span class="lyr-ch" data-c="' + i + '" style="--dx:' + dx.toFixed(2) + 'em">' + esc(c.c) + '</span>';
    }).join('');
  }
  function lineHTML(line, i, style, tid) {
    var chars = isCharLine(line, style);
    var pron = showPron() ? pronOf(line, tid) : '';
    var tr = X.LyricState ? X.LyricState.translationOf(line) : (line.tr || '');
    var orig = chars ? charLineHTML(line, style) : esc(line.s == null ? '' : line.s);
    return '<div class="lyr-line' + (chars ? ' chars' : '') + '" data-i="' + i + '" data-t="' + (Number(line.t) || 0) + '">' +
      '<div class="lyr-pron">' + esc(pron) + '</div>' +
      '<div class="lyr-orig">' + orig + '</div>' +
      '<div class="lyr-tr">' + esc(tr) + '</div>' +
      '</div>';
  }

  /* ---------- 通用请求 ---------- */
  function apiGet(path, params) {
    if (!window.API) return Promise.reject(new Error('接口未就绪'));
    return API.api(path, params || {});
  }

  /* ======================================================================
   * 一、歌词页（一屏布局，不出现滚动条，按时间平滑位移）
   * ==================================================================== */
  var lyricsPage = null;

  function destroyLyricsPage() {
    if (lyricsPage && lyricsPage.destroy) lyricsPage.destroy();
    lyricsPage = null;
  }

  function mountLyricsPage(el) {
    var page = {
      el: el, raf: 0, track: null, trackId: null,
      lyricRef: null, lines: null, lyricId: null,
      nodes: [], charTimes: [], activeIdx: -1, charCursor: -1,
      style: readStyle(), key: '', destroyed: false,
      snapshot: '', video: null, bgKey: '', stage: null,
      liked: false, statToken: 0, detail: null
    };
    var p = player();
    if (!p) {
      el.innerHTML = '<div class="empty"><div class="glyph">U</div>播放器未就绪</div>';
      return;
    }
    var t = track();
    if (!t) {
      el.innerHTML = '<div class="lyr-page lyr-empty-page"><div class="lyr-bg"></div>' +
        '<div class="lyr-empty-box"><div class="lyr-empty-glyph">∞</div>' +
        '<p>还没有正在播放的曲目</p>' +
        '<a class="btn small" href="#/">去发现页选一首</a></div></div>';
      /* 空态也要在开始播放时自动就位（不依赖路由重进） */
      var emptyHandler = function () {
        if (!el.isConnected) { document.removeEventListener('xy:track', emptyHandler); return; }
        if (!track()) return;
        document.removeEventListener('xy:track', emptyHandler);
        if (window.Views && Views.lyrics) Views.lyrics(el);
      };
      document.addEventListener('xy:track', emptyHandler);
      var emptyPoll = setInterval(function () {
        if (!el.isConnected) { clearInterval(emptyPoll); document.removeEventListener('xy:track', emptyHandler); return; }
        if (track()) { clearInterval(emptyPoll); document.removeEventListener('xy:track', emptyHandler); if (window.Views && Views.lyrics) Views.lyrics(el); }
      }, 800);
      lyricsPage = {
        destroy: function () {
          clearInterval(emptyPoll);
          document.removeEventListener('xy:track', emptyHandler);
          if (lyricsPage === this) lyricsPage = null;
        }
      };
      return;
    }

    el.innerHTML = '<div class="lyr-page" data-style="' + page.style + '" data-pron="' + (showPron() ? '1' : '0') + '" data-tr="' + (showTr() ? '1' : '0') + '" style="--lyr-scale:' + fontScale() + '">' +
      '<div class="lyr-bg" aria-hidden="true"><div class="lyr-bg-img"></div><video class="lyr-bg-video" muted loop playsinline preload="auto"></video></div>' +
      '<div class="lyr-inner">' +
      '<aside class="lyr-side">' +
      '<div class="lyr-cover-wrap"><div class="lyr-cover" data-c="cover"></div>' +
      '<button class="lyr-cover-viz" type="button" data-c="viz" title="歌词可视化" aria-label="歌词可视化"><svg class="ico"><use href="#i-spectrum"></use></svg></button></div>' +
      '<div class="lyr-titles"><h1 class="lyr-title" data-c="title"></h1>' +
      '<div class="lyr-meta" data-c="meta"></div></div>' +
      '<div class="lyr-stats">' +
      '<div class="lyr-stat"><b data-c="red">-</b><span>收藏</span></div>' +
      '<div class="lyr-stat"><b data-c="cmt">-</b><span>评论</span></div>' +
      '<div class="lyr-stat"><b data-c="dur">--:--</b><span>时长</span></div>' +
      '</div>' +
      '<div class="lyr-acts">' +
      '<button class="btn small lyr-like" type="button" data-c="like"><svg class="ico"><use href="#i-heart"></use></svg><span>收藏</span></button>' +
      '<a class="btn small" href="#/lyrics/more" data-c="more">更多</a>' +
      '</div>' +
      '</aside>' +
      '<section class="lyr-main">' +
      '<div class="lyr-stage-wrap" tabindex="0" role="group" aria-label="歌词，可上下滚动浏览">' +
      '<div class="lyr-stage"></div>' +
      '<div class="lyr-nolyric" data-c="empty" hidden>暂无歌词</div>' +
      '</div>' +
      '<button class="lyr-follow" type="button" data-c="follow" hidden>回到当前</button>' +
      '</section>' +
      '</div></div>';

    var $q = function (sel) { return el.querySelector(sel); };
    var wrap = $q('.lyr-stage-wrap');
    var stageEl = $q('.lyr-stage');
    var bg = $q('.lyr-bg');
    var bgImg = $q('.lyr-bg-img');
    var video = $q('.lyr-bg-video');
    page.video = video;
    video.addEventListener('error', function () { page.mvFailed = true; paintBg(true); });
    video.addEventListener('playing', function () { video.classList.add('on'); });

    /* MV 背景与歌曲音画同步：以音频 currentTime 为基准纠偏，节流 + 全程 try/catch，避免报错 */
    var mvSyncAt = 0;
    var mvSeekAt = 0;
    function syncMv(force) {
      var v = page.video;
      if (cfg().powerSaver) { try { if (v && !v.paused) v.pause(); } catch (e) {} return; }
      var a = audio();
      if (!v || !a || !v.getAttribute('src')) return;
      if (document.documentElement.classList.contains('viz-open')) { try { if (!v.paused) v.pause(); } catch (e) {} return; }
      var now = (window.performance && performance.now) ? performance.now() : Date.now();
      if (!force && now - mvSyncAt < 500) return;
      mvSyncAt = now;
      try {
        if (a.paused) { if (!v.paused) v.pause(); return; }
        if (v.paused) { var pr = v.play(); if (pr && pr.catch) pr.catch(function () {}); }
        if (a.playbackRate && Math.abs((v.playbackRate || 1) - a.playbackRate) > 0.01) v.playbackRate = a.playbackRate;
        if (v.readyState >= 1 && isFinite(v.duration) && v.duration > 0.5) {
          var target = a.currentTime % v.duration;
          var tNow = (window.performance && performance.now) ? performance.now() : Date.now();
          if (!v.seeking && Math.abs(v.currentTime - target) > 1.0 && tNow - mvSeekAt > 4000) { v.currentTime = target; mvSeekAt = tNow; }
        }
      } catch (e) {}
    }
    page.stage = X.LyricScroll ? X.LyricScroll.stage(stageEl, {
      onState: function (paused) {
        var btn = $q('[data-c="follow"]');
        if (btn) btn.hidden = !paused;
        wrap.classList.toggle('manual', !!paused);
      }
    }) : null;

    var followBtn = $q('[data-c="follow"]');
    if (followBtn) followBtn.addEventListener('click', function (e) {
      if (!page.stage) return;
      e.preventDefault();
      e.stopPropagation();
      if (page.stage.jump) page.stage.jump();
      if (page.activeIdx >= 0 && page.stage.follow) page.stage.follow(page.activeIdx, true);
    });

    /* 音频播放/暂停/跳转时，MV 背景立即跟随，保证同步 */
    var mvAudio = audio();
    function mvOnPlay() { syncMv(true); }
    function mvOnPause() { try { if (page.video && !page.video.paused) page.video.pause(); } catch (e) {} }
    function mvOnSeek() { syncMv(true); }
    if (mvAudio) {
      mvAudio.addEventListener('play', mvOnPlay);
      mvAudio.addEventListener('pause', mvOnPause);
      mvAudio.addEventListener('seeked', mvOnSeek);
    }
    page.mvAudioCleanup = function () {
      if (!mvAudio) return;
      try {
        mvAudio.removeEventListener('play', mvOnPlay);
        mvAudio.removeEventListener('pause', mvOnPause);
        mvAudio.removeEventListener('seeked', mvOnSeek);
      } catch (e) {}
    };

    /* 点击歌词行 → 跳到该句 */
    var dragMoved = false;
    wrap.addEventListener('pointerdown', function () { dragMoved = false; wrap.__downY = 0; });
    wrap.addEventListener('pointermove', function (e) {
      if (e.buttons && wrap.__downY && Math.abs(e.clientY - wrap.__downY) > 8) dragMoved = true;
      if (e.buttons) { if (!wrap.__downY) wrap.__downY = e.clientY; }
    });
    wrap.addEventListener('click', function (e) {
      if (dragMoved) return;
      var ln = e.target.closest('.lyr-line');
      if (!ln) return;
      var a = audio();
      if (!a) return;
      var t0 = Number(ln.getAttribute('data-t')) || 0;
      try { a.currentTime = Math.max(0, t0); } catch (err) {}
      if (a.paused) { var pr = a.play(); if (pr && pr.catch) pr.catch(function () {}); }
    });

    /* ---- 歌词行构建 ---- */
    function buildLines(force) {
      var st = state();
      var lines = st && st.lyric ? st.lyric : [];
      var tid = page.track ? page.track.id : null;
      var pronState = pronCache[tid] ? pronCache[tid].state : 'none';
      var key = page.style + '|' + (yrcOn() ? 1 : 0) + '|' + pronState + '|' + (showPron() ? 1 : 0) + '|' + (showTr() ? 1 : 0) + '|' + lines.length;
      if (!force && key === page.key && page.lyricRef === lines) return;
      page.key = key;
      page.lyricRef = lines;
      page.lines = lines;
      page.nodes = [];
      page.charTimes = [];
      page.activeIdx = -1;
      page.charCursor = -1;
      if (!lines.length) {
        stageEl.innerHTML = '';
        var empty = $q('[data-c="empty"]');
        if (empty) empty.hidden = false;
        if (page.stage) page.stage.refresh();
        return;
      }
      var empty2 = $q('[data-c="empty"]');
      if (empty2) empty2.hidden = true;
      var html = [];
      for (var i = 0; i < lines.length; i++) html.push(lineHTML(lines[i], i, page.style, tid));
      stageEl.innerHTML = html.join('');
      page.nodes = Array.prototype.slice.call(stageEl.children);
      for (var k = 0; k < page.nodes.length; k++) {
        if (page.nodes[k].classList.contains('chars')) page.charTimes[k] = X.LyricState.charsOf(lines[k]);
      }
      if (page.stage) page.stage.refresh();
    }

    function markClasses(idx) {
      for (var i = 0; i < page.nodes.length; i++) {
        var n = page.nodes[i];
        n.classList.toggle('on', i === idx);
        n.classList.toggle('near', Math.abs(i - idx) === 1);
        n.classList.toggle('far', Math.abs(i - idx) > 1);
      }
    }

    function activate(idx, time) {
      if (page.activeIdx === idx) return;
      page.activeIdx = idx;
      page.charCursor = -1;
      markClasses(idx);
      var node = page.nodes[idx];
      if (!node) return;
      /* 定位后已经唱过的字直接点亮，避免整行闪一下 */
      if (page.charTimes[idx] && node.classList.contains('chars')) {
        var times = page.charTimes[idx];
        var cur = -1;
        for (var i = 0; i < times.length; i++) {
          if (times[i].t <= time + 0.02) cur = i; else break;
        }
        page.charCursor = cur;
        var chs = node.querySelectorAll('.lyr-ch');
        for (var k = 0; k < chs.length; k++) {
          chs[k].classList.remove('in', 'cur', 'noanim');
        }
        for (var j = 0; j <= cur; j++) {
          var ch = node.querySelector('.lyr-ch[data-c="' + j + '"]');
          if (ch) { ch.classList.add('in', 'noanim'); }
        }
        requestAnimationFrame(function () {
          if (!node.isConnected) return;
          var list = node.querySelectorAll('.lyr-ch.noanim');
          for (var m = 0; m < list.length; m++) list[m].classList.remove('noanim');
        });
      }
      if (page.stage) page.stage.follow(idx);
    }

    function syncChars(idx, time) {
      var node = page.nodes[idx];
      var times = page.charTimes[idx];
      if (!node || !times) return;
      var cursor = page.charCursor;
      while (cursor + 1 < times.length && times[cursor + 1].t <= time + 0.02) {
        cursor++;
        var ch = node.querySelector('.lyr-ch[data-c="' + cursor + '"]');
        if (ch) ch.classList.add('in');
      }
      if (cursor !== page.charCursor) {
        var prev = page.charCursor;
        page.charCursor = cursor;
        if (prev >= 0) {
          var old = node.querySelector('.lyr-ch[data-c="' + prev + '"].cur');
          if (old) old.classList.remove('cur');
        }
        var cur = node.querySelector('.lyr-ch[data-c="' + cursor + '"].cur');
        if (cur) cur.classList.add('cur');
      }
    }

    /* ---- 背景（MV / 封面） ---- */
    function paintBg(force) {
      var bd = pageBackdrop();
      if (page.mvFailed && bd && bd.type === 'video') {
        var t = track();
        bd = t && t.cover ? { type: 'image', src: X.picUrl(t.cover, 900) } : null;
      }
      var key = bd ? (bd.type + '|' + bd.src) : 'none';
      if (!force && key === page.bgKey) return;
      page.bgKey = key;
      document.documentElement.classList.toggle('lyr-has-bg', !!bd);
      if (!bd) {
        video.pause();
        video.classList.remove('on');
        video.removeAttribute('src');
        try { video.load(); } catch (e) {}
        bgImg.style.backgroundImage = '';
        bg.classList.remove('video', 'image');
        return;
      }
      if (bd.type === 'video') {
        bg.classList.add('video'); bg.classList.remove('image');
        bgImg.style.backgroundImage = '';
        if (video.getAttribute('src') !== bd.src) {
          video.setAttribute('src', bd.src);
          video.load();
        }
        var pr = video.play();
        if (pr && pr.catch) pr.catch(function () {});
        return;
      }
      video.pause();
      video.classList.remove('on');
      video.removeAttribute('src');
      try { video.load(); } catch (e) {}
      bg.classList.remove('video'); bg.classList.add('image');
      bgImg.style.backgroundImage = 'url("' + String(bd.src).replace(/"/g, '\\"') + '")';
    }

    /* ---- 曲目信息 / 统计 / 收藏 ---- */
    function paintLike(liked) {
      page.liked = !!liked;
      var btn = $q('[data-c="like"]');
      if (!btn) return;
      btn.classList.toggle('on', page.liked);
      btn.innerHTML = '<svg class="ico"><use href="#i-heart' + (page.liked ? '-fill' : '') + '"></use></svg><span>' + (page.liked ? '已收藏' : '收藏') + '</span>';
    }

    function paintTrack() {
      var t = track();
      page.track = t;
      page.trackId = t ? t.id : null;
      page.mvFailed = false;
      if (!t) { destroyLyricsPage(); X.rerender && X.rerender(); return; }
      var coverEl = $q('[data-c="cover"]');
      if (coverEl) coverEl.innerHTML = X.cover(t.cover, { size: 600, title: t.name });
      var titleEl = $q('[data-c="title"]');
      if (titleEl) titleEl.textContent = t.name || '未知曲目';
      var metaEl = $q('[data-c="meta"]');
      if (metaEl) metaEl.textContent = (t.artist || '未知') + (t.album ? ' · ' + t.album : '');
      var durEl = $q('[data-c="dur"]');
      if (durEl) durEl.textContent = t.duration ? X.fmtDur(t.duration) : '--:--';
      page.liked = !!(window.XY_LIKES && window.XY_LIKES[t.id]) || !!(window.Fav && window.Fav.has && window.Fav.has(t.id));
      paintLike(page.liked);
      page.statToken++;
      var token = page.statToken;
      var redEl = $q('[data-c="red"]');
      var cmtEl = $q('[data-c="cmt"]');
      if (redEl) redEl.textContent = '-';
      if (cmtEl) cmtEl.textContent = '-';
      if (t.local) {
        if (redEl) redEl.textContent = '-';
        if (cmtEl) cmtEl.textContent = '-';
      } else if (t.id) {
        if (showPron()) ensurePron(t.id);
        apiGet('/song/red/count', { id: t.id, timestamp: Date.now() }).then(function (b) {
          if (token !== page.statToken) return;
          var n = b && b.data && b.data.count;
          if (redEl) redEl.textContent = n == null ? '0' : X.fmtCount(n);
        }).catch(function () {});
        apiGet('/comment/music', { id: t.id, limit: 1, offset: 0, timestamp: Date.now() }).then(function (b) {
          if (token !== page.statToken) return;
          if (cmtEl) cmtEl.textContent = X.fmtCount(Number(b && b.total) || 0);
        }).catch(function () {});
      }
      page.lyricRef = null;
      page.key = '';
      buildLines(true);
      paintBg(true);
    }

    var vizBtn = $q('[data-c="viz"]');
    if (vizBtn) vizBtn.onclick = function () {
      if (window.XY && XY.VizFull && XY.VizFull.open) XY.VizFull.open();
      else X.toast('可视化模块未加载', 'err');
    };

    function onLikeEvent(e) {
      var d = e.detail || {};
      if (page.track && String(page.track.id) === String(d.id)) paintLike(!!d.liked);
    }
    document.addEventListener('xy:like', onLikeEvent);

    var likeBtn = $q('[data-c="like"]');
    if (likeBtn) likeBtn.onclick = function () {
      var t = track();
      if (!t || t.local) { X.toast('本地曲目暂不支持云收藏'); return; }
      if (!window.API || !API.isLoggedIn()) {
        X.toast('登录后才能收藏歌曲', 'err');
        return;
      }
      var next = !page.liked;
      API.api('/like', { id: t.id, like: next }).then(function () {
        window.XY_LIKES = window.XY_LIKES || {};
        window.XY_LIKES[t.id] = next;
        paintLike(next);
        document.dispatchEvent(new CustomEvent('xy:like', { detail: { id: t.id, liked: next } }));
        X.toast(next ? '已收藏' : '已取消收藏');
      }).catch(function (e) { X.toast(X.errText ? X.errText(e) : (e.message || '操作失败'), 'err'); });
    };

    /* ---- 事件 ---- */
    function onTrack() { page.lyricRef = null; page.key = ''; paintTrack(); }
    function onPron(e) {
      if (!page.track || String(e.detail && e.detail.id) !== String(page.track.id)) return;
      page.lyricRef = null; page.key = '';
      buildLines(true);
    }
    function onMv(e) {
      if (!page.track || !page.track.mv) return;
      if (e.detail && e.detail.id && String(e.detail.id) !== String(page.track.mv)) return;
      paintBg(true);
    }
    function onResize() {
      if (page.stage) page.stage.refresh();
    }
    function onTheme() {
      /* 主题由 CSS 变量自动跟随；但切主题（尤其极光）时重新确认一次 MV 背景状态，
       * 避免主题切换瞬间视频被暂停/丢掉 .on 后不恢复。 */
      try {
        var a = audio();
        var v = page.video;
        if (v && v.getAttribute('src')) {
          if (a && !a.paused && v.paused && !document.documentElement.classList.contains('viz-open')) {
            var pr = v.play(); if (pr && pr.catch) pr.catch(function () {});
          }
          syncMv(true);
        } else {
          paintBg(true);
        }
      } catch (e) {}
    }
    document.addEventListener('xy:track', onTrack);
    document.addEventListener('xy:lyricpron', onPron);
    document.addEventListener('xy:lyricmv', onMv);
    window.addEventListener('resize', onResize);
    document.addEventListener('xy:theme', onTheme);
    document.addEventListener('xy:powersaver', function () { try { paintBg(true); syncMv(true); } catch (e) {} });

    /* ---- 配置热更新 ---- */
    function snapshot() {
      return [Math.round(fontScale() * 100), Number(cfg().lyricDelay) || 0, scrollMode(),
        readStyle(), showPron() ? 1 : 0, showTr() ? 1 : 0, yrcOn() ? 1 : 0, mvOn() ? 1 : 0].join('|');
    }

    function applyConfig() {
      var snap = snapshot();
      if (snap === page.snapshot) return;
      var prev = page.snapshot;
      page.snapshot = snap;
      var parts = snap.split('|');
      var root = el.querySelector('.lyr-page');
      if (root) {
        root.style.setProperty('--lyr-scale', String(fontScale()));
        root.setAttribute('data-pron', showPron() ? '1' : '0');
        root.setAttribute('data-tr', showTr() ? '1' : '0');
        root.setAttribute('data-style', readStyle());
      }
      var newStyle = readStyle();
      if (newStyle !== page.style) { page.style = newStyle; page.key = ''; buildLines(true); }
      if (!prev || parts[6] !== prev.split('|')[6]) { page.key = ''; buildLines(true); }
      if (!prev || parts[4] !== prev.split('|')[4]) { page.key = ''; buildLines(true); }
      if (!prev || parts[7] !== prev.split('|')[7]) paintBg(true);
      if (page.stage) page.stage.refresh();
    }

    /* ---- 主循环 ---- */
    var lastFrameAt = 0;
    function frame() {
      if (page.destroyed) return;
      page.raf = requestAnimationFrame(frame);
      if (!el.isConnected) { page.destroy(); return; }
      /* 窗口隐藏时暂停 MV 并停止计算，降低后台 CPU/GPU 占用 */
      if (document.hidden) { try { if (page.video && !page.video.paused) page.video.pause(); } catch (e) {} return; }
      var nowMs = (window.performance && performance.now) ? performance.now() : Date.now();
      var au = audio();
      var ecoMode = document.documentElement.classList.contains('power-saver');
      if (au && (au.paused || ecoMode) && nowMs - lastFrameAt < (ecoMode ? 33 : 50)) return; /* 节能/暂停时降帧 */
      lastFrameAt = nowMs;
      var p = player();
      if (!p) return;
      var cur = p.current ? p.current() : null;
      if (cur !== page.track) paintTrack();
      applyConfig();
      if (page.track && page.track.id && !page.track.local && showPron() && !pronCache[page.track.id]) ensurePron(page.track.id);
      var st = p.state;
      if (st && st.lyric !== page.lyricRef) {
        page.key = '';
        buildLines(false);
      }
      var lines = page.lines || [];
      if (!lines.length) return;
      var time = displayTime();
      var idx = X.LyricState ? X.LyricState.lineAt(lines, time) : -1;
      if (idx < 0) idx = 0;
      if (idx !== page.activeIdx) activate(idx, time);
      syncChars(idx, time);
      /* MV 背景：随音频播放/暂停与播放进度同步，防止音画漂移 */
      syncMv(false);
    }

    page.destroy = function () {
      if (page.destroyed) return;
      page.destroyed = true;
      if (page.raf) cancelAnimationFrame(page.raf);
      if (page.stage) page.stage.destroy();
      if (page.mvAudioCleanup) page.mvAudioCleanup();
      document.removeEventListener('xy:track', onTrack);
      document.removeEventListener('xy:like', onLikeEvent);
      document.removeEventListener('xy:lyricpron', onPron);
      document.removeEventListener('xy:lyricmv', onMv);
      document.removeEventListener('xy:theme', onTheme);
      window.removeEventListener('resize', onResize);
      if (page.video) {
        try { page.video.pause(); page.video.removeAttribute('src'); page.video.load(); } catch (e) {}
      }
      document.documentElement.classList.remove('lyr-has-bg');
      if (document.body.classList.contains('lyr-route') && !/^#\/lyrics(\?|$)/.test(location.hash)) {
        document.body.classList.remove('lyr-route');
      }
      if (lyricsPage === page) lyricsPage = null;
    };

    lyricsPage = page;
    document.documentElement.classList.add('lyr-has-bg');
    if (/^#\/lyrics(\?|$)/.test(location.hash)) document.body.classList.add('lyr-route');
    paintTrack();
    page.snapshot = '';
    applyConfig();
    page.raf = requestAnimationFrame(frame);
  }

  function registerLyricsView() {
    var Views = window.Views = window.Views || {};
    Views.lyrics = function (el) {
      destroyLyricsPage();
      document.body.classList.remove('lyr-route');
      if (/^#\/lyrics(\?|$)/.test(location.hash)) document.body.classList.add('lyr-route');
      try {
        mountLyricsPage(el);
      } catch (err) {
        console.error('[lyrics] mount failed', err);
        el.innerHTML = '<div class="empty">歌词页加载失败：' + esc(X.errText ? X.errText(err) : err.message) + '</div>';
      }
    };
  }

  /* ======================================================================
   * 二、歌词更多页（#/lyrics/more）
   * ==================================================================== */
  var morePage = null;

  function destroyMorePage() {
    if (morePage && morePage.destroy) morePage.destroy();
    morePage = null;
  }

  function controlsHTML(withStyle) {
    var c = cfg();
    var q = c.quality || 'exhigh';
    var speed = Number(c.speed) || 1;
    var levels = [['standard', '标准'], ['higher', '较高'], ['exhigh', '极高'], ['lossless', '无损'], ['hires', 'Hi-Res']];
    var speeds = [0.5, 0.75, 1, 1.25, 1.5, 2];
    return '<div class="lyr-ctl">' +
      '<div class="lyr-ctl-row"><label>歌曲音质</label><div class="seg" data-ctl="quality">' +
      levels.map(function (x) { return '<button type="button" data-q="' + x[0] + '" class="' + (q === x[0] ? 'on' : '') + '">' + x[1] + '</button>'; }).join('') +
      '</div></div>' +
      '<div class="lyr-ctl-row"><label>播放倍速</label><div class="seg" data-ctl="speed">' +
      speeds.map(function (r) { return '<button type="button" data-speed="' + r + '" class="' + (Math.abs(r - speed) < 0.001 ? 'on' : '') + '">' + speedText(r) + '</button>'; }).join('') +
      '</div></div>' +
      '<div class="lyr-ctl-row"><label><svg class="ico lyr-ctl-ico"><use href="#i-font"></use></svg>歌词字号</label><div class="lyr-slider">' +
      '<input type="range" min="80" max="200" step="5" data-ctl="size" value="' + Math.round(fontScale() * 100) + '">' +
      '<em data-out="size">' + Math.round(fontScale() * 100) + '%</em></div></div>' +
      '<div class="lyr-ctl-row"><label>滚动延迟</label><div class="lyr-slider">' +
      '<input type="range" min="-800" max="800" step="20" data-ctl="delay" value="' + (Number(c.lyricDelay) || 0) + '">' +
      '<em data-out="delay">' + delayText(Number(c.lyricDelay) || 0) + '</em></div></div>' +
      '<div class="lyr-ctl-row"><label>滚动模式</label><div class="seg" data-ctl="mode">' +
      '<button type="button" data-mode="smooth" class="' + (scrollMode() === 'smooth' ? 'on' : '') + '">平滑</button>' +
      '<button type="button" data-mode="elastic" class="' + (scrollMode() === 'elastic' ? 'on' : '') + '">弹性</button>' +
      '</div></div>' +
      /* 播放器更多页（withStyle === false）不显示「歌词调整」；设置 → 歌词 仍保留该控件 */
      (withStyle === false ? '' : '<div class="lyr-ctl-row"><label>歌词调整</label><select class="input lyr-select" data-ctl="style">' +
      STYLE_LIST.map(function (s) { return '<option value="' + s.id + '"' + (readStyle() === s.id ? ' selected' : '') + '>' + s.name + '</option>'; }).join('') +
      '</select></div>') +
      '<div class="lyr-ctl-row lyr-switches">' +
      switchHTML('pron', '显示发音', showPron()) +
      switchHTML('tr', '显示翻译', showTr()) +
      switchHTML('yrc', '逐字歌词', yrcOn()) +
      (isWanderTheme() ? switchHTML('scene3d', '三维建模背景', cfg().scene3dBackdrop !== false) : switchHTML('mvbg', 'MV 背景', cfg().mvBackdrop === true)) +
      '</div></div>';
  }
  function speedText(r) {
    var n = Number(r) || 1;
    return (n % 1 === 0 ? n.toFixed(1) : String(n).replace(/0+$/, '')) + 'x';
  }
  function delayText(v) {
    var n = Number(v) || 0;
    if (!n) return '0 ms';
    return n < 0 ? '提早 ' + (-n) + ' ms' : '延迟 ' + n + ' ms';
  }
  function switchHTML(key, label, on) {
    return '<div class="lyr-switch"><button type="button" class="switch' + (on ? ' on' : '') + '" data-sw="' + key + '" aria-label="' + esc(label) + '"></button><span>' + esc(label) + '</span></div>';
  }

  function bindControls(root, refresh) {
    var refreshAll = function () { if (refresh) refresh(); };
    /* 音质 */
    var qSeg = root.querySelector('[data-ctl="quality"]');
    if (qSeg) qSeg.onclick = function (e) {
      var b = e.target.closest('[data-q]');
      if (!b) return;
      X.saveCfg({ quality: b.getAttribute('data-q') });
      Array.prototype.forEach.call(qSeg.children, function (x) { x.classList.toggle('on', x === b); });
      X.toast('音质已切换，正在重新取音');
      if (player() && player().reloadCurrent) player().reloadCurrent();
    };
    /* 倍速 */
    var sSeg = root.querySelector('[data-ctl="speed"]');
    if (sSeg) sSeg.onclick = function (e) {
      var b = e.target.closest('[data-speed]');
      if (!b) return;
      var r = Number(b.getAttribute('data-speed'));
      if (player() && player().setSpeed) player().setSpeed(r);
      else X.saveCfg({ speed: r });
      Array.prototype.forEach.call(sSeg.children, function (x) { x.classList.toggle('on', x === b); });
      refreshAll();
    };
    /* 字号 */
    var size = root.querySelector('[data-ctl="size"]');
    if (size) size.addEventListener('input', function () {
      var v = Number(size.value) || 100;
      X.saveCfg({ lyricFontSize: v / 100 });
      var out = root.querySelector('[data-out="size"]');
      if (out) out.textContent = v + '%';
      refreshAll();
    });
    /* 滚动延迟 */
    var delay = root.querySelector('[data-ctl="delay"]');
    if (delay) delay.addEventListener('input', function () {
      var v = Number(delay.value) || 0;
      X.saveCfg({ lyricDelay: v });
      var out = root.querySelector('[data-out="delay"]');
      if (out) out.textContent = delayText(v);
      refreshAll();
    });
    /* 滚动模式 */
    var modeSeg = root.querySelector('[data-ctl="mode"]');
    if (modeSeg) modeSeg.onclick = function (e) {
      var b = e.target.closest('[data-mode]');
      if (!b) return;
      var m = b.getAttribute('data-mode');
      X.saveCfg({ lyricMode: m, lyricElastic: m === 'elastic', lyricSmooth: true });
      Array.prototype.forEach.call(modeSeg.children, function (x) { x.classList.toggle('on', x === b); });
      X.toast(m === 'elastic' ? '滚动模式：弹性' : '滚动模式：平滑');
      refreshAll();
    };
    /* 歌词调整下拉（原 5 个调整按钮合并为一个菜单） */
    var styleSel = root.querySelector('[data-ctl="style"]');
    if (styleSel) styleSel.addEventListener('change', function () {
      saveStyle(styleSel.value);
      X.toast('歌词调整：' + styleName(styleSel.value));
      refreshAll();
    });
    /* 开关 */
    var switches = root.querySelectorAll('[data-sw]');
    Array.prototype.forEach.call(switches, function (sw) {
      sw.onclick = function () {
        var key = sw.getAttribute('data-sw');
        var on = !sw.classList.contains('on');
        sw.classList.toggle('on', on);
        if (key === 'pron') X.saveCfg({ showPron: on });
        else if (key === 'tr') { X.saveCfg({ showTranslation: on }); if (player() && player().reloadLyric) player().reloadLyric(); }
        else if (key === 'yrc') { X.saveCfg({ yrc: on }); if (player() && player().reloadLyric) player().reloadLyric(); }
        else if (key === 'scene3d') { X.saveCfg({ scene3dBackdrop: on }); document.dispatchEvent(new CustomEvent('xy:scene3d', { detail: { on: on } })); }
      else if (key === 'mvbg') { X.saveCfg({ mvBackdrop: on }); document.dispatchEvent(new CustomEvent('xy:lyricmv', { detail: { id: 0, url: '' } })); }
        refreshAll();
      };
    });
  }

  function mountMorePage(el) {
    var t = track();
    var page = { el: el, raf: 0, track: t, destroyed: false, detail: null };
    var spec = null;
    var head = t ? '<div class="lm-head">' +
      '<div class="lm-cover">' + X.cover(t.cover, { size: 300, title: t.name }) + '</div>' +
      '<div class="lm-meta"><b class="lm-title">' + esc(t.name) + '</b><span class="lm-sub">' + esc(t.artist || '未知') + (t.album ? ' · ' + esc(t.album) : '') + '</span></div>' +
      '</div>' : '<div class="lm-head empty"><div class="lm-meta"><b>还没有正在播放的曲目</b><span class="lm-sub">播放一首歌后，这里可以调整歌词与音效</span></div></div>';

    el.innerHTML = '<div class="lyr-more">' +
      '<div class="lm-top">' + head +
      '<nav class="lm-bar" aria-label="歌词更多功能">' +
      barBtn('comments', '评论', 'i-chat') + barBtn('artist', '歌手信息', 'i-user') + barBtn('song', '歌曲信息', 'i-disc') +
      barBtn('eq', '均衡器', 'i-eq') +
      '<button type="button" class="lm-bar-btn" data-bar="mode"><svg class="ico lm-bar-ico"><use href="#i-repeat"></use></svg><span class="lm-bar-k">播放模式</span><b data-c="mode">' + modeText() + '</b></button>' +
      '</nav></div>' +
      '<div class="lm-body">' +
      '<section class="lm-sec"><div class="lm-sec-head"><h2>歌词设置</h2><span class="en">LYRICS</span></div>' +
      controlsHTML(false) + '</section>' +
      '<section class="lm-sec lm-prev-sec"><div class="lm-sec-head"><h2>效果预览</h2><span class="en">PREVIEW</span></div>' +
      '<div class="lm-preview" data-c="preview"></div></section>' +
      '<section class="lm-sec lm-spec-sec"><div class="lm-sec-head"><h2>歌曲频谱</h2><span class="en">SPECTRUM</span></div>' +
      '<div class="lm-spec-inline" data-c="spectrum"></div></section>' +
      '</div></div>';

    function barBtn(id, label, icon) {
      return '<button type="button" class="lm-bar-btn" data-bar="' + id + '">' +
        '<svg class="ico lm-bar-ico"><use href="#' + icon + '"></use></svg>' +
        '<span class="lm-bar-k">' + esc(label) + '</span></button>';
    }
    function modeText() {
      var p = player();
      var m = p && p.state ? p.state.repeat : 'list';
      return m === 'one' ? '单曲循环' : m === 'shuffle' ? '随机播放' : '列表循环';
    }

    var preview = mountPreview(el.querySelector('[data-c="preview"]'), { demoLoop: true });
    bindControls(el, function () { if (preview) preview.refresh(); });
    /* 主题切换时重渲染更多页：歌词设置开关（MV 背景/三维建模背景）随主题更新 */
    (function () {
      function onMoreTheme() {
        try {
          if (!document.body.contains(el)) { document.removeEventListener('xy:theme', onMoreTheme); return; }
          if (window.XY && typeof window.XY.rerender === 'function') window.XY.rerender();
        } catch (e) {}
      }
      document.addEventListener('xy:theme', onMoreTheme);
    })();

    /* 歌曲信息缓存（歌手 id / mv id 等） */
    function ensureDetail(cb) {
      var cur = track();
      if (!cur || !cur.id) { cb(null); return; }
      if (page.detail && page.detail.id === cur.id) { cb(page.detail.song); return; }
      apiGet('/song/detail', { ids: cur.id }).then(function (b) {
        var song = (b && b.songs && b.songs[0]) || null;
        page.detail = { id: cur.id, song: song };
        cb(song);
      }).catch(function () { cb(null); });
    }

    el.querySelector('.lm-bar').onclick = function (e) {
      var b = e.target.closest('[data-bar]');
      if (!b) return;
      var act = b.getAttribute('data-bar');
      var cur = track();
      if (act === 'eq') { if (player() && player().openEq) player().openEq(); return; }
      if (act === 'mode') {
        if (player() && player().cycleRepeat) player().cycleRepeat();
        var label = el.querySelector('[data-c="mode"]');
        if (label) label.textContent = modeText();
        X.toast('播放模式：' + modeText());
        return;
      }
      if (!cur) { X.toast('还没有正在播放的曲目', 'err'); return; }
      if (act === 'comments') { location.hash = '#/comments/song/' + cur.id; return; }
      if (act === 'song') { location.hash = '#/song/' + cur.id; return; }
      if (act === 'artist') {
        ensureDetail(function (song) {
          var ar = song && song.ar && song.ar[0];
          if (!ar) { X.toast('没有找到歌手信息', 'err'); return; }
          location.hash = '#/artist/' + ar.id;
        });
      }
    };

    function frame() {
      if (page.destroyed) return;
      page.raf = requestAnimationFrame(frame);
      if (!el.isConnected) { page.destroy(); return; }
      var cur = track();
      if (cur !== page.track) {
        page.track = cur;
        page.detail = null;
        var title = el.querySelector('.lm-title');
        var sub = el.querySelector('.lm-sub');
        var cover = el.querySelector('.lm-cover');
        if (title) title.textContent = cur ? cur.name : '';
        if (sub) sub.textContent = cur ? (cur.artist || '') + (cur.album ? ' · ' + cur.album : '') : '';
        if (cover) cover.innerHTML = cur ? X.cover(cur.cover, { size: 300, title: cur.name }) : '';
        if (preview) preview.refresh();
      }
      var modeLabel = el.querySelector('[data-c="mode"]');
      if (modeLabel) {
        var txt = modeText();
        if (modeLabel.textContent !== txt) modeLabel.textContent = txt;
      }
    }

    page.destroy = function () {
      if (page.destroyed) return;
      page.destroyed = true;
      if (page.raf) cancelAnimationFrame(page.raf);
      if (preview) preview.destroy();
      if (spec) { spec.destroy(); spec = null; }
      if (morePage === page) morePage = null;
    };
    spec = mountSpectrum(el.querySelector('[data-c="spectrum"]'));
    morePage = page;
    page.raf = requestAnimationFrame(frame);
  }

  /* ---------- 歌曲频谱（更多页内嵌部件，与效果预览同级） ---------- */
  function mountSpectrum(host) {
    if (!host) return null;
    host.innerHTML = '<canvas class="lm-spec-canvas"></canvas><div class="lm-spec-foot">播放歌曲后显示实时频谱</div>';
    var canvas = host.querySelector('canvas');
    var foot = host.querySelector('.lm-spec-foot');
    var raf = 0;
    var analyser = (player() && player().ensureAnalyser) ? player().ensureAnalyser() : null;
    var buf = analyser ? new Uint8Array(analyser.frequencyBinCount) : null;
    if (!analyser && foot) foot.textContent = '当前环境无法分析频谱（需要开始播放并允许音频）';
    var accent = { r: 90, g: 200, b: 250 };
    function readAccent() {
      try {
        var raw = getComputedStyle(document.documentElement).getPropertyValue('--gold').trim();
        var m = /^#?([0-9a-f]{6})$/i.exec(raw.replace('#', ''));
        if (m) {
          var n = parseInt(m[1], 16);
          accent = { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
        }
      } catch (e) {}
    }
    readAccent();
    document.addEventListener('xy:theme', readAccent);
    function draw() {
      if (!host.isConnected) return;
      raf = requestAnimationFrame(draw);
      var dpr = Math.min(2, window.devicePixelRatio || 1);
      var w = canvas.clientWidth || 520, h = canvas.clientHeight || 160;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      }
      var ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (!analyser || !buf) return;
      analyser.getByteFrequencyData(buf);
      var bars = 48, gap = 2, bw = (canvas.width - gap * (bars - 1)) / bars;
      for (var i = 0; i < bars; i++) {
        var idx = Math.floor(Math.pow(i / bars, 1.35) * (buf.length * 0.72));
        var v = (buf[idx] || 0) / 255;
        var bh = Math.max(2 * dpr, v * canvas.height * 0.92);
        var x = i * (bw + gap);
        var grad = ctx.createLinearGradient(0, canvas.height, 0, canvas.height - bh);
        grad.addColorStop(0, 'rgba(' + accent.r + ',' + accent.g + ',' + accent.b + ',.32)');
        grad.addColorStop(1, 'rgba(' + Math.min(255, accent.r + 53) + ',' + Math.min(255, accent.g + 27) + ',' + Math.min(255, accent.b + 5) + ',.95)');
        ctx.fillStyle = grad;
        ctx.fillRect(x, canvas.height - bh, bw, bh);
      }
    }
    raf = requestAnimationFrame(draw);
    return {
      destroy: function () {
        cancelAnimationFrame(raf);
        document.removeEventListener('xy:theme', readAccent);
      }
    };
  }

  function registerMoreView() {
    var Views = window.Views = window.Views || {};
    Views['lyrics-more'] = function (el) {
      destroyMorePage();
      try { mountMorePage(el); } catch (err) {
        console.error('[lyrics] more mount failed', err);
        el.innerHTML = '<div class="empty">更多页加载失败：' + esc(X.errText ? X.errText(err) : err.message) + '</div>';
      }
    };
  }

  /* ======================================================================
   * 三、歌词效果预览（设置 / 更多页共用，同款渲染）
   * ==================================================================== */
  function previewLineHTML(line, opts) {
    var style = opts.style;
    var chars = isCharLine(line, style);
    var orig = chars ? charLineHTML(line, style) : esc(line.s == null ? '' : line.s);
    return '<div class="lyr-line on' + (chars ? ' chars' : '') + '">' +
      '<div class="lyr-pron">' + esc(opts.pron || '') + '</div>' +
      '<div class="lyr-orig">' + orig + '</div>' +
      '<div class="lyr-tr">' + esc(opts.tr || '') + '</div></div>';
  }

  function mountPreview(host, opts) {
    if (!host) return null;
    opts = opts || {};
    var inst = { host: host, raf: 0, destroyed: false, key: '', loopTimer: null, lineCursor: -1, demoIdx: 1, animTick: 0, lastAnimAt: 0 };
    host.classList.add('lyr-prev');
    host.innerHTML = '<div class="lyr-prev-stage"></div>';
    var stage = host.querySelector('.lyr-prev-stage');

    function buildKey(lines, idx) {
      return [readStyle(), idx, (lines && lines[idx] ? lines[idx].s : ''), showPron() ? 1 : 0, showTr() ? 1 : 0,
        yrcOn() ? 1 : 0, Math.round(fontScale() * 100), track() ? track().id : 'demo',
        scrollMode(), Number(cfg().lyricDelay) || 0].join('|');
    }

    function paint(lines, idx) {
      var style = readStyle();
      var cur = track();
      var line = lines && lines[idx];
      var pron = '', tr = '', text = '';
      if (line) {
        text = line.s;
        pron = showPron() ? pronOf(line, cur ? cur.id : null) : '';
        tr = showTr() ? (X.LyricState ? X.LyricState.translationOf(line) : line.tr) : '';
      }
      var html;
      if (line) {
        var near = [];
        if (lines[idx - 1]) near.push(lines[idx - 1]);
        html = '<div class="lyr-prev-stack">' +
          (near[0] ? '<div class="lyr-prev-prev">' + esc(near[0].s) + '</div>' : '') +
          previewLineHTML(line, { style: style, pron: pron, tr: tr }) +
          (lines[idx + 1] ? '<div class="lyr-prev-next">' + esc(lines[idx + 1].s) + '</div>' : '') +
          '</div>';
      } else {
        /* 无播放歌曲：三句预设歌词轮播，保证预览始终有换行/滚动动画 */
        var demo = [DEMO_NEAR[0], DEMO_LINE, DEMO_NEAR[1]];
        var di = ((inst.demoIdx | 0) % demo.length + demo.length) % demo.length;
        var demoCur = demo[di], demoPrev = demo[(di + demo.length - 1) % demo.length], demoNext = demo[(di + 1) % demo.length];
        html = '<div class="lyr-prev-stack">' +
          '<div class="lyr-prev-prev">' + esc(demoPrev.s) + '</div>' +
          previewLineHTML(demoCur, { style: style, pron: showPron() ? demoCur.pron : '', tr: showTr() ? demoCur.tr : '' }) +
          '<div class="lyr-prev-next">' + esc(demoNext.s) + '</div>' +
          '</div>';
      }
      var pMode = scrollMode();
      var pDelay = Number(cfg().lyricDelay) || 0;
      stage.classList.toggle('prev-mode-elastic', pMode === 'elastic');
      stage.classList.toggle('prev-mode-smooth', pMode !== 'elastic');
      var paintKey = (line ? ('l|' + (line.t == null ? '' : line.t) + '|' + (line.s || ''))
        : ('demo|' + ((inst.demoIdx | 0) % 3))) + '|' + pMode + '|' + pDelay + '|' + (inst.animTick | 0);
      var changed = inst.paintKey != null && inst.paintKey !== paintKey;
      var dirUp = true;
      if (changed && line && inst.lastPaintIdx != null && idx < inst.lastPaintIdx) dirUp = false;
      if (changed && !line && inst.lastPaintIdx != null && ((inst.demoIdx | 0) % 3) < (inst.lastPaintIdx % 3)) dirUp = false;
      inst.paintKey = paintKey;
      inst.lastPaintIdx = line ? idx : ((inst.demoIdx | 0) % 3);
      stage.innerHTML = html;
      if (changed) {
        stage.classList.remove('prev-scroll-up', 'prev-scroll-down');
        void stage.offsetWidth;
        stage.classList.add(dirUp ? 'prev-scroll-up' : 'prev-scroll-down');
      }
      inst.lineCursor = -1;
      var chLine = stage.querySelector('.lyr-line.on.chars');
      if (chLine) {
        if (!line) {
          /* 预设演示：整句字逐个飞入（样式为逐字时） */
          requestAnimationFrame(function () {
            if (!chLine.isConnected) return;
            var list = chLine.querySelectorAll('.lyr-ch');
            for (var i = 0; i < list.length; i++) {
              (function (node, delay) {
                setTimeout(function () { if (node.isConnected) node.classList.add('in'); }, delay);
              })(list[i], i * 46);
            }
          });
        } else {
          var times0 = X.LyricState ? X.LyricState.charsOf(line) : [];
          var cur0 = -1;
          for (var qi = 0; qi < times0.length; qi++) { if (times0[qi].t <= displayTime() + 0.02) cur0 = qi; else break; }
          inst.lineCursor = cur0;
          for (var qj = 0; qj <= cur0; qj++) {
            var qn = chLine.querySelector('.lyr-ch[data-c="' + qj + '"]');
            if (qn) qn.classList.add('in', 'noanim');
          }
          requestAnimationFrame(function () {
            if (!chLine.isConnected) return;
            var nl = chLine.querySelectorAll('.lyr-ch.noanim');
            for (var q = 0; q < nl.length; q++) nl[q].classList.remove('noanim');
          });
        }
      }
      if (opts.demoLoop && !line) {
        if (inst.loopTimer) clearTimeout(inst.loopTimer);
        inst.loopTimer = setTimeout(function () {
          if (inst.destroyed || !host.isConnected) return;
          inst.demoIdx = ((inst.demoIdx | 0) + 1) % 3;
          paint(lines, idx);
        }, 3200);
      }
    }

    function frame() {
      if (inst.destroyed) return;
      inst.raf = requestAnimationFrame(frame);
      if (!host.isConnected) { inst.destroy(); return; }
      /* 预览需要持续可见的滚动演示：即使当前句不变，也周期重放入场滚动动画 */
      if (opts.demoLoop) {
        var nowTick = Date.now();
        if (!inst.lastAnimAt) inst.lastAnimAt = nowTick;
        if (nowTick - inst.lastAnimAt > 3200) { inst.lastAnimAt = nowTick; inst.animTick = (inst.animTick | 0) + 1; inst.key = ''; }
      }
      var root = host;
      root.style.setProperty('--lyr-scale', String(fontScale()));
      root.setAttribute('data-pron', (showPron() || readStyle() === 'bilingual') ? '1' : '0');
      root.setAttribute('data-tr', (showTr() || readStyle() === 'bilingual') ? '1' : '0');
      root.setAttribute('data-style', readStyle());
      var cur = track();
      if (cur && cur.id) ensurePron(cur.id);
      var st = state();
      var lines = (cur && st && st.lyric && st.lyric.length) ? st.lyric : null;
      var idx = -1;
      if (lines) {
        idx = X.LyricState ? X.LyricState.lineAt(lines, displayTime()) : -1;
        if (idx < 0) idx = 0;
      }
      var key = buildKey(lines || [], idx);
      if (key !== inst.key) { inst.key = key; paint(lines, idx); }
      /* 逐字动画：预览里同样按时间点亮 */
      if (lines && idx >= 0) {
        var node = stage.querySelector('.lyr-line.on.chars');
        if (node) {
          var times = X.LyricState.charsOf(lines[idx]);
          var c = inst.lineCursor;
          if (c < -1) c = -1;
          while (c + 1 < times.length && times[c + 1].t <= displayTime() + 0.02) {
            c++;
            var ch = node.querySelector('.lyr-ch[data-c="' + c + '"]');
            if (ch) ch.classList.add('in');
          }
          inst.lineCursor = c;
        }
      }
    }

    inst.refresh = function () { inst.key = ''; };
    inst.destroy = function () {
      if (inst.destroyed) return;
      inst.destroyed = true;
      if (inst.raf) cancelAnimationFrame(inst.raf);
      if (inst.loopTimer) clearTimeout(inst.loopTimer);
      host.innerHTML = '';
    };
    inst.key = '';
    frame.call(null);
    return inst;
  }

  /* ======================================================================
   * 四、设置弹窗里的「歌词」分类（shell-agent 优先调用 XY_LYRICS_PREVIEW）
   * ==================================================================== */
  function mountSettingsCategory(host) {
    if (!host) return;
    host.innerHTML = '<div class="lyr-settings">' +
      '<p class="hint" style="margin:0 0 12px">歌词页的滚动手感、字号、延迟与显示项，修改后立即生效。滚动模式不影响从底栏播放控件打开的可分离歌词窗。</p>' +
      controlsHTML() +
      '<div class="lyr-prev-host" data-c="preview"></div>' +
      '</div>';
    var preview = mountPreview(host.querySelector('[data-c="preview"]'), { demoLoop: true });
    bindControls(host, function () { if (preview) preview.refresh(); });
    if (host.__lyrDestroy) host.__lyrDestroy();
    host.__lyrDestroy = function () { if (preview) preview.destroy(); };
    return preview;
  }

  function registerSettingsTab() {
    var tabs = window.XY_SETTINGS_TABS || (window.XY_SETTINGS_TABS = []);
    for (var i = 0; i < tabs.length; i++) {
      var t = tabs[i] || {};
      if (t.id === 'lyrics' || /lyric/i.test(String(t.id)) || /歌词/.test(String(t.name))) return;
    }
    tabs.push({
      id: 'lyrics',
      name: '歌词',
      icon: 'i-edit',
      render: function (page) { mountSettingsCategory(page); }
    });
  }

  /* ======================================================================
   * 五、可视化页：歌名歌手 + MV 背景
   * ==================================================================== */
  function decorateViz() {
    var host = document.querySelector('.viz-full');
    if (!host) return;
    var controls = host.querySelector('.viz-controls');
    if (!controls) return;
    var box = controls.querySelector('.vc-song');
    if (!box) {
      box = document.createElement('div');
      box.className = 'vc-song';
      box.innerHTML = '<b></b><span></span>';
      controls.insertBefore(box, controls.firstChild);
    }
    function paint() {
      if (!box.isConnected) {
        document.removeEventListener('xy:track', paint);
        return;
      }
      var t = track();
      var b = box.querySelector('b'), s = box.querySelector('span');
      if (b) b.textContent = t ? (t.name || '') : '';
      if (s) s.textContent = t ? (t.artist || '') : '';
    }
    paint();
    if (!host.__lyrVizTrack) {
      host.__lyrVizTrack = paint;
      document.addEventListener('xy:track', paint);
    }
  }

  function patchViz() {
    if (!window.XY || !XY.VizFull || XY.VizFull.__lyrV3) return;
    var origOpen = XY.VizFull.open;
    XY.VizFull.open = function () {
      var ret = origOpen.apply(XY.VizFull, arguments);
      setTimeout(decorateViz, 0);
      return ret;
    };
    XY.VizFull.__lyrV3 = true;

    if (XY.Viz && XY.Viz.create && !XY.Viz.__lyrV3) {
      var origCreate = XY.Viz.create;
      XY.Viz.create = function (canvas, opts) {
        opts = opts || {};
        var bd = vizBackdrop();
        var mvTrack = track();
        if (bd) opts.bg = bd;
        var inst = origCreate.call(XY.Viz, canvas, opts);
        if (mvTrack && mvTrack.mv && mvOn() && inst && inst.setBackground) {
          ensureMv(mvTrack.mv);
          onMvReady(mvTrack.mv, function (url) {
            var now = track();
            if (!url || !inst || !inst.setBackground || !now || String(now.id) !== String(mvTrack.id)) return;
            inst.setBackground({ type: 'video', src: url, fit: 'cover' });
          });
        }
        return inst;
      };
      XY.Viz.__lyrV3 = true;
    }
  }

  /* ======================================================================
   * 六、导出与注册
   * ==================================================================== */
  window.XY_LYRICS_PREVIEW = function (host, opts) {
    var node = typeof host === 'string' ? document.querySelector(host) : host;
    return mountPreview(node, opts || {});
  };
  window.XY_LYRICS_SETTINGS = function (host) {
    var node = typeof host === 'string' ? document.querySelector(host) : host;
    return mountSettingsCategory(node);
  };
  X.lyricsPreview = window.XY_LYRICS_PREVIEW;
  X.lyricsSettings = window.XY_LYRICS_SETTINGS;
  X.lyricStyles = STYLE_LIST;
  /* 调试用：查看发音 / MV 缓存与当前显示开关（不参与业务逻辑） */
  X.__lyricsDebug = function () {
    return {
      pron: pronCache, mv: mvCache,
      showPron: showPron(), showTr: showTr(), yrc: yrcOn(), mvOn: mvOn(),
      mode: scrollMode(), style: readStyle(), delay: Number(cfg().lyricDelay) || 0,
      scale: fontScale()
    };
  };

  registerLyricsView();
  registerMoreView();
  try {
    X.registerRoute({ re: /^\/lyrics\/more$/, view: 'lyrics-more', title: '更多', nav: '' });
  } catch (err) { console.error('[lyrics] registerRoute failed', err); }
  patchViz();

  /* 路由变化时释放一屏布局 class；离开歌词页时顺手清掉背景 */
  window.addEventListener('hashchange', function () {
    if (!/^#\/lyrics(\?|$)/.test(location.hash)) {
      document.body.classList.remove('lyr-route');
      document.documentElement.classList.remove('lyr-has-bg');
      if (lyricsPage && lyricsPage.destroy) lyricsPage.destroy();
    }
  });

  /* 等 shell-agent 的设置模块加载完再决定要不要兜底注册「歌词」分类 */
  function tryRegister() { registerSettingsTab(); }
  if (document.readyState === 'complete') setTimeout(tryRegister, 600);
  else window.addEventListener('load', function () { setTimeout(tryRegister, 600); });
  setTimeout(tryRegister, 1600);
})();
