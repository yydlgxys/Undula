/* 方案 1 · Shimmer 星尘：背景采样粒子 + 逐字点亮 */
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
  var TAU = Math.PI * 2;

  function rgba(c, a) { return 'rgba(' + (c[0] | 0) + ',' + (c[1] | 0) + ',' + (c[2] | 0) + ',' + a + ')'; }

  X.Viz.register('shimmer', function (env) {
    var ctx = env.ctx;
    var W = env.w || 1, H = env.h || 1;
    var reduce = env.reduceMotion ? 1 : 0;
    var parts = [];
    var palette = [];
    var t = 0;
    var lastLineKey = '';
    var prev = null, prevAge = 0;
    var lineS = { x: 1, v: 0 };            /* 换行进场弹簧：1 → 0（带回弹） */
    var acts = [], flash = [], seen = [];
    var glowCache = {};
    var bgGrad = null;
    var L = null;
    var burst = 0;                          /* 换行时给粒子的一次柔和冲量 */
    var PREV_DUR = 0.20;        /* 旧句退场：快速上移缩小淡出，避免与新句叠字 */
    var lineAge = 1;            /* 当前句入场计时：延迟一小段再淡入 */

    function fontFor(size, weight) { return (weight || '600 ') + size + 'px -apple-system,"PingFang SC","Segoe UI",sans-serif'; }

    /* 发光贴图缓存：替代逐字 shadowBlur（每帧新建阴影非常贵） */
    function glowSprite(ch, size, color) {
      var key = ch + '|' + size + '|' + color;
      var s = glowCache[key];
      if (s) return s;
      var pad = Math.ceil(size * 0.42);
      var c = document.createElement('canvas');
      c.width = Math.ceil(size + pad * 2);
      c.height = Math.ceil(size + pad * 2);
      var g = c.getContext('2d');
      g.font = fontFor(size);
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.shadowColor = color;
      g.shadowBlur = size * 0.46;
      g.fillStyle = 'rgba(255,255,255,0.72)';
      g.fillText(ch, c.width / 2, c.height / 2);
      g.fillText(ch, c.width / 2, c.height / 2);
      s = { c: c, w: c.width, h: c.height };
      glowCache[key] = s;
      return s;
    }

    function samplePalette(src) {
      palette = [];
      if (!src) { palette.push([120, 170, 255], [180, 140, 255], [255, 200, 140]); return; }
      var g = src.getContext('2d');
      for (var i = 0; i < 24; i++) {
        try {
          var x = Math.floor(Math.random() * W), y = Math.floor(Math.random() * H);
          var d = g.getImageData(x, y, 1, 1).data;
          palette.push([d[0], d[1], d[2]]);
        } catch (e) { palette.push([120, 170, 255]); }
      }
    }

    function seed(n) {
      parts = [];
      for (var i = 0; i < n; i++) {
        parts.push({
          x: Math.random() * W, y: Math.random() * H,
          r: 0.6 + Math.random() * 2.6,
          vx: (Math.random() - 0.5) * 12, vy: -8 - Math.random() * 26,
          c: palette[(Math.random() * palette.length) | 0] || [140, 180, 255],
          ph: Math.random() * TAU, sp: 0.4 + Math.random() * 1.2
        });
      }
    }

    /* 逐字目标进度：优先 state.glyphs（字级），旧数据回退 line.words，普通歌词按 lineProgress 均分 */
    function collect(state) {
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

    function progressOf(state, i, n) {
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
      var prog = state.lineProgress || 0;
      return A.clamp(prog * (n || 1) - i, 0, 1);
    }

    /* 布局只在「换行 / 换尺寸」时重建：不再逐帧 measureText、不再逐帧造对象。
     * 字号按可用宽度反推 + 最小字距，长句自动缩字号 / 截断，绝不出现字挤字。 */
    function layout(state) {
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
        font: fontFor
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

    function storePrev() {
      if (!L) return;
      var items = [];
      for (var i = 0; i < L.items.length; i++) {
        items.push({ s: L.items[i].s, p: L.items[i].p, x: L.items[i].x, w: L.items[i].w });
      }
      prev = { items: items, font: L.font, size: L.size, total: L.total, scale: L.scale, y: L.y };
      prevAge = 0;
    }

    function lineEase(dt) {
      A.spring(lineS, 0, 170, 17, dt);
      return 1 - lineS.x;
    }

    /* 字级动势平滑：正在唱 / 刚点亮都用指数趋近，缓入缓出，不再 boolean 跳变 */
    function prep(L, dt) {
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

    function charMotion(i, p) {
      var a = acts[i] || 0;
      var fl = flash[i] || 0;
      var osc = Math.sin(t * 8 + i * 0.8);
      return {
        a: a,
        fl: fl,
        pop: 1 + 0.10 * a * (1 + 0.16 * osc) * (1 - reduce * 0.5),
        lift: (1 - p) * 18 * (1 - a) + (-7 - 9 * Math.abs(Math.sin(t * 8))) * a * (1 - reduce * 0.7),
        tilt: reduce ? 0 : Math.sin(t * 5 + i) * 0.045 * a
      };
    }

    function drawLine(Lx, alphaMul, ghost) {
      var size = Lx.size;
      var items = Lx.items;
      ctx.save();
      ctx.font = Lx.font;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        var m = ghost
          ? { a: 0, fl: 0, pop: 1, lift: (1 - it.p) * 18, tilt: 0 }
          : charMotion(i, it.p);
        var tier = Math.round(it.p * 6) / 6;
        var active = 0.18 + 0.62 * tier + 0.30 * m.a + 0.34 * m.fl;
        var spr = glowSprite(it.s, size, 'rgba(140,190,255,' + (0.25 + tier * 0.75).toFixed(2) + ')');
        ctx.save();
        ctx.translate(it.x, Lx.y + m.lift);
        ctx.rotate(m.tilt);
        ctx.scale(Lx.scale * m.pop, Lx.scale * m.pop);
        ctx.globalAlpha = Math.min(1, active) * alphaMul * 0.62;
        ctx.drawImage(spr.c, -spr.w / 2, -spr.h / 2);
        ctx.globalAlpha = alphaMul * (0.34 + 0.66 * it.p);
        ctx.fillStyle = 'rgba(255,255,255,1)';
        ctx.fillText(it.s, 0, 0);
        if (m.fl > 0.02) {
          ctx.globalAlpha = m.fl * 0.55 * alphaMul;
          ctx.fillStyle = 'rgba(226,240,255,1)';
          ctx.fillText(it.s, 0, 0);
        }
        ctx.restore();
      }
      ctx.restore();
    }

    function drawTranslation(text, Lx, alphaMul) {
      if (!text) return;
      var size = Math.max(13, W / 90);
      ctx.save();
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255,255,255,' + (0.42 * alphaMul).toFixed(3) + ')';
      ctx.font = fontFor(size, '400 ');
      ctx.fillText(text, W / 2, Lx.y + Math.max(58, W / 22));
      ctx.restore();
    }

    function drawBg(bgSrc, bass, slowBass) {
      if (bgSrc) {
        var s = 1 + bass * 0.02 + slowBass * 0.008;
        ctx.save();
        ctx.translate(W / 2, H / 2); ctx.scale(s, s); ctx.translate(-W / 2, -H / 2);
        ctx.drawImage(bgSrc, 0, 0, W, H);
        ctx.restore();
        ctx.fillStyle = 'rgba(6,8,12,' + (0.55 - bass * 0.12) + ')';
        ctx.fillRect(0, 0, W, H);
      } else {
        if (!bgGrad) {
          bgGrad = ctx.createRadialGradient(W / 2, H * 0.45, 0, W / 2, H * 0.45, Math.max(W, H) * 0.7);
          bgGrad.addColorStop(0, 'rgba(40,60,110,0.55)');
          bgGrad.addColorStop(1, 'rgba(5,6,10,0.95)');
        }
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, W, H);
      }
    }

    function resize(nw, nh) {
      W = nw; H = nh;
      bgGrad = null;
      glowCache = {};
      samplePalette(env.bgCanvas);
      seed(Math.round(Math.min(900, (W * H) / 2600)));
      L = null;
      prev = null;
      acts.length = 0; flash.length = 0; seen.length = 0;
      t = 0;
    }

    function draw(state, dt, bgSrc) {
      dt = Math.min(dt || 0.016, 0.05);
      t += dt;
      lineAge += dt;
      var sm = state.smooth || {};
      var slow = state.smoothSlow || sm;
      var bass = sm.bass || 0;
      var tre = sm.treble || 0;
      var slowBass = slow.bass || 0;

      var lineKey = (state.index || 0) + ':' + (state.text || '');
      if (lineKey !== lastLineKey) {
        if (lastLineKey) storePrev();
        lastLineKey = lineKey;
        lineS.x = 1; lineS.v = 0;
        lineAge = 0;
        burst = 1;
        /* 换行时清空上一句的字级平滑值，避免旧句残余的光晕/放大带到新句上 */
        acts.length = 0; flash.length = 0; seen.length = 0;
      }
      burst = A.damp(burst, 0, 3.4, dt);
      prevAge += dt;
      if (prev && prevAge > PREV_DUR) prev = null;

      var ease = lineEase(dt);
      var breatheY = Math.sin(t * 0.52) * H * 0.004 * (1 - reduce * 0.8);
      var breatheS = Math.sin(t * 0.42) * 0.004 * (1 - reduce * 0.8);

      drawBg(bgSrc, bass, slowBass);

      ctx.globalCompositeOperation = 'lighter';
      for (var i = 0; i < parts.length; i++) {
        var p = parts[i];
        p.vy += (-6 - bass * 90 - burst * 34) * dt;
        p.x += (p.vx + Math.sin(t * p.sp + p.ph) * 18 + tre * 30 + burst * (p.vx * 3.2)) * dt;
        p.y += p.vy * dt;
        if (p.y < -20) { p.y = H + 10; p.x = Math.random() * W; p.vy = -10; }
        if (p.x < -20) p.x = W + 10;
        if (p.x > W + 20) p.x = -10;
        var pr = p.r * (1 + (bass + burst * 0.5) * 0.55);
        var pa = Math.min(1, 0.25 + (bass * 0.5 + burst * 0.25) + p.r / 12);
        ctx.globalAlpha = pa;
        ctx.fillStyle = rgba(p.c, 1);
        ctx.beginPath();
        ctx.arc(p.x, p.y, pr, 0, TAU);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';

      var cur = layout(state);
      if (cur) {
        prep(cur, dt);
        var lineScale = 0.93 + 0.07 * ease + breatheS;
        var lineDy = (1 - ease) * 52 + breatheY;
        /* 新句延迟 75ms 再淡入（淡入 160ms），与旧句退场错开 */
        var lineAlpha = A.smoothstep(A.clamp((lineAge - 0.075) / 0.16, 0, 1));
        /* 旧句淡出：上移、缩小、淡出，与新句飞入交替 */
        if (prev) {
          var pk = A.clamp(prevAge / PREV_DUR, 0, 1);
          var pe = A.smoothstep(pk);
          ctx.save();
          ctx.translate(W / 2, prev.y);
          ctx.scale(1 - 0.08 * pe, 1 - 0.08 * pe);
          ctx.translate(-W / 2, -prev.y - (16 + 30 * pe));
          drawLine(prev, 0.24 * (1 - pe), true);
          ctx.restore();
        }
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
    return { resize: resize, draw: draw };
  });
})();
