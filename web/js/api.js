/* Undula · 接口层 */
(function () {
  'use strict';
  var X = window.XY;

  /* 账号修改类失败的统一说明文案 */
  var ACCOUNT_FAIL_TIP = '这是正常现象，且不会影响网易云音乐 App 及账号的正常使用';
  /* 所有在线歌曲在界面上统一显示这一来源名 */
  var SOURCE_LABEL = '网易云官方接口';

  /* ================= 会话 ================= */
  var session = X.readJSON(X.keys.session, { cookie: '', userId: 0, guest: false, profile: null });
  if (!session || typeof session !== 'object') session = { cookie: '', userId: 0, guest: false, profile: null };

  function getSession() { return session; }
  function emitSession() {
    try { document.dispatchEvent(new CustomEvent('xy:session', { detail: session })); } catch (e) {}
  }
  function saveSession(patch) {
    Object.assign(session, patch || {});
    X.writeJSON(X.keys.session, session);
    emitSession();
    return session;
  }
  function clearSession() {
    session = { cookie: '', userId: 0, guest: false, profile: null };
    X.writeJSON(X.keys.session, session);
    emitSession();
  }
  function isLoggedIn() { return !!(session.cookie && !session.guest && session.userId); }

  function ApiError(payload) {
    this.name = 'ApiError';
    this.code = payload && payload.code;
    this.message = (payload && (payload.msg || payload.message)) || ('接口错误 ' + (this.code || ''));
    this.body = payload && payload.body;
  }
  ApiError.prototype = Object.create(Error.prototype);

  function markRefresh() {
    if (window.XY && XY.SessionKeepAlive && XY.SessionKeepAlive.mark) {
      try { XY.SessionKeepAlive.mark(); } catch (e) {}
    }
  }

  /* ================= Cookie 格式清洗 ================= */
  /* 粘贴来源可能有 "Cookie:" 前缀、换行、制表符、全角分号；
   * 统一成 "k=v; k=v"，丢弃无键无值的碎片，同名键保留第一个。 */
  function cleanCookie(raw) {
    if (raw == null) return '';
    var text = String(raw).replace(/^\uFEFF/, '');
    text = text.replace(/^\s*cookie\s*[:：]\s*/i, '');
    text = text.replace(/\r\n?/g, ';').replace(/\n/g, ';').replace(/\t/g, ';');
    text = text.replace(/：/g, '=').replace(/[，,；]/g, ';');
    var parts = text.split(';');
    var seen = {};
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i].replace(/^\s+|\s+$/g, '');
      if (!p) continue;
      var eq = p.indexOf('=');
      if (eq <= 0) continue;
      var key = p.slice(0, eq).replace(/\s/g, '');
      var val = p.slice(eq + 1).replace(/^\s+|\s+$/g, '');
      if (!key || !val) continue;
      if (!/^[A-Za-z0-9_.\-|$]+$/.test(key)) continue;
      if (Object.prototype.hasOwnProperty.call(seen, key)) continue;
      seen[key] = true;
      out.push(key + '=' + val);
    }
    return out.join('; ');
  }
  function hasMusicU(cookie) { return /(^|;\s*)MUSIC_U=/.test(String(cookie || '')); }

  /* ================= 地址与容灾 ================= */
  function configRemote() { return String(X.cfg().remoteBase || 'https://zm.wwoyun.cn').replace(/\/+$/, ''); }
  function trimBase(b) { return String(b || '').replace(/\/+$/, ''); }
  function isLocalService(base) {
    var b = String(base || '');
    if (!b) return false;
    if (b === '/api') return true;
    if (/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\]|0\.0\.0\.0)(:\d+)?/i.test(b)) return true;
    if (X.cfg().mode === 'custom' && /^https?:\/\/(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(b)) return true;
    return false;
  }
  var net = { remote: false, notified: false, localBase: '', timer: null, failures: 0 };

  function currentBase() {
    if (net.remote && X.cfg().autoFallback !== false) {
      var rb = configRemote();
      if (rb && rb !== trimBase(X.baseUrl())) return rb;
    }
    return X.baseUrl();
  }

  function enterRemote(base) {
    if (!net.localBase) net.localBase = base || X.baseUrl();
    net.remote = true;
    net.failures = 0;
    if (!net.notified) {
      net.notified = true;
      X.toast('本地服务连接失败，已切换到公共服务器', '', 3600);
    }
    startRecover();
    try { document.dispatchEvent(new CustomEvent('xy:server', { detail: { mode: 'remote' } })); } catch (e) {}
  }
  function leaveRemote() {
    if (!net.remote) return;
    net.remote = false;
    net.notified = false;
    net.failures = 0;
    if (net.timer) { clearInterval(net.timer); net.timer = null; }
    X.toast('本地服务已恢复', '', 2200);
    try { document.dispatchEvent(new CustomEvent('xy:server', { detail: { mode: 'local' } })); } catch (e) {}
  }
  /* 公共服务器模式下定时探测本地服务，恢复后自动切回 */
  function startRecover() {
    if (net.timer) return;
    net.timer = setInterval(function () {
      if (X.cfg().autoFallback === false) {
        // 用户关闭自动切换：停止探测，回到配置的服务器
        net.remote = false;
        net.notified = false;
        clearInterval(net.timer);
        net.timer = null;
        return;
      }
      var lb = net.localBase || X.baseUrl();
      if (!lb || net.remote !== true) return;
      fetchVersion(lb).then(function () {
        leaveRemote();
      }).catch(function () {});
    }, 45000);
  }
  function probeLocalOnce() {
    var lb = net.localBase || X.baseUrl();
    if (!lb) return;
    fetchVersion(lb).then(function () { leaveRemote(); }).catch(function () {});
  }

  function isNetError(err) {
    if (!err) return false;
    if (err.name === 'AbortError') return true;
    var c = err.code;
    if (c === -1 || c === -2 || c === -3 || c === -4) return true;
    if (typeof c === 'number' && c >= 500 && c < 600) return true;
    return false;
  }

  function buildUrl(path, params, base) {
    var b = base || X.baseUrl();
    if (!b) throw new ApiError({ code: -1, msg: '尚未配置服务器地址' });
    var q = X.qs(params);
    return b + (path.charAt(0) === '/' ? path : '/' + path) + (q ? (path.indexOf('?') >= 0 ? '&' : '?') + q : '');
  }

  /* 网易云业务弹窗（如 /follow 返回 code 250 + dialog）：保留服务端原因，统一附带正常现象说明 */
  function showServerDialog(dialog) {
    if (!dialog || typeof dialog !== 'object') return;
    var title = dialog.title || '友情提示';
    var sub = dialog.subtitle || dialog.message || '';
    var html = '<div class="modal-head"><b>' + X.esc(title) + '</b>' +
      '<button class="icon-btn sm" data-close="1"><svg class="ico"><use href="#i-close"></use></svg></button></div>' +
      '<div class="modal-body">' +
      '<div class="error-text" style="font-size:13px;line-height:1.95">' + X.esc(sub) + '</div>' +
      '<div class="hint" style="margin-top:14px;line-height:1.9;color:var(--gold-2)">' + X.esc(ACCOUNT_FAIL_TIP) + '。稍等几分钟再操作，或直接在网易云音乐 App 内完成该操作即可。</div>' +
      '</div>' +
      '<div class="modal-foot"><button class="btn small solid" data-ok="1" type="button">知道了</button></div>';
    X.modal({
      html: html,
      onMount: function (m) {
        m.querySelector('[data-close]').onclick = function () { X.closeModal(); };
        m.querySelector('[data-ok]').onclick = function () { X.closeModal(); };
      }
    });
  }

  /* ================= 账号修改类失败的统一提示 ================= */
  var failDialogAt = 0;
  var GET_ACTION_RE = /^\/(like|follow|comment\/like|scrobble|star\/update|subscribe|subscribe\/artist)$/;
  var POST_ACTION_RE = /^\/(comment|hug\/comment|comment\/hug|send\/|playlist\/(create|update|tracks|del|subscribe)|user\/(update|nickname|signature|avatar|bindings|follow)|event\/forward|activate(\/|$)|cloud|dj\/sub|share\/resource)\b/;
  function isAccountAction(path, method) {
    if (!path) return false;
    if (method === 'POST' && POST_ACTION_RE.test(path)) return true;
    return GET_ACTION_RE.test(path);
  }
  function showAccountFailDialog(err) {
    if (!err || err.dialogShown) return;
    if (Date.now() - failDialogAt < 6000) return;
    failDialogAt = Date.now();
    var reason = X.errText(err);
    if (reason && reason.length > 220) reason = reason.slice(0, 220) + '…';
    X.errorDialog('操作未成功', { message: reason + '\n' + ACCOUNT_FAIL_TIP });
  }
  function maybeAccountFail(path, method, opts, err) {
    if (!err || err.dialogShown) return;
    if (opts && opts.silent) return;
    if (!isLoggedIn()) return;
    if (err.code === 301) return;
    if (!isAccountAction(path, method)) return;
    showAccountFailDialog(err);
  }

  /* ================= 请求 ================= */
  var inflight = {};

  function toApiError(err) {
    if (err instanceof ApiError) return err;
    if (err && err.name === 'AbortError') return new ApiError({ code: -2, msg: '请求超时' });
    if (err && err.code === -1) return err;
    return new ApiError({ code: -1, msg: '网络异常：' + (err && err.message ? err.message : '无法连接服务器') });
  }

  function sendOnce(path, params, opts, base) {
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, opts.timeout || 15000);
    var method = (opts.method || 'GET').toUpperCase();
    var url = buildUrl(path, method === 'GET' ? params : {}, base);

    var init = {
      method: method,
      signal: ctrl ? ctrl.signal : undefined,
      credentials: 'omit',
      cache: 'no-store',
      headers: { Accept: 'application/json, text/plain, */*' }
    };
    if (method !== 'GET') {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(params);
    }

    return fetch(url, init).then(function (res) {
      return res.text().then(function (text) {
        var body;
        try { body = text ? JSON.parse(text) : {}; }
        catch (e) { body = { code: res.status, msg: '返回内容不是 JSON', raw: text.slice(0, 500) }; }
        if (res.status === 301) throw new ApiError({ code: 301, msg: '需要登录' });
        if (res.status >= 400 && body && typeof body.code !== 'number') body.code = res.status;
        var code = body && typeof body.code === 'number' ? body.code : 200;
        if (body && body.dialog && typeof body.dialog === 'object') {
          showServerDialog(body.dialog);
          if (code !== 200) {
            var dlgErr = new ApiError(body);
            dlgErr.dialogShown = true;
            throw dlgErr;
          }
        }
        if (code === 301) throw new ApiError({ code: 301, msg: '需要登录' });
        if (code === -462) throw new ApiError({ code: -462, msg: '请求被风控拦截，请稍后重试' });
        // 二维码扫码状态是业务状态码（800 过期 / 801 等待 / 802 待确认 / 803 成功 / 8821 风控），
        // 必须原样返回给轮询逻辑，不能当成 HTTP 错误抛异常，否则永远看不到「已扫码 / 授权成功」。
        if (code === 800 || code === 801 || code === 802 || code === 803 || code === 8821) return body;
        if (code >= 400) throw new ApiError(body);
        return body;
      });
    }).catch(function (err) {
      throw toApiError(err);
    }).finally(function () {
      clearTimeout(timer);
    });
  }

  /* 发送并处理容灾：Electron 代理直连 → 本地服务失败切公共服务器 */
  function attempt(path, params, opts, base) {
    return sendOnce(path, params, opts, base).catch(function (err) {
      // 1) Electron 代理失败：改直连主进程告知的真实接口端口
      if (base === '/api' && !opts.__direct && isNetError(err) && window.xyDesktop && window.xyDesktop.status) {
        return window.xyDesktop.status().then(function (st) {
          if (!st || !st.apiBase) throw err;
          var direct = Object.assign({}, opts, { base: st.apiBase, __direct: true });
          return attempt(path, params, direct, st.apiBase);
        });
      }
      // 2) 本地 / 自建服务不可用：自动切到配置的公共服务器重试一次
      if (isNetError(err) && !opts.__remote && X.cfg().autoFallback !== false && isLocalService(base)) {
        var rb = configRemote();
        if (rb && rb !== trimBase(base)) {
          enterRemote(base);
          var viaRemote = Object.assign({}, opts, { base: rb, __remote: true });
          return attempt(path, params, viaRemote, rb).catch(function (e2) {
            net.failures += 1;
            if (net.failures >= 2) probeLocalOnce();
            throw e2;
          });
        }
      }
      throw err;
    });
  }

  function request(path, params, opts) {
    opts = opts || {};
    params = Object.assign({}, params || {});
    var base = opts.base || currentBase();
    if (session.cookie && !params.cookie && !opts.noCookie) params.cookie = session.cookie;
    if (opts.timestamp) params.timestamp = Date.now();
    var key = base + path + JSON.stringify(params);
    if (inflight[key] && !opts.force) return inflight[key];

    var method = (opts.method || 'GET').toUpperCase();
    var t0 = Date.now();
    var p = attempt(path, params, opts, base).then(function (body) {
      if (window.DevLog) window.DevLog.push({ type: 'api', method: method, path: path, status: 'ok', code: body && body.code, ms: Date.now() - t0 });
      return body;
    }, function (err) {
      if (window.DevLog) window.DevLog.push({ type: 'api', method: method, path: path, status: 'err', code: err && err.code, message: err && err.message, ms: Date.now() - t0 });
      maybeAccountFail(path, method, opts, err);
      throw err;
    }).finally(function () {
      delete inflight[key];
    });

    inflight[key] = p;
    return p;
  }

  /* ================= 游客凭证 ================= */
  var guestPromise = null;
  function ensureGuest(force) {
    if (!force && session.cookie) {
      // 已有登录 Cookie：直接复用，绝不重新注册游客覆盖它
      if (session.userId || session.guest) return Promise.resolve(session);
      // 有 Cookie 但缺少 userId（例如扫码成功但账号校验网络失败）：先尝试恢复账号信息
      return request('/user/account', { timestamp: Date.now() }, { timeout: 12000 }).then(function (b) {
        var uid = (b && b.account && b.account.id) || (b && b.profile && b.profile.userId);
        if (uid) saveSession({ userId: uid, profile: (b && b.profile) || session.profile, guest: false });
        return session;
      }).catch(function () { return session; });
    }
    if (guestPromise) return guestPromise;
    var base = X.baseUrl();
    if (!base) return Promise.resolve(session);
    guestPromise = request('/register/anonimous', {}, { method: 'POST', base: base, noCookie: true, timeout: 15000 })
      .then(function (body) {
        if (body && body.cookie) {
          saveSession({ cookie: body.cookie, userId: body.userId || 0, guest: true });
        }
        return session;
      })
      .catch(function () {
        // 本机注册被网易云限流时，借用公共服务器的匿名凭证（仅游客身份，不含账号信息）
        var remote = configRemote();
        var cur = trimBase(base);
        if (!remote || remote === cur || X.cfg().guestFallback === false) return session;
        return fetch(remote + '/register/anonimous', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
          credentials: 'omit'
        }).then(function (r) { return r.json(); }).then(function (j) {
          if (j && j.cookie) {
            saveSession({ cookie: j.cookie, userId: j.userId || 0, guest: true, borrowed: true });
            X.toast('本机匿名凭证受限，已改用备用凭证', '', 3200);
          }
          return session;
        }).catch(function () { return session; });
      })
      .finally(function () { guestPromise = null; });
    return guestPromise;
  }

  function refreshGuest() {
    saveSession({ cookie: '', guest: false, userId: 0 });
    return ensureGuest(true);
  }

  /* ================= 登录态：静默续期 / 校验 ================= */
  function pickAccount(body) {
    if (!body) return null;
    var root = body.data && typeof body.data === 'object' ? body.data : {};
    var account = body.account || root.account || {};
    var profile = body.profile || root.profile || {};
    var uid = Number(account.id || profile.userId || body.userId || 0);
    if (!uid) return null;
    return {
      userId: uid,
      nickname: profile.nickname || account.userName || '',
      avatar: profile.avatarUrl || account.avatarUrl || '',
      profile: (profile && profile.nickname) ? profile : (profile || null)
    };
  }

  /* 用指定 Cookie 请求 /user/account */
  function accountWithCookie(cookie) {
    return request('/user/account', { cookie: cookie, timestamp: Date.now() }, { timeout: 12000, force: true }).then(function (body) {
      var acc = pickAccount(body);
      if (!acc) throw new ApiError({ code: 301, msg: 'Cookie 已失效' });
      return acc;
    });
  }
  /* 用指定 Cookie 调 /login/refresh 换新 Cookie */
  function refreshCookie(cookie) {
    return request('/login/refresh', { cookie: cookie, timestamp: Date.now() }, { timeout: 12000, force: true })
      .then(function (body) { return (body && body.cookie) ? body.cookie : ''; })
      .catch(function () { return ''; });
  }
  function loginStatus() {
    return request('/login/status', { timestamp: Date.now() }, { method: 'POST', timeout: 12000, force: true })
      .then(function (body) { return pickAccount(body) || pickAccount(body && body.data); })
      .catch(function () { return null; });
  }

  /* 校验任意 Cookie：/user/account → 失败 /login/refresh → 再校验 → 仍失败视为登录失败 */
  function checkCookie(rawCookie) {
    var cookie = cleanCookie(rawCookie);
    if (!cookie) return Promise.reject(new ApiError({ code: -1, msg: '请粘贴有效的 Cookie' }));
    if (!hasMusicU(cookie)) return Promise.reject(new ApiError({ code: -1, msg: 'Cookie 中缺少 MUSIC_U 字段，请重新复制完整 Cookie' }));
    return accountWithCookie(cookie).then(function (acc) {
      return { cookie: cookie, userId: acc.userId, nickname: acc.nickname, avatar: acc.avatar, profile: acc.profile, refreshed: false };
    }).catch(function (firstErr) {
      return refreshCookie(cookie).then(function (newCookie) {
        if (!newCookie) throw firstErr;
        return accountWithCookie(newCookie).then(function (acc) {
          return { cookie: newCookie, userId: acc.userId, nickname: acc.nickname, avatar: acc.avatar, profile: acc.profile, refreshed: true };
        });
      }).catch(function () {
        throw new ApiError({ code: (firstErr && firstErr.code) || -1, msg: '登录失败，请检查 Cookie 是否有效或已过期' });
      });
    });
  }

  /* 登录成功后的统一落库：写会话 + 通知界面/多账号 */
  function applyLogin(result) {
    if (!result || !result.cookie) throw new ApiError({ code: -1, msg: '登录失败，未获取到登录凭证' });
    saveSession({ cookie: result.cookie, userId: result.userId || 0, guest: false, profile: result.profile || null });
    markRefresh();
    try { document.dispatchEvent(new CustomEvent('xy:login', { detail: result })); } catch (e) {}
    return session;
  }

  /* 当前会话静默续期（并发调用共享同一个请求） */
  var refreshPromise = null;
  function refreshLogin() {
    if (!session.cookie || session.guest) return Promise.resolve(false);
    if (refreshPromise) return refreshPromise;
    var cookieAtStart = session.cookie;
    refreshPromise = refreshCookie(cookieAtStart).then(function (newCookie) {
      if (!newCookie) return false;
      var acc = null;
      return accountWithCookie(newCookie).then(function (a) { acc = a; return true; }, function () { return true; }).then(function () {
        // 续期期间切换了账号：不要覆盖新账号的 Cookie
        if (session.cookie !== cookieAtStart) return false;
        saveSession({ cookie: newCookie, userId: (acc && acc.userId) || session.userId || 0, guest: false, profile: (acc && acc.profile) || session.profile });
        markRefresh();
        try { document.dispatchEvent(new CustomEvent('xy:session', { detail: { refreshed: true } })); } catch (e) {}
        return true;
      });
    }).catch(function () { return false; }).finally(function () { refreshPromise = null; });
    return refreshPromise;
  }

  function invalidateSession() {
    saveSession({ cookie: '', userId: 0, guest: false, profile: null });
    try { document.dispatchEvent(new CustomEvent('xy:session-invalid', { detail: { at: Date.now() } })); } catch (e) {}
    return ensureGuest(true).then(function () { return false; });
  }

  function lastRefreshAt() {
    try {
      if (window.XY && XY.SessionKeepAlive && XY.SessionKeepAlive.lastAt) return Number(XY.SessionKeepAlive.lastAt()) || 0;
    } catch (e) {}
    return 0;
  }
  /* 校验当前登录态：先静默续期（刚续期过则跳过），失败再查账号 / 登录状态；
   * 只有明确无效才清登录态并提示。
   * 返回值：true 有效；false 已明确失效并清理；null 未登录、无需校验。 */
  function verifySession() {
    if (!isLoggedIn()) return Promise.resolve(null);
    // 启动时 session-keepalive 已先续期过：直接校验账号，避免同一轮重复换 Cookie
    var step = (Date.now() - lastRefreshAt() > 60000) ? refreshLogin() : Promise.resolve(true);
    return step.then(function () {
      return accountWithCookie(session.cookie).then(function (acc) {
        saveSession({ userId: acc.userId, profile: acc.profile || session.profile, guest: false });
        return true;
      }).catch(function (err) {
        if (err && (err.code === 301 || err.code === -100)) {
          // /user/account 说没登录：再问一次 /login/status，两个都明确无效才清
          return loginStatus().then(function (acc) {
            if (acc) {
              saveSession({ userId: acc.userId, profile: acc.profile || session.profile, guest: false });
              return true;
            }
            return invalidateSession();
          });
        }
        // 网络 / 风控等非明确失效：保留登录态，等待后续请求再判断
        return true;
      });
    });
  }

  function withRetry(path, params, opts) {
    opts = opts || {};
    return request(path, params, opts).catch(function (err) {
      // 登录态被服务端判定失效：先静默续期一次再重试
      if (err && err.code === 301 && isLoggedIn() && !opts.__authRetry) {
        return refreshLogin().then(function (ok) {
          if (!ok) return invalidateSession().then(function () { throw new ApiError({ code: 301, msg: '登录已过期，请重新登录' }); });
          return request(path, params, Object.assign({}, opts, { __authRetry: true }));
        });
      }
      if (err && (err.code === -462 || err.code === 301) && !isLoggedIn()) {
        return refreshGuest().then(function () { return request(path, params, opts); });
      }
      throw err;
    });
  }

  function api(path, params, opts) {
    return withRetry(path, params, opts).then(function (body) { return body; });
  }

  /* ================= 登录 ================= */
  function loginCaptcha(phone, captcha, countrycode) {
    return request('/login/cellphone', { phone: phone, captcha: captcha, countrycode: countrycode || '86' }, { method: 'POST', noCookie: true })
      .then(function (body) { return afterLogin(body); });
  }
  function sendCaptcha(phone, ctcode) {
    return request('/captcha/sent', { phone: phone, ctcode: ctcode || '86' }, { method: 'POST', noCookie: true });
  }
  /* 二维码登录：三个接口都必须带时间戳，绕过接口端 2 分钟缓存。
   * 出码返回的 cookie（设备指纹）要在后续请求里带上，保证扫码状态能同步。 */
  function qrKey(opts) {
    opts = opts || {};
    return request('/login/qr/key', { timestamp: opts.timestamp || Date.now() }, { noCookie: true, force: true });
  }
  function qrCreate(key, qrimg, opts) {
    opts = opts || {};
    return request('/login/qr/create', {
      key: key,
      qrimg: qrimg ? 'true' : '',
      platform: opts.platform || '',
      cookie: opts.cookie || '',
      timestamp: opts.timestamp || Date.now()
    }, { noCookie: true, force: true });
  }
  function qrCheck(key, opts) {
    opts = opts || {};
    return request('/login/qr/check', {
      key: key,
      cookie: opts.cookie || '',
      noCookie: 'true',
      timestamp: opts.timestamp || Date.now()
    }, { noCookie: true, force: true });
  }
  function afterLogin(body) {
    if (body && body.code === 200 && body.cookie) {
      var profile = (body && body.profile) || null;
      var uid = body.account ? body.account.id : (profile ? profile.userId : 0);
      saveSession({ cookie: body.cookie, userId: uid || 0, guest: false, profile: profile });
      markRefresh();
      try { document.dispatchEvent(new CustomEvent('xy:login', { detail: { cookie: body.cookie, userId: uid || 0, nickname: (profile && profile.nickname) || '', avatar: (profile && profile.avatarUrl) || '', profile: profile, channel: 'sms' } })); } catch (e) {}
      return body;
    }
    throw new ApiError({ code: body && body.code, msg: (body && (body.msg || body.message)) || '登录失败' });
  }
  function logout() {
    var old = session.cookie;
    return request('/logout', {}, { noCookie: true }).catch(function () { return null; }).then(function () {
      clearSession();
      ensureGuest(true);
      return old;
    });
  }

  /* ================= 歌曲播放地址 ================= */
  var levels = { standard: 128000, higher: 192000, exhigh: 320000, lossless: 999000, hires: 1999000 };
  var LEVEL_CHAIN = {
    standard: ['standard'],
    higher: ['higher', 'standard'],
    exhigh: ['exhigh', 'higher', 'standard'],
    lossless: ['lossless', 'exhigh', 'higher', 'standard'],
    hires: ['hires', 'lossless', 'exhigh', 'higher', 'standard']
  };
  function normalizeLevel(level) { return LEVEL_CHAIN[level] ? level : 'exhigh'; }
  function songUrl(id, level) {
    return request('/song/url/v1', { id: id, level: reduceLevel(level) }, { noCookie: false, timeout: 20000 });
  }
  function reduceLevel(level) { return normalizeLevel(level); }

  function pushCandidate(list, item) {
    var url = item && item.url;
    if (!url) return;
    for (var i = 0; i < list.length; i++) if (list[i].url === url) return;
    list.push({
      url: url,
      source: SOURCE_LABEL,
      label: SOURCE_LABEL,
      br: item.br || item.level || 0,
      type: item.type,
      size: item.size
    });
  }
  function requestLevel(id, level) {
    return request('/song/url/v1', { id: id, level: level }, { timeout: 20000 }).then(function (body) {
      var item = body && body.data && body.data[0];
      return item || null;
    });
  }
  function collectLevel(id, level, candidates, holder) {
    return requestLevel(id, level).then(function (item) {
      if (!item || !item.url) return false;
      if (!holder.raw) holder.raw = item;
      pushCandidate(candidates, item);
      return true;
    }).catch(function () { return false; });
  }
  /* 多路探测（默认关）：额外走旧版地址接口补齐备用线路 */
  function probeLegacy(id, level, candidates, holder) {
    var br = levels[normalizeLevel(level)] || 320000;
    return request('/song/url', { id: id, br: br }, { timeout: 15000 }).then(function (body) {
      var item = body && body.data && body.data[0];
      if (item && item.url) {
        if (!holder.raw) holder.raw = item;
        pushCandidate(candidates, item);
      }
      return true;
    }).catch(function () { return false; });
  }

  /* 取播放地址：内部始终按音质回退链多路请求，界面统一显示官方接口；
   * 开启多路探测时再补一条备用线路。 */
  function playCandidates(song, level) {
    // 本地音乐：不经过在线接口，直接使用本地文件地址
    if (song && song.local && song.url) {
      return Promise.resolve({ candidates: [{ url: song.url, source: '本地文件', label: '本地文件', br: 0 }], raw: null, level: 'local' });
    }
    level = normalizeLevel(level || X.cfg().quality);
    var chain = LEVEL_CHAIN[level];
    var candidates = [];
    var holder = { raw: null };
    var probe = X.cfg().multiProbe === true;

    var seq = Promise.resolve(false);
    chain.forEach(function (lv) {
      seq = seq.then(function (got) {
        if (got && !probe) return true;
        return collectLevel(song.id, lv, candidates, holder).then(function (ok) { return got || ok; });
      });
    });
    return seq.then(function () {
      if (!probe) return null;
      return probeLegacy(song.id, level, candidates, holder);
    }).then(function () {
      return { candidates: candidates, raw: holder.raw, level: level };
    });
  }

  /* ================= 健康检查 ================= */
  function fetchVersion(b) {
    var url = trimBase(b) + '/inner/version';
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 6000);
    return fetch(url, { signal: ctrl ? ctrl.signal : undefined, cache: 'no-store', credentials: 'omit' })
      .then(function (r) {
        if (!r.ok) throw new ApiError({ code: r.status, msg: 'HTTP ' + r.status });
        return r.json().catch(function () { return {}; });
      })
      .finally(function () { clearTimeout(timer); });
  }

  function ping(base) {
    var b = trimBase(base || X.baseUrl());
    if (!b) return Promise.reject(new ApiError({ code: -1, msg: '地址为空' }));

    // 127.0.0.1 与 localhost 互为回退（IPv4 / IPv6 监听差异）
    var list = [b];
    if (b === '/api' && X.BOOT.ports && X.BOOT.ports.apiBase) list.push(X.BOOT.ports.apiBase);
    if (b.indexOf('127.0.0.1') >= 0) list.push(b.replace('127.0.0.1', 'localhost'));
    else if (b.indexOf('localhost') >= 0) list.push(b.replace('localhost', '127.0.0.1'));

    var lastErr = null;
    function attempt(i) {
      if (i >= list.length) return Promise.reject(lastErr || new Error('failed'));
      return fetchVersion(list[i]).catch(function (e) { lastErr = e; return attempt(i + 1); });
    }

    return attempt(0).catch(function () {
      // 诊断：HTTPS 页面访问 HTTP 本地服务会被浏览器当作混合内容拦截
      if (location.protocol === 'https:' && /^http:\/\//i.test(b)) {
        throw new ApiError({ code: -3, msg: '当前页面是 HTTPS，浏览器禁止访问 HTTP 本地服务（混合内容）。请用 http:// 打开播放器，或改用 HTTPS 服务器' });
      }
      // 探测端口是否有服务（no-cors 只能判断可达性，读不到响应）
      return fetch(b + '/', { mode: 'no-cors', cache: 'no-store' }).then(function () {
        throw new ApiError({ code: -4, msg: '服务可访问，但接口未允许跨域（CORS）。请使用本项目自带的 api/，或改用 /api 代理' });
      }).catch(function (e2) {
        if (e2 instanceof ApiError) throw e2;
        throw new ApiError({ code: -1, msg: '无法连接 ' + b + '：请确认本地接口已启动、端口正确，且未被防火墙拦截' });
      });
    });
  }

  /* ================= 对外接口 ================= */
  window.XY.ACCOUNT_FAIL_TIP = ACCOUNT_FAIL_TIP;
  window.XY.accountActionError = function (err) {
    if (!err) return;
    if (err.dialogShown) return;
    failDialogAt = 0;
    showAccountFailDialog(err);
  };

  window.API = {
    request: request, api: api, verifySession: verifySession,
    ensureGuest: ensureGuest, refreshGuest: refreshGuest,
    getSession: getSession, saveSession: saveSession, clearSession: clearSession, isLoggedIn: isLoggedIn,
    cleanCookie: cleanCookie, hasMusicU: hasMusicU,
    checkCookie: checkCookie, applyLogin: applyLogin, refreshLogin: refreshLogin, loginStatus: loginStatus,
    loginCaptcha: loginCaptcha, sendCaptcha: sendCaptcha,
    qrKey: qrKey, qrCreate: qrCreate, qrCheck: qrCheck, logout: logout, afterLogin: afterLogin,
    songUrl: songUrl, playCandidates: playCandidates,
    sourceLabel: SOURCE_LABEL, SOURCE_LABEL: SOURCE_LABEL,
    ping: ping, levels: levels, LevelChain: LEVEL_CHAIN,
    network: {
      isRemote: function () { return net.remote === true; },
      localBase: function () { return net.localBase || X.baseUrl(); },
      remoteBase: function () { return configRemote(); },
      recoverNow: probeLocalOnce
    },
    ApiError: ApiError
  };
})();
