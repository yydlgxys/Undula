/* Undula · 歌单管理 / 收藏订阅 / 云盘 / 榜单 / 歌单广场 / 喜欢工具箱
 * 把 NeteaseCloudMusicApi 4.30.0 中 library 相关接口接入播放器界面。
 * 依赖：window.XY / window.XK / window.API / window.Player / window.Manage
 */
(function () {
  'use strict';

  var X = window.XY;
  var XK = window.XK;
  var esc = X.esc;
  var views = window.Views = window.Views || {};

  /* =========================================================
   * 一、基础工具
   * ========================================================= */
  function alive(el) { return !!(el && el.isConnected); }
  function arr(v) { return Array.isArray(v) ? v : []; }
  function num(v) { return Number(v) || 0; }
  function pad2(n) { n = String(n); return n.length < 2 ? '0' + n : n; }
  function cnt(n) { return X.fmtCount(n); }
  function errText(e) { return XK.errText(e); }
  function oneLine(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }

  function dateStr(ts) {
    var n = num(ts);
    if (!n) return '';
    var d = new Date(n);
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function rel(ts) {
    if (!ts) return '';
    try { return X.relTime(ts) || ''; } catch (e) { return ''; }
  }
  function txt(s) {
    return esc(String(s == null ? '' : s)).replace(/\r\n/g, '\n').replace(/\n/g, '<br>');
  }

  /* 带 timestamp 的只读请求，避免浏览器 / 中间层缓存 */
  function get(path, params) {
    var out = {}, k;
    if (params) {
      for (k in params) {
        if (Object.prototype.hasOwnProperty.call(params, k)) out[k] = params[k];
      }
    }
    if (!out.timestamp) out.timestamp = Date.now();
    return XK.get(path, out);
  }

  /* 失败转成 {__error}，让页面其它区块继续渲染 */
  function soft(p) {
    return p.then(function (b) { return b; }, function (e) { return { __error: e }; });
  }
  function okOf(r) { return r && !r.__error ? r : {}; }
  function errOf(r) { return r && r.__error ? r.__error : null; }

  function pageHead(t, sub, desc) { return XK.pageHead(t, sub, desc); }
  function loading(t) { return XK.loading(t || '正在拾取…'); }
  function emptyBox(t) { return XK.empty(t); }
  function sec(t, en, body, more) { return XK.sec(t, en, body, more); }
  function hint(html) { return '<p class="hint" style="line-height:1.9;margin:6px 0">' + html + '</p>'; }
  function tagChip(text) { return XK.chip(text); }

  function loginBox(text) {
    return '<div class="empty"><div class="glyph">U</div>' + esc(text || '此功能需要登录后使用') +
      '<div style="margin-top:14px"><a class="btn small" href="#/login">前往登录</a></div></div>';
  }
  function moreBtn(label) {
    return '<div style="text-align:center;padding:16px 0">' +
      '<button class="btn small" data-more="1">' + esc(label || '加载更多') + '</button></div>';
  }
  function endLine(text) {
    return '<div class="hint" style="text-align:center;padding:14px 0">' + esc(text || '已经到底了') + '</div>';
  }

  function statGrid(items) {
    var list = arr(items).filter(function (it) { return it && it[0] != null && it[0] !== ''; });
    if (!list.length) return '';
    return '<div class="stat-grid">' + list.map(function (it) {
      return '<div class="stat-card"><b>' + esc(String(it[0])) + '</b><span>' + esc(String(it[1] || '')) + '</span></div>';
    }).join('') + '</div>';
  }

  function chipRow(label, items, active, attr) {
    return '<div class="mini-actions" style="margin:4px 0 10px">' +
      (label ? '<span class="hint" style="min-width:44px;font-size:11.5px">' + esc(label) + '</span>' : '') +
      arr(items).map(function (v) {
        var val = (v && typeof v === 'object') ? v.value : v;
        var text = (v && typeof v === 'object') ? v.label : v;
        return '<button class="chip' + (String(val) === String(active) ? ' on' : '') + '" ' +
          attr + '="' + X.attr(val) + '">' + esc(text) + '</button>';
      }).join('') + '</div>';
  }

  function tabBar(items, active) { return XK.tabsHTML(items, active); }

  /* 自定义 tab 绑定：root 为包裹容器（内含 .tabs），比 XK.bindTabs 更宽容 */
  function bindTabs(root, cb) {
    if (!root) return;
    root.onclick = function (e) {
      var b = e.target.closest('[data-tab]');
      if (!b) return;
      var all = root.querySelectorAll('[data-tab]');
      for (var i = 0; i < all.length; i++) all[i].classList.remove('on');
      b.classList.add('on');
      cb(b.getAttribute('data-tab'));
    };
  }

  function detailHead(coverUrl, kicker, title, metaHtml, actionsHtml, desc) {
    return '<div class="detail-head">' +
      '<div class="detail-cover">' + X.cover(coverUrl, { size: 400, title: title }) + '</div>' +
      '<div class="detail-main"><div class="detail-kicker">' + esc(kicker || '') + '</div>' +
      '<h1 class="detail-title">' + esc(title || '') + '</h1>' +
      '<div class="detail-meta">' + (metaHtml || '') + '</div>' +
      '<div class="detail-actions">' + (actionsHtml || '') + '</div>' +
      (desc ? '<div class="detail-desc" data-desc="1">' + txt(desc) + '</div>' : '') +
      '</div></div>';
  }
  function bindDescToggle(root) {
    var d = root.querySelector('[data-desc]');
    if (d) d.onclick = function () { this.classList.toggle('open'); };
  }

  /* 在 XK.songRows / XK.bindSongs 之后补挂自定义按钮：捕获阶段拦截，避免触发播放 */
  function captureOn(root, attr, fn) {
    if (!root) return;
    root.addEventListener('click', function (e) {
      var b = e.target.closest('[' + attr + ']');
      if (!b) return;
      e.preventDefault();
      e.stopPropagation();
      fn(b);
    }, true);
  }
  function addRowActions(box, htmlFn) {
    if (!box) return;
    var rows = box.querySelectorAll('.row');
    for (var i = 0; i < rows.length; i++) {
      var act = rows[i].querySelector('.row-act');
      if (act) act.insertAdjacentHTML('beforeend', htmlFn(i));
    }
  }

  function renderSongs(box, songs, opts) {
    if (!box) return;
    var list = arr(songs);
    box.innerHTML = XK.songRows(list, opts);
    XK.bindSongs(box, list);
  }

  /* 写操作统一封装：按钮禁用 → 成功提示 → 失败提示 */
  function runWrite(btn, promise, okMsg, after) {
    if (btn) { btn.disabled = true; }
    promise.then(function () {
      if (btn) btn.disabled = false;
      if (okMsg) X.toast(okMsg);
      if (after) after();
    }, function (e) {
      if (btn) btn.disabled = false;
      X.toast(errText(e), 'err');
    });
  }

  function myUid() {
    var s = API.getSession ? API.getSession() : {};
    return s && s.userId ? s.userId : 0;
  }

  /* 上传类接口（multipart）只能直连 API，拼上 cookie 查询参数 */
  function uploadUrl(path) {
    var b = String(X.baseUrl() || '').replace(/\/+$/, '');
    if (!b) return '';
    var s = API.getSession ? API.getSession() : {};
    return b + path + (path.indexOf('?') >= 0 ? '&' : '?') + 'timestamp=' + Date.now() +
      (s && s.cookie ? '&cookie=' + encodeURIComponent(s.cookie) : '');
  }
  function uploadNote() {
    return '上传走 multipart 表单，需要浏览器能直连 API（本地服务或同源代理）；公共服务器的只读中转不支持，请在设置里切换到本地服务。';
  }

  /* =========================================================
   * 二、卡片 / 列表渲染
   * ========================================================= */
  function plCoverOf(p) { return p.coverImgUrl || p.picUrl || p.cover || ''; }
  function plNameOf(p) { return p.name || p.title || '未命名歌单'; }
  function plSubOf(p) {
    return (p.creator && p.creator.nickname) || p.copywriter || p.creatorName || '';
  }
  function plBadgeOf(p) {
    if (p.playCount) return cnt(p.playCount);
    if (p.trackCount) return p.trackCount + ' 首';
    return '';
  }

  function playlistsGrid(list, opts) {
    opts = opts || {};
    list = arr(list).filter(Boolean);
    if (!list.length) return emptyBox(opts.emptyText || '暂无歌单');
    var pre = opts.manage ? '#/pl-manage/' : '#/playlist/';
    return '<div class="grid">' + list.map(function (p) {
      var name = plNameOf(p);
      var sub = plSubOf(p);
      return '<a class="card" href="' + pre + X.attr(p.id) + '">' +
        X.cover(plCoverOf(p), { size: 300, title: name, badge: plBadgeOf(p) }) +
        '<div class="card-title">' + esc(name) + '</div>' +
        (sub ? '<div class="card-sub">' + esc(oneLine(sub).slice(0, 40)) + '</div>' : '') + '</a>';
    }).join('') + '</div>';
  }

  function albumGrid(list, opts) {
    opts = opts || {};
    list = arr(list).filter(Boolean);
    if (!list.length) return emptyBox(opts.emptyText || '暂无专辑');
    return '<div class="grid">' + list.map(function (a) {
      var artist = (a.artist && a.artist.name) || (arr(a.artists)[0] && arr(a.artists)[0].name) || a.artistName || '';
      var badge = a.size ? a.size + ' 首' : (a.publishTime ? String(a.publishTime).slice(0, 4) : '');
      return '<a class="card" href="#/album/' + X.attr(a.id) + '">' +
        X.cover(a.picUrl || a.blurPicUrl, { size: 300, title: a.name, badge: badge }) +
        '<div class="card-title">' + esc(a.name || '未命名专辑') + '</div>' +
        (artist ? '<div class="card-sub">' + esc(artist) + '</div>' : '') + '</a>';
    }).join('') + '</div>';
  }

  function artistGrid(list, opts) {
    opts = opts || {};
    list = arr(list).filter(Boolean);
    if (!list.length) return emptyBox(opts.emptyText || '暂无歌手');
    return '<div class="grid">' + list.map(function (a) {
      var name = a.name || a.nickname || '歌手';
      var id = a.id || a.artistId || a.userId;
      var sub = (arr(a.alias)[0]) || (a.fansCount ? '粉丝 ' + cnt(a.fansCount) : '') || (a.musicSize ? a.musicSize + ' 首' : '');
      return '<a class="card" href="#/artist/' + X.attr(id) + '">' +
        '<div class="artist-cover">' + X.cover(a.picUrl || a.img1v1Url || a.avatar, { size: 300, title: name }) + '</div>' +
        '<div class="card-title" style="text-align:center">' + esc(name) + '</div>' +
        (sub ? '<div class="card-sub" style="text-align:center">' + esc(String(sub).slice(0, 28)) + '</div>' : '') + '</a>';
    }).join('') + '</div>';
  }

  function mvGrid(list, opts) {
    opts = opts || {};
    list = arr(list).filter(Boolean);
    if (!list.length) return emptyBox(opts.emptyText || '暂无 MV');
    return '<div class="grid videos">' + list.map(function (m) {
      var id = m.id || m.mvid;
      var name = m.name || m.title || 'MV';
      var cover = m.cover || m.picUrl || m.imgurl || '';
      return '<a class="card" href="javascript:void(0)" data-mv="' + X.attr(id) + '">' +
        '<div class="cover" style="aspect-ratio:16/9">' +
        (cover ? '<img src="' + X.attr(X.picUrl(cover, 500)) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' : '') +
        '<span class="cover-fallback">' + esc(X.fallbackChar(name)) + '</span>' +
        (m.playCount ? '<span class="badge">' + cnt(m.playCount) + '</span>' : '') + '</div>' +
        '<div class="card-title">' + esc(name) + '</div>' +
        '<div class="card-sub">' + esc(m.artistName || (arr(m.artists)[0] && arr(m.artists)[0].name) || '') + '</div></a>';
    }).join('') + '</div>';
  }

  function djGrid(list, opts) {
    opts = opts || {};
    list = arr(list).filter(Boolean);
    if (!list.length) return emptyBox(opts.emptyText || '暂无电台');
    return '<div class="grid">' + list.map(function (r) {
      var id = r.id || r.rid || r.radioId || r.djRadioId;
      var name = r.name || (r.dj && r.dj.nickname) || '电台';
      var cover = r.picUrl || r.picURL || r.coverUrl || (r.dj && r.dj.picUrl) || r.avatarUrl || '';
      return '<a class="card" href="#/dj/' + X.attr(id) + '">' +
        X.cover(cover, { size: 300, title: name, badge: r.programCount ? r.programCount + ' 期' : '' }) +
        '<div class="card-title">' + esc(name) + '</div>' +
        '<div class="card-sub">' + esc((r.dj && r.dj.nickname) || r.rcmdtext || r.category || '') + '</div></a>';
    }).join('') + '</div>';
  }

  function videoGrid(list, opts) {
    opts = opts || {};
    list = arr(list).filter(Boolean);
    if (!list.length) return emptyBox(opts.emptyText || '暂无视频');
    return '<div class="grid videos">' + list.map(function (v) {
      var vid = v.vid || v.videoId || v.id;
      var name = v.title || v.name || '视频';
      var cover = v.coverUrl || v.cover || '';
      var creator = (arr(v.creator)[0] && (arr(v.creator)[0].nickname || arr(v.creator)[0].userName)) || v.creatorName || '';
      return '<a class="card" href="#/video-detail/' + X.attr(vid) + '"><div class="cover" style="aspect-ratio:16/9">' +
        (cover ? '<img src="' + X.attr(X.picUrl(cover, 500)) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' : '') +
        '<span class="cover-fallback">' + esc(X.fallbackChar(name)) + '</span>' +
        (v.playTime ? '<span class="badge">' + cnt(v.playTime) + '</span>' : '') + '</div>' +
        '<div class="card-title">' + esc(name) + '</div>' +
        '<div class="card-sub">' + esc(creator) + '</div></a>';
    }).join('') + '</div>';
  }

  function songFromCloud(item) {
    if (!item) return null;
    var s = item.simpleSong || item.song || item;
    if (!s || !s.id) return null;
    if (!s.al) s.al = { id: (arr(s.album) && s.album) || 0, name: (s.album && s.album.name) || s.albumName || '', picUrl: (s.album && s.album.picUrl) || '' };
    if (!s.ar) s.ar = s.artists || (s.artist ? [{ id: s.artistId, name: s.artist }] : []);
    if (!s.dt) s.dt = s.duration || 0;
    return s;
  }

  /* =========================================================
   * 三、通用弹窗与写操作
   * ========================================================= */
  function openCreatePlaylist(done) {
    XK.formModal({
      title: '新建歌单',
      okText: '创建',
      fields: [
        { key: 'name', label: '歌单名称', required: true, placeholder: '给歌单起个名字', tip: '最多 40 个字' },
        {
          key: 'privacy', label: '隐私设置', type: 'select', value: '0',
          options: [{ value: '0', label: '公开歌单' }, { value: '10', label: '隐私歌单' }]
        }
      ]
    }).then(function (v) {
      if (!v || !v.name) return;
      get('/playlist/create', { name: v.name, privacy: v.privacy || '0' }).then(function (b) {
        if (b && b.id) {
          X.toast('歌单已创建');
          if (done) done(b.id);
        } else {
          X.toast((b && (b.message || b.msg)) || '创建失败', 'err');
        }
      }).catch(function (e) { X.toast(errText(e), 'err'); });
    });
  }

  function openRenamePlaylist(p, done) {
    XK.formModal({
      title: '修改歌单名',
      okText: '保存',
      fields: [{ key: 'name', label: '新名称', required: true, value: p.name || '', tip: '最多 40 个字' }]
    }).then(function (v) {
      if (!v || !v.name || v.name === p.name) return;
      get('/playlist/name/update', { id: p.id, name: v.name }).then(function () {
        X.toast('歌单名已更新');
        if (done) done();
      }).catch(function (e) { X.toast(errText(e), 'err'); });
    });
  }

  function openEditPlaylist(p, done) {
    XK.formModal({
      title: '编辑歌单资料',
      okText: '保存',
      desc: '名称 / 标签 / 简介',
      fields: [
        { key: 'name', label: '名称', value: p.name || '' },
        { key: 'tags', label: '标签', value: (arr(p.tags)).join(' '), tip: '多个标签用空格或逗号分隔' },
        { key: 'desc', label: '简介', type: 'textarea', rows: 5, value: p.description || '' }
      ]
    }).then(function (v) {
      if (!v) return;
      var tasks = [];
      if (v.name && v.name !== p.name) tasks.push(get('/playlist/name/update', { id: p.id, name: v.name }));
      var newTags = String(v.tags || '').replace(/[,，、]/g, ' ').replace(/\s+/g, ' ').trim();
      var oldTags = arr(p.tags).join(' ');
      if (newTags !== oldTags) tasks.push(get('/playlist/tags/update', { id: p.id, tags: newTags }));
      if (String(v.desc || '') !== String(p.description || '')) {
        tasks.push(get('/playlist/desc/update', { id: p.id, desc: v.desc || '' }));
      }
      if (!tasks.length) { X.toast('没有需要保存的修改'); return; }
      Promise.all(tasks).then(function () {
        X.toast('歌单资料已更新');
        if (done) done();
      }).catch(function (e) { X.toast(errText(e), 'err'); });
    });
  }

  function openDeletePlaylist(p, done) {
    XK.ask('删除歌单', '删除后不可恢复，确定删除《' + esc(p.name || '') + '》吗？', '删除').then(function (ok) {
      if (!ok) return;
      get('/playlist/delete', { id: p.id }).then(function () {
        X.toast('歌单已删除');
        if (done) done();
      }).catch(function (e) { X.toast(errText(e), 'err'); });
    });
  }

  /* 调整我的歌单顺序：/playlist/order/update，ids 逗号分隔 */
  function openPlaylistOrder(done) {
    var uid = myUid();
    if (!uid) { X.toast('请先登录', 'err'); return; }
    get('/user/playlist', { uid: uid, limit: 1000 }).then(function (b) {
      var mine = arr(b.playlist).filter(function (p) { return p.creator && p.creator.userId === uid; });
      if (!mine.length) { X.toast('还没有自建歌单', 'err'); return; }
      XK.formModal({
        title: '调整歌单顺序',
        okText: '保存顺序',
        fields: [{
          key: 'ids', label: '歌单 id 顺序', type: 'textarea', rows: 6,
          value: mine.map(function (p) { return p.id; }).join(','),
          tip: '逗号分隔，按顺序排列；当前共 ' + mine.length + ' 个自建歌单'
        }]
      }).then(function (v) {
        if (!v || !v.ids) return;
        var ids = String(v.ids).split(/[,\s]+/).filter(Boolean).join(',');
        if (!ids) return;
        get('/playlist/order/update', { ids: '[' + ids + ']', timestamp: Date.now() }).then(function () {
          X.toast('歌单顺序已更新');
          if (done) done();
        }).catch(function (e) { X.toast(errText(e), 'err'); });
      });
    }).catch(function (e) { X.toast(errText(e), 'err'); });
  }

  function openPlaycountUpdate(p, done) {
    XK.ask('修正播放量', '调用歌单打卡接口为《' + esc(p.name || '') + '》更新播放量？该操作会向网易云提交一次播放记录。', '更新').then(function (ok) {
      if (!ok) return;
      get('/playlist/update/playcount', { id: p.id }).then(function () {
        X.toast('播放量已更新');
        if (done) done();
      }).catch(function (e) { X.toast(errText(e), 'err'); });
    });
  }

  function openPrivacyUpdate(p, done) {
    XK.ask('公开隐私歌单', '接口只支持把隐私歌单改为公开，公开后所有人都能看到《' + esc(p.name || '') + '》。继续吗？', '公开').then(function (ok) {
      if (!ok) return;
      get('/playlist/privacy', { id: p.id }).then(function () {
        X.toast('歌单已公开');
        if (done) done();
      }).catch(function (e) { X.toast(errText(e), 'err'); });
    });
  }

  /* 歌单订阅 / 取消订阅 */
  function setSubscribe(pid, on, done) {
    get('/playlist/subscribe', { id: pid, t: on ? 1 : 0 }).then(function () {
      X.toast(on ? '已收藏歌单' : '已取消收藏');
      if (done) done();
    }).catch(function (e) { X.toast(errText(e), 'err'); });
  }

  /* 订阅者列表 */
  function openSubscribers(pid) {
    var st = { list: [], offset: 0, limit: 20, total: 0, more: true };
    X.modal({
      html: '<div class="modal-head"><b>歌单收藏者</b><button class="icon-btn sm" data-close="1"><svg class="ico"><use href="#i-close"></use></svg></button></div>' +
        '<div class="modal-body"><div id="subsBox">' + loading('正在读取收藏者…') + '</div></div>',
      onMount: function (box) {
        var out = box.querySelector('#subsBox');
        box.querySelector('[data-close]').onclick = function () { X.closeModal(); };
        function paint() {
          if (!out || !out.isConnected) return;
          if (!st.list.length) { out.innerHTML = emptyBox('还没有人收藏这个歌单'); return; }
          out.innerHTML = '<div class="rows">' + st.list.map(function (u) {
            return '<a class="row" href="#/user/' + X.attr(u.userId) + '">' +
              X.cover(u.avatarUrl, { size: 80, title: u.nickname }) +
              '<div class="row-main"><div class="row-t">' + esc(u.nickname || '用户') + '</div>' +
              '<div class="row-s">' + esc(oneLine(u.signature || '').slice(0, 40)) + '</div></div></a>';
          }).join('') + '</div>' +
            (st.more ? moreBtn('加载更多收藏者') : endLine('共 ' + st.list.length + ' 位收藏者'));
          var mb = out.querySelector('[data-more]');
          if (mb) mb.onclick = function () { mb.disabled = true; load(true); };
        }
        function load(append) {
          get('/playlist/subscribers', { id: pid, limit: st.limit, offset: append ? st.offset : 0 }).then(function (b) {
            if (!out || !out.isConnected) return;
            var list = arr(b.subscribers);
            st.list = append ? st.list.concat(list) : list;
            st.offset = st.list.length;
            st.total = num(b.total);
            st.more = b.more === true || list.length >= st.limit;
            paint();
          }).catch(function (e) {
            if (out && out.isConnected) out.innerHTML = XK.empty(errText(e));
          });
        }
        load(false);
      }
    });
  }

  /* 搜索并添加歌曲到歌单 */
  function openAddSongs(pid, done) {
    var cur = [];
    var added = {};
    X.modal({
      html: '<div class="modal-head"><b>搜索并添加歌曲</b><button class="icon-btn sm" data-close="1"><svg class="ico"><use href="#i-close"></use></svg></button></div>' +
        '<div class="modal-body">' +
        '<div class="mini-actions" style="margin-bottom:12px">' +
        '<input class="input" id="addKw" placeholder="歌曲名 / 歌手 / 专辑" style="height:40px;flex:1;min-width:180px">' +
        '<button class="btn small solid" data-search="1">搜索</button></div>' +
        '<div id="addResult">' + hint('输入关键词后点搜索，可把结果逐首添加到当前歌单。') + '</div></div>',
      onMount: function (box) {
        var out = box.querySelector('#addResult');
        var kwInput = box.querySelector('#addKw');
        box.querySelector('[data-close]').onclick = function () { X.closeModal(); };
        function doSearch() {
          var kw = (kwInput.value || '').trim();
          if (!kw) { X.toast('请输入关键词', 'err'); return; }
          out.innerHTML = loading('正在搜索…');
          get('/search', { keywords: kw, type: 1, limit: 30, offset: 0 }).then(function (b) {
            var songs = arr((b.result || {}).songs);
            cur = songs;
            if (!songs.length) { out.innerHTML = emptyBox('没有找到相关歌曲'); return; }
            out.innerHTML = '<div class="rows">' + songs.map(function (s, i) {
              var ar = arr(s.ar).map(function (a) { return a.name; }).join(' / ');
              var al = s.al || {};
              return '<div class="row">' + X.cover(al.picUrl, { size: 80, title: s.name }) +
                '<div class="row-main"><div class="row-t">' + esc(s.name) + '</div>' +
                '<div class="row-s">' + esc(ar || '未知') + (al.name ? ' · ' + esc(al.name) : '') + '</div></div>' +
                '<div class="row-act"><button class="btn small' + (added[s.id] ? '' : ' solid') + '" data-addone="' + i + '"' +
                (added[s.id] ? ' disabled' : '') + '>' + (added[s.id] ? '已添加' : '添加') + '</button></div></div>';
            }).join('') + '</div>';
          }).catch(function (e) { out.innerHTML = XK.empty(errText(e)); });
        }
        box.querySelector('[data-search]').onclick = doSearch;
        kwInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') doSearch(); });
        out.onclick = function (e) {
          var b = e.target.closest('[data-addone]');
          if (!b) return;
          var s = cur[+b.getAttribute('data-addone')];
          if (!s) return;
          b.disabled = true;
          get('/playlist/tracks', { op: 'add', pid: pid, tracks: s.id }).then(function () {
            added[s.id] = true;
            b.textContent = '已添加';
            b.classList.remove('solid');
            X.toast('已添加《' + s.name + '》');
            if (done) done();
          }).catch(function (e2) {
            b.disabled = false;
            X.toast(errText(e2), 'err');
          });
        };
      }
    });
  }

  /* 歌单封面更新：接口是 multipart 上传（字段 imgFile），前端直连 API */
  function openCoverUpdate(p, done) {
    X.modal({
      html: '<div class="modal-head"><b>更新歌单封面</b><button class="icon-btn sm" data-close="1"><svg class="ico"><use href="#i-close"></use></svg></button></div>' +
        '<div class="modal-body">' +
        '<p class="hint" style="line-height:1.9">接口 <span class="inline-code">/playlist/cover/update</span> 需要提供一张图片（multipart 字段 <span class="inline-code">imgFile</span>），' +
        '建议 300×300 以上的方形图片（jpg / png）。' + esc(uploadNote()) + '</p>' +
        '<div class="field"><label>选择图片</label><input class="input" type="file" id="coverFile" accept="image/*" style="height:42px;padding:8px 12px;min-height:0"></div>' +
        '<div id="coverTip" class="hint"></div></div>' +
        '<div class="modal-foot"><button class="btn small" data-close2="1">取消</button>' +
        '<button class="btn small solid" data-ok="1">上传并更新</button></div>',
      onMount: function (box) {
        var tip = box.querySelector('#coverTip');
        box.querySelector('[data-close]').onclick = function () { X.closeModal(); };
        box.querySelector('[data-close2]').onclick = function () { X.closeModal(); };
        box.querySelector('[data-ok]').onclick = function () {
          var input = box.querySelector('#coverFile');
          var file = input.files && input.files[0];
          if (!file) { tip.textContent = '请选择一张图片文件'; return; }
          var url = uploadUrl('/playlist/cover/update?id=' + encodeURIComponent(p.id) + '&imgSize=300');
          if (!url) { tip.textContent = '尚未配置服务器地址'; return; }
          tip.textContent = '正在上传…';
          var fd = new FormData();
          fd.append('imgFile', file);
          fetch(url, { method: 'POST', body: fd, credentials: 'omit' }).then(function (r) {
            return r.text().then(function (t) {
              var body = {};
              try { body = t ? JSON.parse(t) : {}; } catch (e) { body = { msg: t.slice(0, 200) }; }
              if (r.ok && (!body.code || body.code === 200)) {
                X.toast('封面已更新');
                X.closeModal();
                if (done) done();
              } else {
                tip.textContent = '更新失败：' + ((body && (body.msg || body.message)) || ('HTTP ' + r.status));
              }
            });
          }).catch(function (e) {
            tip.textContent = '上传失败（可能是跨域或服务不可达）：' + (e && e.message ? e.message : '网络异常');
          });
        };
      }
    });
  }

  /* =========================================================
   * 四、我的曲库 /library
   * ========================================================= */
  views['library'] = async function (el) {
    if (XK.withLogin(el, '我的曲库需要登录后查看自建歌单、收藏情况与云盘入口')) return;
    var uid = myUid();
    var st = { created: [], subs: [], sub: {}, level: {}, tab: 'created' };
    var statsEl, tabsEl, bodyEl;

    function curList() { return st.tab === 'created' ? st.created : st.subs; }
    function rowOf(node) {
      var row = node.closest ? node.closest('[data-pl]') : null;
      return row ? +row.getAttribute('data-pl') : -1;
    }

    function paintStats() {
      if (!statsEl) return;
      var sub = st.sub || {};
      var lv = st.level.data || st.level || {};
      var items = [
        [st.created.length || sub.createdPlaylistCount, '自建歌单'],
        [st.subs.length || sub.subPlaylistCount, '收藏歌单'],
        [sub.albumCount, '收藏专辑'],
        [sub.mvCount, '收藏 MV'],
        [sub.artistCount, '关注歌手'],
        [sub.djRadioCount, '订阅电台'],
        [lv.level != null ? 'Lv.' + lv.level : '', '用户等级'],
        [lv.listenSongs != null ? cnt(lv.listenSongs) : '', '累计听歌']
      ];
      var extra = '';
      if (lv.level != null) {
        extra = hint('等级进度：' + esc(String(lv.now != null ? lv.now : '-')) + ' / ' +
          esc(String(lv.next != null ? lv.next : '-')) +
          (lv.loginDays != null ? ' · 登录天数 ' + esc(String(lv.loginDays)) : ''));
      }
      statsEl.innerHTML = statGrid(items) + extra;
    }

    function paintTabs() {
      if (!tabsEl) return;
      tabsEl.innerHTML = tabBar([
        ['created', '自建歌单 ' + st.created.length],
        ['sub', '收藏歌单 ' + st.subs.length]
      ], st.tab);
      bindTabs(tabsEl, function (k) { st.tab = k; paintTabs(); paintBody(); });
    }

    function playlistRow(p, isOwner, i) {
      var tags = arr(p.tags).slice(0, 3).map(tagChip).join('');
      var meta = [];
      meta.push((p.trackCount || 0) + ' 首');
      if (p.playCount != null) meta.push('播放 ' + cnt(p.playCount));
      if (p.subscribedCount != null) meta.push('收藏 ' + cnt(p.subscribedCount));
      if (p.updateTime) meta.push('更新 ' + rel(p.updateTime));
      if (!isOwner && p.creator && p.creator.nickname) meta.push('来自 ' + p.creator.nickname);
      if (isOwner && p.privacy === 10) meta.push('隐私歌单');
      if (!isOwner && p.subscribed) meta.push('已收藏');
      var acts = isOwner
        ? '<button class="icon-btn sm" data-mng="1" title="进入歌单管理"><svg class="ico"><use href="#i-chevron"></use></svg></button>' +
          '<button class="icon-btn sm" data-ren="1" title="修改歌单名"><svg class="ico"><use href="#i-edit"></use></svg></button>' +
          '<button class="icon-btn sm" data-del="1" title="删除歌单"><svg class="ico"><use href="#i-trash"></use></svg></button>'
        : '<button class="icon-btn sm" data-unsub="1" title="取消收藏"><svg class="ico"><use href="#i-heart-fill"></use></svg></button>';
      return '<div class="row" data-pl="' + i + '" style="cursor:pointer">' +
        X.cover(plCoverOf(p), { size: 80, title: plNameOf(p) }) +
        '<div class="row-main"><div class="row-t">' + esc(plNameOf(p)) + (tags ? '<span class="row-tags">' + tags + '</span>' : '') + '</div>' +
        '<div class="row-s">' + esc(meta.join(' · ')) + '</div></div>' +
        '<div class="row-act">' + acts + '</div></div>';
    }

    function paintBody() {
      if (!bodyEl) return;
      var list = curList();
      var isOwner = st.tab === 'created';
      if (!list.length) {
        bodyEl.innerHTML = isOwner
          ? emptyBox('还没有自建歌单，点上方「新建歌单」开始整理')
          : emptyBox('还没有收藏的歌单，去歌单广场或全榜单逛逛吧');
        return;
      }
      bodyEl.innerHTML = '<div class="rows">' + list.map(function (p, i) { return playlistRow(p, isOwner, i); }).join('') + '</div>' +
        hint(isOwner ? '点歌单进入管理页：可编辑资料、加歌 / 移除、调整歌曲顺序、查看收藏者与更新封面。' : '这里展示你收藏的歌单，点「取消收藏」可移除。');
    }

    function load() {
      if (!alive(el)) return;
      if (bodyEl) bodyEl.innerHTML = loading('正在读取歌单…');
      Promise.all([
        soft(get('/user/subcount')),
        soft(get('/user/level')),
        soft(get('/user/playlist', { uid: uid, limit: 1000 }))
      ]).then(function (res) {
        if (!alive(el)) return;
        st.sub = okOf(res[0]);
        st.level = okOf(res[1]);
        var body = okOf(res[2]);
        var err = errOf(res[2]);
        var list = arr(body.playlist);
        if (err && !list.length) {
          if (bodyEl) bodyEl.innerHTML = XK.isLoginError(err) ? loginBox('登录后可查看我的曲库') : XK.empty(errText(err));
          return;
        }
        st.created = list.filter(function (p) { return p.creator && p.creator.userId === uid; });
        st.subs = list.filter(function (p) { return !(p.creator && p.creator.userId === uid); });
        if (!st.created.length && st.subs.length) st.tab = 'sub';
        paintStats();
        paintTabs();
        paintBody();
      });
    }

    /* ---------- 骨架 ---------- */
    el.innerHTML = pageHead('我的曲库', 'LIBRARY',
      '自建与收藏歌单的集中管理：新建 / 改名 / 删除 / 调整顺序、进入歌单管理，以及收藏订阅、云盘、榜单与歌单广场入口。') +
      '<div id="libStats"></div>' +
      '<div class="detail-actions" style="margin:4px 0 16px">' +
      '<button class="btn solid" data-new="1">新建歌单</button>' +
      '<button class="btn" data-order="1">调整歌单顺序</button>' +
      '<a class="btn" href="#/subs">收藏订阅</a>' +
      '<a class="btn" href="#/cloud-drive">云盘工坊</a>' +
      '<a class="btn" href="#/chart-board">全榜单</a>' +
      '<a class="btn" href="#/square-plus">歌单广场</a>' +
      '<a class="btn" href="#/likes-tools">喜欢工具箱</a>' +
      '</div>' +
      '<div id="libTabs"></div>' +
      '<div id="libBody">' + loading('正在读取歌单…') + '</div>';
    statsEl = el.querySelector('#libStats');
    tabsEl = el.querySelector('#libTabs');
    bodyEl = el.querySelector('#libBody');

    captureOn(el, 'data-new', function () { openCreatePlaylist(load); });
    captureOn(el, 'data-order', function () { openPlaylistOrder(load); });
    captureOn(bodyEl, 'data-mng', function (b) {
      var p = curList()[rowOf(b)];
      if (p) location.hash = '#/pl-manage/' + p.id;
    });
    captureOn(bodyEl, 'data-ren', function (b) {
      var p = curList()[rowOf(b)];
      if (p) openRenamePlaylist(p, load);
    });
    captureOn(bodyEl, 'data-del', function (b) {
      var p = curList()[rowOf(b)];
      if (p) openDeletePlaylist(p, load);
    });
    captureOn(bodyEl, 'data-unsub', function (b) {
      var p = curList()[rowOf(b)];
      if (!p) return;
      XK.ask('取消收藏', '确定不再收藏《' + esc(plNameOf(p)) + '》吗？', '取消收藏').then(function (ok) {
        if (ok) setSubscribe(p.id, false, load);
      });
    });
    bodyEl.onclick = function (e) {
      if (e.target.closest('button')) return;
      var row = e.target.closest('[data-pl]');
      if (!row) return;
      var p = curList()[+row.getAttribute('data-pl')];
      if (p) location.hash = '#/pl-manage/' + p.id;
    };

    load();
  };

  /* =========================================================
   * 五、歌单管理 /pl-manage/:id
   * ========================================================= */
  views['pl-manage'] = async function (el, q) {
    var pid = String((q && q.id) || '');
    el.innerHTML = pageHead('歌单管理', 'PLAYLIST MANAGER') + loading('正在载入歌单…');
    if (!pid) { el.innerHTML = pageHead('歌单管理', 'PLAYLIST MANAGER') + emptyBox('缺少歌单 id'); return; }

    var st = { songs: [], more: true, total: 0, loadingSongs: false, isOwner: false, subed: false, detail: null };
    var first = await Promise.all([
      soft(get('/playlist/detail', { id: pid })),
      soft(get('/playlist/track/all', { id: pid, limit: 100, offset: 0 }))
    ]);
    if (!alive(el)) return;
    var dErr = errOf(first[0]);
    var p = okOf(first[0]).playlist;
    if (!p || !p.id) {
      el.innerHTML = pageHead('歌单管理', 'PLAYLIST MANAGER') +
        (XK.isLoginError(dErr) ? loginBox('该歌单不存在、未公开，或需要登录才能查看') : emptyBox('歌单不存在或已删除'));
      return;
    }

    st.detail = p;
    st.isOwner = !!(p.creator && p.creator.userId === myUid() && myUid());
    st.subed = !!p.subscribed;
    st.total = arr(p.trackIds).length || num(p.trackCount);
    var songs0 = arr(okOf(first[1]).songs);
    st.songs = songs0;
    st.more = songs0.length < st.total;

    function reload() { if (alive(el)) views['pl-manage'](el, { id: pid }); }

    /* ---------- 头部 ---------- */
    var creatorLink = p.creator
      ? '<a href="#/user/' + X.attr(p.creator.userId) + '">' + esc(p.creator.nickname || '用户') + '</a>'
      : '未知创建者';
    var tags = arr(p.tags).map(tagChip).join('');
    var meta = '<span>创建者 ' + creatorLink + '</span>' +
      '<span>' + st.total + ' 首</span>' +
      '<span>播放 ' + cnt(p.playCount) + '</span>' +
      '<span>收藏 ' + cnt(p.subscribedCount) + '</span>' +
      '<span>' + (p.privacy === 10 ? '隐私歌单' : '公开歌单') + '</span>' +
      (p.createTime ? '<span>创建于 ' + dateStr(p.createTime) + '</span>' : '') +
      (p.updateTime ? '<span>更新于 ' + rel(p.updateTime) + '</span>' : '') +
      (tags ? '<span>' + tags + '</span>' : '');

    var actions = '<button class="btn solid" data-playall="1"><svg class="ico" style="width:16px;height:16px"><use href="#i-play"></use></svg>播放全部</button>' +
      (st.isOwner
        ? '<button class="btn" data-add="1">添加歌曲</button>' +
          '<button class="btn" data-edit="1">编辑资料</button>' +
          (p.privacy === 10 ? '<button class="btn" data-privacy="1">公开歌单</button>' : '') +
          '<button class="btn" data-count="1">修正播放量</button>' +
          '<button class="btn" data-cover="1">更新封面</button>' +
          '<button class="btn" data-order="1">调整歌单顺序</button>'
        : '<button class="btn" data-sub="1">' + (st.subed ? '已收藏' : '收藏歌单') + '</button>') +
      '<button class="btn" data-subs="1">收藏者</button>' +
      '<button class="btn" data-refresh="1">刷新</button>' +
      '<a class="btn" href="#/library">返回曲库</a>';

    el.innerHTML = detailHead(p.coverImgUrl, 'PLAYLIST MANAGER', p.name, meta, actions, p.description || '') +
      sec('歌曲列表', 'TRACKS', '<div id="pmSongs">' + loading('正在读取歌曲…') + '</div>') +
      (st.isOwner ? hint('提示：点击歌曲行可直接播放；右侧垃圾桶按钮可把歌曲移出歌单。') : hint('提示：这是他人的歌单，仅支持播放与收藏。'));
    bindDescToggle(el);

    var box = el.querySelector('#pmSongs');

    function paintSongs() {
      if (!box || !box.isConnected) return;
      if (!st.songs.length) {
        box.innerHTML = emptyBox(st.isOwner ? '歌单还没有歌曲，点上方「添加歌曲」搜索添加' : '歌单还没有歌曲');
        return;
      }
      box.innerHTML = XK.songRows(st.songs) +
        (st.more ? moreBtn('加载更多歌曲（已显示 ' + st.songs.length + ' / ' + st.total + '）') : endLine('共 ' + st.songs.length + ' 首'));
      var listEl = box.querySelector('.rows');
      XK.bindSongs(listEl, st.songs);
      if (st.isOwner) {
        addRowActions(listEl, function (i) {
          return '<button class="icon-btn sm" data-rm="' + i + '" title="从歌单移除"><svg class="ico"><use href="#i-trash"></use></svg></button>';
        });
      }
      var mb = box.querySelector('[data-more]');
      if (mb) {
        mb.onclick = function () { mb.disabled = true; mb.textContent = '加载中…'; loadSongs(true); };
      }
    }

    function loadSongs(append) {
      if (st.loadingSongs) return;
      st.loadingSongs = true;
      get('/playlist/track/all', { id: pid, limit: 100, offset: append ? st.songs.length : 0 }).then(function (b) {
        st.loadingSongs = false;
        if (!alive(el)) return;
        var list = arr(b.songs);
        st.songs = append ? st.songs.concat(list) : list;
        st.more = st.songs.length < st.total;
        paintSongs();
      }).catch(function (e) {
        st.loadingSongs = false;
        if (box && box.isConnected) box.innerHTML = XK.empty(errText(e));
      });
    }

    captureOn(box, 'data-rm', function (b) {
      var idx = +b.getAttribute('data-rm');
      var s = st.songs[idx];
      if (!s) return;
      XK.ask('移出歌单', '确定把《' + esc(s.name) + '》从歌单中移除吗？', '移除').then(function (ok) {
        if (!ok) return;
        get('/playlist/tracks', { op: 'del', pid: pid, tracks: s.id }).then(function () {
          X.toast('已移出歌单');
          reload();
        }).catch(function (e) { X.toast(errText(e), 'err'); });
      });
    });

    paintSongs();
    if (!st.songs.length && st.total > 0 && st.more) loadSongs(false);

    /* ---------- 动作 ---------- */
    function allSongsThen(cb) {
      if (!st.more) { cb(st.songs); return; }
      get('/playlist/track/all', { id: pid, limit: 1000, offset: 0 }).then(function (b) {
        if (!alive(el)) return;
        var list = arr(b.songs);
        if (list.length) st.songs = list;
        cb(st.songs);
      }).catch(function (e) {
        if (alive(el)) X.toast(errText(e), 'err');
      });
    }

    captureOn(el, 'data-playall', function () {
      allSongsThen(function (list) {
        if (!list.length) { X.toast('歌单还没有歌曲', 'err'); return; }
        Player.playList(list, 0);
      });
    });
    captureOn(el, 'data-add', function () { openAddSongs(pid, reload); });
    captureOn(el, 'data-edit', function () { openEditPlaylist(p, reload); });
    captureOn(el, 'data-privacy', function () { openPrivacyUpdate(p, reload); });
    captureOn(el, 'data-count', function () { openPlaycountUpdate(p, reload); });
    captureOn(el, 'data-cover', function () { openCoverUpdate(p, reload); });
    captureOn(el, 'data-order', function () { openPlaylistOrder(reload); });
    captureOn(el, 'data-subs', function () { openSubscribers(pid); });
    captureOn(el, 'data-refresh', function () { reload(); });
    captureOn(el, 'data-sub', function (b) {
      if (st.isOwner) { X.toast('这是你自己的歌单', 'err'); return; }
      var next = !st.subed;
      b.disabled = true;
      get('/playlist/subscribe', { id: pid, t: next ? 1 : 0 }).then(function () {
        st.subed = next;
        if (!alive(el)) return;
        b.disabled = false;
        b.textContent = next ? '已收藏' : '收藏歌单';
        X.toast(next ? '已收藏歌单' : '已取消收藏');
      }).catch(function (e) {
        if (alive(el)) b.disabled = false;
        X.toast(errText(e), 'err');
      });
    });
  };

  /* =========================================================
   * 六、我的收藏 /subs（专辑 / 歌手 / MV / 电台 / 视频）
   * ========================================================= */
  var SUBS_CONF = {
    album: { path: '/album/sublist', key: 'albums', limit: 25, title: '收藏的专辑', empty: '还没有收藏专辑，去专辑页点收藏吧' },
    artist: { path: '/artist/sublist', key: 'artists', limit: 25, title: '关注的歌手', empty: '还没有关注歌手，去歌手页点关注吧' },
    mv: { path: '/mv/sublist', key: 'data', limit: 25, title: '收藏的 MV', empty: '还没有收藏 MV，去 MV 页点收藏吧' },
    dj: { path: '/dj/sublist', key: 'djRadios', limit: 30, title: '订阅的电台', empty: '还没有订阅电台，去电台页订阅吧' },
    video: { path: '', key: '', limit: 0, title: '收藏的视频', empty: '当前 API 版本没有视频收藏列表接口' }
  };

  views['subs'] = async function (el) {
    if (XK.withLogin(el, '收藏订阅需要登录后查看专辑 / 歌手 / MV / 电台收藏')) return;
    var st = { tab: 'album', items: [], more: true, loading: false };

    el.innerHTML = pageHead('我的收藏', 'SUBSCRIPTIONS',
      '集中查看收藏的专辑、关注的歌手、收藏的 MV、订阅的电台与收藏的视频，并可直接取消收藏。') +
      '<div id="subsTabs"></div>' +
      '<div id="subsBody">' + loading('正在读取收藏…') + '</div>';
    var tabsEl = el.querySelector('#subsTabs');
    var bodyEl = el.querySelector('#subsBody');

    function paintTabs() {
      if (!tabsEl) return;
      tabsEl.innerHTML = tabBar([
        ['album', '专辑'], ['artist', '歌手'], ['mv', 'MV'], ['dj', '电台'], ['video', '视频']
      ], st.tab);
      bindTabs(tabsEl, function (k) {
        if (st.tab === k) return;
        st.tab = k;
        st.items = [];
        st.more = true;
        paintTabs();
        if (SUBS_CONF[k].path) load(false); else paint();
      });
    }

    function openItem(kind, it) {
      if (!it) return;
      if (kind === 'album') { location.hash = '#/album/' + it.id; return; }
      if (kind === 'artist') { location.hash = '#/artist/' + it.id; return; }
      if (kind === 'mv') {
        if (window.Views && window.Views.openMv) window.Views.openMv(it.id);
        else location.hash = '#/mv/' + it.id;
        return;
      }
      if (kind === 'dj') { location.hash = '#/dj/' + (it.id || it.rid); return; }
      if (kind === 'video') { location.hash = '#/video-detail/' + (it.vid || it.videoId || it.id); }
    }

    function rowFor(kind, it, i) {
      var name = it.name || it.title || '未命名';
      var cover = it.picUrl || it.cover || it.coverUrl || it.img1v1Url || it.avatarUrl || '';
      var sub = [];
      var badge = '';
      if (kind === 'album') {
        sub.push((it.artist && it.artist.name) || (arr(it.artists)[0] && arr(it.artists)[0].name) || it.artistName || '未知歌手');
        if (it.size) sub.push(it.size + ' 首');
        if (it.publishTime) sub.push(dateStr(it.publishTime));
      } else if (kind === 'artist') {
        if (it.alias && it.alias.length) sub.push(arr(it.alias).join(' / '));
        if (it.albumSize) sub.push(it.albumSize + ' 张专辑');
        if (it.musicSize) sub.push(it.musicSize + ' 首单曲');
      } else if (kind === 'mv') {
        if (it.artistName) sub.push(it.artistName);
        if (it.playCount) badge = cnt(it.playCount) + ' 播放';
        if (it.duration) sub.push(X.fmtDur(it.duration));
      } else if (kind === 'dj') {
        if (it.dj && it.dj.nickname) sub.push(it.dj.nickname);
        if (it.programCount) sub.push(it.programCount + ' 期');
        if (it.category) sub.push(it.category);
      }
      return '<div class="row" data-idx="' + i + '" style="cursor:pointer">' +
        X.cover(cover, { size: 80, title: name, badge: kind === 'mv' ? '' : badge }) +
        '<div class="row-main"><div class="row-t">' + esc(name) + '</div>' +
        '<div class="row-s">' + esc(oneLine(sub.join(' · ')).slice(0, 80)) + '</div></div>' +
        '<div class="row-act"><button class="icon-btn sm" data-unsub="' + i + '" title="取消收藏"><svg class="ico"><use href="#i-heart-fill"></use></svg></button></div></div>';
    }

    function videoSection() {
      return hint('当前后端（api/module 366 个接口）没有提供「视频收藏列表」接口 <span class="inline-code">/video/sublist</span>，因此无法列出收藏的视频。' +
        '你仍可以用 <span class="inline-code">/video/sub</span> 按视频 id 取消收藏。') +
        '<div class="mini-actions" style="margin:10px 0">' +
        '<input class="input" id="unsubVid" placeholder="输入视频 id（如 F55C7BE5…）" style="height:40px;max-width:320px">' +
        '<button class="btn small" data-unsubvid="1">取消收藏该视频</button></div>' +
        emptyBox('视频收藏列表接口缺失');
    }

    function paint() {
      if (!bodyEl || !bodyEl.isConnected) return;
      if (st.tab === 'video') { bodyEl.innerHTML = videoSection(); return; }
      if (!st.items.length) { bodyEl.innerHTML = emptyBox(SUBS_CONF[st.tab].empty); return; }
      bodyEl.innerHTML = '<div class="sec-head" style="margin:2px 0 10px"><h2 style="font-size:15px">' + esc(SUBS_CONF[st.tab].title) +
        '</h2><span class="en">' + st.items.length + ' 项</span></div>' +
        '<div class="rows">' + st.items.map(function (it, i) { return rowFor(st.tab, it, i); }).join('') + '</div>' +
        (st.more ? moreBtn('加载更多') : endLine('共 ' + st.items.length + ' 项'));
      var mb = bodyEl.querySelector('[data-more]');
      if (mb) mb.onclick = function () { mb.disabled = true; mb.textContent = '加载中…'; load(true); };
    }

    function load(append) {
      if (!alive(el) || st.loading) return;
      var conf = SUBS_CONF[st.tab];
      if (!conf || !conf.path) { paint(); return; }
      st.loading = true;
      if (!append) { if (bodyEl) bodyEl.innerHTML = loading('正在读取' + conf.title + '…'); }
      else {
        var m = bodyEl && bodyEl.querySelector('[data-more]');
        if (m) { m.disabled = true; m.textContent = '加载中…'; }
      }
      get(conf.path, { limit: conf.limit, offset: append ? st.items.length : 0 }).then(function (b) {
        st.loading = false;
        if (!alive(el) || !bodyEl) return;
        var list = arr(b[conf.key]);
        st.items = append ? st.items.concat(list) : list;
        st.more = (b.more === true || b.hasMore === true) || list.length >= conf.limit;
        paint();
      }).catch(function (e) {
        st.loading = false;
        if (bodyEl && bodyEl.isConnected) {
          bodyEl.innerHTML = XK.isLoginError(e) ? loginBox('登录后可查看收藏') : XK.empty(errText(e));
        }
      });
    }

    captureOn(bodyEl, 'data-unsub', function (b) {
      var idx = +b.getAttribute('data-unsub');
      var it = st.items[idx];
      if (!it) return;
      var kind = st.tab;
      var name = it.name || it.title || '该项目';
      XK.ask('取消收藏', '确定取消收藏《' + esc(name) + '》吗？', '取消收藏').then(function (ok) {
        if (!ok) return;
        var p;
        if (kind === 'album') p = get('/album/sub', { t: 0, id: it.id });
        else if (kind === 'artist') p = get('/artist/sub', { t: 0, id: it.id });
        else if (kind === 'mv') p = get('/mv/sub', { t: 0, mvid: it.id });
        else p = get('/dj/sub', { t: 0, rid: it.id || it.rid });
        p.then(function () {
          st.items.splice(idx, 1);
          X.toast('已取消收藏');
          paint();
        }).catch(function (e) { X.toast(errText(e), 'err'); });
      });
    });

    captureOn(el, 'data-unsubvid', function () {
      var input = el.querySelector('#unsubVid');
      var vid = input ? String(input.value || '').trim() : '';
      if (!vid) { X.toast('请输入视频 id', 'err'); return; }
      XK.ask('取消收藏视频', '确定取消收藏视频「' + esc(vid) + '」吗？', '取消收藏').then(function (ok) {
        if (!ok) return;
        get('/video/sub', { t: 0, id: vid }).then(function () {
          X.toast('已取消收藏视频');
        }).catch(function (e) { X.toast(errText(e), 'err'); });
      });
    });

    bodyEl.onclick = function (e) {
      if (e.target.closest('button')) return;
      var row = e.target.closest('[data-idx]');
      if (!row) return;
      openItem(st.tab, st.items[+row.getAttribute('data-idx')]);
    };

    paintTabs();
    load(false);
  };

  /* =========================================================
   * 七、云盘 /cloud-drive
   * ========================================================= */
  function downloadDataOf(b) {
    var d = b && b.data;
    if (Array.isArray(d)) d = d[0];
    return d || {};
  }
  function copyText(value) {
    var text = String(value == null ? '' : value);
    if (!text) { X.toast('没有可复制的内容', 'err'); return; }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { X.toast('已复制到剪贴板'); },
        function () { X.toast('复制失败，请手动选择文本', 'err'); });
    } else {
      X.toast('当前环境不支持一键复制，请手动选择', 'err');
    }
  }
  function openDownloadUrl(song) {
    X.modal({
      html: '<div class="modal-head"><b>获取下载地址</b><span class="hint" style="margin-left:auto;font-size:11.5px">' + esc(song.name || '') + '</span>' +
        '<button class="icon-btn sm" data-close="1"><svg class="ico"><use href="#i-close"></use></svg></button></div>' +
        '<div class="modal-body">' +
        '<div class="field"><label>音质等级（/song/download/url/v1）</label>' +
        '<select class="input" id="dlLevel">' +
        '<option value="standard">标准</option><option value="higher">较高</option>' +
        '<option value="exhigh" selected>极高</option><option value="lossless">无损</option>' +
        '<option value="hires">Hi-Res</option><option value="jyeffect">高清环绕声</option>' +
        '<option value="sky">沉浸环绕声</option><option value="jymaster">超清母带</option></select></div>' +
        '<div class="mini-actions" style="margin-bottom:12px">' +
        '<button class="btn small solid" data-url1="1">客户端下载链接 v1</button>' +
        '<button class="btn small" data-url0="1">旧版下载链接（br）</button></div>' +
        '<div id="dlResult">' + hint('下载地址接口返回的是客户端下载链接（非试听链接），部分歌曲受版权 / VIP 限制会返回空地址。') + '</div>' +
        '</div>',
      onMount: function (box) {
        var out = box.querySelector('#dlResult');
        box.querySelector('[data-close]').onclick = function () { X.closeModal(); };
        function paint(d, extra) {
          if (!d || !d.url) {
            out.innerHTML = emptyBox('没有拿到下载地址（可能受版权 / 会员限制）') +
              (extra ? XK.kv(extra, [['br', '比特率'], ['size', '文件大小'], ['type', '格式'], ['level', '音质'], ['code', '状态码']]) : '');
            return;
          }
          out.innerHTML = '<div class="field"><label>下载地址</label>' +
            '<input class="input" id="dlUrl" readonly value="' + X.attr(d.url) + '" style="height:40px;min-height:0"></div>' +
            '<div class="mini-actions"><button class="btn small" data-copy="1">复制地址</button>' +
            '<a class="btn small solid" href="' + X.attr(d.url) + '" target="_blank" rel="noopener">打开</a></div>' +
            XK.kv(d, [['br', '比特率'], ['size', '文件大小'], ['type', '格式'], ['level', '音质'], ['md5', 'md5']]);
          var cp = out.querySelector('[data-copy]');
          if (cp) cp.onclick = function () { copyText(d.url); };
        }
        box.querySelector('[data-url1]').onclick = function () {
          var level = box.querySelector('#dlLevel').value || 'exhigh';
          out.innerHTML = loading('正在获取 v1 下载链接…');
          get('/song/download/url/v1', { id: song.id, level: level }).then(function (b) {
            if (out.isConnected) paint(downloadDataOf(b), downloadDataOf(b));
          }).catch(function (e) { if (out.isConnected) out.innerHTML = XK.empty(errText(e)); });
        };
        box.querySelector('[data-url0]').onclick = function () {
          out.innerHTML = loading('正在获取旧版下载链接…');
          get('/song/download/url', { id: song.id }).then(function (b) {
            if (out.isConnected) paint(downloadDataOf(b));
          }).catch(function (e) { if (out.isConnected) out.innerHTML = XK.empty(errText(e)); });
        };
      }
    });
  }

  views['cloud-drive'] = async function (el) {
    if (XK.withLogin(el, '云盘需要登录后才能查看、上传与整理')) return;
    var st = { songs: [], more: true, loading: false, limit: 50 };
    var cloudBox;

    el.innerHTML = pageHead('云盘工坊', 'CLOUD DRIVE',
      '云盘歌曲分页浏览、上传本地音乐、删除 / 匹配 / 导入，以及客户端下载地址、会员下载记录与已购单曲。') +
      (X.isThirdParty() ? hint('<b>注意：</b>当前连接的是公共服务器（' + esc(X.serverLabel()) + '），上传 / 匹配 / 删除等写操作可能不可用，建议在设置里切换到本地服务。') : '') +
      '<div class="detail-actions" style="margin:2px 0 14px">' +
      '<button class="btn solid" data-upload="1"><svg class="ico" style="width:16px;height:16px"><use href="#i-download"></use></svg>上传本地音乐</button>' +
      '<button class="btn" data-match="1">歌曲匹配</button>' +
      '<button class="btn" data-import="1">导入歌曲</button>' +
      '<button class="btn" data-downlist="1">会员下载记录</button>' +
      '<button class="btn" data-purchased="1">已购单曲</button>' +
      '<button class="btn" data-refresh="1">刷新</button>' +
      '<input type="file" id="cloudFile" accept="audio/*,.flac,.mp3,.m4a,.wav,.aac,.ogg" multiple hidden>' +
      '</div>' +
      '<div id="uploadLog"></div>' +
      sec('云盘歌曲', 'CLOUD TRACKS', '<div id="cloudBox">' + loading('正在读取云盘…') + '</div>') +
      '<div id="cloudExtra"></div>';
    cloudBox = el.querySelector('#cloudBox');

    function paint() {
      if (!cloudBox || !cloudBox.isConnected) return;
      if (!st.songs.length) {
        cloudBox.innerHTML = emptyBox('云盘还是空的，点上方「上传本地音乐」或「导入歌曲」');
        return;
      }
      cloudBox.innerHTML = '<div class="sec-head" style="margin:2px 0 10px"><h2 style="font-size:15px">已上传 ' + st.songs.length +
        ' 首</h2><span class="en">CLOUD</span></div>' +
        XK.songRows(st.songs) +
        (st.more ? moreBtn('加载更多云盘歌曲') : endLine('共 ' + st.songs.length + ' 首'));
      var listEl = cloudBox.querySelector('.rows');
      XK.bindSongs(listEl, st.songs);
      addRowActions(listEl, function (i) {
        return '<button class="icon-btn sm" data-cdel="' + i + '" title="删除云盘歌曲"><svg class="ico"><use href="#i-trash"></use></svg></button>' +
          '<button class="icon-btn sm" data-cdetail="' + i + '" title="云盘详情 / 匹配"><svg class="ico"><use href="#i-search"></use></svg></button>' +
          '<button class="icon-btn sm" data-cdl="' + i + '" title="获取下载地址"><svg class="ico"><use href="#i-download"></use></svg></button>';
      });
      var mb = cloudBox.querySelector('[data-more]');
      if (mb) mb.onclick = function () { mb.disabled = true; mb.textContent = '加载中…'; loadCloud(true); };
    }

    function loadCloud(append) {
      if (!alive(el) || st.loading) return;
      st.loading = true;
      if (!append) { if (cloudBox) cloudBox.innerHTML = loading('正在读取云盘…'); }
      else {
        var m = cloudBox && cloudBox.querySelector('[data-more]');
        if (m) { m.disabled = true; m.textContent = '加载中…'; }
      }
      get('/user/cloud', { limit: st.limit, offset: append ? st.songs.length : 0 }).then(function (b) {
        st.loading = false;
        if (!alive(el)) return;
        var list = arr(b.data);
        var songs = list.map(songFromCloud).filter(Boolean);
        st.songs = append ? st.songs.concat(songs) : songs;
        st.more = list.length >= st.limit;
        paint();
      }).catch(function (e) {
        st.loading = false;
        if (cloudBox && cloudBox.isConnected) {
          cloudBox.innerHTML = XK.isLoginError(e) ? loginBox('登录后可查看云盘') : XK.empty(errText(e));
        }
      });
    }

    /* ---------- 删除 / 详情 / 下载 / 匹配 ---------- */
    captureOn(cloudBox, 'data-cdel', function (b) {
      var idx = +b.getAttribute('data-cdel');
      var s = st.songs[idx];
      if (!s) return;
      XK.ask('删除云盘歌曲', '确定从云盘删除《' + esc(s.name) + '》吗？删除后不可恢复。', '删除').then(function (ok) {
        if (!ok) return;
        get('/user/cloud/del', { id: s.id }).then(function () {
          st.songs.splice(idx, 1);
          X.toast('已从云盘删除');
          paint();
        }).catch(function (e) { X.toast(errText(e), 'err'); });
      });
    });

    captureOn(cloudBox, 'data-cdetail', function (b) {
      var s = st.songs[+b.getAttribute('data-cdetail')];
      if (!s) return;
      X.modal({
        html: '<div class="modal-head"><b>云盘歌曲详情</b><button class="icon-btn sm" data-close="1"><svg class="ico"><use href="#i-close"></use></svg></button></div>' +
          '<div class="modal-body"><div id="cdBody">' + loading('正在读取详情…') + '</div></div>',
        onMount: function (box) {
          var out = box.querySelector('#cdBody');
          box.querySelector('[data-close]').onclick = function () { X.closeModal(); };
          get('/user/cloud/detail', { id: s.id }).then(function (body) {
            if (!out.isConnected) return;
            var item = (arr(body.data)[0]) || body.data || body.songs && arr(body.songs)[0] || {};
            out.innerHTML = XK.kv(item, [
              ['songId', '云盘歌曲 id'], ['songName', '歌名'], ['artist', '歌手'], ['album', '专辑'],
              ['fileName', '文件名'], ['fileSize', '文件大小'], ['bitrate', '比特率'], ['simpleSong', '入库歌曲']
            ]) + '<div class="detail-actions" style="margin-top:12px">' +
              '<button class="btn small solid" data-matchone="1">匹配到其他歌曲</button></div>' +
              '<details style="margin-top:12px"><summary class="hint">查看原始返回 JSON</summary>' + XK.jsonView(body, 4000) + '</details>';
            var mb = out.querySelector('[data-matchone]');
            if (mb) mb.onclick = function () { openCloudMatch(s.id); };
          }).catch(function (e) {
            if (out.isConnected) out.innerHTML = XK.empty(errText(e));
          });
        }
      });
    });

    captureOn(cloudBox, 'data-cdl', function (b) {
      var s = st.songs[+b.getAttribute('data-cdl')];
      if (s) openDownloadUrl(s);
    });

    function openCloudMatch(sid) {
      XK.formModal({
        title: '云盘歌曲匹配',
        okText: '提交匹配',
        desc: '把云盘歌曲纠正为网易云上的某首歌',
        fields: [
          { key: 'sid', label: '云盘歌曲 id', required: true, value: sid || '', tip: '必填，来自云盘列表' },
          { key: 'asid', label: '目标歌曲 id', required: true, placeholder: '网易云歌曲 id；填 0 表示取消匹配' }
        ]
      }).then(function (v) {
        if (!v || !v.sid || !v.asid) return;
        var uid = myUid();
        if (!uid) { X.toast('请先登录', 'err'); return; }
        get('/cloud/match', { uid: uid, sid: v.sid, asid: v.asid }).then(function () {
          X.toast('匹配请求已提交');
          loadCloud(false);
        }).catch(function (e) { X.toast(errText(e), 'err'); });
      });
    }

    function openCloudImport() {
      XK.formModal({
        title: '云盘导入歌曲',
        okText: '导入',
        desc: '无需上传文件，用已知文件信息直接入库',
        fields: [
          { key: 'song', label: '歌名 / 云盘文件名', required: true, tip: '导入后云盘文件名固定为 mp3 后缀' },
          { key: 'md5', label: '文件 MD5', required: true, placeholder: '32 位小写 md5' },
          { key: 'artist', label: '歌手', value: '未知' },
          { key: 'album', label: '专辑', value: '未知' },
          { key: 'fileType', label: '文件后缀', value: 'mp3' },
          { key: 'bitrate', label: '比特率', value: '999000' },
          { key: 'fileSize', label: '文件大小（字节）', value: '0' },
          { key: 'id', label: '目标歌曲 id（可留空）', tip: '已知网易云歌曲 id 时填写更准确' }
        ]
      }).then(function (v) {
        if (!v || !v.song || !v.md5) return;
        get('/cloud/import', {
          song: v.song, md5: v.md5, artist: v.artist || '未知', album: v.album || '未知',
          fileType: v.fileType || 'mp3', bitrate: v.bitrate || '999000',
          fileSize: v.fileSize || '0', id: v.id || undefined
        }).then(function () {
          X.toast('导入请求已提交');
          loadCloud(false);
        }).catch(function (e) { X.toast(errText(e), 'err'); });
      });
    }

    /* ---------- 上传 ---------- */
    function uploadFiles(files) {
      var logEl = el.querySelector('#uploadLog');
      if (!logEl || !files || !files.length) return;
      for (var i = 0; i < files.length; i++) uploadOne(files[i]);
    }
    function uploadOne(file) {
      var logEl = el.querySelector('#uploadLog');
      if (!logEl) return;
      var row = document.createElement('div');
      row.className = 'row';
      row.innerHTML = X.cover('', { size: 80, title: file.name }) +
        '<div class="row-main"><div class="row-t">' + esc(file.name) + '</div>' +
        '<div class="row-s" data-status="1">准备上传…（' + cnt(file.size) + ' 字节）</div></div>' +
        '<span class="row-dur" data-pct="1">0%</span>';
      logEl.insertBefore(row, logEl.firstChild);
      var statusEl = row.querySelector('[data-status]');
      var pctEl = row.querySelector('[data-pct]');
      var url = uploadUrl('/cloud');
      if (!url) { if (statusEl) statusEl.textContent = '尚未配置服务器地址'; return; }
      var fd = new FormData();
      fd.append('songFile', file);
      var xhr = new XMLHttpRequest();
      xhr.open('POST', url, true);
      xhr.upload.onprogress = function (e) {
        if (e.lengthComputable && pctEl) pctEl.textContent = Math.floor(e.loaded / e.total * 100) + '%';
      };
      xhr.onload = function () {
        var body = {};
        try { body = JSON.parse(xhr.responseText || '{}'); } catch (e) { body = {}; }
        var ok = xhr.status >= 200 && xhr.status < 300 && (!body.code || body.code === 200 || body.code === 201);
        if (statusEl) {
          statusEl.textContent = ok
            ? '上传成功' + (body.songId ? '（songId ' + body.songId + '）' : '')
            : '上传失败：' + ((body && (body.msg || body.message)) || ('HTTP ' + xhr.status));
        }
        if (pctEl) pctEl.textContent = ok ? '完成' : '失败';
        if (ok) loadCloud(false);
      };
      xhr.onerror = function () {
        if (statusEl) statusEl.textContent = '上传失败：网络错误或跨域被拦截（请用本地 API 打开）';
        if (pctEl) pctEl.textContent = '失败';
      };
      if (statusEl) statusEl.textContent = '正在上传…';
      xhr.send(fd);
    }

    /* ---------- 下载记录 / 已购单曲 ---------- */
    function loadExtra(kind) {
      var box = el.querySelector('#cloudExtra');
      if (!box) return;
      var conf = kind === 'purchased'
        ? { path: '/song/purchased', title: '已购单曲', en: 'PURCHASED' }
        : { path: '/song/downlist', title: '会员下载记录', en: 'DOWNLOADED' };
      box.innerHTML = '<section class="sec"><div class="sec-head"><h2>' + esc(conf.title) +
        '</h2><span class="en">' + esc(conf.en) + '</span></div><div id="cloudExtraBody">' + loading() + '</div></section>';
      var out = box.querySelector('#cloudExtraBody');
      get(conf.path, { limit: 30, offset: 0 }).then(function (b) {
        if (!out || !out.isConnected) return;
        var list = [];
        if (arr(b.data).length) list = arr(b.data);
        else if (arr(b.info).length) list = arr(b.info);
        else if (b.data && arr(b.data.list).length) list = arr(b.data.list);
        else if (arr(b.songs).length) list = arr(b.songs);
        else if (arr(b.purchasedSongs).length) list = arr(b.purchasedSongs);
        var songs = list.map(songFromCloud).filter(Boolean);
        if (!songs.length) {
          out.innerHTML = emptyBox('暂无记录') + XK.jsonView(b, 1500);
          return;
        }
        out.innerHTML = XK.songRows(songs) + endLine('仅展示最近的 ' + songs.length + ' 条');
        var listEl = out.querySelector('.rows');
        XK.bindSongs(listEl, songs);
        addRowActions(listEl, function (i) {
          return '<button class="icon-btn sm" data-cdl2="' + i + '" title="获取下载地址"><svg class="ico"><use href="#i-download"></use></svg></button>';
        });
        captureOn(out, 'data-cdl2', function (btn) {
          var s = songs[+btn.getAttribute('data-cdl2')];
          if (s) openDownloadUrl(s);
        });
      }).catch(function (e) {
        if (out && out.isConnected) {
          out.innerHTML = XK.isLoginError(e) ? loginBox('该记录需要登录后查看') : XK.empty(errText(e));
        }
      });
    }

    /* ---------- 动作绑定 ---------- */
    captureOn(el, 'data-upload', function () {
      var input = el.querySelector('#cloudFile');
      if (input) input.click();
    });
    var fileInput = el.querySelector('#cloudFile');
    if (fileInput) fileInput.onchange = function () { uploadFiles(this.files); this.value = ''; };
    captureOn(el, 'data-match', function () { openCloudMatch(''); });
    captureOn(el, 'data-import', function () { openCloudImport(); });
    captureOn(el, 'data-downlist', function () { loadExtra('downlist'); });
    captureOn(el, 'data-purchased', function () { loadExtra('purchased'); });
    captureOn(el, 'data-refresh', function () { loadCloud(false); });

    loadCloud(false);
  };

  /* =========================================================
   * 八、全榜单 /chart-board
   * ========================================================= */
  function chartCard(p) {
    var name = p.name || '榜单';
    return '<div class="card" data-chart="' + X.attr(p.id) + '" data-cname="' + X.attr(name) + '" style="cursor:pointer">' +
      X.cover(p.coverImgUrl || (p.creator && p.creator.backgroundUrl), {
        size: 300, title: name,
        badge: p.playCount ? cnt(p.playCount) : ''
      }) +
      '<div class="card-title">' + esc(name) + '</div>' +
      '<div class="card-sub">' + esc(p.updateFrequency || '') + '</div></div>';
  }

  views['chart-board'] = async function (el) {
    var st = { artistType: 1, albumArea: 'ALL', albumType: 'new', mvArea: '', songType: 0, hotArtists: [] };
    el.innerHTML = pageHead('全榜单', 'ALL CHARTS',
      '官方榜单展开歌曲、榜单内容摘要 v2、歌手榜、新碟上架、热门歌手、MV 排行、新歌速递与精选歌单。') +
      sec('官方榜单', 'OFFICIAL CHARTS', '<div id="chartGrid">' + loading('正在读取榜单…') + '</div>') +
      sec('榜单歌曲', 'CHART TRACKS', '<div id="chartSongs">' + hint('点上方任意榜单卡片即可展开该榜单的歌曲，支持直接播放。') + '</div>') +
      sec('榜单内容摘要 v2', 'SUMMARY V2', '<div id="chartV2">' + loading('正在读取摘要…') + '</div>') +
      sec('歌手榜', 'ARTIST CHART', '<div id="artistChart">' + loading() + '</div>') +
      sec('新碟上架', 'NEW ALBUMS', '<div id="newAlbums">' + loading() + '</div>') +
      sec('热门歌手', 'HOT ARTISTS', '<div id="hotArtists">' + loading() + '</div>') +
      sec('MV 排行', 'TOP MV', '<div id="topMv">' + loading() + '</div>') +
      sec('新歌速递', 'NEW SONGS', '<div id="newSongs">' + loading() + '</div>') +
      sec('精选歌单', 'SELECTED PLAYLISTS', '<div id="chartPlaylists">' + loading() + '</div>');

    var gChart = el.querySelector('#chartGrid');
    var gSongs = el.querySelector('#chartSongs');
    var gV2 = el.querySelector('#chartV2');
    var gArtist = el.querySelector('#artistChart');
    var gAlbum = el.querySelector('#newAlbums');
    var gHot = el.querySelector('#hotArtists');
    var gMv = el.querySelector('#topMv');
    var gSong = el.querySelector('#newSongs');
    var gPl = el.querySelector('#chartPlaylists');

    function openChart(id, name) {
      if (!gSongs || !gSongs.isConnected) return;
      gSongs.innerHTML = loading('正在展开《' + esc(name) + '》…');
      get('/top/list', { id: id }).then(function (b) {
        if (!alive(el) || !gSongs.isConnected) return;
        var p = b.playlist || {};
        var songs = arr(p.tracks);
        if (!songs.length) { gSongs.innerHTML = emptyBox('该榜单暂无歌曲'); return; }
        gSongs.innerHTML = '<div class="detail-actions" style="margin-bottom:10px">' +
          '<button class="btn small solid" data-playchart="1">播放全部</button>' +
          '<a class="btn small" href="#/playlist/' + X.attr(id) + '">打开歌单页</a>' +
          '<span class="hint" style="margin-left:8px">' + esc(p.name || name) + ' · ' + songs.length + ' 首</span></div>' +
          '<div id="chartSongsList">' + XK.songRows(songs) + '</div>';
        var listEl = gSongs.querySelector('#chartSongsList');
        XK.bindSongs(listEl, songs);
        var pb = gSongs.querySelector('[data-playchart]');
        if (pb) pb.onclick = function () { Player.playList(songs, 0); };
      }).catch(function (e) {
        if (gSongs && gSongs.isConnected) gSongs.innerHTML = XK.empty(errText(e));
      });
    }

    function paintArtistChart(list) {
      if (!gArtist || !gArtist.isConnected) return;
      var chips = chipRow('地区', [
        { value: 1, label: '华语' }, { value: 2, label: '欧美' }, { value: 3, label: '韩国' }, { value: 4, label: '日本' }
      ], st.artistType, 'data-atype');
      var artists = arr(list);
      gArtist.innerHTML = chips + (artists.length
        ? '<div class="grid">' + artists.slice(0, 40).map(function (a) {
          var name = a.name || '歌手';
          return '<a class="card" href="#/artist/' + X.attr(a.id) + '">' +
            '<div class="artist-cover">' + X.cover(a.picUrl || a.img1v1Url, { size: 300, title: name }) + '</div>' +
            '<div class="card-title" style="text-align:center">' + esc(name) + '</div>' +
            '<div class="card-sub" style="text-align:center">' + esc(arr(a.alias)[0] || '') + '</div></a>';
        }).join('') + '</div>'
        : emptyBox('暂无歌手榜数据'));
    }

    function loadArtistChart() {
      if (!gArtist || !gArtist.isConnected) return;
      gArtist.innerHTML = loading('正在读取歌手榜…');
      get('/toplist/artist', { type: st.artistType }).then(function (b) {
        if (!alive(el)) return;
        paintArtistChart((b.list || {}).artists);
      }).catch(function (e) {
        if (gArtist && gArtist.isConnected) gArtist.innerHTML = XK.empty(errText(e));
      });
    }

    function paintAlbums(list) {
      if (!gAlbum || !gAlbum.isConnected) return;
      gAlbum.innerHTML = chipRow('地区', [
        { value: 'ALL', label: '全部' }, { value: 'ZH', label: '华语' }, { value: 'EA', label: '欧美' },
        { value: 'KR', label: '韩国' }, { value: 'JP', label: '日本' }
      ], st.albumArea, 'data-aarea') +
        chipRow('类型', [{ value: 'new', label: '新碟' }, { value: 'hot', label: '热门' }], st.albumType, 'data-atype2') +
        albumGrid(list, { emptyText: '暂无新碟数据' });
    }

    function loadAlbums() {
      if (!gAlbum || !gAlbum.isConnected) return;
      gAlbum.innerHTML = loading('正在读取新碟…');
      get('/top/album', { area: st.albumArea, type: st.albumType, limit: 30 }).then(function (b) {
        if (!alive(el)) return;
        var list = arr(b.weekData).length ? arr(b.weekData) : arr(b.monthData);
        paintAlbums(list);
      }).catch(function (e) {
        if (gAlbum && gAlbum.isConnected) gAlbum.innerHTML = XK.empty(errText(e));
      });
    }

    function paintHotArtists() {
      if (!gHot || !gHot.isConnected) return;
      var list = st.hotArtists;
      gHot.innerHTML = (list.length ? artistGrid(list) : emptyBox('暂无热门歌手')) +
        (list.length ? '<div style="text-align:center;padding:10px 0"><button class="btn small" data-morehot="1">加载更多歌手</button></div>' : '');
      var mb = gHot.querySelector('[data-morehot]');
      if (mb) mb.onclick = function () { mb.disabled = true; loadMoreArtists(); };
    }
    function loadMoreArtists() {
      get('/top/artists', { limit: 30, offset: st.hotArtists.length }).then(function (b) {
        if (!alive(el)) return;
        st.hotArtists = st.hotArtists.concat(arr(b.artists));
        paintHotArtists();
      }).catch(function (e) { X.toast(errText(e), 'err'); });
    }

    function paintMv(list) {
      if (!gMv || !gMv.isConnected) return;
      gMv.innerHTML = chipRow('地区', [
        { value: '', label: '全部' }, { value: '内地', label: '内地' }, { value: '港台', label: '港台' },
        { value: '欧美', label: '欧美' }, { value: '日本', label: '日本' }, { value: '韩国', label: '韩国' }
      ], st.mvArea, 'data-marea') + mvGrid(list, { emptyText: '暂无 MV 排行' });
    }
    function loadMv() {
      if (!gMv || !gMv.isConnected) return;
      gMv.innerHTML = loading('正在读取 MV 排行…');
      get('/top/mv', { area: st.mvArea, limit: 12 }).then(function (b) {
        if (!alive(el)) return;
        paintMv(arr(b.data));
      }).catch(function (e) {
        if (gMv && gMv.isConnected) gMv.innerHTML = XK.empty(errText(e));
      });
    }

    function paintNewSongs(list) {
      if (!gSong || !gSong.isConnected) return;
      gSong.innerHTML = chipRow('地区', [
        { value: 0, label: '全部' }, { value: 7, label: '华语' }, { value: 96, label: '欧美' },
        { value: 8, label: '日本' }, { value: 16, label: '韩国' }
      ], st.songType, 'data-stype') +
        '<div id="newSongsList">' + XK.songRows(list, { emptyText: '暂无新歌' }) + '</div>';
      var listEl = gSong.querySelector('#newSongsList');
      XK.bindSongs(listEl, list);
    }
    function loadNewSongs() {
      if (!gSong || !gSong.isConnected) return;
      gSong.innerHTML = loading('正在读取新歌…');
      get('/top/song', { type: st.songType }).then(function (b) {
        if (!alive(el)) return;
        paintNewSongs(arr(b.data).slice(0, 100));
      }).catch(function (e) {
        if (gSong && gSong.isConnected) gSong.innerHTML = XK.empty(errText(e));
      });
    }

    function paintChartPlaylists(hot, quality) {
      if (!gPl || !gPl.isConnected) return;
      gPl.innerHTML = '<div class="sec-head" style="margin:2px 0 10px"><h2 style="font-size:15px">网友精选碟</h2><span class="en">HOT</span></div>' +
        playlistsGrid(hot, { emptyText: '暂无精选歌单' }) +
        '<div class="sec-head" style="margin:20px 0 10px"><h2 style="font-size:15px">精品歌单</h2><span class="en">HIGH QUALITY</span></div>' +
        playlistsGrid(quality, { emptyText: '暂无精品歌单' });
    }

    /* ---------- 事件绑定 ---------- */
    captureOn(el, 'data-chart', function (b) {
      openChart(b.getAttribute('data-chart'), b.getAttribute('data-cname'));
    });
    if (gArtist) {
      gArtist.onclick = function (e) {
        var b = e.target.closest('[data-atype]');
        if (!b) return;
        st.artistType = +b.getAttribute('data-atype');
        loadArtistChart();
      };
    }
    if (gAlbum) {
      gAlbum.onclick = function (e) {
        var a = e.target.closest('[data-aarea]');
        var t = e.target.closest('[data-atype2]');
        if (a) st.albumArea = a.getAttribute('data-aarea');
        else if (t) st.albumType = t.getAttribute('data-atype2');
        else return;
        loadAlbums();
      };
    }
    if (gMv) {
      gMv.onclick = function (e) {
        var b = e.target.closest('[data-marea]');
        if (!b) return;
        st.mvArea = b.getAttribute('data-marea');
        loadMv();
      };
    }
    if (gSong) {
      gSong.onclick = function (e) {
        var b = e.target.closest('[data-stype]');
        if (!b) return;
        st.songType = +b.getAttribute('data-stype');
        loadNewSongs();
      };
    }

    /* ---------- 首屏数据 ---------- */
    var batchA = await Promise.all([
      soft(get('/toplist')),
      soft(get('/toplist/detail/v2')),
      soft(get('/toplist/artist', { type: st.artistType })),
      soft(get('/top/album', { area: st.albumArea, type: st.albumType, limit: 30 })),
      soft(get('/top/artists', { limit: 30, offset: 0 }))
    ]);
    if (!alive(el)) return;
    var chartsA = arr(okOf(batchA[0]).list);
    if (gChart) {
      gChart.innerHTML = chartsA.length
        ? '<div class="grid">' + chartsA.map(chartCard).join('') + '</div>' +
          hint('共 ' + chartsA.length + ' 个官方榜单，点卡片展开歌曲。')
        : (errOf(batchA[0]) ? XK.empty(errText(errOf(batchA[0]))) : emptyBox('暂无榜单'));
    }
    if (gV2) {
      var groups = arr(okOf(batchA[1]).data);
      var v2html = groups.map(function (g) {
        var list = arr(g.list);
        if (!list.length) return '';
        return '<div class="sec-head" style="margin-top:16px"><h2 style="font-size:15px">' + esc(g.name || '榜单') +
          '</h2><span class="en">' + esc(g.categoryCode || '') + '</span></div>' +
          '<div class="grid">' + list.map(function (it) {
            var name = it.name || '榜单';
            var href = it.targetType === 'ALBUM' ? '#/album/' + it.id : '#/playlist/' + it.id;
            return '<a class="card" href="' + href + '">' +
              X.cover(it.coverUrl, { size: 300, title: name }) +
              '<div class="card-title">' + esc(name) + '</div>' +
              '<div class="card-sub">' + esc(it.updateFrequency || '') + '</div></a>';
          }).join('') + '</div>';
      }).join('');
      gV2.innerHTML = v2html || emptyBox('暂无摘要数据');
    }
    paintArtistChart((okOf(batchA[2]).list || {}).artists);
    paintAlbums(arr(okOf(batchA[3]).weekData).length ? arr(okOf(batchA[3]).weekData) : arr(okOf(batchA[3]).monthData));
    st.hotArtists = arr(okOf(batchA[4]).artists);
    paintHotArtists();

    await new Promise(function (r) { setTimeout(r, 260); });
    if (!alive(el)) return;
    var batchB = await Promise.all([
      soft(get('/top/mv', { area: st.mvArea, limit: 12 })),
      soft(get('/top/song', { type: st.songType })),
      soft(get('/top/playlist', { cat: '全部', order: 'hot', limit: 12 })),
      soft(get('/top/playlist/highquality', { cat: '全部', limit: 12 }))
    ]);
    if (!alive(el)) return;
    paintMv(arr(okOf(batchB[0]).data));
    paintNewSongs(arr(okOf(batchB[1]).data).slice(0, 100));
    paintChartPlaylists(arr(okOf(batchB[2]).playlists), arr(okOf(batchB[3]).playlists));
  };

  /* =========================================================
   * 九、歌单广场增强 /square-plus
   * ========================================================= */
  function findTaskId(body) {
    var seen = 0;
    function walk(o, depth) {
      if (!o || typeof o !== 'object' || depth > 5 || seen > 400) return '';
      seen++;
      if (Array.isArray(o)) {
        for (var i = 0; i < Math.min(o.length, 5); i++) {
          var r0 = walk(o[i], depth + 1);
          if (r0) return r0;
        }
        return '';
      }
      if (o.taskId != null && String(o.taskId) && String(o.taskId) !== 'undefined') return String(o.taskId);
      for (var k in o) {
        if (!Object.prototype.hasOwnProperty.call(o, k)) continue;
        var v = o[k];
        if (v && typeof v === 'object') {
          var r = walk(v, depth + 1);
          if (r) return r;
        }
      }
      return '';
    }
    return walk(body, 0);
  }

  views['square-plus'] = async function (el) {
    var st = { cat: '全部', mode: 'hot', order: 'hot', items: [], more: true, loading: false, before: 0, allCats: [], showAll: false };
    el.innerHTML = pageHead('歌单广场增强', 'PLAYLIST SQUARE',
      '按分类筛选推荐 / 精品歌单并分页浏览，支持文字或链接歌单导入与导入任务状态查询。') +
      '<div class="detail-actions" style="margin:2px 0 14px">' +
      '<button class="btn solid" data-import="1">歌单导入</button>' +
      '<button class="btn" data-task="1">查询导入任务</button>' +
      '<a class="btn" href="#/favorites">我的收藏</a>' +
      '<a class="btn" href="#/chart-board">全榜单</a>' +
      '</div>' +
      '<div id="squareCats">' + loading('正在读取分类…') + '</div>' +
      '<div id="squareModes"></div>' +
      '<div id="squareBody">' + loading('正在读取歌单…') + '</div>';
    var catsEl = el.querySelector('#squareCats');
    var modesEl = el.querySelector('#squareModes');
    var bodyEl = el.querySelector('#squareBody');

    function paintCats() {
      if (!catsEl) return;
      var html = chipRow('热门分类', [{ value: '全部', label: '全部' }].concat(st.hotTags), st.cat, 'data-cat');
      if (st.allCats.length) {
        html += '<div class="mini-actions" style="margin:2px 0 10px"><button class="btn small ghost" data-togglecats="1">' +
          (st.showAll ? '收起全部分类' : '展开全部分类（' + st.allCats.length + '）') + '</button></div>';
        if (st.showAll) html += chipRow('全部分类', st.allCats, st.cat, 'data-cat');
      }
      catsEl.innerHTML = html;
    }

    function paintModes() {
      if (!modesEl) return;
      modesEl.innerHTML = tabBar([
        ['hot', '推荐歌单'], ['quality', '精品歌单'], ['category', '分类速览']
      ], st.mode) +
        (st.mode === 'hot' ? chipRow('排序', [{ value: 'hot', label: '最热' }, { value: 'new', label: '最新' }], st.order, 'data-order') : '');
    }

    function paintBody() {
      if (!bodyEl || !bodyEl.isConnected) return;
      if (!st.items.length) {
        bodyEl.innerHTML = emptyBox('该分类下暂无歌单');
        return;
      }
      bodyEl.innerHTML = playlistsGrid(st.items) +
        (st.more ? moreBtn('加载更多歌单') : endLine('共显示 ' + st.items.length + ' 个歌单'));
      var mb = bodyEl.querySelector('[data-more]');
      if (mb) mb.onclick = function () { mb.disabled = true; mb.textContent = '加载中…'; loadBody(true); };
    }

    function loadBody(append) {
      if (!alive(el) || st.loading) return;
      st.loading = true;
      if (!append) { st.items = []; st.before = 0; if (bodyEl) bodyEl.innerHTML = loading('正在读取歌单…'); }
      else {
        var m = bodyEl && bodyEl.querySelector('[data-more]');
        if (m) { m.disabled = true; m.textContent = '加载中…'; }
      }
      var req;
      if (st.mode === 'hot') {
        req = get('/top/playlist', { cat: st.cat, order: st.order, limit: 24, offset: append ? st.items.length : 0 });
      } else if (st.mode === 'quality') {
        req = get('/top/playlist/highquality', { cat: st.cat, limit: 24, before: append ? st.before : 0 });
      } else {
        req = get('/playlist/category/list', { cat: st.cat, limit: 24 });
      }
      req.then(function (b) {
        st.loading = false;
        if (!alive(el) || !bodyEl) return;
        var list = arr(b.playlists);
        if (st.mode === 'category') {
          var hq = b.highQuality || {};
          bodyEl.innerHTML = (hq.name ? '<div class="detail-head" style="margin-bottom:6px"><div class="detail-cover" style="width:120px">' +
            X.cover(hq.picUrl, { size: 240, title: hq.name }) + '</div><div class="detail-main">' +
            '<div class="detail-kicker">HIGH QUALITY</div><h1 class="detail-title" style="font-size:20px">' + esc(hq.name) + '</h1>' +
            '<div class="hint">' + esc(hq.copywriter || '') + '</div></div></div>' : '') +
            (list.length ? playlistsGrid(list) + endLine('分类速览仅展示前 ' + list.length + ' 个歌单') : emptyBox('该分类下暂无歌单'));
          return;
        }
        st.items = append ? st.items.concat(list) : list;
        if (st.mode === 'quality') {
          st.before = num(b.lasttime) || st.before;
          st.more = list.length >= 24 && b.more !== false;
        } else {
          var total = num(b.total);
          st.more = total ? st.items.length < total : list.length >= 24;
        }
        paintBody();
      }).catch(function (e) {
        st.loading = false;
        if (bodyEl && bodyEl.isConnected) {
          bodyEl.innerHTML = XK.isLoginError(e) ? loginBox('登录后可浏览更多歌单') : XK.empty(errText(e));
        }
      });
    }

    /* ---------- 歌单导入 ---------- */
    function openTaskQuery(taskId) {
      XK.formModal({
        title: '查询导入任务状态',
        okText: '查询',
        desc: '导入任务创建后可用任务 id 查看进度',
        fields: [{ key: 'id', label: '任务 id', required: true, value: taskId || '' }]
      }).then(function (v) {
        if (!v || !v.id) return;
        X.modal({
          html: '<div class="modal-head"><b>任务状态</b><button class="icon-btn sm" data-close="1"><svg class="ico"><use href="#i-close"></use></svg></button></div>' +
            '<div class="modal-body"><div id="taskOut">' + loading('正在查询…') + '</div></div>',
          onMount: function (box) {
            var out = box.querySelector('#taskOut');
            box.querySelector('[data-close]').onclick = function () { X.closeModal(); };
            get('/playlist/import/task/status', { id: v.id }).then(function (b) {
              if (!out.isConnected) return;
              out.innerHTML = XK.jsonView(b, 6000) +
                '<p class="hint">任务状态说明：不同状态码表示排队 / 匹配中 / 完成 / 失败，具体字段以上方原始返回为准。</p>';
            }).catch(function (e) {
              if (out.isConnected) out.innerHTML = XK.empty(errText(e));
            });
          }
        });
      });
    }

    function openImport() {
      X.modal({
        html: '<div class="modal-head"><b>歌单导入</b><button class="icon-btn sm" data-close="1"><svg class="ico"><use href="#i-close"></use></svg></button></div>' +
          '<div class="modal-body">' +
          '<div class="tabs" id="impTabs"><button class="on" data-impmode="text">文字导入</button><button data-impmode="link">链接导入</button></div>' +
          '<div class="field"><label>新歌单名称</label><input class="input" id="impName" placeholder="不填则自动生成" style="height:40px;min-height:0"></div>' +
          '<div class="field"><label id="impLabel">歌单纯文本（每行一首：歌名 - 歌手）</label>' +
          '<textarea class="input" id="impText" rows="7" placeholder="例如：\n海阔天空 - Beyond\n晴天 - 周杰伦"></textarea></div>' +
          '<div class="mini-actions"><button class="btn small solid" data-importok="1">提交导入</button>' +
          '<span class="hint">导入会创建新歌单，请确认内容无误</span></div>' +
          '<div id="impResult" style="margin-top:12px"></div></div>',
        onMount: function (box) {
          var mode = 'text';
          var out = box.querySelector('#impResult');
          var label = box.querySelector('#impLabel');
          var textarea = box.querySelector('#impText');
          box.querySelector('[data-close]').onclick = function () { X.closeModal(); };
          box.querySelector('#impTabs').onclick = function (e) {
            var b = e.target.closest('[data-impmode]');
            if (!b) return;
            mode = b.getAttribute('data-impmode');
            var all = box.querySelectorAll('[data-impmode]');
            for (var i = 0; i < all.length; i++) all[i].classList.remove('on');
            b.classList.add('on');
            label.textContent = mode === 'text' ? '歌单纯文本（每行一首：歌名 - 歌手）' : '歌单 / 专辑链接（每行一个）';
            textarea.placeholder = mode === 'text'
              ? '例如：\n海阔天空 - Beyond\n晴天 - 周杰伦'
              : '例如：\nhttps://music.163.com/playlist?id=24381616';
          };
          box.querySelector('[data-importok]').onclick = function () {
            var val = String(textarea.value || '').trim();
            if (!val) { X.toast('请填写导入内容', 'err'); return; }
            var name = String(box.querySelector('#impName').value || '').trim();
            XK.ask('提交歌单导入', '将按当前内容创建一个新歌单，确定提交吗？', '提交').then(function (ok) {
              if (!ok) return;
              if (mode === 'text') {
                out.innerHTML = loading('正在提交文字导入…');
                var params = { text: val };
                if (name) params.playlistName = name;
                get('/playlist/import/name/task/create', params).then(function (b) {
                  if (!out.isConnected) return;
                  var tid = findTaskId(b);
                  out.innerHTML = '<p class="hint">已提交，返回结果如下：</p>' + XK.jsonView(b, 4000) +
                    (tid ? '<div class="mini-actions" style="margin-top:10px"><button class="btn small solid" data-tasknow="' + X.attr(tid) + '">查询任务 ' + esc(tid) + '</button></div>' : '');
                  var tb = out.querySelector('[data-tasknow]');
                  if (tb) tb.onclick = function () { X.closeModal(); openTaskQuery(tb.getAttribute('data-tasknow')); };
                }).catch(function (e) {
                  if (out.isConnected) out.innerHTML = XK.empty(errText(e));
                });
              } else {
                var links = val.split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean);
                if (!links.length) { X.toast('没有解析到链接', 'err'); return; }
                out.innerHTML = loading('正在提交链接导入…');
                var p2 = { link: JSON.stringify(links) };
                if (name) p2.playlistName = name;
                get('/playlist/import/name/task/create', p2).then(function (b) {
                  if (!out.isConnected) return;
                  var tid = findTaskId(b);
                  out.innerHTML = '<p class="hint">已提交 ' + links.length + ' 条链接，返回结果如下：</p>' + XK.jsonView(b, 4000) +
                    (tid ? '<div class="mini-actions" style="margin-top:10px"><button class="btn small solid" data-tasknow="' + X.attr(tid) + '">查询任务 ' + esc(tid) + '</button></div>' : '');
                  var tb = out.querySelector('[data-tasknow]');
                  if (tb) tb.onclick = function () { X.closeModal(); openTaskQuery(tb.getAttribute('data-tasknow')); };
                }).catch(function (e) {
                  if (out.isConnected) out.innerHTML = XK.empty(errText(e));
                });
              }
            });
          };
        }
      });
    }

    captureOn(el, 'data-import', function () { openImport(); });
    captureOn(el, 'data-task', function () { openTaskQuery(''); });

    if (catsEl) {
      catsEl.onclick = function (e) {
        var t = e.target.closest('[data-togglecats]');
        if (t) { st.showAll = !st.showAll; paintCats(); return; }
        var b = e.target.closest('[data-cat]');
        if (!b) return;
        st.cat = b.getAttribute('data-cat');
        paintCats();
        loadBody(false);
      };
    }
    if (modesEl) {
      modesEl.onclick = function (e) {
        var t = e.target.closest('[data-tab]');
        if (t) {
          var k = t.getAttribute('data-tab');
          if (k === st.mode) return;
          st.mode = k;
          paintModes();
          loadBody(false);
          return;
        }
        var o = e.target.closest('[data-order]');
        if (o) {
          st.order = o.getAttribute('data-order');
          paintModes();
          loadBody(false);
        }
      };
    }

    /* ---------- 分类数据 ---------- */
    var cats = await Promise.all([
      soft(get('/playlist/catlist')),
      soft(get('/playlist/hot')),
      soft(get('/playlist/highquality/tags'))
    ]);
    if (!alive(el)) return;
    var hotTags = arr(okOf(cats[1]).tags).map(function (t) { return t.name || (t.playlistTag && t.playlistTag.name) || ''; }).filter(Boolean);
    if (!hotTags.length) {
      hotTags = arr(okOf(cats[2]).tags).map(function (t) { return t.name || ''; }).filter(Boolean).slice(0, 12);
    }
    st.hotTags = hotTags.slice(0, 14).map(function (n) { return { value: n, label: n }; });
    st.allCats = arr(okOf(cats[0]).sub).map(function (t) { return { value: t.name, label: t.name }; })
      .filter(function (x) { return x.value; });
    paintCats();
    paintModes();
    loadBody(false);
  };

  /* =========================================================
   * 十、喜欢工具箱 /likes-tools
   * ========================================================= */
  function songsOfList(body) {
    var list = arr(body && body.data);
    if (!list.length) list = arr(body && body.songs);
    if (!list.length) list = arr(body && body.purchasedSongs);
    return list.map(songFromCloud).filter(Boolean);
  }

  views['likes-tools'] = async function (el) {
    if (XK.withLogin(el, '喜欢工具箱需要登录后查看喜欢列表与批量操作')) return;
    var st = { ids: [], songs: [] };

    el.innerHTML = pageHead('喜欢工具箱', 'LIKES TOOLKIT',
      '喜欢列表、喜欢状态检查、批量喜欢 / 取消、红心数量、点赞过的视频，以及已购单曲与本月下载记录。') +
      '<div class="detail-actions" style="margin:2px 0 14px">' +
      '<button class="btn solid" data-refresh="1">刷新喜欢列表</button>' +
      '<button class="btn" data-likecheck="1">检查喜欢状态</button>' +
      '<button class="btn" data-batch="1">批量喜欢 / 取消</button>' +
      '<button class="btn" data-redcount="1">红心数量</button>' +
      '</div>' +
      '<div id="likesStats"></div>' +
      sec('我喜欢的音乐', 'LIKED SONGS', '<div id="likedBox">' + loading('正在读取喜欢列表…') + '</div>') +
      sec('红心数量查询', 'RED COUNT', '<div id="redBox">' + hint('点上方「红心数量」输入歌曲 id 查询。') + '</div>') +
      sec('点赞过的视频', 'LIKED VIDEOS', '<div id="mylikeBox">' + loading() + '</div>') +
      sec('已购单曲 / 本月下载', 'PURCHASED / DOWNLOADED', '<div id="dlBox">' + loading() + '</div>');
    var statsEl = el.querySelector('#likesStats');
    var likedBox = el.querySelector('#likedBox');
    var mylikeBox = el.querySelector('#mylikeBox');
    var dlBox = el.querySelector('#dlBox');

    function paintStats(extra) {
      if (!statsEl) return;
      statsEl.innerHTML = statGrid([
        [st.ids.length, '喜欢的歌曲'],
        [st.songs.length, '已载入详情'],
        [extra || '', '操作状态']
      ]);
    }

    function fetchDetails(ids) {
      var out = [];
      var i = 0;
      function next() {
        if (i >= ids.length) return Promise.resolve(out);
        var chunk = ids.slice(i, i + 200);
        i += 200;
        return get('/song/detail', { ids: chunk.join(',') }).then(function (b) {
          out = out.concat(arr(b.songs));
          return next();
        });
      }
      return next();
    }

    function loadLikes() {
      if (!likedBox || !likedBox.isConnected) return;
      likedBox.innerHTML = loading('正在读取喜欢列表…');
      get('/likelist', { uid: myUid() }).then(function (b) {
        if (!alive(el) || !likedBox.isConnected) return;
        st.ids = arr(b.ids);
        st.songs = [];
        paintStats();
        if (!st.ids.length) { likedBox.innerHTML = emptyBox('还没有喜欢的歌曲'); return; }
        var take = st.ids.slice(0, 300);
        return fetchDetails(take).then(function (songs) {
          if (!alive(el) || !likedBox.isConnected) return;
          st.songs = songs;
          paintStats();
          if (!songs.length) { likedBox.innerHTML = emptyBox('喜欢列表读取成功，但歌曲详情为空'); return; }
          likedBox.innerHTML = '<div class="sec-head" style="margin:2px 0 10px"><h2 style="font-size:15px">共 ' +
            st.ids.length + ' 首喜欢</h2><span class="en">已展示 ' + songs.length + '</span></div>' +
            XK.songRows(songs) +
            (st.ids.length > songs.length ? hint('为控制请求量，这里只展示前 ' + songs.length +
              ' 首。需要处理更多歌曲时，用「批量喜欢 / 取消」按 id 操作。') : endLine('共 ' + songs.length + ' 首'));
          var listEl = likedBox.querySelector('.rows');
          XK.bindSongs(listEl, songs);
        });
      }).catch(function (e) {
        if (likedBox && likedBox.isConnected) {
          likedBox.innerHTML = XK.isLoginError(e) ? loginBox('喜欢列表需要登录后查看') : XK.empty(errText(e));
        }
      });
    }

    function openLikeCheck() {
      var song = (window.Player && Player.state && Player.state.track) || null;
      XK.formModal({
        title: '检查歌曲喜欢状态',
        okText: '检查',
        fields: [{
          key: 'ids', label: '歌曲 id（逗号分隔，最多 50 个）', type: 'textarea', rows: 3, required: true,
          value: song ? String(song.id) : '', tip: '接口：/song/like/check'
        }]
      }).then(function (v) {
        if (!v || !v.ids) return;
        var ids = v.ids.split(/[,\s]+/).filter(Boolean).slice(0, 50).join(',');
        if (!ids) { X.toast('请填写歌曲 id', 'err'); return; }
        get('/song/like/check', { ids: '[' + ids + ']', timestamp: Date.now() }).then(function (b) {
          var likedIds = (b && (b.ids || b.data)) || [];
          if (!Array.isArray(likedIds)) likedIds = [];
          var rows = ids.split(',').map(function (id) {
            var liked = likedIds.some(function (x) { return String(x) === String(id); });
            return '<div class="kv-line"><span class="kv-k">' + esc(String(id)) + '</span><span class="kv-v">' +
              (liked ? '已喜欢' : '未喜欢') + '</span></div>';
          }).join('');
          X.modal({
            html: '<div class="modal-head"><b>喜欢状态</b><button class="icon-btn sm" data-close="1"><svg class="ico"><use href="#i-close"></use></svg></button></div>' +
              '<div class="modal-body">' + (rows ? '<div class="kv">' + rows + '</div>' : emptyBox('没有解析出状态，见原始返回')) +
              '<details style="margin-top:10px"><summary class="hint">原始返回 JSON</summary>' + XK.jsonView(b, 4000) + '</details></div>',
            onMount: function (box) {
              box.querySelector('[data-close]').onclick = function () { X.closeModal(); };
            }
          });
        }).catch(function (e) { X.toast(errText(e), 'err'); });
      });
    }

    function openBatch() {
      XK.formModal({
        title: '批量喜欢 / 取消喜欢',
        okText: '执行',
        desc: '/like 每次处理一首，将逐个提交',
        fields: [
          {
            key: 'ids', label: '歌曲 id 列表（逗号 / 空格 / 换行分隔）', type: 'textarea', rows: 4, required: true,
            tip: '最多 100 个，逐个调用 /like，间隔 120ms 避免风控'
          },
          {
            key: 'like', label: '操作类型', type: 'select', value: 'true',
            options: [{ value: 'true', label: '喜欢' }, { value: 'false', label: '取消喜欢' }]
          }
        ]
      }).then(function (v) {
        if (!v || !v.ids) return;
        var ids = v.ids.split(/[,\s]+/).filter(Boolean).slice(0, 100);
        if (!ids.length) { X.toast('没有解析到歌曲 id', 'err'); return; }
        var like = v.like !== 'false';
        XK.ask(like ? '批量喜欢' : '批量取消喜欢',
          '将对 ' + ids.length + ' 首歌曲逐个' + (like ? '设置为喜欢' : '取消喜欢') + '，确定执行吗？', '执行').then(function (ok) {
            if (!ok) return;
            runBatch(ids, like);
          });
      });
    }

    function runBatch(ids, like) {
      var done = 0;
      var failed = 0;
      function paint() {
        if (statsEl && statsEl.isConnected) {
          statsEl.innerHTML = statGrid([
            [ids.length, '本次处理'],
            [done, '已完成'],
            [failed, '失败'],
            [like ? '喜欢' : '取消喜欢', '操作类型']
          ]);
          statsEl.insertAdjacentHTML('beforeend',
            hint('批量操作进行中：' + done + ' / ' + ids.length + '，请勿关闭页面。'));
        }
      }
      paint();
      function step() {
        if (done >= ids.length) {
          X.toast('批量操作完成：成功 ' + (done - failed) + ' / ' + ids.length + (failed ? '，失败 ' + failed : ''));
          loadLikes();
          return;
        }
        var id = ids[done];
        get('/like', { id: id, like: like }).then(function () {
          done++;
          paint();
          XK.later(step, 120);
        }, function () {
          failed++;
          done++;
          paint();
          XK.later(step, 200);
        });
      }
      step();
    }

    function openRedCount() {
      var song = (window.Player && Player.state && Player.state.track) || null;
      XK.formModal({
        title: '查询红心数量',
        okText: '查询',
        fields: [{ key: 'id', label: '歌曲 id', required: true, value: song ? String(song.id) : '', tip: '接口：/song/red/count' }]
      }).then(function (v) {
        if (!v || !v.id) return;
        get('/song/red/count', { id: v.id }).then(function (b) {
          var d = b.data || {};
          X.modal({
            html: '<div class="modal-head"><b>红心数量</b><button class="icon-btn sm" data-close="1"><svg class="ico"><use href="#i-close"></use></svg></button></div>' +
              '<div class="modal-body"><div class="stat-grid">' +
              '<div class="stat-card"><b>' + esc(d.count != null ? cnt(d.count) : '-') + '</b><span>红心数量</span></div>' +
              '<div class="stat-card"><b>' + esc(d.countDesc || '-') + '</b><span>量级描述</span></div></div>' +
              XK.jsonView(b, 2000) + '</div>',
            onMount: function (box) {
              box.querySelector('[data-close]').onclick = function () { X.closeModal(); };
            }
          });
        }).catch(function (e) { X.toast(errText(e), 'err'); });
      });
    }

    function loadMyLike() {
      if (!mylikeBox || !mylikeBox.isConnected) return;
      mylikeBox.innerHTML = loading('正在读取点赞记录…');
      get('/playlist/mylike', { limit: 12, time: -1 }).then(function (b) {
        if (!alive(el) || !mylikeBox.isConnected) return;
        var list = arr(b.resources);
        if (!list.length) list = arr(b.data).length ? arr(b.data) : arr(b.mlogs);
        if (!list.length) {
          mylikeBox.innerHTML = emptyBox('暂无点赞记录') + XK.jsonView(b, 1200);
          return;
        }
        mylikeBox.innerHTML = '<div class="rows">' + list.map(function (it) {
          var res = it.resource || it;
          var name = res.name || res.title || it.name || it.title || '点赞内容';
          var cover = res.picUrl || res.coverUrl || it.picUrl || '';
          var sub = res.artistName || res.artist || (it.user && it.user.nickname) || (it.resourceType ? '类型 ' + it.resourceType : '');
          return '<div class="row">' + X.cover(cover, { size: 80, title: name }) +
            '<div class="row-main"><div class="row-t">' + esc(oneLine(name).slice(0, 60)) + '</div>' +
            '<div class="row-s">' + esc(String(sub).slice(0, 60)) + '</div></div></div>';
        }).join('') + '</div>' +
          '<details style="margin-top:10px"><summary class="hint">原始返回 JSON</summary>' + XK.jsonView(b, 3000) + '</details>';
      }).catch(function (e) {
        if (mylikeBox && mylikeBox.isConnected) {
          mylikeBox.innerHTML = XK.isLoginError(e) ? loginBox('点赞记录需要登录后查看') : XK.empty(errText(e));
        }
      });
    }

    function loadDownloads() {
      if (!dlBox || !dlBox.isConnected) return;
      dlBox.innerHTML = loading('正在读取购买与下载记录…');
      Promise.all([
        soft(get('/song/singledownlist', { limit: 20, offset: 0 })),
        soft(get('/song/monthdownlist', { limit: 20, offset: 0 }))
      ]).then(function (res) {
        if (!alive(el) || !dlBox.isConnected) return;
        var a = songsOfList(okOf(res[0]));
        var b2 = songsOfList(okOf(res[1]));
        var errA = errOf(res[0]);
        var errB = errOf(res[1]);
        dlBox.innerHTML =
          '<div class="sec-head" style="margin:2px 0 10px"><h2 style="font-size:15px">已购买单曲</h2><span class="en">' +
          (a.length || '0') + '</span></div>' +
          '<div data-songbox="a">' + (a.length ? XK.songRows(a) : (errA ? XK.empty(errText(errA)) : emptyBox('暂无已购单曲'))) + '</div>' +
          '<div class="sec-head" style="margin:20px 0 10px"><h2 style="font-size:15px">会员本月下载</h2><span class="en">' +
          (b2.length || '0') + '</span></div>' +
          '<div data-songbox="b">' + (b2.length ? XK.songRows(b2) : (errB ? XK.empty(errText(errB)) : emptyBox('暂无本月下载记录'))) + '</div>';
        if (a.length) XK.bindSongs(dlBox.querySelector('[data-songbox="a"]'), a);
        if (b2.length) XK.bindSongs(dlBox.querySelector('[data-songbox="b"]'), b2);
      });
    }

    captureOn(el, 'data-refresh', function () { loadLikes(); });
    captureOn(el, 'data-likecheck', function () { openLikeCheck(); });
    captureOn(el, 'data-batch', function () { openBatch(); });
    captureOn(el, 'data-redcount', function () { openRedCount(); });

    paintStats();
    loadLikes();
    loadMyLike();
    loadDownloads();
  };

  /* =========================================================
   * 十一、注册页面（app.js 依此生成路由 / 功能卡片）
   * ========================================================= */
  window.XY_FEATURE_PAGES = window.XY_FEATURE_PAGES || [];
  window.XY_FEATURE_PAGES.push(
    {
      path: '/library', view: 'library', title: '我的曲库', en: 'LIBRARY', cat: '歌单', icon: 'i-list',
      desc: '自建 / 收藏歌单总览，新建、改名、删除、调整顺序，以及收藏、云盘、榜单、广场入口'
    },
    {
      path: '/pl-manage/:id', view: 'pl-manage', title: '歌单管理', en: 'PLAYLIST MANAGER', cat: '歌单', icon: 'i-edit',
      desc: '歌单详情、歌曲分页与搜索加歌 / 移除、资料与隐私编辑、收藏订阅、收藏者、播放量修正与封面更新'
    },
    {
      path: '/subs', view: 'subs', title: '我的收藏', en: 'SUBSCRIPTIONS', cat: '收藏', icon: 'i-heart',
      desc: '收藏专辑、关注歌手、收藏 MV、订阅电台与收藏视频，逐项取消收藏'
    },
    {
      path: '/cloud-drive', view: 'cloud-drive', title: '云盘工坊', en: 'CLOUD DRIVE', cat: '用户', icon: 'i-cloud',
      desc: '云盘分页列表、本地音乐上传、删除、歌曲匹配 / 导入、下载地址与会员下载记录、已购单曲'
    },
    {
      path: '/chart-board', view: 'chart-board', title: '全榜单', en: 'ALL CHARTS', cat: '榜单', icon: 'i-chart',
      desc: '官方榜单展开歌曲、榜单摘要 v2、歌手榜、新碟上架、热门歌手、MV 排行、新歌速递与精选歌单'
    },
    {
      path: '/square-plus', view: 'square-plus', title: '歌单广场增强', en: 'PLAYLIST SQUARE', cat: '歌单', icon: 'i-disc',
      desc: '分类筛选、推荐 / 精品歌单分页浏览、分类速览，以及文字 / 链接歌单导入与任务状态查询'
    },
    {
      path: '/likes-tools', view: 'likes-tools', title: '喜欢工具箱', en: 'LIKES TOOLKIT', cat: '收藏', icon: 'i-heart-fill',
      desc: '喜欢列表、喜欢状态检查、批量喜欢 / 取消、红心数量、点赞视频、已购单曲与本月下载'
    }
  );
})();

