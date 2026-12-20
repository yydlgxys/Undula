/* Undula v3 · 顶栏时钟 / 定时关闭软件（interaction-agent 维护）
 * 依赖：XY（core.js）、Player（可选，退出前暂停音频）
 * 挂载：app.js 启动时调用 window.XY.Clock.mount(document.getElementById('btnClock'))
 * 对外接口：XY.Clock.mount(btn) / set(minutes) / cancel() / remain() / isDesktop()
 * 定时到点：Electron 走 preload 暴露的 xy:app-quit 通道退出；网页版弹窗提示不可用。
 */
(function () {
  'use strict';
  var X = window.XY;
  if (!X) return;

  var POP_ID = 'clock';
  var PRESETS = [15, 30, 60, 90];
  var state = {
    btn: null,
    badge: null,
    pop: null,
    minutes: 0,
    endAt: 0,
    tick: null
  };

  function isDesktop() {
    return !!(window.__APP_BOOT__ && window.__APP_BOOT__.isElectron) || !!window.xyDesktop;
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function fmtRemain(ms) {
    var sec = Math.max(0, Math.ceil(ms / 1000));
    var h = Math.floor(sec / 3600);
    var m = Math.floor((sec % 3600) / 60);
    var s = sec % 60;
    if (h > 0) return h + ':' + pad2(m) + ':' + pad2(s);
    return pad2(m) + ':' + pad2(s);
  }
  function remain() {
    return state.endAt ? Math.max(0, state.endAt - Date.now()) : 0;
  }
  function quitApp() {
    var d = window.xyDesktop || {};
    var fn = (d.shortcuts && d.shortcuts.quit) || d.quitApp || d.quit || (d.system && d.system.quit);
    if (typeof fn !== 'function') return false;
    try {
      var p = fn();
      if (p && p.catch) p.catch(function () {});
      return true;
    } catch (e) {
      return false;
    }
  }

  /* ---------- 按钮与剩余时间 ---------- */
  function badgeText(ms) {
    return fmtRemain(ms);
  }
  function refresh() {
    var btn = state.btn;
    var badge = state.badge;
    var ms = remain();
    if (btn) {
      btn.classList.toggle('xy-has-timer', ms > 0);
      btn.title = ms > 0 ? ('定时关闭（剩余 ' + fmtRemain(ms) + '）') : '定时关闭';
      btn.setAttribute('aria-label', ms > 0 ? ('定时关闭，剩余 ' + fmtRemain(ms)) : '定时关闭');
    }
    if (badge) {
      badge.hidden = !(ms > 0);
      if (ms > 0) badge.textContent = badgeText(ms);
    }
    paintPop();
  }
  function startTick() {
    stopTick();
    state.tick = setInterval(function () {
      if (!state.endAt) { stopTick(); return; }
      if (Date.now() >= state.endAt) { fire(); return; }
      refresh();
    }, 1000);
  }
  function stopTick() {
    if (state.tick) { clearInterval(state.tick); state.tick = null; }
  }

  /* ---------- 定时设置 ---------- */
  function setTimer(minutes) {
    var min = Math.round(Number(minutes));
    if (!min || min < 1 || min > 1440) {
      X.toast('请输入 1 到 1440 分钟', 'err');
      return 0;
    }
    state.minutes = min;
    state.endAt = Date.now() + min * 60000;
    X.saveCfg({ sleepMinutes: min });
    startTick();
    refresh();
    if (state.pop) renderPop();
    X.toast('将在 ' + min + ' 分钟后关闭软件');
    return min;
  }
  function cancelTimer(silent) {
    var had = !!state.endAt;
    stopTick();
    state.minutes = 0;
    state.endAt = 0;
    X.saveCfg({ sleepMinutes: 0 });
    refresh();
    if (state.pop) renderPop();
    if (had && !silent) X.toast('已取消定时关闭');
    else if (!had && !silent) X.toast('当前没有定时关闭');
  }
  function fire() {
    stopTick();
    state.minutes = 0;
    state.endAt = 0;
    X.saveCfg({ sleepMinutes: 0 });
    refresh();
    closePop();
    try {
      if (window.Player && Player.audio) Player.audio.pause();
    } catch (e) {}
    if (quitApp()) {
      X.toast('定时关闭：正在退出 Undula', '', 4000);
      return;
    }
    X.modal({
      html: '<div class="modal-head"><b>定时关闭</b><button class="icon-btn sm" data-close="1"><svg class="ico"><use href="#i-close"></use></svg></button></div>' +
        '<div class="modal-body"><p class="hint" style="line-height:1.9">当前为网页版，无法关闭软件。桌面版会在到点时直接退出。</p></div>' +
        '<div class="modal-foot"><button class="btn small solid" data-ok="1">知道了</button></div>',
      onMount: function (m) {
        var close = function () { X.closeModal(); };
        var c = m.querySelector('[data-close]');
        if (c) c.onclick = close;
        var ok = m.querySelector('[data-ok]');
        if (ok) ok.onclick = close;
      }
    });
    X.toast('定时关闭已到（网页版无法关闭软件）', '', 3600);
  }

  /* ---------- 弹层 ---------- */
  function placePop() {
    var pop = state.pop;
    var btn = state.btn;
    if (!pop || !btn) return;
    pop.style.left = '0px';
    pop.style.top = '0px';
    var r = btn.getBoundingClientRect();
    var w = pop.offsetWidth;
    var h = pop.offsetHeight;
    var vw = window.innerWidth;
    var vh = window.innerHeight;
    var pad = 8;
    var left = r.right - w;
    if (left < pad) left = pad;
    if (left + w > vw - pad) left = Math.max(pad, vw - w - pad);
    var top = r.bottom + 8;
    if (top + h > vh - pad) top = Math.max(pad, r.top - h - 8);
    pop.style.left = Math.round(left) + 'px';
    pop.style.top = Math.round(top) + 'px';
  }
  function renderPop() {
    var pop = state.pop;
    if (!pop) return;
    var ms = remain();
    var active = state.minutes || 0;
    var html = '<div class="xy-pop-head"><b>定时关闭</b><span class="xy-clock-status">' +
      X.esc(ms > 0 ? ('剩余 ' + fmtRemain(ms)) : '未开启') + '</span></div><div class="xy-pop-list">';
    PRESETS.forEach(function (min) {
      html += '<button type="button" class="xy-pop-item' + (active === min ? ' on' : '') + '" data-min="' + min + '">' + min + ' 分钟</button>';
    });
    html += '<button type="button" class="xy-pop-item" data-custom="1">自定义…</button>' +
      '<div class="xy-pop-sep"></div>' +
      '<button type="button" class="xy-pop-item' + (ms > 0 ? '' : ' is-disabled') + '" data-cancel="1"' + (ms > 0 ? '' : ' disabled') + '>取消定时</button>' +
      '</div>' + (isDesktop() ? '' : '<div class="xy-pop-foot">网页版无法关闭软件</div>');
    pop.innerHTML = html;
    placePop();
  }
  function paintPop() {
    var pop = state.pop;
    if (!pop) return;
    var ms = remain();
    var status = pop.querySelector('.xy-clock-status');
    if (status) status.textContent = ms > 0 ? ('剩余 ' + fmtRemain(ms)) : '未开启';
    var active = state.minutes || 0;
    Array.prototype.forEach.call(pop.querySelectorAll('[data-min]'), function (btn) {
      btn.classList.toggle('on', Number(btn.getAttribute('data-min')) === active);
    });
    var cancel = pop.querySelector('[data-cancel]');
    if (cancel) {
      cancel.disabled = !(ms > 0);
      cancel.classList.toggle('is-disabled', !(ms > 0));
    }
  }
  function openPop() {
    if (!state.btn) return;
    closePop();
    var pop = document.createElement('div');
    pop.className = 'xy-pop xy-clock';
    pop.setAttribute('role', 'menu');
    document.body.appendChild(pop);
    state.pop = pop;
    renderPop();
    requestAnimationFrame(function () { pop.classList.add('open'); });
    pop.addEventListener('click', function (e) {
      var preset = e.target.closest('[data-min]');
      if (preset) { closePop(); setTimer(Number(preset.getAttribute('data-min'))); return; }
      if (e.target.closest('[data-custom]')) { closePop(); openCustom(); return; }
      if (e.target.closest('[data-cancel]')) { closePop(); cancelTimer(false); }
    });
    try { document.dispatchEvent(new CustomEvent('xy:pop-open', { detail: { id: POP_ID } })); } catch (e) {}
  }
  function closePop() {
    var pop = state.pop;
    state.pop = null;
    if (!pop) return;
    pop.classList.remove('open');
    setTimeout(function () {
      if (pop.parentNode) pop.parentNode.removeChild(pop);
    }, 140);
  }
  function togglePop() {
    if (state.pop) closePop();
    else openPop();
  }

  /* ---------- 自定义分钟 ---------- */
  function openCustom() {
    var val = state.minutes || 30;
    X.modal({
      html: '<div class="modal-head"><b>自定义定时</b><button class="icon-btn sm" data-close="1"><svg class="ico"><use href="#i-close"></use></svg></button></div>' +
        '<div class="modal-body"><div class="field"><label>关闭软件的时间（分钟）</label>' +
        '<div class="xy-stepper"><button type="button" class="xy-stepper-btn" data-step="-1" aria-label="减少一分钟">−</button>' +
        '<input class="xy-stepper-input" id="xyClockMin" type="text" inputmode="numeric" autocomplete="off" value="' + val + '" aria-label="分钟数">' +
        '<button type="button" class="xy-stepper-btn" data-step="1" aria-label="增加一分钟">+</button></div></div>' +
        '<p class="hint">到时关闭软件；网页版会提示不可用。</p></div>' +
        '<div class="modal-foot"><button class="btn small" data-cancel="1">取消</button>' +
        '<button class="btn small solid" data-ok="1">确定</button></div>',
      onMount: function (m) {
        var input = m.querySelector('#xyClockMin');
        function clampVal(n) { n = Math.round(Number(n)); if (!isFinite(n)) n = 1; return Math.max(1, Math.min(1440, n)); }
        function stepBy(delta) {
          input.value = String(clampVal((Number(input.value) || 1) + delta));
          try { input.focus(); input.select(); } catch (e) {}
        }
        Array.prototype.forEach.call(m.querySelectorAll('[data-step]'), function (b) {
          b.onclick = function () { stepBy(Number(b.getAttribute('data-step')) || 0); };
        });
        input.addEventListener('input', function () {
          input.value = input.value.replace(/[^0-9]/g, '').slice(0, 4);
        });
        function done() { X.closeModal(); }
        var close = m.querySelector('[data-close]');
        if (close) close.onclick = done;
        var cancel = m.querySelector('[data-cancel]');
        if (cancel) cancel.onclick = done;
        var ok = m.querySelector('[data-ok]');
        setTimeout(function () {
          try { input.focus(); input.select(); } catch (e) {}
        }, 60);
        if (ok) ok.onclick = function () {
          var v = Math.round(Number(input.value));
          if (!v || v < 1 || v > 1440) {
            X.toast('请输入 1 到 1440 之间的分钟数', 'err');
            input.focus();
            return;
          }
          done();
          setTimer(v);
        };
        if (input) input.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' && ok) { e.preventDefault(); ok.click(); }
        });
      }
    });
  }

  /* ---------- 挂载 ---------- */
  function mount(btn) {
    if (!btn) return null;
    state.btn = btn;
    if (btn.__xyClockMounted) { refresh(); return XY.Clock; }
    btn.__xyClockMounted = true;
    btn.classList.add('xy-clock-btn');
    var badge = document.createElement('span');
    badge.className = 'xy-clock-badge';
    badge.hidden = true;
    btn.appendChild(badge);
    state.badge = badge;
    btn.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      togglePop();
    });
    refresh();
    return XY.Clock;
  }

  document.addEventListener('pointerdown', function (e) {
    if (state.pop && !state.pop.contains(e.target) && !(state.btn && state.btn.contains(e.target))) closePop();
  }, true);
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && state.pop) closePop();
  }, true);
  document.addEventListener('xy:pop-open', function (e) {
    if (e && e.detail && e.detail.id !== POP_ID && state.pop) closePop();
  });
  window.addEventListener('resize', function () { if (state.pop) closePop(); }, true);
  window.addEventListener('blur', function () { if (state.pop) closePop(); });
  document.addEventListener('scroll', function () { if (state.pop) closePop(); }, true);

  X.Clock = {
    mount: mount,
    set: setTimer,
    cancel: cancelTimer,
    remain: remain,
    isDesktop: isDesktop,
    open: openPop,
    close: closePop
  };
})();
