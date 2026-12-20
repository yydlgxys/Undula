/* Undula · Cookie 登录（auth-agent 维护） */
(function () {
  'use strict';
  var X = window.XY;

  var TABS = [
    ['sms', '手机验证码'],
    ['qr', '扫码登录'],
    ['cookie', 'Cookie 登录']
  ];

  function qrErrText(e) {
    if (!e) return '未知错误';
    if (e.code === -462) return '请求被网易云风控拦截，请稍后再试';
    if (e.code === -2) return '请求超时，请重试';
    return e.message || ('错误 ' + (e.code || ''));
  }

  function backHash() {
    return '#/me';
  }

  /* 登录成功后的统一收尾：写会话、同步收藏、提示、跳转 */
  function finishLogin(result, opts) {
    opts = opts || {};
    API.applyLogin(result);
    if (window.Fav) {
      try {
        Fav.syncAfterLogin().then(function (n) {
          if (n) X.toast('已同步 ' + n + ' 首未登录时的收藏');
          if (Fav.refreshServerLikes) Fav.refreshServerLikes();
        }).catch(function () {});
      } catch (e) {}
    }
    X.toast(opts.toast || '登录成功', '', 1800);
    if (location.hash === backHash()) {
      if (window.XY && typeof XY.rerender === 'function') { try { XY.rerender(); } catch (e) {} }
    } else {
      location.hash = backHash();
    }
  }

  function accountName() {
    var s = API.getSession();
    return (s && s.profile && s.profile.nickname) || (s && s.userId ? ('UID ' + s.userId) : '');
  }

  window.Views = window.Views || {};
  window.Views.login = function (page, q) {
    var logged = API.isLoggedIn();
    var relogin = !!(q && q.relogin);
    var third = X.isThirdParty();

    page.innerHTML = '<div class="page-head"><h1>登录</h1><span class="sub">SIGN IN</span></div>' +
      '<div class="lg-wrap">' +
      (relogin ? '<div class="lg-notice">登录状态已失效，请重新登录</div>' : '') +
      (third ? '<div class="lg-notice">当前经由第三方服务器中转登录，请确认你信任该服务。</div>' : '') +
      (logged ? '<div class="lg-current" id="lgCurrent"></div>' : '') +
      '<div class="lg-card">' +
      '<div id="lgTabs" class="lg-tabs"></div>' +
      '<div id="lgBody" class="lg-body"></div>' +
      '</div>' +
      '<div class="lg-saved" id="lgSaved"></div>' +
      '<div class="lg-foot">没有账号？<a href="#/register">注册网易云账号</a>（需手机验证码）</div>' +
      '</div>';

    var tabsEl = page.querySelector('#lgTabs');
    var body = page.querySelector('#lgBody');
    var savedEl = page.querySelector('#lgSaved');
    var currentEl = page.querySelector('#lgCurrent');

    if (currentEl) renderCurrent(currentEl);
    renderSaved(savedEl);

    var active = 'sms';
    var qrCtx = { key: '', cookie: '', timer: null, deadline: 0, platform: 'pc' };

    function setTab(type) {
      active = type;
      if (type !== 'qr') stopQr();
      if (type === 'sms') renderSms();
      else if (type === 'qr') renderQr();
      else renderCookie();
    }

    function renderTabs() {
      tabsEl.innerHTML = TABS.map(function (t) {
        return '<button type="button" data-lt="' + t[0] + '" class="' + (t[0] === active ? 'on' : '') + '">' + X.esc(t[1]) + '</button>';
      }).join('');
    }
    tabsEl.onclick = function (e) {
      var b = e.target.closest ? e.target.closest('[data-lt]') : null;
      if (!b) return;
      var type = b.getAttribute('data-lt');
      if (type === active) return;
      var btns = tabsEl.querySelectorAll('[data-lt]');
      for (var i = 0; i < btns.length; i++) btns[i].classList.toggle('on', btns[i] === b);
      setTab(type);
    };

    /* ---------- 当前账号 ---------- */
    function renderCurrent(box) {
      var s = API.getSession();
      var name = accountName();
      box.innerHTML = '<div class="auth-head">' +
        '<span class="auth-avatar">' + X.cover((s.profile && s.profile.avatarUrl) || '', { size: 120, title: name || '账号' }) + '</span>' +
        '<div class="auth-main"><b>' + X.esc(name || '当前账号') + '</b><span>UID ' + X.esc(String(s.userId || '')) + '</span></div>' +
        '<span class="tag on">已登录</span></div>' +
        '<div class="auth-actions">' +
        '<button class="btn small" type="button" data-auth-act="open-switch">切换账号</button>' +
        '<button class="btn small" type="button" data-auth-act="logout">退出登录</button>' +
        '</div>';
    }

    /* ---------- 已保存账号 ---------- */
    function renderSaved(box) {
      if (!box) return;
      var arr = (window.XY.Accounts ? XY.Accounts.list() : []);
      var s = API.getSession();
      var rows = arr.map(function (rec) {
        var isCurrent = API.isLoggedIn() && String(rec.uid) === String(s.userId);
        return '<div class="lg-acc">' +
          '<span class="auth-avatar">' + X.cover(rec.avatar, { size: 96, title: rec.nickname }) + '</span>' +
          '<span class="auth-acc-main"><b>' + X.esc(rec.nickname || ('UID ' + rec.uid)) + '</b><span>UID ' + X.esc(String(rec.uid)) + '</span></span>' +
          (isCurrent ? '<span class="tag on">使用中</span>'
            : '<button class="btn small" type="button" data-auth-act="switch" data-uid="' + X.attr(rec.uid) + '">切换</button>') +
          '</div>';
      }).join('');
      box.innerHTML = '<div class="lg-saved-head"><b>已保存账号</b>' +
        '<span>' + arr.length + ' / ' + (window.XY.Accounts ? XY.Accounts.MAX : 5) + '</span></div>' +
        (rows || '<div class="auth-empty">登录后会自动保存账号，最多 5 个。</div>');
    }

    /* ---------- 手机验证码 ---------- */
    function renderSms() {
      body.innerHTML =
        '<div class="field"><label>手机号</label>' +
        '<input class="input" id="lgPhone" inputmode="numeric" placeholder="请输入手机号" autocomplete="tel"></div>' +
        '<div class="field"><label>验证码</label><div class="lg-row">' +
        '<input class="input" id="lgCaptcha" placeholder="请输入验证码" autocomplete="one-time-code">' +
        '<button class="btn small" id="lgSend" type="button">获取验证码</button></div></div>' +
        '<div class="lg-row"><button class="btn solid" id="lgDo" type="button">登录</button>' +
        '<span class="hint" id="lgOut"></span></div>';
      var out = body.querySelector('#lgOut');
      var phoneEl = body.querySelector('#lgPhone');
      var sendEl = body.querySelector('#lgSend');
      var doEl = body.querySelector('#lgDo');
      var counting = false;

      function countdown(sec) {
        if (counting) return;
        counting = true;
        var left = sec;
        sendEl.disabled = true;
        (function tick() {
          if (!sendEl.isConnected) { counting = false; return; }
          sendEl.textContent = left + ' 秒后重发';
          if (left <= 0) {
            counting = false;
            sendEl.disabled = false;
            sendEl.textContent = '获取验证码';
            return;
          }
          left -= 1;
          setTimeout(tick, 1000);
        })();
      }

      sendEl.onclick = function () {
        var phone = (phoneEl.value || '').trim();
        if (!/^1\d{10}$/.test(phone)) { out.textContent = '手机号格式不正确'; return; }
        sendEl.disabled = true;
        sendEl.textContent = '发送中…';
        API.sendCaptcha(phone).then(function () {
          out.textContent = '验证码已发送';
          counting = false;
          countdown(60);
        }).catch(function (e) {
          sendEl.disabled = false;
          sendEl.textContent = '获取验证码';
          out.textContent = e.message || '发送失败';
        });
      };

      doEl.onclick = function () {
        var phone = (phoneEl.value || '').trim();
        var captcha = (body.querySelector('#lgCaptcha').value || '').trim();
        if (!/^1\d{10}$/.test(phone)) { out.textContent = '手机号格式不正确'; return; }
        if (!captcha) { out.textContent = '请输入验证码'; return; }
        out.textContent = '登录中…';
        doEl.disabled = true;
        API.loginCaptcha(phone, captcha).then(function (data) {
          var profile = (data && data.profile) || null;
          finishLogin({
            cookie: data.cookie,
            userId: (data.account && data.account.id) || (profile && profile.userId) || 0,
            nickname: (profile && profile.nickname) || '',
            avatar: (profile && profile.avatarUrl) || '',
            profile: profile,
            channel: 'sms'
          });
        }).catch(function (e) {
          doEl.disabled = false;
          out.textContent = e.message || '登录失败';
        });
      };
    }

    /* ---------- 扫码登录 ---------- */
    function setQrTip(main, sub) {
      if (!page.isConnected) return;
      var tip = body.querySelector('#lgQrTip');
      if (tip) tip.textContent = main;
      var subEl = body.querySelector('#lgQrSub');
      if (subEl) subEl.textContent = sub || '';
    }
    function remainText() {
      var left = Math.max(0, Math.round((qrCtx.deadline - Date.now()) / 1000));
      return left ? '二维码 ' + left + ' 秒内有效' : '即将过期，正在刷新…';
    }
    function stopQr() {
      if (qrCtx.timer) { clearInterval(qrCtx.timer); qrCtx.timer = null; }
    }
    function renderQr() {
      stopQr();
      qrCtx.platform = X.cfg().qrPlatform === 'web' ? 'web' : 'pc';
      body.innerHTML = '<div class="lg-qr"><img id="lgQrImg" alt="登录二维码">' +
        '<div class="lg-qr-tip" id="lgQrTip">正在生成二维码…</div>' +
        '<div class="lg-qr-sub" id="lgQrSub"></div></div>' +
        '<div class="lg-row lg-center">' +
        '<button class="btn small" type="button" id="lgQrRefresh">刷新二维码</button>' +
        '<button class="btn small" type="button" id="lgQrPlat">' + (qrCtx.platform === 'web' ? '改用 PC 端扫码' : '改用网页端扫码') + '</button>' +
        '</div>' +
        '<p class="hint lg-center">在手机上打开网易云音乐 App 扫码并确认。</p>';
      body.querySelector('#lgQrRefresh').onclick = function () { startQr(true); };
      body.querySelector('#lgQrPlat').onclick = function () {
        X.saveCfg({ qrPlatform: qrCtx.platform === 'web' ? 'pc' : 'web' });
        renderQr();
      };
      startQr(false);
    }
    function startQr(manual) {
      stopQr();
      if (!page.isConnected) return;
      setQrTip(manual ? '正在刷新二维码…' : '正在生成二维码…', '');
      qrCtx.key = '';
      qrCtx.cookie = '';
      qrCtx.platform = X.cfg().qrPlatform === 'web' ? 'web' : 'pc';
      var platBtn = body.querySelector('#lgQrPlat');
      if (platBtn) platBtn.textContent = qrCtx.platform === 'web' ? '改用 PC 端扫码' : '改用网页端扫码';
      API.qrKey({ timestamp: Date.now() }).then(function (k) {
        if (!page.isConnected) return null;
        var d = (k && k.data) || {};
        qrCtx.key = d.unikey || (k && k.unikey) || '';
        qrCtx.cookie = d.cookie || (k && k.cookie) || '';
        if (!qrCtx.key) throw new API.ApiError({ code: -1, msg: '接口未返回二维码 key' });
        return API.qrCreate(qrCtx.key, true, { platform: qrCtx.platform, cookie: qrCtx.cookie, timestamp: Date.now() });
      }).then(function (c) {
        if (!page.isConnected || !c) return;
        var img = body.querySelector('#lgQrImg');
        if (img && c.data && c.data.qrimg) img.src = c.data.qrimg;
        qrCtx.deadline = Date.now() + 150000;
        setQrTip('请使用网易云音乐 App 扫码', remainText());
        qrCtx.timer = (window.XK && XK.every ? XK.every : setInterval)(function () { pollQr(); }, 2000);
        pollQr();
      }).catch(function (e) {
        if (!page.isConnected) return;
        setQrTip('二维码生成失败：' + qrErrText(e), '可点「刷新二维码」重试');
      });
    }
    function pollQr() {
      if (!page.isConnected) { stopQr(); return; }
      if (!qrCtx.key) return;
      if (Date.now() > qrCtx.deadline + 4000) { setQrTip('二维码已过期，正在刷新…', ''); startQr(false); return; }
      API.qrCheck(qrCtx.key, { cookie: qrCtx.cookie, timestamp: Date.now() }).then(function (r) {
        if (!page.isConnected) { stopQr(); return; }
        var code = r && r.code;
        if (code === 800) { setQrTip('二维码已过期，正在刷新…', ''); startQr(false); }
        else if (code === 801) { setQrTip('请使用网易云音乐 App 扫码', remainText()); }
        else if (code === 802) {
          var nick = r.nickname ? ('，当前账号：' + r.nickname) : '';
          setQrTip('已扫码' + nick + '，请在手机上确认登录', remainText());
        } else if (code === 803) {
          stopQr();
          onQrSuccess(r);
        } else if (code === 8821) {
          stopQr();
          setQrTip('网易云触发行为验证（8821）', '请等待几分钟后刷新二维码重试');
        } else if (code === 502) {
          setQrTip('扫码状态查询被拦截（502）', '正在自动重试，如持续出现请刷新二维码');
        } else {
          stopQr();
          setQrTip('扫码登录失败：' + ((r && (r.message || r.msg)) || ('状态码 ' + code)), '可刷新二维码重试');
        }
      }).catch(function (e) {
        if (!page.isConnected) { stopQr(); return; }
        setQrTip('查询扫码状态失败：' + qrErrText(e), '正在自动重试…');
      });
    }
    function onQrSuccess(r) {
      var cookie = r && r.cookie;
      if (!cookie || cookie.indexOf('MUSIC_U=') < 0) { setQrTip('登录凭证缺失，正在重新生成二维码…', ''); startQr(false); return; }
      setQrTip('登录成功，正在同步账号…', '');
      API.checkCookie(cookie).then(function (res) {
        finishLogin(res);
      }).catch(function (e) {
        if (!page.isConnected) return;
        setQrTip('登录失败：' + qrErrText(e), '请刷新二维码重试');
      });
    }

    /* ---------- Cookie 登录 ---------- */
    function renderCookie() {
      body.innerHTML = '<div class="field"><label>Cookie</label>' +
        '<textarea class="input lg-cookie-input" id="lgCookie" rows="5" spellcheck="false" placeholder="在这里粘贴浏览器中复制出来的 Cookie，例如：MUSIC_U=...; __csrf=...;"></textarea>' +
        '<div class="lg-cookie-meta" id="lgCookieMeta">粘贴后会自动整理格式</div></div>' +
        '<div class="lg-row"><button class="btn solid" id="lgCookieDo" type="button">登录</button>' +
        '<span class="hint" id="lgCookieOut"></span></div>' +
        '<p class="hint">在网易云音乐网页版登录后，从开发者工具的 Network 里复制请求头中的 Cookie。Cookie 只保存在本机。</p>';

      var input = body.querySelector('#lgCookie');
      var meta = body.querySelector('#lgCookieMeta');
      var out = body.querySelector('#lgCookieOut');
      var doEl = body.querySelector('#lgCookieDo');

      function inspect() {
        var raw = input.value || '';
        var cookie = API.cleanCookie(raw);
        if (!raw.trim()) {
          meta.textContent = '粘贴后会自动整理格式';
          meta.className = 'lg-cookie-meta';
          return;
        }
        var items = cookie ? cookie.split('; ').length : 0;
        if (!cookie) {
          meta.textContent = '没有识别到有效的 Cookie 字段';
          meta.className = 'lg-cookie-meta bad';
          return;
        }
        if (API.hasMusicU(cookie)) {
          meta.textContent = '已识别 ' + items + ' 项，包含 MUSIC_U';
          meta.className = 'lg-cookie-meta ok';
        } else {
          meta.textContent = '已识别 ' + items + ' 项，但缺少 MUSIC_U，可能不是登录后的 Cookie';
          meta.className = 'lg-cookie-meta bad';
        }
      }
      input.oninput = X.debounce(inspect, 160);
      input.onpaste = function () { setTimeout(inspect, 0); };

      doEl.onclick = function () {
        var raw = input.value || '';
        if (!raw.trim()) { out.textContent = '请先粘贴 Cookie'; return; }
        out.textContent = '正在校验…';
        doEl.disabled = true;
        API.checkCookie(raw).then(function (res) {
          finishLogin(res, { toast: res.refreshed ? '登录成功，已自动续期' : '登录成功' });
        }).catch(function (e) {
          doEl.disabled = false;
          out.textContent = '登录失败：' + (e.message || 'Cookie 无效');
        });
      };
    }

    /* ---------- 启动 ---------- */
    renderTabs();
    // 已登录时仍展示登录方式，方便直接换号
    setTab('sms');
  };
})();
