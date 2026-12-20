/* Undula · 全功能扩展工具集（XK）
 * 供 web/js/feat-*.js 与 feature-runner.js 复用：
 * 请求、加载态、列表/歌曲/卡片渲染、表单弹窗、分页、定时器托管、结果智能渲染。
 * 依赖已有全局：XY(X) / API / Player / Manage / Fav / Views
 */
(function () {
  'use strict';
  var X = window.XY;

  /* ---------- 定时器托管：切页时统一清理，避免轮询泄漏 ---------- */
  var timers = [];
  function later(fn, ms) { var t = setTimeout(fn, ms); timers.push(t); return t; }
  function every(fn, ms) { var t = setInterval(fn, ms); timers.push(t); return t; }
  function clearAll() {
    timers.forEach(function (t) { clearTimeout(t); clearInterval(t); });
    timers = [];
  }

  /* ---------- 请求 ---------- */
  function get(path, params) { return API.api(path, params || {}); }
  function post(path, params) { return API.api(path, params || {}, { method: 'POST' }); }
  function raw(path, params, opts) { return API.request(path, params || {}, opts); }
  function isOkCode(code) { return code === 200 || code === 201 || code === 302 || code === 2000 || !code; }
  function errText(err) {
    if (!err) return '未知错误';
    if (err.message) return err.message;
    if (err.code === 301) return '需要登录后使用';
    return '请求失败（' + (err.code || '?') + '）';
  }
  function isLoginError(err) { return err && err.code === 301; }

  /* ---------- 基础 HTML ---------- */
  var esc = X.esc;
  function loading(text) { return '<div class="loading-line"><i></i>' + esc(text || '正在拾取…') + '</div>'; }
  function empty(text, extra) {
    // 文本默认转义；需要富文本时请用第二个参数传 HTML
    return '<div class="empty"><div class="glyph">U</div>' + esc(text || '暂无内容') + (extra || '') + '</div>';
  }
  function needLogin(text) {
    return '<div class="empty"><div class="glyph">U</div>' + (text || '此功能需要登录后使用') +
      '<div style="margin-top:16px"><a class="btn small" href="#/login" data-go="#/login">前往登录</a></div></div>';
  }
  function pageHead(title, sub, desc) {
    return '<div class="page-head"><h1>' + esc(title) + '</h1>' + (sub ? '<span class="sub">' + esc(sub) + '</span>' : '') + '</div>' +
      (desc ? '<p class="hint" style="margin-bottom:12px">' + desc + '</p>' : '');
  }
  function sec(title, en, body, moreHref) {
    return '<section class="sec"><div class="sec-head"><h2>' + esc(title) + '</h2>' +
      (en ? '<span class="en">' + esc(en) + '</span>' : '') +
      (moreHref ? '<a class="more" href="' + X.attr(moreHref) + '">更多<svg class="ico" style="width:14px;height:14px"><use href="#i-chevron"></use></svg></a>' : '') +
      '</div>' + body + '</section>';
  }
  function cover(url, title, size) { return X.cover(url, { size: size || 300, title: title }); }
  function chip(text, cls) { return '<span class="tag' + (cls ? ' ' + cls : '') + '">' + esc(text) + '</span>'; }

  /* ---------- 通用行 / 卡片 ---------- */
  function rowsCounter() {
    var ROWS = [
      { keys: ['songs', 'tracks', 'data', 'items'], song: true },
      { keys: ['playlist', 'playlists'], kind: 'playlist' },
      { keys: ['albums'], kind: 'album' },
      { keys: ['artists'], kind: 'artist' },
      { keys: ['mvs', 'mv'], kind: 'mv' },
      { keys: ['videos'], kind: 'video' },
      { keys: ['djs', 'djRadios', 'radios'], kind: 'dj' },
      { keys: ['programs'], kind: 'program' },
      { keys: ['comments'], kind: 'comment' },
      { keys: ['users', 'follow', 'followed'], kind: 'user' },
      { keys: ['voices', 'data'], kind: 'voice' }
    ];
    return ROWS;
  }

  function songRows(songs, opts) {
    opts = opts || {};
    if (!songs || !songs.length) return empty(opts.emptyText || '暂无歌曲');
    var start = opts.start || 0;
    return '<div class="rows">' + songs.map(function (s, i) {
      var artists = (s.ar || s.artists || []).map(function (a) { return a.name; }).join(' / ');
      var album = s.al || s.album || {};
      var liked = (window.Fav && window.Fav.has(s.id)) || (window.XY_LIKES && window.XY_LIKES[s.id]);
      return '<div class="row" data-i="' + i + '">' +
        '<span class="row-idx">' + String(start + i + 1).padStart(2, '0') + '</span>' +
        cover(album.picUrl || s.picUrl || s.cover, s.name, 80) +
        '<div class="row-main"><div class="row-t">' + esc(s.name) + songTags(s) + '</div>' +
        '<div class="row-s">' + esc(artists || '未知') + (album.name ? ' · ' + esc(album.name) : '') + '</div></div>' +
        '<span class="row-dur">' + X.fmtDur(s.dt || s.duration) + '</span>' +
        '<div class="row-act">' +
        '<button class="icon-btn sm row-menu" data-menu="' + i + '" title="更多"><svg class="ico"><use href="#i-more"></use></svg></button>' +
        '</div></div>';
    }).join('') + '</div>';
  }
  function songTags(song) {
    var out = '';
    if (song.fee === 1 || song.fee === 4) out += chip('VIP');
    if (song.mv) out += chip('MV');
    if (song.hr) out += chip('Hi-Res');
    return out ? '<span class="row-tags">' + out + '</span>' : '';
  }
  function bindSongs(root, songs, opts) {
    if (!root) return;
    opts = opts || {};
    root.__xySongs = songs;
    root.onclick = function (e) {
      var menuBtn = e.target.closest('[data-menu]');
      if (menuBtn) {
        e.preventDefault();
        e.stopPropagation();
        var ms = songs[+menuBtn.getAttribute('data-menu')];
        var mr = menuBtn.getBoundingClientRect();
        if (window.XY && window.XY.ContextMenu && window.XY.ContextMenu.open) {
          window.XY.ContextMenu.open(Math.round(mr.right), Math.round(mr.bottom + 6), ms);
        }
        return;
      }
      var like = e.target.closest('[data-like]');
      if (like) { toggleLike(songs[+like.getAttribute('data-like')], like); e.stopPropagation(); return; }
      var fav = e.target.closest('[data-fav]');
      if (fav) { Manage.addToPlaylist(songs[+fav.getAttribute('data-fav')]); e.stopPropagation(); return; }
      var add = e.target.closest('[data-add]');
      if (add) { Player.addToQueue(songs[+add.getAttribute('data-add')]); e.stopPropagation(); return; }
      var dl = e.target.closest('[data-dl]');
      if (dl) { Player.downloadSong(songs[+dl.getAttribute('data-dl')]); e.stopPropagation(); return; }
      var cmt = e.target.closest('[data-cmt]');
      if (cmt) { location.hash = '#/song/' + songs[+cmt.getAttribute('data-cmt')].id; e.stopPropagation(); return; }
      var row = e.target.closest('[data-i]');
      if (!row) return;
      e.__xyHandled = true;
      Player.playList(songs, +row.getAttribute('data-i'), { pauseFirst: true });
    };
  }
  function toggleLike(song, btn) {
    if (!song) return;
    var liked = !!(window.XY_LIKES && window.XY_LIKES[song.id]);
    if (!API.isLoggedIn()) {
      X.toast('登录后才能收藏歌曲', 'err');
      return;
    }
    API.api('/like', { id: song.id, like: !liked }).then(function () {
      window.XY_LIKES = window.XY_LIKES || {};
      window.XY_LIKES[song.id] = !liked;
      btn.classList.toggle('on', !liked);
      btn.innerHTML = '<svg class="ico"><use href="#i-heart' + (!liked ? '-fill' : '') + '"></use></svg>';
      X.toast(!liked ? '已收藏' : '已取消收藏');
    }).catch(function (e) { X.toast(errText(e), 'err'); });
  }

  /* 卡片：歌单 / 专辑 / 歌手 / MV / 电台 / 节目 / 用户 / 视频 */
  var CARD_KIND = {
    playlist: { href: '/playlist/', cover: function (p) { return p.picUrl || p.coverImgUrl || p.cover || ''; }, name: function (p) { return p.name || '未命名歌单'; }, sub: function (p) { return (p.creator && p.creator.nickname) || p.copywriter || ''; }, badge: function (p) { return p.playCount ? X.fmtCount(p.playCount) : (p.trackCount ? p.trackCount + ' 首' : ''); } },
    album: { href: '/album/', cover: function (p) { return p.picUrl || p.blurPicUrl || ''; }, name: function (p) { return p.name; }, sub: function (p) { return (p.artist && p.artist.name) || p.artistName || (p.artists && p.artists[0] && p.artists[0].name) || ''; }, badge: function (p) { return p.size ? p.size + ' 首' : ''; } },
    artist: { href: '/artist/', cover: function (p) { return p.picUrl || p.img1v1Url || p.avatar || ''; }, name: function (p) { return p.name || p.nickname; }, sub: function (p) { return p.alias && p.alias.length ? p.alias[0] : ''; }, artist: true },
    mv: { href: '/mv/', cover: function (p) { return p.cover || p.picUrl || p.imgurl || ''; }, name: function (p) { return p.name; }, sub: function (p) { return (p.artistName || (p.artist && p.artist.name)) || ''; }, badge: function (p) { return p.playCount ? X.fmtCount(p.playCount) : ''; } },
    video: { action: 'data-video', id: function (p) { return p.vid || p.videoId || p.id; }, cover: function (p) { return p.coverUrl || p.cover || ''; }, name: function (p) { return p.title || p.name; }, sub: function (p) { return (p.creator && p.creator.nickname) || ''; }, badge: function (p) { return p.playTime ? X.fmtCount(p.playTime) : ''; } },
    dj: { href: '/dj/', cover: function (p) { return p.picUrl || p.picURL || p.coverUrl || (p.dj && p.dj.picUrl) || ''; }, name: function (p) { return p.name || (p.dj && p.dj.nickname) || '电台'; }, sub: function (p) { return (p.dj && p.dj.nickname) || (p.category && p.category) || p.rcmdtext || ''; }, badge: function (p) { return p.programCount ? p.programCount + ' 期' : (p.playCount ? X.fmtCount(p.playCount) : ''); } },
    program: { href: '/program/', cover: function (p) { return p.coverUrl || (p.mainSong && (p.mainSong.al || p.mainSong.album) && (p.mainSong.al || p.mainSong.album).picUrl) || ''; }, name: function (p) { return p.name; }, sub: function (p) { return (p.radio && p.radio.name) || (p.dj && p.dj.nickname) || ''; }, badge: function (p) { return p.listenerCount ? X.fmtCount(p.listenerCount) : ''; } },
    voice: { action: 'data-voice', id: function (p) { return p.id; }, cover: function (p) { return p.coverImgUrl || p.cover || ''; }, name: function (p) { return p.name || p.title; }, sub: function (p) { return (p.user && p.user.nickname) || ''; } },
    user: { href: '/user/', cover: function (p) { return p.avatarUrl || p.avatar || ''; }, name: function (p) { return p.nickname || '用户'; }, sub: function (p) { return p.signature || ''; } },
    digital: { href: '/digital/', cover: function (p) { return p.coverUrl || p.picUrl || ''; }, name: function (p) { return p.albumName || p.name; }, sub: function (p) { return (p.artist && p.artist.name) || ''; }, badge: function (p) { return p.price ? '￥' + (p.price / 100).toFixed(0) : ''; } }
  };
  function cards(list, kind, opts) {
    opts = opts || {};
    var conf = CARD_KIND[kind] || CARD_KIND.playlist;
    if (!list || !list.length) return empty(opts.emptyText || '暂无内容');
    return '<div class="grid">' + list.map(function (p) {
      var name = conf.name(p) || '未命名';
      var inner = conf.artist
        ? '<div class="artist-cover">' + cover(conf.cover(p), name, 300) + '</div>'
        : cover(conf.cover(p), name, 300, conf.badge ? conf.badge(p) : '');
      var attrs = '';
      if (conf.href) attrs = ' href="#' + conf.href + (p.id != null ? p.id : '') + '"';
      else if (conf.action) attrs = ' href="javascript:void(0)" ' + conf.action + '="' + X.attr(conf.id(p)) + '"';
      else attrs = ' href="javascript:void(0)"';
      return '<a class="card"' + attrs + '>' + inner +
        '<div class="card-title"' + (conf.artist ? ' style="text-align:center"' : '') + '>' + esc(name) + '</div>' +
        (conf.sub && conf.sub(p) ? '<div class="card-sub">' + esc(String(conf.sub(p)).slice(0, 40)) + '</div>' : '') + '</a>';
    }).join('') + '</div>';
  }
  function grid(inner) { return '<div class="grid">' + inner + '</div>'; }

  /* ---------- JSON / 详情 ---------- */
  function jsonView(obj, max) {
    var text;
    try { text = JSON.stringify(obj, null, 2); } catch (e) { text = String(obj); }
    if (max && text.length > max) text = text.slice(0, max) + '\n…（已截断）';
    return '<pre class="api-out">' + esc(text) + '</pre>';
  }
  function kv(obj, fields) {
    var html = '';
    (fields || []).forEach(function (f) {
      var v = obj ? obj[f[0]] : null;
      if (v == null || v === '') return;
      if (typeof v === 'object') { try { v = JSON.stringify(v); } catch (e) { v = String(v); } }
      html += '<div class="kv-line"><span class="kv-k">' + esc(f[1] || f[0]) + '</span><span class="kv-v">' + esc(String(v).slice(0, 200)) + '</span></div>';
    });
    return html ? '<div class="kv">' + html + '</div>' : '';
  }

  /* ---------- 表单弹窗 ---------- */
  function formModal(opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      var fields = opts.fields || [];
      var html = '<div class="modal-head"><b>' + esc(opts.title || '填写信息') + '</b>' +
        (opts.desc ? '<span class="hint" style="margin-left:auto">' + esc(opts.desc) + '</span>' : '') +
        '<button class="icon-btn sm" data-close="1"><svg class="ico"><use href="#i-close"></use></svg></button></div>' +
        '<div class="modal-body">' + fields.map(function (f) {
          var id = 'fm_' + f.key;
          var label = '<label>' + esc(f.label || f.key) + (f.required ? ' *' : '') + '</label>';
          var input;
          if (f.type === 'textarea') input = '<textarea class="input" id="' + id + '" rows="' + (f.rows || 4) + '" placeholder="' + X.attr(f.placeholder || '') + '">' + esc(f.value || '') + '</textarea>';
          else if (f.type === 'select') input = '<select class="input" id="' + id + '">' + (f.options || []).map(function (o) {
            var val = typeof o === 'object' ? o.value : o;
            var text = typeof o === 'object' ? o.label : o;
            return '<option value="' + X.attr(val) + '"' + (String(val) === String(f.value) ? ' selected' : '') + '>' + esc(text) + '</option>';
          }).join('') + '</select>';
          else input = '<input class="input" id="' + id + '" type="' + (f.type || 'text') + '" value="' + X.attr(f.value || '') + '" placeholder="' + X.attr(f.placeholder || '') + '">';
          return '<div class="field">' + label + input + (f.tip ? '<div class="hint" style="font-size:11.5px">' + esc(f.tip) + '</div>' : '') + '</div>';
        }).join('') + '</div>' +
        '<div class="modal-foot"><button class="btn small" data-cancel="1">取消</button>' +
        '<button class="btn small solid" data-ok="1">' + esc(opts.okText || '确定') + '</button></div>';
      X.modal({
        html: html,
        onMount: function (box) {
          function done(v) { X.closeModal(); resolve(v); }
          box.querySelector('[data-close]').onclick = function () { done(null); };
          box.querySelector('[data-cancel]').onclick = function () { done(null); };
          var first = box.querySelector('input,textarea,select');
          if (first) setTimeout(function () { first.focus(); }, 60);
          box.querySelector('[data-ok]').onclick = function () {
            var out = {};
            for (var i = 0; i < fields.length; i++) {
              var f = fields[i];
              var node = box.querySelector('#fm_' + f.key);
              var v = node ? String(node.value || '').trim() : '';
              if (f.required && !v) { node.focus(); X.toast('请填写' + (f.label || f.key), 'err'); return; }
              if (v !== '') out[f.key] = v; else if (f.keepEmpty) out[f.key] = '';
            }
            done(out);
          };
        }
      });
    });
  }
  function ask(title, text, okText) { return X.confirm(title, text, okText); }

  /* ---------- 标签页 ---------- */
  function tabsHTML(items, active, attr) {
    attr = attr || 'data-tab';
    return '<div class="tabs">' + items.map(function (t) {
      return '<button ' + attr + '="' + X.attr(t[0]) + '" class="' + (t[0] === active ? 'on' : '') + '">' + esc(t[1]) + '</button>';
    }).join('') + '</div>';
  }
  function bindTabs(root, cb) {
    if (!root) return;
    root.onclick = function (e) {
      var b = e.target.closest('[data-tab]');
      if (!b) return;
      Array.prototype.forEach.call(root.children, function (x) { x.classList.remove('on'); });
      b.classList.add('on');
      cb(b.getAttribute('data-tab'));
    };
  }

  /* ---------- 分页 ---------- */
  function pagerHTML(hasMore, label) {
    return '<div class="load-more" style="text-align:center;padding:18px 0">' +
      (hasMore ? '<button class="btn small" data-more="1">加载更多</button>' : '<span class="hint">' + esc(label || '已经到底了') + '</span>') + '</div>';
  }

  /* ---------- 登录 / 请求守卫 ---------- */
  function requireLogin(msg) {
    if (API.isLoggedIn()) return true;
    X.toast(msg || '请先登录后使用', 'err');
    return false;
  }
  function withLogin(el, text) {
    if (API.isLoggedIn()) return false;
    el.innerHTML = pageHead('需要登录', 'SIGN IN') + needLogin(text);
    return true;
  }

  /* ---------- 当前上下文（用于接口参数自动填充） ---------- */
  function ctxValue(name) {
    var song = (window.Player && Player.state && Player.state.track) || null;
    var sess = API.getSession ? API.getSession() : {};
    var map = {
      id: song ? song.id : (sess.userId || ''),
      uid: sess.userId || '',
      userId: sess.userId || '',
      songid: song ? String(song.id) : '',
      id_song: song ? String(song.id) : '',
      pid: '',
      albumId: song && song.al ? song.al.id : '',
      artistId: song && song.ar && song.ar[0] ? song.ar[0].id : '',
      mvId: '',
      vid: ''
    };
    return map[name] != null ? String(map[name]) : '';
  }
  function fillParams(names) {
    var out = {};
    (names || []).forEach(function (n) { var v = ctxValue(n); if (v) out[n] = v; });
    return out;
  }

  /* ---------- 智能结果渲染：把任意接口返回变成可读内容 ---------- */
  function pickArray(body) {
    if (!body) return null;
    if (Array.isArray(body)) return body;
    var keys = ['songs', 'tracks', 'playlist', 'playlists', 'albums', 'artists', 'mvs', 'videos', 'djs', 'djRadios',
      'programs', 'comments', 'users', 'follow', 'followeds', 'data', 'list', 'records', 'items', 'voices', 'events',
      'hotComments', 'result', 'resources', 'song', 'rank'];
    for (var i = 0; i < keys.length; i++) {
      var v = body[keys[i]];
      if (Array.isArray(v) && v.length) return v;
    }
    return null;
  }
  function detectKind(arr, body) {
    if (!arr || !arr.length) return 'json';
    var s = arr[0] || {};
    if (s.ar || s.al || (s.artists && s.album) || s.dt) return 'song';
    if (s.coverImgUrl || s.playCount != null || s.trackCount != null) return 'playlist';
    if (s.picUrl && (s.artist || s.artistId) && s.size != null) return 'album';
    if (s.picUrl && (s.alias || s.albumSize != null)) return 'artist';
    if (s.cover && s.playCount != null) return 'mv';
    if (s.coverUrl && s.duration != null && s.mainSong) return 'program';
    if (s.coverUrl && s.radio) return 'program';
    if (s.picUrl && (s.programCount != null || s.categoryId != null)) return 'dj';
    if (s.nickname || s.avatarUrl) return 'user';
    if (s.content && (s.user || s.time != null)) return 'comment';
    return 'json';
  }
  function renderResult(body, opts) {
    opts = opts || {};
    var arr = pickArray(body);
    if (!arr) return '';
    var kind = opts.kind || detectKind(arr, body);
    if (kind === 'json') return '';
    if (kind === 'song') return '<div data-result-songs="1">' + songRows(arr.slice(0, 200)) + '</div>';
    return cards(arr.slice(0, 120), kind === 'comment' ? 'user' : kind);
  }
  function mountResult(root, body, opts) {
    var arr = pickArray(body);
    if (!arr) return false;
    var kind = (opts && opts.kind) || detectKind(arr, body);
    if (kind === 'song') { bindSongs(root.querySelector('[data-result-songs]'), arr.slice(0, 200)); return true; }
    return kind !== 'json';
  }

  window.XK = {
    X: X, esc: esc, attr: X.attr, get: get, post: post, raw: raw,
    toast: function (msg, type, ms) { X.toast(msg, type, ms); },
    jsonModal: function (obj, title) {
      X.modal({
        html: '<div class="modal-head"><b>' + esc(title || '接口返回') + '</b><button class="icon-btn sm" data-close="1"><svg class="ico"><use href="#i-close"></use></svg></button></div>' +
          '<div class="modal-body" style="padding:0"><pre class="api-out" style="max-height:60vh;margin:0">' + esc(JSON.stringify(obj, null, 2).slice(0, 60000)) + '</pre></div>',
        onMount: function (m) { m.querySelector('[data-close]').onclick = function () { X.closeModal(); }; }
      });
    }, isOkCode: isOkCode, errText: errText, isLoginError: isLoginError,
    later: later, every: every, clearAll: clearAll,
    loading: loading, empty: empty, needLogin: needLogin, pageHead: pageHead, sec: sec, cover: cover, chip: chip,
    songRows: songRows, bindSongs: bindSongs, toggleLike: toggleLike, cards: cards, grid: grid, CARD_KIND: CARD_KIND,
    jsonView: jsonView, kv: kv, formModal: formModal, ask: ask,
    tabsHTML: tabsHTML, bindTabs: bindTabs, pagerHTML: pagerHTML,
    requireLogin: requireLogin, withLogin: withLogin,
    ctxValue: ctxValue, fillParams: fillParams,
    pickArray: pickArray, detectKind: detectKind, renderResult: renderResult, mountResult: mountResult
  };
})();