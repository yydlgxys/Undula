/* Undula · 歌词可视化引擎（宿主 + 方案注册）
 * 方案插件接口：
 *   XY.Viz.register('id', function (env) {
 *     return {
 *       resize(w, h) {},
 *       draw(state, dt) {}      // state 见 docs/PLAN-v2.md 第 5 节；dt 秒
 *     }
 *   })
 * env = { ctx, canvas, w, h, dpr, bg:{type,src}, bgCanvas, hasBg, anim, reduceMotion }
 *
 * 宿主负责三件事：
 *   1) 音频能量做 attack / release 指数低通（帧率无关），所有方案只读 state.smooth / state.smoothSlow；
 *   2) 方案切换做交叉淡入（旧帧快照淡出 + 新方案淡入 + 轻微缩放），不再是硬切；
 *   3) 打开可视化时的入场缓动（淡入 + 极轻推近），退出交给外壳的 CSS 过渡。
 */
(function () {
  'use strict';
  var X = window.XY;
  var registry = {};

  /* ---------- 帧率无关的动效工具：全部方案共用，保证缓动手感一致 ---------- */
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  /* 指数趋近：lambda 越大越"硬"，与帧率无关（dt 秒） */
  function damp(cur, target, lambda, dt) { return target + (cur - target) * Math.exp(-lambda * dt); }
  /* 半隐式欧拉弹簧：s = { x, v }，k 刚度、c 阻尼；欠阻尼时自然带一点回弹 */
  function spring(s, target, k, c, dt) {
    var steps = dt > 0.034 ? 2 : 1;
    var h = dt / steps;
    for (var i = 0; i < steps; i++) {
      var f = -k * (s.x - target) - c * s.v;
      s.v += f * h;
      s.x += s.v * h;
    }
    return s.x;
  }
  function easeOutCubic(t) { t = clamp(t, 0, 1); var u = 1 - t; return 1 - u * u * u; }
  function easeOutQuint(t) { t = clamp(t, 0, 1); var u = 1 - t; return 1 - u * u * u * u * u; }
  function smoothstep(t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }
  /* 共用文字排版：
   * - 先按可用宽度反推字号（带边距），再逐字 measureText 累加宽度并留最小字距；
   * - 仍放不下时从尾部截断并以省略号收尾（不会出现字与字重叠）；
   * - scale 是极端窄屏下的兜底缩比，正常为 1。
   * chars: 字符串数组；opt: { maxW, size, minSize, gapRatio, font(size), truncate }
   * 返回 { items:[{s,x,w}], size, font, total, x0, scale, text }
   */
  function layoutText(ctx, chars, opt) {
    if (!chars || !chars.length) return null;
    var arr = chars.slice();
    var maxW = Math.max(24, opt.maxW);
    var minSize = opt.minSize || 18;
    var gapRatio = opt.gapRatio == null ? 0.08 : opt.gapRatio;
    var fontFn = opt.font;
    var size = opt.size;
    var widths = [], total = 0, gap = 0;
    var i;
    function measure(sz) {
      ctx.font = fontFn(sz);
      widths.length = 0;
      total = 0;
      for (i = 0; i < arr.length; i++) {
        var w = ctx.measureText(arr[i]).width;
        widths.push(w);
        total += w;
      }
      gap = sz * gapRatio;
      total += gap * (arr.length - 1);
      return total;
    }
    var t = measure(size);
    if (t > maxW) {
      size = Math.max(minSize, size * (maxW / t));
      t = measure(size);
    }
    if (t > maxW && opt.truncate !== false) {
      var guard = 0;
      while (t > maxW && arr.length > 3 && guard++ < 240) {
        arr.pop();
        arr[arr.length - 1] = '…';
        t = measure(size);
      }
    }
    var scale = t > maxW ? maxW / t : 1;
    var items = [];
    var x = -total / 2;
    for (i = 0; i < arr.length; i++) {
      var half = widths[i] / 2;
      items.push({ s: arr[i], x: x + half, w: widths[i] });
      x += widths[i] + gap;
    }
    return {
      items: items, size: size, font: fontFn(size), total: total,
      x0: -total / 2, scale: scale, text: arr.join('')
    };
  }

  var anim = {
    clamp: clamp, damp: damp, spring: spring,
    easeOutCubic: easeOutCubic, easeOutQuint: easeOutQuint, smoothstep: smoothstep,
    layoutText: layoutText
  };

  function register(id, factory) { registry[id] = factory; }
  function list() { return Object.keys(registry); }

  function loadImage(src) {
    return new Promise(function (resolve) {
      var img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = function () { resolve(img); };
      img.onerror = function () { resolve(null); };
      img.src = src;
    });
  }

  /* 各频段平滑参数：attack 快（跟得上鼓点）、release 慢（不来回抖） */
  var AUDIO_KEYS = ['rms', 'bass', 'mid', 'treble'];
  var AUDIO_ATTACK = [15, 14, 13, 13];
  var AUDIO_RELEASE = [5.2, 5.4, 6.0, 6.4];
  var ENTER_DUR = 0.72;
  var SWITCH_DUR = 0.52;

  function create(canvas, opts) {
    opts = opts || {};
    var ctx = canvas.getContext('2d', { alpha: false });
    /* 方案画在离屏场景上，再由引擎做辉光叠加（所有方案统一获得光效） */
    var sceneCanvas = document.createElement('canvas');
    var sceneCtx = sceneCanvas.getContext('2d', { alpha: false });
    /* 方案切换用：切走前把旧场景拍一张快照，新方案在它上面淡入 */
    var transCanvas = document.createElement('canvas');
    var transCtx = transCanvas.getContext('2d');
    /* 辉光用「降采样再放大」近似，几乎不花 GPU/CPU；不再每帧做全屏 blur */
    var bloomA = document.createElement('canvas');
    var bloomActx = bloomA.getContext('2d');
    var bloomB = document.createElement('canvas');
    var bloomBctx = bloomB.getContext('2d');
    var vignetteGrad = null;
    var fps = 60, frameEma = 16.7;
    var dpr = Math.min(1, window.devicePixelRatio || 1);
    var w = 0, h = 0;
    var schemeId = opts.scheme || 'shimmer';
    var inst = null, env = null;
    var bg = opts.bg || { type: 'none' };
    var bgImg = null, bgVideo = null;
    var bgCanvas = document.createElement('canvas');
    var bgCtx = bgCanvas.getContext('2d');
    var bgVersion = 0;   /* 背景变更计数：方案可据此缓存自己的背景底图 */
    /* 复用同一批对象：每帧不再新建（方案直接改 state.smooth 的值） */
    var smooth = { rms: 0, bass: 0, mid: 0, treble: 0 };
    var smoothSlow = { rms: 0, bass: 0, mid: 0, treble: 0 };
    var rawAudio = { rms: 0, bass: 0, mid: 0, treble: 0 };
    var bloomLevel = 0.3;
    var enterT = 0;
    var trans = { on: false, t: 0 };
    var reduceMotion = false;
    try {
      reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (e) { reduceMotion = false; }
    var last = 0, time = 0;
    var lastState = null, lastDt = 0.016;
    var destroyed = false;

    function size() {
      w = canvas.width; h = canvas.height;
      bgCanvas.width = w; bgCanvas.height = h;
      sceneCanvas.width = w; sceneCanvas.height = h;
      transCanvas.width = w; transCanvas.height = h;
      bloomA.width = Math.max(1, Math.round(w / 4)); bloomA.height = Math.max(1, Math.round(h / 4));
      bloomB.width = Math.max(1, Math.round(w / 8)); bloomB.height = Math.max(1, Math.round(h / 8));
      vignetteGrad = null;
      env = env || {};
      env.ctx = ctx; env.canvas = canvas; env.w = w; env.h = h; env.dpr = dpr;
      env.anim = anim; env.reduceMotion = reduceMotion;
      if (inst && inst.resize) inst.resize(w, h);
    }

    function setBackground(b) {
      bg = b || { type: 'none' };
      bgVersion++;
      if (bgImg) { bgImg = null; }
      if (bgVideo) { try { bgVideo.pause(); bgVideo.removeAttribute('src'); bgVideo.load(); } catch (e) {} bgVideo = null; }
      if (!bg.src || bg.type === 'none') return;
      if (bg.type === 'video') {
        var v = document.createElement('video');
        v.src = bg.src; v.muted = true; v.loop = true; v.autoplay = true; v.playsInline = true;
        v.onloadeddata = function () { var p = v.play(); if (p && p.catch) p.catch(function () {}); };
        bgVideo = v;
      } else {
        loadImage(bg.src).then(function (img) { if (!destroyed) { bgImg = img; bgVersion++; } });
      }
    }

    /* 可视化 MV 背景与歌曲音频同步：播放/暂停/跳转/倍速，统一 try/catch 不抛错 */
    var bgSyncAt = 0;
    var bgSeekAt = 0;
    function syncBackground(audioEl, force) {
      if (!bgVideo || !audioEl || bg.type !== 'video') return;
      var now = (window.performance && performance.now) ? performance.now() : Date.now();
      if (!force && now - bgSyncAt < 400) return;
      bgSyncAt = now;
      try {
        if (audioEl.paused) { if (!bgVideo.paused) bgVideo.pause(); return; }
        if (bgVideo.paused) { var pr = bgVideo.play(); if (pr && pr.catch) pr.catch(function () {}); }
        if (audioEl.playbackRate && Math.abs((bgVideo.playbackRate || 1) - audioEl.playbackRate) > 0.01) bgVideo.playbackRate = audioEl.playbackRate;
        if (bgVideo.readyState >= 1 && isFinite(bgVideo.duration) && bgVideo.duration > 0.5) {
          var target = audioEl.currentTime % bgVideo.duration;
          var ts = (window.performance && performance.now) ? performance.now() : Date.now();
          if (!bgVideo.seeking && Math.abs(bgVideo.currentTime - target) > 1.2 && ts - bgSeekAt > 5000) { bgVideo.currentTime = target; bgSeekAt = ts; }
        }
      } catch (err) {}
    }

    function pauseBackground() { try { if (bgVideo && !bgVideo.paused) bgVideo.pause(); } catch (e) {} }
    function resumeBackground() { try { if (bgVideo && bgVideo.paused) { var p = bgVideo.play(); if (p && p.catch) p.catch(function () {}); } } catch (e) {} }

    function drawBg() {
      bgCtx.clearRect(0, 0, w, h);
      var srcEl = bgVideo || bgImg;
      if (!srcEl) return false;
      var sw = srcEl.videoWidth || srcEl.naturalWidth || srcEl.width;
      var sh = srcEl.videoHeight || srcEl.naturalHeight || srcEl.height;
      if (!sw || !sh) return false;
      var scale = Math.max(w / sw, h / sh);
      var dw = sw * scale, dh = sh * scale;
      bgCtx.drawImage(srcEl, (w - dw) / 2, (h - dh) / 2, dw, dh);
      return true;
    }

    function mount() {
      var factory = registry[schemeId] || registry[list()[0]];
      if (!factory) { console.warn('[viz] no scheme registered:', schemeId); inst = null; return; }
      try {
        inst = factory({ ctx: sceneCtx, canvas: canvas, w: w, h: h, dpr: dpr, bg: bg, bgCanvas: bgCanvas,
          anim: anim, reduceMotion: reduceMotion,
          get hasBg() { return !!(bgImg || bgVideo); },
          get bgVersion() { return bgVersion; },
          get bgType() { return bg.type; } });
        if (inst && inst.resize) inst.resize(w, h);
      } catch (e) { console.error('[viz] scheme init failed', e); inst = null; }
    }

    function update(state) {
      if (destroyed) return;
      var now = performance.now();
      var raw = last ? (now - last) : 16.7;
      frameEma += (raw - frameEma) * 0.1;
      fps = 1000 / Math.max(1, frameEma);
      var dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
      last = now;
      time += dt;

      /* —— 音频：先取原始值，再分频段 attack / release 低通 —— */
      var a = state && state.audio;
      for (var ai = 0; ai < AUDIO_KEYS.length; ai++) {
        var key = AUDIO_KEYS[ai];
        var tv = a ? a[key] : 0;
        tv = Number(tv);
        if (!(tv >= 0)) tv = 0; else if (tv > 1) tv = 1;
        rawAudio[key] = tv;
        var cur = smooth[key];
        var lam = tv > cur ? AUDIO_ATTACK[ai] : AUDIO_RELEASE[ai];
        var nv = damp(cur, tv, lam, dt);
        smooth[key] = nv < 0 ? 0 : (nv > 1 ? 1 : nv);
        /* 更慢的一层：给呼吸 / 漂移这类大尺度动效用 */
        smoothSlow[key] = damp(smoothSlow[key], smooth[key], 3.0, dt);
      }
      bloomLevel = clamp(damp(bloomLevel, 0.28 + smooth.rms * 0.82, 5.0, dt), 0.12, 1);
      if (state) {
        state.smooth = smooth;
        state.smoothSlow = smoothSlow;
      }
      state = state || {};
      state.time = state.time == null ? time : state.time;
      state.reduceMotion = reduceMotion ? 1 : 0;

      lastState = state;
      lastDt = dt;
      render(state, dt);
      state.fps = fps;
    }

    function render(state, dt) {
      var has = drawBg();
      if (inst && inst.draw) {
        try { inst.draw(state, dt, has ? bgCanvas : null); } catch (e) { /* 单帧异常不打断播放 */ }
      }

      /* —— 入场缓动：淡入 + 极轻推近（reduced-motion 时直出） —— */
      if (enterT < 1) enterT = Math.min(1, enterT + dt / ENTER_DUR);
      var enterA = reduceMotion ? 1 : easeOutCubic(enterT);
      if (reduceMotion) enterT = 1;

      /* —— 方案切换交叉淡入：旧快照淡出，新方案在同一个画面上淡入 —— */
      var tk = 0;
      if (trans.on) {
        trans.t += dt;
        if (trans.t >= SWITCH_DUR) { trans.on = false; tk = 1; }
        else tk = smoothstep(trans.t / SWITCH_DUR);
      } else {
        tk = 1;
      }

      ctx.save();
      if (!reduceMotion && enterA < 1) {
        var ez = 1 + 0.035 * (1 - enterA);
        ctx.translate(w / 2, h / 2);
        ctx.scale(ez, ez);
        ctx.translate(-w / 2, -h / 2);
      }
      ctx.filter = 'none';
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;

      var oldA = trans.on ? enterA * (1 - tk) : 0;
      var newA = enterA * tk;
      /* 只有在淡入 / 交叉淡入时才需要铺黑底；稳定播放时场景画面本身就铺满整屏，省一次全屏填充 */
      if (newA < 0.999 || oldA > 0.001) {
        ctx.fillStyle = '#0b0b0d';
        ctx.fillRect(0, 0, w, h);
      }
      if (oldA > 0.002) {
        ctx.save();
        ctx.globalAlpha = oldA;
        var oz = 1 + 0.03 * tk;
        ctx.translate(w / 2, h / 2);
        ctx.scale(oz, oz);
        ctx.translate(-w / 2, -h / 2);
        ctx.drawImage(transCanvas, 0, 0);
        ctx.restore();
      }

      /* 光效：正常绘制 + 降采样辉光叠加 + 缓存的暗角 */
      ctx.globalAlpha = newA;
      ctx.drawImage(sceneCanvas, 0, 0);

      /* 辉光：两次降采样 + 一次全屏 lighter 叠加（固定流程，不随帧率开关，避免亮度闪烁） */
      bloomActx.globalCompositeOperation = 'copy';
      bloomActx.drawImage(sceneCanvas, 0, 0, bloomA.width, bloomA.height);
      bloomBctx.globalCompositeOperation = 'copy';
      bloomBctx.drawImage(bloomA, 0, 0, bloomB.width, bloomB.height);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = newA * bloomLevel;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(bloomB, 0, 0, w, h);
      ctx.restore();

      if (!vignetteGrad) {
        vignetteGrad = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.32, w / 2, h / 2, Math.max(w, h) * 0.78);
        vignetteGrad.addColorStop(0, 'rgba(0,0,0,0)');
        vignetteGrad.addColorStop(1, 'rgba(0,0,0,0.55)');
      }
      if (newA > 0.002) {
        ctx.save();
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = newA;
        ctx.fillStyle = vignetteGrad;
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
      }
      ctx.restore();
    }

    function resize() {
      dpr = Math.min(1.5, window.devicePixelRatio || 1);
      size();
      /* 尺寸变化会清空画布：立即按上一帧状态重画一次，避免黑闪 */
      if (lastState) { try { render(lastState, lastDt); } catch (e) {} }
    }
    function destroy() {
      destroyed = true;
      try { sceneCanvas.width = sceneCanvas.height = 0; transCanvas.width = transCanvas.height = 0; bgCanvas.width = bgCanvas.height = 0; bloomA.width = bloomA.height = 0; bloomB.width = bloomB.height = 0; canvas.width = canvas.height = 0; } catch (e) {}
      try { if (bgVideo) { bgVideo.pause(); bgVideo.removeAttribute('src'); bgVideo.load(); } } catch (e) {}
      bgVideo = null; bgImg = null; inst = null;
    }
    /* 切换方案：旧场景留一张快照做淡出，不硬切 */
    function setScheme(id) {
      if (!id || id === schemeId) return;
      if (inst && registry[schemeId]) {
        try {
          transCtx.globalCompositeOperation = 'copy';
          transCtx.drawImage(sceneCanvas, 0, 0);
          trans.on = true;
          trans.t = 0;
        } catch (e) { trans.on = false; }
      }
      schemeId = id;
      mount();
    }

    size();
    setBackground(bg);
    mount();

    return { update: update, resize: resize, destroy: destroy, setBackground: setBackground,
      setScheme: setScheme, syncBackground: syncBackground, pauseBackground: pauseBackground, resumeBackground: resumeBackground, get scheme() { return schemeId; }, canvas: canvas };
  }

  window.XY = window.XY || {};
  XY.Viz = { create: create, register: register, list: list, schemes: function () { return Object.keys(registry); }, anim: anim };
})();
