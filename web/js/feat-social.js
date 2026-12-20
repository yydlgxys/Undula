/* Undula · 社交 / 消息 / 评论 / 用户扩展
 * 页面：社交中心、社交关系（关注/粉丝/互关/关注混合）、社区动态、私信中心、私信会话、
 *       我的评论历史、社交状态、评论工具箱、用户主页全量版
 * 依赖全局：XY / API / XK / Player / Views
 *
 * 覆盖接口（按功能分组）：
 * 用户：/user/detail/new /user/detail /user/subcount /user/level /user/medal /user/follows
 *       /user/followeds /user/mutualfollow/get /user/follow/mixed /follow /user/event
 *       /user/comment/history /user/playlist /user/social/status
 * 社区：/event /event/forward /event/del /hot/topic /topic/sublist
 * 消息：/msg/recentcontact /msg/private /msg/private/history /send/text /send/song
 *       /send/playlist /send/album
 * 评论：/comment/music /comment/album /comment/playlist /comment/mv /comment/video
 *       /comment/dj /comment/event /comment/hot /comment/floor /comment/like
 *       /comment/new /comment/hug/list /hug/comment /comment（发表评论）
 * 状态：/user/social/status /user/social/status/rcmd /user/social/status/support
 *       /user/social/status/edit
 */
