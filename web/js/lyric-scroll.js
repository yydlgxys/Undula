/* Undula v3 · 歌词滚动引擎
 * 1) 传统滚动容器（歌词侧栏 / 移动端全屏播放页）：用 scrollTop + 弹簧模拟平滑 / 弹性滚动；
 * 2) 一屏歌词页：不做滚动容器，直接对整条歌词轨道做 translate3d 位移，
 *    平滑模式临界阻尼（无过冲），弹性模式欠阻尼（有回弹），手动滚动时暂停自动跟随。
 */
(function () {
  'use strict';
  var X = window.XY;

  var MODES = {
    smooth: { k: 168, c: 27, snap: 0.35, snapV: 2.2 },
    elastic: { k: 200, c: 13.5, snap: 0.35, snapV: 3.0 }
  };

  /* 读取滚动模式：新键 lyricMode 优先，兼容旧键 lyricElastic / lyricSmooth */
  function mode() {
    var c = X.cfg ? X.cfg() : {};
    var m = c.lyricMode;
    if (m === 'off') return 'off';
    if (m === 'elastic') return 'elastic';
    if (m === 'smooth') return 'smooth';
    if (c.lyricElastic) return 'elastic';
    if (c.lyricSmooth === false) return 'off';
    return 'smooth';
  }
  function springsOf(m) { return MODES[m] || MODES.smooth; }

  /* ================= 传统滚动容器 ================= */
  var store = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  var states = [];

  function offsetFor(root, node) {
    var max = Math.max(0, root.scrollHeight - root.clientHeight);
    var t = node.offsetTop - root.clientHeight / 2 + node.clientHeight / 2;
    return Math.max(0, Math.min(max, t));
  }

  function scrollState(root) {
    if (!store) return null;
    var st = store.get(root);
    if (st) return st;
    st = {
      root: root, cur: root.scrollTop, vel: 0, target: root.scrollTop,
      raf: 0, last: 0, pauseUntil: 0, self: false, auto: true
    };
    var pause = function () { st.pauseUntil = Date.now() + 2600; st.vel = 0; st.auto = false; };
    root.addEventListener('wheel', pause, { passive: true });
    root.addEventListener('touchstart', pause, { passive: true });
    root.addEventListener('touchmove', pause, { passive: true });
    root.addEventListener('pointerdown', pause);
    /* 拖滚动条 / 键盘 / 触控板也会触发 scroll，忽略我们自己写进去的位移 */
    root.addEventListener('scroll', function () {
      if (st.self) { st.self = false; return; }
      st.pauseUntil = Date.now() + 2600;
      st.vel = 0;
      st.auto = false;
      st.cur = root.scrollTop;
      st.target = st.cur;
    }, { passive: true });
    store.set(root, st);
    states.push(st);
    return st;
  }

  function snapScroll(st) {
    var m = mode();
    var sp = springsOf(m);
    if (m === 'off') { st.root.scrollTop = st.target; st.cur = st.target; st.vel = 0; st.auto = true; return; }
    var diff = st.target - st.cur;
    if (Math.abs(diff) < sp.snap && Math.abs(st.vel) < sp.snapV) {
      st.cur = st.target; st.vel = 0; st.auto = true;
      st.self = true; st.root.scrollTop = st.cur;
      return;
    }
    st.self = true;
    st.root.scrollTop = st.cur;
    st.raf = requestAnimationFrame(function () { scrollTick(st); });
  }

  function scrollTick(st) {
    st.raf = 0;
    var now = performance.now();
    if (st.auto) return;
    var m = mode();
    if (m === 'off') { snapScroll(st); return; }
    var dt = st.last ? Math.min(0.05, (now - st.last) / 1000) : 0.016;
    st.last = now;
    if (Date.now() < st.pauseUntil) { st.vel = 0; st.cur = st.root.scrollTop; st.last = 0; return; }
    var sp = springsOf(m);
    var diff = st.target - st.cur;
    st.vel += (sp.k * diff - sp.c * st.vel) * dt;
    st.cur += st.vel * dt;
    snapScroll(st);
  }

  function center(root, node) {
    if (!root || !node) return;
    var m = mode();
    var t = offsetFor(root, node);
    if (m === 'off') { root.scrollTop = t; return; }
    var st = scrollState(root);
    if (!st) { root.scrollTop = t; return; }
    st.target = t;
    if (Date.now() < st.pauseUntil) return;      /* 手动滚动中：暂停自动跟随 */
    st.auto = false;
    if (!st.raf) { st.cur = root.scrollTop; st.last = 0; st.raf = requestAnimationFrame(function () { scrollTick(st); }); }
  }

  function reset(root) {
    if (!root || !store) return;
    var st = store.get(root);
    if (!st) return;
    if (st.raf) { cancelAnimationFrame(st.raf); st.raf = 0; }
    st.cur = root.scrollTop; st.target = root.scrollTop; st.vel = 0; st.auto = true;
  }

  /* ================= 一屏歌词轨道（translate3d） ================= */
  function makeStage(root, opts) {
    opts = opts || {};
    var wrap = root.parentElement;
    var st = {
      root: root, wrap: wrap, cur: 0, vel: 0, target: 0, raf: 0, last: 0,
      paused: false, pauseAt: 0, index: -1, auto: true, bound: false,
      onState: opts.onState || null, mode: mode(), xform: true
    };

    function emit() { if (st.onState) { try { st.onState(st.paused, st); } catch (e) {} } }

    function setXform() {
      root.style.transform = 'translate3d(0,' + st.cur.toFixed(2) + 'px,0)';
    }

    function measure(index) {
      var node = root.children[index];
      if (!node || !wrap) return 0;
      var centerY = wrap.clientHeight / 2;
      return centerY - (node.offsetTop + node.offsetHeight / 2);
    }

    function clampTarget(t) {
      var first = root.children[0];
      var last = root.children[root.children.length - 1];
      if (!first || !last || !wrap) return t;
      var centerY = wrap.clientHeight / 2;
      var min = centerY - (last.offsetTop + last.offsetHeight);   /* 末行最多贴到中间偏下 */
      var max = centerY - first.offsetTop;                        /* 首行最多贴到中间偏上 */
      if (min > max) { var mid = (min + max) / 2; min = mid; max = mid; }
      return Math.max(min, Math.min(max, t));
    }

    function follow(index, immediate) {
      st.index = index;
      var t = clampTarget(measure(index));
      st.mode = mode();
      if (immediate || st.mode === 'off') {
        st.auto = true;
        st.paused = false;
        st.vel = 0;
        st.cur = t;
        st.target = t;
        setXform();
        emit();
        return;
      }
      st.target = t;
      if (!st.auto) return;                       /* 手动浏览中，先不追 */
      st.paused = false;
      if (!st.raf) { st.last = 0; st.raf = requestAnimationFrame(tick); }
    }

    function tick() {
      st.raf = 0;
      if (!root.isConnected) return;
      var now = performance.now();
      var dt = st.last ? Math.min(0.05, (now - st.last) / 1000) : 0.016;
      st.last = now;
      var m = mode();
      st.mode = m;
      if (m === 'off') { st.cur = st.target; setXform(); return; }
      var sp = springsOf(m);
      var diff = st.target - st.cur;
      if (Math.abs(diff) < sp.snap && Math.abs(st.vel) < sp.snapV) {
        st.cur = st.target; st.vel = 0; setXform(); return;
      }
      st.vel += (sp.k * diff - sp.c * st.vel) * dt;
      st.cur += st.vel * dt;
      setXform();
      st.raf = requestAnimationFrame(tick);
    }

    function wake() {
      if (!st.raf) { st.last = 0; st.raf = requestAnimationFrame(tick); }
    }

    /* 手动浏览：暂停自动跟随，2.6 秒无操作后回弹到当前句 */
    function manual(delta) {
      if (st.mode === 'off') return;
      st.auto = false;
      st.paused = true;
      st.pauseAt = Date.now();
      st.vel = 0;
      st.cur = clampTarget(st.cur + delta);
      st.target = st.cur;
      setXform();
      emit();
      clearTimeout(st.resumeTimer);
      st.resumeTimer = setTimeout(function () {
        if (!st.paused) return;
        st.paused = false;
        st.auto = true;
        st.target = clampTarget(measure(st.index));
        emit();
        wake();
      }, 2600);
    }

    /* 「回到当前」：不依赖外部 activeIdx，直接按内部最新句索引立刻吸附 */
    function jump() {
      if (st.resumeTimer) clearTimeout(st.resumeTimer);
      st.auto = true;
      st.paused = false;
      st.vel = 0;
      st.target = clampTarget(measure(st.index));
      st.cur = st.target;
      setXform();
      emit();
    }

    function resume(immediate) {
      if (st.resumeTimer) clearTimeout(st.resumeTimer);
      st.paused = false;
      st.auto = true;
      st.target = clampTarget(measure(st.index));
      /* 「回到当前」要立刻定位到当前句，不能等弹簧慢慢追过去 */
      if (immediate) { st.vel = 0; st.cur = st.target; setXform(); }
      emit();
      wake();
    }

    function bindInteraction() {
      if (st.bound || !wrap) return;
      st.bound = true;
      function onWheel(e) {
        if (!root.children.length) return;
        e.preventDefault();
        manual(e.deltaY * (e.deltaMode === 1 ? 18 : 1));
      }
      var touchY = 0, dragging = false, startCur = 0;
      function onTouchStart(e) {
        if (e.touches.length !== 1) return;
        touchY = e.touches[0].clientY;
        startCur = st.cur;
        dragging = true;
        st.auto = false;
        st.paused = true;
        st.vel = 0;
      }
      function onTouchMove(e) {
        if (!dragging || e.touches.length !== 1) return;
        e.preventDefault();
        var dy = e.touches[0].clientY - touchY;
        st.cur = clampTarget(startCur + dy);
        st.target = st.cur;
        setXform();
        st.pauseAt = Date.now();
        emit();
      }
      function onTouchEnd() {
        if (!dragging) return;
        dragging = false;
        st.pauseAt = Date.now();
        manual(0);
      }
      var downX = 0, downY = 0, downCur = 0, downAt = 0;
      function onPointerDown(e) {
        if (e.pointerType === 'touch' || e.button !== 0) return;
        if (e.target.closest && e.target.closest('.lyr-line')) return;  /* 点歌词行 = 跳转播放位置 */
        downX = e.clientX; downY = e.clientY; downCur = st.cur; downAt = Date.now();
      }
      function onPointerMove(e) {
        if (e.pointerType === 'touch' || !downAt) return;
        if (Math.abs(e.clientY - downY) < 8 && Math.abs(e.clientX - downX) < 8) return;
        st.auto = false;
        st.paused = true;
        st.vel = 0;
        st.cur = clampTarget(downCur + (e.clientY - downY));
        st.target = st.cur;
        setXform();
        st.pauseAt = Date.now();
        emit();
      }
      function onPointerUp() {
        if (!downAt) return;
        downAt = 0;
        if (st.paused) manual(0);
      }
      wrap.addEventListener('wheel', onWheel, { passive: false });
      wrap.addEventListener('touchstart', onTouchStart, { passive: true });
      wrap.addEventListener('touchmove', onTouchMove, { passive: false });
      wrap.addEventListener('touchend', onTouchEnd);
      wrap.addEventListener('touchcancel', onTouchEnd);
      wrap.addEventListener('pointerdown', onPointerDown);
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
      st.detach = function () {
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
      };
      wrap.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowDown' || e.key === 'PageDown') { e.preventDefault(); manual(90); }
        else if (e.key === 'ArrowUp' || e.key === 'PageUp') { e.preventDefault(); manual(-90); }
        else if (e.key === 'Home') { e.preventDefault(); resume(); }
      });
    }

    function refresh() {
      if (st.index < 0) return;
      if (!st.auto) return;
      st.target = clampTarget(measure(st.index));
      wake();
    }

    function destroy() {
      if (st.raf) { cancelAnimationFrame(st.raf); st.raf = 0; }
      if (st.resumeTimer) clearTimeout(st.resumeTimer);
      if (st.detach) { st.detach(); st.detach = null; }
      st.paused = false;
    }

    bindInteraction();
    setXform();
    return {
      follow: follow,
      resume: resume,
      jump: jump,
      refresh: refresh,
      destroy: destroy,
      isPaused: function () { return st.paused; },
      current: function () { return st.cur; }
    };
  }

  /* 切页时把还在跑的滚动状态停掉，避免切页后 rAF 泄漏 */
  function stopAll() {
    states.forEach(function (st) { if (st.raf) { cancelAnimationFrame(st.raf); st.raf = 0; } });
    states = [];
  }

  window.XY = window.XY || {};
  XY.LyricScroll = {
    center: center,
    reset: reset,
    stage: makeStage,
    mode: mode,
    offsets: offsetFor,
    stopAll: stopAll
  };
})();
