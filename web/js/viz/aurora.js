/* 方案 3 · Aurora 极光：帘幕式光带 + 亮边 + 地平辉光，全程无 filter/shadowBlur */
(function () {
  'use strict';
  var X = window.XY;
  if (!X.Viz) return;
  var A = X.Viz.anim || {
    clamp: function (v, a, b) { return v < a ? a : (v > b ? b : v); },
    damp: function (c, t, l, dt) { return t + (c - t) * Math.exp(-l * dt); },
    spring: function (s, t, k, c, dt) { var f = -k * (s.x - t) - c * s.v; s.v += f * dt; s.x += s.v * dt; return s.x; },
    easeOutCubic: function (t) { t = t < 0 ? 0 : (t > 1 ? 1 : t); var u = 1 - t; return 1 - u * u * u; },
    smoothstep: function (t) { t = t < 0 ? 0 : (t > 1 ? 1 : t); return t * t * (3 - 2 * t); }
  };

  function rgba (c, a) { return 'rgba(' + (c[0] | 0) + ',' + (c[1] | 0) + ',' + (c[2] | 0) + ',' + a + ')' }
  function nz (x) { var s = Math.sin(x * 12.9898) * 43758.5453; return s - Math.floor(s) }
  function smooth (x) { return x * x * (3 - 2 * x) }

  X.Viz.register('aurora', function (env) {
    var ctx = env.ctx;
    var W = env.w || 1, H = env.h || 1;
    var reduce = env.reduceMotion ? 1 : 0;
    var t = 0;
    var low = document.createElement('canvas');
    var lowCtx = low.getContext('2d');
    var bgLow = document.createElement('canvas');
    var bgLowCtx = bgLow.getContext('2d');
    var bgKey = '';
    var sparks = [];
    var veilSprites = {};
    var rimGrads = [];
    var bodyGrads = [];
    var baseGrad = null, horizonGrad = null;
    var lineS = { x: 1, v: 0 };
    var PREV_DUR = 0.20;        /* 旧句退场：快速上移缩小淡出，避免与新句叠字 */
    var lineAge = 1;            /* 当前句入场计时：延迟一小段再淡入 */
    var acts = [], flash = [], seen = [];
    var L = null, prev = null, prevAge = 0, lastLineKey = '';
    var FONT = function (s) { return '600 ' + s + 'px -apple-system,"PingFang SC","Segoe UI",sans-serif'; };

    /* 三条主光带：青绿 / 蓝紫 / 淡紫 */
    var bands = [
      { col: [60, 255, 190], y: 0.46, amp: 0.045, len: 0.55, speed: 0.28, seed: 1.3, width: 1.0, alpha: 1.0 },
      { col: [90, 170, 255], y: 0.58, amp: 0.060, len: 0.42, speed: 0.20, seed: 4.7, width: 0.85, alpha: 0.85 },
      { col: [170, 130, 255], y: 0.40, amp: 0.035, len: 0.34, speed: 0.36, seed: 8.1, width: 0.7, alpha: 0.6 }
    ];

    function buildVeil (col) {
      var w = 120, h = 320;
      var c = document.createElement('canvas');
      c.width = w; c.height = h;
      var g = c.getContext('2d');
      var v = g.createLinearGradient(0, 0, 0, h);
      v.addColorStop(0, rgba(col, 0));
      v.addColorStop(0.10, rgba(col, 0.85));
      v.addColorStop(0.34, rgba(col, 0.45));
      v.addColorStop(0.72, rgba(col, 0.12));
      v.addColorStop(1, rgba(col, 0));
      g.fillStyle = v;
      g.fillRect(0, 0, w, h);
      var hg = g.createLinearGradient(0, 0, w, 0);
      hg.addColorStop(0, 'rgba(0,0,0,0)');
      hg.addColorStop(0.32, 'rgba(255,255,255,0.85)');
      hg.addColorStop(0.5, 'rgba(255,255,255,1)');
      hg.addColorStop(0.68, 'rgba(255,255,255,0.85)');
      hg.addColorStop(1, 'rgba(0,0,0,0)');
      g.globalCompositeOperation = 'destination-in';
      g.fillStyle = hg;
      g.fillRect(0, 0, w, h);
      return c;
    }

    /* 光带主体渐变与亮边渐变：形状固定，只在 resize 时建一次，不再逐帧新建 */
    function buildBandGrads () {
      var lw = low.width, lh = low.height;
      rimGrads = [];
      bodyGrads = [];
      for (var bi = 0; bi < bands.length; bi++) {
        var b = bands[bi];
        var rim = lowCtx.createLinearGradient(0, 0, lw, 0);
        rim.addColorStop(0, rgba(b.col, 0.10));
        rim.addColorStop(0.5, rgba([255, 255, 255], 0.34 * b.alpha));
        rim.addColorStop(1, rgba(b.col, 0.10));
        rimGrads[bi] = rim;
        bodyGrads[bi] = [];
      }
    }

    function bodyGrad (bi, b, bassQ) {
      var cache = bodyGrads[bi];
      if (cache[bassQ]) return cache[bassQ];
      var lh = low.height;
      var bass = bassQ / 8;
      var top = (b.y - 2.1 * b.amp) * lh - lh * 0.05;
      var bot = (b.y + 2.1 * b.amp) * lh + lh * 0.30 * b.len;
      var g = lowCtx.createLinearGradient(0, top, 0, bot);
      g.addColorStop(0, rgba(b.col, 0));
      g.addColorStop(0.28, rgba(b.col, 0.10 * b.alpha + bass * 0.05));
      g.addColorStop(0.62, rgba(b.col, 0.16 * b.alpha + bass * 0.05));
      g.addColorStop(1, rgba(b.col, 0));
      cache[bassQ] = g;
      return g;
    }

    function resize (nw, nh) {
      W = nw; H = nh;
      /* 1/2 分辨率的极光层：既平滑又便宜 */
      low.width = Math.max(4, Math.round(W / 2));
      low.height = Math.max(4, Math.round(H / 2));
      bgLow.width = Math.max(4, Math.round(W / 6));
      bgLow.height = Math.max(4, Math.round(H / 6));
      bgKey = '';
      bands.forEach(function (b, i) { veilSprites[i] = buildVeil(b.col) });
      buildBandGrads();
      baseGrad = ctx.createLinearGradient(0, 0, 0, H);
      baseGrad.addColorStop(0, '#050b1c');
      baseGrad.addColorStop(0.45, '#081226');
      baseGrad.addColorStop(1, '#03060f');
      horizonGrad = ctx.createRadialGradient(W * 0.5, H * 0.62, 0, W * 0.5, H * 0.62, Math.max(W, H) * 0.55);
      horizonGrad.addColorStop(0, 'rgba(40,170,150,0.10)');
      horizonGrad.addColorStop(1, 'rgba(0,0,0,0)');
      sparks.length = 0;
      L = null; prev = null; prevAge = 0;
      acts.length = 0; flash.length = 0; seen.length = 0;
      t = 0;
    }

    function curveY (b, u, bass, mid) {
      /* u: 0..1 横向位置 */
      var base = H * b.y;
      var a = H * b.amp;
      return base
        + Math.sin(u * 6.283 * 1.1 + t * b.speed + b.seed) * a * (1 + bass * 0.55)
        + Math.sin(u * 6.283 * 2.3 - t * b.speed * 0.63 + b.seed * 2.1) * a * 0.42
        + Math.sin(u * 6.283 * 4.7 + t * 0.9 + b.seed) * a * 0.12 * (0.4 + mid);
    }

    function drawBg (src, bass) {
      if (src) {
        if (bgKey !== 'ok') { bgLowCtx.drawImage(src, 0, 0, bgLow.width, bgLow.height); bgKey = 'ok' }
        var z = 1.08 + bass * 0.05;
        var dw = W * z, dh = H * z;
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(bgLow, -(dw - W) / 2, -(dh - H) / 2, dw, dh);
        ctx.fillStyle = 'rgba(3,7,18,0.52)';
        ctx.fillRect(0, 0, W, H);
      } else {
        ctx.fillStyle = baseGrad;
        ctx.fillRect(0, 0, W, H);
      }
      /* 地平辉光：极光落在地平线上的反光 */
      ctx.fillStyle = horizonGrad;
      ctx.fillRect(0, 0, W, H);
    }

    function drawBands (bass, mid) {
      var lw = low.width, lh = low.height;
      var bassQ = Math.max(0, Math.min(8, Math.round(bass * 8)));
      lowCtx.setTransform(1, 0, 0, 1, 0, 0);
      lowCtx.clearRect(0, 0, lw, lh);
      lowCtx.globalCompositeOperation = 'lighter';

      for (var bi = 0; bi < bands.length; bi++) {
        var b = bands[bi];
        var steps = 40;
        var xs = [], ys = [];
        for (var i = 0; i <= steps; i++) {
          var u = i / steps;
          xs.push(u * lw);
          ys.push(curveY(b, u, bass, mid) / H * lh);
        }

        /* 1) 光带主体：纵向渐变，低透明度，压在地平线附近（缓存渐变） */
        var dipScale = 0.30 * b.len * (1 + bass * 0.18);
        lowCtx.fillStyle = bodyGrad(bi, b, bassQ);
        lowCtx.beginPath();
        lowCtx.moveTo(0, ys[0]);
        for (var j = 1; j <= steps; j++) lowCtx.lineTo(xs[j], ys[j]);
        for (var k = steps; k >= 0; k--) {
          var uu = k / steps;
          var dip = dipScale * (0.82 + 0.18 * Math.sin(uu * 6.283 * 1.7 + b.seed + t * 0.25));
          lowCtx.lineTo(xs[k], ys[k] + lh * dip);
        }
        lowCtx.closePath();
        lowCtx.fill();

        /* 2) 帘幕：纵向细条，顶端跟随曲线，长度随噪声起伏 */
        var count = Math.max(46, Math.round(lw / 5.5));
        for (var m = 0; m < count; m++) {
          var fx = ((m + 0.5) / count) * lw;
          var idx = Math.round((fx / lw) * steps);
          var topY = ys[Math.min(steps, Math.max(0, idx))];
          var k1 = nz(m * 0.37 + b.seed * 3.1 + t * b.speed * 0.22);
          var k2 = nz(m * 0.11 + b.seed + t * 0.05);
          var len = lh * b.len * (0.30 + 0.62 * smooth(k1)) * (1 + bass * 0.30);
          var wid = (lw / count) * (1.6 + 1.6 * k2);
          lowCtx.globalAlpha = (0.05 + 0.13 * smooth(k1)) * b.alpha * (0.75 + bass * 0.55);
          lowCtx.drawImage(veilSprites[bi], fx - wid / 2, topY - lh * 0.02, wid, len);
        }
        lowCtx.globalAlpha = 1;

        /* 3) 亮边：极光特有的锐利顶缘（缓存渐变） */
        lowCtx.strokeStyle = rimGrads[bi];
        lowCtx.lineWidth = Math.max(1, lh * 0.0035);
        lowCtx.beginPath();
        lowCtx.moveTo(0, ys[0]);
        for (var n = 1; n <= steps; n++) lowCtx.lineTo(xs[n], ys[n]);
        lowCtx.stroke();
      }

      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(low, 0, 0, W, H);
      ctx.restore();
    }

    function stars (dt) {
      if (sparks.length < 70 && Math.random() < 0.5) {
        sparks.push({ x: Math.random() * W, y: Math.random() * H * 0.55, vy: 2 + Math.random() * 5, r: 0.5 + Math.random() * 1.4, a: 0.15 + Math.random() * 0.5, ph: Math.random() * 6.28 })
      }
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (var i = sparks.length - 1; i >= 0; i--) {
        var s = sparks[i];
        s.y += s.vy * dt;
        if (s.y > H * 0.62) { sparks.splice(i, 1); continue }
        var tw = 0.55 + 0.45 * Math.sin(t * 2 + s.ph);
        ctx.fillStyle = 'rgba(210,245,255,' + (s.a * tw) + ')';
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, 6.283);
        ctx.fill();
      }
      ctx.restore();
    }

    /* ---------- 文本：布局缓存 + 字级动势平滑 + 换行弹簧 ---------- */
    function collect (state) {
      var out = [];
      var glyphs = state.glyphs;
      if (state.hasChars && glyphs && glyphs.length) {
        for (var g = 0; g < glyphs.length; g++) out.push(glyphs[g].c || '');
        return out;
      }
      var text = state.text || '';
      if (!text) return out;
      var words = state.line && state.line.words;
      var isChar = !!(state.hasChars && state.chars && state.chars.length && words && words.length === state.chars.length);
      if (isChar) {
        for (var j = 0; j < words.length; j++) out.push(words[j].s || '');
      } else {
        var arr = Array.from(text);
        for (var k = 0; k < arr.length; k++) out.push(arr[k]);
      }
      return out;
    }

    function progressOf (state, i, n) {
      var glyphs = state.glyphs;
      if (state.hasChars && glyphs && glyphs.length) {
        var gl = glyphs[i];
        if (!gl) return 0;
        var p = gl.p != null ? gl.p : ((state.chars && state.chars[i]) || 0);
        return A.clamp(p, 0, 1);
      }
      var words = state.line && state.line.words;
      if (state.hasChars && state.chars && state.chars.length && words && words.length === state.chars.length) {
        return A.clamp(state.chars[i] || 0, 0, 1);
      }
      return A.clamp((state.lineProgress || 0) * (n || 1) - i, 0, 1);
    }

    /* 字号按可用宽度反推 + 最小字距；长句缩字号 / 截断，绝不字挤字 */
    function layout (state) {
      var chars = collect(state);
      if (!chars.length) { L = null; return null; }
      var hasChar = !!(state.hasChars && ((state.glyphs && state.glyphs.length) || (state.chars && state.chars.length)));
      var size = Math.min(A.clamp(W / 15, 40, 150), H * 0.22);
      var key = (state.text || '') + '|' + chars.length + '|' + W + '|' + Math.round(H) + '|' + (hasChar ? 1 : 0);
      if (L && L.key === key) {
        for (var q = 0; q < L.items.length; q++) L.items[q].p = progressOf(state, q, L.items.length);
        return L;
      }
      var res = A.layoutText(ctx, chars, {
        maxW: W * 0.76,
        size: size,
        minSize: 16,
        gapRatio: hasChar ? 0.12 : 0,
        font: FONT
      });
      if (!res) { L = null; return null; }
      var items = [];
      for (var j = 0; j < res.items.length; j++) {
        var it = res.items[j];
        items.push({ s: it.s, p: progressOf(state, j, res.items.length), x: W / 2 + it.x * res.scale, w: it.w * res.scale });
      }
      L = {
        key: key, items: items, font: res.font, size: res.size,
        total: res.total * res.scale, scale: res.scale, y: H * 0.52
      };
      return L;
    }

    function storePrev () {
      if (!L) return;
      var items = [];
      for (var i = 0; i < L.items.length; i++) {
        items.push({ s: L.items[i].s, p: L.items[i].p, x: L.items[i].x, w: L.items[i].w });
      }
      prev = { items: items, font: L.font, size: L.size, total: L.total, scale: L.scale, y: L.y };
      prevAge = 0;
    }

    function prepActs (Lx, dt) {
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

    function motion (i, p, ghost) {
      if (ghost) return { a: 0, fl: 0, pop: 1, lift: (1 - p) * 22, tilt: 0 };
      var a = acts[i] || 0;
      var fl = flash[i] || 0;
      return {
        a: a, fl: fl,
        pop: 1 + 0.10 * a * (1 + 0.16 * Math.sin(t * 10 + i)),
        lift: (1 - p) * 22 * (1 - a) + (-7 - 10 * Math.abs(Math.sin(t * 9))) * a * (1 - reduce * 0.7),
        tilt: reduce ? 0 : Math.sin(t * 6 + i) * 0.05 * a
      };
    }

    function drawLine (Lx, alphaMul, ghost) {
      ctx.save();
      ctx.font = Lx.font;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (var i = 0; i < Lx.items.length; i++) {
        var it = Lx.items[i];
        var m = motion(i, it.p, ghost);
        ctx.save();
        ctx.translate(it.x, Lx.y + m.lift);
        ctx.rotate(m.tilt);
        ctx.scale(Lx.scale * m.pop, Lx.scale * m.pop);
        ctx.globalAlpha = Math.min(1, (0.12 + 0.55 * it.p) * (1 + 0.55 * m.a)) * alphaMul;
        ctx.fillStyle = 'rgba(110,255,220,1)';
        ctx.fillText(it.s, 0, 0);
        ctx.globalAlpha = Math.min(1, 0.18 + 0.82 * it.p) * alphaMul;
        ctx.fillStyle = '#ffffff';
        ctx.fillText(it.s, 0, 0);
        if (m.fl > 0.02) {
          ctx.globalAlpha = m.fl * 0.55 * alphaMul;
          ctx.fillStyle = 'rgba(200,255,245,1)';
          ctx.fillText(it.s, 0, 0);
        }
        ctx.restore();
      }
      ctx.restore();
    }

    function drawTranslation (text, Lx, alphaMul) {
      if (!text) return;
      ctx.save();
      ctx.textAlign = 'center';
      ctx.font = '400 ' + Math.max(13, Lx.size * 0.34) + 'px -apple-system,"PingFang SC",sans-serif';
      ctx.fillStyle = 'rgba(190,240,255,' + (0.42 * alphaMul).toFixed(3) + ')';
      ctx.fillText(text, W / 2, Lx.y + Lx.size * 0.95);
      ctx.restore();
    }

    function draw (state, dt, bgSrc) {
      dt = Math.min(dt || 0.016, 0.05);
      t += dt;
      lineAge += dt;
      var sm = state.smooth || {};
      var slow = state.smoothSlow || sm;
      var bass = sm.bass || 0;
      var mid = sm.mid || 0;
      var slowBass = slow.bass || 0;

      var lineKey = (state.index | 0) + '|' + (state.text || '');
      if (lineKey !== lastLineKey) {
        if (lastLineKey) storePrev();
        lastLineKey = lineKey;
        lineS.x = 1; lineS.v = 0;
        lineAge = 0;
        /* 换行时清空上一句的字级平滑值，避免旧句残余的光晕/放大带到新句上 */
        acts.length = 0; flash.length = 0; seen.length = 0;
      }
      A.spring(lineS, 0, 170, 17, dt);
      var ease = 1 - lineS.x;
      prevAge += dt;
      if (prev && prevAge > PREV_DUR) prev = null;

      var breatheY = Math.sin(t * 0.52) * H * 0.004 * (1 - reduce * 0.8);
      var lineScale = 0.93 + 0.07 * ease + Math.sin(t * 0.42) * 0.004 * (1 - reduce * 0.8);
      var lineDy = (1 - ease) * 52 + breatheY;
      /* 新句延迟 75ms 再淡入（淡入 160ms），与旧句退场错开 */
      var lineAlpha = A.smoothstep(A.clamp((lineAge - 0.075) / 0.16, 0, 1));

      drawBg(bgSrc, bass);
      drawBands(bass + slowBass * 0.25, mid);
      stars(dt);

      var cur = layout(state);
      if (cur) prepActs(cur, dt);

      /* 旧句：上移 + 缩小 + 淡出 */
      if (prev) {
        var pe = A.smoothstep(prevAge / PREV_DUR);
        ctx.save();
        ctx.translate(W / 2, prev.y);
        ctx.scale(1 - 0.08 * pe, 1 - 0.08 * pe);
        ctx.translate(-W / 2, -prev.y - (16 + 30 * pe));
        drawLine(prev, 0.24 * (1 - pe), true);
        ctx.restore();
      }
      if (cur) {
        ctx.save();
        ctx.translate(W / 2, cur.y);
        ctx.scale(lineScale, lineScale);
        ctx.translate(-W / 2, -cur.y + lineDy);
        drawLine(cur, lineAlpha, false);
        drawTranslation(state.translation, cur, lineAlpha * A.clamp(0.55 + 0.45 * ease, 0, 1));
        ctx.restore();
      }
    }

    resize(env.w, env.h);
    return { resize: resize, draw: draw }
  })
})()
