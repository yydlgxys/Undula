/* Undula · 设置 / 登录 / 接口中心 */
(function () {
  'use strict';
  var X = window.XY;
  var esc = X.esc;

  /* ---------- 设置 ---------- */
  var views = window.Views;

  /* v3：设置改为弹窗（web/js/settings-v3.js），本视图仅作兼容入口 */
  views.settings = function (el) {
    el.innerHTML = '<div class="settings-legacy"><div class="page-head"><h1>设置</h1><span class="sub">SETTINGS</span></div>' +
      '<p class="hint" style="margin-top:6px">设置已在弹窗中打开，可随时从侧栏「设置」再次打开。</p>' +
      '<div class="stg-actions" style="margin-top:16px">' +
      '<button class="btn solid" id="openSettingsBtn" type="button">打开设置</button>' +
      '<a class="btn" href="#/more">返回更多</a></div></div>';
    var btn = el.querySelector('#openSettingsBtn');
    if (btn) btn.onclick = function () { if (window.XY && window.XY.Settings) window.XY.Settings.open(); };
    if (window.XY && window.XY.Settings && window.XY.Settings.open) {
      window.XY.Settings.open();
      // 背景页回到「更多」，关闭弹窗后不停留在旧设置页
      setTimeout(function () { if (location.hash === '#/settings') location.hash = '#/more'; }, 0);
    }
  };

  /* 登录页（Views.login）由 login-v3.js 提供，本文件不再定义 */

  /* ---------- 接口中心 ---------- */
  var CAT_ORDER = ['登录', '搜索', '歌曲', '歌单', '专辑', '歌手', '榜单', '发现', '推荐', '电台', '视频', '评论', '用户', '收藏', '云盘', '消息', '社区', '播客', '曲风', '会员', '云贝', '数字专辑', '音乐人', '听歌', '签到', '直播', '一起听', '系统', '其他'];
  function categoryOf(route) {
    var seg = route.split('/').filter(Boolean)[0] || '';
    var map = {
      login: '登录', logout: '登录', register: '登录', captcha: '登录', cellphone: '登录', activate: '登录', nickname: '登录', avatar: '登录', bindings: '登录', binding: '登录',
      song: '歌曲', lyric: '歌曲', check: '歌曲', scrobble: '歌曲', search: '搜索', cloudsearch: '搜索', personalized: '发现', banner: '发现', homenew: '发现', homepage: '发现',
      playlist: '歌单', top: '榜单', toplist: '榜单', album: '专辑', digitalAlbum: '数字专辑', digitalalbum: '数字专辑',
      artist: '歌手', mv: '视频', video: '视频', mlog: '视频', dj: '电台', program: '电台', radio: '电台',
      topic: '社区', event: '社区', comment: '评论', user: '用户', follow: '用户', fans: '用户',
      like: '收藏', likelist: '收藏', star: '收藏', subscription: '收藏',
      cloud: '云盘', cloudsong: '云盘', daily: '推荐', recommend: '推荐', personal: '推荐', fm: '推荐',
      history: '推荐', recent: '推荐', msg: '消息', notice: '消息', notification: '消息', send: '消息', text: '消息',
      inner: '系统', batch: '系统', style: '曲风', genre: '曲风', vip: '会员', vipinfo: '会员',
      yunbei: '云贝', sign: '签到', musician: '音乐人', voice: '播客', record: '听歌', ugc: '用户',
      resource: '系统', audio: '听歌', sheet: '歌单', list: '榜单', rank: '榜单', play: '听歌',
      broadcast: '直播', listentogether: '一起听', starpick: '评论', share: '系统', calendar: '发现',
      music: '歌曲', playmode: '听歌', threshold: '系统', creator: '音乐人', fanscenter: '用户', weblog: '系统'
    };
    return map[seg] || '其他';
  }

  views.api = async function (el, q) {
    var all = window.NCM_ENDPOINTS || [];
    var groups = {};
    all.forEach(function (e) {
      var c = categoryOf(e.route);
      (groups[c] = groups[c] || []).push(e);
    });
    var cats = CAT_ORDER.filter(function (c) { return groups[c] && groups[c].length; });
    var current = null;

    el.innerHTML = '<div class="page-head"><h1>接口中心</h1><span class="sub">' + all.length + ' ENDPOINTS</span></div>' +
      '<p class="hint" style="margin-bottom:12px">NetEaseCloudMusicApi 4.30.0 全部接口均可在此调用：选择左侧接口，填写参数，点击执行。除「热门评论」外，接口已在各页面深度接入。</p>' +
      '<div class="searchbox" style="max-width:100%;margin-bottom:14px"><svg class="ico"><use href="#i-search"></use></svg><input id="apiFilter" placeholder="按名称或路径过滤，例如 lyric / 搜索"></div>' +
      '<div class="api-layout"><div class="api-list" id="apiList"></div><div class="api-panel" id="apiPanel">' +
      '<div class="api-panel-head"><b>选择一个接口</b></div><div class="api-empty">左侧共 ' + all.length + ' 个接口，按分类归档。<br>登录类接口会携带当前 cookie，其余接口默认附带游客 cookie。</div></div></div>';

    var listEl = el.querySelector('#apiList');
    function renderList(filter) {
      var f = (filter || '').toLowerCase();
      var html = '';
      cats.forEach(function (c) {
        var items = groups[c].filter(function (e) {
          return !f || e.route.toLowerCase().indexOf(f) >= 0 || (e.name || '').toLowerCase().indexOf(f) >= 0;
        });
        if (!items.length) return;
        html += '<div class="api-cat">' + esc(c) + ' · ' + items.length + '</div>';
        items.forEach(function (e) {
          html += '<div class="api-item" data-route="' + X.attr(e.route) + '"><span>' + esc(e.name) + '</span><code>' + esc(e.method) + '</code></div>';
        });
      });
      listEl.innerHTML = html || '<div class="api-empty">没有匹配的接口</div>';
    }
    renderList('');
    el.querySelector('#apiFilter').oninput = function () { renderList(this.value); };
    if (q && q.route) {
      setTimeout(function () {
        var items = el.querySelectorAll('.api-item');
        for (var i = 0; i < items.length; i++) {
          if (items[i].getAttribute('data-route') === q.route) { items[i].click(); items[i].scrollIntoView({ block: 'center' }); break; }
        }
      }, 60);
    }

    listEl.onclick = function (e) {
      var item = e.target.closest('[data-route]');
      if (!item) return;
      var route = item.getAttribute('data-route');
      var def = all.filter(function (x) { return x.route === route; })[0];
      Array.prototype.forEach.call(listEl.querySelectorAll('.api-item'), function (n) { n.classList.remove('on'); });
      item.classList.add('on');
      openEndpoint(def);
    };

    function openEndpoint(def) {
      var panel = el.querySelector('#apiPanel');
      var params = def.params || [];
      panel.innerHTML = '<div class="api-panel-head"><b>' + esc(def.name) + '</b><code>' + esc(def.route) + '</code><span class="tag">' + esc(def.method) + '</span></div>' +
        '<div class="api-form" id="apiForm">' + (params.length ? params.map(function (p) {
          return '<div class="field" style="margin:0"><label>' + esc(p) + '</label><input class="input" data-param="' + X.attr(p) + '" placeholder="可选"></div>';
        }).join('') : '<div class="hint">该接口无需参数</div>') + '</div>' +
        '<div style="padding:12px 16px;display:flex;gap:10px;align-items:center;border-bottom:1px solid var(--line)"><button class="btn small solid" id="apiRun">执行</button>' +
        '<button class="switch on" id="apiCookie" type="button" aria-label="携带 cookie"></button><span class="hint">携带 cookie</span>' +
        '<span class="hint" id="apiState"></span></div>' +
        '<pre class="api-out" id="apiOut">// 返回结果将显示在这里</pre>';
      panel.querySelector('#apiCookie').onclick = function () { this.classList.toggle('on'); };
      panel.querySelector('#apiRun').onclick = function () {
        var paramsObj = {};
        Array.prototype.forEach.call(panel.querySelectorAll('[data-param]'), function (inp) {
          if (inp.value) paramsObj[inp.getAttribute('data-param')] = inp.value;
        });
        var state = panel.querySelector('#apiState');
        var out = panel.querySelector('#apiOut');
        state.textContent = '请求中…';
        var useCookie = panel.querySelector('#apiCookie').classList.contains('on');
        API.request(def.route, paramsObj, { method: def.method, noCookie: !useCookie }).then(function (body) {
          state.textContent = '成功';
          out.textContent = JSON.stringify(body, null, 2).slice(0, 20000);
        }).catch(function (err) {
          state.textContent = '失败';
          out.textContent = JSON.stringify({ error: err.message, code: err.code, body: err.body || null }, null, 2);
        });
      };
    }
  };


  /* ---------- 注册 ---------- */
  views.register = async function (el) {
    var third = X.isThirdParty();
    el.innerHTML = '<div class="page-head"><h1>注册网易云账号</h1><span class="sub">SIGN UP</span></div>' +
      (third ? '<div class="risk"><b>数据风险提示</b><br>当前使用第三方服务器（' + esc(X.baseUrl()) + '）中转注册请求，手机号、验证码、密码可能被不法分子截获，请确认信任该服务。</div>' : '') +
      '<div class="detail-head" style="padding-top:0"><div class="detail-cover" style="width:88px"><div class="artist-cover">' + X.cover('', { size: 200, title: '新' }) + '</div></div>' +
      '<div class="detail-main"><div class="detail-kicker">' + (third ? 'THIRD-PARTY' : 'LOCAL') + '</div>' +
      '<h1 class="detail-title" style="font-size:22px">创建网易云账号</h1>' +
      '<p class="hint">注册即视为同意网易云音乐用户协议。已有账号可<a href="#/login" style="color:var(--gold-2)">直接登录</a>。</p></div></div>' +
      '<div style="max-width:520px">' +
      '<div class="field"><label>手机号</label><div style="display:flex;gap:10px"><input class="input" id="rgPhone" inputmode="numeric" placeholder="中国大陆手机号"><button class="btn small" id="rgCheck" type="button">检测</button></div></div>' +
      '<div class="field"><label>验证码</label><div style="display:flex;gap:10px"><input class="input" id="rgCode" placeholder="请输入验证码"><button class="btn small" id="rgSend" type="button">获取验证码</button><button class="btn small" id="rgVerify" type="button">校验</button></div></div>' +
      '<div class="field"><label>密码</label><input class="input" id="rgPwd" type="password" placeholder="8-20 位，含字母与数字"></div>' +
      '<div class="field"><label>昵称</label><input class="input" id="rgNick" placeholder="2-16 个字符" maxlength="16"></div>' +
      '<div style="display:flex;gap:10px;align-items:center;margin-top:6px"><button class="btn solid" id="rgSubmit" type="button">注 册</button><span class="hint" id="rgOut"></span></div>' +
      '</div>';

    var out = el.querySelector('#rgOut');
    var accepted = false;
    function ensureRisk() {
      if (!third || accepted) return Promise.resolve(true);
      return X.confirm('注册数据风险确认',
        '即将通过 <b>' + esc(X.baseUrl()) + '</b> 提交手机号、验证码与密码。该服务器由第三方提供，上述信息在传输过程中<b>可能被不法分子截获</b>。<br><br>是否继续？',
        '我已知晓，继续').then(function (ok) { if (ok) accepted = true; return ok; });
    }
    function phone() { return (el.querySelector('#rgPhone').value || '').trim(); }

    el.querySelector('#rgCheck').onclick = function () {
      var ph = phone();
      if (!/^1\d{10}$/.test(ph)) { out.textContent = '手机号格式不正确'; return; }
      API.api('/cellphone/existence/check', { phone: ph }).then(function (r) {
        out.textContent = r.exist === 1 || r.code === 200 ? '该手机号已注册，可直接登录' : '该手机号可注册';
      }).catch(function (e) { out.textContent = e.message; });
    };
    el.querySelector('#rgSend').onclick = function () {
      var ph = phone();
      if (!/^1\d{10}$/.test(ph)) { out.textContent = '手机号格式不正确'; return; }
      ensureRisk().then(function (ok) {
        if (!ok) return;
        out.textContent = '发送中…';
        API.sendCaptcha(ph).then(function () { out.textContent = '验证码已发送'; }).catch(function (e) { out.textContent = e.message; });
      });
    };
    el.querySelector('#rgVerify').onclick = function () {
      var ph = phone(), code = (el.querySelector('#rgCode').value || '').trim();
      if (!code) { out.textContent = '请输入验证码'; return; }
      API.api('/captcha/verify', { phone: ph, captcha: code }).then(function () {
        out.textContent = '验证码校验通过';
      }).catch(function (e) { out.textContent = e.message; });
    };
    el.querySelector('#rgSubmit').onclick = function () {
      var ph = phone();
      var code = (el.querySelector('#rgCode').value || '').trim();
      var pwd = el.querySelector('#rgPwd').value;
      var nick = (el.querySelector('#rgNick').value || '').trim();
      if (!/^1\d{10}$/.test(ph)) { out.textContent = '手机号格式不正确'; return; }
      if (!code) { out.textContent = '请输入验证码'; return; }
      if (pwd.length < 8) { out.textContent = '密码至少 8 位'; return; }
      if (!nick) { out.textContent = '请输入昵称'; return; }
      ensureRisk().then(function (ok) {
        if (!ok) return;
        out.textContent = '注册中…';
        API.api('/register/cellphone', { phone: ph, captcha: code, password: pwd, nickname: nick }).then(function (r) {
          if (r && r.code === 200) {
            if (r.cookie) API.saveSession({ cookie: r.cookie, guest: false, userId: (r.account && r.account.id) || 0 });
            X.toast('注册成功，已自动登录');
            location.hash = '#/me';
          } else {
            out.textContent = (r && (r.message || r.msg)) || '注册失败';
          }
        }).catch(function (e) { out.textContent = e.message || '注册失败'; });
      });
    };
  };

  window.Views = views;
})();