/* 方案 2 · Ripple 涟漪：多层背景缩放波纹 + 字位涟漪 + 逐字点亮（渐变预计算，无全屏 filter） */
(function () {
  'use strict';
  var X = window.XY;
  if (!X || !X.Viz) return;
  var TAU = Math.PI * 2;
  var A = X.Viz.anim || {
    clamp: function (v, a, b) { return v < a ? a : (v > b ? b : v); },
    damp: function (c, t, l, dt) { return t + (c - t) * Math.exp(-l * dt); },
    spring: function (s, t, k, c, dt) { var f = -k * (s.x - t) - c * s.v; s.v += f * dt; s.x += s.v * dt; return s.x; },
    easeOutCubic: function (t) { t = t < 0 ? 0 : (t > 1 ? 1 : t); var u = 1 - t; return 1 - u * u * u; },
    smoothstep: function (t) { t = t < 0 ? 0 : (t > 1 ? 1 : t); return t * t * (3 - 2 * t); }
  };

  function rgba(c, a) { return 'rgba(' + (c[0] | 0) + ',' + (c[1] | 0) + ',' + (c[2] | 0) + ',' + a + ')'; }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function rand(a, b) { return a + Math.random() * (b - a); }

  X.Viz.register('ripple', function (env) {
    var ctx = env.ctx;
    var W = env.w || 1, H = env.h || 1;
    var reduce = env.reduceMotion ? 1 : 0;
    var t = 0;
    var lineS = { x: 1, v: 0 };          /* 换行进场弹簧：1 → 0（带回弹） */
    var PREV_DUR = 0.20;        /* 旧句退场：快速上移缩小淡出，避免与新句叠字 */
    var lineAge = 1;            /* 当前句入场计时：延迟一小段再淡入 */
    var acts = [], flash = [], seen = []; /* 字级动势平滑值 */
    var ringSpr = null, sweepSpr = null, sweepKey = '';
    var rings = [], drops = [];
    var pal = [[96, 200, 255], [64, 140, 230], [150, 235, 255], [70, 255, 220]];
    var palTried = 0;
    var lastLineKey = '', lastActive = -2, lastSeg = -1;
    var lastL = null, lastHasChar = false, lastText = '', lastProg = 0;
    var prevLine = null, prevAge = 0;
    var ambientTimer = 0, activeTimer = 0, prevBass = 0;
    var glowCache = {};
    var fxRingCache = {};
    /* 复用渐变（resize 时重建） */
    var shadeGrad = null, glowGrad = null, vignetteGrad = null, causticGrad = null;
    /* 1/4 柔化背景 */
    var bgLow = document.createElement('canvas');
    var bgLowCtx = bgLow.getContext('2d');

    function fontFor(size) { return '600 ' + size + 'px -apple-system,"PingFang SC","Segoe UI",sans-serif'; }

    function glowSprite(ch, size, font, color) {
      var key = ch + '|' + size + '|' + color;
      var s = glowCache[key];
      if (s) return s;
      var pad = Math.ceil(size * 0.45);
      var c = document.createElement('canvas');
      c.width = Math.ceil(size + pad * 2);
      c.height = Math.ceil(size + pad * 2);
      var g = c.getContext('2d');
      g.font = font;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.shadowColor = color;
      g.shadowBlur = size * 0.55;
      g.fillStyle = 'rgba(255,255,255,0.55)';
      g.fillText(ch, c.width / 2, c.height / 2);
      g.fillText(ch, c.width / 2, c.height / 2);
      s = { c: c, w: c.width, h: c.height };
      glowCache[key] = s;
      return s;
    }

    function buildGradients() {
      shadeGrad = ctx.createLinearGradient(0, 0, 0, H);
      shadeGrad.addColorStop(0, 'rgba(4,14,26,0.46)');
      shadeGrad.addColorStop(0.5, 'rgba(6,20,38,0.30)');
      shadeGrad.addColorStop(1, 'rgba(2,8,16,0.64)');
      glowGrad = ctx.createRadialGradient(W / 2, H * 0.5, 0, W / 2, H * 0.5, Math.max(W, H) * 0.44);
      glowGrad.addColorStop(0, 'rgba(120,220,255,1)');
      glowGrad.addColorStop(0.55, 'rgba(60,150,255,0.4)');
      glowGrad.addColorStop(1, 'rgba(0,0,0,0)');
      vignetteGrad = ctx.createRadialGradient(W / 2, H * 0.5, Math.min(W, H) * 0.3, W / 2, H * 0.5, Math.max(W, H) * 0.78);
      vignetteGrad.addColorStop(0, 'rgba(0,0,0,0)');
      vignetteGrad.addColorStop(1, 'rgba(0,4,10,0.74)');
      causticGrad = ctx.createLinearGradient(0, 0, W, 0);
      causticGrad.addColorStop(0, 'rgba(120,210,255,0)');
      causticGrad.addColorStop(0.32, 'rgba(140,225,255,1)');
      causticGrad.addColorStop(0.62, 'rgba(120,210,255,0.55)');
      causticGrad.addColorStop(1, 'rgba(120,210,255,0)');
      glowCache = {};
      bgLow.width = Math.max(2, Math.ceil(W / 4));
      bgLow.height = Math.max(2, Math.ceil(H / 4));
      bgLowCtx = bgLow.getContext('2d');
      ringSpr = buildRingSprite();
      sweepSpr = null; sweepKey = '';
    }

    /* 无背景时的同心波纹：预渲染一张环贴图，避免逐帧新建 6 个径向渐变 */
    function buildRingSprite() {
      var s = 256;
      var c = document.createElement('canvas');
      c.width = s; c.height = s;
      var g = c.getContext('2d');
      var rg = g.createRadialGradient(s / 2, s / 2, s * 0.30, s / 2, s / 2, s * 0.5);
      rg.addColorStop(0, 'rgba(90,190,255,0)');
      rg.addColorStop(0.78, 'rgba(90,190,255,0.9)');
      rg.addColorStop(1, 'rgba(90,190,255,0)');
      g.fillStyle = rg;
      g.fillRect(0, 0, s, s);
      return c;
    }

    /* 扫光带：预渲染一次，之后只改位置和透明度 */
    function buildSweepSprite(size) {
      var key = Math.round(size);
      if (sweepSpr && sweepKey === key) return sweepSpr;
      var bw = Math.max(8, Math.ceil(size * 1.15));
      var hh = Math.max(8, Math.ceil(size * 3.2));
      var c = document.createElement('canvas');
      c.width = Math.ceil(bw * 2); c.height = hh;
      var g = c.getContext('2d');
      var lg = g.createLinearGradient(0, 0, c.width, 0);
      lg.addColorStop(0, 'rgba(90,200,255,0)');
      lg.addColorStop(0.44, 'rgba(120,225,255,0.10)');
      lg.addColorStop(0.5, 'rgba(200,250,255,0.30)');
      lg.addColorStop(0.56, 'rgba(120,225,255,0.10)');
      lg.addColorStop(1, 'rgba(90,200,255,0)');
      g.fillStyle = lg;
      g.fillRect(0, 0, c.width, hh);
      sweepSpr = c; sweepKey = key;
      return c;
    }

    function samplePal(src) {
      if (!src || palTried > 6) return;
      palTried++;
      try {
        var g = src.getContext('2d');
        var next = [];
        for (var i = 0; i < 8; i++) {
          var x = clamp((0.1 + Math.random() * 0.8) * W | 0, 0, W - 1);
          var y = clamp((0.1 + Math.random() * 0.8) * H | 0, 0, H - 1);
          var d = g.getImageData(x, y, 1, 1).data;
          if (d[0] + d[1] + d[2] > 40) next.push([d[0], d[1], d[2]]);
        }
        if (next.length >= 2) pal = pal.concat(next);
      } catch (e) { palTried = 99; }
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

    /* 共用排版：字号按可用宽度反推 + 最小字距，长句缩字号 / 截断；逐字与整句共用同一套 x 坐标 */
    function layoutLine(state, ease) {
      var list = buildChars(state);
      if (!list.length) return null;
      var hasChar = !!(state.hasChars && state.text);
      var size = Math.min(clamp(W / 15, 40, 150), H * 0.22);
      var chars = [];
      for (var c = 0; c < list.length; c++) chars.push(list[c].s);
      var res = A.layoutText(ctx, chars, {
        maxW: W * 0.74,
        size: size,
        minSize: 16,
        gapRatio: hasChar ? 0.12 : 0,
        font: fontFor
      });
      if (!res) return null;
      var items = [];
      var x0 = W / 2 - res.total * res.scale / 2;
      var x = x0;
      for (var j = 0; j < res.items.length; j++) {
        var cw = res.items[j].w * res.scale;
        items.push({ s: res.items[j].s, p: list[j] ? list[j].p : 0, x: x + cw / 2, w: cw, left: x });
        x += cw + res.size * (hasChar ? 0.12 : 0) * res.scale;
      }
      return {
        items: items, font: res.font, size: res.size, scale: res.scale, text: res.text,
        total: res.total * res.scale, x0: x0, y: H * 0.5,
        alpha: clamp(0.55 + 0.45 * ease, 0, 1)
      };
    }

    function drawBg(src, bass) {
      if (src) {
        /* 1/4 降采样再放大 ≈ 柔化，避免全屏 blur */
        bgLowCtx.globalCompositeOperation = 'copy';
        bgLowCtx.drawImage(src, 0, 0, bgLow.width, bgLow.height);
        var z = 1.06 + bass * 0.02;
        ctx.drawImage(bgLow, -(W * (z - 1)) / 2, -(H * (z - 1)) / 2, W * z, H * z);
        /* 多层半透明缩放副本：同心波纹 */
        ctx.globalCompositeOperation = 'lighter';
        for (var i = 0; i < 5; i++) {
          var ph = t * (0.18 + i * 0.04) + i * 1.9;
          var s = 1.01 + i * 0.036 + Math.sin(ph) * 0.016 + bass * 0.035;
          var ox = Math.sin(ph * 1.3) * W * 0.008;
          var oy = Math.cos(ph * 0.9) * H * 0.008;
          ctx.globalAlpha = Math.max(0, (0.26 - i * 0.036) * (0.5 + 0.5 * Math.sin(ph * 1.7)));
          ctx.drawImage(src, (W - W * s) / 2 + ox, (H - H * s) / 2 + oy, W * s, H * s);
        }
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = shadeGrad;
        ctx.fillRect(0, 0, W, H);
      } else {
        var g2 = ctx.createRadialGradient(W / 2, H * 0.5, 0, W / 2, H * 0.5, Math.max(W, H) * 0.75);
        g2.addColorStop(0, 'rgba(16,52,88,0.95)');
        g2.addColorStop(0.55, 'rgba(8,24,44,0.98)');
        g2.addColorStop(1, 'rgba(2,6,12,1)');
        ctx.fillStyle = g2;
        ctx.fillRect(0, 0, W, H);
        ctx.globalCompositeOperation = 'lighter';
        var span = Math.max(W, H) * 0.8;
        var spr = ringSpr;
        for (var k = 0; k < 6; k++) {
          var r = (t * 42 + k * H * 0.11) % span;
          var a = 0.20 * (1 - r / span);
          if (a <= 0.004) continue;
          ctx.globalAlpha = a;
          ctx.drawImage(spr, W / 2 - r, H * 0.5 - r, r * 2, r * 2);
        }
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
      }
    }

    function drawAtmosphere(bass) {
      /* 预计算渐变 + 动态 globalAlpha */
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.10 + bass * 0.10;
      ctx.fillStyle = glowGrad;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = vignetteGrad;
      ctx.fillRect(0, 0, W, H);
    }

    /* 水面焦散：复用一个横向渐变，只做描边，避免逐行建 gradient */
    function drawCaustics(bass, treble) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      var rows = 16;
      for (var i = 0; i < rows; i++) {
        var yy = H * (0.08 + 0.92 * (i / rows)) + Math.sin(t * 0.6 + i * 0.9) * H * 0.012;
        var amp = H * (0.004 + 0.006 * Math.sin(i * 1.7 + t * 0.8)) * (1 + bass);
        ctx.globalAlpha = (0.10 + 0.16 * Math.abs(Math.sin(i * 2.3 + t * 1.1))) * (0.5 + bass * 0.8);
        ctx.strokeStyle = causticGrad;
        ctx.lineWidth = H * (0.0018 + 0.0016 * Math.abs(Math.sin(i + t * 0.3)));
        ctx.beginPath();
        for (var x = 0; x <= W; x += W / 16) {
          var y = yy + Math.sin((x / W) * 6.28 * 2.4 + t * 1.6 + i) * amp + treble * Math.sin(x * 0.03 + t * 5) * H * 0.004;
          if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.restore();
    }

    /* 涟漪环：按配色缓存一张环贴图，替换逐环 createRadialGradient（同时最多 90 个环） */
    function fxRingSpriteFor(c) {
      var key = (c[0] | 0) + ',' + (c[1] | 0) + ',' + (c[2] | 0);
      var s = fxRingCache[key];
      if (s) return s;
      var n = 192;
      var cv = document.createElement('canvas');
      cv.width = n; cv.height = n;
      var g = cv.getContext('2d');
      var rg = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
      rg.addColorStop(0, rgba(c, 0));
      rg.addColorStop(0.62, rgba(c, 0.5));
      rg.addColorStop(0.86, rgba(c, 1));
      rg.addColorStop(1, rgba(c, 0));
      g.fillStyle = rg;
      g.fillRect(0, 0, n, n);
      fxRingCache[key] = cv;
      return cv;
    }

    function addRing(x, y, r0, vr, life, w, c, a) {
      if (rings.length > 90) rings.shift();
      rings.push({ x: x, y: y, r: r0, vr: vr, life: 0, max: life, w: w, c: c || pal[(Math.random() * pal.length) | 0], a: a == null ? 0.5 : a });
    }
    function addDrops(x, y, n, c) {
      for (var i = 0; i < n; i++) {
        var ang = rand(0, TAU), sp = rand(30, 170);
        drops.push({ x: x, y: y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 40, life: 0, max: rand(0.5, 1.3), r: rand(0.8, 2.8), c: c || pal[(Math.random() * pal.length) | 0] });
      }
      if (drops.length > 200) drops.splice(0, drops.length - 200);
    }
    function updateFx(dt) {
      for (var i = rings.length - 1; i >= 0; i--) {
        var R = rings[i];
        R.life += dt;
        R.r += R.vr * dt;
        if (R.life >= R.max) rings.splice(i, 1);
      }
      for (var j = drops.length - 1; j >= 0; j--) {
        var d = drops[j];
        d.life += dt;
        d.vy += 90 * dt;
        d.vx *= 0.985;
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        if (d.life >= d.max) drops.splice(j, 1);
      }
    }
    function drawFx() {
      ctx.globalCompositeOperation = 'lighter';
      for (var i = 0; i < rings.length; i++) {
        var R = rings[i];
        var k = R.life / R.max;
        var a = R.a * (1 - k) * (1 - k);
        if (a < 0.005) continue;
        var w = R.w * (1 + k * 1.6);
        var size = (R.r + w) * 2;
        ctx.globalAlpha = a;
        ctx.drawImage(fxRingSpriteFor(R.c), R.x - R.r - w, R.y - R.r - w, size, size);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = rgba(R.c, a * 0.85);
        ctx.lineWidth = Math.max(1, w * 0.12);
        ctx.beginPath();
        ctx.arc(R.x, R.y, R.r, 0, TAU);
        ctx.stroke();
      }
      for (var j = 0; j < drops.length; j++) {
        var d = drops[j];
        var dk = 1 - d.life / d.max;
        ctx.fillStyle = rgba(d.c, 0.55 * dk);
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r * dk, 0, TAU);
        ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';
    }

    function drawSweepBand(x, y, size, prog) {
      var spr = buildSweepSprite(size);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      /* 扫光随进度轻微增亮，但只改 alpha，不再逐帧建渐变 */
      ctx.globalAlpha = 0.55 + 0.45 * Math.sin(Math.min(1, Math.max(0, prog)) * Math.PI);
      ctx.drawImage(spr, x - spr.width / 2, y - spr.height / 2);
      ctx.restore();
    }

    /* 字级动势平滑：正在唱 / 刚点亮 / 已点亮都用指数趋近，消除 boolean 跳变 */
    function prepActs(L, dt) {
      var n = L.items.length;
      for (var i = acts.length; i < n; i++) { acts[i] = 0; flash[i] = 0; seen[i] = 0; }
      acts.length = n; flash.length = n; seen.length = n;
      for (var j = 0; j < n; j++) {
        var p = L.items[j].p;
        var target = (p > 0 && p < 1) ? 1 : 0;
        if (p > 0 && !seen[j]) { seen[j] = 1; if (p < 0.999) flash[j] = 1; }
        if (p <= 0) seen[j] = 0;
        acts[j] = A.damp(acts[j], target, target > acts[j] ? 10 : 4.6, dt);
        flash[j] = A.damp(flash[j], 0, 6.0, dt);
      }
    }

    /* 字级动势：正在唱的字放大 / 上浮 / 轻旋，未唱的字偏低，刚点亮给柔和闪光 */
    function motion(p, i, ghost) {
      if (ghost) return { active: 0, justLit: 0, pop: 1, lift: (1 - p) * 18, tilt: 0 };
      var a = acts[i] || 0;
      var fl = flash[i] || 0;
      return {
        active: a,
        justLit: fl,
        pop: 1 + 0.10 * a * (1 + 0.16 * Math.sin(t * 10 + i) * (1 - reduce * 0.6)),
        lift: (1 - p) * 18 * (1 - a) + (-7 - 9 * Math.abs(Math.sin(t * 9))) * a * (1 - reduce * 0.7),
        tilt: reduce ? 0 : Math.sin(t * 6 + i) * 0.05 * a
      };
    }

    /* 整行层：入场/退场的位移与缩放包一层 transform */
    function drawLineLayer(state, L, hasChar, scale, dy, alphaMul, ghost) {
      ctx.save();
      ctx.translate(W / 2, L.y);
      ctx.scale(scale, scale);
      ctx.translate(-W / 2, -L.y + dy);
      drawText(state, L, hasChar, alphaMul, ghost);
      ctx.restore();
    }

    function drawText(state, L, hasChar, alphaMul, ghost) {
      var prog = state.lineProgress || 0;
      var y = L.y;
      var A = L.alpha * (alphaMul == null ? 1 : alphaMul);
      ctx.save();
      ctx.font = L.font;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      if (!hasChar) {
        /* 普通歌词：整句一次底 + 一次裁切亮面 + 扫光带 */
        var sx = L.x0 + L.total * prog;
        ctx.globalAlpha = 0.26 * A;
        ctx.fillStyle = 'rgba(210,240,255,0.9)';
        ctx.fillText(L.text || '', W / 2, y);
        ctx.globalAlpha = 1;
        ctx.save();
        ctx.beginPath();
        ctx.rect(L.x0 - L.size, y - L.size, Math.min(L.total + L.size, sx - L.x0 + L.size), L.size * 2);
        ctx.clip();
        ctx.globalAlpha = A;
        ctx.fillStyle = 'rgba(255,255,255,0.97)';
        ctx.fillText(L.text || '', W / 2, y + Math.sin(t * 1.7) * 1.2);
        ctx.restore();
        ctx.globalAlpha = A;
        drawSweepBand(sx, y, L.size, prog);
      } else {
        /* 逐字歌词：只画逐字（发光贴图 + 实心字），不再整行 fillText */
        for (var i = 0; i < L.items.length; i++) {
          var it = L.items[i];
          var lit = it.p;
          var m = motion(lit, i, ghost);
          var tier = Math.round(lit * 6) / 6;
          var spr = glowSprite(it.s, L.size, L.font, 'rgba(110,220,255,' + (0.55 + 0.45 * tier).toFixed(2) + ')');
          ctx.save();
          ctx.translate(it.x, y + m.lift);
          ctx.rotate(m.tilt);
          ctx.scale(L.scale * m.pop, L.scale * m.pop);
          /* 发光贴图：正在唱的字更亮（用平滑后的 active / justLit 倍数） */
          ctx.globalAlpha = Math.min(1, (0.10 + 0.62 * lit) * (1 + 0.62 * m.active) * (1 + 0.42 * m.justLit)) * A;
          ctx.drawImage(spr.c, -spr.w / 2, -spr.h / 2);
          if (lit < 0.02) {
            ctx.globalAlpha = A;
            ctx.fillStyle = 'rgba(225,245,255,0.32)';
            ctx.fillText(it.s, 0, 0);
          } else {
            ctx.globalAlpha = A * (0.62 + 0.38 * lit);
            ctx.fillStyle = 'rgba(255,255,255,1)';
            ctx.fillText(it.s, 0, 0);
          }
          /* 刚点亮：柔和白闪（指数衰减，不再是硬开关） */
          if (m.justLit > 0.02) {
            ctx.globalAlpha = m.justLit * 0.62 * A;
            ctx.fillStyle = 'rgba(220,250,255,1)';
            ctx.fillText(it.s, 0, 0);
          }
          ctx.restore();
        }
      }
      ctx.restore();
    }

    function drawTranslation(state, L, dy) {
      if (!state.translation) return;
      var size = Math.max(14, W / 95);
      ctx.save();
      ctx.font = '400 ' + size + 'px -apple-system,"PingFang SC","Segoe UI",sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.globalAlpha = (L ? L.alpha : 1) * 0.62;
      ctx.fillStyle = 'rgba(200,235,255,0.9)';
      ctx.fillText(state.translation, W / 2, (L ? H * 0.5 + L.size * 1.10 : H * 0.5 + 40) + (dy || 0));
      ctx.restore();
    }

    function drawNext(state) {
      if (!state.next || !state.next.s) return;
      ctx.save();
      ctx.font = '400 ' + Math.max(13, W / 110) + 'px -apple-system,"PingFang SC","Segoe UI",sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(170,220,255,0.16)';
      ctx.fillText(state.next.s, W / 2, H * 0.82);
      ctx.restore();
    }

    function draw(state, dt, bgSrc) {
      t += dt || 0.016;
      dt = Math.min(dt || 0.016, 0.05);
      lineAge += dt;
      var sm = state.smooth || {};
      var bass = sm.bass || 0;
      if (bgSrc) samplePal(bgSrc);

      var lineKey = (state.index | 0) + '|' + (state.text || '');
      var newLine = lineKey !== lastLineKey;
      if (newLine) {
        if (lastL) prevLine = { L: lastL, hasChar: lastHasChar, text: lastText, prog: lastProg };
        prevAge = 0;
        lastLineKey = lineKey;
        lineS.x = 1; lineS.v = 0;
        lineAge = 0;
        /* 换行时清空上一句的字级平滑值，避免旧句残余的光晕/放大带到新句上 */
        acts.length = 0; flash.length = 0; seen.length = 0;
        lastActive = -2;
        lastSeg = -1;
        addRing(W / 2, H * 0.5, H * 0.05, H * 0.46, 1.7, H * 0.055, pal[0], 0.6);
        addRing(W / 2, H * 0.5, H * 0.015, H * 0.32, 2.0, H * 0.035, pal[2], 0.42);
        addDrops(W / 2, H * 0.5, 26, pal[(Math.random() * pal.length) | 0]);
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

      /* —— 涟漪触发 —— */
      if (L) {
        if (hasChar) {
          var ai = (state.activeGlyph != null && state.activeGlyph >= 0) ? state.activeGlyph : state.activeChar;
          if (ai !== lastActive && ai >= 0 && L.items[ai]) {
            lastActive = ai;
            var it = L.items[ai];
            addRing(it.x, L.y, it.w * 0.10, Math.max(110, H * 0.22), 1.2, it.w * 0.14, pal[(Math.random() * pal.length) | 0], 0.92);
            addRing(it.x, L.y, it.w * 0.05, Math.max(70, H * 0.14), 0.9, it.w * 0.07, pal[3], 0.55);
            addDrops(it.x, L.y, 7, pal[1]);
          }
          activeTimer += dt;
          var cur = ai >= 0 ? L.items[ai] : null;
          if (cur && activeTimer > 0.20) {
            activeTimer = 0;
            addRing(cur.x, L.y, cur.w * 0.08, H * 0.07, 0.85, cur.w * 0.06, pal[3], 0.4);
          }
        } else {
          var seg = Math.floor((state.lineProgress || 0) * 8);
          if (seg !== lastSeg) {
            lastSeg = seg;
            var sx = L.x0 + L.total * clamp(seg / 8, 0, 1);
            addRing(sx, L.y, L.size * 0.1, H * 0.14, 1.0, L.size * 0.05, pal[0], 0.5);
            addDrops(sx, L.y, 3, pal[2]);
          }
        }
      }
      ambientTimer += dt;
      if (ambientTimer > 0.52) {
        ambientTimer = 0;
        addRing(rand(W * 0.12, W * 0.88), rand(H * 0.16, H * 0.84), 4, rand(70, 170), rand(1.2, 2.2), rand(6, 18), pal[(Math.random() * pal.length) | 0], rand(0.18, 0.42));
        if (Math.random() < 0.55) addRing(W / 2 + rand(-W * 0.08, W * 0.08), H * 0.5 + rand(-H * 0.05, H * 0.05), H * 0.01, rand(H * 0.18, H * 0.30), rand(1.6, 2.6), H * 0.018, pal[0], rand(0.14, 0.28));
      }
      if (bass - prevBass > 0.10) addRing(W / 2 + rand(-W * 0.3, W * 0.3), H * 0.5 + rand(-H * 0.15, H * 0.15), H * 0.02, H * 0.35, 1.4, H * 0.04, pal[1], 0.30 + bass * 0.35);
      prevBass = bass;
      updateFx(dt);

      drawBg(bgSrc, bass);
      drawCaustics(bass, sm.treble || 0);
      drawAtmosphere(bass);
      drawFx();
      /* 出场：旧句上移缩小淡出；入场：新句上移到位的过冲缩放 */
      if (prevLine && prevLine.L) {
        var pe = A.smoothstep(prevAge / PREV_DUR);
        drawLineLayer({ text: prevLine.text, lineProgress: prevLine.prog }, prevLine.L, prevLine.hasChar, 1 - 0.08 * pe, -(16 + 30 * pe), 0.24 * (1 - pe), true);
      }
      if (L) drawLineLayer(state, L, hasChar, lineScale, lineDy, lineAlpha);
      drawTranslation(state, L, lineDy);
      drawNext(state);
      lastL = L;
      lastHasChar = hasChar;
      lastText = state.text || '';
      lastProg = state.lineProgress || 0;
    }

    function resize(nw, nh) {
      W = nw;
      H = nh;
      buildGradients();
      rings = [];
      drops = [];
      palTried = 0;
      t = 0;
    }

    resize(env.w, env.h);
    return { resize: resize, draw: draw };
  });
})();
