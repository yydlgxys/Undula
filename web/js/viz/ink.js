/* 方案 5 · Ink 墨韵：去饱和纸面 + 墨点晕染(multiply) + 留白（纸纹预烘焙，无逐帧 filter / shadowBlur） */
(function () {
  'use strict';
  var X = window.XY;
  if (!X || !X.Viz) return;
  var TAU = Math.PI * 2;

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function rand(a, b) { return a + Math.random() * (b - a); }
  var A = X.Viz.anim || {
    clamp: clamp,
    damp: function (c, t, l, dt) { return t + (c - t) * Math.exp(-l * dt); },
    spring: function (s, t, k, c, dt) { var f = -k * (s.x - t) - c * s.v; s.v += f * dt; s.x += s.v * dt; return s.x; },
    easeOutCubic: function (t) { t = t < 0 ? 0 : (t > 1 ? 1 : t); var u = 1 - t; return 1 - u * u * u; },
    smoothstep: function (t) { t = t < 0 ? 0 : (t > 1 ? 1 : t); return t * t * (3 - 2 * t); }
  };

  function makeBlot() {
    var c = document.createElement('canvas');
    c.width = 160; c.height = 160;
    var g = c.getContext('2d');
    var cx = 80, cy = 80;
    for (var i = 0; i < 24; i++) {
      var ang = Math.random() * TAU;
      var dist = Math.pow(Math.random(), 1.6) * 50;
      var r = 5 + Math.random() * 17;
      var x = cx + Math.cos(ang) * dist;
      var y = cy + Math.sin(ang) * dist;
      var rg = g.createRadialGradient(x, y, 0, x, y, r);
      rg.addColorStop(0, 'rgba(26,21,17,0.38)');
      rg.addColorStop(0.62, 'rgba(26,21,17,0.19)');
      rg.addColorStop(1, 'rgba(26,21,17,0)');
      g.fillStyle = rg;
      g.beginPath();
      g.arc(x, y, r, 0, TAU);
      g.fill();
    }
    var core = g.createRadialGradient(cx, cy, 0, cx, cy, 24);
    core.addColorStop(0, 'rgba(18,14,11,0.88)');
    core.addColorStop(0.62, 'rgba(18,14,11,0.34)');
    core.addColorStop(1, 'rgba(18,14,11,0)');
    g.fillStyle = core;
    g.fillRect(0, 0, 160, 160);
    return c;
  }

  X.Viz.register('ink', function (env) {
    var ctx = env.ctx;
    var W = env.w || 1, H = env.h || 1;
    var reduce = env.reduceMotion ? 1 : 0;
    var t = 0;
    var lineS = { x: 1, v: 0 };
    var PREV_DUR = 0.20;        /* 旧句退场：快速上移缩小淡出，避免与新句叠字 */
    var lineAge = 1;            /* 当前句入场计时：延迟一小段再淡入 */
    var acts = [], flash = [], seen = [];
    var haloSpec = null, wetSprite = null, lowInkGrad = null;
    var grain = document.createElement('canvas');
    var grainCtx = grain.getContext('2d');
    var blot = makeBlot();
    var bgLow = document.createElement('canvas');
    var bgLowCtx = bgLow.getContext('2d');
    var paperOverlay = document.createElement('canvas');
    var paperCtx = paperOverlay.getContext('2d');
    /* 有背景图时：把「1/6 柔化底 + 预烘焙纸面覆膜」合成一张缓存，逐帧只贴一次图 */
    var bgPaper = document.createElement('canvas');
    var bgPaperCtx = bgPaper.getContext('2d');
    var bgPaperReady = false, bgVerSeen = -1;
    var drops = [];
    var floaters = [];
    var spawned = [];
    var lastLineKey = '', lastActive = -2, lastSeg = -1;
    var lastL = null, lastHasChar = false, lastText = '', lastProg = 0;
    var prevLine = null, prevAge = 0;
    var prevBass = 0;
    var grainBuilt = false, grainW = 0, grainH = 0;
    var baseGrad = null, vignetteGrad = null, wetGrads = null;

    function inkFont(size, weight) {
      return (weight || '600 ') + size + 'px "STKaiti","KaiTi","Songti SC","SimSun","Noto Serif SC",serif';
    }

    function buildGrain() {
      grain.width = Math.max(2, W);
      grain.height = Math.max(2, H);
      grainCtx = grain.getContext('2d');
      grainCtx.clearRect(0, 0, W, H);
      var n = Math.min(7000, Math.round(W * H / 320));
      for (var i = 0; i < n; i++) {
        var a = rand(0.025, 0.105);
        grainCtx.fillStyle = 'rgba(74,62,48,' + a.toFixed(3) + ')';
        grainCtx.fillRect(Math.random() * W, Math.random() * H, rand(0.6, 2.2), rand(0.6, 2.2));
      }
      grainCtx.strokeStyle = 'rgba(90,76,58,0.07)';
      grainCtx.lineWidth = 1;
      for (var j = 0; j < 240; j++) {
        var x = Math.random() * W, y = Math.random() * H;
        grainCtx.beginPath();
        grainCtx.moveTo(x, y);
        grainCtx.quadraticCurveTo(x + rand(-18, 18), y + rand(-18, 18), x + rand(-34, 34), y + rand(-34, 34));
        grainCtx.stroke();
      }
      for (var k = 0; k < 8; k++) {
        var bx = Math.random() * W, by = Math.random() * H, br = rand(80, 260);
        var rg = grainCtx.createRadialGradient(bx, by, 0, bx, by, br);
        rg.addColorStop(0, 'rgba(96,82,64,0.045)');
        rg.addColorStop(1, 'rgba(96,82,64,0)');
        grainCtx.fillStyle = rg;
        grainCtx.fillRect(bx - br, by - br, br * 2, br * 2);
      }
      grainBuilt = true;
      grainW = W;
      grainH = H;
    }

    /* 预烘焙“纸面覆膜”：暖色纸浆 + 纸纹，逐帧只贴一次图 */
    function buildPaperOverlay() {
      paperOverlay.width = Math.max(2, W);
      paperOverlay.height = Math.max(2, H);
      paperCtx = paperOverlay.getContext('2d');
      paperCtx.clearRect(0, 0, W, H);
      var wash = paperCtx.createLinearGradient(0, 0, W, H);
      wash.addColorStop(0, 'rgba(170,161,143,0.88)');
      wash.addColorStop(0.45, 'rgba(172,163,145,0.85)');
      wash.addColorStop(1, 'rgba(158,148,129,0.90)');
      paperCtx.fillStyle = wash;
      paperCtx.fillRect(0, 0, W, H);
      paperCtx.globalCompositeOperation = 'multiply';
      paperCtx.globalAlpha = 0.9;
      paperCtx.drawImage(grain, 0, 0);
      paperCtx.globalAlpha = 1;
      paperCtx.globalCompositeOperation = 'source-over';
    }

    function buildGradients() {
      baseGrad = ctx.createLinearGradient(0, 0, W, H);
      baseGrad.addColorStop(0, 'rgba(172,163,145,1)');
      baseGrad.addColorStop(0.5, 'rgba(164,154,136,1)');
      baseGrad.addColorStop(1, 'rgba(150,139,119,1)');
      vignetteGrad = ctx.createRadialGradient(W / 2, H * 0.48, Math.min(W, H) * 0.30, W / 2, H * 0.48, Math.max(W, H) * 0.82);
      vignetteGrad.addColorStop(0, 'rgba(255,255,255,1)');
      vignetteGrad.addColorStop(0.72, 'rgba(232,222,203,1)');
      vignetteGrad.addColorStop(1, 'rgba(150,132,106,1)');
      bgLow.width = Math.max(2, Math.ceil(W / 6));
      bgLow.height = Math.max(2, Math.ceil(H / 6));
      bgLowCtx = bgLow.getContext('2d');
      lowInkGrad = ctx.createLinearGradient(0, H * 0.72, 0, H);
      lowInkGrad.addColorStop(0, 'rgba(48,40,30,0)');
      lowInkGrad.addColorStop(1, 'rgba(48,40,30,0.16)');
      haloSpec = makeHalo();
      wetSprite = makeWet();
    }

    /* 留白光晕：预渲染，替代逐字 createRadialGradient */
    function makeHalo() {
      var n = 192;
      var c = document.createElement('canvas');
      c.width = n; c.height = n;
      var g = c.getContext('2d');
      var rg = g.createRadialGradient(n / 2, n / 2, n * 0.06, n / 2, n / 2, n * 0.5);
      rg.addColorStop(0, 'rgba(250,246,236,1)');
      rg.addColorStop(0.55, 'rgba(249,244,233,0.60)');
      rg.addColorStop(1, 'rgba(248,242,230,0)');
      g.fillStyle = rg;
      g.fillRect(0, 0, n, n);
      return c;
    }

    /* 湿墨底：预渲染一张柔边墨团，逐帧只改位置和透明度 */
    function makeWet() {
      var n = 192;
      var c = document.createElement('canvas');
      c.width = n; c.height = n;
      var g = c.getContext('2d');
      var rg = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
      rg.addColorStop(0, 'rgba(64,54,42,1)');
      rg.addColorStop(0.7, 'rgba(64,54,42,0.36)');
      rg.addColorStop(1, 'rgba(64,54,42,0)');
      g.fillStyle = rg;
      g.fillRect(0, 0, n, n);
      return c;
    }

    function seed(nw, nh) {
      W = nw; H = nh;
      if (!grainBuilt || grainW !== W || grainH !== H) buildGrain();
      buildPaperOverlay();
      buildGradients();
      bgPaperReady = false;
      bgVerSeen = -1;
      drops = [];
      spawned = [];
      floaters = [];
      for (var m = 0; m < 40; m++) {
        floaters.push({ x: Math.random() * W, y: Math.random() * H, r: rand(0.6, 2.6), vx: rand(-8, 8), vy: rand(-6, 6), ph: rand(0, TAU), a: rand(0.08, 0.28) });
      }
      t = 0;
    }

    /* 逐字进度：优先用 state.glyphs（字级）；旧数据回退到 line.words；普通歌词按 lineProgress 均分 */
    function buildChars(state) {
      var list = [];
      var glyphs = state.glyphs;
      if (state.hasChars && glyphs && glyphs.length) {
        for (var g = 0; g < glyphs.length; g++) {
          var gl = glyphs[g];
          var gp = gl.p != null ? gl.p : ((state.chars && state.chars[g]) || 0);
          list.push({ s: gl.c || '', p: clamp(gp, 0, 1) });
        }
        return list;
      }
      var text = state.text || '';
      if (!text) return list;
      var words = state.line && state.line.words;
      var isChar = !!(state.hasChars && state.chars && state.chars.length && words && words.length === state.chars.length);
      var arr = [];
      if (isChar) { for (var j = 0; j < words.length; j++) arr.push(words[j].s || ''); }
      else { var plain = Array.from(text); for (var k = 0; k < plain.length; k++) arr.push(plain[k]); }
      var prog = state.lineProgress || 0;
      var n = arr.length || 1;
      for (var i = 0; i < arr.length; i++) list.push({ s: arr[i], p: isChar ? (state.chars[i] || 0) : clamp(prog * n - i, 0, 1) });
      return list;
    }

    /* 共用排版：字号按可用宽度反推 + 最小字距，长句缩字号 / 截断，绝不字挤字 */
    function layoutLine(state, ease) {
      var list = buildChars(state);
      if (!list.length) return null;
      var hasChar = !!(state.hasChars && state.text);
      var size = Math.min(clamp(W / 15, 40, 150), H * 0.22);
      var chars = [];
      for (var c = 0; c < list.length; c++) chars.push(list[c].s);
      var res = A.layoutText(ctx, chars, {
        maxW: W * 0.70,
        size: size,
        minSize: 16,
        gapRatio: hasChar ? 0.12 : 0,
        font: function (s) { return inkFont(s); }
      });
      if (!res) return null;
      var items = [];
      var x0 = W / 2 - res.total * res.scale / 2;
      var x = x0;
      var gapUnit = res.size * 0.12 * res.scale;
      for (var j = 0; j < res.items.length; j++) {
        var cw = res.items[j].w * res.scale;
        items.push({ s: res.items[j].s, p: list[j] ? list[j].p : 0, x: x + cw / 2, w: cw, left: x, i: j });
        x += cw + (hasChar ? gapUnit : 0);
      }
      return {
        items: items, font: res.font, size: res.size, scale: res.scale, text: res.text,
        total: res.total * res.scale, x0: x0, y: H * 0.5,
        alpha: clamp(0.55 + 0.45 * ease, 0, 1)
      };
    }

    /* 纸面底：无 bg 用渐变底，有 bg 用 1/6 柔化底 + 预烘焙覆膜；没有任何 filter */
    function drawPaper(src, bass) {
      if (src) {
        var isVideo = env.bgType === 'video';
        if (isVideo || !bgPaperReady || bgVerSeen !== env.bgVersion ||
            bgPaper.width !== Math.max(2, W) || bgPaper.height !== Math.max(2, H)) {
          bgLowCtx.globalCompositeOperation = 'copy';
          bgLowCtx.drawImage(src, 0, 0, bgLow.width, bgLow.height);
          bgPaper.width = Math.max(2, W);
          bgPaper.height = Math.max(2, H);
          bgPaperCtx.clearRect(0, 0, W, H);
          bgPaperCtx.drawImage(bgLow, 0, 0, W, H);
          bgPaperCtx.drawImage(paperOverlay, 0, 0);
          bgPaperReady = true;
          bgVerSeen = env.bgVersion;
        }
        var z = 1.03 + bass * 0.015;
        ctx.drawImage(bgPaper, -(W * (z - 1)) / 2, -(H * (z - 1)) / 2, W * z, H * z);
      } else {
        ctx.fillStyle = baseGrad;
        ctx.fillRect(0, 0, W, H);
        ctx.save();
        ctx.globalCompositeOperation = 'multiply';
        ctx.globalAlpha = 0.9;
        ctx.drawImage(grain, 0, 0);
        ctx.restore();
      }

      /* 慢漂移的湿墨底（multiply 淡墨，3 块小区域）：预渲染墨团，逐帧只改位置 / 透明度 */
      ctx.save();
      ctx.globalCompositeOperation = 'multiply';
      for (var i = 0; i < 3; i++) {
        var ph = t * (0.05 + i * 0.016) + i * 1.7;
        var x = W * (0.2 + 0.6 * (0.5 + 0.5 * Math.sin(ph)));
        var y = H * (0.2 + 0.6 * (0.5 + 0.5 * Math.cos(ph * 1.3)));
        var r = Math.min(W, H) * (0.18 + i * 0.05);
        ctx.globalAlpha = 0.07 + bass * 0.03 + i * 0.004;
        ctx.drawImage(wetSprite, x - r, y - r, r * 2, r * 2);
      }
      ctx.globalAlpha = 1;
      /* 底部积墨 */
      ctx.fillStyle = lowInkGrad;
      ctx.fillRect(0, H * 0.72, W, H * 0.28);
      ctx.restore();
    }

    function addDrop(x, y, r, life, alpha, rot) {
      if (drops.length > 110) drops.shift();
      drops.push({ x: x, y: y, r0: r * 0.35, r: r, life: 0, max: life || rand(1.6, 3.4), a: alpha == null ? 0.5 : alpha, rot: rot == null ? rand(0, TAU) : rot });
    }

    function spawnForChar(x, y, w) {
      /* 墨点落在字的下缘，向四周洇开，不糊住字面 */
      addDrop(x + rand(-w * 0.15, w * 0.15), y + w * rand(0.28, 0.52), w * rand(0.26, 0.44), rand(1.7, 3.2), 0.52, rand(0, TAU));
      addDrop(x + rand(-w * 0.6, w * 0.6), y + w * rand(0.12, 0.85), w * rand(0.12, 0.24), rand(1.3, 2.8), 0.34, rand(0, TAU));
      if (Math.random() < 0.7) addDrop(x + rand(-w, w), y + rand(w * 0.1, w * 0.9), w * rand(0.07, 0.15), rand(1.1, 2.2), 0.24, rand(0, TAU));
    }

    function updateDrops(dt) {
      for (var i = drops.length - 1; i >= 0; i--) {
        var d = drops[i];
        d.life += dt;
        if (d.life >= d.max) drops.splice(i, 1);
      }
    }

    function drawDrops() {
      ctx.save();
      ctx.globalCompositeOperation = 'multiply';
      for (var i = 0; i < drops.length; i++) {
        var d = drops[i];
        var k = d.life / d.max;
        var grow = d.r * (0.5 + Math.pow(k, 0.55) * 0.85);
        /* 墨点先淡入再晕开：避免墨团凭空"跳"出来造成亮度跳变 */
        var fadeIn = Math.min(1, d.life / 0.12);
        var a = d.a * fadeIn * (1 - k) * (1 - k * 0.30) * 2.9;
        if (a < 0.01) continue;
        ctx.globalAlpha = Math.min(0.9, a);
        ctx.save();
        ctx.translate(d.x, d.y);
        ctx.rotate(d.rot + k * 0.25);
        ctx.drawImage(blot, -grow, -grow, grow * 2, grow * 2);
        ctx.globalAlpha = Math.min(0.6, a * 0.9);
        ctx.drawImage(blot, -grow * 0.42, -grow * 0.42, grow * 0.84, grow * 0.84);
        ctx.restore();
      }
      ctx.restore();
    }

    function drawFloaters(dt) {
      ctx.save();
      ctx.globalCompositeOperation = 'multiply';
      for (var i = 0; i < floaters.length; i++) {
        var f = floaters[i];
        f.x += (f.vx + Math.sin(t * 0.4 + f.ph) * 4) * dt;
        f.y += (f.vy + Math.cos(t * 0.3 + f.ph) * 3) * dt;
        if (f.x < -10) f.x = W + 10;
        if (f.x > W + 10) f.x = -10;
        if (f.y < -10) f.y = H + 10;
        if (f.y > H + 10) f.y = -10;
        ctx.fillStyle = 'rgba(52,44,34,' + f.a + ')';
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    }

    function halo(x, y, size, strength) {
      var r = size * 1.22;
      ctx.globalAlpha = strength;
      ctx.drawImage(haloSpec, x - r, y - r, r * 2, r * 2);
      ctx.globalAlpha = 1;
    }

    /* 字级动势平滑：正在唱 / 刚点亮 / 已点亮都走指数趋近，消除 boolean 跳变 */
    function prepActs(Lx, dt) {
      var n = Lx.items.length;
      for (var i = acts.length; i < n; i++) { acts[i] = 0; flash[i] = 0; seen[i] = 0; }
      acts.length = n; flash.length = n; seen.length = n;
      for (var j = 0; j < n; j++) {
        var p = Lx.items[j].p;
        var target = (p > 0 && p < 1) ? 1 : 0;
        if (p > 0 && !seen[j]) { seen[j] = 1; if (p < 0.999) flash[j] = 1; }
        if (p <= 0) seen[j] = 0;
        acts[j] = A.damp(acts[j], target, target > acts[j] ? 10 : 4.6, dt);
        flash[j] = A.damp(flash[j], 0, 6.0, dt);
      }
    }

    function motion(p, i, ghost) {
      if (ghost) return { active: 0, justLit: 0, pop: 1, lift: (1 - p) * 18, tilt: 0 };
      var a = acts[i] || 0;
      var fl = flash[i] || 0;
      return {
        active: a,
        justLit: fl,
        pop: 1 + 0.10 * a * (1 + 0.16 * Math.sin(t * 10 + i) * (1 - reduce * 0.6)),
        lift: (1 - p) * 18 * (1 - a) + (-6 - 8 * Math.abs(Math.sin(t * 9))) * a * (1 - reduce * 0.7),
        tilt: reduce ? 0 : Math.sin(t * 6 + i) * 0.05 * a
      };
    }

    function drawInkChar(it, y, alpha, size, lit, active, m, sc) {
      ctx.save();
      ctx.translate(it.x, y + m.lift);
      ctx.rotate(m.tilt);
      sc = sc == null ? 1 : sc;
      ctx.scale(sc * m.pop, sc * m.pop);
      ctx.globalAlpha = alpha;
      var ink = 'rgba(26,21,17,' + (0.36 + 0.62 * lit) + ')';
      ctx.fillStyle = 'rgba(40,34,27,' + (0.10 + 0.12 * lit) + ')';
      ctx.fillText(it.s, 1.6 - lit * 0.8, -1.1);
      ctx.fillStyle = ink;
      ctx.fillText(it.s, 0, 0);
      ctx.restore();
    }

    function drawText(state, L, hasChar, alphaMul, ghost) {
      var prog = state.lineProgress || 0;
      var y = L.y;
      var size = L.size;
      var A = L.alpha * (alphaMul == null ? 1 : alphaMul);
      ctx.save();
      ctx.font = L.font;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      if (!hasChar) {
        /* 普通歌词：先铺淡墨，再按进度以书写方式压上浓墨 */
        ctx.globalAlpha = 0.20 * A;
        ctx.fillStyle = 'rgba(44,37,29,0.9)';
        ctx.fillText(L.text || '', W / 2, y);
        ctx.globalAlpha = 1;
        var sx = L.x0 + L.total * prog;
        ctx.save();
        ctx.globalAlpha = 0.3 * A;
        var hg = ctx.createLinearGradient(sx - size * 0.9, 0, sx + size * 0.9, 0);
        hg.addColorStop(0, 'rgba(248,242,230,0)');
        hg.addColorStop(0.5, 'rgba(250,246,237,0.40)');
        hg.addColorStop(1, 'rgba(248,242,230,0)');
        ctx.fillStyle = hg;
        ctx.fillRect(sx - size * 0.9, y - size * 1.2, size * 1.8, size * 2.4);
        ctx.restore();
        ctx.save();
        ctx.beginPath();
        ctx.rect(L.x0 - size, y - size, Math.min(L.total + size, sx - L.x0 + size), size * 2);
        ctx.clip();
        ctx.globalAlpha = A;
        ctx.fillStyle = 'rgba(26,21,17,0.94)';
        ctx.fillText(L.text || '', W / 2, y + Math.sin(t * 1.1) * 0.8);
        ctx.restore();
        /* 笔锋 */
        ctx.save();
        ctx.globalCompositeOperation = 'multiply';
        ctx.globalAlpha = 0.5 * A;
        ctx.fillStyle = 'rgba(52,44,33,0.85)';
        ctx.beginPath();
        ctx.ellipse(sx, y, size * 0.085, size * 0.72, 0, 0, TAU);
        ctx.fill();
        ctx.globalAlpha = 0.22 * A;
        ctx.beginPath();
        ctx.ellipse(sx - size * 0.10, y + size * 0.1, size * 0.03, size * 0.5, 0.2, 0, TAU);
        ctx.fill();
        ctx.restore();
      } else {
        /* 逐字歌词：只画逐字，不整行 fillText */
        for (var i = 0; i < L.items.length; i++) {
          var it = L.items[i];
          var lit = it.p;
          var m = motion(lit, i, ghost);
          var sc = L.scale == null ? 1 : L.scale;
          var hs = size * sc;
          if (m.active > 0.02) {
            ctx.save();
            ctx.globalAlpha = A;
            halo(it.x, y + m.lift, hs, 0.62 * m.active);
            ctx.restore();
          }
          /* 刚点亮：留白更亮（平滑衰减） */
          if (m.justLit > 0.02) {
            ctx.save();
            ctx.globalAlpha = A;
            halo(it.x, y + m.lift, hs, 0.75 * m.justLit);
            ctx.restore();
          }
          drawInkChar(it, y, A, size, lit, m.active, m, sc);
          if (m.justLit > 0.02) {
            ctx.save();
            ctx.globalAlpha = m.justLit * 0.55 * A;
            ctx.fillStyle = 'rgba(255,252,245,0.95)';
            ctx.translate(it.x, y + m.lift);
            ctx.rotate(m.tilt);
            ctx.scale(sc * m.pop, sc * m.pop);
            ctx.fillText(it.s, 0, 0);
            ctx.restore();
          }
          if (m.active > 0.02) {
            ctx.save();
            ctx.globalAlpha = 0.55 * m.active * A;
            ctx.fillStyle = 'rgba(52,43,32,0.9)';
            var dx = it.x + Math.sin(t * 2.3 + i) * it.w * 0.35;
            var dy = y + m.lift + hs * 0.55 + ((t * 22) % (hs * 0.5));
            ctx.beginPath();
            ctx.arc(dx, dy, Math.max(1.2, it.w * 0.05), 0, TAU);
            ctx.fill();
            ctx.restore();
          }
        }
      }
      ctx.restore();
    }

    /* 右上角水印：与主题同色的 ∞ 符号，轻呼吸，不再使用红色印章 */
    function drawSeal() {
      var size = clamp(W * 0.030, 26, 48);
      var x = W - size * 1.9, y = size * 1.9;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(-0.03 + Math.sin(t * 0.3) * 0.006);
      ctx.globalAlpha = 0.16 + (0.5 + 0.5 * Math.sin(t * 0.55)) * 0.05;
      ctx.fillStyle = 'rgba(56,47,36,1)';
      ctx.font = inkFont(size, '400 ');
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('∞', 0, 0);
      ctx.restore();
    }


    function drawVignette() {
      ctx.save();
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = vignetteGrad;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }

    function drawTranslation(state, L, dy) {
      if (!state.translation) return;
      var size = Math.max(14, W / 95);
      ctx.save();
      ctx.font = '400 ' + size + 'px -apple-system,"PingFang SC","Segoe UI",sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.globalAlpha = (L ? L.alpha : 1) * 0.72;
      ctx.fillStyle = 'rgba(74,63,49,0.9)';
      ctx.fillText(state.translation, W / 2, (L ? H * 0.5 + L.size * 1.10 : H * 0.5 + 40) + (dy || 0));
      ctx.restore();
    }

    function drawNext(state) {
      if (!state.next || !state.next.s) return;
      ctx.save();
      ctx.font = '400 ' + Math.max(14, W / 105) + 'px "STKaiti","KaiTi","Songti SC","SimSun",serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(66,56,43,0.25)';
      ctx.fillText(state.next.s, W / 2, H * 0.84);
      ctx.restore();
    }

    function draw(state, dt, bgSrc) {
      dt = Math.min(dt || 0.016, 0.05);
      t += dt;
      lineAge += dt;
      var sm = state.smooth || {};
      var bass = sm.bass || 0;

      var lineKey = (state.index | 0) + '|' + (state.text || '');
      if (lineKey !== lastLineKey) {
        if (lastL) prevLine = { L: lastL, hasChar: lastHasChar, text: lastText, prog: lastProg };
        prevAge = 0;
        lastLineKey = lineKey;
        lineS.x = 1; lineS.v = 0;
        lineAge = 0;
        /* 换行时清空上一句的字级平滑值，避免旧句残余的光晕/放大带到新句上 */
        acts.length = 0; flash.length = 0; seen.length = 0;
        lastActive = -2;
        lastSeg = -1;
        spawned = [];
        addDrop(W / 2, H * 0.5 + Math.min(W, H) * 0.06, Math.min(W, H) * 0.10, 3.4, 0.24, rand(0, TAU));
        addDrop(W / 2 + rand(-W * 0.18, W * 0.18), H * 0.5 + rand(H * 0.02, H * 0.10), Math.min(W, H) * 0.06, 2.8, 0.22, rand(0, TAU));
      }
      /* 换行进场用弹簧：先上移 + 轻缩，再带一点回弹落到位 */
      A.spring(lineS, 0, 170, 17, dt);
      var ease = 1 - lineS.x;
      if (prevLine) {
        prevAge += dt;
        if (prevAge > PREV_DUR) prevLine = null;
      }
      var breatheY = Math.sin(t * 0.52) * H * 0.004 * (1 - reduce * 0.8);
      var breatheS = Math.sin(t * 0.42) * 0.004 * (1 - reduce * 0.8);
      var lineScale = 0.93 + 0.07 * ease + breatheS;
      var lineDy = (1 - ease) * 52 + breatheY;
      /* 新句延迟 75ms 再淡入（淡入 160ms），与旧句退场错开 */
      var lineAlpha = A.smoothstep(A.clamp((lineAge - 0.075) / 0.16, 0, 1));
      var L = layoutLine(state, ease);
      if (L) prepActs(L, dt);
      var hasChar = !!(state.hasChars && ((state.glyphs && state.glyphs.length) || (state.chars && state.chars.length)));

      if (L) {
        if (hasChar) {
          for (var i = 0; i < L.items.length; i++) {
            var it = L.items[i];
            if (it.p > 0.30 && !spawned[i]) { spawned[i] = 1; spawnForChar(it.x, L.y, it.w); }
          }
          var ai = (state.activeGlyph != null && state.activeGlyph >= 0) ? state.activeGlyph : state.activeChar;
          if (ai >= 0 && L.items[ai] && ai !== lastActive) {
            lastActive = ai;
            addDrop(L.items[ai].x, L.y, L.items[ai].w * 0.8, 2.4, 0.42, rand(0, TAU));
          }
        } else {
          var seg = Math.floor((state.lineProgress || 0) * 12);
          if (seg !== lastSeg) {
            lastSeg = seg;
            spawnForChar(L.x0 + L.total * clamp(seg / 12, 0, 1), L.y + rand(-L.size * 0.15, L.size * 0.15), L.size * 0.8);
          }
        }
      }
      if (bass - prevBass > 0.10) addDrop(rand(W * 0.2, W * 0.8), rand(H * 0.2, H * 0.8), Math.min(W, H) * rand(0.03, 0.07), 2.6, 0.20, rand(0, TAU));
      prevBass = bass;
      updateDrops(dt);

      drawPaper(bgSrc, bass);
      drawDrops();
      /* 出场：旧句上移缩小淡出；入场：新句位移 + 过冲缩放（透明度保底，不闪黑） */
      if (prevLine && prevLine.L) {
        var pe = A.smoothstep(prevAge / PREV_DUR);
        ctx.save();
        ctx.translate(W / 2, prevLine.L.y);
        ctx.scale(1 - 0.08 * pe, 1 - 0.08 * pe);
        ctx.translate(-W / 2, -prevLine.L.y - (16 + 30 * pe));
        drawText({ text: prevLine.text, lineProgress: prevLine.prog }, prevLine.L, prevLine.hasChar, 0.24 * (1 - pe), true);
        ctx.restore();
      }
      if (L) {
        ctx.save();
        ctx.translate(W / 2, L.y);
        ctx.scale(lineScale, lineScale);
        ctx.translate(-W / 2, -L.y + lineDy);
        drawText(state, L, hasChar, lineAlpha);
        ctx.restore();
      }
      drawFloaters(dt);
      drawVignette();
      drawSeal();
      drawTranslation(state, L, lineDy);
      drawNext(state);
      lastL = L;
      lastHasChar = hasChar;
      lastText = state.text || '';
      lastProg = state.lineProgress || 0;
    }

    function resize(nw, nh) { seed(nw, nh); }

    seed(env.w, env.h);
    return { resize: resize, draw: draw };
  });
})();
