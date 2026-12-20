/* Undula v3 · 队列拖拽（shell-agent 维护）
 * 在队列列表 #queueList 上实现长按 500ms 且位移 < 6px 进入拖动重排；
 * 拖动时实时调整 DOM 顺序，松开后重排 Player.state.queue、调用 Player.renderQueue
 * 并保存到 X.keys.queue；指针进入列表可视区顶部/底部 40px 时自动滚动。
 * 不修改 player.js：只包装 Player.renderQueue（外部重绘时保持拖动可用）。
 */
(function () {
  'use strict';
  var X = window.XY;

  var HOLD_MS = 500;      /* 长按判定时间 */
  var MOVE_TOL = 6;       /* 长按前允许的最大位移 */
  var EDGE = 40;          /* 自动滚动触发区 */
  var SCROLL_STEP = 9;    /* 每帧滚动像素 */
  var SCROLL_FRAME = 16;

  var list = null;
  var pressTimer = null;
  var dragging = false;
  var dragRow = null;
  var dragOrigOrder = null;
  var startX = 0;
  var startY = 0;
  var lastY = 0;
  var scrollDir = 0;
  var scrollTimer = null;
  var suppressClick = false;
  var selectBlock = null;

  function state() { return (window.Player && window.Player.state) ? window.Player.state : null; }
  function rows() {
    if (!list) return [];
    return Array.prototype.slice.call(list.querySelectorAll('.row[data-qi]'));
  }
  function onList(node) { return !!(list && node && list.contains(node)); }

  function bind() {
    list = document.getElementById('queueList');
    if (!list || list.__undulaQueueDrag) return;
    list.__undulaQueueDrag = true;
    list.addEventListener('pointerdown', onDown);
    list.addEventListener('pointermove', onMove);
    list.addEventListener('pointerup', onUp);
    list.addEventListener('pointercancel', onCancel);
    list.addEventListener('contextmenu', function (e) {
      if (dragging || pressTimer) e.preventDefault();
    });
    list.addEventListener('dragstart', function (e) { e.preventDefault(); });
    /* 拖动结束后吞掉紧随其后的 click，避免误触播放 */
    list.addEventListener('click', function (e) {
      if (!suppressClick) return;
      suppressClick = false;
      e.stopPropagation();
      e.preventDefault();
    }, true);
    wrapRenderQueue();
    decorate();
  }

  /* 每次重绘后给行加标记，禁止浏览器原生拖拽，避免与自定义拖拽冲突 */
  function decorate() {
    if (!list) return;
    var arr = rows();
    for (var i = 0; i < arr.length; i++) arr[i].setAttribute('draggable', 'false');
  }

  /* 包装 Player.renderQueue：外部入口触发重绘时同步移除拖动态 */
  function wrapRenderQueue() {
    var P = window.Player;
    if (!P || typeof P.renderQueue !== 'function' || P.renderQueue.__undulaQueueDrag) return;
    var orig = P.renderQueue;
    var wrapped = function () {
      if (dragging) endDrag(false);
      var out = orig.apply(P, arguments);
      decorate();
      return out;
    };
    wrapped.__undulaQueueDrag = true;
    P.renderQueue = wrapped;
  }

  function clearPress() {
    if (pressTimer) {
      clearTimeout(pressTimer);
      pressTimer = null;
    }
    if (dragRow) dragRow.classList.remove('q-press');
    var pressed = list ? list.querySelector('.row.q-press') : null;
    if (pressed) pressed.classList.remove('q-press');
  }

  function onDown(e) {
    if (e.button !== undefined && e.button !== 0) return;
    var row = e.target.closest ? e.target.closest('.row[data-qi]') : null;
    if (!row || !onList(row)) return;
    if (e.target.closest('button, a, input, textarea, select')) return;
    var s = state();
    if (!s || s.queueManage) return; /* 管理模式保留勾选行为 */
    clearPress();
    dragging = false;
    dragRow = null;
    startX = e.clientX;
    startY = e.clientY;
    lastY = e.clientY;
    row.classList.add('q-press');
    var pointerId = e.pointerId;
    pressTimer = setTimeout(function () {
      pressTimer = null;
      startDrag(row, pointerId);
    }, HOLD_MS);
    /* 不要在这里捕获指针：否则 pointerup/click 的 target 会变成列表本身，
     * 导致普通单击无法命中 .row[data-qi]（表现为队列点歌没反应）。长按进入拖动时再捕获。 */
  }

  function onMove(e) {
    if (!pressTimer && !dragging) return;
    lastY = e.clientY;
    var dx = e.clientX - startX;
    var dy = e.clientY - startY;
    if (pressTimer) {
      if (Math.sqrt(dx * dx + dy * dy) > MOVE_TOL) clearPress();
      return;
    }
    if (!dragging) return;
    if (e.cancelable) e.preventDefault();
    moveTo(e.clientY);
    updateEdge(e.clientY);
  }

  function startDrag(row, pointerId) {
    var s = state();
    if (!s || !onList(row)) return;
    dragging = true;
    dragRow = row;
    dragOrigOrder = rows().map(function (r) { return Number(r.getAttribute('data-qi')); });
    row.classList.remove('q-press');
    row.classList.add('q-dragging');
    list.classList.add('q-drag-on');
    document.body.classList.add('q-dragging');
    selectBlock = function (ev) { if (ev.cancelable) ev.preventDefault(); };
    document.addEventListener('selectstart', selectBlock, true);
    document.addEventListener('dragstart', selectBlock, true);
    try { if (pointerId != null) list.setPointerCapture(pointerId); } catch (err) {}
    startScrollLoop();
  }

  /* 指针越过相邻行的上/下边界时与相邻行交换，快速移动也会连续交换 */
  function moveTo(clientY) {
    if (!dragRow || !dragRow.isConnected) return;
    var guard = 0;
    while (guard++ < 60) {
      var box = dragRow.getBoundingClientRect();
      if (clientY < box.top) {
        var prev = dragRow.previousElementSibling;
        if (prev && prev.classList.contains('row')) { list.insertBefore(dragRow, prev); continue; }
      } else if (clientY > box.bottom) {
        var next = dragRow.nextElementSibling;
        if (next && next.classList.contains('row')) { list.insertBefore(next, dragRow); continue; }
      }
      break;
    }
  }

  function updateEdge(clientY) {
    if (!list) return;
    var box = list.getBoundingClientRect();
    var dir = 0;
    if (clientY < box.top + EDGE) dir = -1;
    else if (clientY > box.bottom - EDGE) dir = 1;
    scrollDir = dir;
    list.classList.toggle('q-edge-top', dir < 0);
    list.classList.toggle('q-edge-bottom', dir > 0);
  }

  function startScrollLoop() {
    if (scrollTimer) return;
    scrollTimer = setInterval(function () {
      if (!dragging || !dragRow || !dragRow.isConnected) {
        stopScrollLoop();
        if (dragging && (!dragRow || !dragRow.isConnected)) endDrag(false);
        return;
      }
      if (!scrollDir) return;
      var before = list.scrollTop;
      list.scrollTop = before + scrollDir * SCROLL_STEP;
      if (list.scrollTop !== before) moveTo(lastY);
    }, SCROLL_FRAME);
  }
  function stopScrollLoop() {
    if (scrollTimer) {
      clearInterval(scrollTimer);
      scrollTimer = null;
    }
    scrollDir = 0;
    if (list) {
      list.classList.remove('q-edge-top');
      list.classList.remove('q-edge-bottom');
    }
  }

  function cleanup() {
    dragging = false;
    if (dragRow) dragRow.classList.remove('q-dragging');
    dragRow = null;
    if (list) list.classList.remove('q-drag-on');
    document.body.classList.remove('q-dragging');
    if (selectBlock) {
      document.removeEventListener('selectstart', selectBlock, true);
      document.removeEventListener('dragstart', selectBlock, true);
      selectBlock = null;
    }
    stopScrollLoop();
  }

  function onUp() {
    clearPress();
    if (dragging) endDrag(true);
  }
  function onCancel() {
    clearPress();
    if (dragging) endDrag(false);
  }

  function endDrag(commit) {
    if (!dragging) return;
    var s = state();
    var newOrder = rows().map(function (r) { return Number(r.getAttribute('data-qi')); });
    var orig = dragOrigOrder || [];
    cleanup();
    if (!commit || !s) {
      if (window.Player) window.Player.renderQueue();
      return;
    }
    var changed = newOrder.length !== orig.length;
    if (!changed) {
      for (var i = 0; i < newOrder.length; i++) {
        if (newOrder[i] !== orig[i]) { changed = true; break; }
      }
    }
    if (!changed) {
      if (window.Player) window.Player.renderQueue();
      return;
    }
    var newQueue = [];
    for (var j = 0; j < newOrder.length; j++) {
      var song = s.queue[newOrder[j]];
      if (song) newQueue.push(song);
    }
    if (newQueue.length !== s.queue.length) {
      if (window.Player) window.Player.renderQueue();
      return;
    }
    s.queue = newQueue;
    var cur = s.track;
    var idx = cur ? newQueue.indexOf(cur) : -1;
    if (idx >= 0) s.index = idx;
    else if (s.index >= newQueue.length) s.index = newQueue.length - 1;
    s.queueSel = {};
    if (window.Player) window.Player.renderQueue();
    persist();
    suppressClick = true;
    setTimeout(function () { suppressClick = false; }, 400);
    try { document.dispatchEvent(new CustomEvent('xy:queue', { detail: newQueue })); } catch (e) {}
  }

  function persist() {
    var s = state();
    if (!s) return;
    var saved = X.readJSON(X.keys.queue, {}) || {};
    saved.queue = s.queue;
    saved.index = s.index;
    saved.repeat = s.repeat;
    saved.track = s.track;
    saved.savedAt = Date.now();
    X.writeJSON(X.keys.queue, saved);
  }

  function init() {
    bind();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
  /* 队列可能被整体重建（例如模块替换 DOM），确保监听仍挂在同一个列表节点上 */
  document.addEventListener('xy:queue', function () {
    var node = document.getElementById('queueList');
    if (node && node !== list) {
      list = null;
      bind();
    }
  });
})();
