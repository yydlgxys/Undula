/* Undula v3 · 歌词状态适配器：把播放器的歌词数据整理成展示 / 可视化统一状态 */
(function () {
  'use strict';
  var X = window.XY;

  /* ---------- 逐字时间轴 ----------
   * YRC 行自带 words（词级时间），按字数均分成字级时间；
   * 普通 LRC 没有字级时间，就按「行时长 / 字数」均分，仅用于可视化进度。 */
  var charCache = typeof WeakMap !== 'undefined' ? new WeakMap() : null;

  function splitChars(line) {
    if (!line) return [];
    if (charCache) {
      var hit = charCache.get(line);
      if (hit) return hit;
    }
    var out = [];
    if (line.words && line.words.length) {
      for (var i = 0; i < line.words.length; i++) {
        var w = line.words[i];
        var s = String(w.s == null ? '' : w.s);
        var n = s.length || 1;
        for (var k = 0; k < s.length; k++) {
          out.push({ c: s[k], t: w.t + (w.d || 0) * (k / n), d: (w.d || 0) / n });
        }
      }
    }
    if (!out.length) {
      var text = String(line.s == null ? '' : line.s);
      var arr = typeof Array.from === 'function' ? Array.from(text) : text.split('');
      var t0 = Number(line.t) || 0;
      var dur = Number(line.d) || 4;
      var each = dur / Math.max(1, arr.length);
      for (var j = 0; j < arr.length; j++) out.push({ c: arr[j], t: t0 + j * each, d: each });
    }
    if (charCache) charCache.set(line, out);
    return out;
  }

  function progressOf(t, d, time) {
    if (!(d > 0)) return time >= t ? 1 : 0;
    return Math.max(0, Math.min(1, (time - t) / d));
  }

  /* 发音：优先读行内的发音字段（播放器以后可直接透传），
   * 播放器目前只给了 tr（翻译），歌词页会再补 /lyric 的 romalrc 数据。 */
  function pronOf(line) {
    if (!line) return '';
    return String(line.pron || line.roma || line.romaji || line.pronunciation || '');
  }
  function translationOf(line) {
    if (!line) return '';
    return String(line.tr || line.translation || '');
  }

  function charProgressOf(line, time) {
    var chars = splitChars(line);
    var out = [], active = -1, text = '';
    for (var i = 0; i < chars.length; i++) {
      var p = progressOf(chars[i].t, chars[i].d, time);
      out.push(p);
      if (p > 0 && p < 1 && active < 0) active = i;
      text += chars[i].c;
    }
    if (active < 0 && out.length) {
      active = out[out.length - 1] >= 1 ? out.length - 1 : -1;
    }
    return { chars: out, active: active, text: text };
  }

  function build(lyric, index, time) {
    var lines = lyric || [];
    var i = Number(index);
    var line = lines[i] || null;
    var next = lines[i + 1] || null;
    var dur = line ? ((line.d || (next ? next.t - line.t : 4)) || 4) : 4;
    var progress = line ? Math.max(0, Math.min(1, (time - line.t) / dur)) : 0;
    var cp = charProgressOf(line, time);
    var chars = splitChars(line);
    var glyphs = [];
    var activeGlyph = -1;
    for (var gi = 0; gi < chars.length; gi++) {
      var gp = progressOf(chars[gi].t, chars[gi].d, time);
      if (gp > 0 && gp < 1 && activeGlyph < 0) activeGlyph = gi;
      glyphs.push({ c: chars[gi].c, t: chars[gi].t, d: chars[gi].d, p: gp });
    }
    return {
      lines: lines,
      index: i,
      line: line,
      next: next,
      time: time,
      lineProgress: progress,
      lineDuration: dur,
      glyphs: glyphs,
      activeGlyph: activeGlyph,
      chars: glyphs.map(function (g) { return g.p; }),
      activeChar: activeGlyph >= 0 ? activeGlyph : cp.active,
      text: line ? (cp.text || line.s || '') : '',
      translation: translationOf(line),
      pron: pronOf(line),
      hasChars: !!(line && line.words && line.words.length),
      playing: !!(window.Player && window.Player.state && window.Player.state.playing)
    };
  }

  /* 当前播放状态（歌词页 / 可视化共用） */
  function current() {
    var p = window.Player;
    var st = p && p.state;
    if (!st) return build([], -1, 0);
    var audio = p.audio || document.querySelector('audio');
    var time = audio ? (audio.currentTime || 0) : 0;
    return build(st.lyric || [], st.lyricIndex, time);
  }

  function lineIndexAt(lines, time) {
    var lo = 0, hi = (lines || []).length - 1, found = -1;
    while (lo <= hi) {
      var mid = (lo + hi) >> 1;
      if (lines[mid].t <= time) { found = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return found;
  }

  window.XY = window.XY || {};
  XY.LyricState = {
    build: build,
    current: current,
    charsOf: splitChars,
    pronOf: pronOf,
    translationOf: translationOf,
    lineAt: lineIndexAt,
    progressOf: progressOf
  };
})();
