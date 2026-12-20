/* Undula · 多账号（auth-agent 维护） */
(function () {
  'use strict';
  var X = window.XY;
  var KEY = 'undula.accounts.v1';
  var MAX = 5;
  var switching = false;

  /* ---------- 存储 ---------- */
  function norm(a) {
    return {
      uid: Number(a && a.uid) || 0,
      nickname: String((a && a.nickname) || ''),
      avatar: String((a && a.avatar) || ''),
      cookie: String((a && a.cookie) || ''),
      updatedAt: Number(a && a.updatedAt) || 0
    };
  }
  function valid(a) { return !!(a && a.cookie && Number(a.uid)); }
  function read() {
    var raw = X.readJSON(KEY, []);
    if (!Array.isArray(raw)) return [];
    return raw.filter(valid).map(norm)
      .sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); })
      .slice(0, MAX);
  }
  function write(arr) {
    var list = (arr || []).filter(valid).map(norm);
    list = list.sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); }).slice(0, MAX);
    X.writeJSON(KEY, list);
    return list;
  }
  function list() { return read(); }
  function count() { return read().length; }
  function isFull() { return count() >= MAX; }
  function find(uid) {
    var arr = read();
    for (var i = 0; i < arr.length; i++) if (String(arr[i].uid) === String(uid)) return arr[i];
    return null;
  }
  function current() {
    var s = window.API ? API.getSession() : null;
    if (!s || !API.isLoggedIn() || !s.userId) return null;
    var rec = find(s.userId);
    if (rec) return rec;
    return {
      uid: s.userId,
      nickname: (s.profile && s.profile.nickname) || '',
      avatar: (s.profile && s.profile.avatarUrl) || '',
      cookie: s.cookie,
      updatedAt: 0
    };
  }

  /* 记录当前登录账号（登录 / 续期 / 切换成功后调用） */
  function remember(detail) {
    if (!window.API) return null;
    var s = API.getSession();
    if (!s || !s.cookie || s.guest || !s.userId) return null;
    var d = detail || {};
    var rec = {
      uid: s.userId,
      nickname: d.nickname || (s.profile && s.profile.nickname) || '',
      avatar: d.avatar || (s.profile && s.profile.avatarUrl) || '',
      cookie: s.cookie,
      updatedAt: Date.now()
    };
    var arr = read();
    var idx = -1;
    for (var i = 0; i < arr.length; i++) if (String(arr[i].uid) === String(rec.uid)) { idx = i; break; }
    if (idx >= 0) {
      var old = arr[idx];
      if (old.cookie === rec.cookie && old.nickname === rec.nickname && old.avatar === rec.avatar) {
        // Cookie 未变化：只更新时间即可，避免频繁写盘
        arr[idx].updatedAt = rec.updatedAt;
        write(arr);
        return arr[idx];
      }
      arr[idx] = rec;
    } else {
      arr.unshift(rec);
      if (arr.length > MAX) {
        var removed = arr[arr.length - 1];
        arr = arr.slice(0, MAX);
        if (removed) X.toast('最多保存 ' + MAX + ' 个账号，已移除最久未使用的账号', '', 3000);
      }
    }
    write(arr);
    return rec;
  }
  function remove(uid) {
    var arr = read().filter(function (a) { return String(a.uid) !== String(uid); });
    write(arr);
    return arr;
  }
  function clearAll() { write([]); }

  /* ---------- 切换账号 ---------- */
  function refreshSessionUI() {
    window.XY_LIKES = {};
    if (window.Fav && Fav.refreshServerLikes) { try { Fav.refreshServerLikes(); } catch (e) {} }
    try { document.dispatchEvent(new CustomEvent('xy:account-changed')); } catch (e) {}
    if (window.XY && typeof XY.rerender === 'function') { try { XY.rerender(); } catch (e) {} }
  }

  function promptRelogin(name, err) {
    var reason = X.errText(err);
    X.confirm('账号需要重新登录',
      '<b>' + X.esc(name || '该账号') + '</b> 的登录状态已失效，已从账号列表移除。<br><br>' +
      '<span class="hint">原因：' + X.esc(reason || '登录凭证无效') + '</span>',
      '重新登录').then(function (ok) {
      if (ok) location.hash = '#/login?relogin=1';
    });
  }

  function switchTo(uid) {
    if (switching) return Promise.reject(new API.ApiError({ code: -1, msg: '正在切换账号，请稍候' }));
    var rec = find(uid);
    if (!rec) return Promise.reject(new API.ApiError({ code: -1, msg: '账号不存在或已删除' }));
    if (API.isLoggedIn() && String(API.getSession().userId) === String(rec.uid)) {
      X.toast('已在当前账号');
      return Promise.resolve(rec);
    }
    switching = true;
    X.toast('正在切换账号…', '', 1200);
    return API.checkCookie(rec.cookie).then(function (res) {
      API.applyLogin(res);
      remember({ nickname: res.nickname, avatar: res.avatar });
      X.toast('已切换到 ' + (res.nickname || ('UID ' + res.userId)), '', 2200);
      X.closeModal();
      refreshSessionUI();
      return res;
    }).catch(function (err) {
      // 校验 → 续期 → 再校验都失败：删除该账号记录并提示重新登录
      remove(rec.uid);
      promptRelogin(rec.nickname || ('UID ' + rec.uid), err);
      throw err;
    }).finally(function () {
      switching = false;
      refreshPanels();
    });
  }

  function logout() {
    if (!window.API) return Promise.resolve();
    return API.logout().then(function () {
      X.toast('已退出登录');
      refreshPanels();
      refreshSessionUI();
    });
  }

  /* ---------- Cookie 复制 / 遮罩 ---------- */
  function maskCookie(cookie) {
    var c = String(cookie || '');
    if (!c) return '';
    if (c.length <= 32) return c.slice(0, 6) + '…';
    return c.slice(0, 18) + '…' + c.slice(-8);
  }
  function copyText(text) {
    var value = String(text == null ? '' : text);
    if (!value) { X.toast('暂无可复制的 Cookie', 'err'); return Promise.resolve(false); }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(value).then(function () {
        X.toast('已复制当前账号 Cookie');
        return true;
      }).catch(function () { return legacyCopy(value); });
    }
    return Promise.resolve(legacyCopy(value));
  }
  function legacyCopy(value) {
    try {
      var ta = document.createElement('textarea');
      ta.value = value;
      ta.setAttribute('readonly', 'readonly');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand('copy');
      ta.remove();
      X.toast(ok ? '已复制当前账号 Cookie' : '复制失败，请手动选择文本', ok ? '' : 'err');
      return ok;
    } catch (e) {
      X.toast('复制失败，请手动选择文本', 'err');
      return false;
    }
  }

  /* ---------- 界面片段 ---------- */
  function avatarHTML(url, name) {
    return '<span class="auth-avatar">' + X.cover(url, { size: 120, title: name || '账号' }) + '</span>';
  }
  function accountRowHTML(rec, isCurrent) {
    return '<div class="auth-acc' + (isCurrent ? ' on' : '') + '">' +
      avatarHTML(rec.avatar, rec.nickname) +
      '<span class="auth-acc-main"><b>' + X.esc(rec.nickname || ('UID ' + rec.uid)) + '</b>' +
      '<span>UID ' + X.esc(String(rec.uid)) + (isCurrent ? ' · 当前账号' : '') + '</span></span>' +
      (isCurrent
        ? '<span class="tag on">使用中</span>'
        : '<button class="btn small" type="button" data-auth-act="switch" data-uid="' + X.attr(rec.uid) + '">切换</button>') +
      '<button class="icon-btn sm" type="button" data-auth-act="remove" data-uid="' + X.attr(rec.uid) + '" title="删除该账号">' +
      '<svg class="ico"><use href="#i-trash"></use></svg></button>' +
      '</div>';
  }

  function accountTabHTML() {
    var s = window.API ? API.getSession() : {};
    var logged = window.API ? API.isLoggedIn() : false;
    var cur = current();
    var arr = read();
    var html = '<div class="auth-panel" data-auth-tab="account">';
    html += '<div class="auth-head">' + avatarHTML(cur ? cur.avatar : '', cur ? cur.nickname : '') +
      '<div class="auth-main"><b>' + (logged ? X.esc((s.profile && s.profile.nickname) || (cur && cur.nickname) || '网易云账号') : '未登录') + '</b>' +
      '<span>' + (logged ? ('UID ' + X.esc(String(s.userId || ''))) : '登录后可同步收藏与歌单') + '</span></div>' +
      '<span class="tag' + (logged ? ' on' : '') + '">' + (logged ? '已登录' : '游客') + '</span></div>';

    html += '<div class="auth-cookie">' +
      '<div class="auth-cookie-head"><b>当前账号 Cookie</b><span>' + (s.cookie ? X.esc(maskCookie(s.cookie)) : '暂无') + '</span></div>' +
      '<div class="auth-actions">' +
      '<button class="btn small solid" type="button" data-auth-act="copy-cookie">复制 Cookie</button>' +
      (logged ? '<button class="btn small" type="button" data-auth-act="relogin">重新登录</button>' +
        '<button class="btn small" type="button" data-auth-act="logout">退出登录</button>' : '') +
      '</div>' +
      '<div class="auth-hint">Cookie 等同于账号凭证，仅用于本机备份，请勿分享给他人。</div></div>';

    html += '<div class="auth-sub"><b>已保存账号</b><span>' + arr.length + ' / ' + MAX + '</span></div>';
    if (!arr.length) {
      html += '<div class="auth-empty">还没有保存的账号，登录后会自动保存。</div>';
    } else {
      html += '<div class="auth-list">' + arr.map(function (rec) {
        return accountRowHTML(rec, logged && String(rec.uid) === String(s.userId));
      }).join('') + '</div>';
    }
    html += '<div class="auth-actions">' +
      '<button class="btn small" type="button" data-auth-act="add">添加账号</button>' +
      '<button class="btn small" type="button" data-auth-act="open-switch">切换账号</button>' +
      '</div></div>';
    return html;
  }

  function networkTabHTML() {
    var c = X.cfg();
    var remote = window.API && API.network ? API.network.isRemote() : false;
    var base = window.API ? (API.network.isRemote() ? API.network.remoteBase() : X.baseUrl()) : X.baseUrl();
    return '<div class="auth-panel" data-auth-tab="network">' +
      '<div class="auth-switch"><div class="auth-switch-main"><b>多路探测</b>' +
      '<span>开启后自动尝试更多线路，取到可用的播放地址</span></div>' +
      '<button class="auth-toggle' + (c.multiProbe ? ' on' : '') + '" type="button" data-auth-act="toggle-multiprobes" aria-pressed="' + (c.multiProbe ? 'true' : 'false') + '"><i></i></button></div>' +
      '<div class="auth-switch"><div class="auth-switch-main"><b>自动切换公共服务器</b>' +
      '<span>本地服务不可用时自动改用公共服务器</span></div>' +
      '<button class="auth-toggle' + (c.autoFallback !== false ? ' on' : '') + '" type="button" data-auth-act="toggle-autofallback" aria-pressed="' + (c.autoFallback !== false ? 'true' : 'false') + '"><i></i></button></div>' +
      '<div class="auth-meta"><span>当前服务器</span><b>' + X.esc(base || '未配置') + '</b></div>' +
      '<div class="auth-meta"><span>当前线路</span><b>' + (remote ? '公共服务器' : '本地服务') + '</b></div>' +
      '</div>';
  }

  var TABS = [
    { id: 'account', name: '账号', icon: 'i-user', render: function (el) { return mount('account', el); } },
    { id: 'network', name: '网络', icon: 'i-wifi', render: function (el) { return mount('network', el); } }
  ];

  function tabHTML(which) { return which === 'network' ? networkTabHTML() : accountTabHTML(); }
  function mount(which, el) {
    var html = tabHTML(which);
    if (el && el.nodeType === 1) { el.innerHTML = html; return html; }
    return html;
  }
  /* 设置弹窗重新渲染当前分类（动作执行后调用） */
  function refreshPanels() {
    var roots = document.querySelectorAll('[data-auth-tab]');
    for (var i = 0; i < roots.length; i++) {
      var root = roots[i];
      var which = root.getAttribute('data-auth-tab');
      var html = tabHTML(which);
      var wrap = document.createElement('div');
      wrap.innerHTML = html;
      var fresh = wrap.firstChild;
      if (fresh) {
        if (root.parentNode) root.parentNode.replaceChild(fresh, root);
      } else {
        root.innerHTML = html;
      }
    }
  }

  /* ---------- 动作 ---------- */
  function handleAct(act, node) {
    if (act === 'copy-cookie') {
      var s = window.API ? API.getSession() : {};
      copyText(s && s.cookie);
      return;
    }
    if (act === 'relogin') { location.hash = '#/login?relogin=1'; return; }
    if (act === 'logout') { logout(); return; }
    if (act === 'add') { location.hash = '#/login'; return; }
    if (act === 'open-switch') { openSwitch(); return; }
    if (act === 'switch') {
      var uid = node.getAttribute('data-uid');
      switchTo(uid).catch(function () {});
      return;
    }
    if (act === 'remove') {
      var rid = node.getAttribute('data-uid');
      var rec = find(rid);
      X.confirm('删除账号', '确定从本机移除 <b>' + X.esc((rec && rec.nickname) || ('UID ' + rid)) + '</b> 吗？', '删除').then(function (ok) {
        if (!ok) return;
        remove(rid);
        X.toast('已删除账号记录');
        refreshPanels();
        if (inModal(node)) openSwitch();
      });
      return;
    }
    if (act === 'toggle-multiprobes') {
      var next = !X.cfg().multiProbe;
      X.saveCfg({ multiProbe: next });
      X.toast(next ? '已开启多路探测' : '已关闭多路探测');
      refreshPanels();
      return;
    }
    if (act === 'toggle-autofallback') {
      var on = !(X.cfg().autoFallback !== false);
      X.saveCfg({ autoFallback: on });
      X.toast(on ? '已开启自动切换' : '已关闭自动切换');
      refreshPanels();
      return;
    }
  }

  document.addEventListener('click', function (e) {
    var node = e.target && e.target.closest ? e.target.closest('[data-auth-act]') : null;
    if (!node) return;
    e.preventDefault();
    handleAct(node.getAttribute('data-auth-act'), node);
  });

  /* ---------- 切换账号弹窗 ---------- */
  function openSwitch() {
    var s = window.API ? API.getSession() : {};
    var logged = window.API ? API.isLoggedIn() : false;
    var arr = read();
    var html = '<div class="modal-head"><b>切换账号</b>' +
      '<button class="icon-btn sm" data-close="1" type="button"><svg class="ico"><use href="#i-close"></use></svg></button></div>' +
      '<div class="modal-body">' +
      '<div class="auth-head">' + avatarHTML(logged ? ((s.profile && s.profile.avatarUrl) || '') : '', logged ? (s.profile && s.profile.nickname) : '') +
      '<div class="auth-main"><b>' + (logged ? X.esc((s.profile && s.profile.nickname) || '当前账号') : '未登录') + '</b>' +
      '<span>' + (logged ? ('UID ' + X.esc(String(s.userId || ''))) : '登录后可保存多个账号') + '</span></div></div>' +
      (arr.length
        ? '<div class="auth-list">' + arr.map(function (rec) {
          return accountRowHTML(rec, logged && String(rec.uid) === String(s.userId));
        }).join('') + '</div>'
        : '<div class="auth-empty">还没有保存的账号，登录后会自动保存。</div>') +
      '<div class="auth-hint">最多保存 ' + MAX + ' 个账号。切换时自动校验，失效的账号会被移除并提示重新登录。</div>' +
      '</div>' +
      '<div class="modal-foot"><button class="btn small" data-close="2" type="button">关闭</button>' +
      '<button class="btn small solid" data-add="1" type="button">添加账号</button></div>';
    X.modal({
      html: html,
      onMount: function (m) {
        var closeBtns = m.querySelectorAll('[data-close]');
        for (var i = 0; i < closeBtns.length; i++) closeBtns[i].onclick = function () { X.closeModal(); };
        var add = m.querySelector('[data-add]');
        if (add) add.onclick = function () { X.closeModal(); location.hash = '#/login'; };
        // 弹窗内的账号操作（切换/删除）同样由全局委托处理
      }
    });
  }

  /* ---------- 事件：登录 / 续期 / 失效 ---------- */
  document.addEventListener('xy:login', function (e) {
    // 登录页 / 切换流程自己负责页面刷新，这里只同步账号记录与设置面板
    remember(e && e.detail);
    refreshPanels();
  });
  document.addEventListener('xy:session', function (e) {
    if (e && e.detail && e.detail.refreshed) { remember(); refreshPanels(); }
  });
  document.addEventListener('xy:session-invalid', function () { refreshPanels(); });
  document.addEventListener('xy:server', function () { refreshPanels(); });

  function inModal(node) {
    try { return !!(node && node.closest && node.closest('#modalRoot .modal')); } catch (e) { return false; }
  }

  /* 重新登录：先静默续期；续期失败说明凭据失效，移除记录并引导重新登录 */
  function relogin() {
    if (!window.API || !API.isLoggedIn()) { location.hash = '#/login?relogin=1'; return Promise.resolve(false); }
    return API.refreshLogin().then(function (ok) {
      if (ok) { X.toast('登录状态已刷新'); refreshPanels(); return true; }
      var cur = current();
      if (cur) remove(cur.uid);
      promptRelogin(cur ? cur.nickname : '当前账号', { message: '登录凭证已失效，需要重新登录' });
      refreshPanels();
      return false;
    });
  }

  window.XY.Accounts = {
    KEY: KEY,
    MAX: MAX,
    list: list,
    count: count,
    isFull: isFull,
    find: find,
    current: current,
    remember: remember,
    remove: remove,
    clearAll: clearAll,
    switchTo: switchTo,
    openSwitch: openSwitch,
    openSwitcher: openSwitch,
    open: openSwitch,
    show: openSwitch,
    relogin: relogin,
    logout: logout,
    copyCurrentCookie: function () {
      var s = window.API ? API.getSession() : {};
      return copyText(s && s.cookie);
    },
    maskCookie: maskCookie,
    refresh: refreshPanels
  };

  TABS.forEach(function (t) { X.registerSettingsTab(t); });
  if (window.API && API.isLoggedIn()) remember();
})();
