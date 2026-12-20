/* Undula · 登录态自动续期：启动先静默续期，之后按间隔续期 */
(function () {
  'use strict';
  var X = window.XY;
  var KEY = 'undula.session.refresh.v1';
  var REFRESH_AFTER = 6 * 3600 * 1000;   // 6 小时未续期就再续一次
  var TICK = 20 * 60 * 1000;             // 每 20 分钟检查
  var busy = false;
  var started = false;
  var bootDone = false;

  function lastAt() { return Number(X.readJSON(KEY, 0)) || 0; }
  function mark() { X.writeJSON(KEY, Date.now()); }

  function refresh(force) {
    if (!window.API || !API.isLoggedIn()) return Promise.resolve(false);
    if (busy) return Promise.resolve(false);
    var age = Date.now() - lastAt();
    if (!force && age < REFRESH_AFTER) return Promise.resolve(false);
    busy = true;
    return API.refreshLogin().then(function (ok) {
      busy = false;
      if (ok) mark();
      return ok;
    }, function () {
      busy = false;
      return false;
    });
  }

  /* 启动时会话里已有登录 Cookie：不等用户操作，先静默续期一次；
   * 续期失败不清登录态，交给 API.verifySession 再做账号校验。 */
  function bootRefresh() {
    if (bootDone) return;
    bootDone = true;
    if (!window.API || !API.isLoggedIn()) return;
    refresh(true);
  }

  function start() {
    if (started) return;
    started = true;
    setTimeout(bootRefresh, 400);
    setInterval(function () { refresh(false); }, TICK);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') refresh(false);
    });
    window.addEventListener('focus', function () { refresh(false); });
    document.addEventListener('xy:login', function () { mark(); });
  }

  window.XY = window.XY || {};
  XY.SessionKeepAlive = {
    refresh: refresh,
    refreshNow: function () { return refresh(true); },
    bootRefresh: bootRefresh,
    mark: mark,
    lastAt: lastAt,
    start: start
  };
  window.__XY_SESSION_KEEPALIVE__ = start;
})();
