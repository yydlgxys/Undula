/* Undula · 全屏歌词可视化：宿主层（方案选择 / 音频分析 / 生命周期） */
(function () {
  'use strict';
  var X = window.XY;
  var SCHEMES = [
    { id: 'shimmer', name: '星尘' },
    { id: 'ripple', name: '涟漪' },
    { id: 'aurora', name: '极光' },
    { id: 'mirror', name: '镜厅' },
    { id: 'ink', name: '墨韵' }
  ];
  var host = null, canvas = null, viz = null, raf = 0, analyser = null, buf = null, tdBuf = null;
  var perfLow = 0, perfHigh = 0;
  var fsRequested = false;
  var switchTimer = 0;
  var syncVizAudioFn = null;
  var syncVizAudioEl = null;
  var vizVisHandler = null;

  /* 真正的全屏：桌面版走 Electron 窗口全屏，网页版走 Fullscreen API */
  function electronWindowApi() {
    return (window.xyDesktop && window.xyDesktop.window && window.xyDesktop.window.fullscreen) ? window.xyDesktop.window : null;
  }
  function enterRealFullscreen() {
    var win = electronWindowApi();
    if (win && X.BOOT && X.BOOT.isElectron) { try { win.fullscreen(); } catch (e) {} return; }
    var el = document.documentElement;
    if (el.requestFullscreen) {
      fsRequested = true;
      var pr = el.requestFullscreen();
      if (pr && pr.catch) pr.catch(function () {});
    }
  }
  function exitRealFullscreen() {
    var win = electronWindowApi();
    if (win && X.BOOT && X.BOOT.isElectron) { try { win.fullscreen(); } catch (e) {} fsRequested = false; return; }
    fsRequested = false;
    if (document.fullscreenElement && document.exitFullscreen) {
      var pr = document.exitFullscreen();
      if (pr && pr.catch) pr.catch(function () {});
    }
  }
  function isRealFullscreen() { return !!document.fullscreenElement; }

  function pickLabel() { return X.cfg().vizScheme || 'shimmer'; }

  function bgConf() {
    var b = (X.Bg && X.Bg.conf) ? X.Bg.conf() : null;
    if (!b) return { type: 'none' };
    var c = b.lyrics && b.lyrics.useHome ? b.home : (b.lyrics || b.home);
    if (!c || !c.src) return { type: 'none' };
    return { type: c.type, src: X.Bg.toSrc(c.src), fit: c.fit || 'cover' };
  }

  function audioLevels() {
    var out = { rms: 0, bass: 0, mid: 0, treble: 0 };
    if (!analyser) return out;
    if (!buf) buf = new Uint8Array(analyser.frequencyBinCount);
    analyser.getByteFrequencyData(buf);
    var n = buf.length, bs = 0, ms = 0, ts = 0;
    for (var i = 0; i < n; i++) {
      var v = buf[i] / 255;
      if (i < n * 0.12) bs += v; else if (i < n * 0.55) ms += v; else ts += v;
    }
    out.bass = bs / Math.max(1, n * 0.12);
    out.mid = ms / Math.max(1, n * 0.43);
    out.treble = ts / Math.max(1, n * 0.45);
    /* 时域缓冲复用：不再每帧分配一个 fftSize 的数组 */
    if (!tdBuf || tdBuf.length !== analyser.fftSize) tdBuf = new Uint8Array(analyser.fftSize);
    analyser.getByteTimeDomainData(tdBuf);
    var sum = 0;
    for (var k = 0; k < tdBuf.length; k++) { var x = (tdBuf[k] - 128) / 128; sum += x * x; }
    out.rms = Math.sqrt(sum / tdBuf.length);
    return out;
  }

  var lastTickAt = 0;
  function tick() {
    raf = requestAnimationFrame(tick);
    if (!viz || !canvas) return;
    if (document.hidden) { try { if (viz.pauseBackground) viz.pauseBackground(); } catch (e) {} return; }
    var nowMs = (window.performance && performance.now) ? performance.now() : Date.now();
    var a0 = window.Player && Player.audio;
    var ecoMode = document.documentElement.classList.contains('power-saver');
    if (a0 && (a0.paused || ecoMode) && nowMs - lastTickAt < (ecoMode ? 33 : 33)) return; /* 暂停/节能时 30fps */
    lastTickAt = nowMs;
    var st = X.LyricState ? X.LyricState.current() : null;
    if (!st) return;
    st.audio = audioLevels();
    st.playing = !(window.Player && Player.audio && Player.audio.paused);
    var audio = window.Player && Player.audio;
    st.time = audio ? audio.currentTime : 0;
    try { viz.update(st); } catch (e) { console.warn('[viz] update failed', e); }
    if (audio && viz && viz.syncBackground) { try { viz.syncBackground(audio); } catch (e) {} }

    /* 自适应降分辨率：连续 1.5 秒低于 42fps 就降一档，稳定 58+ 再升一档 */
    if (!host) return;
    var fpsNow = (st && st.fps) || 60;
    if (fpsNow < 42) { perfLow += 1; perfHigh = 0; } else if (fpsNow > 58) { perfHigh += 1; perfLow = 0; } else { perfLow = 0; perfHigh = 0; }
    if (perfLow > 90 && renderScale > 0.56) { renderScale = renderScale > 0.8 ? 0.7 : 0.55; perfLow = 0; size(); }
    if (perfHigh > 240 && renderScale < 1) { renderScale = Math.min(1, renderScale + 0.15); perfHigh = 0; size(); }

    if (audio && host) {
      var seekEl = host.querySelector('.vc-seek');
      var curEl = host.querySelector('[data-vc="cur"]');
      var durEl = host.querySelector('[data-vc="dur"]');
      var playUse = host.querySelector('[data-vc="toggle"] use');
      if (seekEl && !seekEl.dataset.drag && audio.duration) {
        seekEl.value = String(Math.round(audio.currentTime / audio.duration * 1000));
      }
      if (curEl) curEl.textContent = X.fmtTime(audio.currentTime || 0);
      if (durEl) durEl.textContent = X.fmtTime(audio.duration || 0);
      if (playUse) playUse.setAttribute('href', audio.paused ? '#i-play' : '#i-pause');
      var repUse = host.querySelector('[data-vc="repeat"] use');
      var mode = window.Player && Player.state ? Player.state.repeat : 'list';
      if (repUse) repUse.setAttribute('href', mode === 'one' ? '#i-repeat-one' : (mode === 'shuffle' ? '#i-shuffle' : '#i-repeat'));
      var muteUse = host.querySelector('[data-vc="mute"] use');
      if (muteUse) muteUse.setAttribute('href', audio.muted ? '#i-mute' : '#i-volume');
      var volEl = host.querySelector('.vc-vol');
      if (volEl && document.activeElement !== volEl) volEl.value = String(audio.muted ? 0 : audio.volume);
    }
  }

  function buildSchemeBar() {
    var cur = pickLabel();
    return '<div class="viz-pick">' + SCHEMES.map(function (s) {
      return '<button type="button" data-scheme="' + s.id + '" class="' + (s.id === cur ? 'on' : '') + '" title="' + s.name + '">' + s.name + '</button>';
    }).join('') + '</div>';
  }

  function open() {
    if (host) return;
    if (!window.XY.Viz) { X.toast('可视化模块未加载', 'err'); return; }
    analyser = (window.Player && Player.ensureAnalyser) ? Player.ensureAnalyser() : null;
    /* MV 背景随音频播放/暂停/跳转立即同步 */
    syncVizAudioEl = window.Player && Player.audio;
    syncVizAudioFn = function () { try { if (viz && viz.syncBackground) viz.syncBackground(syncVizAudioEl, true); } catch (e) {} };
    if (syncVizAudioEl) {
      syncVizAudioEl.addEventListener('play', syncVizAudioFn);
      syncVizAudioEl.addEventListener('pause', syncVizAudioFn);
      syncVizAudioEl.addEventListener('seeked', syncVizAudioFn);
    }
    host = document.createElement('div');
    host.className = 'viz-full';
    host.innerHTML = '<canvas></canvas>' +
      '<div class="viz-top"><span class="vt-title"></span>' + buildSchemeBar() + '</div>' +
      '<div class="viz-controls">' +
      '<div class="vc-line"><span class="vc-time" data-vc="cur">0:00</span>' +
      '<input class="vc-seek" type="range" min="0" max="1000" step="1" value="0" aria-label="进度">' +
      '<span class="vc-time" data-vc="dur">0:00</span></div>' +
      '<div class="vc-btns">' +
      '<button type="button" data-vc="prev" aria-label="上一首"><svg class="ico"><use href="#i-prev"></use></svg></button>' +
      '<button type="button" data-vc="toggle" class="vc-play" aria-label="播放/暂停"><svg class="ico"><use href="#i-play"></use></svg></button>' +
      '<button type="button" data-vc="next" aria-label="下一首"><svg class="ico"><use href="#i-next"></use></svg></button>' +
      '<button type="button" data-vc="repeat" aria-label="播放模式"><svg class="ico"><use href="#i-repeat"></use></svg></button>' +
      '<span class="vc-gap"></span>' +
      '<button type="button" data-vc="mute" aria-label="静音"><svg class="ico"><use href="#i-volume"></use></svg></button>' +
      '<input class="vc-vol" type="range" min="0" max="1" step="0.01" value="0.75" aria-label="音量">' +
      '</div></div>' +
      '<button class="viz-exit" type="button" aria-label="退出"><svg class="ico"><use href="#i-close"></use></svg></button>';
    document.body.appendChild(host);
    canvas = host.querySelector('canvas');
    document.documentElement.classList.add('viz-open');
    enterRealFullscreen();

    var title = host.querySelector('.vt-title');
    function paintTitle() {
      var t = window.Player && Player.current();
      title.textContent = t ? (t.name + ' · ' + t.artist) : '歌词可视化';
    }
    paintTitle();
    document.addEventListener('xy:track', paintTitle);

    host.querySelector('.viz-exit').onclick = close;

    /* ---- 完整播放控件 ---- */
    var seekEl = host.querySelector('.vc-seek');
    var volEl = host.querySelector('.vc-vol');
    var curEl = host.querySelector('[data-vc="cur"]');
    var durEl = host.querySelector('[data-vc="dur"]');
    var playBtn = host.querySelector('[data-vc="toggle"]');
    var draggingSeek = false;
    seekEl.addEventListener('input', function () {
      seekEl.dataset.drag = '1';
      var a = window.Player && Player.audio;
      if (a && a.duration) {
        var t = Number(seekEl.value) / 1000 * a.duration;
        if (curEl) curEl.textContent = X.fmtTime(t);
      }
    });
    seekEl.addEventListener('change', function () {
      var a = window.Player && Player.audio;
      if (a && a.duration) a.currentTime = Number(seekEl.value) / 1000 * a.duration;
      delete seekEl.dataset.drag;
    });
    volEl.addEventListener('input', function () {
      if (window.Player) Player.setVolume(Number(volEl.value));
    });
    host.querySelector('.viz-controls').addEventListener('click', function (e) {
      var b = e.target.closest('[data-vc]');
      if (!b || !window.Player) return;
      var act = b.getAttribute('data-vc');
      if (act === 'prev') Player.prev();
      else if (act === 'next') Player.next();
      else if (act === 'toggle') Player.toggle();
      else if (act === 'mute') Player.toggleMute();
      else if (act === 'repeat') Player.cycleRepeat();
    });

    /* 鼠标静止 2.6 秒后隐藏控件，动一下再出现 */
    var idleTimer = null;
    function poke() {
      host.classList.add('ui');
      clearTimeout(idleTimer);
      idleTimer = setTimeout(function () { if (host) host.classList.remove('ui'); }, 2600);
    }
    host.addEventListener('mousemove', poke);
    /* 触屏/鼠标点击也要能唤出底部控件，否则像在触控板上会看不到模式切换 */
    host.addEventListener('pointerdown', poke);
    host.addEventListener('touchstart', poke, { passive: true });
    poke();
    /* 方案切换用委托，按钮重绘或处于全屏时也能点/切 */
    function setScheme(id, btn) {
      if (!host) return;
      var btns = host.querySelectorAll('.viz-pick button');
      Array.prototype.forEach.call(btns, function (x) { x.classList.toggle('on', x === btn || x.getAttribute('data-scheme') === id); });
      X.saveCfg({ vizScheme: id });
      /* 交给引擎做交叉淡入：旧方案快照淡出 + 新方案淡入，不再销毁重建硬切 */
      if (viz && viz.setScheme) {
        viz.setScheme(id);
      } else {
        mount(id);
      }
      /* 切换期间给外壳一个标记，样式上做一点轻反馈 */
      host.classList.add('viz-switching');
      clearTimeout(switchTimer);
      switchTimer = setTimeout(function () {
        if (host) host.classList.remove('viz-switching');
      }, 560);
      poke();
    }
    host.addEventListener('click', function (e) {
      var b = e.target.closest('[data-scheme]');
      if (!b || !host) return;
      e.preventDefault();
      e.stopPropagation();
      setScheme(b.getAttribute('data-scheme'), b);
    });
    vizVisHandler = function () { try { if (!host) return; if (document.hidden) { if (viz && viz.pauseBackground) viz.pauseBackground(); } else if (viz && viz.resumeBackground) viz.resumeBackground(); } catch (e) {} };
    document.addEventListener('visibilitychange', vizVisHandler);
    document.addEventListener('xy:powersaver', function () { try { if (viz && viz.resize) viz.resize(); resize(); } catch (e) {} });
    document.addEventListener('keydown', onKey);
    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('resize', resize);

    if (X.Bg && X.Bg.pauseVideo) X.Bg.pauseVideo();
    lastCssW = 0; lastCssH = 0; lastDpr = 0;
    mount(pickLabel());
    size();
    raf = requestAnimationFrame(tick);
  }

  function mount(scheme) {
    try { if (viz && viz.destroy) viz.destroy(); } catch (e) {}
    viz = null;
    try {
      viz = XY.Viz.create(canvas, { scheme: scheme, bg: bgConf() });
      if (viz && viz.setAudio && analyser) viz.setAudio(analyser);
      if (viz && viz.resize) viz.resize();
    } catch (e) {
      console.error('[viz] create failed', e);
      X.toast('可视化初始化失败：' + (e && e.message ? e.message : e), 'err');
    }
  }

  var renderScale = 1;   /* 自适应渲染倍率：帧率不足时自动降到 0.7 / 0.55 */
  var lastCssW = 0, lastCssH = 0, lastDpr = 0, resizeQueued = false;
  /* 只在尺寸真的变了才改 canvas.width：赋值即使数值相同也会清空画布，是黑闪的根源 */
  function size() {
    if (!canvas) return;
    var ecoScale = document.documentElement.classList.contains('power-saver') ? 0.75 : 1;
    var dpr = Math.min(1, window.devicePixelRatio || 1) * renderScale * ecoScale;
    var cssW = window.innerWidth, cssH = window.innerHeight;
    var cw = Math.max(1, Math.floor(cssW * dpr));
    var ch = Math.max(1, Math.floor(cssH * dpr));
    if (cw === canvas.width && ch === canvas.height && cssW === lastCssW && cssH === lastCssH && dpr === lastDpr) return;
    lastCssW = cssW; lastCssH = cssH; lastDpr = dpr;
    canvas.width = cw;
    canvas.height = ch;
    canvas.style.width = cssW + 'px';
    canvas.style.height = cssH + 'px';
    if (viz && viz.resize) viz.resize();
  }
  /* 窗口拖动时合并到下一帧，避免连续重建画布 */
  function resize() {
    if (resizeQueued) return;
    resizeQueued = true;
    requestAnimationFrame(function () { resizeQueued = false; size(); });
  }
  function onKey(e) {
    if (!host) return;
    /* 1~5 直接切换方案 */
    if (e.key >= '1' && e.key <= '5') {
      var idx = Number(e.key) - 1;
      var btns = host.querySelectorAll('.viz-pick button');
      if (btns[idx]) { e.preventDefault(); btns[idx].click(); }
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      if (isRealFullscreen()) { exitRealFullscreen(); }
      close();
    }
  }
  function onFsChange() {
    /* 浏览器原生 Esc 退出全屏后，保持页面状态一致 */
    if (!document.fullscreenElement && host && fsRequested) close();
  }

  function close() {
    if (!host) return;
    var dying = host;
    cancelAnimationFrame(raf);
    raf = 0;
    clearTimeout(switchTimer);
    host.classList.remove('viz-switching');
    if (syncVizAudioEl && syncVizAudioFn) {
      try {
        syncVizAudioEl.removeEventListener('play', syncVizAudioFn);
        syncVizAudioEl.removeEventListener('pause', syncVizAudioFn);
        syncVizAudioEl.removeEventListener('seeked', syncVizAudioFn);
      } catch (e) {}
    }
    syncVizAudioEl = null;
    syncVizAudioFn = null;
    if (vizVisHandler) { document.removeEventListener('visibilitychange', vizVisHandler); vizVisHandler = null; }
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('fullscreenchange', onFsChange);
    exitRealFullscreen();
    window.removeEventListener('resize', resize);
    try { if (viz && viz.destroy) viz.destroy(); } catch (e) {}
    viz = null;
    canvas = null;
    host = null;
    /* 淡出 + 轻微放大，避免“啪”一下消失 */
    dying.classList.add('out');
    dying.style.pointerEvents = 'none';
    setTimeout(function () {
      try { dying.remove(); } catch (e) {}
      if (window.XY.Bg && XY.Bg.resumeVideo) XY.Bg.resumeVideo();
      document.documentElement.classList.remove('viz-open');
    }, 420);
  }

  window.XY = window.XY || {};
  XY.VizFull = { open: open, close: close, schemes: SCHEMES, isOpen: function () { return !!host; } };
})();
