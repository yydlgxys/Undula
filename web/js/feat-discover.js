/* Undula · 发现 / 资料 / 漫游 / 激活（feat-discover.js）
 * 覆盖接口：/personalized*、/recommend/*、/homepage/*、/banner、/calendar、
 * /user/account、/user/detail、/user/update、/avatar/upload、/user/binding*、/rebind、
 * /nickname/check、/setting、/countries/code/list、/personal/fm、/personal_fm_mode、/fm_trash、
 * /playmode/*、/scrobble、/check/music、/search/default、/search/suggest、/search/match、
 * /search/multimatch、/search/hot、/search/hot/detail、/cloudsearch、
 * /activate/init/profile、/cellphone/existence/check、/captcha/sent、/captcha/verify
 */
(function () {
  'use strict';
  var X = window.XY;
  var XK = window.XK;
  var views = window.Views = window.Views || {};
  var pages = window.XY_FEATURE_PAGES = window.XY_FEATURE_PAGES || [];

  pages.push({ path: '/discover-plus', view: 'discover-plus', title: '发现进阶', en: 'DISCOVER+', desc: '推荐歌单/新歌/新碟/MV/电台、每日推荐与首页模块', cat: '发现', icon: 'i-home' });
  pages.push({ path: '/profile', view: 'profile', title: '账号资料', en: 'PROFILE', desc: '资料编辑、头像上传、绑定与登录设置', cat: '用户', icon: 'i-user' });
  pages.push({ path: '/calendar', view: 'calendar', title: '音乐日历', en: 'CALENDAR', desc: '按日期查看音乐日历与节日数据', cat: '发现', icon: 'i-chart' });
  pages.push({ path: '/fm-mode', view: 'fm-mode', title: '漫游模式', en: 'RADIO MODE', desc: '私人 FM、模式切换、心动模式与播放上报', cat: '推荐', icon: 'i-radio' });
  pages.push({ path: '/activate', view: 'activate', title: '资料初始化', en: 'ACTIVATE', desc: '新账号昵称初始化、昵称查重与验证码校验', cat: '登录', icon: 'i-check' });

  function needLogin(el, text) { if (!API.isLoggedIn()) { el.innerHTML = XK.pageHead('需要登录', 'SIGN IN') + XK.needLogin(text); return true; } return false; }
  function okError(el, e, title) { if (el.isConnected) el.innerHTML = XK.pageHead(title || '加载失败', 'ERROR') + XK.empty(XK.errText(e)); }

  /* ============ 发现进阶 ============ */
  views['discover-plus'] = async function (el) {
    el.innerHTML = XK.pageHead('发现进阶', 'DISCOVER PLUS', '聚合每日推荐、新歌新碟、推荐 MV / 电台、独家内容与首页模块。') + XK.loading();
    try {
      var rs = await Promise.all([
        XK.get('/personalized', { limit: 12 }).catch(function () { return {}; }),
        XK.get('/personalized/newsong', { limit: 12 }).catch(function () { return {}; }),
        XK.get('/personalized/mv', {}).catch(function () { return {}; }),
        XK.get('/personalized/djprogram', {}).catch(function () { return {}; }),
        XK.get('/personalized/privatecontent', {}).catch(function () { return {}; }),
        XK.get('/recommend/resource', {}).catch(function () { return {}; }),
        XK.get('/recommend/songs', {}).catch(function () { return {}; }),
        XK.get('/banner', { type: 0 }).catch(function () { return {}; }),
        XK.get('/homepage/block/page', {}).catch(function () { return {}; })
      ]);
      if (!el.isConnected) return;
      var personalized = (rs[0] && rs[0].result) || [];
      var news = (rs[1] && rs[1].result) || [];
      var mvs = (rs[2] && (rs[2].result || rs[2].data)) || [];
      var djs = (rs[3] && (rs[3].result || rs[3].data)) || [];
      var exclusive = (rs[4] && (rs[4].result || rs[4].data)) || [];
      var recPl = (rs[5] && rs[5].recommend) || [];
      var daily = (rs[6] && rs[6].data && rs[6].data.dailySongs) || [];
      var banners = (rs[7] && rs[7].banners) || [];
      var blocks = (rs[8] && rs[8].data && rs[8].data.blocks) || [];

      var html = '';
      if (banners.length) {
        html += XK.sec('焦点', 'BANNER', '<div class="grid videos">' + banners.slice(0, 6).map(function (b) {
          var url = String(b.url || '');
          var open = /^https?:\/\//i.test(url) ? ' href="' + X.attr(url) + '" target="_blank" rel="noreferrer"'
            : (url.charAt(0) === '#' ? ' data-go="' + X.attr(url) + '"'
              : (url.charAt(0) === '/' ? ' data-go="#' + X.attr(url) + '"' : ''));
          return '<div class="card"' + open + '>' +
            XK.cover(b.pic || b.imageUrl, b.typeTitle || '推荐', 500) + '<div class="card-title">' + XK.esc(b.typeTitle || '推荐') + '</div></div>';
        }).join('') + '</div>');
      }
      if (daily.length) {
        html += XK.sec('每日推荐', 'DAILY', '<div id="discoverDaily">' + XK.songRows(daily.slice(0, 30)) + '</div>', '#/daily');
      }
      if (personalized.length) html += XK.sec('推荐歌单', 'PLAYLISTS', XK.cards(personalized, 'playlist'), '#/square');
      if (recPl.length) html += XK.sec('每日推荐歌单', 'RECOMMEND', XK.cards(recPl, 'playlist'));
      if (news.length) {
        var songs = news.map(function (x) { return x.song || x; });
        html += XK.sec('新歌速递', 'NEW SONGS', '<div id="discoverNews">' + XK.songRows(songs) + '</div>');
      }
      if (mvs.length) html += XK.sec('推荐 MV', 'MVs', XK.cards(mvs, 'mv'), '#/mv-hub');
      if (djs.length) {
        var tjPrograms = djs.map(function (x) { return x.program || x; });
        html += XK.sec('推荐电台节目', 'PROGRAMS', XK.cards(tjPrograms, 'program'), '#/dj-hub');
      }
      if (exclusive.length) {
        html += XK.sec('独家内容', 'EXCLUSIVE', XK.grid(exclusive.map(function (x) {
          var name = x.name || x.title || x.copywriter || '独家内容';
          return '<div class="card">' + XK.cover(x.picUrl || x.coverUrl || x.cover || x.imageUrl, name, 300) +
            '<div class="card-title">' + XK.esc(name) + '</div></div>';
        }).join('')));
      }
      if (blocks.length) {
        html += XK.sec('首页模块', 'HOMEPAGE', '<div class="rows">' + blocks.slice(0, 12).map(function (b) {
          var name = (b.uiElement && b.uiElement.mainTitle && b.uiElement.mainTitle.title) || b.blockCode || '模块';
          return '<div class="row"><div class="row-main"><div class="row-t">' + XK.esc(name) + '</div><div class="row-s">' + XK.esc(b.blockCode || '') + '</div></div></div>';
        }).join('') + '</div>');
      }
      html += '<p class="hint" style="margin-top:18px">更喜欢完整时间线？<a href="#/">回到首页</a> · <a href="#/features">功能大全</a></p>';
      el.innerHTML = XK.pageHead('发现进阶', 'DISCOVER PLUS') + html;
      XK.bindSongs(el.querySelector('#discoverDaily'), daily.slice(0, 30));
      XK.bindSongs(el.querySelector('#discoverNews'), news.map(function (x) { return x.song || x; }));
    } catch (e) { okError(el, e, '发现进阶'); }
  };

  /* ============ 账号资料 ============ */
  views.profile = async function (el) {
    if (needLogin(el, '编辑资料、头像与账号绑定需要登录')) return;
    el.innerHTML = XK.pageHead('账号资料', 'PROFILE') + XK.loading();
    try {
      var rs = await Promise.all([
        XK.get('/user/account', { timestamp: Date.now() }).catch(function () { return {}; }),
        XK.get('/user/detail', { uid: API.getSession().userId, timestamp: Date.now() }).catch(function () { return {}; }),
        XK.get('/user/detail/new', { uid: API.getSession().userId, timestamp: Date.now() }).catch(function () { return {}; }),
        XK.get('/user/binding', { uid: API.getSession().userId, timestamp: Date.now() }).catch(function () { return {}; }),
        XK.get('/setting', { timestamp: Date.now() }).catch(function () { return {}; })
      ]);
      if (!el.isConnected) return;
      var acc = rs[0] || {};
      var profile = (rs[1] && rs[1].profile) || (acc.profile) || {};
      var newer = (rs[2] && (rs[2].data || rs[2].profile)) || {};
      var binding = rs[3] || {};
      var settings = (rs[4] && (rs[4].data || rs[4])) || {};
      var detail = Object.assign({}, newer, profile);
      var bindings = (binding && (binding.bindings || binding.data)) || [];
      if (!Array.isArray(bindings)) bindings = [];
      var BIND_LABEL = { 1: '手机号', 2: '邮箱', 3: '微信', 4: 'QQ', 5: '微博', 6: 'Apple', 7: '支付宝' };
      var bindRows = bindings.map(function (v) {
        var label = BIND_LABEL[v.type] || v.bindingType || ('绑定 ' + (v.type == null ? '' : v.type));
        var extra = v.userId ? ('（UID ' + v.userId + '）') : '';
        return [label, extra || (v.expired ? '已过期' : '已绑定')];
      });

      el.innerHTML = XK.pageHead('账号资料', 'PROFILE') +
        '<div class="detail-head" style="padding-top:0"><div class="detail-cover" style="width:120px"><div class="artist-cover">' +
        XK.cover(detail.avatarUrl, detail.nickname, 300) + '</div></div><div class="detail-main">' +
        '<div class="detail-kicker">ACCOUNT</div><h1 class="detail-title" style="font-size:22px">' + XK.esc(detail.nickname || '网易云用户') + '</h1>' +
        '<div class="detail-meta"><span>UID ' + XK.esc(API.getSession().userId || '-') + '</span>' +
        '<span>Lv.' + XK.esc(detail.level || '-') + '</span>' +
        '<span>' + XK.esc(detail.signature || '还没有签名') + '</span></div>' +
        '<div class="mini-actions"><button class="btn small solid" id="pfEdit" type="button">编辑资料</button>' +
        '<label class="btn small" style="cursor:pointer">上传头像<input id="pfAvatarFile" type="file" accept="image/*" style="display:none"></label>' +
        '<button class="btn small" id="pfNickCheck" type="button">昵称查重</button>' +
        '<a class="btn small" href="#/settings">账号设置</a></div></div></div>' +
        XK.kv(detail, [['userId', '用户 ID'], ['nickname', '昵称'], ['signature', '签名'], ['gender', '性别'], ['birthday', '生日'], ['province', '省份'], ['city', '城市'], ['followeds', '粉丝'], ['follows', '关注'], ['playlistCount', '歌单数'], ['avatarUrl', '头像']]) +
        XK.sec('账号绑定', 'BINDING', bindRows.length ? '<div class="kv">' + bindRows.map(function (b) {
          return '<div class="kv-line"><span class="kv-k">' + XK.esc(b[0]) + '</span><span class="kv-v">' + XK.esc(String(b[1])) + '</span></div>';
        }).join('') + '</div>' : XK.empty('暂无可显示的绑定信息')) +
        XK.sec('登录设置', 'SETTING', XK.jsonView(settings, 4000)) +
        '<p class="hint" style="margin-top:14px">头像上传会经由本地接口转发到网易云图床；如失败可稍后再试。绑定 / 改绑手机号需要短信验证码，可在「账号设置」或登录页完成。</p>';

      el.querySelector('#pfEdit').onclick = function () {
        XK.formModal({
          title: '编辑资料', okText: '保存',
          fields: [
            { key: 'nickname', label: '昵称', value: detail.nickname || '', required: true },
            { key: 'signature', label: '签名', type: 'textarea', value: detail.signature || '' },
            { key: 'gender', label: '性别', type: 'select', value: String(detail.gender || 0), options: [{ value: '0', label: '保密' }, { value: '1', label: '男' }, { value: '2', label: '女' }] },
            { key: 'birthday', label: '生日（时间戳，可留空）', value: String(detail.birthday || '') },
            { key: 'province', label: '省份 ID（可留空）', value: String(detail.province || '') },
            { key: 'city', label: '城市 ID（可留空）', value: String(detail.city || '') }
          ]
        }).then(function (v) {
          if (!v) return;
          XK.post('/user/update', v).then(function () {
            X.toast('资料已更新');
            views.profile(el);
          }).catch(function (e) { X.toast(XK.errText(e), 'err'); });
        });
      };
      el.querySelector('#pfNickCheck').onclick = function () {
        XK.formModal({ title: '昵称查重', fields: [{ key: 'nickname', label: '昵称', required: true }] }).then(function (v) {
          if (!v) return;
          XK.post('/nickname/check', { nickname: v.nickname }).then(function (r) {
            X.toast(r && r.duplicated === true ? '该昵称已被占用' : '该昵称可用', '', 2400);
          }).catch(function (e) { X.toast(XK.errText(e), 'err'); });
        });
      };
      el.querySelector('#pfAvatarFile').onchange = function () {
        var file = this.files && this.files[0];
        if (!file) return;
        if (file.size > 4 * 1024 * 1024) { X.toast('图片请小于 4MB', 'err'); return; }
        var fd = new FormData();
        fd.append('imgFile', file);
        fd.append('imgSize', '300');
        fd.append('imgX', '0');
        fd.append('imgY', '0');
        var sess = API.getSession();
        if (sess.cookie) fd.append('cookie', sess.cookie);
        X.toast('正在上传头像…');
        fetch(X.baseUrl() + '/avatar/upload', { method: 'POST', body: fd })
          .then(function (r) { return r.json(); })
          .then(function (b) {
            if (b && (b.code === 200 || b.data)) { X.toast('头像已更新'); views.profile(el); }
            else X.toast((b && (b.msg || b.message)) || '头像上传失败', 'err');
          }).catch(function (e) { X.toast('头像上传失败：' + (e.message || ''), 'err'); });
      };
    } catch (e) { okError(el, e, '账号资料'); }
  };

  /* ============ 音乐日历 ============ */
  views.calendar = async function (el) {
    var today = new Date();
    var y = today.getFullYear(), m = String(today.getMonth() + 1).padStart(2, '0'), d = String(today.getDate()).padStart(2, '0');
    el.innerHTML = XK.pageHead('音乐日历', 'CALENDAR', '选择日期查看当天的音乐日历 / 节日数据。') +
      '<div class="run-toolbar"><div class="field" style="margin:0"><label>开始</label><input class="input" id="calStart" type="date" value="' + y + '-' + m + '-' + d + '"></div>' +
      '<div class="field" style="margin:0"><label>结束</label><input class="input" id="calEnd" type="date" value="' + y + '-' + m + '-' + d + '"></div>' +
      '<button class="btn small solid" id="calRun" type="button">查询</button><span class="hint" id="calState"></span></div><div id="calOut">' + XK.loading() + '</div>';
    var out = el.querySelector('#calOut');
    function run() {
      var s = el.querySelector('#calStart').value, e = el.querySelector('#calEnd').value;
      if (!s || !e) { X.toast('请选择日期'); return; }
      var st = new Date(s + 'T00:00:00').getTime(), en = new Date(e + 'T23:59:59').getTime();
      el.querySelector('#calState').textContent = '查询中…';
      XK.get('/calendar', { startTime: st, endTime: en, timestamp: Date.now() }).then(function (b) {
        if (!el.isConnected) return;
        el.querySelector('#calState').textContent = '';
        var data = b && (b.data || b);
        var events = (data && (data.calendarEvents || data.events || data.list || data.calendars)) || [];
        if (Array.isArray(events) && events.length) {
          out.innerHTML = '<div class="rows">' + events.map(function (ev) {
            var title = ev.title || ev.name || ev.eventName || ev.desc || '音乐日历';
            var time = ev.startTime || ev.date || ev.time || '';
            var desc = ev.desc || ev.description || ev.content || '';
            return '<div class="row"><div class="row-main"><div class="row-t">' + XK.esc(title) + '</div><div class="row-s">' + XK.esc(desc || '') + '</div></div>' +
              (time ? '<span class="row-dur">' + XK.esc(X.fmtDate(Number(time)) || '') + '</span>' : '') + '</div>';
          }).join('') + '</div>';
        } else {
          out.innerHTML = '<div class="hint" style="margin-bottom:10px">该日期暂无 calendrical 数据（部分账号 / 版本接口返回为空）。</div>' + XK.jsonView(b, 6000);
        }
      }).catch(function (e2) { if (el.isConnected) { el.querySelector('#calState').textContent = ''; out.innerHTML = XK.empty(XK.errText(e2)); } });
    }
    el.querySelector('#calRun').onclick = run;
    run();
  };

  /* ============ 漫游模式 ============ */
  views['fm-mode'] = async function (el) {
    el.innerHTML = XK.pageHead('漫游模式', 'RADIO MODE', '私人 FM、漫游模式、心动模式与播放上报。') + XK.loading();
    try {
      var rs = await Promise.all([
        XK.post('/personal_fm', {}).catch(function () { return {}; }),
        XK.post('/personal/fm/mode', { mode: 'DEFAULT', limit: 3 }).catch(function () { return {}; })
      ]);
      if (!el.isConnected) return;
      var fm = rs[0] || {};
      var modeData = rs[1] || {};
      var songs = fm.data || fm.songs || [];
      el.innerHTML = XK.pageHead('漫游模式', 'RADIO MODE') +
        '<div class="run-toolbar"><button class="btn small solid" id="fmPlay" type="button">播放漫游队列</button>' +
        '<button class="btn small" id="fmDislike" type="button">不喜欢当前</button>' +
        '<button class="btn small" id="fmModeBtn" type="button">切换模式</button>' +
        '<button class="btn small" id="fmHeart" type="button">心动模式</button>' +
        '<span class="hint">模式会随账号偏好生效</span></div>' +
        XK.sec('漫游队列', 'FM', songs.length ? '<div id="fmSongs">' + XK.songRows(songs) + '</div>' : XK.empty('未获取到漫游歌曲，可稍后重试或先登录')) +
        XK.sec('模式数据', 'MODE', XK.jsonView(modeData, 6000));
      XK.bindSongs(el.querySelector('#fmSongs'), songs);
      el.querySelector('#fmPlay').onclick = function () {
        if (!songs.length) { X.toast('队列为空'); return; }
        Player.playList(songs, 0);
      };
      el.querySelector('#fmDislike').onclick = function () {
        var cur = Player.state && Player.state.track;
        if (!cur) { X.toast('当前没有播放歌曲'); return; }
        XK.post('/fm_trash', { id: cur.id }).then(function () { X.toast('已不再推荐'); }).catch(function (e) { X.toast(XK.errText(e), 'err'); });
      };
      el.querySelector('#fmModeBtn').onclick = function () {
        XK.formModal({
          title: '切换漫游模式', fields: [{
            key: 'mode', label: '模式', type: 'select', value: 'DEFAULT',
            options: [{ value: 'DEFAULT', label: '默认' }, { value: 'FAMILIAR', label: '熟悉' }, { value: 'EXPLORE', label: '探索' }, { value: 'SCENE_RCMD', label: '场景' }, { value: 'aidj', label: 'AI DJ' }]
          }]
        }).then(function (v) {
          if (!v) return;
          XK.post('/personal/fm/mode', v).then(function () { X.toast('模式已切换'); views['fm-mode'](el); }).catch(function (e) { X.toast(XK.errText(e), 'err'); });
        });
      };
      el.querySelector('#fmHeart').onclick = function () {
        var cur = Player.state && Player.state.track;
        if (!cur) { X.toast('当前没有播放歌曲'); return; }
        XK.post('/playmode/intelligence/list', { id: cur.id, pid: '3778678', sid: String(cur.id), timestamp: Date.now() })
          .then(function (b) { X.toast('心动模式已开启'); XK.jsonModal ? XK.jsonModal(b) : X.toast('已获取心动模式列表', '', 1200); })
          .catch(function (e) { X.toast(e && e.code === 301 ? '心动模式需要登录后使用' : XK.errText(e), 'err'); });
      };
    } catch (e) { okError(el, e, '漫游模式'); }
  };

  /* ============ 资料初始化 / 激活 ============ */
  views.activate = async function (el) {
    el.innerHTML = XK.pageHead('资料初始化', 'ACTIVATE', '新账号昵称初始化、昵称查重、手机号存在性与验证码校验。') +
      XK.sec('初始化昵称', 'INIT PROFILE', '<div class="field"><label>昵称</label><input class="input" id="acNick" placeholder="2-16 个字符" maxlength="16"></div>' +
        '<div class="mini-actions"><button class="btn small solid" id="acInit" type="button">初始化</button>' +
        '<button class="btn small" id="acCheck" type="button">昵称查重</button><span class="hint" id="acOut"></span></div>') +
      XK.sec('手机号预检', 'PHONE', '<div class="field"><label>手机号</label><div style="display:flex;gap:10px"><input class="input" id="acPhone" placeholder="中国大陆手机号"><button class="btn small" id="acExist" type="button">检测是否存在</button></div></div>' +
        '<div class="field"><label>验证码</label><div style="display:flex;gap:10px"><input class="input" id="acCode" placeholder="请输入验证码"><button class="btn small" id="acSend" type="button">发送</button><button class="btn small" id="acVerify" type="button">校验</button></div></div>' +
        '<p class="hint">验证码会真实发送到手机；频繁调用可能触发风控，请谨慎操作。</p>') +
      XK.sec('说明', 'ABOUT', '<p class="hint">若你的账号还没有昵称，可先点「初始化」；正式注册请前往 <a href="#/register">注册网易云账号</a>。</p>');
    var out = el.querySelector('#acOut');
    el.querySelector('#acInit').onclick = function () {
      var nick = el.querySelector('#acNick').value.trim();
      if (!nick) { out.textContent = '请输入昵称'; return; }
      out.textContent = '提交中…';
      XK.post('/activate/init/profile', { nickname: nick }).then(function (b) {
        out.textContent = (b && b.code === 200) ? '初始化成功' : ((b && (b.msg || b.message)) || '初始化失败');
      }).catch(function (e) { out.textContent = XK.errText(e); });
    };
    el.querySelector('#acCheck').onclick = function () {
      var nick = el.querySelector('#acNick').value.trim();
      if (!nick) { out.textContent = '请输入昵称'; return; }
      XK.post('/nickname/check', { nickname: nick }).then(function (b) {
        if (b && b.duplicated === true) out.textContent = '该昵称已被占用';
        else if (b && b.code === 200) out.textContent = '该昵称可用';
        else out.textContent = (b && (b.msg || b.message)) || '查重失败';
      }).catch(function (e) { out.textContent = XK.errText(e); });
    };
    el.querySelector('#acExist').onclick = function () {
      var phone = el.querySelector('#acPhone').value.trim();
      if (!/^1\d{10}$/.test(phone)) { out.textContent = '手机号格式不正确'; return; }
      XK.post('/cellphone/existence/check', { phone: phone }).then(function (b) {
        out.textContent = (b && b.exist === 1) ? '该手机号已注册' : '该手机号未注册';
      }).catch(function (e) { out.textContent = XK.errText(e); });
    };
    var lastCaptchaAt = 0;
    el.querySelector('#acSend').onclick = function () {
      var phone = el.querySelector('#acPhone').value.trim();
      if (!/^1\d{10}$/.test(phone)) { out.textContent = '手机号格式不正确'; return; }
      var now = Date.now();
      if (now - lastCaptchaAt < 60000) { out.textContent = '验证码发送过于频繁，请稍后再试'; return; }
      X.confirm('发送短信验证码', '将向 <b>' + esc(phone) + '</b> 发送真实短信验证码，是否继续？', '发送验证码').then(function (ok) {
        if (!ok) return;
        lastCaptchaAt = Date.now();
        out.textContent = '发送中…';
        XK.post('/captcha/sent', { phone: phone }).then(function () { out.textContent = '验证码已发送'; }).catch(function (e) { out.textContent = XK.errText(e); });
      });
    };
    el.querySelector('#acVerify').onclick = function () {
      var phone = el.querySelector('#acPhone').value.trim();
      var code = el.querySelector('#acCode').value.trim();
      if (!/^1\d{10}$/.test(phone) || !code) { out.textContent = '请填写手机号与验证码'; return; }
      XK.post('/captcha/verify', { phone: phone, captcha: code }).then(function () { out.textContent = '验证码校验通过'; }).catch(function (e) { out.textContent = XK.errText(e); });
    };
  };
})();
