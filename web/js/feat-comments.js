/* Undula · 评论页（与歌词页分离） */
(function () {
  'use strict';
  var X = window.XY;
  var esc = X.esc;

  var TYPES = {
    song: { t: 0, ep: '/comment/music', label: '歌曲' },
    mv: { t: 1, ep: '/comment/mv', label: 'MV' },
    playlist: { t: 2, ep: '/comment/playlist', label: '歌单' },
    album: { t: 3, ep: '/comment/album', label: '专辑' },
    radio: { t: 4, ep: '/comment/dj', label: '电台' },
    video: { t: 5, ep: '/comment/video', label: '视频' }
  };

  function cmtHTML(c) {
    var u = (c.user || (c.beReplied && c.beReplied[0] && c.beReplied[0].user)) || {};
    var liked = !!c.liked;
    var replies = (c.beReplied || []).map(function (r) {
      return '<div class="cmt-reply"><b>' + esc((r.user && r.user.nickname) || '') + '：</b>' + esc(r.content || '') + '</div>';
    }).join('');
    return '<div class="cmt" data-cid="' + X.attr(c.commentId || c.id || '') + '">' +
      '<div class="cmt-head"><a href="#/user/' + X.attr(u.userId || 1) + '">' + X.cover(u.avatarUrl, u.nickname || '用户', 60) + '</a>' +
      '<span class="cmt-user">' + esc(u.nickname || '匿名用户') + '</span>' +
      '<span class="cmt-time">' + esc(X.relTime(c.time) || '') + '</span></div>' +
      '<div class="cmt-body">' + esc(c.content || '') + '</div>' + replies +
      '<div class="cmt-foot"><button class="cmt-like' + (liked ? ' on' : '') + '" data-clike="' + X.attr(c.commentId || c.id || '') + '" data-liked="' + (liked ? 1 : 0) + '">' +
      '<svg class="ico"><use href="#i-heart' + (liked ? '-fill' : '') + '"></use></svg><span>' + ((c.likedCount || 0) ? X.fmtCount(c.likedCount) : '赞') + '</span></button>' +
      (c.time ? '<span class="cmt-date">' + X.fmtDate(c.time) + '</span>' : '') + '</div></div>';
  }

  window.Views = window.Views || {};
  Views.comments = async function (el, q) {
    /* 路由 /comments/:type/:id 会被 app.js 拆成 q.id=type、q.id1=id */
    var kind = String(q.type || (q.id && !/^\d+$/.test(q.id) ? q.id : 'song'));
    var meta = TYPES[kind] || TYPES.song;
    var id = String(q.id1 || (q.id && /^\d+$/.test(q.id) ? q.id : ''));
    if (!id) { el.innerHTML = '<div class="empty">缺少评论对象</div>'; return; }

    var st = { hot: [], list: [], total: 0, tab: 'hot', offset: 0, loading: false };

    el.innerHTML = '<div class="page-head"><h1>评论</h1><span class="sub">COMMENTS</span></div>' +
      '<div class="cmt-title" id="cmtTitle">' + esc(meta.label) + ' ' + esc(id) + '</div>' +
      '<div class="tabs" id="cmtTabs"><button class="on" data-tab="hot" type="button">热门</button><button data-tab="latest" type="button">最新</button></div>' +
      '<div class="cmt-composer" id="cmtComposer"></div>' +
      '<div id="cmtList"><div class="loading-line"><i></i>正在拾取评论…</div></div>' +
      '<div id="cmtMore" style="text-align:center;padding:16px 0"></div>';

    if (kind === 'song') {
      API.api('/song/detail', { ids: id }).then(function (b) {
        var s = b && b.songs && b.songs[0];
        var node = el.querySelector('#cmtTitle');
        if (s && node) node.innerHTML = s.name + ' <span class="hint">' + esc((s.ar || []).map(function (a) { return a.name; }).join(' / ')) + '</span>';
      }).catch(function () {});
    }

    function paint() {
      var listEl = el.querySelector('#cmtList');
      var list = st.tab === 'hot' ? st.hot : st.list;
      if (!list.length) { listEl.innerHTML = '<div class="empty">还没有评论，来抢个沙发吧</div>'; return; }
      listEl.innerHTML = '<div class="cmt-list">' + list.map(cmtHTML).join('') + '</div>';
      var more = el.querySelector('#cmtMore');
      more.innerHTML = (st.tab === 'latest' && st.total > st.list.length)
        ? '<button class="btn small" id="cmtMoreBtn" type="button">加载更多</button>' : '';
      var b = more.querySelector('#cmtMoreBtn');
      if (b) b.onclick = function () { load(true); };
    }

    function load(more) {
      if (st.loading) return;
      st.loading = true;
      var offset = more ? st.list.length : 0;
      API.api(meta.ep, { id: id, limit: 20, offset: offset, timestamp: Date.now() }).then(function (body) {
        st.loading = false;
        if (!el.isConnected) return;
        if (!more) { st.hot = body.hotComments || []; st.list = body.comments || []; st.total = Number(body.total) || 0; }
        else { st.list = st.list.concat(body.comments || []); st.total = Number(body.total) || st.total; }
        paint();
      }).catch(function (e) {
        st.loading = false;
        if (!el.isConnected) return;
        el.querySelector('#cmtList').innerHTML = '<div class="empty">评论加载失败：' + esc(e.message || '网络异常') + '</div>';
      });
    }

    function paintComposer() {
      var box = el.querySelector('#cmtComposer');
      if (!API.isLoggedIn()) {
        box.innerHTML = '<div class="hint">登录后可发表评论 · <a href="#/login" style="color:var(--gold-2)">去登录</a></div>';
        return;
      }
      box.innerHTML = '<textarea class="input" id="cmtInput" rows="3" placeholder="说点什么…"></textarea>' +
        '<div class="mini-actions" style="margin-top:8px"><button class="btn small solid" id="cmtSend" type="button">发表</button>' +
        '<span class="hint" id="cmtHint"></span></div>';
      box.querySelector('#cmtSend').onclick = function () {
        var text = box.querySelector('#cmtInput').value.trim();
        if (!text) { X.toast('评论不能为空'); return; }
        API.request('/comment', { t: 1, type: meta.t, id: id, content: text, timestamp: Date.now() }, { method: 'POST' })
          .then(function () {
            X.toast('评论已发布');
            box.querySelector('#cmtInput').value = '';
            st.tab = 'latest'; syncTabs(); load(false);
          }).catch(function (e) { X.toast(e.message || '发布失败', 'err'); });
      };
    }

    function syncTabs() {
      el.querySelectorAll('#cmtTabs button').forEach(function (b) {
        b.classList.toggle('on', b.getAttribute('data-tab') === st.tab);
      });
    }

    el.querySelector('#cmtTabs').onclick = function (e) {
      var b = e.target.closest('[data-tab]');
      if (!b) return;
      st.tab = b.getAttribute('data-tab');
      syncTabs(); paint();
    };

    el.querySelector('#cmtList').onclick = function (e) {
      var btn = e.target.closest('[data-clike]');
      if (!btn) return;
      if (!API.isLoggedIn()) { X.toast('登录后才能点赞', 'err'); return; }
      var cid = btn.getAttribute('data-clike');
      var next = btn.getAttribute('data-liked') !== '1';
      API.api('/comment/like', { id: id, cid: cid, t: next ? 1 : 0, type: meta.t }).then(function () {
        btn.setAttribute('data-liked', next ? '1' : '0');
        btn.classList.toggle('on', next);
        var use = btn.querySelector('use');
        if (use) use.setAttribute('href', next ? '#i-heart-fill' : '#i-heart');
        var n = Number((btn.querySelector('span').textContent || '').replace(/[^0-9]/g, '')) || 0;
        btn.querySelector('span').textContent = (n + (next ? 1 : -1)) || '赞';
      }).catch(function (err) { X.toast(err.message || '操作失败', 'err'); });
    };

    paintComposer();
    load(false);
  };
})();
