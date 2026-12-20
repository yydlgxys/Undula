/* 方案 4 · Mirror 镜厅：左右镜像分屏 + 倒影摆动 + 玻璃质感（回声预渲染，无逐帧 filter / shadowBlur） */
(function () {
  'use strict';
  var X = window.XY;
  if (!X || !X.Viz) return;

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function rand(a, b) { return a + Math.random() * (b - a); }
  var A = X.Viz.anim || {
    clamp: clamp,
    damp: function (c, t, l, dt) { return t + (c - t) * Math.exp(-l * dt); },
    spring: function (s, t, k, c, dt) { var f = -k * (s.x - t) - c * s.v; s.v += f * dt; s.x += s.v * dt; return s.x; },
    easeOutCubic: function (t) { t = t < 0 ? 0 : (t > 1 ? 1 : t); var u = 1 - t; return 1 - u * u * u; },
    smoothstep: function (t) { t = t < 0 ? 0 : (t > 1 ? 1 : t); return t * t * (3 - 2 * t); }
  };

  X.Viz.register('mirror', function (env) {
    var ctx = env.ctx;
    var W = env.w || 1, H = env.h || 1;
    var reduce = env.reduceMotion ? 1 : 0;
    var t = 0;
    var lineS = { x: 1, v: 0 };
    var PREV_DUR = 0.20;        /* 旧句退场：快速上移缩小淡出，避免与新句叠字 */
    var lineAge = 1;            /* 当前句入场计时：延迟一小段再淡入 */
    var acts = [], flash = [], seen = [];
    var halfC = document.createElement('canvas');
    var hctx = halfC.getContext('2d');
    var bgLow = document.createElement('canvas');
    var bgLowCtx = bgLow.getContext('2d');
    /* 静态背景图时把左右镜像两半合成一张缓存，逐帧只做一次缩放贴图 */
    var mirrorBg = document.createElement('canvas');
    var mirrorBgCtx = mirrorBg.getContext('2d');
    var mirrorBgReady = false, mirrorBgVer = -1;
    var halfW = 1;
    var dust = [];
    var lastLineKey = '', lastActive = -2, lastSeg = -1;
    var lastL = null, lastHasChar = false, lastText = '', lastProg = 0;
    var prevLine = null, prevAge = 0;
    var prevBass = 0;
    var glowCache = {};
    var darkGrad = null, leftTint = null, rightTint = null, waterGrad = null, seamSprite = null;
    var baseGrad = null, pillarSprite = null, glassSprite = null;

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
      g.shadowBlur = size * 0.5;
      g.fillStyle = 'rgba(255,255,255,0.5)';
      g.fillText(ch, c.width / 2, c.height / 2);
      g.fillText(ch, c.width / 2, c.height / 2);
      s = { c: c, w: c.width, h: c.height };
      glowCache[key] = s;
      return s;
    }

    function makeSeam() {
      var c = document.createElement('canvas');
      c.width = 64;
      c.height = Math.max(4, H);
      var g = c.getContext('2d');
      var lg = g.createLinearGradient(0, 0, 64, 0);
      lg.addColorStop(0, 'rgba(170,200,255,0)');
      lg.addColorStop(0.42, 'rgba(190,215,255,0.10)');
      lg.addColorStop(0.5, 'rgba(235,245,255,0.55)');
      lg.addColorStop(0.58, 'rgba(190,215,255,0.10)');
      lg.addColorStop(1, 'rgba(170,200,255,0)');
      g.fillStyle = lg;
      g.fillRect(0, 0, 64, H);
      /* 中间高光线：预渲染 3px 光带，不再用 shadowBlur */
      var core = g.createLinearGradient(30, 0, 34, 0);
      core.addColorStop(0, 'rgba(255,255,255,0)');
      core.addColorStop(0.5, 'rgba(255,255,255,0.95)');
      core.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = core;
      g.fillRect(30, 0, 4, H);
      return c;
    }

    function buildStatic() {
      darkGrad = ctx.createLinearGradient(0, 0, 0, H);
      darkGrad.addColorStop(0, 'rgba(8,14,32,0.58)');
      darkGrad.addColorStop(0.5, 'rgba(10,18,40,0.40)');
      darkGrad.addColorStop(1, 'rgba(3,6,16,0.72)');
      leftTint = ctx.createLinearGradient(0, 0, W / 2, 0);
      leftTint.addColorStop(0, 'rgba(168,124,255,0.075)');
      leftTint.addColorStop(1, 'rgba(168,124,255,0)');
      rightTint = ctx.createLinearGradient(W / 2, 0, W, 0);
      rightTint.addColorStop(0, 'rgba(96,196,255,0.08)');
      rightTint.addColorStop(1, 'rgba(96,196,255,0.02)');
      waterGrad = ctx.createLinearGradient(0, 0, 0, Math.max(4, H * 0.2));
      waterGrad.addColorStop(0, 'rgba(210,225,255,0.20)');
      waterGrad.addColorStop(0.4, 'rgba(190,210,255,0.05)');
      waterGrad.addColorStop(1, 'rgba(190,210,255,0)');
      seamSprite = makeSeam();
      baseGrad = ctx.createLinearGradient(0, 0, 0, H);
      baseGrad.addColorStop(0, 'rgba(10,14,30,1)');
      baseGrad.addColorStop(0.5, 'rgba(16,22,46,1)');
      baseGrad.addColorStop(1, 'rgba(4,6,16,1)');
      pillarSprite = makePillar();
      glassSprite = makeGlass();
      glowCache = {};
      bgLow.width = Math.max(2, Math.ceil(W / 4));
      bgLow.height = Math.max(2, Math.ceil(H / 4));
      bgLowCtx = bgLow.getContext('2d');
    }

    /* 无背景时的立柱光带：预渲染一张竖向渐变条，逐帧只改透明度 */
    function makePillar() {
      var c = document.createElement('canvas');
      c.width = 32; c.height = Math.max(4, H);
      var g = c.getContext('2d');
      var lg = g.createLinearGradient(0, 0, 0, c.height);
      lg.addColorStop(0, 'rgba(150,180,255,0)');
      lg.addColorStop(0.45, 'rgba(150,180,255,1)');
      lg.addColorStop(1, 'rgba(150,180,255,0)');
      g.fillStyle = lg;
      g.fillRect(0, 0, c.width, c.height);
      return c;
    }

    /* 玻璃斜面高光：预渲染斜向渐变带，逐帧只改位置 / 透明度 */
    function makeGlass() {
      var w = Math.max(8, Math.ceil(W * 0.22));
      var c = document.createElement('canvas');
      c.width = w; c.height = Math.max(4, H);
      var g = c.getContext('2d');
      var sg = g.createLinearGradient(0, 0, w, c.height);
      sg.addColorStop(0, 'rgba(255,255,255,0)');
      sg.addColorStop(0.5, 'rgba(230,240,255,1)');
      sg.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = sg;
      g.fillRect(0, 0, w, c.height);
      return c;
    }

    function seed(nw, nh) {
      W = nw; H = nh;
      halfW = Math.max(2, Math.floor(W / 2));
      halfC.width = halfW;
      halfC.height = H;
      hctx = halfC.getContext('2d');
      buildStatic();
      mirrorBgReady = false;
      mirrorBgVer = -1;
      dust = [];
      var n = Math.max(40, Math.round(W / 30));
      for (var i = 0; i < n; i++) dust.push({ x: Math.random() * W, y: Math.random() * H, r: rand(0.5, 2.0), ph: rand(0, 6.28), sp: rand(0.15, 0.6), a: rand(0.05, 0.22) });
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
        maxW: W * 0.72,
        size: size,
        minSize: 16,
        gapRatio: hasChar ? 0.12 : 0,
        font: fontFor
      });
      if (!res) return null;
      var items = [];
      var x0 = W / 2 - res.total * res.scale / 2;
      var x = x0;
      var gapUnit = res.size * 0.12 * res.scale;
      for (var j = 0; j < res.items.length; j++) {
        var cw = res.items[j].w * res.scale;
        items.push({ s: res.items[j].s, p: list[j] ? list[j].p : 0, x: x + cw / 2, w: cw, left: x });
        x += cw + (hasChar ? gapUnit : 0);
      }
      return {
        items: items, font: res.font, size: res.size, scale: res.scale, text: res.text,
        total: res.total * res.scale, x0: x0, y: H * 0.5,
        alpha: clamp(0.55 + 0.45 * ease, 0, 1)
      };
    }

    function drawBackground(src, bass, mid) {
      if (src) {
        /* 1/4 降采样 → 镜像半屏，等效柔化，无逐帧 filter；静态图时左右两半只合成一次 */
        var isVideo = env.bgType === 'video';
        if (isVideo || !mirrorBgReady || mirrorBgVer !== env.bgVersion ||
            mirrorBg.width !== Math.max(2, W) || mirrorBg.height !== Math.max(2, H)) {
          bgLowCtx.globalCompositeOperation = 'copy';
          bgLowCtx.drawImage(src, 0, 0, bgLow.width, bgLow.height);
          var baseZoom = 1.05;
          var sw = bgLow.width / baseZoom, sh = bgLow.height / baseZoom;
          hctx.clearRect(0, 0, halfW, H);
          hctx.drawImage(bgLow, (bgLow.width - sw) / 2, (bgLow.height - sh) / 2, sw, sh, 0, 0, halfW, H);
          mirrorBg.width = Math.max(2, W);
          mirrorBg.height = Math.max(2, H);
          mirrorBgCtx.clearRect(0, 0, W, H);
          mirrorBgCtx.drawImage(halfC, halfW, 0, halfW, H);
          mirrorBgCtx.save();
          mirrorBgCtx.translate(halfW, 0);
          mirrorBgCtx.scale(-1, 1);
          mirrorBgCtx.drawImage(halfC, 0, 0, halfW, H);
          mirrorBgCtx.restore();
          mirrorBgReady = true;
          mirrorBgVer = env.bgVersion;
        }
        var zoom = 1 + bass * 0.04 + Math.sin(t * 0.5) * 0.01;
        ctx.drawImage(mirrorBg, -(W * (zoom - 1)) / 2, -(H * (zoom - 1)) / 2, W * zoom, H * zoom);
        ctx.fillStyle = leftTint;
        ctx.fillRect(0, 0, halfW, H);
        ctx.fillStyle = rightTint;
        ctx.fillRect(halfW, 0, halfW, H);
        ctx.fillStyle = darkGrad;
        ctx.fillRect(0, 0, W, H);
      } else {
        ctx.fillStyle = baseGrad;
        ctx.fillRect(0, 0, W, H);
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        var pw = halfW * 0.024;
        for (var i = 0; i < 9; i++) {
          var x = (i + 0.5) / 9 * halfW;
          var a = 0.05 + 0.05 * Math.abs(Math.sin(t * 0.3 + i));
          ctx.globalAlpha = a;
          ctx.drawImage(pillarSprite, x - pw / 2, 0, pw, H);
          ctx.drawImage(pillarSprite, W - x - pw / 2, 0, pw, H);
        }
        ctx.globalAlpha = 1;
        ctx.restore();
      }

      /* 水面波纹横线：缓存渐变，减少建对象 */
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      var wg = waterGrad;
      for (var k = 0; k < 12; k++) {
        var yy = ((k * 0.073 + t * 0.012 * (1 + mid)) % 1) * H;
        var ww = W * (0.15 + 0.35 * Math.abs(Math.sin(k * 2.3 + t * 0.4)));
        var xx = W / 2 + Math.sin(k * 1.7 + t * 0.5) * W * 0.22;
        ctx.globalAlpha = 0.5 + 0.5 * Math.abs(Math.sin(k + t * 0.4));
        ctx.fillStyle = wg;
        ctx.fillRect(xx - ww / 2, yy, ww, 1.2);
      }
      ctx.globalAlpha = 1;
      ctx.restore();

      /* 玻璃斜面高光 */
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (var m = 0; m < 3; m++) {
        var off = ((t * (26 + m * 14) + m * W * 0.4) % (W * 1.6)) - W * 0.3;
        ctx.globalAlpha = 0.035 + m * 0.012;
        ctx.drawImage(glassSprite, off, 0, glassSprite.width, H);
      }
      ctx.globalAlpha = 1;
      ctx.restore();

      /* 中缝：预渲染光带贴图，不再用 shadowBlur */
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.9 + bass * 0.1;
      ctx.drawImage(seamSprite, halfW - 32, 0, 64, H);
      ctx.restore();
    }

    function drawDust(treble) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (var i = 0; i < dust.length; i++) {
        var d = dust[i];
        var x = d.x + Math.sin(t * d.sp + d.ph) * 40;
        var y = d.y - ((t * 9 * d.sp) % (H + 40));
        if (y < -20) y += H + 40;
        var tw = 0.5 + 0.5 * Math.sin(t * 2 + d.ph * 3);
        ctx.fillStyle = 'rgba(225,235,255,' + (d.a * tw * (0.5 + treble)) + ')';
        ctx.beginPath();
        ctx.arc(x, y, d.r * (0.8 + tw * 0.6), 0, 6.283);
        ctx.fill();
      }
      ctx.restore();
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

    /* 水面倒影：与正文留出足够间距、单层绘制（不再叠一层发光贴图），透明度更低 */
    function drawReflection(L, hasChar, A) {
      var y = L.y, size = L.size;
      /* 倒影起点比正文下沿再低 ~0.2 字号，确保不压正文 */
      var yR = y + size * 1.08;
      A = A == null ? 1 : A;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, yR, W, Math.max(0, H - yR));
      ctx.clip();
      ctx.font = L.font;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      var sc = L.scale == null ? 1 : L.scale;
      ctx.globalCompositeOperation = 'source-over';
      for (var i = 0; i < L.items.length; i++) {
        var it = L.items[i];
        var p = it.p;
        var m = motion(p, i);
        var sway = Math.sin(t * 2.1 + i * 0.72) * (3 + p * 7) + Math.sin(t * 4.3 + i * 1.7) * 1.6;
        var refY = 2 * yR - (y + m.lift);
        ctx.save();
        ctx.globalAlpha = Math.min(0.20, (0.06 + 0.10 * p) * (1 + 0.28 * m.active)) * A;
        ctx.translate(it.x + sway, refY);
        ctx.scale(sc, -0.55 * sc);
        ctx.rotate(-m.tilt * 0.5);
        ctx.fillStyle = 'rgba(222,234,255,0.92)';
        ctx.fillText(it.s, 0, 0);
        ctx.restore();
      }
      /* 水面反光带（缓存渐变） */
      ctx.save();
      ctx.globalAlpha = 1;
      ctx.translate(0, yR - 2);
      ctx.fillStyle = waterGrad;
      ctx.fillRect(0, 0, W, size * 0.4);
      ctx.restore();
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
        /* 普通歌词：整句呼吸位移 + 扫光（整行只画两次：暗底 + 裁切亮面） */
        var breath = Math.sin(t * 0.8) * 8;
        var yy = y + breath;
        var sx = L.x0 + L.total * prog;
        ctx.globalAlpha = 0.24 * A;
        ctx.fillStyle = 'rgba(225,235,255,0.85)';
        ctx.fillText(L.text || '', W / 2, yy);
        ctx.globalAlpha = 1;
        ctx.save();
        ctx.beginPath();
        ctx.rect(L.x0 - L.size, yy - L.size, Math.min(L.total + L.size, sx - L.x0 + L.size), L.size * 2);
        ctx.clip();
        ctx.globalAlpha = A;
        ctx.fillStyle = 'rgba(255,255,255,0.98)';
        ctx.fillText(L.text || '', W / 2, yy);
        ctx.restore();
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        var bw = L.size * 1.2;
        var bg = ctx.createLinearGradient(sx - bw, 0, sx + bw, 0);
        bg.addColorStop(0, 'rgba(180,205,255,0)');
        bg.addColorStop(0.5, 'rgba(235,245,255,0.26)');
        bg.addColorStop(1, 'rgba(180,205,255,0)');
        ctx.globalAlpha = A;
        ctx.fillStyle = bg;
        ctx.fillRect(sx - bw, yy - L.size * 1.6, bw * 2, L.size * 3.2);
        ctx.restore();
      } else {
        /* 逐字歌词：只画逐字（发光贴图 + 实心字），不整行 fillText */
        for (var i = 0; i < L.items.length; i++) {
          var it = L.items[i];
          var lit = it.p;
          var m = motion(lit, i, ghost);
          var tier = Math.round(lit * 6) / 6;
          var jitter = ghost ? 0 : Math.sin(t * 2.4 + i * 0.9) * lit * 2.2;
          var spr = glowSprite(it.s, L.size, L.font, 'rgba(200,220,255,' + (0.55 + 0.45 * tier).toFixed(2) + ')');
          ctx.save();
          ctx.translate(it.x + jitter, y + m.lift);
          ctx.rotate(m.tilt);
          ctx.scale(L.scale * m.pop, L.scale * m.pop);
          ctx.globalAlpha = Math.min(1, (0.10 + 0.62 * lit) * (1 + 0.62 * m.active) * (1 + 0.40 * m.justLit)) * A;
          ctx.drawImage(spr.c, -spr.w / 2, -spr.h / 2);
          if (lit < 0.02) {
            ctx.globalAlpha = A;
            ctx.fillStyle = 'rgba(225,235,255,0.30)';
            ctx.fillText(it.s, 0, 0);
          } else {
            ctx.globalAlpha = A * (0.62 + 0.38 * lit);
            ctx.fillStyle = 'rgba(255,255,255,1)';
            ctx.fillText(it.s, 0, 0);
          }
          /* 刚点亮：柔和白闪（指数衰减） */
          if (m.justLit > 0.02) {
            ctx.globalAlpha = m.justLit * 0.62 * A;
            ctx.fillStyle = 'rgba(230,240,255,1)';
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
      ctx.globalAlpha = (L ? L.alpha : 1) * 0.6;
      ctx.fillStyle = 'rgba(215,230,255,0.9)';
      ctx.fillText(state.translation, W / 2, (L ? H * 0.5 - L.size * 1.05 : H * 0.5 - 40) + (dy || 0));
      ctx.restore();
    }

    function drawNext(state) {
      if (!state.next || !state.next.s) return;
      ctx.save();
      ctx.font = '400 ' + Math.max(13, W / 110) + 'px -apple-system,"PingFang SC","Segoe UI",sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(205,220,255,0.16)';
      ctx.fillText(state.next.s, W / 2, H * 0.83);
      ctx.restore();
    }

    function draw(state, dt, bgSrc) {
      dt = Math.min(dt || 0.016, 0.05);
      t += dt;
      lineAge += dt;
      var sm = state.smooth || {};
      var bass = sm.bass || 0, mid = sm.mid || 0, tre = sm.treble || 0;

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

      drawBackground(bgSrc, bass, mid);
      drawDust(tre);

      /* 出场：旧句上移缩小淡出 */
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
        /* 只有两层：正文 + 下方水面倒影（不再叠镜厅回声副本） */
        drawReflection(L, hasChar, L.alpha * lineAlpha);
        drawText(state, L, hasChar, lineAlpha);
        ctx.restore();
      }
      drawTranslation(state, L, lineDy);
      drawNext(state);
      lastL = L;
      lastHasChar = hasChar;
      lastText = state.text || '';
      lastProg = state.lineProgress || 0;
    }

    function resize(nw, nh) {
      seed(nw, nh);
      t = 0;
    }

    seed(env.w, env.h);
    return { resize: resize, draw: draw };
  });
})();