(function () {
  'use strict';
  var X = window.XY;
  var XK = window.XK;
  var API = window.API;
  var esc = XK.esc;
  var attr = XK.attr;
  var views = window.Views = window.Views || {};
  window.XY_FEATURE_PAGES = window.XY_FEATURE_PAGES || [];

  /* ---------- 页面注册 ---------- */
  window.XY_FEATURE_PAGES.push(
    { path: '/social', view: 'social', title: '社交中心', en: 'SOCIAL', desc: '关注 / 粉丝 / 互关 / 动态 / 私信 / 评论 / 社交状态入口与概览', cat: '用户', icon: 'i-user' },
    { path: '/relationship/:type', view: 'relationship', title: '社交关系', en: 'RELATIONSHIP', desc: '关注、粉丝、互关检测与关注混合列表，支持关注 / 取消关注', cat: '用户', icon: 'i-user' },
    { path: '/events', view: 'events', title: '社区动态', en: 'EVENTS', desc: '好友动态流、转发与删除、热门话题与收藏专栏', cat: '社区', icon: 'i-chat' },
    { path: '/dm', view: 'dm', title: '私信中心', en: 'MESSAGES', desc: '最近联系人与私信会话列表', cat: '消息', icon: 'i-chat' },
    { path: '/dm/:uid', view: 'dm-chat', title: '私信会话', en: 'CHAT', desc: '私信历史与发送文本、歌曲、歌单、专辑', cat: '消息', icon: 'i-chat' },
    { path: '/user-comments', view: 'user-comments', title: '我的评论历史', en: 'COMMENTS', desc: '查看自己发表过的评论与所在资源', cat: '评论', icon: 'i-chat' },
    { path: '/social-status', view: 'social-status', title: '社交状态', en: 'STATUS', desc: '查看 / 编辑社交状态、支持的状态与相同状态用户', cat: '用户', icon: 'i-user' },
    { path: '/comments', view: 'comments', title: '评论工具箱', en: 'COMMENTS', desc: '按资源类型查看评论 / 热评 / 楼层，点赞、抱一抱与发表评论', cat: '评论', icon: 'i-chat' },
    { path: '/user-full/:id', view: 'user-full', title: '用户主页', en: 'USER', desc: '资料、统计、徽章、歌单、动态、关注与社交状态全量展示', cat: '用户', icon: 'i-user' }
  );

  /* ---------- 常量 ---------- */
  var RES_TYPES = [
    { id: '0', label: '歌曲' },
    { id: '3', label: '专辑' },
    { id: '2', label: '歌单' },
    { id: '1', label: 'MV' },
    { id: '5', label: '视频' },
    { id: '4', label: '电台节目' },
    { id: '6', label: '动态' }
  ];
  var RES_ROUTE = { '0': '/comment/music', '3': '/comment/album', '2': '/comment/playlist', '1': '/comment/mv', '5': '/comment/video', '4': '/comment/dj', '6': '/comment/event' };
  var TYPE_NAME = { '0': '歌曲', '1': 'MV', '2': '歌单', '3': '专辑', '4': '电台节目', '5': '视频', '6': '动态', '7': '电台' };
  var THREAD_MAP = { R_SO: '0', R_AL: '3', A_PL: '2', R_MV: '1', R_VI: '5', A_DJ: '4', A_EV: '6', A_DR: '7' };
  var REL_LABEL = { follows: '关注', fans: '粉丝', mutual: '互关', mixed: '关注混合' };

  /* ---------- 基础辅助 ---------- */
  function GET(path, params) { return XK.get(path, withTs(params)); }
  function POST(path, params) { return XK.post(path, withTs(params)); }
  function withTs(params) {
    var out = {};
    if (params) Object.keys(params).forEach(function (k) { out[k] = params[k]; });
    out.timestamp = Date.now();
    return out;
  }
  function tryGet(path, params, fallback) {
    return GET(path, params).catch(function () { return fallback === undefined ? null : fallback; });
  }
  function alive(el) { return !!(el && el.isConnected); }
  function selfUid() {
    var s = API.getSession ? API.getSession() : null;
    return s && s.userId ? String(s.userId) : '';
  }
  function bodyOk(body) {
    if (!body) return false;
    var c = body.code;
    return c == null || c === 200 || c === 201 || c === 2000;
  }
  function errHTML(e) { return XK.empty(XK.errText(e)); }
  function loginBody(body) { return body && (body.code === 301 || body.code === 302); }
  function pageHead(title, en, desc) { return XK.pageHead(title, en, desc); }
  function statCard(value, label) {
    return '<div class="stat-card"><b>' + esc(value == null ? '-' : value) + '</b><span>' + esc(label) + '</span></div>';
  }
  function statGrid(items) {
    return '<div class="stat-grid">' + (items || []).map(function (it) { return statCard(it[0], it[1]); }).join('') + '</div>';
  }
  function avatarHTML(url, name, size) {
    size = size || 40;
    var src = url ? X.picUrl(url, size * 2) : '';
    return '<div class="cover" style="width:' + size + 'px;flex:none;border-radius:50%">' +
      (src ? '<img src="' + attr(src) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">' : '') +
      '<span class="cover-fallback" style="font-size:' + Math.round(size / 2.6) + 'px">' + esc(X.fallbackChar(name)) + '</span></div>';
  }
  function entryCard(icon, title, desc, href) {
    return '<a class="feature-card" href="' + attr(href) + '">' +
      '<span class="fc-ico"><svg class="ico"><use href="#' + attr(icon) + '"></use></svg></span>' +
      '<span class="fc-main"><span class="fc-t">' + esc(title) + '</span><span class="fc-d" style="display:block">' + esc(desc) + '</span></span>' +
      '<span class="fc-tag">GO</span></a>';
  }
  function medalCard(m) {
    var name = m.medalName || m.medalPicText || '徽章';
    var sub = m.medalLevel ? 'Lv.' + m.medalLevel : (m.medalPicText && m.medalPicText !== name ? m.medalPicText : '荣誉徽章');
    return '<div class="stat-card" style="display:flex;align-items:center;gap:10px;padding:10px 12px">' +
      (m.medalPicUrl ? '<img src="' + attr(X.picUrl(m.medalPicUrl, 80)) + '" alt="" style="width:40px;height:40px;object-fit:contain;flex:none" loading="lazy" referrerpolicy="no-referrer">' : '') +
      '<div style="min-width:0"><div class="row-t">' + esc(name) + '</div><div class="row-s">' + esc(sub) + '</div></div></div>';
  }
  function tabBar(items, active) {
    return '<div class="tabs" data-tabs="1">' + items.map(function (it) {
      var val = it[0], label = it[1];
      return '<button type="button" data-tab="' + attr(val) + '" class="' + (String(val) === String(active) ? 'on' : '') + '">' + esc(label) + '</button>';
    }).join('') + '</div>';
  }
  function bindTabBar(scope, cb) {
    var bar = scope.querySelector ? scope.querySelector('[data-tabs]') : null;
    if (!bar) return;
    bar.onclick = function (e) {
      var b = e.target.closest('[data-tab]');
      if (!b || b.classList.contains('on')) return;
      Array.prototype.forEach.call(bar.children, function (x) { x.classList.remove('on'); });
      b.classList.add('on');
      cb(b.getAttribute('data-tab'));
    };
  }
  function moreBar(hasMore, label) {
    return '<div style="text-align:center;padding:16px 0">' +
      (hasMore ? '<button type="button" class="btn small" data-more="1">加载更多</button>' : '<span class="hint">' + esc(label || '已经到底了') + '</span>') + '</div>';
  }
  function bindMore(scope, fn) {
    if (!scope) return;
    var b = scope.querySelector('[data-more]');
    if (!b) return;
    b.onclick = function () {
      b.disabled = true;
      var r = fn();
      if (r && r.catch) r.catch(function () { b.disabled = false; });
      else b.disabled = false;
    };
  }
  function showModal(title, bodyHTML) {
    var box = X.modal({
      html: '<div class="modal-head"><b>' + esc(title) + '</b>' +
        '<button type="button" class="icon-btn sm" data-close="1"><svg class="ico"><use href="#i-close"></use></svg></button></div>' +
        '<div class="modal-body">' + bodyHTML + '</div>'
    });
    var c = box.querySelector('[data-close]');
    if (c) c.onclick = function () { X.closeModal(); };
    return box;
  }

  /* ---------- 用户行 / 关注 ---------- */
  function userRowHTML(u, opts) {
    opts = opts || {};
    var id = u.userId != null ? u.userId : u.id;
    var name = u.nickname || u.name || '用户';
    var sub = u.signature || u.description || u.remarkName || '';
    var isSelf = id != null && String(id) === selfUid();
    var followed = !!u.followed;
    return '<div class="row" data-user="' + attr(id == null ? '' : id) + '" style="cursor:pointer">' +
      avatarHTML(u.avatarUrl || u.picUrl || u.img1v1Url, name, 42) +
      '<div class="row-main"><div class="row-t">' + esc(name) + (u.vipType ? ' <span class="tag">VIP</span>' : '') + '</div>' +
      '<div class="row-s">' + esc(String(sub).slice(0, 60)) + '</div></div>' +
      (opts.noFollow || isSelf || id == null ? '' :
        '<button type="button" class="btn small' + (followed ? '' : ' solid') + '" data-follow="' + attr(id) + '" data-followed="' + (followed ? '1' : '0') + '">' + (followed ? '已关注' : '关注') + '</button>') +
      '</div>';
  }
  function artistRowHTML(a) {
    var id = a.id != null ? a.id : a.artistId;
    var sub = a.alias && a.alias.length ? a.alias[0] : (a.albumSize ? a.albumSize + ' 张专辑' : '歌手');
    return '<div class="row" data-artist="' + attr(id == null ? '' : id) + '" style="cursor:pointer">' +
      avatarHTML(a.picUrl || a.img1v1Url, a.name, 42) +
      '<div class="row-main"><div class="row-t">' + esc(a.name || '歌手') + ' <span class="tag">歌手</span></div>' +
      '<div class="row-s">' + esc(String(sub)) + '</div></div></div>';
  }
  function isArtistLike(u) {
    return !!u && !u.nickname && !!(u.name || u.artistName) && !!(u.picUrl || u.img1v1Url);
  }
  function userRowOf(u) { return isArtistLike(u) ? artistRowHTML(u) : userRowHTML(u); }
  function bindEntityList(scope) {
    if (!scope) return;
    scope.onclick = function (e) {
      var fb = e.target.closest('[data-follow]');
      if (fb) {
        e.preventDefault();
        e.stopPropagation();
        toggleFollow(fb.getAttribute('data-follow'), fb.getAttribute('data-followed') !== '1', fb);
        return;
      }
      var u = e.target.closest('[data-user]');
      if (u && u.getAttribute('data-user')) { location.hash = '#/user/' + u.getAttribute('data-user'); return; }
      var a = e.target.closest('[data-artist]');
      if (a && a.getAttribute('data-artist')) { location.hash = '#/artist/' + a.getAttribute('data-artist'); }
    };
  }
  function toggleFollow(id, next, btn, onDone) {
    if (!id) return;
    if (!API.isLoggedIn()) { X.toast('请先登录后关注', 'err'); return; }
    if (!next) {
      XK.ask('取消关注', '确定不再关注该用户吗？', '取消关注').then(function (ok) {
        if (ok) doFollow(id, 0, btn, onDone);
      });
      return;
    }
    doFollow(id, 1, btn, onDone);
  }
  function doFollow(id, t, btn, onDone) {
    POST('/follow', { id: id, t: t }).then(function (body) {
      if (!bodyOk(body)) { X.toast((body && (body.msg || body.message)) || '操作失败', 'err'); return; }
      if (btn && alive(btn)) {
        btn.setAttribute('data-followed', t ? '1' : '0');
        btn.textContent = t ? '已关注' : '关注';
        btn.classList.toggle('solid', !t);
      }
      X.toast(t ? '已关注' : '已取消关注');
      if (typeof onDone === 'function') onDone(t);
    }).catch(function (e) { X.toast(XK.errText(e), 'err'); });
  }

  /* ---------- 列表数据辅助 ---------- */
  function extractList(body, keys) {
    if (!body) return [];
    var d = body.data != null ? body.data : body;
    if (Array.isArray(d)) return d;
    if (Array.isArray(body)) return body;
    var arr = XK.pickArray(body);
    if (arr && arr.length) return arr;
    if (d && typeof d === 'object') {
      var tries = (keys || []).concat(['list', 'items', 'records', 'users', 'userList', 'statusList', 'data']);
      for (var i = 0; i < tries.length; i++) {
        if (Array.isArray(d[tries[i]])) return d[tries[i]];
      }
    }
    return [];
  }
  function extractMixed(body) {
    var items = [], cursor = 0, more = false;
    var d = body && body.data;
    if (Array.isArray(d)) items = d;
    else if (d && typeof d === 'object') {
      items = d.records || d.userList || d.users || d.list || d.data || [];
      cursor = d.cursor != null ? d.cursor : 0;
      more = !!(d.more || d.hasNext || d.hasMore);
    }
    if (!items || !items.length) {
      if (Array.isArray(body && body.records)) items = body.records;
      else if (Array.isArray(body && body.users)) items = body.users;
      else if (Array.isArray(body && body.data)) items = body.data;
      else items = [];
      if (body && body.more != null) more = !!body.more;
      if (body && body.cursor != null) cursor = body.cursor;
    }
    return { items: items, cursor: cursor, more: more };
  }
  function validUsers(list) {
    return (list || []).filter(function (u) { return u && (u.userId != null || u.id != null || u.name); });
  }

  /* ---------- 评论渲染与交互 ---------- */
  function parseThread(tid) {
    if (!tid) return null;
    var m = /^([A-Z]+_[A-Z]+)_([0-9]+)_(.+)$/.exec(String(tid));
    if (!m) return null;
    var type = THREAD_MAP[m[1]];
    if (type == null) return null;
    return { type: type, id: m[3], threadId: String(tid) };
  }
  function commentHTML(c, ctx) {
    ctx = ctx || null;
    var u = c.user || {};
    var cid = c.commentId != null ? c.commentId : c.cid;
    var type = ctx && ctx.type != null ? String(ctx.type) : '';
    var rid = ctx && ctx.id != null ? String(ctx.id) : '';
    var thread = ctx && ctx.threadId ? String(ctx.threadId) : '';
    var replies = c.beReplied || [];
    var replyCount = (c.showFloorComment && c.showFloorComment.replyCount) || c.replyCount || (c.repliedMark ? 1 : 0);
    var quote = '';
    if (replies.length) {
      quote = replies.slice(0, 3).map(function (r) {
        return '<div style="margin-top:8px;padding:8px 10px;border-left:2px solid var(--line-strong);background:rgba(255,255,255,.03);border-radius:0 6px 6px 0;font-size:12px;line-height:1.8;color:var(--dim)">' +
          '<b style="color:var(--gold-2)">' + esc((r.user && r.user.nickname) || '用户') + '</b>：' + esc(r.content || '原文已删除') + '</div>';
      }).join('');
    }
    var foot;
    if (type !== '' && rid !== '') {
      foot = '<div class="cmt-foot">' +
        '<button type="button" data-act="like" data-liked="' + (c.liked ? '1' : '0') + '">' + (c.liked ? '已赞 ' : '赞 ') + (c.likedCount || 0) + '</button>' +
        (replyCount ? '<button type="button" data-act="floor">楼层回复 ' + replyCount + '</button>' : '') +
        '<button type="button" data-act="hug">抱一抱</button>' +
        '<button type="button" data-act="huglist">抱抱列表</button>' +
        '<span>' + esc(X.fmtDate(c.time) || '') + '</span></div>';
    } else {
      foot = '<div class="cmt-foot"><span>赞 ' + (c.likedCount || 0) + '</span>' +
        (replyCount ? '<span>回复 ' + replyCount + '</span>' : '') +
        '<span>' + esc(X.fmtDate(c.time) || '') + '</span></div>';
    }
    var mine = c.mine || (u.userId && String(u.userId) === selfUid());
    return '<div class="cmt" data-cmt="' + attr(cid == null ? '' : cid) + '" data-ctype="' + attr(type) + '" data-rid="' + attr(rid) + '" data-thread="' + attr(thread) + '" data-uid="' + attr(u.userId || '') + '">' +
      '<div class="cmt-head"><a href="#/user/' + attr(u.userId || 0) + '">' + avatarHTML(u.avatarUrl, u.nickname, 32) + '</a>' +
      '<span class="cmt-user">' + esc(u.nickname || '匿名用户') + '</span>' +
      (u.vipType ? '<span class="tag">VIP</span>' : '') +
      (mine ? '<span class="tag">我</span>' : '') +
      '<span class="cmt-time">' + esc(X.relTime(c.time) || X.fmtDate(c.time) || '') + '</span></div>' +
      '<div class="cmt-body">' + esc(c.content || '') + quote + '</div>' + foot + '</div>';
  }
  function commentsHTML(list, ctx) {
    if (!list || !list.length) return XK.empty('暂无评论');
    return list.map(function (c) { return commentHTML(c, ctx); }).join('');
  }
  function bindCommentActions(scope) {
    if (!scope) return;
    scope.onclick = function (e) {
      var btn = e.target.closest('[data-act]');
      if (!btn) return;
      var cmt = btn.closest('.cmt');
      if (!cmt) return;
      var ctx = {
        cid: cmt.getAttribute('data-cmt'),
        type: cmt.getAttribute('data-ctype'),
        id: cmt.getAttribute('data-rid'),
        threadId: cmt.getAttribute('data-thread'),
        uid: cmt.getAttribute('data-uid')
      };
      var act = btn.getAttribute('data-act');
      if (act === 'like') likeComment(ctx, btn);
      else if (act === 'floor') showFloor(ctx);
      else if (act === 'hug') hugComment(ctx);
      else if (act === 'huglist') showHugList(ctx);
    };
  }
  function likeComment(ctx, btn) {
    if (!API.isLoggedIn()) { X.toast('请先登录后点赞', 'err'); return; }
    var liked = btn.getAttribute('data-liked') === '1';
    var params = { type: ctx.type, id: ctx.id, cid: ctx.cid, t: liked ? 0 : 1 };
    if (ctx.threadId) params.threadId = ctx.threadId;
    btn.disabled = true;
    POST('/comment/like', params).then(function (body) {
      btn.disabled = false;
      if (!bodyOk(body)) { X.toast((body && body.msg) || '点赞失败', 'err'); return; }
      var n = parseInt(String(btn.textContent || '').replace(/[^0-9]+/g, ''), 10) || 0;
      btn.setAttribute('data-liked', liked ? '0' : '1');
      btn.textContent = (liked ? '赞 ' : '已赞 ') + (liked ? Math.max(0, n - 1) : n + 1);
      X.toast(liked ? '已取消点赞' : '已点赞');
    }).catch(function (e) {
      btn.disabled = false;
      X.toast(XK.errText(e), 'err');
    });
  }
  function showFloor(ctx) {
    var box = showModal('楼层回复', '<div id="floorBody">' + XK.loading('正在读取楼层回复…') + '</div>');
    var rid = ctx.id;
    if (ctx.type === '6' && ctx.threadId) rid = String(ctx.threadId).replace(/^A_EV_2_/, '');
    GET('/comment/floor', { id: rid, type: ctx.type, parentCommentId: ctx.cid, limit: 20 }).then(function (body) {
      var box2 = box.querySelector('#floorBody');
      if (!box2) return;
      var data = (body && body.data) || body || {};
      var list = data.comments || (body && body.comments) || [];
      if (!list.length) { box2.innerHTML = XK.empty('暂无楼层回复'); return; }
      box2.innerHTML = '<div style="max-height:60vh;overflow:auto">' + list.map(function (c) { return commentHTML(c, ctx); }).join('') + '</div>';
      bindCommentActions(box2);
    }).catch(function (e) {
      var box2 = box.querySelector('#floorBody');
      if (box2) box2.innerHTML = errHTML(e);
    });
  }
  function hugComment(ctx) {
    if (!API.isLoggedIn()) { X.toast('请先登录后使用抱一抱', 'err'); return; }
    POST('/hug/comment', { uid: ctx.uid, cid: ctx.cid, sid: ctx.id, type: ctx.type }).then(function (body) {
      if (!bodyOk(body)) { X.toast((body && (body.msg || body.message)) || '抱一抱失败', 'err'); return; }
      X.toast('已抱一抱');
    }).catch(function (e) { X.toast(XK.errText(e), 'err'); });
  }
  function showHugList(ctx) {
    var box = showModal('抱一抱列表', '<div id="hugBody">' + XK.loading('正在读取…') + '</div>');
    GET('/comment/hug/list', { uid: ctx.uid, cid: ctx.cid, sid: ctx.id, type: ctx.type || 0, page: 1, pageSize: 30 }).then(function (body) {
      var box2 = box.querySelector('#hugBody');
      if (!box2) return;
      var data = (body && body.data) || body || {};
      var list = data.hugComments || data.comments || data.list || [];
      var total = data.hugTotalCounts || data.total || list.length;
      if (!list.length) { box2.innerHTML = XK.empty('还没有人抱一抱这条评论'); return; }
      box2.innerHTML = '<div class="hint" style="margin-bottom:10px">共 ' + esc(String(total)) + ' 次抱一抱</div>' +
        '<div class="rows">' + list.map(function (u) {
          var user = u.user || u;
          return '<div class="row"><a href="#/user/' + attr(user.userId || 0) + '">' + avatarHTML(user.avatarUrl, user.nickname, 36) + '</a>' +
            '<div class="row-main"><div class="row-t">' + esc(user.nickname || '用户') + '</div>' +
            '<div class="row-s">' + esc(u.content || u.msg || '') + '</div></div></div>';
        }).join('') + '</div>';
    }).catch(function (e) {
      var box2 = box.querySelector('#hugBody');
      if (box2) box2.innerHTML = errHTML(e);
    });
  }
  function addComment(ctx, after) {
    if (!API.isLoggedIn()) { X.toast('请先登录后发表评论', 'err'); return; }
    XK.formModal({
      title: '发表评论',
      desc: '资源类型 ' + (TYPE_NAME[ctx.type] || ctx.type) + ' · ID ' + ctx.id,
      fields: [{ key: 'content', label: '评论内容', type: 'textarea', rows: 4, required: true, placeholder: '说点什么…' }],
      okText: '发表'
    }).then(function (v) {
      if (!v) return;
      var params = { t: 1, type: ctx.type, id: ctx.id, content: v.content };
      if (ctx.threadId) params.threadId = ctx.threadId;
      POST('/comment', params).then(function (body) {
        if (!bodyOk(body)) { X.toast((body && (body.msg || body.message)) || '评论失败', 'err'); return; }
        X.toast('评论已发表');
        if (typeof after === 'function') after();
      }).catch(function (e) { X.toast(XK.errText(e), 'err'); });
    });
  }

  /* ---------- 动态渲染与交互 ---------- */
  function eventJSON(ev) {
    var j = ev && ev.json;
    if (typeof j === 'string') { try { j = JSON.parse(j); } catch (e) { j = {}; } }
    return j && typeof j === 'object' ? j : {};
  }
  function eventTimeOf(ev) {
    return ev.eventTime || ev.showTime || ev.pubTime || (ev.info && ev.info.eventTime) || 0;
  }
  function eventContentOf(ev) {
    var j = eventJSON(ev);
    return j.msg || j.title || j.content || ev.rcmdText || '';
  }
  function eventShare(ev) {
    var j = eventJSON(ev);
    if (j.song && j.song.id) return { kind: 'song', data: j.song };
    if (j.playlist && j.playlist.id) return { kind: 'playlist', data: j.playlist };
    if (j.album && j.album.id) return { kind: 'album', data: j.album };
    if (j.mv && j.mv.id) return { kind: 'mv', data: j.mv };
    return null;
  }
  function eventSongObj(s) {
    if (!s || !s.id) return null;
    return {
      id: s.id,
      name: s.name || '未知歌曲',
      ar: (s.artists || s.ar || []).map(function (a) { return { id: a.id, name: a.name }; }),
      al: s.album || s.al || {},
      dt: s.duration || s.dt || 0
    };
  }
  function eventPicsHTML(pics) {
    var list = (pics || []).slice(0, 9);
    if (!list.length) return '';
    return '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-top:10px;max-width:560px">' + list.map(function (p) {
      var url = p.originUrl || p.squareUrl || p.url || '';
      var thumb = p.squareUrl || p.originUrl || p.url || '';
      if (!url) return '';
      return '<a href="' + attr(url) + '" target="_blank" rel="noreferrer" style="display:block;border-radius:8px;overflow:hidden;background:rgba(255,255,255,.04)">' +
        '<img src="' + attr(X.picUrl(thumb, 360)) + '" alt="" loading="lazy" referrerpolicy="no-referrer" style="width:100%;aspect-ratio:1/1;object-fit:cover;display:block">' +
        (p.videoId ? '<span class="tag" style="position:absolute;margin:-28px 0 0 8px">视频</span>' : '') + '</a>';
    }).join('') + '</div>';
  }
  function eventShareHTML(ev, state) {
    var share = eventShare(ev);
    if (!share) return '';
    var cell = 'style="cursor:pointer;padding:8px;border:1px solid var(--line);border-radius:10px;margin-top:10px"';
    if (share.kind === 'song') {
      var song = eventSongObj(share.data);
      if (!song) return '';
      var sidx = state.songs.length;
      state.songs.push(song);
      var artists = song.ar.map(function (a) { return a.name; }).join(' / ');
      return '<div class="row" data-evsong="' + sidx + '" ' + cell + '>' +
        X.cover((song.al && (song.al.picUrl || song.al.blurPicUrl)) || '', { size: 80, title: song.name }) +
        '<div class="row-main"><div class="row-t">' + esc(song.name) + ' <span class="tag">分享单曲</span></div>' +
        '<div class="row-s">' + esc(artists || '未知歌手') + (song.al && song.al.name ? ' · ' + esc(song.al.name) : '') + '</div></div>' +
        '<span class="icon-btn sm"><svg class="ico"><use href="#i-play"></use></svg></span></div>';
    }
    if (share.kind === 'playlist') {
      return '<a class="row" href="#/playlist/' + attr(share.data.id) + '" ' + cell + '>' +
        X.cover(share.data.coverImgUrl || share.data.picUrl, { size: 80, title: share.data.name }) +
        '<div class="row-main"><div class="row-t">' + esc(share.data.name || '歌单') + ' <span class="tag">分享歌单</span></div>' +
        '<div class="row-s">' + esc((share.data.creator && share.data.creator.nickname) || '') + '</div></div></a>';
    }
    if (share.kind === 'album') {
      return '<a class="row" href="#/album/' + attr(share.data.id) + '" ' + cell + '>' +
        X.cover(share.data.picUrl || share.data.blurPicUrl, { size: 80, title: share.data.name }) +
        '<div class="row-main"><div class="row-t">' + esc(share.data.name || '专辑') + ' <span class="tag">分享专辑</span></div>' +
        '<div class="row-s">' + esc((share.data.artist && share.data.artist.name) || '') + '</div></div></a>';
    }
    return '<a class="row" href="javascript:void(0)" data-mv="' + attr(share.data.id) + '" ' + cell + '>' +
      X.cover(share.data.cover || share.data.picUrl, { size: 80, title: share.data.name }) +
      '<div class="row-main"><div class="row-t">' + esc(share.data.name || 'MV') + ' <span class="tag">分享 MV</span></div>' +
      '<div class="row-s">' + esc(share.data.artistName || '') + '</div></div></a>';
  }
  function eventCardHTML(ev, state, opts) {
    opts = opts || {};
    var u = ev.user || {};
    var idx = state.events.length;
    state.events.push(ev);
    var content = eventContentOf(ev);
    var pics = eventPicsHTML(ev.pics);
    var c = {
      comment: (ev.info && ev.info.commentCount) || (ev.commentInfo && ev.commentInfo.commentCount) || (ev.commentThread && ev.commentThread.commentCount) || 0,
      forward: ev.forwardCount || (ev.info && ev.info.shareCount) || 0,
      like: (ev.info && ev.info.likedCount) || ev.likeCount || 0
    };
    var own = u.userId != null && String(u.userId) === selfUid();
    var time = eventTimeOf(ev);
    var threadId = ev.threadId || (ev.info && (ev.info.threadId || (ev.info.commentThread && ev.info.commentThread.id))) || '';
    var cmtHref = '#/comments?type=6&id=' + encodeURIComponent(ev.id || '') + (threadId ? '&threadId=' + encodeURIComponent(threadId) : '');
    return '<div class="cmt" data-evi="' + idx + '">' +
      '<div class="cmt-head"><a href="#/user/' + attr(u.userId || 0) + '">' + avatarHTML(u.avatarUrl, u.nickname, 38) + '</a>' +
      '<span class="cmt-user">' + esc(u.nickname || '用户') + '</span>' +
      (ev.typeDesc ? '<span class="tag">' + esc(String(ev.typeDesc).slice(0, 8)) + '</span>' : '') +
      '<span class="cmt-time">' + esc(X.relTime(time) || X.fmtDate(time) || '') + '</span></div>' +
      (content ? '<div class="cmt-body">' + esc(String(content)) + '</div>' : '') +
      eventShareHTML(ev, state) +
      pics +
      '<div class="cmt-foot" style="align-items:center;flex-wrap:wrap">' +
      '<span>评论 ' + esc(X.fmtCount(c.comment)) + '</span>' +
      '<span>转发 ' + esc(X.fmtCount(c.forward)) + '</span>' +
      '<span>赞 ' + esc(X.fmtCount(c.like)) + '</span>' +
      '<a class="btn small" href="' + attr(cmtHref) + '" style="padding:2px 10px">评论</a>' +
      '<button type="button" class="btn small" data-evfw="' + idx + '" style="padding:2px 10px">转发</button>' +
      (own ? '<button type="button" class="btn small" data-evdel="' + idx + '" style="padding:2px 10px">删除</button>' : '') +
      '</div></div>';
  }
  function bindEventList(scope, state, opts) {
    if (!scope) return;
    opts = opts || {};
    scope.onclick = function (e) {
      var songEl = e.target.closest('[data-evsong]');
      if (songEl) {
        e.preventDefault();
        var song = state.songs[+songEl.getAttribute('data-evsong')];
        if (song && window.Player) Player.playList([song], 0);
        return;
      }
      var fw = e.target.closest('[data-evfw]');
      if (fw) {
        e.preventDefault();
        var ev1 = state.events[+fw.getAttribute('data-evfw')];
        if (ev1) forwardEvent(ev1, opts.onChanged);
        return;
      }
      var del = e.target.closest('[data-evdel]');
      if (del) {
        e.preventDefault();
        var ev2 = state.events[+del.getAttribute('data-evdel')];
        if (ev2) deleteEvent(ev2, opts.onChanged);
      }
    };
  }
  function forwardEvent(ev, onChanged) {
    if (!API.isLoggedIn()) { X.toast('请先登录后转发', 'err'); return; }
    XK.formModal({
      title: '转发动态',
      desc: '转发内容会显示在你的动态里',
      fields: [{ key: 'forwards', label: '转发内容', type: 'textarea', rows: 3, required: true, placeholder: '说点什么…' }],
      okText: '转发'
    }).then(function (v) {
      if (!v) return;
      POST('/event/forward', {
        evId: ev.id,
        uid: (ev.user && ev.user.userId) || '',
        forwards: v.forwards
      }).then(function (body) {
        if (!bodyOk(body)) { X.toast((body && (body.msg || body.message)) || '转发失败', 'err'); return; }
        X.toast('已转发');
        if (typeof onChanged === 'function') onChanged();
      }).catch(function (e) { X.toast(XK.errText(e), 'err'); });
    });
  }
  function deleteEvent(ev, onChanged) {
    if (!API.isLoggedIn()) { X.toast('请先登录后操作', 'err'); return; }
    XK.ask('删除动态', '确定删除这条动态吗？删除后不可恢复。', '删除').then(function (ok) {
      if (!ok) return;
      POST('/event/del', { evId: ev.id }).then(function (body) {
        if (!bodyOk(body)) { X.toast((body && (body.msg || body.message)) || '删除失败', 'err'); return; }
        X.toast('已删除');
        if (typeof onChanged === 'function') onChanged();
      }).catch(function (e) { X.toast(XK.errText(e), 'err'); });
    });
  }
  function topicCardHTML(t) {
    var id = t.actId != null ? t.actId : (t.id != null ? t.id : t.topicId);
    var title = t.title || t.name || '话题';
    var cover = t.sharePicUrl || t.coverUrl || t.iconUrl || t.picUrl || t.imgUrl;
    var text = t.text;
    if (Array.isArray(text)) text = text[0];
    var sub = [];
    if (t.participateCount) sub.push(X.fmtCount(t.participateCount) + ' 人参与');
    if (t.memberCount) sub.push(X.fmtCount(t.memberCount) + ' 成员');
    if (t.readCnt) sub.push('阅读 ' + X.fmtCount(t.readCnt));
    if (!sub.length && text) sub.push(String(text).slice(0, 30));
    return '<a class="card" href="#/topic/' + attr(id == null ? '' : id) + '">' +
      X.cover(cover, { size: 300, title: title }) +
      '<div class="card-title">' + esc(title) + '</div>' +
      '<div class="card-sub">' + esc(sub.join(' · ')) + '</div></a>';
  }

  /* ---------- 社交中心 ---------- */
  views.social = async function (el, q) {
    if (XK.withLogin(el, '社交中心需要登录后查看关注、粉丝、等级与徽章概览')) return;
    var uid = selfUid();
    el.innerHTML = pageHead('社交中心', 'SOCIAL', '登录后的社交概览与各功能入口。') + XK.loading('正在整理社交数据…');
    var res = await Promise.all([
      tryGet('/user/detail/new', { uid: uid }, null),
      tryGet('/user/subcount', {}, null),
      tryGet('/user/level', {}, null),
      tryGet('/user/medal', { uid: uid }, null)
    ]);
    if (!alive(el)) return;
    var dn = res[0] || {};
    var profile = dn.profile || (dn.data && dn.data.profile) || {};
    var sub = res[1] || {};
    var lvlRaw = res[2] || {};
    var lvl = lvlRaw && lvlRaw.data && typeof lvlRaw.data === 'object' ? lvlRaw.data : lvlRaw;
    var medal = (res[3] && (res[3].data || res[3])) || {};
    var levelName = lvl && lvl.level != null ? 'Lv.' + lvl.level : (profile.level != null ? 'Lv.' + profile.level : 'Lv.-');
    var headHTML = '<div class="detail-head" style="padding-top:0">' +
      '<div class="detail-cover" style="width:120px"><div class="artist-cover">' + X.cover(profile.avatarUrl, { size: 300, title: profile.nickname || '我' }) + '</div></div>' +
      '<div class="detail-main"><div class="detail-kicker">SOCIAL CENTER</div>' +
      '<h1 class="detail-title" style="font-size:26px">' + esc(profile.nickname || '我的社交') + '</h1>' +
      '<div class="detail-meta"><span>' + esc(levelName) + '</span>' +
      '<span>关注 ' + esc(X.fmtCount(profile.follows || 0)) + '</span>' +
      '<span>粉丝 ' + esc(X.fmtCount(profile.followeds || 0)) + '</span>' +
      (profile.signature ? '<span>' + esc(profile.signature) + '</span>' : '') + '</div>' +
      '<div class="detail-actions"><a class="btn" href="#/user-full/' + attr(uid) + '">完整主页</a>' +
      '<a class="btn" href="#/dm">私信中心</a>' +
      '<a class="btn" href="#/relationship/mixed">关注混合</a></div>' +
      '<p class="hint">概览数据来自 /user/subcount、/user/level、/user/medal 等接口。</p></div></div>';
    var statsHTML = statGrid([
      [sub.createdPlaylistCount != null ? sub.createdPlaylistCount : 0, '创建歌单'],
      [sub.subPlaylistCount != null ? sub.subPlaylistCount : 0, '收藏歌单'],
      [sub.mvCount != null ? sub.mvCount : 0, '收藏 MV'],
      [sub.artistCount != null ? sub.artistCount : 0, '关注歌手'],
      [sub.djRadioCount != null ? sub.djRadioCount : 0, '收藏电台'],
      [sub.programCount != null ? sub.programCount : 0, '收藏节目'],
      [medal.medalNum != null ? medal.medalNum : 0, '获得徽章'],
      [levelName, '当前等级']
    ]);
    var levelHTML;
    if (lvl && (lvl.level != null || lvl.listenSongs != null || lvl.nowLoginDays != null)) {
      levelHTML = statGrid([
        [lvl.level != null ? lvl.level : '-', '当前等级'],
        [lvl.listenSongs != null ? X.fmtCount(lvl.listenSongs) : '-', '累计听歌'],
        [lvl.nowLoginDays != null ? lvl.nowLoginDays : (lvl.loginDays != null ? lvl.loginDays : '-'), '当前登录天数'],
        [lvl.nextLoginDays != null ? lvl.nextLoginDays : '-', '升级需登录天数'],
        [lvl.nextListenSongs != null ? X.fmtCount(lvl.nextListenSongs) : '-', '升级需听歌数']
      ]);
    } else {
      levelHTML = XK.empty('等级信息暂不可用（/user/level 需要登录）');
    }
    var medals = (medal.obtainMedals || []).slice(0, 12);
    var medalHTML = medals.length ? '<div class="stat-grid">' + medals.map(medalCard).join('') + '</div>' : XK.empty('暂时没有获得徽章');
    var entries = [
      ['i-user', '我的关注', '查看你关注的人，可直接取消关注', '#/relationship/follows'],
      ['i-user', '我的粉丝', '查看关注你的人，可直接回关', '#/relationship/fans'],
      ['i-user', '互关检测', '判断与某用户是否互相关注', '#/relationship/mutual'],
      ['i-user', '关注混合', '关注的用户与歌手混合列表', '#/relationship/mixed'],
      ['i-chat', '社区动态', '好友动态、热门话题与收藏专栏', '#/events'],
      ['i-chat', '私信中心', '最近联系人与私信会话', '#/dm'],
      ['i-chat', '我的评论', '查看自己发表过的评论', '#/user-comments'],
      ['i-user', '社交状态', '查看与编辑社交状态', '#/social-status'],
      ['i-user', '我的主页', '资料、徽章、歌单与动态全量版', '#/user-full/' + uid]
    ];
    el.innerHTML = pageHead('社交中心', 'SOCIAL') + headHTML +
      XK.sec('数据概览', 'OVERVIEW', statsHTML) +
      XK.sec('等级进度', 'LEVEL', levelHTML) +
      XK.sec('徽章墙', 'MEDALS', medalHTML) +
      XK.sec('功能入口', 'ENTRIES', '<div class="feature-grid">' + entries.map(function (it) {
        return entryCard(it[0], it[1], it[2], it[3]);
      }).join('') + '</div>');
  };

  /* ---------- 社交关系（关注 / 粉丝 / 互关 / 关注混合） ---------- */
  views.relationship = async function (el, q) {
    var type = String((q && q.type) || 'follows');
    if (!REL_LABEL[type]) type = 'follows';
    var uid = String((q && q.uid) || selfUid() || '');
    var state = { type: type, uid: uid, offset: 0, cursor: 0, scene: 0, more: false, loading: false, items: [], headLoaded: false };
    el.innerHTML = pageHead('社交关系', 'RELATIONSHIP', '关注、粉丝、互关检测与关注混合列表；点击行进入用户主页，可在此直接关注 / 取消关注。') +
      tabBar([['follows', '关注'], ['fans', '粉丝'], ['mutual', '互关'], ['mixed', '关注混合']], type) +
      '<div class="run-toolbar">' +
      '<span class="hint">用户 ID</span>' +
      '<input class="input" id="relUid" style="width:190px" value="' + attr(uid) + '" placeholder="留空表示当前账号">' +
      '<button type="button" class="btn small solid" id="relView">查看</button>' +
      '<button type="button" class="btn small" id="relMe">我的</button>' +
      '<select class="input" id="relScene" style="width:140px;' + (type === 'mixed' ? '' : 'display:none') + '">' +
      '<option value="0">全部关注</option><option value="1">关注的歌手</option><option value="2">关注的用户</option></select>' +
      '<span class="hint" id="relState" style="margin-left:auto"></span></div>' +
      '<div id="relHead" class="hint" style="margin:4px 0 10px"></div>' +
      '<div id="relBody"></div><div id="relMore"></div>';
    var bodyEl = el.querySelector('#relBody');
    var moreEl = el.querySelector('#relMore');
    var stateEl = el.querySelector('#relState');
    var headEl = el.querySelector('#relHead');
    var uidInput = el.querySelector('#relUid');
    var sceneSel = el.querySelector('#relScene');

    bindTabBar(el, function (t) {
      var u = uidInput.value.trim();
      location.hash = '#/relationship/' + t + (u ? '?uid=' + encodeURIComponent(u) : '');
    });
    el.querySelector('#relView').onclick = function () {
      var u = uidInput.value.trim();
      if (!u) { X.toast('请填写用户 ID', 'err'); return; }
      location.hash = '#/relationship/' + state.type + '?uid=' + encodeURIComponent(u);
    };
    el.querySelector('#relMe').onclick = function () {
      if (!API.isLoggedIn()) { X.toast('请先登录', 'err'); return; }
      location.hash = '#/relationship/' + state.type;
    };
    sceneSel.onchange = function () {
      state.scene = Number(sceneSel.value) || 0;
      load(true);
    };

    function relEmpty() { return '暂无' + (REL_LABEL[state.type] || '数据'); }
    function paint() {
      if (!state.items.length) {
        bodyEl.innerHTML = XK.empty(relEmpty());
        moreEl.innerHTML = '';
        return;
      }
      bodyEl.innerHTML = '<div class="rows">' + state.items.map(userRowOf).join('') + '</div>';
      bindEntityList(bodyEl);
      moreEl.innerHTML = moreBar(state.more);
      bindMore(moreEl, function () { return load(false); });
    }
    function load(reset) {
      if (state.loading) return Promise.resolve();
      if (!state.uid) {
        bodyEl.innerHTML = XK.needLogin('未登录。请在上方填入要查看的用户 ID，或登录后查看自己的社交关系。');
        return Promise.resolve();
      }
      if (reset) {
        state.offset = 0;
        state.cursor = 0;
        state.more = false;
        state.items = [];
        bodyEl.innerHTML = XK.loading('正在读取列表…');
        moreEl.innerHTML = '';
      }
      state.loading = true;
      stateEl.textContent = '加载中…';
      var req;
      if (state.type === 'follows') req = GET('/user/follows', { uid: state.uid, limit: 30, offset: state.offset });
      else if (state.type === 'fans') req = GET('/user/followeds', { uid: state.uid, limit: 30, offset: state.offset });
      else if (state.type === 'mixed') req = GET('/user/follow/mixed', { size: 30, cursor: state.cursor, scene: state.scene });
      else return Promise.resolve();
      return req.then(function (body) {
        if (!alive(el)) return;
        if (!bodyOk(body)) {
          stateEl.textContent = '';
          var m = (body && (body.msg || body.message)) || '';
          var needLoginNow = loginBody(body) || /login|登录/i.test(String(m));
          if (reset) bodyEl.innerHTML = needLoginNow ? XK.needLogin('关注混合列表需要登录后查看') : errHTML({ code: body && body.code, message: m || '接口返回异常' });
          return;
        }
        var items = [], more = false;
        if (state.type === 'follows') { items = body.follow || body.follows || []; more = !!body.more; }
        else if (state.type === 'fans') { items = body.followeds || body.follow || []; more = !!body.more; }
        else {
          var ex = extractMixed(body);
          items = ex.items;
          more = ex.more;
          var prevCursor = state.cursor;
          state.cursor = ex.cursor != null ? ex.cursor : prevCursor;
          if (more && state.cursor === prevCursor && !items.length) more = false;
        }
        items = validUsers(items);
        state.items = state.items.concat(items);
        state.more = more;
        if (state.type !== 'mixed') state.offset = state.items.length;
        state.loading = false;
        stateEl.textContent = items.length ? '本次加载 ' + items.length + ' 条' : '没有更多了';
        paint();
      }).catch(function (e) {
        state.loading = false;
        if (!alive(el)) return;
        stateEl.textContent = '';
        if (reset) bodyEl.innerHTML = (XK.isLoginError(e) ? XK.needLogin('该列表需要登录后查看') : errHTML(e));
        else X.toast(XK.errText(e), 'err');
      });
    }
    function loadHead() {
      if (state.type === 'mutual' || state.headLoaded || !state.uid) return;
      state.headLoaded = true;
      GET('/user/detail', { uid: state.uid }).then(function (body) {
        if (!alive(el)) return;
        var p = (body && (body.profile || (body.data && body.data.profile))) || {};
        if (p.nickname) {
          headEl.innerHTML = '正在查看 <b style="color:var(--gold-2)">' + esc(p.nickname) + '</b>（ID ' + esc(state.uid) + '）的' +
            esc(REL_LABEL[state.type] || '列表') + (p.follows != null ? ' · 关注 ' + esc(p.follows) : '') + (p.followeds != null ? ' · 粉丝 ' + esc(p.followeds) : '');
        }
      }).catch(function () {});
    }
    function renderMutual() {
      stateEl.textContent = '';
      headEl.innerHTML = '互关检测使用 /user/mutualfollow/get，返回当前账号与目标用户是否互相关注。';
      moreEl.innerHTML = '';
      bodyEl.innerHTML = '<div class="stat-card" style="padding:18px">' +
        '<p class="hint" style="line-height:2;margin-bottom:10px">/user/mutualfollow/get 用于判断<b>当前登录账号</b>与指定用户是否互相关注（返回布尔值）。</p>' +
        '<div class="mini-actions">' +
        '<input class="input" id="mfUid" style="width:200px" placeholder="要检测的用户 ID" value="' + attr(state.uid) + '">' +
        '<button type="button" class="btn solid small" id="mfCheck">检测互关</button>' +
        '<button type="button" class="btn small" id="mfFollows">TA 的关注</button>' +
        '<button type="button" class="btn small" id="mfFans">TA 的粉丝</button>' +
        '</div><div id="mfOut" style="margin-top:14px"></div></div>';
      function target() {
        var v = bodyEl.querySelector('#mfUid').value.trim();
        if (!v) { X.toast('请填写用户 ID', 'err'); return ''; }
        return v;
      }
      bodyEl.querySelector('#mfCheck').onclick = function () {
        var t = target();
        if (!t) return;
        if (!API.isLoggedIn()) { bodyEl.querySelector('#mfOut').innerHTML = XK.needLogin('互关检测需要登录'); return; }
        var out = bodyEl.querySelector('#mfOut');
        out.innerHTML = XK.loading('正在检测…');
        GET('/user/mutualfollow/get', { uid: t }).then(function (body) {
          if (!alive(el)) return;
          var val = body && body.data;
          var yes = val === true || val === 'true' || (val && val.mutual === true);
          out.innerHTML = '<div class="stat-card" style="padding:14px"><div class="row-t">' +
            (yes ? '与用户 ' + esc(t) + ' 已互相关注' : '与用户 ' + esc(t) + ' 尚未互相关注') +
            '</div><div class="row-s">接口返回：' + esc(String(val)) + '</div></div>';
        }).catch(function (e) {
          if (alive(el)) out.innerHTML = errHTML(e);
        });
      };
      bodyEl.querySelector('#mfFollows').onclick = function () {
        var t = target();
        if (t) location.hash = '#/relationship/follows?uid=' + encodeURIComponent(t);
      };
      bodyEl.querySelector('#mfFans').onclick = function () {
        var t = target();
        if (t) location.hash = '#/relationship/fans?uid=' + encodeURIComponent(t);
      };
    }
    if (state.type === 'mutual') {
      if (!state.uid) {
        headEl.innerHTML = '';
        bodyEl.innerHTML = XK.empty('请先在上方填写要检测的用户 ID，或先登录账号。', '<div style="margin-top:14px"><a class="btn small" href="#/login">前往登录</a></div>');
      } else {
        renderMutual();
      }
    } else {
      loadHead();
      load(true);
    }
  };

  /* ---------- 社区动态 ---------- */
  views.events = async function (el) {
    var state = { tab: 'feed', feed: { events: [], lasttime: -1, more: false, loaded: false }, topics: null, sub: null };
    var renderState = null;
    el.innerHTML = pageHead('社区动态', 'EVENTS', '好友动态、热门话题与收藏专栏；可转发动态、删除自己的动态。') +
      tabBar([['feed', '动态流'], ['topics', '热门话题'], ['sub', '收藏专栏']], 'feed') +
      '<div id="evBody"></div>';
    var bodyEl = el.querySelector('#evBody');
    var listEl = null;
    var moreEl = null;

    function paint() {
      if (state.tab === 'feed') paintFeed();
      else if (state.tab === 'topics') paintTopics();
      else paintSub();
    }
    function paintFeed() {
      if (!API.isLoggedIn()) {
        bodyEl.innerHTML = XK.needLogin('登录后可以查看好友动态、转发与删除自己的动态。热门话题与收藏专栏无需登录。');
        return;
      }
      bodyEl.innerHTML = '<div id="evList"></div><div id="evMore"></div>';
      listEl = bodyEl.querySelector('#evList');
      moreEl = bodyEl.querySelector('#evMore');
      if (!state.feed.loaded) {
        listEl.innerHTML = XK.loading('正在获取好友动态…');
        loadFeed(true);
        return;
      }
      renderFeed();
    }
    function renderFeed() {
      renderState = { events: [], songs: [] };
      var html = state.feed.events.map(function (ev) { return eventCardHTML(ev, renderState); }).join('');
      listEl.innerHTML = html || XK.empty('暂时没有好友动态');
      bindEventList(listEl, renderState, { onChanged: function () { state.feed.loaded = false; paintFeed(); } });
      moreEl.innerHTML = moreBar(state.feed.more);
      bindMore(moreEl, function () { return loadFeed(false); });
    }
    function loadFeed(reset) {
      if (reset) { state.feed.events = []; state.feed.lasttime = -1; state.feed.more = false; state.feed.loaded = false; }
      return GET('/event', { pagesize: 20, lasttime: state.feed.lasttime }).then(function (body) {
        if (!alive(el)) return;
        if (!bodyOk(body)) {
          if (listEl) listEl.innerHTML = loginBody(body) ? XK.needLogin('动态流需要登录后查看') : XK.empty((body && (body.msg || body.message)) || '动态加载失败');
          if (moreEl) moreEl.innerHTML = '';
          return;
        }
        var list = body.event || body.events || [];
        state.feed.events = state.feed.events.concat(list);
        state.feed.more = !!body.more;
        state.feed.loaded = true;
        if (list.length) {
          var last = list[list.length - 1];
          state.feed.lasttime = body.lasttime != null ? body.lasttime : (last.eventTime || last.id || -1);
        }
        renderFeed();
      }).catch(function (e) {
        if (!alive(el)) return;
        state.feed.loaded = true;
        if (listEl) listEl.innerHTML = XK.isLoginError(e) ? XK.needLogin('动态流需要登录后查看') : errHTML(e);
        if (moreEl) moreEl.innerHTML = '';
      });
    }
    function paintTopics() {
      if (state.topics === null) {
        bodyEl.innerHTML = XK.loading('正在获取热门话题…');
        GET('/hot/topic', { limit: 30, offset: 0 }).then(function (body) {
          if (!alive(el) || state.tab !== 'topics') return;
          state.topics = bodyOk(body) ? (body.hot || body.data || []) : [];
          paintTopics();
        }).catch(function (e) {
          if (!alive(el)) return;
          state.topics = [];
          bodyEl.innerHTML = errHTML(e);
        });
        return;
      }
      bodyEl.innerHTML = state.topics.length
        ? '<div class="grid playlists">' + state.topics.map(topicCardHTML).join('') + '</div>'
        : XK.empty('暂无热门话题');
    }
    function paintSub() {
      if (state.sub === null) {
        bodyEl.innerHTML = XK.loading('正在获取收藏的专栏…');
        GET('/topic/sublist', { limit: 50, offset: 0 }).then(function (body) {
          if (!alive(el) || state.tab !== 'sub') return;
          state.sub = bodyOk(body) ? (body.data || []) : [];
          paintSub();
        }).catch(function (e) {
          if (!alive(el)) return;
          state.sub = [];
          bodyEl.innerHTML = errHTML(e);
        });
        return;
      }
      bodyEl.innerHTML = state.sub.length
        ? '<div class="grid playlists">' + state.sub.map(topicCardHTML).join('') + '</div>'
        : XK.empty('尚未收藏专栏，可在话题页收藏');
    }
    bindTabBar(el, function (t) {
      if (state.tab === t) return;
      state.tab = t;
      paint();
    });
    paint();
  };

  /* ---------- 私信中心 ---------- */
  function entryUser(x) {
    var u = (x && (x.user || x.fromUser || x.lastSender || x.recentContact)) || x || {};
    return {
      userId: u.userId || u.id || (x && (x.userId || x.fromUserId || x.friendId || x.uid)) || '',
      nickname: u.nickname || (x && x.nickname) || '用户',
      avatarUrl: u.avatarUrl || (x && x.avatarUrl) || ''
    };
  }
  function entryText(x) {
    if (!x) return '';
    var keys = ['lastMessage', 'lastMsg', 'msg', 'content', 'message', 'lastMessageContent'];
    for (var i = 0; i < keys.length; i++) {
      var v = x[keys[i]];
      if (v == null || v === '') continue;
      if (typeof v === 'object') return v.msg || v.content || v.text || '';
      return String(v);
    }
    return '';
  }
  function entryTime(x) {
    return (x && (x.time || x.lastTime || x.updateTime || x.lastMsgTime)) || 0;
  }
  function dmRowHTML(x) {
    var u = entryUser(x);
    var text = entryText(x);
    var t = entryTime(x);
    return '<div class="row" data-dm="' + attr(u.userId || '') + '" style="cursor:pointer">' +
      avatarHTML(u.avatarUrl, u.nickname, 44) +
      '<div class="row-main"><div class="row-t">' + esc(u.nickname) + '</div>' +
      '<div class="row-s">' + esc(String(text || '暂无消息').slice(0, 80)) + '</div></div>' +
      (t ? '<span class="row-dur">' + esc(X.relTime(t) || X.fmtDate(t)) + '</span>' : '') +
      '<svg class="ico" style="width:14px;height:14px;opacity:.45;flex:none"><use href="#i-chevron"></use></svg></div>';
  }
  function bindDmRows(scope) {
    scope.onclick = function (e) {
      var row = e.target.closest('[data-dm]');
      if (!row || !row.getAttribute('data-dm')) return;
      location.hash = '#/dm/' + encodeURIComponent(row.getAttribute('data-dm'));
    };
  }

  views.dm = async function (el) {
    if (XK.withLogin(el, '私信中心需要登录后查看')) return;
    el.innerHTML = pageHead('私信中心', 'MESSAGES', '最近联系人与私信会话，点击进入会话页。') + XK.loading('正在获取联系人…');
    var res = await Promise.all([
      tryGet('/msg/recentcontact', {}, null),
      tryGet('/msg/private', { limit: 30, offset: 0 }, null)
    ]);
    if (!alive(el)) return;
    var rc = res[0] || {};
    var pv = res[1] || {};
    var contacts = (rc.data && (rc.data.follow || rc.data.recentcontact || rc.data.list)) || rc.follow || [];
    if (!Array.isArray(contacts)) contacts = [];
    var sessions = pv.msgs || pv.data || [];
    if (!Array.isArray(sessions)) sessions = sessions.msgs || [];
    function sectionRows(list, emptyText) {
      if (!list.length) return XK.empty(emptyText);
      return '<div class="rows">' + list.map(dmRowHTML).join('') + '</div>';
    }
    el.innerHTML = pageHead('私信中心', 'MESSAGES') +
      '<p class="hint" style="margin-bottom:8px">最近联系人来自 /msg/recentcontact，会话列表来自 /msg/private。</p>' +
      '<div class="mini-actions" style="margin-bottom:6px"><a class="btn small" href="#/messages">站内消息（评论/@/通知）</a>' +
      '<button type="button" class="btn small" id="dmRefresh">刷新</button></div>' +
      XK.sec('最近联系人', 'RECENT', sectionRows(contacts, '暂无最近联系人')) +
      XK.sec('私信会话', 'PRIVATE', sectionRows(sessions, '暂无会话，搜索用户进入主页后点击「发私信」开始'));
    bindDmRows(el);
    el.querySelector('#dmRefresh').onclick = function () { views.dm(el); };
  };

  /* ---------- 私信会话 ---------- */
  function msgAttachment(m) {
    var obj = m.song || m.playlist || m.album || null;
    if (!obj) {
      var raw = m.msg || m.content;
      if (typeof raw === 'string' && /^\s*\{/.test(raw)) {
        try {
          var j = JSON.parse(raw);
          obj = j.song || j.playlist || j.album || null;
        } catch (e) { obj = null; }
      }
    }
    if (!obj || !obj.id) return '';
    var kind = obj.artists || obj.artist ? 'song' : (obj.creator || obj.trackCount != null ? 'playlist' : 'album');
    if (m.song) kind = 'song';
    else if (m.playlist) kind = 'playlist';
    else if (m.album) kind = 'album';
    var href = '#/song/' + obj.id;
    if (kind === 'playlist') href = '#/playlist/' + obj.id;
    else if (kind === 'album') href = '#/album/' + obj.id;
    var name = obj.name || obj.title || '分享内容';
    var cover = obj.picUrl || obj.coverImgUrl || (obj.album && obj.album.picUrl) || (obj.al && obj.al.picUrl) || '';
    var sub = kind === 'song'
      ? ((obj.artists || obj.ar || []).map(function (a) { return a.name; }).join(' / ') || (obj.album && obj.album.name) || '')
      : ((obj.creator && obj.creator.nickname) || (obj.artist && obj.artist.name) || (kind === 'playlist' ? '歌单' : '专辑'));
    var label = kind === 'song' ? '歌曲' : kind === 'playlist' ? '歌单' : '专辑';
    return '<a class="row" href="' + attr(href) + '" style="margin-top:8px;padding:8px;border:1px solid var(--line);border-radius:10px">' +
      X.cover(cover, { size: 80, title: name }) +
      '<div class="row-main"><div class="row-t">' + esc(name) + ' <span class="tag">' + label + '</span></div>' +
      '<div class="row-s">' + esc(String(sub)) + '</div></div></a>';
  }
  function msgText(m) {
    var raw = m.msg || m.content || m.text || '';
    if (typeof raw !== 'string') return '';
    if (/^\s*\{/.test(raw)) {
      try {
        var j = JSON.parse(raw);
        if (j && (j.song || j.playlist || j.album)) return '';
      } catch (e) { return raw; }
    }
    return raw;
  }
  function msgHTML(m) {
    var from = m.fromUser || m.user || m.sender || {};
    var fromId = from.userId != null ? from.userId : (m.fromUserId || m.userId);
    var mine = fromId != null && String(fromId) === selfUid();
    var text = msgText(m);
    var attach = msgAttachment(m);
    var t = m.time || m.createTime || 0;
    return '<div class="cmt" style="border-bottom:1px solid var(--line)">' +
      '<div class="cmt-head">' + avatarHTML(from.avatarUrl, from.nickname, 32) +
      '<span class="cmt-user">' + esc(mine ? '我' : (from.nickname || '对方')) + '</span>' +
      (mine ? '<span class="tag">我</span>' : '') +
      '<span class="cmt-time">' + esc(X.relTime(t) || X.fmtDate(t) || '') + '</span></div>' +
      (text ? '<div class="cmt-body">' + esc(text) + '</div>' : '') +
      attach + '</div>';
  }

  views['dm-chat'] = async function (el, q) {
    if (XK.withLogin(el, '私信会话需要登录后查看')) return;
    var uid = String((q && q.uid) || '');
    if (!uid) {
      el.innerHTML = pageHead('私信会话', 'CHAT') + XK.empty('缺少对方用户 ID，请从私信中心进入。',
        '<div style="margin-top:14px"><a class="btn small" href="#/dm">前往私信中心</a></div>');
      return;
    }
    var state = { msgs: [], more: false, before: 0, loaded: false, sending: false };
    el.innerHTML = pageHead('私信会话', 'CHAT') +
      '<div id="dmPeer" style="margin-bottom:10px"></div>' +
      '<div id="dmMsgs">' + XK.loading('正在读取私信…') + '</div>' +
      '<div id="dmMore"></div>' +
      '<div class="stat-card" style="margin-top:18px;padding:16px">' +
      '<div class="field" style="margin-bottom:10px"><label>发送私信</label>' +
      '<textarea class="input" id="dmInput" rows="3" placeholder="输入私信内容，回车不会发送，请点击下方按钮"></textarea></div>' +
      '<div class="mini-actions">' +
      '<button type="button" class="btn solid small" id="dmSendText">发送文本</button>' +
      '<button type="button" class="btn small" id="dmSendSong">发送歌曲</button>' +
      '<button type="button" class="btn small" id="dmSendPlaylist">发送歌单</button>' +
      '<button type="button" class="btn small" id="dmSendAlbum">发送专辑</button>' +
      '<button type="button" class="btn small" id="dmReload">刷新</button>' +
      '<span class="hint" id="dmState"></span></div></div>';
    var msgsEl = el.querySelector('#dmMsgs');
    var moreEl = el.querySelector('#dmMore');
    var stateEl = el.querySelector('#dmState');
    var inputEl = el.querySelector('#dmInput');

    GET('/user/detail', { uid: uid }).then(function (body) {
      if (!alive(el)) return;
      var p = (body && (body.profile || (body.data && body.data.profile))) || {};
      var peer = el.querySelector('#dmPeer');
      if (!peer) return;
      peer.innerHTML = '<div class="detail-head" style="padding:0">' +
        '<div class="detail-cover" style="width:64px"><div class="artist-cover">' + X.cover(p.avatarUrl, { size: 200, title: p.nickname || uid }) + '</div></div>' +
        '<div class="detail-main"><div class="detail-kicker">PRIVATE MESSAGE</div>' +
        '<div class="detail-title" style="font-size:20px">' + esc(p.nickname || ('用户 ' + uid)) + '</div>' +
        '<div class="detail-meta"><span>ID ' + esc(uid) + '</span>' + (p.signature ? '<span>' + esc(p.signature) + '</span>' : '') + '</div>' +
        '<div class="detail-actions"><a class="btn small" href="#/user/' + attr(uid) + '">用户主页</a>' +
        '<a class="btn small" href="#/user-full/' + attr(uid) + '">完整资料</a>' +
        '<a class="btn small" href="#/dm">返回私信</a></div></div></div>';
    }).catch(function () {});

    function render() {
      if (!state.msgs.length) {
        msgsEl.innerHTML = XK.empty('暂无私信记录，发送第一条私信吧');
        moreEl.innerHTML = '';
        return;
      }
      msgsEl.innerHTML = '<div class="cmt-list">' + state.msgs.map(msgHTML).join('') + '</div>';
      moreEl.innerHTML = moreBar(state.more);
      bindMore(moreEl, function () { return load(false); });
    }
    function load(reset) {
      if (reset) {
        state.msgs = [];
        state.more = false;
        state.before = 0;
        state.loaded = false;
        msgsEl.innerHTML = XK.loading('正在读取私信…');
        moreEl.innerHTML = '';
      }
      return GET('/msg/private/history', { uid: uid, limit: 30, before: state.before || 0 }).then(function (body) {
        if (!alive(el)) return;
        if (!bodyOk(body)) {
          msgsEl.innerHTML = loginBody(body) ? XK.needLogin('私信历史需要登录后查看') : XK.empty((body && (body.msg || body.message)) || '私信加载失败');
          return;
        }
        var list = body.msgs || body.data || [];
        if (!Array.isArray(list)) list = list.msgs || [];
        state.msgs = state.msgs.concat(list);
        state.more = !!body.more;
        state.loaded = true;
        var times = list.map(function (m) { return Number(m.time || m.createTime) || 0; }).filter(function (n) { return n > 0; });
        if (times.length) {
          var oldest = Math.min.apply(null, times);
          if (oldest < (state.before || Infinity)) state.before = oldest;
          else if (reset) state.more = false;
        } else if (list.length) {
          state.more = false;
        }
        render();
      }).catch(function (e) {
        if (!alive(el)) return;
        msgsEl.innerHTML = XK.isLoginError(e) ? XK.needLogin('私信历史需要登录后查看') : errHTML(e);
      });
    }
    function afterSend() {
      state.sending = false;
      stateEl.textContent = '';
      load(true);
    }
    function sending(text) {
      state.sending = true;
      stateEl.textContent = text || '发送中…';
    }
    el.querySelector('#dmSendText').onclick = function () {
      if (state.sending) return;
      var msg = inputEl.value.trim();
      if (!msg) { X.toast('请输入私信内容', 'err'); return; }
      sending('发送中…');
      POST('/send/text', { user_ids: uid, msg: msg }).then(function (body) {
        if (!bodyOk(body)) { state.sending = false; stateEl.textContent = ''; X.toast((body && (body.msg || body.message)) || '发送失败', 'err'); return; }
        inputEl.value = '';
        X.toast('已发送');
        afterSend();
      }).catch(function (e) {
        state.sending = false;
        stateEl.textContent = '';
        X.toast(XK.errText(e), 'err');
      });
    };
    function sendResource(kind) {
      if (state.sending) return;
      var titles = { song: '发送歌曲', playlist: '发送歌单', album: '发送专辑' };
      var labels = { song: '歌曲 ID（默认当前播放歌曲）', playlist: '歌单 ID', album: '专辑 ID' };
      var def = kind === 'song' ? XK.ctxValue('id') : '';
      XK.formModal({
        title: titles[kind],
        fields: [
          { key: 'id', label: labels[kind], required: true, value: def, placeholder: '请输入数字 ID' },
          { key: 'msg', label: '附加留言（可选）', type: 'textarea', rows: 2 }
        ],
        okText: '发送'
      }).then(function (v) {
        if (!v) return;
        sending('发送中…');
        var params = { user_ids: uid, msg: v.msg || '' };
        if (kind === 'playlist') params.playlist = v.id; else params.id = v.id;
        POST('/send/' + kind, params).then(function (body) {
          if (!bodyOk(body)) { state.sending = false; stateEl.textContent = ''; X.toast((body && (body.msg || body.message)) || '发送失败', 'err'); return; }
          X.toast('已发送');
          afterSend();
        }).catch(function (e) {
          state.sending = false;
          stateEl.textContent = '';
          X.toast(XK.errText(e), 'err');
        });
      });
    }
    el.querySelector('#dmSendSong').onclick = function () { sendResource('song'); };
    el.querySelector('#dmSendPlaylist').onclick = function () { sendResource('playlist'); };
    el.querySelector('#dmSendAlbum').onclick = function () { sendResource('album'); };
    el.querySelector('#dmReload').onclick = function () { load(true); };
    load(true);
  };

  /* ---------- 我的评论历史 ---------- */
  function historyItem(x) {
    var c = x.comment || x;
    var res = x.resource || x.commentResource || x.resourceInfo || x.target || {};
    return { comment: c, resource: res };
  }
  function resourceHref(res) {
    if (!res || res.id == null) return '';
    var t = res.type != null ? String(res.type) : '';
    if (t === '0' || t === 'song') return '#/song/' + res.id;
    if (t === '2' || t === 'playlist') return '#/playlist/' + res.id;
    if (t === '3' || t === 'album') return '#/album/' + res.id;
    if (t === '4' || t === 'dj') return '#/radio/' + res.id;
    return '';
  }
  function historyItemHTML(x) {
    var item = historyItem(x);
    var c = item.comment || {};
    var res = item.resource || {};
    var ctx = parseThread(c.threadId);
    var typeLabel = '';
    if (res.type != null && TYPE_NAME[String(res.type)]) typeLabel = TYPE_NAME[String(res.type)];
    else if (ctx && TYPE_NAME[ctx.type]) typeLabel = TYPE_NAME[ctx.type];
    var resName = res.name || res.title || '';
    var href = resourceHref(res);
    var target = '';
    if (typeLabel || resName) {
      target = '<div class="hint" style="margin:2px 0 4px">评论于 ' + esc(typeLabel || '资源') +
        (resName ? ' · ' + esc(String(resName).slice(0, 40)) : (ctx && ctx.id ? ' · ID ' + esc(String(ctx.id).slice(0, 24)) : '')) +
        (href ? ' · <a style="color:var(--gold-2)" href="' + attr(href) + '">查看</a>' : '') + '</div>';
    }
    return target + commentHTML(c, ctx);
  }
  views['user-comments'] = async function (el, q) {
    if (XK.withLogin(el, '评论历史需要登录后查看')) return;
    var state = { time: 0, items: [], more: false, loaded: false, count: null };
    el.innerHTML = pageHead('我的评论历史', 'COMMENTS', '来自 /user/comment/history，按时间倒序展示你发表过的评论。') +
      '<div class="mini-actions" style="margin-bottom:10px">' +
      '<button type="button" class="btn small" id="ucRefresh">刷新</button>' +
      '<a class="btn small" href="#/comments">打开评论工具箱</a>' +
      '<span class="hint" id="ucState"></span></div>' +
      '<div id="ucList"></div><div id="ucMore"></div>';
    var listEl = el.querySelector('#ucList');
    var moreEl = el.querySelector('#ucMore');
    var stateEl = el.querySelector('#ucState');
    function render() {
      if (!state.items.length) {
        listEl.innerHTML = XK.empty('暂无评论历史');
        moreEl.innerHTML = '';
        return;
      }
      listEl.innerHTML = '<div class="cmt-list">' + state.items.map(historyItemHTML).join('') + '</div>';
      bindCommentActions(listEl);
      moreEl.innerHTML = moreBar(state.more);
      bindMore(moreEl, function () { return load(false); });
    }
    function load(reset) {
      if (reset) {
        state.time = 0;
        state.items = [];
        state.more = false;
        state.loaded = false;
        listEl.innerHTML = XK.loading('正在获取评论历史…');
        moreEl.innerHTML = '';
      }
      stateEl.textContent = '加载中…';
      return GET('/user/comment/history', { uid: selfUid(), limit: 20, time: state.time || 0 }).then(function (body) {
        if (!alive(el)) return;
        if (!bodyOk(body)) {
          stateEl.textContent = '';
          if (reset) listEl.innerHTML = loginBody(body) ? XK.needLogin('评论历史需要登录后查看') : XK.empty((body && (body.msg || body.message)) || '评论历史加载失败');
          return;
        }
        var data = body.data || body || {};
        var list = data.comments || data.data || [];
        if (!Array.isArray(list)) list = [];
        state.items = state.items.concat(list);
        state.count = data.commentCount != null ? data.commentCount : state.count;
        state.more = data.hasMore != null ? !!data.hasMore : list.length >= 20;
        if (list.length) {
          var last = list[list.length - 1];
          var lastC = last.comment || last;
          var t = Number(lastC.time || last.time) || 0;
          if (t > 0 && t !== state.time) state.time = t; else state.more = false;
        }
        state.loaded = true;
        stateEl.textContent = state.count != null ? '共 ' + state.count + ' 条评论记录' : '';
        render();
      }).catch(function (e) {
        if (!alive(el)) return;
        stateEl.textContent = '';
        if (reset) listEl.innerHTML = XK.isLoginError(e) ? XK.needLogin('评论历史需要登录后查看') : errHTML(e);
        else X.toast(XK.errText(e), 'err');
      });
    }
    el.querySelector('#ucRefresh').onclick = function () { load(true); };
    load(true);
  };

  /* ---------- 社交状态 ---------- */
  function statusDetailHTML(body) {
    var data = body && body.data != null ? body.data : body;
    if (!data || typeof data !== 'object') return XK.empty('该用户暂未设置社交状态');
    var d = data.status || data;
    if (!d || typeof d !== 'object' || !Object.keys(d).length) return XK.empty('该用户暂未设置社交状态');
    var content = d.content || d.statusContent || d.text || '';
    var icon = d.iconUrl || d.icon || '';
    return (icon ? '<div style="margin-bottom:10px"><img src="' + attr(X.picUrl(icon, 160)) + '" alt="" style="width:56px;height:56px;object-fit:contain" loading="lazy" referrerpolicy="no-referrer"></div>' : '') +
      (content ? '<div style="font-family:var(--font-serif);font-size:21px;letter-spacing:.06em;margin-bottom:10px">' + esc(String(content)) + '</div>' : '') +
      XK.kv(d, [['type', '状态类型'], ['iconUrl', '图标地址'], ['actionUrl', '跳转链接'], ['createTime', '设置时间'], ['updateTime', '更新时间']]);
  }
  function statusListHTML(body, emptyText) {
    var list = extractList(body, ['statusList', 'supportList', 'statuses']);
    if (!list.length) return XK.empty(emptyText || '暂无数据');
    return '<div class="grid">' + list.map(function (it) {
      var icon = it.iconUrl || it.icon || '';
      var name = it.name || it.title || it.statusName || it.content || ('状态 ' + (it.id != null ? it.id : ''));
      var desc = it.desc || it.description || it.content || '';
      return '<div class="stat-card" style="display:flex;align-items:center;gap:10px">' +
        (icon ? '<img src="' + attr(X.picUrl(icon, 120)) + '" alt="" style="width:38px;height:38px;object-fit:contain;flex:none" loading="lazy" referrerpolicy="no-referrer">' : '<span class="fc-ico" style="width:38px;height:38px"><svg class="ico"><use href="#i-user"></use></svg></span>') +
        '<div style="min-width:0"><div class="row-t">' + esc(String(name)) + '</div>' +
        (desc && desc !== name ? '<div class="row-s">' + esc(String(desc).slice(0, 40)) + '</div>' : '') +
        (it.id != null ? '<div class="row-s">类型 ID ' + esc(String(it.id)) + '</div>' : '') + '</div></div>';
    }).join('') + '</div>';
  }
  function statusUsersHTML(body) {
    var list = extractList(body, ['userList', 'users', 'rcmdUsers', 'statusUsers']);
    if (!list.length) return XK.empty('暂时没有相同状态的用户');
    var users = list.filter(function (u) { return u && (u.avatarUrl || u.nickname); });
    if (!users.length) return XK.empty('暂时没有相同状态的用户');
    return '<div class="rows">' + users.map(function (u) { return userRowHTML(u); }).join('') + '</div>';
  }

  views['social-status'] = async function (el, q) {
    var state = { uid: String((q && q.uid) || selfUid() || '') };
    el.innerHTML = pageHead('社交状态', 'STATUS', '查看与编辑社交状态；支持状态列表与相同状态用户来自 /user/social/status 系列接口。') +
      '<div class="run-toolbar">' +
      '<span class="hint">用户 ID</span>' +
      '<input class="input" id="ssUid" style="width:190px" value="' + attr(state.uid) + '" placeholder="留空表示当前账号">' +
      '<button type="button" class="btn small solid" id="ssView">查看状态</button>' +
      '<button type="button" class="btn small" id="ssEdit">编辑我的状态</button>' +
      '<button type="button" class="btn small" id="ssRefresh">刷新</button>' +
      '<span class="hint" id="ssState" style="margin-left:auto"></span></div>' +
      '<div id="ssMine">' + XK.loading('正在读取用户状态…') + '</div>' +
      XK.sec('相同状态用户', 'SAME STATUS', '<div id="ssRcmd">' + XK.loading() + '</div>') +
      XK.sec('支持设置的状态', 'SUPPORTED', '<div id="ssSupport">' + XK.loading() + '</div>');
    var mineEl = el.querySelector('#ssMine');
    var rcmdEl = el.querySelector('#ssRcmd');
    var supportEl = el.querySelector('#ssSupport');
    var stateEl = el.querySelector('#ssState');
    var uidInput = el.querySelector('#ssUid');

    function loadMine(uid) {
      if (!uid) {
        mineEl.innerHTML = XK.empty('请输入用户 ID，或登录后查看自己的社交状态');
        return;
      }
      mineEl.innerHTML = XK.loading('正在读取用户状态…');
      GET('/user/social/status', { uid: uid }).then(function (body) {
        if (!alive(el)) return;
        if (!bodyOk(body)) { mineEl.innerHTML = XK.empty((body && (body.msg || body.message)) || '状态加载失败'); return; }
        var data = body.data || {};
        mineEl.innerHTML = '<div class="stat-card" style="padding:18px">' +
          '<div class="detail-kicker">USER STATUS · ' + esc(uid) + '</div>' +
          '<div style="margin-top:10px">' + statusDetailHTML(body) + '</div>' +
          (String(uid) === selfUid() ? '<div class="mini-actions" style="margin-top:14px"><button type="button" class="btn small solid" id="ssEditInline">编辑状态</button>' +
            '<a class="btn small" href="#/user-full/' + attr(uid) + '">用户主页</a></div>' : '') + '</div>';
        var inlineBtn = mineEl.querySelector('#ssEditInline');
        if (inlineBtn) inlineBtn.onclick = openEdit;
        var stat = body.data && (body.data.content || (body.data.status && body.data.status.content));
        if (!stat) stateEl.textContent = '该用户暂未设置状态';
        else stateEl.textContent = '';
      }).catch(function (e) {
        if (alive(el)) mineEl.innerHTML = errHTML(e);
      });
    }
    function loadRcmd() {
      GET('/user/social/status/rcmd', {}).then(function (body) {
        if (!alive(el)) return;
        if (!bodyOk(body)) {
          rcmdEl.innerHTML = loginBody(body) ? XK.needLogin('相同状态用户需要登录后查看') : XK.empty((body && (body.msg || body.message)) || '暂无数据');
          return;
        }
        rcmdEl.innerHTML = statusUsersHTML(body);
        bindEntityList(rcmdEl);
      }).catch(function (e) {
        if (!alive(el)) return;
        rcmdEl.innerHTML = XK.isLoginError(e) ? XK.needLogin('相同状态用户需要登录后查看') : errHTML(e);
      });
    }
    function loadSupport() {
      GET('/user/social/status/support', {}).then(function (body) {
        if (!alive(el)) return;
        if (!bodyOk(body)) {
          supportEl.innerHTML = loginBody(body) ? XK.needLogin('支持的状态需要登录后查看') : XK.empty((body && (body.msg || body.message)) || '暂无数据');
          return;
        }
        supportEl.innerHTML = statusListHTML(body, '暂无支持的状态');
      }).catch(function (e) {
        if (!alive(el)) return;
        supportEl.innerHTML = XK.isLoginError(e) ? XK.needLogin('支持的状态需要登录后查看') : errHTML(e);
      });
    }
    function openEdit() {
      if (!API.isLoggedIn()) { X.toast('请先登录后编辑状态', 'err'); return; }
      XK.formModal({
        title: '编辑社交状态',
        desc: '对应 /user/social/status/edit',
        fields: [
          { key: 'content', label: '状态内容', required: true, placeholder: '例如：正在听歌' },
          { key: 'type', label: '状态类型 ID', placeholder: '可在「支持设置的状态」中查看', tip: '留空表示使用默认类型' },
          { key: 'iconUrl', label: '图标地址', placeholder: 'https://...' },
          { key: 'actionUrl', label: '跳转链接', placeholder: '可选' }
        ],
        okText: '保存'
      }).then(function (v) {
        if (!v) return;
        POST('/user/social/status/edit', {
          type: v.type || '',
          iconUrl: v.iconUrl || '',
          content: v.content,
          actionUrl: v.actionUrl || ''
        }).then(function (body) {
          if (!bodyOk(body)) { X.toast((body && (body.msg || body.message)) || '保存失败', 'err'); return; }
          X.toast('状态已更新');
          uidInput.value = selfUid();
          state.uid = selfUid();
          loadMine(state.uid);
          loadRcmd();
        }).catch(function (e) { X.toast(XK.errText(e), 'err'); });
      });
    }
    el.querySelector('#ssView').onclick = function () {
      var uid = uidInput.value.trim();
      state.uid = uid;
      loadMine(uid);
    };
    el.querySelector('#ssEdit').onclick = openEdit;
    el.querySelector('#ssRefresh').onclick = function () {
      state.uid = uidInput.value.trim();
      loadMine(state.uid);
      loadRcmd();
      loadSupport();
    };
    loadMine(state.uid);
    loadRcmd();
    loadSupport();
  };

  /* ---------- 评论工具箱 ---------- */
  views.comments = async function (el, q) {
    var initType = (q && q.type != null && q.type !== '') ? String(q.type) : '0';
    if (!RES_ROUTE[initType]) initType = '0';
    var initId = (q && q.id != null) ? String(q.id) : '';
    var initThread = (q && q.threadId) ? String(q.threadId) : '';
    var state = {
      mode: 'old',
      sortType: '2',
      offset: 0,
      pageNo: 1,
      cursor: '',
      more: false,
      loading: false,
      items: [],
      hot: [],
      total: null,
      ctx: null
    };
    el.innerHTML = pageHead('评论工具箱', 'COMMENT TOOLBOX', '按资源类型查看评论、热评与新版评论；单条评论可点赞、查看楼层、抱一抱，并可直接发表评论。') +
      '<div class="run-toolbar" style="align-items:flex-end;gap:12px">' +
      '<div class="field" style="margin:0"><label>资源类型</label><select class="input" id="cmType">' +
      RES_TYPES.map(function (t) { return '<option value="' + t.id + '"' + (t.id === initType ? ' selected' : '') + '>' + t.label + '</option>'; }).join('') +
      '</select></div>' +
      '<div class="field" style="margin:0"><label>资源 ID</label><input class="input" id="cmId" style="width:170px" value="' + attr(initId) + '" placeholder="如 186016"></div>' +
      '<div class="field" id="cmThreadWrap" style="margin:0;' + (initType === '6' ? '' : 'display:none') + '"><label>动态 threadId</label>' +
      '<input class="input" id="cmThread" style="width:280px" value="' + attr(initThread) + '" placeholder="A_EV_2_动态ID_用户ID"></div>' +
      '<button type="button" class="btn small" id="cmFill">用当前歌曲</button>' +
      '<button type="button" class="btn solid" id="cmLoad">查询评论</button>' +
      '<button type="button" class="btn small" id="cmAdd">发表评论</button>' +
      '<span class="hint" id="cmState" style="margin-left:auto"></span></div>' +
      tabBar([['old', '常规评论'], ['hot', '热门评论'], ['new', '新版评论']], 'old') +
      '<div class="run-toolbar" id="cmSortWrap" style="display:none;margin-top:-4px">' +
      '<span class="hint">排序方式</span><select class="input" id="cmSort" style="width:150px">' +
      '<option value="1">按推荐</option><option value="2" selected>按热度</option><option value="3">按时间</option></select>' +
      '<span class="hint">新版评论使用 /comment/new，可用排序与页码翻页</span></div>' +
      '<div id="cmMeta" class="hint" style="margin:6px 0 10px"></div>' +
      '<div id="cmHotSec"></div><div id="cmListSec"></div><div id="cmMoreSec"></div>';
    var typeSel = el.querySelector('#cmType');
    var idInput = el.querySelector('#cmId');
    var threadInput = el.querySelector('#cmThread');
    var threadWrap = el.querySelector('#cmThreadWrap');
    var sortSel = el.querySelector('#cmSort');
    var sortWrap = el.querySelector('#cmSortWrap');
    var stateEl = el.querySelector('#cmState');
    var metaEl = el.querySelector('#cmMeta');
    var hotEl = el.querySelector('#cmHotSec');
    var listEl = el.querySelector('#cmListSec');
    var moreEl = el.querySelector('#cmMoreSec');

    function readCtx() {
      return {
        type: typeSel.value,
        id: idInput.value.trim(),
        threadId: threadInput.value.trim()
      };
    }
    function validate(ctx) {
      if (!ctx.id) { X.toast('请填写资源 ID', 'err'); return false; }
      if (ctx.type === '6' && !ctx.threadId) {
        X.toast('动态评论需要 threadId（形如 A_EV_2_动态ID_用户ID）', 'err');
        return false;
      }
      return true;
    }
    function ctxLabel(ctx) {
      return (TYPE_NAME[ctx.type] || '资源') + ' ID ' + ctx.id;
    }
    function renderHot() {
      if (!state.hot.length) { hotEl.innerHTML = ''; return; }
      hotEl.innerHTML = XK.sec('热门评论', 'HOT', '<div class="cmt-list">' + state.hot.map(function (c) { return commentHTML(c, state.ctx); }).join('') + '</div>');
      bindCommentActions(hotEl);
    }
    function renderList() {
      if (!state.items.length) {
        listEl.innerHTML = XK.empty('暂无评论，来发表第一条吧');
      } else {
        listEl.innerHTML = '<div class="cmt-list">' + state.items.map(function (c) { return commentHTML(c, state.ctx); }).join('') + '</div>';
        bindCommentActions(listEl);
      }
      moreEl.innerHTML = moreBar(state.more);
      bindMore(moreEl, function () { return load(false); });
    }
    function setMeta() {
      if (!state.ctx) { metaEl.textContent = ''; return; }
      var parts = [ctxLabel(state.ctx)];
      if (state.total != null) parts.push('共 ' + state.total + ' 条');
      if (state.items.length) parts.push('已加载 ' + state.items.length + ' 条');
      if (state.mode === 'hot') parts.push('热门评论模式');
      if (state.mode === 'new') parts.push('第 ' + state.pageNo + ' 页');
      metaEl.textContent = parts.join(' · ');
    }
    function emptyState() {
      hotEl.innerHTML = '';
      listEl.innerHTML = XK.empty('暂无数据');
      moreEl.innerHTML = '';
      metaEl.textContent = state.ctx ? ctxLabel(state.ctx) : '';
    }
    function load(reset) {
      if (state.loading) return Promise.resolve();
      var ctx = state.ctx;
      if (!ctx) return Promise.resolve();
      if (reset) {
        state.offset = 0;
        state.pageNo = 1;
        state.cursor = '';
        state.more = false;
        state.items = [];
        state.hot = [];
        state.total = null;
        hotEl.innerHTML = '';
        listEl.innerHTML = XK.loading('正在获取评论…');
        moreEl.innerHTML = '';
      }
      state.loading = true;
      stateEl.textContent = '加载中…';
      var params, req;
      if (state.mode === 'new') {
        params = { id: ctx.id, type: ctx.type, pageSize: 20, pageNo: state.pageNo, sortType: state.sortType };
        if (state.sortType === '3' && state.cursor) params.cursor = state.cursor;
        req = GET('/comment/new', params);
      } else if (state.mode === 'hot') {
        params = { id: ctx.id, type: ctx.type, limit: 20, offset: state.offset };
        if (ctx.threadId) params.threadId = ctx.threadId;
        req = GET('/comment/hot', params);
      } else {
        var path = RES_ROUTE[ctx.type];
        if (!path) { state.loading = false; stateEl.textContent = ''; X.toast('该资源类型暂无对应评论接口', 'err'); return Promise.resolve(); }
        params = { id: ctx.id, limit: 20, offset: state.offset };
        if (ctx.threadId) params.threadId = ctx.threadId;
        req = GET(path, params);
      }
      return req.then(function (body) {
        if (!alive(el)) return;
        if (!bodyOk(body)) {
          state.loading = false;
          stateEl.textContent = '';
          var msg = (body && (body.msg || body.message)) || '评论加载失败';
          if (reset) { hotEl.innerHTML = ''; listEl.innerHTML = XK.empty(msg); moreEl.innerHTML = ''; }
          else X.toast(msg, 'err');
          return;
        }
        if (state.mode === 'new') {
          var data = body.data || {};
          var list = data.comments || [];
          state.items = state.items.concat(list);
          state.more = !!data.hasMore;
          state.total = data.totalCount != null ? data.totalCount : state.total;
          state.cursor = data.cursor || '';
          state.pageNo = state.pageNo + 1;
          if (reset && data.hotComments && data.hotComments.length) state.hot = data.hotComments;
        } else if (state.mode === 'hot') {
          var hotList = body.hotComments || body.comments || [];
          state.items = state.items.concat(hotList);
          state.more = !!body.hasMore || body.more === true;
          state.total = body.total != null ? body.total : state.total;
          state.offset = state.items.length;
        } else {
          var list2 = body.comments || (body.data && body.data.comments) || [];
          var hot2 = body.hotComments || [];
          state.items = state.items.concat(list2);
          state.more = !!body.more || (body.hasMore === true);
          state.total = body.total != null ? body.total : state.total;
          state.offset = state.items.length;
          if (reset && hot2.length) state.hot = hot2;
        }
        state.loading = false;
        stateEl.textContent = '';
        if (reset) renderHot();
        renderList();
        setMeta();
      }).catch(function (e) {
        state.loading = false;
        if (!alive(el)) return;
        stateEl.textContent = '';
        if (reset) { listEl.innerHTML = errHTML(e); moreEl.innerHTML = ''; hotEl.innerHTML = ''; }
        else X.toast(XK.errText(e), 'err');
      });
    }
    function query(reset) {
      var ctx = readCtx();
      if (!validate(ctx)) return;
      state.ctx = ctx;
      state.mode = el.querySelector('[data-tab].on') ? el.querySelector('[data-tab].on').getAttribute('data-tab') : state.mode;
      state.sortType = sortSel.value;
      load(true);
    }
    bindTabBar(el, function (tab) {
      state.mode = tab;
      sortWrap.style.display = tab === 'new' ? '' : 'none';
      if (state.ctx) load(true);
    });
    typeSel.onchange = function () {
      threadWrap.style.display = typeSel.value === '6' ? '' : 'none';
      var cur = readCtx();
      if (!idInput.value && cur.type === '0') idInput.value = XK.ctxValue('id');
    };
    el.querySelector('#cmFill').onclick = function () {
      var t = typeSel.value;
      var v = t === '0' ? XK.ctxValue('id') : (t === '3' ? XK.ctxValue('albumId') : '');
      if (!v) { X.toast('当前没有可用的资源 ID', 'err'); return; }
      idInput.value = v;
      X.toast('已填入当前歌曲 ID');
    };
    el.querySelector('#cmLoad').onclick = function () { query(true); };
    el.querySelector('#cmAdd').onclick = function () {
      var ctx = readCtx();
      if (!validate(ctx)) return;
      state.ctx = ctx;
      addComment(ctx, function () { load(true); });
    };
    if (initType === '0' && !initId) {
      var auto = XK.ctxValue('id');
      if (auto) idInput.value = auto;
    }
    if (initId || initThread) query(true);
    else metaEl.textContent = '请选择资源类型并填写 ID 后点击「查询评论」';
  };

  /* ---------- 用户主页全量版 ---------- */
  views['user-full'] = async function (el, q) {
    var uid = String((q && q.id) || selfUid() || '');
    if (!uid) {
      el.innerHTML = pageHead('用户主页', 'USER') + XK.empty('缺少用户 ID，请从评论、关注列表或搜索进入。',
        '<div style="margin-top:14px"><a class="btn small" href="#/me">回到我的</a></div>');
      return;
    }
    var isSelf = uid === selfUid();
    el.innerHTML = pageHead('用户主页', 'USER') + XK.loading('正在读取用户资料…');
    var res = await Promise.all([
      tryGet('/user/detail/new', { uid: uid }, null),
      tryGet('/user/detail', { uid: uid }, null),
      tryGet('/user/medal', { uid: uid }, null),
      tryGet('/user/follows', { uid: uid, limit: 12, offset: 0 }, null),
      tryGet('/user/followeds', { uid: uid, limit: 12, offset: 0 }, null),
      tryGet('/user/event', { uid: uid, limit: 5, lasttime: -1 }, null),
      tryGet('/user/comment/history', { uid: uid, limit: 10, time: 0 }, null),
      tryGet('/user/playlist', { uid: uid, limit: 50, offset: 0 }, null),
      tryGet('/user/social/status', { uid: uid }, null),
      tryGet('/user/mutualfollow/get', { uid: uid }, null)
    ]);
    var subBody = null, lvlBody = null;
    if (isSelf) {
      var moreRes = await Promise.all([tryGet('/user/subcount', {}, null), tryGet('/user/level', {}, null)]);
      if (!alive(el)) return;
      subBody = moreRes[0];
      lvlBody = moreRes[1];
    }
    if (!alive(el)) return;
    var dn = res[0] || {};
    var dd = res[1] || {};
    var profile = dn.profile || dd.profile || (dn.data && dn.data.profile) || {};
    var levelNum = dn.level != null ? dn.level : (dd.level != null ? dd.level : profile.level);
    var listenSongs = dn.listenSongs != null ? dn.listenSongs : dd.listenSongs;
    var medalBody = res[2] || {};
    var medal = (medalBody && (medalBody.data || medalBody)) || {};
    var followsBody = res[3] || {};
    var fansBody = res[4] || {};
    var eventsBody = res[5] || {};
    var commentsBody = res[6] || {};
    var playlistBody = res[7] || {};
    var statusBody = res[8] || {};
    var mutualBody = res[9] || {};
    var followsList = validUsers(followsBody.follow || followsBody.follows || []);
    var fansList = validUsers(fansBody.followeds || fansBody.follow || []);
    var eventList = eventsBody.events || eventsBody.event || [];
    if (!Array.isArray(eventList)) eventList = [];
    var playlists = playlistBody.playlist || [];
    if (!Array.isArray(playlists)) playlists = [];
    var commentData = commentsBody.data || {};
    var historyComments = (Array.isArray(commentData.comments) ? commentData.comments : [])
      .concat(Array.isArray(commentData.hotComments) ? commentData.hotComments : []);
    var medals = (medal.obtainMedals || []).slice(0, 16);
    var statusData = statusBody.data || {};
    var mutual = mutualBody.data;
    var mutualYes = mutual === true || mutual === 'true' || (mutual && mutual.mutual === true);
    var followed = !!profile.followed;
    var nickname = profile.nickname || ('用户 ' + uid);
    var statItems = [
      [profile.follows != null ? X.fmtCount(profile.follows) : (followsList.length || 0), '关注'],
      [profile.followeds != null ? X.fmtCount(profile.followeds) : (fansList.length || 0), '粉丝'],
      [profile.eventCount != null ? X.fmtCount(profile.eventCount) : (eventList.length || 0), '动态'],
      [profile.playlistCount != null ? profile.playlistCount : playlists.length, '公开歌单'],
      [medal.medalNum != null ? medal.medalNum : (medals.length || 0), '徽章']
    ];
    if (isSelf && subBody) {
      statItems.push([subBody.createdPlaylistCount != null ? subBody.createdPlaylistCount : 0, '创建歌单']);
      statItems.push([subBody.subPlaylistCount != null ? subBody.subPlaylistCount : 0, '收藏歌单']);
    }
    if (isSelf && lvlBody) {
      var lv = lvlBody.data && typeof lvlBody.data === 'object' ? lvlBody.data : lvlBody;
      if (lv && lv.level != null) statItems.push([lv.level, '当前等级']);
    }
    var headHTML = '<div class="detail-head">' +
      '<div class="detail-cover" style="width:150px"><div class="artist-cover">' + X.cover(profile.avatarUrl, { size: 400, title: nickname }) + '</div></div>' +
      '<div class="detail-main"><div class="detail-kicker">USER · ' + esc(uid) + '</div>' +
      '<h1 class="detail-title">' + esc(nickname) + (profile.vipType ? ' <span class="tag">VIP</span>' : '') + '</h1>' +
      '<div class="detail-meta">' +
      (levelNum != null ? '<span>Lv.' + esc(levelNum) + '</span>' : '') +
      '<span>关注 ' + esc(X.fmtCount(profile.follows || 0)) + '</span>' +
      '<span>粉丝 ' + esc(X.fmtCount(profile.followeds || 0)) + '</span>' +
      (listenSongs != null ? '<span>累计听歌 ' + esc(X.fmtCount(listenSongs)) + '</span>' : '') +
      (mutualYes ? '<span class="tag">互相关注</span>' : '') + '</div>' +
      (profile.signature ? '<p class="hint" style="margin:6px 0">' + esc(profile.signature) + '</p>' : '') +
      (profile.description || profile.detailDescription ? '<div class="detail-desc">' + esc(String(profile.description || profile.detailDescription).slice(0, 300)) + '</div>' : '') +
      '<div class="detail-actions">' +
      (isSelf ? '<a class="btn" href="#/me">我的</a>' :
        '<button type="button" class="btn' + (followed ? '' : ' solid') + '" id="ufFollow" data-follow="' + attr(uid) + '" data-followed="' + (followed ? '1' : '0') + '">' + (followed ? '已关注' : '关注') + '</button>' +
        '<a class="btn" href="#/dm/' + attr(uid) + '">发私信</a>') +
      '<a class="btn" href="#/relationship/follows?uid=' + attr(uid) + '">TA 的关注</a>' +
      '<a class="btn" href="#/relationship/fans?uid=' + attr(uid) + '">TA 的粉丝</a>' +
      '<a class="btn" href="#/relationship/mutual?uid=' + attr(uid) + '">互关检测</a>' +
      '<a class="btn" href="#/social-status?uid=' + attr(uid) + '">社交状态</a></div></div></div>';
    var statusHTML = statusDetailHTML(statusBody);
    var medalHTML = medals.length ? '<div class="stat-grid">' + medals.map(medalCard).join('') + '</div>' : XK.empty('暂无徽章');
    var playlistHTML = playlists.length ? XK.cards(playlists, 'playlist') : XK.empty('暂无公开歌单');
    var commentsHTMLBlock;
    if (historyComments.length) {
      commentsHTMLBlock = '<div id="ufComments"><div class="cmt-list">' + historyComments.slice(0, 10).map(historyItemHTML).join('') + '</div></div>';
    } else {
      commentsHTMLBlock = XK.empty('暂无公开评论历史');
    }
    var followsHTML = followsList.length ? '<div class="rows">' + followsList.map(userRowOf).join('') + '</div>' : XK.empty('暂无关注');
    var fansHTML = fansList.length ? '<div class="rows">' + fansList.map(userRowOf).join('') + '</div>' : XK.empty('暂无粉丝');
    var evState = { events: [], songs: [] };
    var eventsHTML = eventList.length ? '<div id="ufEvents">' + eventList.map(function (ev) { return eventCardHTML(ev, evState); }).join('') + '</div>' : XK.empty('暂无动态');
    el.innerHTML = pageHead('用户主页', 'USER') + headHTML +
      statGrid(statItems) +
      XK.sec('社交状态', 'STATUS', statusHTML) +
      XK.sec('公开歌单', 'PLAYLISTS', playlistHTML) +
      XK.sec('最近动态', 'EVENTS', eventsHTML, '#/events') +
      XK.sec('关注', 'FOLLOWS', followsHTML, '#/relationship/follows?uid=' + encodeURIComponent(uid)) +
      XK.sec('粉丝', 'FANS', fansHTML, '#/relationship/fans?uid=' + encodeURIComponent(uid)) +
      XK.sec('评论历史', 'COMMENTS', commentsHTMLBlock) +
      XK.sec('徽章', 'MEDALS', medalHTML);
    var followBtn = el.querySelector('#ufFollow');
    if (followBtn) {
      followBtn.onclick = function () {
        toggleFollow(uid, followBtn.getAttribute('data-followed') !== '1', followBtn);
      };
    }
    var evListEl = el.querySelector('#ufEvents');
    if (evListEl) bindEventList(evListEl, evState, { onChanged: function () { if (window.XY && window.XY.rerender) window.XY.rerender(); } });
    var commentsEl = el.querySelector('#ufComments');
    if (commentsEl) bindCommentActions(commentsEl);
    var lists = el.querySelectorAll('.rows');
    Array.prototype.forEach.call(lists, function (node) { bindEntityList(node); });
  };
})();
