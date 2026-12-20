/* Undula · 页面 */
(function () {
  'use strict';
  var X = window.XY;
  var esc = X.esc;

  var timers = [];
  function later(fn, ms) { var t = setTimeout(fn, ms); timers.push(t); return t; }
  function clearTimers() { timers.forEach(clearTimeout); timers = []; }

  function get(path, params) {
    return API.api(path, params);
  }
  // 首页数据在启动 ∞ 阶段已经预取，命中缓存直接复用，保证进入首页时内容已就绪
  function homeGet(path, params) {
    var pref = window.__HOME_PREFETCH__;
    if (pref && pref[path]) return pref[path];
    return get(path, params);
  }
  function guard(err, el) {
    if (!err) return;
    if (err.code === 301) return { needLogin: true };
    if (el && !el.isConnected) return null; // 页面已切走，不再提示
    X.errorDialog('加载失败', err);
    return null;
  }
  function needLogin(text) {
    return '<div class="empty"><div class="glyph">U</div>' + (text || '此功能需要登录后使用') +
      '<div style="margin-top:16px"><a class="btn small" href="#/login">前往登录</a></div></div>';
  }
  function loadingHTML() {
    return '<div class="loading-line"><i></i>正在拾取…</div>';
  }

  function sec(title, en, more, body) {
    return '<section class="sec"><div class="sec-head"><h2>' + esc(title) + '</h2>' +
      (en ? '<span class="en">' + esc(en) + '</span>' : '') +
      (more ? '<a class="more" href="' + more + '">更多<svg class="ico" style="width:14px;height:14px"><use href="#i-chevron"></use></svg></a>' : '') +
      '</div>' + body + '</section>';
  }

  function playlistCard(p) {
    var id = p.id || p.creativeId;
    var cover = p.picUrl || p.coverImgUrl || p.cover || '';
    var name = p.name || p.title || '未命名歌单';
    var count = p.playCount || p.playcount;
    return '<a class="card" href="#/playlist/' + id + '">' + X.cover(cover, { size: 300, title: name, badge: count ? X.fmtCount(count) : '' }) +
      '<div class="card-title">' + esc(name) + '</div>' +
      (p.creator || p.copywriter ? '<div class="card-sub">' + esc(p.copywriter || (p.creator && p.creator.nickname) || '') + '</div>' : '') +
      '</a>';
  }

  function albumCard(a) {
    return '<a class="card" href="#/album/' + a.id + '">' + X.cover(a.picUrl, { size: 300, title: a.name }) +
      '<div class="card-title">' + esc(a.name) + '</div>' +
      '<div class="card-sub">' + esc((a.artist && a.artist.name) || a.artistName || '') + '</div></a>';
  }

  function artistCard(a) {
    return '<a class="card" href="#/artist/' + a.id + '"><div class="artist-cover">' + X.cover(a.picUrl || a.img1v1Url, { size: 300, title: a.name }) + '</div>' +
      '<div class="card-title" style="text-align:center">' + esc(a.name) + '</div></a>';
  }

  function tagsFor(song) {
    var out = '';
    if (song.fee === 1 || song.fee === 4) out += '<span class="tag">VIP</span>';
    if (song.mv) out += '<span class="tag">MV</span>';
    if (song.hr) out += '<span class="tag">Hi-Res</span>';
    return out ? '<span class="row-tags">' + out + '</span>' : '';
  }

  function songsHTML(songs, opts) {
    opts = opts || {};
    if (!songs || !songs.length) return '<div class="empty">暂无曲目</div>';
    return '<div class="rows">' + songs.map(function (s, i) {
      var artists = (s.ar || s.artists || []).map(function (a) { return a.name; }).join(' / ');
      var album = s.al || s.album || {};
      var liked = (window.Fav && window.Fav.has(s.id)) || (window.XY_LIKES && window.XY_LIKES[s.id]);
      return '<div class="row" data-i="' + i + '">' +
        '<span class="row-idx">' + String(i + 1).padStart(2, '0') + '</span>' +
        X.cover(album.picUrl || s.picUrl, { size: 80, title: s.name }) +
        '<div class="row-main"><div class="row-t">' + esc(s.name) + tagsFor(s) + '</div>' +
        '<div class="row-s">' + esc(artists || '未知') + (album.name ? ' · ' + esc(album.name) : '') + '</div></div>' +
        '<span class="row-dur">' + X.fmtDur(s.dt || s.duration) + '</span>' +
        '<div class="row-act">' +
        (opts.owner ? '<button class="icon-btn sm" data-rm="' + i + '" title="从歌单移除"><svg class="ico"><use href="#i-trash"></use></svg></button>' : '') +
        '<button class="icon-btn sm row-menu" data-menu="' + i + '" title="更多"><svg class="ico"><use href="#i-more"></use></svg></button>' +
        '</div></div>';
    }).join('') + '</div>';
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
      var rm = e.target.closest('[data-rm]');
      if (rm && opts.pid) {
        var rs = songs[+rm.getAttribute('data-rm')];
        X.confirm('移出歌单', '确定把《' + esc(rs.name) + '》从歌单中移除吗？', '移除').then(function (ok) {
          if (!ok) return;
          window.Manage.removeTrack(opts.pid, rs.id).then(function () {
            X.toast('已移除');
            if (window.Views && location.hash.indexOf('#/playlist/') === 0) window.Views.playlist(document.querySelector('#view .view-page'), { id: opts.pid });
          }).catch(function (err) { X.toast(err.message || '移除失败', 'err'); });
        });
        e.stopPropagation();
        return;
      }
      var fav = e.target.closest('[data-fav]');
      if (fav) { window.Manage.addToPlaylist(songs[+fav.getAttribute('data-fav')]); e.stopPropagation(); return; }
      var add = e.target.closest('[data-add]');
      if (add) { Player.addToQueue(songs[+add.getAttribute('data-add')]); e.stopPropagation(); return; }
      var dl = e.target.closest('[data-dl]');
      if (dl) { Player.downloadSong(songs[+dl.getAttribute('data-dl')]); e.stopPropagation(); return; }
      var like = e.target.closest('[data-like]');
      if (like) {
        var s = songs[+like.getAttribute('data-like')];
        if (!API.isLoggedIn()) {
          X.toast('登录后才能收藏歌曲', 'err');
          e.stopPropagation();
          return;
        }
        var likedNow = !!(window.XY_LIKES && window.XY_LIKES[s.id]);
        API.api('/like', { id: s.id, like: !likedNow }).then(function () {
          window.XY_LIKES = window.XY_LIKES || {};
          window.XY_LIKES[s.id] = !likedNow;
          like.classList.toggle('on', !likedNow);
          like.innerHTML = '<svg class="ico"><use href="#i-heart' + (!likedNow ? '-fill' : '') + '"></use></svg>';
          X.toast(!likedNow ? '已收藏' : '已取消收藏');
        }).catch(function (err) { X.toast(err.message, 'err'); });
        e.stopPropagation();
        return;
      }
      var cmt = e.target.closest('[data-cmt]');
      if (cmt) {
        var cs = songs[+cmt.getAttribute('data-cmt')];
        location.hash = '#/song/' + cs.id;
        e.stopPropagation();
        return;
      }
      var row = e.target.closest('[data-i]');
      if (!row) return;
      e.__xyHandled = true;
      Player.playList(songs, +row.getAttribute('data-i'), { pauseFirst: true });
    };
  }

  function detailHead(cover, kicker, title, meta, desc) {
    return '<div class="detail-head">' +
      '<div class="detail-cover">' + X.cover(cover, { size: 400, title: title }) + '</div>' +
      '<div class="detail-main"><div class="detail-kicker">' + esc(kicker) + '</div>' +
      '<h1 class="detail-title">' + esc(title) + '</h1>' +
      '<div class="detail-meta">' + meta + '</div>' +
      '<div class="detail-actions">' +
      '<button class="btn solid" data-playall="1"><svg class="ico" style="width:16px;height:16px"><use href="#i-play"></use></svg>播放全部</button>' +
      '<button class="btn" data-favall="1"><svg class="ico" style="width:16px;height:16px"><use href="#i-heart"></use></svg>收藏</button>' +
      '<button class="btn" data-queueall="1"><svg class="ico" style="width:16px;height:16px"><use href="#i-plus"></use></svg>入列</button>' +
      '</div>' +
      (desc ? '<div class="detail-desc" data-desc="1">' + esc(desc) + '</div>' : '') +
      '</div></div>';
  }

  /* ---------- 首页 ---------- */
  var views = {};

  views.home = async function (el) {
    /* 本地模式：发现页直接变成本地音乐库，避免用户还要多点一层 */
    if (X.cfg().sourceMode === 'local' && window.XY.Local && XY.Local.available()) {
      return views.local(el);
    }
    el.innerHTML = '<div class="hero" id="hero"><div class="banner-track" id="bannerTrack"></div><div class="banner-dots" id="bannerDots"></div></div>' +
      sec('推荐歌单', 'PLAYLIST', '#/square', '<div class="grid playlists" id="homePl">' + skeletonCards(8) + '</div>') +
      sec('新声入耳', 'NEW', '', '<div id="homeNew">' + loadingHTML() + '</div>') +
      sec('推荐影像', 'MV', '', '<div class="grid videos" id="homeMv">' + skeletonCards(3, 'video') + '</div>') +
      sec('排行榜', 'TOPLIST', '#/rank', '<div class="rank-grid" id="homeRank">' + loadingHTML() + '</div>') +
      sec('新碟上架', 'ALBUM', '', '<div class="grid albums" id="homeAlbum">' + skeletonCards(6) + '</div>');

    var hero = el.querySelector('#hero');
    await Promise.all([loadBanner(el), loadHomePlaylists(el), loadHomeNew(el), loadHomeMv(el), loadHomeRank(el), loadHomeAlbums(el)]);
  };

  function skeletonCards(n, type) {
    var out = '';
    for (var i = 0; i < n; i++) {
      out += '<div class="card"><div class="skel cover"></div><div class="skel line"></div><div class="skel line" style="width:60%"></div></div>';
    }
    return out;
  }

  async function loadBanner(el) {
    try {
      var body = await homeGet('/banner', { type: 0 });
      var list = (body && body.banners) || [];
      if (!list.length) { el.querySelector('#hero').style.display = 'none'; return; }
      var track = el.querySelector('#bannerTrack');
      var dots = el.querySelector('#bannerDots');
      track.innerHTML = list.map(function (b) {
        var title = b.typeTitle || b.title || 'Undula';
        return '<div class="banner-item"><img src="' + X.attr(X.picUrl(b.imageUrl, 1200)) + '" alt="" referrerpolicy="no-referrer">' +
          '<div class="banner-cap"><h3>' + esc(title) + '</h3><p>' + esc(b.song ? (b.song.name + ' · ' + (b.song.artists || []).map(function (a) { return a.name; }).join('/')) : '') + '</p></div></div>';
      }).join('');
      dots.innerHTML = list.map(function (_, i) { return '<i data-b="' + i + '" class="' + (i === 0 ? 'on' : '') + '"></i>'; }).join('');
      var index = 0;
      function show(i) {
        index = i;
        track.style.transform = 'translateX(-' + (i * 100) + '%)';
        Array.prototype.forEach.call(dots.children, function (d, k) { d.classList.toggle('on', k === i); });
      }
      dots.onclick = function (e) { var d = e.target.closest('[data-b]'); if (d) show(+d.getAttribute('data-b')); };
      if (list.length > 1) later(function tick() { show((index + 1) % list.length); later(tick, 6000); }, 6000);
    } catch (e) { /* 忽略 banner 失败 */ }
  }

  async function loadHomePlaylists(el) {
    try {
      var body = await homeGet('/personalized', { limit: 12 });
      var list = (body && body.result) || [];
      el.querySelector('#homePl').innerHTML = list.map(playlistCard).join('');
    } catch (e) { el.querySelector('#homePl').innerHTML = '<div class="empty">歌单加载失败</div>'; }
  }

  async function loadHomeNew(el) {
    try {
      var body = await homeGet('/personalized/newsong', { limit: 12 });
      var list = ((body && body.result) || []).map(function (r) {
        var s = r.song || r;
        return Object.assign({}, s, { id: r.id || s.id, picUrl: r.picUrl || (s.al && s.al.picUrl) });
      });
      var box = el.querySelector('#homeNew');
      box.innerHTML = songsHTML(list);
      bindSongs(box, list);
    } catch (e) { el.querySelector('#homeNew').innerHTML = '<div class="empty">加载失败</div>'; }
  }

  async function loadHomeMv(el) {
    try {
      var body = await homeGet('/personalized/mv', {});
      var list = (body && body.result) || [];
      el.querySelector('#homeMv').innerHTML = list.slice(0, 4).map(function (m) {
        return '<a class="card" href="#/video"><div class="cover" style="aspect-ratio:16/9">' +
          (m.cover ? '<img src="' + X.attr(X.picUrl(m.cover, 500)) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' : '') +
          '<span class="cover-fallback">' + esc(X.fallbackChar(m.name)) + '</span><span class="badge">' + X.fmtCount(m.playCount) + '</span></div>' +
          '<div class="card-title">' + esc(m.name) + '</div><div class="card-sub">' + esc(m.artistName || '') + '</div></a>';
      }).join('');
    } catch (e) {}
  }

  async function loadHomeRank(el) {
    try {
      var body = await homeGet('/toplist', {});
      var list = (body && body.list) || [];
      el.querySelector('#homeRank').innerHTML = list.slice(0, 6).map(function (t) {
        var tracks = (t.tracks || []).slice(0, 3).map(function (s, i) {
          return '<li><i>' + (i + 1) + '</i>' + esc(s.name) + ' - ' + esc((s.ar || []).map(function (a) { return a.name; }).join('/')) + '</li>';
        }).join('');
        return '<div class="rank-card" data-go="#/playlist/' + t.id + '">' + X.cover(t.coverImgUrl, { size: 200, title: t.name }) +
          '<div class="rank-info"><b>' + esc(t.name) + '</b><ol>' + tracks + '</ol></div></div>';
      }).join('');
    } catch (e) { el.querySelector('#homeRank').innerHTML = '<div class="empty">榜单加载失败</div>'; }
  }

  async function loadHomeAlbums(el) {
    try {
      var body = await homeGet('/album/newest', {});
      var list = (body && body.albums) || [];
      el.querySelector('#homeAlbum').innerHTML = list.slice(0, 12).map(albumCard).join('');
    } catch (e) {}
  }

  /* ---------- 搜索 ---------- */
  views.search = async function (el, q) {
    var keyword = q.q || '';
    var TYPES = [
      { id: 1, label: '单曲' },
      { id: 100, label: '歌手' },
      { id: 10, label: '专辑' },
      { id: 1000, label: '歌单' },
      { id: 1004, label: 'MV' },
      { id: 1014, label: '视频' },
      { id: 1009, label: '电台' },
      { id: 1002, label: '用户' },
      { id: 1006, label: '歌词' },
      { id: 2000, label: '声音' }
    ];
    var LIMIT = 30;
    el.innerHTML = '<div class="page-head"><h1>搜索</h1><span class="sub">SEARCH</span></div>' +
      '<div class="searchbox searchbox-with-go"><svg class="ico"><use href="#i-search"></use></svg>' +
      '<input id="sInput" type="search" placeholder="搜索歌曲、歌手、专辑、歌单、MV、视频、电台、用户、歌词与声音" value="' + X.attr(keyword) + '" autocomplete="off">' +
      '<button class="search-go" id="sGo" type="button" aria-label="搜索"><svg class="ico"><use href="#i-search"></use></svg><span>搜索</span></button></div>' +
      '<div class="chips" id="sHistory" style="margin-top:10px"></div>' +
      '<div class="hot-list" id="hotList"></div>' +
      '<div id="sResult"><div class="empty" style="padding-top:70px"><div class="glyph">寻</div>输入关键词搜索歌曲<br><span style="font-size:11px">单曲 / 歌手 / 专辑 / 歌单 / MV / 视频 / 电台 / 用户 / 歌词 / 声音</span></div></div>';

    var input = el.querySelector('#sInput');
    var result = el.querySelector('#sResult');
    var hotBox = el.querySelector('#hotList');
    var currentType = 1;
    var page = { kw: '', type: 1, items: [], done: true, loading: false, lyrics: false };

    // 默认搜索关键词
    get('/search/default', {}).then(function (body) {
      var d = (body && body.data) || {};
      var kw = d.showKeyword || d.realkeyword || '';
      if (kw) {
        input.placeholder = '默认推荐：' + kw;
        var tip = document.createElement('button');
        tip.className = 'chip';
        tip.style.marginTop = '10px';
        tip.textContent = '默认关键词：' + kw;
        tip.onclick = function () { input.value = kw; doSearch(kw, false); };
        hotBox.parentNode.insertBefore(tip, hotBox.nextSibling);
      }
    }).catch(function () {});

    get('/search/hot/detail', {}).then(function (body) {
      var list = (body && body.data) || [];
      hotBox.innerHTML = list.slice(0, 12).map(function (h) { return '<button data-hot="' + X.attr(h.searchWord) + '">' + esc(h.searchWord) + '</button>'; }).join('');
      hotBox.onclick = function (e) {
        var b = e.target.closest('[data-hot]');
        if (b) { input.value = b.getAttribute('data-hot'); doSearch(b.getAttribute('data-hot'), false); }
      };
    }).catch(function () { hotBox.innerHTML = ''; });

    /* 只在点击「搜索」按钮时请求，输入过程不触发任何搜索（避免每敲一个字都打接口） */
    input.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      input.blur();
      var kw = (input.value || '').trim();
      if (!kw) { input.focus(); X.toast('请输入要搜索的关键词', '', 1600); return; }
      doSearch(kw, true);
    });

    /* 搜索按钮：点击立即搜索；输入框为空时提示并聚焦 */
    var goBtn = el.querySelector('#sGo');
    if (goBtn) goBtn.onclick = function () {
      var kw = (input.value || '').trim();
      if (!kw) { input.focus(); X.toast('请输入要搜索的关键词', '', 1600); return; }
      doSearch(kw, true);
    };

    function tabsHTML(type) {
      return TYPES.map(function (x) {
        return '<button data-t="' + x.id + '" class="' + (type === x.id ? 'on' : '') + '">' + x.label + '</button>';
      }).join('');
    }

    function paintHistory() {
      var box = el.querySelector('#sHistory');
      if (!box) return;
      var list = (window.History && History.searches()) || [];
      if (!list.length) { box.innerHTML = ''; box.style.display = 'none'; return; }
      box.style.display = '';
      box.innerHTML = '<span class="hist-label">最近搜索</span><div class="hist-chips">' +
        list.map(function (k) {
          return '<span class="hist-chip" data-hist="' + X.attr(k) + '">' + esc(k) + '</span>';
        }).join('') + '</div>';
      box.onclick = function (e) {
        var chip = e.target.closest('[data-hist]');
        if (!chip) return;
        var kw = chip.getAttribute('data-hist');
        input.value = kw;
        doSearch(kw, true);
      };
    }
    paintHistory();

    function doSearch(kw, record) {
      if (!kw) return;
      // 只有点击「搜索」按钮（record === true）才写入搜索历史，避免输入联想时把半截关键词存进历史
      if (record && window.History) { History.addSearch(kw); paintHistory(); }
      try { history.replaceState(null, '', '#/search?q=' + encodeURIComponent(kw)); } catch (e) {}
      page = { kw: kw, type: currentType, items: [], done: true, loading: false, lyrics: false };
      result.innerHTML = '<div class="tabs" id="sTabs">' + tabsHTML(currentType) + '</div><div id="sList">' + loadingHTML() + '</div>';
      el.querySelector('#sTabs').onclick = function (e) {
        var b = e.target.closest('[data-t]');
        if (!b) return;
        currentType = +b.getAttribute('data-t');
        el.querySelector('#sTabs').innerHTML = tabsHTML(currentType);
        page = { kw: kw, type: currentType, items: [], done: true, loading: false, lyrics: false };
        loadPage(false);
      };
      loadPage(false);
    }

    async function loadPage(more) {
      if (page.loading) return;
      if (more && page.done) return;
      page.loading = true;
      var box = el.querySelector('#sList');
      if (!box) { page.loading = false; return; }
      var offset = more ? page.items.length : 0;
      if (!more) box.innerHTML = loadingHTML();

      function finish(items, lyricsMode) {
        page.items = more ? page.items.concat(items) : items;
        page.lyrics = !!lyricsMode;
        page.done = items.length < LIMIT;
        page.loading = false;
        paint();
      }

      try {
        if (page.type === 2000) {
          var vb = await get('/search', { keywords: page.kw, type: 2000, limit: LIMIT, offset: offset });
          var resources = (vb && vb.data && vb.data.resources) || [];
          finish(resources, false);
          return;
        }
        var body = await get('/cloudsearch', { keywords: page.kw, type: page.type, limit: LIMIT, offset: offset });
        var r = (body && body.result) || {};
        var items = [];
        var lyricsMode = false;
        if (page.type === 1) items = r.songs || [];
        else if (page.type === 100) items = r.artists || [];
        else if (page.type === 10) items = r.albums || [];
        else if (page.type === 1000) items = r.playlists || [];
        else if (page.type === 1004) items = r.mvs || [];
        else if (page.type === 1014) items = r.videos || [];
        else if (page.type === 1009) items = r.djRadios || [];
        else if (page.type === 1002) items = r.userprofiles || [];
        else if (page.type === 1006) {
          if (r.lyrics && r.lyrics.length) { items = r.lyrics; lyricsMode = true; }
          else items = r.songs || [];
        }
        finish(items, lyricsMode);
      } catch (e) {
        page.loading = false;
        if (!more) box.innerHTML = '<div class="empty">没有找到「' + esc(page.kw) + '」</div>';
        else X.toast('加载失败，请稍后重试', 'err');
      }
    }

    function paint() {
      var box = el.querySelector('#sList');
      if (!box) return;
      var items = page.items;
      var html = renderItems(page.type, items, page.lyrics);

      var foot = '';
      if (items.length) {
        if (page.done) {
          foot = '<div class="load-more"><span class="hint">已显示全部 ' + items.length + ' 项</span></div>';
        } else {
          foot = '<div class="load-more"><button class="btn" id="sMore" type="button">加载下一页</button>' +
            '<span class="hint">已显示 ' + items.length + ' 项</span></div>';
        }
      }
      box.innerHTML = html + foot;
      var moreBtn = box.querySelector('#sMore');
      if (moreBtn) moreBtn.onclick = function () {
        moreBtn.disabled = true;
        moreBtn.textContent = '加载中…';
        loadPage(true);
      };
      if (page.type === 1 || (page.type === 1006 && !page.lyrics)) bindSongs(box, items);
      if (page.type === 2000) bindVoice(box, items);
    }

    function renderItems(type, items, lyricsMode) {
      var empty = function (label) { return '<div class="empty">暂无' + label + '结果</div>'; };
      if (!items.length) return empty('');
      if (type === 1) return songsHTML(items);
      if (type === 100) return '<div class="grid artists">' + items.map(artistCard).join('') + '</div>';
      if (type === 10) return '<div class="grid albums">' + items.map(albumCard).join('') + '</div>';
      if (type === 1000) return '<div class="grid playlists">' + items.map(playlistCard).join('') + '</div>';
      if (type === 1004) {
        return '<div class="grid videos">' + items.map(function (m) {
          return '<div class="card" data-mv="' + m.id + '"><div class="cover" style="aspect-ratio:16/9">' +
            (m.cover ? '<img src="' + X.attr(X.picUrl(m.cover, 500)) + '" loading="lazy" referrerpolicy="no-referrer">' : '') +
            '<span class="cover-fallback">' + esc(X.fallbackChar(m.name)) + '</span>' +
            (m.playCount ? '<span class="badge">' + X.fmtCount(m.playCount) + '</span>' : '') + '</div>' +
            '<div class="card-title">' + esc(m.name) + '</div><div class="card-sub">' + esc(m.artistName || '') + '</div></div>';
        }).join('') + '</div>';
      }
      if (type === 1014) {
        return '<div class="grid videos">' + items.map(function (v) {
          return '<div class="card" data-video="' + (v.vid || v.id) + '"><div class="cover" style="aspect-ratio:16/9">' +
            (v.coverUrl ? '<img src="' + X.attr(X.picUrl(v.coverUrl, 500)) + '" loading="lazy" referrerpolicy="no-referrer">' : '') +
            '<span class="cover-fallback">' + esc(X.fallbackChar(v.title)) + '</span></div>' +
            '<div class="card-title">' + esc(v.title) + '</div><div class="card-sub">' + esc(v.creator && v.creator.nickname || '') + '</div></div>';
        }).join('') + '</div>';
      }
      if (type === 1009) {
        return '<div class="grid playlists">' + items.map(function (d) {
          return '<a class="card" href="#/radio/' + d.id + '">' + X.cover(d.picUrl, { size: 300, title: d.name }) +
            '<div class="card-title">' + esc(d.name) + '</div><div class="card-sub">' + esc(d.dj && d.dj.nickname || '') + '</div></a>';
        }).join('') + '</div>';
      }
      if (type === 1002) {
        return '<div class="rows">' + items.map(function (u) {
          return '<a class="row" href="#/user/' + (u.userId || '') + '"><div class="avatar-sm">' + X.cover(u.avatarUrl, { size: 60, title: u.nickname }) + '</div>' +
            '<div class="row-main"><div class="row-t">' + esc(u.nickname) + '</div><div class="row-s">' + esc(u.signature || '') + '</div></div></a>';
        }).join('') + '</div>';
      }
      if (type === 1006) {
        if (lyricsMode) {
          return '<div class="rows">' + items.map(function (l) {
            return '<div class="row"><div class="row-main"><div class="row-t">' + esc(l.name || l.lyric || '') + '</div>' +
              '<div class="row-s">' + esc((l.ar || []).map(function (a) { return a.name; }).join('/')) + '</div></div></div>';
          }).join('') + '</div>';
        }
        return '<div class="hint" style="padding:6px 0 10px">网易云歌词搜索未返回独立歌词条目，已回退展示相关单曲。</div>' + songsHTML(items);
      }
      if (type === 2000) {
        return '<div class="grid playlists">' + items.map(function (v, i) {
          var ui = v.uiElement || {};
          var title = (ui.mainTitle && ui.mainTitle.title) || '声音';
          var img = (ui.image && ui.image.imageUrl) || '';
          return '<div class="card" data-voice="' + i + '">' + X.cover(img, { size: 300, title: title }) +
            '<div class="card-title">' + esc(title.replace(/^声音[:：]\s*/, '')) + '</div>' +
            '<div class="card-sub">' + esc((ui.subTitle && ui.subTitle.title) || '播客声音') + '</div></div>';
        }).join('') + '</div>';
      }
      return empty('');
    }

    function bindVoice(box, list) {
      box.onclick = function (e) {
        var c = e.target.closest('[data-voice]');
        if (!c) return;
        var v = list[+c.getAttribute('data-voice')];
        var song = v && v.baseInfo && (v.baseInfo.mainSong || v.baseInfo.song);
        if (song && song.id) Player.playSong(song);
        else X.toast('该声音暂无法直接播放');
      };
    }

    if (keyword) doSearch(keyword, false);
  };

  /* 歌单曲目：分页拉全，不设数量上限 */
  async function fetchAllTracks(id, total) {
    var out = [];
    var limit = 500;
    var offset = 0;
    for (var guard = 0; guard < 200; guard++) {
      var res = await get('/playlist/track/all', { id: id, limit: limit, offset: offset });
      var list = (res && res.songs) || [];
      out = out.concat(list);
      if (list.length < limit) break;
      if (total && out.length >= total) break;
      offset += limit;
    }
    return out;
  }

  /* ---------- 歌单 ---------- */
  views.playlist = async function (el, q) {
    el.innerHTML = loadingHTML();
    try {
      var body = await get('/playlist/detail', { id: q.id });
      var p = body.playlist || {};
      var me = API.getSession().userId;
      var owner = !!(me && p.creator && p.creator.userId === me);
      var songs = [];
      try {
        songs = await fetchAllTracks(q.id, p.trackCount);
      } catch (e) {
        songs = (p.tracks || []).map(function (t) { return t; });
      }
      var creator = p.creator || {};
      el.innerHTML = detailHead(p.coverImgUrl, 'PLAYLIST', p.name,
        '<a class="avatar-sm" href="#/user/' + (creator.userId || '') + '">' + X.cover(creator.avatarUrl, { size: 60, title: creator.nickname }) + '</a>' +
        '<a href="#/user/' + (creator.userId || '') + '">' + esc(creator.nickname || '') + '</a>' +
        '<span>' + X.fmtDate(p.createTime) + ' 创建</span>' +
        '<span>' + (p.trackCount || songs.length) + ' 首</span>' +
        '<span>播放 ' + X.fmtCount(p.playCount) + '</span>' +
        '<span>收藏 ' + X.fmtCount(p.subscribedCount || 0) + '</span>',
        p.description) +
        '<div class="detail-tabs" id="plTabs"><button class="on" data-pt="songs">歌曲</button><button data-pt="cmt">评论 ' + (p.commentCount || '') + '</button><button data-pt="subs">收藏者</button></div>' +
        '<div id="plBody"></div>';

      var bodyEl = el.querySelector('#plBody');
      var favBtn = el.querySelector('[data-favall]');
      var subscribed = !!p.subscribed;
      function paintFav() {
        if (!favBtn) return;
        favBtn.classList.toggle('solid', !subscribed);
        favBtn.innerHTML = '<svg class="ico" style="width:16px;height:16px"><use href="#i-heart' + (subscribed ? '-fill' : '') + '"></use></svg>' + (subscribed ? '已收藏' : '收藏');
      }
      paintFav();
      if (favBtn) favBtn.onclick = function () {
        if (!API.isLoggedIn()) { X.toast('登录后可收藏歌单'); return; }
        var next = !subscribed;
        window.Manage.subscribe(q.id, next).then(function () {
          subscribed = next; paintFav(); X.toast(next ? '已收藏歌单' : '已取消收藏');
        }).catch(function (e) { X.toast(e.message || '操作失败', 'err'); });
      };

      if (owner) {
        var acts = el.querySelector('.detail-actions');
        var editBtn = document.createElement('button');
        editBtn.className = 'btn';
        editBtn.textContent = '编辑歌单';
        editBtn.onclick = function () { window.Manage.editPlaylist(p); };
        var delBtn = document.createElement('button');
        delBtn.className = 'btn';
        delBtn.textContent = '删除歌单';
        delBtn.onclick = function () { window.Manage.deletePlaylist(q.id); };
        acts.appendChild(editBtn);
        acts.appendChild(delBtn);
      }

      function renderSongs(keyword) {
        var kw = String(keyword || '').trim().toLowerCase();
        var list = !kw ? songs : songs.filter(function (s) {
          var ar = (s.ar || s.artists || []).map(function (a) { return a.name; }).join(' ');
          return String(s.name || '').toLowerCase().indexOf(kw) >= 0 || ar.toLowerCase().indexOf(kw) >= 0;
        });
        bodyEl.innerHTML = '<div class="searchbox" style="max-width:430px;height:38px;margin:0 0 12px">' +
          '<svg class="ico"><use href="#i-search"></use></svg>' +
          '<input id="plFilter" placeholder="在本歌单内搜索歌名 / 歌手" value="' + X.attr(keyword || '') + '"></div>' +
          '<div id="plRows">' + (list.length ? songsHTML(list, { owner: owner }) : '<div class="empty">没有匹配的歌曲</div>') + '</div>';
        var rows = bodyEl.querySelector('#plRows');
        bindSongs(rows, list, { pid: q.id, owner: owner });
        var inp = bodyEl.querySelector('#plFilter');
        inp.oninput = function () {
          var k = this.value;
          var filtered = !k.trim() ? songs : songs.filter(function (x) {
            var ar = (x.ar || x.artists || []).map(function (a) { return a.name; }).join(' ');
            return String(x.name || '').toLowerCase().indexOf(k.trim().toLowerCase()) >= 0 || ar.toLowerCase().indexOf(k.trim().toLowerCase()) >= 0;
          });
          rows.innerHTML = filtered.length ? songsHTML(filtered, { owner: owner }) : '<div class="empty">没有匹配的歌曲</div>';
          bindSongs(rows, filtered, { pid: q.id, owner: owner });
        };
      }
      renderSongs('');
      el.querySelector('[data-desc]') && (el.querySelector('[data-desc]').onclick = function () { this.classList.toggle('open'); });
      el.querySelector('[data-playall]').onclick = function () { Player.playList(songs, 0); };
      el.querySelector('[data-queueall]').onclick = function () { Player.addToQueue(songs); };

      el.querySelector('#plTabs').onclick = function (e) {
        var b = e.target.closest('[data-pt]');
        if (!b) return;
        Array.prototype.forEach.call(this.children, function (c) { c.classList.remove('on'); });
        b.classList.add('on');
        var t = b.getAttribute('data-pt');
        if (t === 'songs') {
          renderSongs('');
        } else if (t === 'cmt') {
          bodyEl.innerHTML = '<div id="cmtBox">' + loadingHTML() + '</div>';
          loadComments(bodyEl.querySelector('#cmtBox'), q.id, 'playlist');
        } else {
          bodyEl.innerHTML = loadingHTML();
          get('/playlist/subscribers', { id: q.id, limit: 60, offset: 0 }).then(function (r) {
            var subs = (r && r.subscribers) || [];
            bodyEl.innerHTML = subs.length ? '<div class="rows">' + subs.map(function (u) {
              return '<a class="row" href="#/user/' + u.userId + '"><div class="avatar-sm">' + X.cover(u.avatarUrl, { size: 60, title: u.nickname }) + '</div>' +
                '<div class="row-main"><div class="row-t">' + esc(u.nickname) + '</div><div class="row-s">' + esc(u.signature || '') + '</div></div></a>';
            }).join('') + '</div>' : '<div class="empty">还没有收藏者</div>';
          }).catch(function () { bodyEl.innerHTML = '<div class="empty">收藏者加载失败</div>'; });
        }
      };
    } catch (e) {
      var g = guard(e, el);
      el.innerHTML = g && g.needLogin ? needLogin() : '<div class="empty">歌单加载失败</div>';
    }
  };

  /* ---------- 专辑 ---------- */
  views.album = async function (el, q) {
    el.innerHTML = loadingHTML();
    try {
      var body = await get('/album', { id: q.id });
      var a = body.album || {};
      var songs = body.songs || [];
      el.innerHTML = detailHead(a.picUrl, 'ALBUM', a.name,
        '<span>' + esc((a.artist && a.artist.name) || '') + '</span>' +
        '<span>' + X.fmtDate(a.publishTime) + '</span>' +
        '<span>' + (a.size || songs.length) + ' 首</span>', a.description) +
        '<div class="detail-tabs"><button class="on">曲目</button></div><div id="alBody"></div>';
      el.querySelector('#alBody').innerHTML = songsHTML(songs);
      bindSongs(el.querySelector('#alBody'), songs);
      el.querySelector('[data-playall]').onclick = function () { Player.playList(songs, 0); };
      el.querySelector('[data-queueall]').onclick = function () { Player.addToQueue(songs); };
      var albumSub = !!(a.isSub);
      var albumFav = el.querySelector('[data-favall]');
      function paintAlbumFav() {
        if (!albumFav) return;
        albumFav.classList.toggle('solid', !albumSub);
        albumFav.innerHTML = '<svg class="ico" style="width:16px;height:16px"><use href="#i-heart' + (albumSub ? '-fill' : '') + '"></use></svg>' + (albumSub ? '已收藏' : '收藏');
      }
      paintAlbumFav();
      if (albumFav) albumFav.onclick = function () {
        if (!API.isLoggedIn()) { X.toast('登录后可收藏专辑'); return; }
        var next = !albumSub;
        API.api('/album/sub', { id: q.id, t: next ? 1 : 0 }).then(function () {
          albumSub = next; paintAlbumFav(); X.toast(next ? '已收藏专辑' : '已取消收藏');
        }).catch(function (e) { X.toast(e.message, 'err'); });
      };
    } catch (e) {
      el.innerHTML = '<div class="empty">专辑加载失败</div>';
    }
  };

  /* ---------- 歌手 ---------- */
  views.artist = async function (el, q) {
    el.innerHTML = loadingHTML();
    try {
      var body = await get('/artists', { id: q.id });
      var a = body.artist || {};
      var hot = (body.hotSongs || []).map(function (s) { return Object.assign({}, s, { id: s.id }); });
      el.innerHTML = '<div class="detail-head"><div class="detail-cover" style="width:170px"><div class="artist-cover">' + X.cover(a.picUrl || a.img1v1Url, { size: 400, title: a.name }) + '</div></div>' +
        '<div class="detail-main"><div class="detail-kicker">ARTIST</div><h1 class="detail-title">' + esc(a.name) + '</h1>' +
        '<div class="detail-meta"><span>' + (a.alias || []).join(' / ') + '</span><span>单曲 ' + (a.musicSize || '-') + '</span><span>专辑 ' + (a.albumSize || '-') + '</span><span>MV ' + (a.mvSize || '-') + '</span></div>' +
        '<div class="detail-actions"><button class="btn solid" data-playall="1"><svg class="ico" style="width:16px;height:16px"><use href="#i-play"></use></svg>播放热门</button>' +
        '<button class="btn" data-follow="1">关注</button></div>' +
        '<div class="detail-desc" data-desc="1">' + esc(a.briefDesc || '') + '</div></div></div>' +
        '<div class="detail-tabs" id="arTabs"><button class="on" data-at="hot">热门</button><button data-at="album">专辑</button><button data-at="mv">MV</button><button data-at="desc">简介</button></div>' +
        '<div id="arBody"></div>';
      var bodyEl = el.querySelector('#arBody');
      bodyEl.innerHTML = songsHTML(hot);
      bindSongs(bodyEl, hot);
      el.querySelector('[data-playall]').onclick = function () { Player.playList(hot, 0); };
      el.querySelector('[data-favall]') && (el.querySelector('[data-favall]').style.display = 'none');
      var following = !!a.followed;
      var followBtn = el.querySelector('[data-follow]');
      function paintFollow() {
        if (!followBtn) return;
        followBtn.textContent = following ? '已关注' : '关注';
        followBtn.classList.toggle('solid', !following);
      }
      paintFollow();
      followBtn.onclick = function () {
        if (!API.isLoggedIn()) { X.toast('登录后可关注歌手'); return; }
        var next = !following;
        API.api('/artist/sub', { id: q.id, t: next ? 1 : 0 }).then(function () {
          following = next; paintFollow(); X.toast(next ? '已关注' : '已取消关注');
        }).catch(function (e) { X.toast(e.message, 'err'); });
      };
      el.querySelector('[data-desc]') && (el.querySelector('[data-desc]').onclick = function () { this.classList.toggle('open'); });
      el.querySelector('#arTabs').onclick = async function (e) {
        var b = e.target.closest('[data-at]');
        if (!b) return;
        Array.prototype.forEach.call(this.children, function (c) { c.classList.remove('on'); });
        b.classList.add('on');
        var t = b.getAttribute('data-at');
        if (t === 'hot') { bodyEl.innerHTML = songsHTML(hot); bindSongs(bodyEl, hot); return; }
        if (t === 'album') {
          bodyEl.innerHTML = loadingHTML();
          try {
            var ab = await get('/artist/album', { id: q.id, limit: 30 });
            bodyEl.innerHTML = '<div class="grid albums">' + ((ab.hotAlbums || []).map(albumCard).join('') || '<div class="empty">暂无专辑</div>') + '</div>';
          } catch (err) { bodyEl.innerHTML = '<div class="empty">加载失败</div>'; }
          return;
        }
        if (t === 'mv') {
          bodyEl.innerHTML = loadingHTML();
          try {
            var mv = await get('/artist/mv', { id: q.id, limit: 30 });
            bodyEl.innerHTML = '<div class="grid videos">' + ((mv.mvs || []).map(function (m) {
              return '<div class="card" data-video="' + m.id + '"><div class="cover" style="aspect-ratio:16/9">' + (m.imgurl ? '<img src="' + X.attr(X.picUrl(m.imgurl, 500)) + '" loading="lazy" referrerpolicy="no-referrer">' : '') + '<span class="cover-fallback">' + esc(X.fallbackChar(m.name)) + '</span></div><div class="card-title">' + esc(m.name) + '</div></div>';
            }).join('') || '<div class="empty">暂无 MV</div>') + '</div>';
          } catch (err) { bodyEl.innerHTML = '<div class="empty">加载失败</div>'; }
          return;
        }
        bodyEl.innerHTML = loadingHTML();
        try {
          var d = await get('/artist/desc', { id: q.id });
          bodyEl.innerHTML = '<div class="hint" style="white-space:pre-wrap;line-height:2;font-size:13px">' + esc((d && (d.briefDesc || d.introduction && d.introduction[0] && d.introduction[0].txt)) || '暂无简介') + '</div>';
        } catch (err) { bodyEl.innerHTML = '<div class="empty">加载失败</div>'; }
      };
    } catch (e) {
      el.innerHTML = '<div class="empty">歌手信息加载失败</div>';
    }
  };

  /* ---------- 榜单 ---------- */
  views.rank = async function (el) {
    el.innerHTML = '<div class="page-head"><h1>排行榜</h1><span class="sub">TOPLIST</span></div>' + loadingHTML();
    try {
      var body = await homeGet('/toplist', {});
      var list = (body && body.list) || [];
      el.innerHTML = '<div class="page-head"><h1>排行榜</h1><span class="sub">TOPLIST</span></div>' +
        '<div class="rank-grid">' + list.map(function (t) {
          var tracks = (t.tracks || []).slice(0, 4).map(function (s, i) {
            return '<li><i>' + (i + 1) + '</i>' + esc(s.name) + ' - ' + esc((s.ar || []).map(function (a) { return a.name; }).join('/')) + '</li>';
          }).join('');
          return '<div class="rank-card" data-go="#/playlist/' + t.id + '">' + X.cover(t.coverImgUrl, { size: 220, title: t.name }) +
            '<div class="rank-info"><b>' + esc(t.name) + '</b><ol>' + tracks + '</ol></div></div>';
        }).join('') + '</div>';
    } catch (e) { el.innerHTML = '<div class="empty">榜单加载失败</div>'; }
  };

  /* ---------- 电台 ---------- */
  views.radio = async function (el) {
    el.innerHTML = '<div class="page-head"><h1>电台</h1><span class="sub">RADIO</span></div>' + loadingHTML();
    try {
      var res = await Promise.all([get('/dj/recommend', { limit: 12 }).catch(function () { return {}; }), get('/dj/hot', { limit: 12 }).catch(function () { return {}; }), get('/dj/catelist', {}).catch(function () { return {}; })]);
      var rec = (res[0].djRadios || []);
      var hot = (res[1].djRadios || []);
      var cats = (res[2].categories || []);
      el.innerHTML = '<div class="page-head"><h1>电台</h1><span class="sub">RADIO</span></div>' +
        '<div class="chips" style="margin:6px 0 8px">' + cats.map(function (c) { return '<span class="chip">' + esc(c.name) + '</span>'; }).join('') + '</div>' +
        sec('为你推荐', 'FOR YOU', '', '<div class="grid playlists">' + (rec.map(radioCard).join('') || '<div class="empty">暂无推荐</div>') + '</div>') +
        sec('热门电台', 'HOT', '', '<div class="grid playlists">' + (hot.map(radioCard).join('') || '<div class="empty">暂无内容</div>') + '</div>');
    } catch (e) { el.innerHTML = '<div class="empty">电台加载失败</div>'; }
  };
  function radioCard(d) {
    return '<a class="card" href="#/radio/' + d.id + '">' + X.cover(d.picUrl, { size: 300, title: d.name, badge: d.programCount ? d.programCount + ' 期' : '' }) +
      '<div class="card-title">' + esc(d.name) + '</div><div class="card-sub">' + esc((d.dj && d.dj.nickname) || d.category || '') + '</div></a>';
  }

  views['radio-detail'] = async function (el, q) {
    el.innerHTML = loadingHTML();
    try {
      var res = await Promise.all([get('/dj/detail', { rid: q.id }), get('/dj/program', { rid: q.id, limit: 30 })]);
      var d = res[0].data || {};
      var programs = res[1].programs || [];
      el.innerHTML = '<div class="detail-head"><div class="detail-cover" style="width:180px">' + X.cover(d.picUrl, { size: 400, title: d.name }) + '</div>' +
        '<div class="detail-main"><div class="detail-kicker">RADIO</div><h1 class="detail-title">' + esc(d.name) + '</h1>' +
        '<div class="detail-meta"><span>' + esc((d.dj && d.dj.nickname) || '') + '</span><span>' + (d.programCount || programs.length) + ' 期</span><span>' + X.fmtCount(d.subCount) + ' 订阅</span></div>' +
        '<div class="detail-desc" data-desc="1">' + esc(d.desc || '') + '</div></div></div>' +
        '<div class="detail-tabs"><button class="on">节目</button></div><div class="rows" id="pgList"></div>';
      var box = el.querySelector('#pgList');
      box.innerHTML = programs.map(function (p, i) {
        return '<div class="row" data-pg="' + i + '"><span class="row-idx">' + String(i + 1).padStart(2, '0') + '</span>' +
          X.cover(p.coverUrl, { size: 80, title: p.name }) +
          '<div class="row-main"><div class="row-t">' + esc(p.name) + '</div><div class="row-s">' + esc(relSafe(p.createTime)) + '</div></div>' +
          '<span class="row-dur">' + X.fmtDur(p.duration) + '</span></div>';
      }).join('') || '<div class="empty">暂无节目</div>';
      box.onclick = function (e) {
        var row = e.target.closest('[data-pg]');
        if (!row) return;
        var p = programs[+row.getAttribute('data-pg')];
        var song = { id: p.mainSong.id, name: p.mainSong.name, ar: p.mainSong.ar || p.mainSong.artists, al: p.mainSong.al || p.mainSong.album, dt: p.mainSong.dt || p.duration };
        Player.playSong(song);
      };
      el.querySelector('[data-desc]') && (el.querySelector('[data-desc]').onclick = function () { this.classList.toggle('open'); });
    } catch (e) { el.innerHTML = '<div class="empty">电台加载失败</div>'; }
  };
  function relSafe(t) { try { return X.relTime(t) || ''; } catch (e) { return ''; } }

  /* ---------- 视频 ---------- */
  views.video = async function (el) {
    el.innerHTML = '<div class="page-head"><h1>MV</h1><span class="sub">MV</span></div>' + loadingHTML();
    try {
      var body = await get('/mv/all', { area: '全部', type: '全部', order: '上升最快', limit: 30 });
      var list = (body.data || []);
      el.innerHTML = '<div class="page-head"><h1>MV</h1><span class="sub">MV</span></div>' +
        '<div class="grid videos">' + list.map(function (m) {
          return '<div class="card" data-mv="' + m.id + '"><div class="cover" style="aspect-ratio:16/9">' +
            (m.cover ? '<img src="' + X.attr(X.picUrl(m.cover, 500)) + '" loading="lazy" referrerpolicy="no-referrer">' : '') +
            '<span class="cover-fallback">' + esc(X.fallbackChar(m.name)) + '</span><span class="badge">' + X.fmtCount(m.playCount) + '</span></div>' +
            '<div class="card-title">' + esc(m.name) + '</div><div class="card-sub">' + esc(m.artistName || (m.artists && m.artists[0] && m.artists[0].name) || '') + '</div></div>';
        }).join('') + '</div>';
      el.onclick = function (e) {
        var c = e.target.closest('[data-mv]');
        if (c) openMv(c.getAttribute('data-mv'));
      };
    } catch (e) { el.innerHTML = '<div class="empty">影像加载失败</div>'; }
  };

  var videoState = null;

  function closeVideo() {
    if (videoState) {
      if (videoState.mini) { try { videoState.mini.remove(); } catch (e) {} videoState.mini = null; }
      try { if (videoState.vp) videoState.vp.destroy(); } catch (e) {}
    }
    document.body.classList.remove('video-open');
    videoState = null;
    X.closeModal();
  }

  function mountVideoModal() {
    var st = videoState;
    if (!st) return;
    var html = '<div class="modal-head"><b>' + esc(st.label || '影像') + '</b>' +
      (st.mvId ? '<button class="btn small" id="mvFav" type="button">收藏</button>' : '') +
      '<button class="btn small" data-min="1" type="button">最小化</button>' +
      '<button class="icon-btn sm" data-close="1"><svg class="ico"><use href="#i-close"></use></svg></button></div>' +
      '<div class="modal-body" style="padding:0;background:#000"><div class="video-slot" id="videoHost" style="margin:0">' +
      '<div class="loading-line" style="justify-content:center"><i></i>正在载入影像…</div></div></div>';
    var m = X.modal({ html: html, wide: true });
    var host = m.querySelector('#videoHost');
    var vp = window.VideoPlayer.mount(host, {
      url: st.url, poster: st.poster, autoplay: true, onClose: closeVideo
    });
    st.vp = vp;
    m.querySelector('[data-close]').onclick = closeVideo;
    var mask = document.querySelector('#modalRoot .mask');
    if (mask) mask.onclick = closeVideo;
    m.querySelector('[data-min]').onclick = function () { minimizeVideo(); };
    var fav = m.querySelector('#mvFav');
    if (fav) {
      var faved = !!st.faved;
      fav.textContent = faved ? '已收藏' : '收藏';
      fav.onclick = function () {
        if (!API.isLoggedIn()) { X.toast('登录后可收藏 MV'); return; }
        var next = !faved;
        API.api('/mv/sub', { mvid: st.mvId, t: next ? 1 : 0 }).then(function () {
          faved = next;
          fav.textContent = next ? '已收藏' : '收藏';
          X.toast(next ? '已收藏 MV' : '已取消收藏');
        }).catch(function (e) { X.toast(e.message || '操作失败', 'err'); });
      };
    }
  }

  function minimizeVideo() {
    var st = videoState;
    if (!st || !st.vp) return;
    var mini = document.createElement('div');
    mini.className = 'video-mini';
    mini.innerHTML = '<div class="vm-head"><span>' + esc(st.label || '影像') + '</span>' +
      '<button type="button" data-exp="1">展开</button><button type="button" data-close="1">关闭</button></div>' +
      '<div class="vm-body"></div>';
    mini.querySelector('.vm-body').appendChild(st.vp.el);
    document.body.appendChild(mini);
    st.mini = mini;
    X.closeModal();
    mini.querySelector('[data-exp]').onclick = function () {
      mini.remove();
      st.mini = null;
      mountVideoModal();
    };
    mini.querySelector('[data-close]').onclick = function () { closeVideo(); };
  }

  function openVideoModal(url, label, mvId, poster, faved) {
    if (videoState) closeVideo();
    if (!url) { X.toast('暂无可用播放地址', 'err'); return; }
    if (window.Player && Player.audio && !Player.audio.paused) Player.audio.pause();
    videoState = { url: url, label: label, mvId: mvId, poster: poster || '', faved: !!faved, vp: null, mini: null };
    document.body.classList.add('video-open');
    mountVideoModal();
  }

  function openMv(id) {
    API.api('/mv/url', { id: id }).then(function (body) {
      openVideoModal(body.data && body.data.url, 'MV', id);
    }).catch(function (err) { X.toast(err.message || '影像加载失败', 'err'); });
  }

  function openVideo(id) {
    API.api('/video/url', { id: id }).then(function (body) {
      var url = (body.urls && body.urls[0] && body.urls[0].url) || (body.data && body.data.url) || '';
      openVideoModal(url, '视频');
    }).catch(function (err) { X.toast(err.message || '视频加载失败', 'err'); });
  }

  /* ---------- 每日推荐 / FM / 云盘 / 我的 ---------- */
  views.daily = async function (el) {
    el.innerHTML = '<div class="page-head"><h1>每日推荐</h1><span class="sub">DAILY</span></div>' + loadingHTML();
    if (!API.isLoggedIn()) { el.innerHTML = '<div class="page-head"><h1>每日推荐</h1><span class="sub">DAILY</span></div>' + needLogin('每日推荐依据账号口味生成，登录后即可查看'); return; }
    try {
      var body = await get('/recommend/songs', {});
      var songs = (body.data && body.data.dailySongs) || [];
      el.innerHTML = '<div class="page-head"><h1>每日推荐</h1><span class="sub">' + X.fmtDate(Date.now()) + '</span></div>' +
        '<div class="detail-actions" style="margin-bottom:10px"><button class="btn solid" data-playall="1"><svg class="ico" style="width:16px;height:16px"><use href="#i-play"></use></svg>播放全部</button></div>' +
        '<div id="dailyList">' + songsHTML(songs) + '</div>';
      bindSongs(el.querySelector('#dailyList'), songs);
      el.querySelector('[data-playall]').onclick = function () { Player.playList(songs, 0); };
    } catch (e) { el.innerHTML = needLogin(); }
  };

  views.fm = async function (el) {
      var title = '<div class="page-head"><h1>漫游</h1><span class="sub">PERSONAL FM</span></div>';
      if (!API.isLoggedIn()) { el.innerHTML = title + needLogin('漫游需要登录后开启'); return; }
      var loading = false;
      var retries = 0;
      var started = false;
      var timer = null;
      var pool = [];
      var aliveNow = function () { return el.isConnected; };

      el.innerHTML = title +
        '<div class="detail-actions" style="margin-bottom:10px;align-items:center">' +
        '<button class="btn solid" data-playall="1" type="button">开始漫游</button>' +
        '<button class="btn" data-refresh="1" type="button">换一批</button>' +
        '<button class="btn" data-more="1" type="button">再听一批</button>' +
        '<span class="hint" id="fmState" style="align-self:center">正在获取第一批漫游歌曲…</span></div>' +
        '<div id="fmList">' + loadingHTML() + '</div>';

      var listEl = el.querySelector('#fmList');
      var stateEl = el.querySelector('#fmState');
      function setState(text, isErr) {
        if (!aliveNow()) return;
        stateEl.textContent = text || '';
        stateEl.style.color = isErr ? '#d8a894' : '';
      }
      function paint() {
        if (!aliveNow()) return;
        listEl.innerHTML = pool.length ? songsHTML(pool) : '<div class="empty">漫游还没有歌曲，点「换一批」重试</div>';
        if (pool.length) bindSongs(listEl, pool);
      }
      function fetchBatch() {
        // 时间戳绕过接口端 2 分钟缓存，否则「换一批」会拿到同一批歌
        return get('/personal_fm', { timestamp: Date.now() });
      }
      function normalizeBatch(body) {
        var list = (body && (body.data || body.songs)) || [];
        if (!Array.isArray(list)) list = [];
        var seen = {};
        pool.forEach(function (x) { seen[String(x.id)] = 1; });
        var fresh = [];
        list.forEach(function (s) {
          if (!s || !s.id || seen[String(s.id)]) return;
          seen[String(s.id)] = 1;
          fresh.push(s);
        });
        return fresh;
      }
      function scheduleRetry(ms, reason) {
        retries++;
        if (retries > 5) { setState('漫游暂时不可用' + (reason ? '（' + reason + '）' : '') + '，请稍后再点「换一批」', true); retries = 0; return; }
        clearTimeout(timer);
        timer = later(function () { fillMore(true); }, ms);
      }
      function fillMore(isAuto) {
        if (!aliveNow() || loading) return;
        loading = true;
        if (!pool.length) setState(isAuto ? '正在重新获取漫游歌曲…' : '正在获取漫游歌曲…');
        else setState(isAuto ? '即将播完，正在自动补充新的一批…' : '正在换一批漫游歌曲…');
        fetchBatch().then(function (body) {
          if (!aliveNow()) return;
          retries = 0;
          var fresh = normalizeBatch(body);
          if (!fresh.length) {
            setState(pool.length ? '这一批没有新歌，稍后自动重试' : '没有获取到漫游歌曲，稍后自动重试', true);
            scheduleRetry(3500, '没有新歌');
            return;
          }
          pool = pool.concat(fresh);
          paint();
          setState('漫游队列 ' + pool.length + ' 首' + (isAuto ? '（已自动补充 ' + fresh.length + ' 首）' : ''));
          if (started) Player.addToQueue(fresh, true);
        }).catch(function (e) {
          if (!aliveNow()) return;
          var msg = (e && e.code === 301) ? '登录状态已失效，请重新登录' : (e && e.message ? e.message : '网络异常');
          setState('漫游请求失败：' + msg + '，正在自动重试…', true);
          scheduleRetry(3000, msg);
        }).finally(function () { loading = false; });
      }
      function checkRefill() {
        if (!aliveNow() || !started || loading) return;
        var st = Player.state || {};
        var q = st.queue || [];
        var idx = st.index;
        if (!q.length || idx == null || idx < 0) return;
        var cur = q[idx];
        if (!cur || !pool.some(function (x) { return String(x.id) === String(cur.id); })) return;
        // 当前漫游歌后面只剩 0-1 首时，提前自动补充，避免播完循环回旧歌
        if (q.length - idx - 1 <= 1) fillMore(true);
      }
      var playHandler = function () { checkRefill(); };
      if (window.__fmPlayHandler && Player.off) Player.off('play', window.__fmPlayHandler);
      window.__fmPlayHandler = playHandler;
      Player.on('play', playHandler);
      el.querySelector('[data-playall]').onclick = function () {
        started = true;
        if (!pool.length) { fillMore(false); return; }
        Player.playList(pool, 0);
        fillMore(true);
      };
      el.querySelector('[data-more]').onclick = function () { retries = 0; fillMore(false); };
      el.querySelector('[data-refresh]').onclick = function () {
        retries = 0;
        clearTimeout(timer);
        if (started) {
          // 已经在漫游中：不打断当前播放，只换一批并追加到播放队列
          fillMore(false);
        } else {
          pool = [];
          fillMore(false);
        }
        X.toast('正在换一批漫游歌曲', '', 1200);
      };
      fillMore(false);
    };

  views.cloud = async function (el) {
    el.innerHTML = '<div class="page-head"><h1>云盘</h1><span class="sub">CLOUD</span></div>' + loadingHTML();
    if (!API.isLoggedIn()) { el.innerHTML = '<div class="page-head"><h1>云盘</h1><span class="sub">CLOUD</span></div>' + needLogin('云盘需要登录后查看'); return; }
    try {
      var body = await get('/user/cloud', { limit: 50, offset: 0 });
      var songs = (body.data || []).map(function (s) { return s.simpleSong || s; }).filter(Boolean);
      el.innerHTML = '<div class="page-head"><h1>云盘</h1><span class="sub">' + songs.length + ' 首</span></div><div id="cloudList">' + songsHTML(songs) + '</div>';
      bindSongs(el.querySelector('#cloudList'), songs);
    } catch (e) { el.innerHTML = '<div class="empty">云盘加载失败</div>'; }
  };

  views.me = async function (el) {
    el.innerHTML = loadingHTML();
    var s = API.getSession();
    if (!API.isLoggedIn()) {
      el.innerHTML = '<div class="page-head"><h1>我的</h1><span class="sub">PROFILE</span></div>' +
        '<div class="detail-head"><div class="detail-cover" style="width:120px"><div class="artist-cover">' + X.cover('', { size: 200, title: 'U' }) + '</div></div>' +
        '<div class="detail-main"><h1 class="detail-title">未登录</h1>' +
        '<div class="detail-meta"><span>可以浏览、搜索与试听</span></div>' +
        '<div class="detail-actions"><a class="btn solid" href="#/login">登录</a><a class="btn" href="#/settings">服务器设置</a><a class="btn" href="#/yunbei">云贝</a><a class="btn" href="#/features">功能大全</a><a class="btn" href="#/favorites">收藏</a><a class="btn" href="#/history">播放记录</a><a class="btn" href="#/recent">最近播放</a><a class="btn" href="#/listen">听歌识曲</a></div>' +
        '<p class="hint" style="margin-top:14px">收藏、每日推荐与云盘需要登录后使用。</p></div></div>' +
        sec('最近在听', 'RECENT', '', '<div id="meRecent">' + loadingHTML() + '</div>');
      loadRecent(el);
      return;
    }
    try {
      var res = await Promise.all([
        get('/user/account', {}),
        get('/user/subcount', {}),
        get('/user/playlist', { uid: s.userId, limit: 50 }),
        get('/login/status', {}).catch(function () { return {}; })
      ]);
      var acc = res[0];
      var profile = (acc && acc.profile) || s.profile || {};
      var sub = res[1] || {};
      var playlists = (res[2].playlist || []);
      var loginState = (res[3] && res[3].data) || {};
      el.innerHTML = '<div class="detail-head"><div class="detail-cover" style="width:150px"><div class="artist-cover">' + X.cover(profile.avatarUrl, { size: 400, title: profile.nickname }) + '</div></div>' +
        '<div class="detail-main"><div class="detail-kicker">PROFILE</div><h1 class="detail-title">' + esc(profile.nickname || '网易云用户') + '</h1>' +
        '<div class="detail-meta"><span>Lv.' + ((profile.level) || '-') + '</span>' +
        (loginState.profile && loginState.profile.vipType ? '<span>VIP ' + loginState.profile.vipType + '</span>' : '') +
        '<span>登录状态：' + (loginState.code === 200 ? '已登录' : '在线') + '</span>' +
        '<span>' + esc(profile.signature || '') + '</span></div>' +
        '<div class="stat-row"><div><b>' + (sub.createdPlaylistCount || playlists.length) + '</b><span>歌单</span></div>' +
        '<div><b>' + (sub.subPlaylistCount || 0) + '</b><span>收藏</span></div>' +
        '<div><b>' + (sub.artistCount || 0) + '</b><span>歌手</span></div>' +
        '<div><b>' + (sub.mvCount || 0) + '</b><span>MV</span></div></div>' +
        '<div class="detail-actions"><a class="btn" href="#/daily">每日推荐</a><a class="btn" href="#/fm">漫游</a><a class="btn" href="#/cloud">云盘</a>' +
        '<a class="btn" href="#/features">功能大全</a><a class="btn" href="#/favorites">收藏</a><a class="btn" href="#/history">播放记录</a><a class="btn" href="#/yunbei">云贝</a>' +
        '<a class="btn" href="#/vip">会员</a><a class="btn" href="#/footprint">听歌足迹</a><a class="btn" href="#/topics">话题</a><a class="btn" href="#/podcast">播客</a><a class="btn" href="#/recent">最近播放</a><a class="btn" href="#/listen">听歌识曲</a><a class="btn" href="#/settings">设置</a>' +
        '<a class="btn" href="#/messages">消息</a><a class="btn" href="#/favorites">收藏</a>' +
        '<button class="btn" id="refreshLoginBtn">刷新登录</button>' +
        '<button class="btn" id="editProfileBtn">编辑资料</button>' +
        '<button class="btn solid" id="newPlBtn">新建歌单</button>' +
        '<button class="btn" id="logoutBtn">退出登录</button></div></div></div>' +
        '<div class="detail-tabs" id="meTabs"><button class="on" data-mt="pl">我的歌单</button><button data-mt="album">收藏专辑</button><button data-mt="artist">关注歌手</button><button data-mt="mv">收藏 MV</button></div>' +
        '<div id="meLib"></div>' +
        '<div id="meFeatures"></div>';
      var libEl = el.querySelector('#meLib');

      function renderPl() {
        libEl.innerHTML = '<div class="grid playlists">' + (playlists.map(playlistCard).join('') || '<div class="empty">还没有歌单，点上方「新建歌单」</div>') + '</div>' +
          (playlists.length ? '<div class="sec-head" style="margin-top:20px"><h2 style="font-size:15px">管理歌单</h2><span class="en">' + playlists.length + '</span></div>' +
            '<div class="rows">' + playlists.map(function (p, i) {
              return '<div class="row"><div class="row-main"><div class="row-t">' + esc(p.name) + '</div><div class="row-s">' + (p.trackCount || 0) + ' 首 · 播放 ' + X.fmtCount(p.playCount) + '</div></div>' +
                '<button class="btn small" data-pedit="' + i + '">编辑</button>' +
                '<button class="btn small" data-pdel="' + i + '">删除</button></div>';
            }).join('') + '</div>' : '');
        libEl.onclick = function (e) {
          var ed = e.target.closest('[data-pedit]');
          if (ed) { window.Manage.editPlaylist(playlists[+ed.getAttribute('data-pedit')]); return; }
          var del = e.target.closest('[data-pdel]');
          if (del) { window.Manage.deletePlaylist(playlists[+del.getAttribute('data-pdel')].id); }
        };
      }

      function renderSub(kind) {
        var path = kind === 'album' ? '/album/sublist' : kind === 'artist' ? '/artist/sublist' : '/mv/sublist';
        libEl.innerHTML = loadingHTML();
        get(path, { limit: 50, offset: 0 }).then(function (b) {
          if (kind === 'album') {
            libEl.innerHTML = '<div class="grid albums">' + (((b.albums) || []).map(albumCard).join('') || '<div class="empty">还没有收藏专辑</div>') + '</div>';
          } else if (kind === 'artist') {
            libEl.innerHTML = '<div class="grid artists">' + (((b.artists) || []).map(artistCard).join('') || '<div class="empty">还没有关注歌手</div>') + '</div>';
          } else {
            var mvs = b.data || b.mvs || [];
            libEl.innerHTML = '<div class="grid videos">' + (mvs.map(function (m) {
              return '<div class="card" data-mv="' + m.id + '"><div class="cover" style="aspect-ratio:16/9">' +
                (m.cover ? '<img src="' + X.attr(X.picUrl(m.cover, 500)) + '" loading="lazy" referrerpolicy="no-referrer">' : '') +
                '<span class="cover-fallback">' + esc(X.fallbackChar(m.name)) + '</span></div><div class="card-title">' + esc(m.name) + '</div>' +
                '<div class="card-sub">' + esc(m.artistName || (m.artists && m.artists[0] && m.artists[0].name) || '') + '</div></div>';
            }).join('') || '<div class="empty">还没有收藏 MV</div>') + '</div>';
          }
        }).catch(function (e) { libEl.innerHTML = '<div class="empty">' + esc(e.message || '加载失败') + '</div>'; });
      }

      el.querySelector('#meTabs').onclick = function (e) {
        var b = e.target.closest('[data-mt]');
        if (!b) return;
        Array.prototype.forEach.call(this.children, function (x) { x.classList.remove('on'); });
        b.classList.add('on');
        var k = b.getAttribute('data-mt');
        if (k === 'pl') renderPl(); else renderSub(k);
      };
      el.querySelector('#refreshLoginBtn').onclick = function () {
        var btn = this;
        btn.disabled = true;
        API.api('/login/refresh', {}).then(function () { X.toast('登录状态已刷新'); }).catch(function (e) { X.toast(e.message || '刷新失败', 'err'); }).finally(function () { btn.disabled = false; });
      };
      el.querySelector('#editProfileBtn').onclick = function () {
        X.modal({
          html: '<div class="modal-head"><b>编辑资料</b></div>' +
            '<div class="modal-body">' +
            '<div class="field"><label>昵称</label><input class="input" id="pfNick" value="' + X.attr(profile.nickname || '') + '" maxlength="16"></div>' +
            '<div class="field"><label>签名</label><textarea class="input" id="pfSign" rows="3">' + X.esc(profile.signature || '') + '</textarea></div></div>' +
            '<div class="modal-foot"><button class="btn small" data-no="1">取消</button><button class="btn small solid" data-yes="1">保存</button></div>',
          onMount: function (m) {
            m.querySelector('[data-no]').onclick = function () { X.closeModal(); };
            m.querySelector('[data-yes]').onclick = function () {
              var nick = m.querySelector('#pfNick').value.trim();
              var sign = m.querySelector('#pfSign').value;
              if (!nick) { X.toast('昵称不能为空'); return; }
              API.api('/user/update', { nickname: nick, signature: sign }).then(function () {
                X.toast('资料已更新'); X.closeModal(); views.me(el);
              }).catch(function (e) { X.toast(e.message || '更新失败', 'err'); });
            };
          }
        });
      };
      el.querySelector('#newPlBtn').onclick = function () {
        window.Manage.promptCreate().then(function (id) { if (id) views.me(el); });
      };
      renderPl();

      /* 全功能入口：展示各 feat-*.js 注册的深度集成页面 */
      (function paintMeFeatures() {
        var box = el.querySelector('#meFeatures');
        var pages = (window.XY_FEATURE_PAGES || []).slice();
        if (!box || !pages.length) return;
        box.innerHTML = '<div class="sec-head" style="margin-top:30px"><h2 style="font-size:16px">全功能入口</h2><span class="en">' + pages.length + ' PAGES</span></div>' +
          '<div class="feature-grid">' + pages.map(function (p) {
            var icon = p.icon || 'i-more';
            var to = p.path.indexOf(':') >= 0 ? '/features' : p.path;
            return '<div class="feature-card" data-go="#' + X.attr(to) + '"><div class="fc-ico"><svg class="ico"><use href="#' + X.attr(icon) + '"></use></svg></div>' +
              '<div class="fc-main"><div class="fc-t">' + esc(p.title) + '</div><div class="fc-d">' + esc(p.desc || '') + '</div></div>' +
              '<span class="fc-tag">' + esc(p.cat || '功能') + '</span></div>';
          }).join('') + '</div>' +
          '<p class="hint" style="margin-top:10px"><a href="#/features">查看全部 ' + ((window.NCM_ENDPOINTS || []).length) + ' 个接口 →</a></p>';
      })();

      el.querySelector('#logoutBtn').onclick = function () {
        API.logout().then(function () {
          X.toast('已退出登录');
          location.hash = '#/';
          if (window.XY.rerender) window.XY.rerender();
        });
      };
    } catch (e) {
      el.innerHTML = needLogin('登录状态已失效，请重新登录');
    }
  };

  async function loadRecent(el) {
    try {
      var body = await get('/record/recent/song', { limit: 20 });
      var list = ((body.data && body.data.list) || []).map(function (x) { return x.data || x; });
      var box = el.querySelector('#meRecent');
      if (!box) return;
      if (!list.length) { box.innerHTML = '<div class="empty">还没有听歌记录</div>'; return; }
      box.innerHTML = songsHTML(list);
      bindSongs(box, list);
    } catch (e) {
      var box2 = el.querySelector('#meRecent');
      if (box2) box2.innerHTML = '<div class="empty">暂无记录</div>';
    }
  }

  /* ---------- 评论 ---------- */
  var CMT_TYPE = { music: 0, mv: 1, playlist: 2, album: 3, dj: 4, video: 5 };
  function loadComments(box, id, type) {
    var path = type === 'playlist' ? '/comment/playlist' : type === 'album' ? '/comment/album' : type === 'mv' ? '/comment/mv' : '/comment/music';
    var typeNum = CMT_TYPE[type] == null ? 0 : CMT_TYPE[type];
    var myUid = API.getSession().userId;
    get(path, { id: id, limit: 30, offset: 0 }).then(function (body) {
      var hot = body.hotComments || [];
      var list = body.comments || [];
      var composer = API.isLoggedIn()
        ? '<div class="cmt-composer"><textarea id="cmtInput" placeholder="说点什么…"></textarea>' +
          '<div style="display:flex;flex-direction:column;gap:6px"><button class="btn solid small" id="cmtSend">发送</button>' +
          '<button class="btn small" id="cmtCancel" hidden>取消</button></div></div>'
        : '<div class="hint" style="padding:4px 0 18px">登录后可发表评论</div>';
      var html = composer;
      if (hot.length) html += '<div class="sec-head"><h2 style="font-size:15px">热门评论</h2></div>' + hot.map(function (c) { return cmtHTML(c, myUid); }).join('');
      html += '<div class="sec-head" style="margin-top:16px"><h2 style="font-size:15px">最新评论</h2><span class="en">' + (body.total || 0) + '</span></div>' + (list.map(function (c) { return cmtHTML(c, myUid); }).join('') || '<div class="empty">暂无评论</div>');
      box.innerHTML = html;

      var replyTo = null;
      var input = box.querySelector('#cmtInput');
      var cancel = box.querySelector('#cmtCancel');
      if (API.isLoggedIn()) {
        var send = box.querySelector('#cmtSend');
        send.onclick = function () {
          var text = (input.value || '').trim();
          if (!text) { X.toast('评论不能为空'); return; }
          send.disabled = true;
          var params = { t: replyTo ? 2 : 1, type: typeNum, id: id, content: text };
          if (replyTo) params.commentId = replyTo;
          API.api('/comment', params).then(function (res) {
            if (res && res.code === 200) {
              input.value = ''; replyTo = null; cancel.hidden = true;
              input.placeholder = '说点什么…';
              X.toast('评论已发布'); loadComments(box, id, type);
            } else X.toast((res && res.message) || '发布失败', 'err');
          }).catch(function (err) { X.toast(err.message || '发布失败', 'err'); }).finally(function () { send.disabled = false; });
        };
        cancel.onclick = function () {
          replyTo = null; cancel.hidden = true;
          input.placeholder = '说点什么…';
        };
      }

      box.onclick = function (e) {
        var reply = e.target.closest('.cmt-reply-btn');
        if (reply) {
          if (!API.isLoggedIn()) { X.toast('登录后可回复评论'); return; }
          replyTo = reply.getAttribute('data-cid');
          var nick = reply.getAttribute('data-nick') || '';
          input.placeholder = '回复 @' + nick + '：';
          input.focus();
          if (cancel) cancel.hidden = false;
          return;
        }
        var del = e.target.closest('.cmt-del');
        if (del) {
          var cid = del.getAttribute('data-cid');
          X.confirm('删除评论', '确定删除这条评论吗？', '删除').then(function (ok) {
            if (!ok) return;
            API.api('/comment', { t: 0, type: typeNum, id: id, commentId: cid }).then(function () {
              X.toast('评论已删除'); loadComments(box, id, type);
            }).catch(function (err) { X.toast(err.message || '删除失败', 'err'); });
          });
          return;
        }
        var like = e.target.closest('.cmt-like');
        if (!like) return;
        if (!API.isLoggedIn()) { X.toast('登录后可点赞评论'); return; }
        var likeId = like.getAttribute('data-cid');
        var on = like.classList.contains('on');
        API.api('/comment/like', { id: id, cid: likeId, t: on ? 0 : 1, type: typeNum }).then(function () {
          like.classList.toggle('on', !on);
          var n = Number(like.getAttribute('data-n') || 0) + (on ? -1 : 1);
          like.setAttribute('data-n', n);
          like.innerHTML = '赞 ' + Math.max(0, n);
          X.toast(on ? '已取消点赞' : '已点赞');
        }).catch(function (err) { X.toast(err.message || '操作失败', 'err'); });
      };
    }).catch(function () { box.innerHTML = '<div class="empty">评论加载失败</div>'; });
  }

  function cmtHTML(c, myUid) {
    var u = c.user || {};
    var liked = !!c.liked;
    var mine = myUid && u.userId === myUid;
    return '<div class="cmt"><a class="cmt-ava" href="#/user/' + (u.userId || '') + '">' + X.cover(u.avatarUrl, { size: 80, title: u.nickname }) + '</a>' +
      '<div class="cmt-main"><div class="cmt-h"><a href="#/user/' + (u.userId || '') + '">' + esc(u.nickname || '匿名') + '</a><time>' + relSafe(c.time) + '</time></div>' +
      '<div class="cmt-t">' + esc(c.content) + '</div>' +
      (c.beReplied && c.beReplied[0] ? '<div class="cmt-reply">' + esc(c.beReplied[0].user && c.beReplied[0].user.nickname) + '：' + esc(c.beReplied[0].content || '') + '</div>' : '') +
      '<div class="cmt-ops">' +
      '<span class="cmt-like' + (liked ? ' on' : '') + '" data-cid="' + (c.commentId || '') + '" data-n="' + (c.likedCount || 0) + '">赞 ' + (c.likedCount || 0) + '</span>' +
      '<button class="cmt-reply-btn" data-cid="' + (c.commentId || '') + '" data-nick="' + esc(u.nickname || '') + '" type="button">回复</button>' +
      (mine ? '<button class="cmt-del" data-cid="' + (c.commentId || '') + '" type="button">删除</button>' : '') +
      '</div></div></div>';
  }

  X.loadComments = loadComments;


  /* ---------- 云贝 / 云豆 ---------- */
  views.yunbei = async function (el) {
    el.innerHTML = '<div class="page-head"><h1>云贝</h1><span class="sub">POINT</span></div>' + loadingHTML();
    if (!API.isLoggedIn()) {
      el.innerHTML = '<div class="page-head"><h1>云贝</h1><span class="sub">POINT</span></div>' + needLogin('云贝签到与任务需要登录后使用');
      return;
    }
    try {
      var res = await Promise.all([
        get('/yunbei', {}).catch(function () { return null; }),
        get('/yunbei/tasks/todo', {}).catch(function () { return null; }),
        get('/musician/cloudbean', {}).catch(function () { return null; })
      ]);
      var today = (res[0] && res[0].data) || {};
      var todo = (res[1] && res[1].data) || {};
      var bean = (res[2] && res[2].data) || {};
      var tasks = todo.list || todo.tasks || (Array.isArray(todo) ? todo : []);
      var beanVal = typeof bean === 'number' ? bean : (bean.cloudBean || bean.bean || bean.count || bean.total || '—');
      var pointVal = today.point != null ? today.point : (today.cloudBean != null ? today.cloudBean : (today.total != null ? today.total : '—'));
      el.innerHTML = '<div class="page-head"><h1>云贝</h1><span class="sub">POINT</span></div>' +
        '<div class="detail-head" style="align-items:center;padding-top:0"><div class="detail-cover" style="width:120px"><div class="artist-cover">' + X.cover('', { size: 220, title: '贝' }) + '</div></div>' +
        '<div class="detail-main"><div class="detail-kicker">YUNBEI</div><h1 class="detail-title" style="font-size:24px">' + esc(String(pointVal)) + ' 云贝</h1>' +
        '<div class="detail-meta"><span>云豆 ' + esc(String(beanVal)) + '</span><span>任务 ' + tasks.length + '</span></div>' +
        '<div class="detail-actions"><button class="btn solid" id="ybSign">云贝签到</button>' +
        '<button class="btn" id="ybDaily">日常签到</button>' +
        '<button class="btn" id="ybBean">领取云豆</button></div></div></div>' +
        '<section class="sec"><div class="sec-head"><h2>今日任务</h2><span class="en">TASKS</span></div><div id="ybTasks"></div></section>' +
        '<section class="sec"><div class="sec-head"><h2>云贝收支</h2><span class="en">RECEIPT</span></div><div id="ybReceipt">' + loadingHTML() + '</div></section>';

      var box = el.querySelector('#ybTasks');
      if (!tasks.length) box.innerHTML = '<div class="empty">今日暂无任务</div>';
      else box.innerHTML = '<div class="rows">' + tasks.map(function (t, i) {
        var name = t.taskName || t.name || t.title || ('任务 ' + (i + 1));
        var reward = t.reward || t.point || t.rewardPoint || '';
        var done = t.taskStatus === 2 || t.status === 2 || t.finished;
        return '<div class="row"><div class="row-main"><div class="row-t">' + esc(name) + '</div>' +
          '<div class="row-s">' + (reward ? '奖励 ' + esc(String(reward)) : '') + '</div></div>' +
          '<button class="btn small' + (done ? '' : ' solid') + '" data-task="' + i + '"' + (done ? ' disabled' : '') + '>' + (done ? '已完成' : '领取') + '</button></div>';
      }).join('') + '</div>';
      box.onclick = function (e) {
        var b = e.target.closest('[data-task]');
        if (!b) return;
        var t = tasks[+b.getAttribute('data-task')];
        var id = t.userTaskId || t.taskId || t.id;
        if (!id) { X.toast('该任务暂不支持领取'); return; }
        b.disabled = true;
        API.api('/yunbei/task/finish', { userTaskId: id, depositCode: t.depositCode || '0' }).then(function (r) {
          X.toast((r && r.message) || '领取成功');
          views.yunbei(el);
        }).catch(function (err) { X.toast(err.message || '领取失败', 'err'); b.disabled = false; });
      };
      el.querySelector('#ybSign').onclick = function () {
        API.api('/yunbei/sign', {}).then(function () { X.toast('云贝签到成功'); views.yunbei(el); }).catch(function (e2) { X.toast(e2.message, 'err'); });
      };
      el.querySelector('#ybDaily').onclick = function () {
        API.api('/daily_signin', { type: 0 }).then(function () { X.toast('日常签到成功'); views.yunbei(el); }).catch(function (e2) { X.toast(e2.message, 'err'); });
      };
      get('/yunbei/receipt', { limit: 10, offset: 0 }).then(function (rr) {
        var list = (rr && rr.data && (rr.data.list || rr.data.receipts)) || (rr && rr.data) || [];
        if (!Array.isArray(list)) list = [];
        var box = el.querySelector('#ybReceipt');
        if (!box) return;
        box.innerHTML = list.length ? '<div class="rows">' + list.map(function (x) {
          var name = x.description || x.name || x.type || '云贝变动';
          var amount = x.point != null ? x.point : (x.amount != null ? x.amount : '');
          return '<div class="row"><div class="row-main"><div class="row-t">' + esc(String(name)) + '</div>' +
            '<div class="row-s">' + (x.createTime ? X.fmtDate(x.createTime) : '') + '</div></div>' +
            '<span class="tag">' + esc(String(amount)) + '</span></div>';
        }).join('') + '</div>' : '<div class="empty">暂无收支记录</div>';
      }).catch(function () { var box = el.querySelector('#ybReceipt'); if (box) box.innerHTML = '<div class="empty">暂无收支记录</div>'; });
      el.querySelector('#ybBean').onclick = function () {
        var id = bean.userMissionId || bean.missionId;
        if (!id) { X.toast('暂无可领取的云豆任务'); return; }
        API.api('/musician/cloudbean/obtain', { id: id, period: bean.period || '' }).then(function () { X.toast('云豆已领取'); views.yunbei(el); }).catch(function (e2) { X.toast(e2.message, 'err'); });
      };
    } catch (e) {
      el.innerHTML = needLogin('云贝信息加载失败，请稍后重试');
    }
  };

  /* ---------- 用户主页 ---------- */
  views.user = async function (el, q) {
    el.innerHTML = loadingHTML();
    var uid = q.id;
    try {
      var res = await Promise.all([
        get('/user/detail', { uid: uid }),
        get('/user/playlist', { uid: uid, limit: 50 }).catch(function () { return {}; })
      ]);
      var p = (res[0] && res[0].profile) || {};
      var playlists = (res[1] && res[1].playlist) || [];
      var followed = !!p.followed;
      el.innerHTML = '<div class="detail-head"><div class="detail-cover" style="width:150px"><div class="artist-cover">' + X.cover(p.avatarUrl, { size: 400, title: p.nickname }) + '</div></div>' +
        '<div class="detail-main"><div class="detail-kicker">USER</div><h1 class="detail-title">' + esc(p.nickname || '网易云用户') + '</h1>' +
        '<div class="detail-meta"><span>Lv.' + (p.level || '-') + '</span><span>关注 ' + (p.follows || 0) + '</span><span>粉丝 ' + (p.followeds || 0) + '</span>' +
        (p.signature ? '<span>' + esc(p.signature) + '</span>' : '') + '</div>' +
        '<div class="detail-actions"><button class="btn' + (followed ? '' : ' solid') + '" id="followBtn">' + (followed ? '已关注' : '关注') + '</button>' +
        '<a class="btn" href="#/me">我的主页</a></div></div></div>' +
        sec('TA 的歌单', 'PLAYLISTS', '', '<div class="grid playlists">' + (playlists.map(playlistCard).join('') || '<div class="empty">暂无公开歌单</div>') + '</div>');
      el.querySelector('#followBtn').onclick = function () {
        if (!API.isLoggedIn()) { X.toast('登录后可关注用户'); return; }
        var btn = this;
        var next = !followed;
        API.api('/follow', { id: uid, t: next ? 1 : 0 }).then(function () {
          followed = next;
          btn.textContent = next ? '已关注' : '关注';
          btn.classList.toggle('solid', !next);
          X.toast(next ? '已关注' : '已取消关注');
        }).catch(function (err) { X.toast(err.message || '操作失败', 'err'); });
      };
    } catch (e) {
      el.innerHTML = '<div class="empty">用户信息加载失败</div>';
    }
  };


  /* ---------- 歌单广场 ---------- */
  views.square = async function (el) {
    el.innerHTML = '<div class="page-head"><h1>歌单广场</h1><span class="sub">PLAYLIST SQUARE</span></div>' + loadingHTML();
    try {
      var res = await Promise.all([
        get('/playlist/catlist', {}).catch(function () { return {}; }),
        get('/top/playlist', { cat: '全部', limit: 30, order: 'hot' }).catch(function () { return {}; }),
        get('/top/playlist/highquality', { cat: '全部', limit: 12 }).catch(function () { return {}; })
      ]);
      var cats = ((res[0] && res[0].sub) || []).map(function (c) { return c.name; });
      var hot = (res[1] && res[1].playlists) || [];
      var hq = (res[2] && res[2].playlists) || [];
      el.innerHTML = '<div class="page-head"><h1>歌单广场</h1><span class="sub">PLAYLIST SQUARE</span></div>' +
        '<div class="chips" id="sqCats">' + ['全部'].concat(cats).slice(0, 24).map(function (c, i) {
          return '<button class="chip' + (i === 0 ? ' on' : '') + '" data-cat="' + X.attr(c) + '">' + esc(c) + '</button>';
        }).join('') + '</div>' +
        sec('精品歌单', 'HIGH QUALITY', '', '<div class="grid playlists" id="sqHq">' + hq.map(playlistCard).join('') + '</div>') +
        sec('热门歌单', 'HOT', '', '<div class="grid playlists" id="sqHot">' + hot.map(playlistCard).join('') + '</div>');
      el.querySelector('#sqCats').onclick = function (e) {
        var b = e.target.closest('[data-cat]');
        if (!b) return;
        Array.prototype.forEach.call(this.children, function (x) { x.classList.toggle('on', x === b); });
        var cat = b.getAttribute('data-cat');
        get('/top/playlist', { cat: cat, limit: 30, order: 'hot' }).then(function (r) {
          el.querySelector('#sqHot').innerHTML = ((r.playlists || []).map(playlistCard).join('') || '<div class="empty">暂无歌单</div>');
        }).catch(function () {});
      };
    } catch (e) {
      el.innerHTML = '<div class="empty">歌单广场加载失败</div>';
    }
  };


  /* ---------- 最近播放 ---------- */
  views.recent = async function (el, q) {
    el.innerHTML = '<div class="page-head"><h1>最近播放</h1><span class="sub">RECENT</span></div>' + loadingHTML();
    if (!API.isLoggedIn()) {
      el.innerHTML = '<div class="page-head"><h1>最近播放</h1><span class="sub">RECENT</span></div>' + needLogin('最近播放记录需要登录后查看');
      return;
    }
    var TABS = [
      { id: 'song', label: '歌曲', path: '/record/recent/song' },
      { id: 'video', label: '视频', path: '/record/recent/video' },
      { id: 'voice', label: '声音', path: '/record/recent/voice' },
      { id: 'playlist', label: '歌单', path: '/record/recent/playlist' },
      { id: 'album', label: '专辑', path: '/record/recent/album' },
      { id: 'dj', label: '播客', path: '/record/recent/dj' }
    ];
    var current = (q && q.t) || 'song';
    el.innerHTML = '<div class="page-head"><h1>最近播放</h1><span class="sub">RECENT</span></div>' +
      '<div class="tabs" id="rcTabs">' + TABS.map(function (t) {
        return '<button data-rt="' + t.id + '" class="' + (t.id === current ? 'on' : '') + '">' + t.label + '</button>';
      }).join('') + '</div><div id="rcBody">' + loadingHTML() + '</div>';
    var body = el.querySelector('#rcBody');

    function itemsOf(b) {
      var list = (b && b.data && b.data.list) || (b && b.data) || [];
      return (Array.isArray(list) ? list : []).map(function (x) { return x && x.data ? x.data : x; }).filter(Boolean);
    }

    function render(kind, list) {
      if (!list.length) return '<div class="empty">暂无最近' + (TABS.filter(function (t) { return t.id === kind; })[0] || {}).label + '记录</div>';
      if (kind === 'song') return songsHTML(list);
      if (kind === 'video') {
        return '<div class="grid videos">' + list.map(function (v) {
          return '<div class="card" data-video="' + (v.vid || v.id) + '"><div class="cover" style="aspect-ratio:16/9">' +
            ((v.coverUrl || v.cover) ? '<img src="' + X.attr(X.picUrl(v.coverUrl || v.cover, 500)) + '" loading="lazy" referrerpolicy="no-referrer">' : '') +
            '<span class="cover-fallback">' + esc(X.fallbackChar(v.name || v.title)) + '</span></div>' +
            '<div class="card-title">' + esc(v.name || v.title) + '</div><div class="card-sub">' + esc(v.creator && v.creator.nickname || '') + '</div></div>';
        }).join('') + '</div>';
      }
      if (kind === 'voice') {
        return '<div class="grid playlists">' + list.map(function (v, i) {
          return '<div class="card" data-rvoice="' + i + '">' + X.cover(v.coverUrl || v.picUrl, { size: 300, title: v.name }) +
            '<div class="card-title">' + esc(v.name || '声音') + '</div><div class="card-sub">' + esc(v.artistName || (v.mainSong && v.mainSong.artists && v.mainSong.artists[0] && v.mainSong.artists[0].name) || '') + '</div></div>';
        }).join('') + '</div>';
      }
      if (kind === 'playlist') return '<div class="grid playlists">' + list.map(playlistCard).join('') + '</div>';
      if (kind === 'album') return '<div class="grid albums">' + list.map(albumCard).join('') + '</div>';
      if (kind === 'dj') {
        return '<div class="grid playlists">' + list.map(function (d) {
          return '<a class="card" href="#/radio/' + d.id + '">' + X.cover(d.picUrl, { size: 300, title: d.name }) +
            '<div class="card-title">' + esc(d.name) + '</div><div class="card-sub">' + esc(d.category || '') + '</div></a>';
        }).join('') + '</div>';
      }
      return '<div class="empty">暂无记录</div>';
    }

    function load(kind) {
      var t = TABS.filter(function (x) { return x.id === kind; })[0];
      body.innerHTML = loadingHTML();
      get(t.path, { limit: 100 }).then(function (b) {
        var list = itemsOf(b);
        body.innerHTML = render(kind, list);
        if (kind === 'song') bindSongs(body, list);
        if (kind === 'voice') {
          body.onclick = function (e) {
            var c = e.target.closest('[data-rvoice]');
            if (!c) return;
            var v = list[+c.getAttribute('data-rvoice')];
            var song = v.mainSong || v.song;
            if (song && song.id) Player.playSong(song);
            else X.toast('该声音暂不支持直接播放');
          };
        }
      }).catch(function (e2) {
        body.innerHTML = '<div class="empty">' + esc(e2.message || '加载失败') + '</div>';
      });
    }

    el.querySelector('#rcTabs').onclick = function (e) {
      var b = e.target.closest('[data-rt]');
      if (!b) return;
      Array.prototype.forEach.call(this.children, function (x) { x.classList.remove('on'); });
      b.classList.add('on');
      current = b.getAttribute('data-rt');
      load(current);
    };
    load(current);
  };

  /* ---------- 听歌识曲 ---------- */
  views.listen = async function (el) {
    el.innerHTML = '<div class="page-head"><h1>听歌识曲</h1><span class="sub">LISTEN &amp; MATCH</span></div>' +
      '<div class="detail-head" style="padding-top:0"><div class="detail-cover" style="width:110px"><div class="artist-cover">' + X.cover('', { size: 220, title: '听' }) + '</div></div>' +
      '<div class="detail-main"><div class="detail-kicker">AUDIO MATCH</div><h1 class="detail-title" style="font-size:22px">听一听这段声音</h1>' +
      '<p class="hint">录制 3 秒环境音，或选择一段本地音频，通过网易云声纹接口识别曲目。麦克风需要浏览器授权。</p>' +
      '<div class="detail-actions"><button class="btn solid" id="lsMic">开始识别</button>' +
      '<label class="btn" for="lsFile">选择音频文件</label><input id="lsFile" type="file" accept="audio/*" hidden></div>' +
      '<div class="hint" id="lsState" style="margin-top:14px"></div></div></div>' +
      '<div id="lsResult"></div>';

    var state = el.querySelector('#lsState');
    var resultBox = el.querySelector('#lsResult');
    var busy = false;
    var base = X.baseUrl().replace(/\/+$/, '');

    function setState(text, err) {
      state.textContent = text || '';
      state.style.color = err ? '#d99' : '';
    }
    function loadScript(src) {
      return new Promise(function (resolve, reject) {
        var s = document.createElement('script');
        s.src = src;
        s.onload = function () { resolve(true); };
        s.onerror = function () { reject(new Error('资源加载失败：' + src)); };
        document.head.appendChild(s);
      });
    }
    async function ensureAfp() {
      if (window.GenerateFP) return true;
      if (!base) throw new Error('未配置服务器');
      await loadScript(base + '/audio_match_demo/afp.wasm.js');
      await loadScript(base + '/audio_match_demo/afp.js');
      if (!window.GenerateFP) throw new Error('接口未提供声纹模块（/audio_match_demo）');
      return true;
    }
    async function decodeTo8k(arrayBuffer) {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      var ctx = new Ctx();
      var audioBuf = await ctx.decodeAudioData(arrayBuffer);
      var seconds = 3;
      var off = new OfflineAudioContext(1, seconds * 8000, 8000);
      var src = off.createBufferSource();
      src.buffer = audioBuf;
      src.connect(off.destination);
      src.start(0);
      var rendered = await off.startRendering();
      try { ctx.close(); } catch (e) {}
      var data = rendered.getChannelData(0);
      var out = new Float32Array(seconds * 8000);
      out.set(data.subarray(0, Math.min(data.length, out.length)));
      return out;
    }
    async function recognize(pcm) {
      setState('正在生成声纹并识别…');
      var fp = await window.GenerateFP(pcm);
      var r = await API.api('/audio/match', { duration: 3, audioFP: fp }, { method: 'POST', timeout: 30000 });
      var list = (r && r.data && r.data.result) || [];
      if (!list.length) {
        setState('没有识别到匹配曲目，换个安静的环境再试一次');
        resultBox.innerHTML = '';
        return;
      }
      setState('识别完成，共 ' + list.length + ' 个结果');
      var songs = list.map(function (x) {
        var s = x.song || {};
        return Object.assign({}, s, { id: s.id, dt: (s.duration || 0) });
      });
      resultBox.innerHTML = songsHTML(songs);
      bindSongs(resultBox, songs);
    }
    async function fromBlob(blob) {
      if (busy) return;
      busy = true;
      try {
        await ensureAfp();
        var buf = await blob.arrayBuffer();
        var pcm = await decodeTo8k(buf);
        await recognize(pcm);
      } catch (e) {
        setState(e.message || '识别失败', true);
      } finally { busy = false; }
    }

    el.querySelector('#lsMic').onclick = async function () {
      if (busy) return;
      busy = true;
      try {
        await ensureAfp();
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('当前环境不支持麦克风采集');
        setState('请授权麦克风，正在聆听 3 秒…');
        var stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, autoGainControl: false, noiseSuppression: false } });
        var rec = new MediaRecorder(stream);
        var chunks = [];
        rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
        rec.onstop = async function () {
          stream.getTracks().forEach(function (t) { t.stop(); });
          try {
            var blob = new Blob(chunks, { type: chunks[0] ? chunks[0].type : 'audio/webm' });
            await fromBlob(blob);
          } catch (e) { setState(e.message || '识别失败', true); }
        };
        rec.start();
        setState('正在聆听…');
        setTimeout(function () { try { rec.stop(); } catch (e) {} }, 3200);
      } catch (e) {
        setState(e.message || '麦克风不可用', true);
        busy = false;
      }
    };
    el.querySelector('#lsFile').onchange = function () {
      var file = this.files && this.files[0];
      if (file) fromBlob(file);
    };
  };



  /* ---------- 歌词页 ---------- */
  views.lyrics = async function (el) {
    if (window.__lpHandler) { document.removeEventListener('xy:track', window.__lpHandler); window.__lpHandler = null; }
    var social = { id: '', offset: 0, total: 0, hot: [], latest: [], tab: 'hot', loading: false, liked: false, posting: false };

    function commentHTML(c, i) {
      var u = c.user || c.beReplied && c.beReplied[0] && c.beReplied[0].user || {};
      var likedNow = !!c.liked;
      var reply = (c.beReplied && c.beReplied.length) ? c.beReplied.map(function (r) {
        return '<div class="cmt-reply"><b>' + esc((r.user && r.user.nickname) || '') + '：</b>' + esc(r.content || '') + '</div>';
      }).join('') : '';
      return '<div class="cmt" data-cmt-id="' + X.attr(c.commentId || c.id || '') + '">' +
        '<div class="cmt-head">' +
        '<a href="#/user/' + X.attr((u && u.userId) || 1) + '">' + X.cover(u && u.avatarUrl, (u && u.nickname) || '用户', 60) + '</a>' +
        '<span class="cmt-user">' + esc((u && u.nickname) || '匿名用户') + '</span>' +
        '<span class="cmt-time">' + esc(X.relTime(c.time) || '') + '</span></div>' +
        '<div class="cmt-body">' + esc(c.content || '') + '</div>' + reply +
        '<div class="cmt-foot"><button class="cmt-like' + (likedNow ? ' on' : '') + '" data-clike="' + X.attr(c.commentId || c.id || '') + '" data-liked="' + (likedNow ? '1' : '0') + '" data-n="' + (c.likedCount || 0) + '">' +
        '<svg class="ico" style="width:13px;height:13px"><use href="#i-heart' + (likedNow ? '-fill' : '') + '"></use></svg>' +
        '<span>' + ((c.likedCount || 0) ? X.fmtCount(c.likedCount) : '赞') + '</span></button>' +
        '<button class="cmt-reply-btn" type="button" data-creply="' + X.attr(c.commentId || c.id || '') + '" data-nick="' + X.attr((u && u.nickname) || '') + '" data-txt="' + X.attr(String(c.content || '').slice(0, 80)) + '">引用</button>' +
        (c.time ? '<span>' + X.fmtDate(c.time) + '</span>' : '') +
        '</div></div>';
    }
    function paintQuoteBar() {
      var bar = el.querySelector('#lpQuote');
      var input = el.querySelector('#lpPostInput');
      if (!bar) return;
      if (social.quote) {
        bar.hidden = false;
        var nick = el.querySelector('#lpQuoteNick');
        var txt = el.querySelector('#lpQuoteText');
        if (nick) nick.textContent = '@' + (social.quote.nick || '用户');
        if (txt) txt.textContent = '：' + (social.quote.text || '');
        if (input) input.placeholder = '回复 @' + (social.quote.nick || '用户') + '…';
      } else {
        bar.hidden = true;
        if (input) input.placeholder = '说点什么…';
      }
    }
    function paintRed() {
      var redEl = el.querySelector('#lpRedCount');
      if (!redEl) return;
      var n = Number(social.redCount);
      redEl.textContent = (social.redCount == null) ? '-' : X.fmtCount(Math.max(0, n));
    }
    function refreshRedCount() {
      get('/song/red/count', { id: social.id, timestamp: Date.now() }).then(function (b) {
        if (!el.isConnected) return;
        var count = b && b.data && b.data.count;
        if (count != null) { social.redCount = Number(count); paintRed(); }
      }).catch(function () {});
    }
    function paintComments() {
      var box = el.querySelector('#lpComments');
      if (!box) return;
      var list = social.tab === 'hot' ? social.hot : social.latest;
      var totalEl = el.querySelector('#lpCmtTotal');
      if (totalEl) totalEl.textContent = social.total ? social.total + ' COMMENTS' : 'COMMENTS';
      if (!list.length) {
        box.innerHTML = '<div class="empty">还没有评论，来抢个沙发吧</div>';
      } else {
        box.innerHTML = '<div class="cmt-list">' + list.map(function (c, i) { return commentHTML(c, i); }).join('') + '</div>';
      }
      var moreEl = el.querySelector('#lpMoreWrap');
      if (moreEl) {
        var showMore = social.tab === 'latest' && social.total > social.latest.length && social.latest.length > 0;
        moreEl.innerHTML = showMore ? '<div style="text-align:center;padding:14px 0"><button class="btn small" id="lpMore" type="button">加载更多评论</button></div>' : '';
        var moreBtn = moreEl.querySelector('#lpMore');
        if (moreBtn) moreBtn.onclick = function () { loadLatest(true); };
      }
      // 评论点赞
      box.onclick = function (e) {
        var replyBtn = e.target.closest('[data-creply]');
        if (replyBtn) {
          if (!API.isLoggedIn()) { X.toast('登录后才能引用评论', 'err'); return; }
          social.quote = {
            id: replyBtn.getAttribute('data-creply'),
            nick: replyBtn.getAttribute('data-nick'),
            text: replyBtn.getAttribute('data-txt')
          };
          paintQuoteBar();
          var quoteInput = el.querySelector('#lpPostInput');
          if (quoteInput) {
            quoteInput.focus();
            var postSec = el.querySelector('#lpPost');
            if (postSec) postSec.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
          return;
        }
        var likeBtn = e.target.closest('[data-clike]');
        if (!likeBtn) return;
        if (!API.isLoggedIn()) { X.toast('登录后可为评论点赞', 'err'); return; }
        var cid = likeBtn.getAttribute('data-clike');
        var liked = likeBtn.getAttribute('data-liked') === '1';
        var next = !liked;
        API.api('/comment/like', { id: social.id, cid: cid, t: next ? 1 : 0, type: 0 }).then(function () {
          likeBtn.setAttribute('data-liked', next ? '1' : '0');
          likeBtn.classList.toggle('on', next);
          var use = likeBtn.querySelector('use');
          if (use) use.setAttribute('href', next ? '#i-heart-fill' : '#i-heart');
          var n = Number(likeBtn.getAttribute('data-n') || 0) + (next ? 1 : -1);
          if (n < 0) n = 0;
          likeBtn.setAttribute('data-n', n);
          var num = likeBtn.querySelector('span');
          if (num) num.textContent = n ? X.fmtCount(n) : '赞';
          X.toast(next ? '已点赞' : '已取消点赞');
        }).catch(function (err) { X.toast(err.message || '操作失败', 'err'); });
      };
    }
    function loadLatest(more) {
      if (social.loading) return;
      social.loading = true;
      var offset = more ? social.latest.length : 0;
      get('/comment/music', { id: social.id, limit: 20, offset: offset, timestamp: Date.now() }).then(function (body) {
        if (!el.isConnected) return;
        social.loading = false;
        if (!more) {
          social.hot = body.hotComments || [];
          social.latest = body.comments || [];
          social.total = Number(body.total) || 0;
          var cmtStat = el.querySelector('#lpCommentCount');
          if (cmtStat) cmtStat.textContent = social.total ? X.fmtCount(social.total) : '0';
          if (social.tab === 'hot') paintComments(); else paintComments();
    } else {
          social.latest = social.latest.concat((body.comments || []).filter(function (c) {
            return !social.latest.some(function (x) { return String(x.commentId) === String(c.commentId); });
          }));
          paintComments();
        }
      }).catch(function (err) {
        if (!el.isConnected) return;
        social.loading = false;
        var box = el.querySelector('#lpComments');
        if (box) box.innerHTML = '<div class="empty">评论加载失败：' + esc(err.message || '网络异常') + '<div style="margin-top:12px"><button class="btn small" id="lpCmtRetry" type="button">重试</button></div></div>';
        var retry = el.querySelector('#lpCmtRetry');
        if (retry) retry.onclick = function () { loadLatest(false); };
      });
    }
    function loadSocial(t) {
      social.id = String(t.id);
      social.offset = 0; social.total = 0; social.hot = []; social.latest = []; social.loading = false;
      var redEl = el.querySelector('#lpRedCount');
      var cmtEl = el.querySelector('#lpCommentCount');
      var durEl = el.querySelector('#lpDuration');
      if (durEl) durEl.textContent = X.fmtDur(t.duration) === '00:00' ? '--:--' : X.fmtDur(t.duration);
      loadLatest(false);
      refreshRedCount();
      Promise.resolve().then(function () {
        if (!API.isLoggedIn()) { social.liked = window.Fav ? window.Fav.has(t.id) : false; paintLike(); return; }
        return window.Fav && window.Fav.refreshServerLikes ? window.Fav.refreshServerLikes() : null;
      }).then(function () {
        if (!el.isConnected) return;
        social.liked = !!(window.XY_LIKES && window.XY_LIKES[t.id]);
        paintLike();
      }).catch(function () {});
    }
    function paintLike() {
      var btn = el.querySelector('#lpLike');
      if (!btn) return;
      btn.classList.toggle('on', social.liked);
      btn.innerHTML = '<svg class="ico" style="width:16px;height:16px"><use href="#i-heart' + (social.liked ? '-fill' : '') + '"></use></svg>' + (social.liked ? '已收藏' : '收藏');
    }
    function bindSocial(t) {
      el.querySelector('#lpPlay').onclick = function () { Player.toggle(); };
      el.querySelector('#lpEq').onclick = function () { Player.openEq(); };
      el.querySelector('#lpSettings').onclick = function () { Player.openPlaySettings(); };
      var lpDeskBtn = el.querySelector('#lpDesk');
      if (lpDeskBtn) {
        lpDeskBtn.onclick = function () { Player.toggleDesktopLyric(); };
        if (!Player.deskLyricAvailable) lpDeskBtn.classList.add('debug');
      }
      el.querySelector('#lpQuality').onclick = function (e) {
        var b = e.target.closest('[data-q]');
        if (!b) return;
        var q = b.getAttribute('data-q');
        X.saveCfg({ quality: q });
        Array.prototype.forEach.call(this.children, function (x) { x.classList.toggle('on', x === b); });
        X.toast('音质已切换，正在重新取音');
        Player.reloadCurrent();
      };
      var likeBtn = el.querySelector('#lpLike');
      if (likeBtn) likeBtn.onclick = function () {
        if (!API.isLoggedIn()) {
          X.toast('登录后才能收藏歌曲', 'err');
          return;
          // 游客的本地收藏不会改变服务器红心数，因此不调整收藏数显示
          X.toast(social.liked ? '已加入本地收藏，登录后自动同步' : '已取消收藏');
          return;
        }
        if (social.liking) return;
        var next = !social.liked;
        social.liking = true;
        API.api('/like', { id: t.id, like: next }).then(function () {
          social.liking = false;
          window.XY_LIKES = window.XY_LIKES || {};
          window.XY_LIKES[t.id] = next;
          social.liked = next;
          social.redCount = Math.max(0, (Number(social.redCount) || 0) + (next ? 1 : -1));
          paintRed();
          paintLike();
          later(refreshRedCount, 1500);
          X.toast(next ? '已收藏' : '已取消收藏');
        }).catch(function (e) { social.liking = false; X.toast(e.message || '操作失败', 'err'); });
      };
      el.querySelectorAll('[data-cmt-tab]').forEach(function (b) {
        b.onclick = function () {
          social.tab = b.getAttribute('data-cmt-tab');
          el.querySelectorAll('[data-cmt-tab]').forEach(function (x) { x.classList.toggle('on', x === b); });
          paintComments();
        };
      });
      var postBtn = el.querySelector('#lpPostBtn');
      var postInput = el.querySelector('#lpPostInput');
      var quoteCancel = el.querySelector('#lpQuoteCancel');
      if (quoteCancel) quoteCancel.onclick = function () { social.quote = null; paintQuoteBar(); };
      if (postBtn) postBtn.onclick = function () {
        if (!API.isLoggedIn()) { X.toast('登录后才能发表评论', 'err'); return; }
        var content = (postInput.value || '').trim();
        if (!content) { postInput.focus(); X.toast('请先写点内容'); return; }
        if (social.posting) return;
        social.posting = true;
        postBtn.disabled = true;
        var hint = el.querySelector('#lpPostHint');
        if (hint) hint.textContent = '发表中…';
        var commentParams = { t: social.quote ? 2 : 1, type: 0, id: t.id, content: content };
        if (social.quote) commentParams.commentId = social.quote.id;
        var wasQuote = !!social.quote;
        API.api('/comment', commentParams).then(function (b) {
          social.posting = false;
          if (!el.isConnected) return;
          postBtn.disabled = false;
          postInput.value = '';
          if (hint) hint.textContent = '';
          social.quote = null;
          paintQuoteBar();
          X.toast(wasQuote ? '引用回复已发表' : '评论已发表');
          social.tab = 'latest';
          el.querySelectorAll('[data-cmt-tab]').forEach(function (x) { x.classList.toggle('on', x.getAttribute('data-cmt-tab') === 'latest'); });
          loadLatest(false);
        }).catch(function (e) {
          social.posting = false;
          if (!el.isConnected) return;
          postBtn.disabled = false;
          if (hint) hint.textContent = '';
          X.toast(e.message || '评论失败', 'err');
        });
      };
      if (postBtn && !API.isLoggedIn()) {
        var hint2 = el.querySelector('#lpPostHint');
        if (hint2) hint2.innerHTML = '<a href="#/login" style="color:var(--gold-2)">登录</a>后可发表评论';
      }
    }
    function paint() {
      var t = Player.current();
      if (!t) {
        el.innerHTML = '<div class="page-head"><h1>歌词</h1><span class="sub">LYRICS</span></div>' +
          '<div class="empty"><div class="glyph">琴</div>还没有正在播放的曲目<br><a class="btn small" href="#/">去发现页选一首</a></div>';
        return;
      }
      var quality = X.cfg().quality || 'exhigh';
      var levels = [['standard', '标准'], ['higher', '较高'], ['exhigh', '极高'], ['lossless', '无损'], ['hires', 'Hi-Res']];
      el.innerHTML = '<div class="lyrics-page">' +
        '<aside class="lp-side">' +
        '<div class="lp-cover">' + X.cover(t.cover, { size: 600, title: t.name }) + '</div>' +
        '<h1 class="lp-title">' + esc(t.name) + '</h1>' +
        '<div class="lp-sub">' + esc(t.artist) + (t.album ? ' · ' + esc(t.album) : '') + '</div>' +
        '<div class="lp-stats" id="lpStats">' +
        '<div class="lp-stat"><b id="lpRedCount">-</b><span>收藏（红心）</span></div>' +
        '<div class="lp-stat"><b id="lpCommentCount">-</b><span>评论</span></div>' +
        '<div class="lp-stat"><b id="lpDuration">--:--</b><span>时长</span></div>' +
        '</div>' +
        '<div class="detail-actions" style="margin-top:14px">' +
        '<button class="btn solid" id="lpPlay">' + (Player.isPlaying() ? '暂停' : '播放') + '</button>' +
        '<button class="btn" id="lpLike"><svg class="ico" style="width:16px;height:16px"><use href="#i-heart"></use></svg>收藏</button>' +
        '<button class="btn" id="lpEq">均衡器</button>' +
        '<button class="btn" id="lpSettings">播放设置</button>' +
        '<button class="btn" id="lpDesk">桌面歌词</button>' +
        '<button class="btn solid" id="lpViz">全屏可视化</button>' +
        '<a class="btn" id="lpComments" href="#/comments/song/' + X.attr(t.id) + '">评论</a>' +
        '</div>' +
        '<div class="field" style="margin-top:22px"><label>音质（切换后重新取音）</label><div class="seg" id="lpQuality">' +
        levels.map(function (x) {
          return '<button type="button" data-q="' + x[0] + '" class="' + (quality === x[0] ? 'on' : '') + '">' + x[1] + '</button>';
        }).join('') + '</div></div>' +
        '<p class="hint">音质切换会重新解析当前曲目的播放地址，并尽量保持播放进度。</p>' +
        '</aside>' +
        '<section class="lp-main"><div class="lp-lyric" id="pageLyric"></div></section>' +
        '</div>';

      var box = el.querySelector('#pageLyric');
      var lines = Player.state.lyric || [];
      var showTr = X.cfg().showTranslation !== false;
      box.innerHTML = lines.length
        ? (Player.lyricHTML ? Player.lyricHTML(showTr) : lines.map(function (l, i) {
          return '<div class="lyric-line" data-i="' + i + '" data-t="' + l.t + '">' +
            '<span class="lyric-orig">' + esc(l.s) + '</span>' +
            (showTr && l.tr ? '<span class="lyric-tr">' + esc(l.tr) + '</span>' : '') + '</div>';
        }).join(''))
        : '<div class="lrc-empty">暂无歌词</div>';
      if (Player.state.hasYrc) {
        var yrcTag = document.createElement('span');
        yrcTag.className = 'tag';
        yrcTag.textContent = '逐字歌词';
        var yrcHead = el.querySelector('.detail-actions');
        if (yrcHead) yrcHead.appendChild(yrcTag);
      }
      var cur = Player.audio.currentTime || 0;
      var active = -1;
      for (var i = 0; i < lines.length; i++) { if (lines[i].t <= cur) active = i; else break; }
      if (active >= 0) {
        var node = box.querySelector('.lyric-line[data-i="' + active + '"]');
        if (node) {
          node.classList.add('on');
          if (window.XY.LyricScroll) XY.LyricScroll.center(box, node);
          else box.scrollTop = Math.max(0, node.offsetTop - box.clientHeight / 2 + node.clientHeight / 2);
        }
      }
      box.onclick = function (e) {
        var line = e.target.closest('.lyric-line');
        if (!line) return;
        Player.audio.currentTime = Number(line.getAttribute('data-t')) || 0;
        if (Player.audio.paused) Player.audio.play();
      };
      if (Player.refreshLyric) Player.refreshLyric();

      bindSocial(t);   /* 播放/收藏/均衡器/播放设置/桌面歌词/音质 的点击都在这 */
      /* 统计三项：时长本地取，收藏数/评论数各一次轻请求（评论页已拆出去，这里只取总数） */
      var durEl = el.querySelector('#lpDuration');
      if (durEl) durEl.textContent = t.duration ? X.fmtDur(t.duration) : '--:--';
      get('/song/red/count', { id: t.id, timestamp: Date.now() }).then(function (b) {
        var node = el.querySelector('#lpRedCount');
        if (!node || !el.isConnected) return;
        var n = b && b.data && b.data.count;
        node.textContent = n == null ? '0' : X.fmtCount(n);
      }).catch(function () {});
      get('/comment/music', { id: t.id, limit: 1, offset: 0, timestamp: Date.now() }).then(function (b) {
        var node = el.querySelector('#lpCommentCount');
        if (!node || !el.isConnected) return;
        node.textContent = X.fmtCount(Number(b && b.total) || 0);
      }).catch(function () {});

      var vizBtn = el.querySelector('#lpViz');
      if (vizBtn) vizBtn.onclick = function () {
        if (window.XY.VizFull) XY.VizFull.open();
        else X.toast('可视化模块未加载', 'err');
      };
    }

    paint();
    window.__lpHandler = function () { paint(); };
    document.addEventListener('xy:track', window.__lpHandler);
    if (window.__lpPlayHandler) {
      document.removeEventListener('xy:play', window.__lpPlayHandler.play);
      document.removeEventListener('xy:pause', window.__lpPlayHandler.pause);
    }
    var onPlay = function () { var b = el.querySelector('#lpPlay'); if (b) b.textContent = '暂停'; };
    var onPause = function () { var b = el.querySelector('#lpPlay'); if (b) b.textContent = '播放'; };
    window.__lpPlayHandler = { play: onPlay, pause: onPause };
    document.addEventListener('xy:play', onPlay);
    document.addEventListener('xy:pause', onPause);
  };
  /* ---------- 收藏页：按类型分页 ---------- */
  var FAV_KINDS = [
    ['songs', '单曲'], ['playlists', '歌单'], ['albums', '专辑'],
    ['artists', '歌手'], ['mvs', 'MV'], ['djs', '电台']
  ];

  views.favorites = async function (el, q) {
    var kind = (q && q.kind) || 'songs';
    if (!FAV_KINDS.some(function (k) { return k[0] === kind; })) kind = 'songs';
    var local = window.Fav ? window.Fav.list() : [];

    var tabs = '<div class="fav-tabs">' + FAV_KINDS.map(function (k) {
      return '<a class="fav-tab' + (k[0] === kind ? ' on' : '') + '" href="#/favorites/' + k[0] + '">' + k[1] + '</a>';
    }).join('') + '</div>';

    var head = '<div class="page-head"><h1>收藏</h1><span class="sub">FAVORITES</span></div>' + tabs;
    el.innerHTML = head + loadingHTML();

    function need() {
      el.innerHTML = head + needLogin('登录后可查看收藏的' + (FAV_KINDS.filter(function (k) { return k[0] === kind; })[0] || ['', '内容'])[1] + '、关注的歌手与订阅的电台');
    }

    function bindSongsAgain(root, songs) { bindSongs(root, songs); }

    /* ---- 单曲 ---- */
    async function songsPage() {
      function details(ids) {
        if (!ids.length) return Promise.resolve([]);
        return get('/song/detail', { ids: ids.slice(0, 500).join(',') }).then(function (d) { return (d && d.songs) || []; });
      }
      function render(songs, note) {
        el.innerHTML = head + (note ? '<div class="hint" style="margin:-4px 0 12px">' + note + '</div>' : '') +
          (songs.length ? '<div id="favList">' + songsHTML(songs) + '</div>'
            : '<div class="empty"><div class="glyph">藏</div>还没有收藏的歌曲<br><a class="btn small" href="#/">去发现页逛逛</a></div>');
        if (songs.length) bindSongsAgain(el.querySelector('#favList'), songs);
      }
      if (!API.isLoggedIn()) {
        if (!local.length) { need(); return; }
        try { render(await details(local.map(function (x) { return x.id; })), '未登录收藏：' + local.length + ' 首，登录后自动同步到「我喜欢的音乐」'); }
        catch (e) { render([]); }
        return;
      }
      try {
        var r = await get('/likelist', { uid: API.getSession().userId });
        var list = await details((r && r.ids) || []);
        render(list, '共 ' + list.length + ' 首');
      } catch (e) {
        el.innerHTML = head + '<div class="empty">收藏加载失败：' + esc(e.message || '') + '</div>';
      }
    }

    /* ---- 歌单 / 专辑 / 歌手 / MV / 电台 ---- */
    async function listPage() {
      if (!API.isLoggedIn()) { need(); return; }
      var uid = API.getSession().userId;
      var conf = {
        playlists: { path: '/playlist/sublist', key: 'playlists', limit: 100 },
        albums: { path: '/album/sublist', key: 'albums', limit: 100 },
        artists: { path: '/artist/sublist', key: 'artists', limit: 100 },
        mvs: { path: '/mv/sublist', key: 'data', limit: 100 },
        djs: { path: '/dj/sublist', key: 'djRadios', limit: 100 }
      }[kind];
      try {
        var body = await get(conf.path, { uid: uid, limit: conf.limit, offset: 0 });
        var items = (body && body[conf.key]) || [];
        if (!items.length) {
          el.innerHTML = head + '<div class="empty">还没有收藏的' + (kind === 'djs' ? '电台' : kind === 'mvs' ? ' MV' : kind === 'playlists' ? '歌单' : kind === 'albums' ? '专辑' : '歌手') + '</div>';
          return;
        }
        if (kind === 'playlists') {
          el.innerHTML = head + '<div class="grid playlists">' + items.map(playlistCard).join('') + '</div>';
        } else if (kind === 'albums') {
          el.innerHTML = head + '<div class="grid albums">' + items.map(albumCard).join('') + '</div>';
        } else if (kind === 'artists') {
          el.innerHTML = head + '<div class="grid artists">' + items.map(artistCard).join('') + '</div>';
        } else if (kind === 'djs') {
          el.innerHTML = head + '<div class="grid playlists">' + items.map(radioCard).join('') + '</div>';
        } else {
          el.innerHTML = head + '<div class="rows">' + items.map(function (m) {
            return '<div class="row" data-mv="' + X.attr(m.id) + '" style="cursor:pointer">' +
              X.cover(m.picUrl || m.cover || '', { size: 120, title: m.name }) +
              '<div class="row-main"><div class="row-t">' + esc(m.name || m.title || '') + '</div>' +
              '<div class="row-s">' + esc(m.artistName || (m.artists || []).map(function (a) { return a.name; }).join(' / ') || '') + ' · ' + X.fmtCount(m.playCount || 0) + ' 播放</div></div>' +
              '<span class="row-dur">' + X.fmtDur(m.duration) + '</span></div>';
          }).join('') + '</div>';
        }
      } catch (e) {
        el.innerHTML = head + '<div class="empty">收藏加载失败：' + esc(e.message || '') + '</div>';
      }
    }

    if (kind === 'songs') await songsPage();
    else await listPage();
  };

  /* ---------- 旧收藏入口（保留） ---------- */
  views.favoritesLegacy = async function (el) {
    el.innerHTML = '<div class="page-head"><h1>收藏</h1><span class="sub">FAVORITES</span></div>' + loadingHTML();
    var local = window.Fav ? window.Fav.list() : [];
    var head = '<div class="page-head"><h1>收藏</h1><span class="sub">FAVORITES</span></div>';

    function render(songs, pending, note) {
      el.innerHTML = head +
        (note ? '<div class="hint" style="margin:-4px 0 12px">' + note + '</div>' : '') +
        (songs.length ? '<div id="favList">' + songsHTML(songs) + '</div>' : '<div class="empty"><div class="glyph">藏</div>还没有收藏的歌曲<br><a class="btn small" href="#/">去发现页逛逛</a></div>');
      if (songs.length) bindSongs(el.querySelector('#favList'), songs);
    }

    function details(ids) {
      if (!ids.length) return Promise.resolve([]);
      return get('/song/detail', { ids: ids.slice(0, 500).join(',') }).then(function (d) { return (d && d.songs) || []; });
    }

    if (!API.isLoggedIn()) {
      if (!local.length) {
        el.innerHTML = head + needLogin('登录后可查看「我喜欢的音乐」，未登录时的收藏会在登录后自动同步');
        return;
      }
      try {
        var songs = await details(local.map(function (x) { return x.id; }));
        render(songs, local.length, '当前为未登录收藏（' + local.length + ' 首），登录后会自动添加到「我喜欢的音乐」。');
      } catch (e) { render([], 0); }
      return;
    }

    try {
      var r = await get('/likelist', { uid: API.getSession().userId });
      var all = (r && r.ids) || [];
      var list = await details(all);
      render(list, 0, '共 ' + list.length + ' 首');
    } catch (e) {
      el.innerHTML = head + '<div class="empty">收藏加载失败：' + esc(e.message || '') + '</div>';
    }
  };

  /* ---------- 歌曲详情 / 评论区 ---------- */
  views.song = async function (el, q) {
    el.innerHTML = loadingHTML();
    try {
      var d = await get('/song/detail', { ids: q.id });
      var raw = (d && d.songs && d.songs[0]) || null;
      if (!raw) throw new Error('歌曲不存在');
      var t = Player.normalize(raw);
      var ly = await get('/lyric', { id: q.id }).catch(function () { return {}; });
      var lrc = (ly && ly.lrc && ly.lrc.lyric) || '';
      var liked = (window.Fav && window.Fav.has(t.id)) || (window.XY_LIKES && window.XY_LIKES[t.id]);
      el.innerHTML = '<div class="detail-head"><div class="detail-cover" style="width:190px">' + X.cover(t.cover, { size: 400, title: t.name }) + '</div>' +
        '<div class="detail-main"><div class="detail-kicker">SONG</div><h1 class="detail-title">' + esc(t.name) + '</h1>' +
        '<div class="detail-meta"><span>' + esc(t.artist) + '</span>' + (t.album ? '<span>' + esc(t.album) + '</span>' : '') +
        '<span>' + X.fmtDur(t.duration) + '</span></div>' +
        '<div class="detail-actions"><button class="btn solid" id="songPlay"><svg class="ico" style="width:16px;height:16px"><use href="#i-play"></use></svg>播放</button>' +
        '<button class="btn' + (liked ? ' solid' : '') + '" id="songLike"><svg class="ico" style="width:16px;height:16px"><use href="#i-heart' + (liked ? '-fill' : '') + '"></use></svg>' + (liked ? '已收藏' : '收藏') + '</button>' +
        '<button class="btn" id="songDl"><svg class="ico" style="width:16px;height:16px"><use href="#i-download"></use></svg>下载</button>' +
        '<a class="btn" href="#/artist/' + ((raw.ar && raw.ar[0] && raw.ar[0].id) || '') + '">歌手</a></div></div></div>' +
        '<div class="detail-tabs" id="songTabs"><button class="on" data-st="lyric">歌词</button><button data-st="cmt">评论 ' + (raw.commentCount || '') + '</button></div>' +
        '<div id="songBody"><div class="hint" style="white-space:pre-wrap;line-height:2;font-size:13px">' + esc(lrc || '暂无歌词') + '</div></div>';

      el.querySelector('#songPlay').onclick = function () { Player.playSong(raw); };
      el.querySelector('#songDl').onclick = function () { Player.downloadSong(t); };
      el.querySelector('#songLike').onclick = function () {
        var btn = this;
        if (!API.isLoggedIn()) {
          X.toast('登录后才能收藏歌曲', 'err');
          return;
        }
        var now = !!(window.XY_LIKES && window.XY_LIKES[t.id]);
        API.api('/like', { id: t.id, like: !now }).then(function () {
          window.XY_LIKES = window.XY_LIKES || {};
          window.XY_LIKES[t.id] = !now;
          btn.classList.toggle('solid', !now);
          btn.innerHTML = '<svg class="ico" style="width:16px;height:16px"><use href="#i-heart' + (!now ? '-fill' : '') + '"></use></svg>' + (!now ? '已收藏' : '收藏');
          X.toast(!now ? '已收藏' : '已取消收藏');
        }).catch(function (e2) { X.toast(e2.message, 'err'); });
      };
      el.querySelector('#songTabs').onclick = function (e) {
        var b = e.target.closest('[data-st]');
        if (!b) return;
        Array.prototype.forEach.call(this.children, function (x) { x.classList.remove('on'); });
        b.classList.add('on');
        var body = el.querySelector('#songBody');
        if (b.getAttribute('data-st') === 'lyric') {
          body.innerHTML = '<div class="hint" style="white-space:pre-wrap;line-height:2;font-size:13px">' + esc(lrc || '暂无歌词') + '</div>';
        } else {
          body.innerHTML = '<div id="songCmt">' + loadingHTML() + '</div>';
          loadComments(body.querySelector('#songCmt'), q.id, 'music');
        }
      };
    } catch (e) {
      el.innerHTML = '<div class="empty">歌曲加载失败：' + esc(e.message || '') + '</div>';
    }
  };



  /* ---------- 功能大全 ---------- */
  var FEAT_CATS = ['登录', '用户', '歌单', '歌曲', '搜索', '专辑', '歌手', '榜单', '发现', '推荐', '评论', '电台', '视频', '收藏', '云盘', '消息', '社区', '播客', '曲风', '会员', '云贝', '数字专辑', '音乐人', '听歌', '签到', '系统', '其他'];
  function featCat(route) {
    var seg = route.split('/').filter(Boolean)[0] || '';
    var map = {
      login: '登录', logout: '登录', register: '登录', captcha: '登录', cellphone: '登录', activate: '登录', nickname: '登录', avatar: '登录', bindings: '登录', binding: '登录',
      song: '歌曲', lyric: '歌曲', check: '歌曲', scrobble: '歌曲', search: '搜索', cloudsearch: '搜索',
      personalized: '发现', banner: '发现', homenew: '发现', homepage: '发现',
      playlist: '歌单', top: '榜单', toplist: '榜单', album: '专辑', digitalAlbum: '数字专辑', digitalalbum: '数字专辑',
      artist: '歌手', mv: '视频', video: '视频', mlog: '视频', dj: '电台', program: '电台', radio: '电台',
      topic: '社区', event: '社区', comment: '评论', user: '用户', follow: '用户', fans: '用户',
      like: '收藏', likelist: '收藏', star: '收藏', subscription: '收藏', cloud: '云盘', cloudsong: '云盘',
      daily: '推荐', recommend: '推荐', personal: '推荐', fm: '推荐', history: '推荐', recent: '推荐',
      msg: '消息', notice: '消息', notification: '消息', send: '消息', text: '消息',
      inner: '系统', batch: '系统', style: '曲风', genre: '曲风', vip: '会员', vipinfo: '会员',
      yunbei: '云贝', sign: '签到', musician: '音乐人', voice: '播客', record: '听歌', ugc: '用户',
      resource: '系统', audio: '听歌', sheet: '歌单', list: '榜单', rank: '榜单', play: '听歌',
      broadcast: '直播', listentogether: '一起听', starpick: '评论', share: '系统', calendar: '发现',
      music: '歌曲', playmode: '听歌', threshold: '系统', creator: '音乐人', fanscenter: '用户', weblog: '系统'
    };
    return map[seg] || '其他';
  }

  /* ---------- 功能大全（全量接口目录 + 深度集成页面入口） ---------- */
  var ICON_BY_CAT = {
    '登录': 'i-qr', '用户': 'i-user', '歌单': 'i-list', '歌曲': 'i-play', '搜索': 'i-search',
    '专辑': 'i-disc', '歌手': 'i-user', '榜单': 'i-chart', '发现': 'i-home', '推荐': 'i-shuffle',
    '评论': 'i-chat', '电台': 'i-radio', '视频': 'i-video', '收藏': 'i-heart', '云盘': 'i-cloud',
    '消息': 'i-chat', '社区': 'i-chat', '播客': 'i-radio', '曲风': 'i-eq', '会员': 'i-lock',
    '云贝': 'i-plus', '数字专辑': 'i-disc', '音乐人': 'i-user', '听歌': 'i-chart', '签到': 'i-check',
    '系统': 'i-settings', '其他': 'i-more', '直播': 'i-video', '一起听': 'i-list'
  };

  views.features = function (el) {
    var all = window.NCM_ENDPOINTS || [];
    var meta = window.NCM_FEATURE_META || {};
    var pages = (window.XY_FEATURE_PAGES || []).slice();
    var catOf = function (item) {
      if (item && item.cat) return item.cat;
      var m = meta[item.route];
      return (m && m.cat) || featCat(item.route);
    };
    var fnOf = function (e) {
      var m = meta[e.route] || {};
      return { name: m.name || e.name || e.route, desc: m.desc || '', route: e.route, method: e.method, login: !!m.login, cat: (m.cat || featCat(e.route)) };
    };
    var fns = all.map(fnOf).sort(function (a, b) { return a.route.localeCompare(b.route); });

    var endpointsCats = [];
    fns.forEach(function (f) { if (endpointsCats.indexOf(f.cat) < 0) endpointsCats.push(f.cat); });
    var CAT_ORDER = ['用户', '登录', '搜索', '歌曲', '歌单', '专辑', '歌手', '榜单', '发现', '推荐', '评论', '电台', '视频', '播客', '数字专辑', '云盘', '收藏', '消息', '社区', '曲风', '会员', '云贝', '音乐人', '听歌', '签到', '直播', '一起听', '系统', '其他'];
    endpointsCats.sort(function (a, b) {
      var ia = CAT_ORDER.indexOf(a), ib = CAT_ORDER.indexOf(b);
      if (ia < 0) ia = 99; if (ib < 0) ib = 99;
      return ia - ib;
    });

    el.innerHTML = '<div class="page-head"><h1>功能大全</h1><span class="sub">' + all.length + ' FEATURES</span></div>' +
      '<p class="hint" style="margin-bottom:10px">网易云音乐 API 的全部 ' + all.length + ' 个功能都在这里：点任意一项进入可运行的「功能运行台」，' +
      '自动生成参数表单，并把返回结果渲染成歌曲 / 歌单 / 评论等可播放可点击的界面，同时保留原始 JSON 方便排查。' +
      '需要登录的功能会标注红点。</p>' +
      '<div class="stat-grid">' +
      '<div class="stat-card"><b>' + all.length + '</b><span>全部接口</span></div>' +
      '<div class="stat-card"><b>' + pages.length + '</b><span>深度集成页面</span></div>' +
      '<div class="stat-card"><b>' + fns.filter(function (f) { return f.login; }).length + '</b><span>需要登录</span></div>' +
      '<div class="stat-card"><b>' + endpointsCats.length + '</b><span>功能分类</span></div>' +
      '</div>' +
      '<div class="searchbox" style="max-width:100%;margin-bottom:14px"><svg class="ico"><use href="#i-search"></use></svg>' +
      '<input id="featFilter" placeholder="搜索功能 / 接口路径，例如 登录、评论、/song/url、云贝"></div>' +
      '<div class="cat-strip" id="featCats"></div>' +
      '<div id="featBody"></div>' +
      '<div class="foot-note">接口源自 NeteaseCloudMusicApi 4.30.0 · 共 ' + all.length + ' 个 · 原始调试可前往「接口中心」</div>';

    var body = el.querySelector('#featBody');
    var filterEl = el.querySelector('#featFilter');
    var catsEl = el.querySelector('#featCats');
    var currentCat = '';

    function paintCats() {
      catsEl.innerHTML = '<button data-cat="" class="' + (currentCat ? '' : 'on') + '">全部</button>' +
        endpointsCats.map(function (c) {
          return '<button data-cat="' + X.attr(c) + '" class="' + (currentCat === c ? 'on' : '') + '">' + esc(c) +
            '<span style="opacity:.55;margin-left:5px;font-size:10px">' + fns.filter(function (f) { return f.cat === c; }).length + '</span></button>';
        }).join('');
    }
    function paint() {
      var f = (filterEl.value || '').trim().toLowerCase();
      var match = function (text) { return !f || String(text || '').toLowerCase().indexOf(f) >= 0; };
      var pageMatch = pages.filter(function (p) {
        return (!currentCat || p.cat === currentCat) &&
          (match(p.title) || match(p.desc) || match(p.path) || match(p.cat));
      });
      var fnMatch = fns.filter(function (x) {
        return (!currentCat || x.cat === currentCat) &&
          (match(x.name) || match(x.route) || match(x.desc) || match(x.cat));
      });
      var html = '';

      if (pageMatch.length) {
        var byCat = {};
        pageMatch.forEach(function (p) { (byCat[p.cat || '其他'] = byCat[p.cat || '其他'] || []).push(p); });
        html += '<section class="sec"><div class="sec-head"><h2>深度集成</h2><span class="en">' + pageMatch.length + ' PAGES</span></div>' +
          Object.keys(byCat).map(function (cat) {
            return '<div style="margin-top:6px"><div class="hint" style="margin:8px 0 6px;letter-spacing:.12em">' + esc(cat) + ' · ' + byCat[cat].length + '</div>' +
              '<div class="feature-grid">' + byCat[cat].map(function (p) {
                var icon = p.icon || ICON_BY_CAT[p.cat] || 'i-more';
                return '<div class="feature-card" data-page="' + X.attr(p.path) + '">' +
                  '<div class="fc-ico"><svg class="ico"><use href="#' + X.attr(icon) + '"></use></svg></div>' +
                  '<div class="fc-main"><div class="fc-t">' + esc(p.title) + '</div><div class="fc-d">' + esc(p.desc || p.en || '') + '</div></div>' +
                  '<span class="fc-tag">PAGE</span></div>';
              }).join('') + '</div></div>';
          }).join('') + '</section>';
      }

      if (fnMatch.length) {
        var groups = {};
        fnMatch.forEach(function (x) { (groups[x.cat] = groups[x.cat] || []).push(x); });
        var cats = Object.keys(groups);
        cats.sort(function (a, b) { return endpointsCats.indexOf(a) - endpointsCats.indexOf(b); });
        html += '<section class="sec"><div class="sec-head"><h2>全部接口</h2><span class="en">' + fnMatch.length + ' ENDPOINTS</span></div>' +
          cats.map(function (cat) {
            var items = groups[cat];
            return '<div class="fn-cat"><div class="cat-head"><b>' + esc(cat) + '</b><span>' + items.length + ' 项</span></div>' +
              '<div class="fn-list">' + items.map(function (x) {
                return '<div class="fn-item" data-route="' + X.attr(x.route) + '" title="' + X.attr(x.desc || x.name) + '">' +
                  (x.login ? '<span class="fn-login" title="需要登录"></span>' : '<span class="fn-login" style="background:transparent"></span>') +
                  '<span class="fn-t">' + esc(x.name) + '</span>' +
                  '<span class="fn-p">' + esc(x.route) + '</span>' +
                  '<span class="fn-m">' + esc(x.method || 'GET') + '</span></div>';
              }).join('') + '</div></div>';
          }).join('') + '</section>';
      }

      body.innerHTML = html || '<div class="empty">没有匹配的功能，换个关键词试试</div>';

      Array.prototype.forEach.call(body.querySelectorAll('.fn-item'), function (node) {
        node.onclick = function () { location.hash = '#/fn/' + encodeURIComponent(node.getAttribute('data-route')); };
      });
      Array.prototype.forEach.call(body.querySelectorAll('.feature-card'), function (node) {
        node.onclick = function () {
          var path = node.getAttribute('data-page') || '';
          if (/:[a-zA-Z0-9_]+/.test(path)) {
            X.toast('该页面需要 ID，请从歌曲 / 歌单 / 用户等入口进入', '', 2600);
            return;
          }
          location.hash = '#' + path;
        };
      });
    }
    catsEl.onclick = function (e) {
      var b = e.target.closest('[data-cat]');
      if (!b) return;
      currentCat = b.getAttribute('data-cat');
      paintCats();
      paint();
    };
    filterEl.oninput = function () { paint(); };
    paintCats();
    paint();
  };

  /* ---------- 消息 ---------- */
  views.messages = async function (el, q) {
    el.innerHTML = '<div class="page-head"><h1>消息</h1><span class="sub">MESSAGES</span></div>' + loadingHTML();
    if (!API.isLoggedIn()) {
      el.innerHTML = '<div class="page-head"><h1>消息</h1><span class="sub">MESSAGES</span></div>' + needLogin('私信与通知需要登录后查看');
      return;
    }
    var TABS = [
      { id: 'private', label: '私信', path: '/msg/private', params: { limit: 30 } },
      { id: 'comments', label: '评论', path: '/msg/comments', params: { uid: API.getSession().userId, limit: 30 } },
      { id: 'forward', label: '@我', path: '/msg/forwards', params: { limit: 30 } },
      { id: 'notice', label: '通知', path: '/msg/notices', params: { limit: 30 } }
    ];
    var current = (q && q.t) || 'private';
    el.innerHTML = '<div class="page-head"><h1>消息</h1><span class="sub">MESSAGES</span></div>' +
      '<div class="tabs" id="msgTabs">' + TABS.map(function (t) {
        return '<button data-mt="' + t.id + '" class="' + (t.id === current ? 'on' : '') + '">' + t.label + '</button>';
      }).join('') + '</div><div id="msgBody">' + loadingHTML() + '</div>';
    var body = el.querySelector('#msgBody');

    function pickText(x) {
      if (!x) return '';
      return x.lastMessage || x.msg || (x.comment && x.comment.content) || x.content || x.title || x.message || x.text || JSON.stringify(x).slice(0, 120);
    }
    function pickUser(x) {
      var u = x.user || x.fromUser || x.lastSender || {};
      return u.nickname || x.nickname || '';
    }
    function load(id) {
      var t = TABS.filter(function (x) { return x.id === id; })[0];
      body.innerHTML = loadingHTML();
      get(t.path, t.params).then(function (b) {
        var list = (b && (b.msgs || b.comments || b.forwards || b.notices || b.data)) || [];
        if (!Array.isArray(list)) list = (list && (list.msgs || list.comments || list.records)) || [];
        if (!list.length) { body.innerHTML = '<div class="empty">暂无消息</div>'; return; }
        body.innerHTML = '<div class="rows">' + list.map(function (x) {
          return '<div class="row"><div class="row-main"><div class="row-t">' + esc(pickUser(x) || '消息') + '</div>' +
            '<div class="row-s">' + esc(String(pickText(x)).slice(0, 80)) + '</div></div>' +
            (x.time ? '<span class="row-dur">' + relSafe(x.time) + '</span>' : '') + '</div>';
        }).join('') + '</div>';
      }).catch(function (e2) {
        body.innerHTML = '<div class="empty">' + esc(e2.message || '消息加载失败') + '</div>';
      });
    }
    el.querySelector('#msgTabs').onclick = function (e) {
      var b = e.target.closest('[data-mt]');
      if (!b) return;
      Array.prototype.forEach.call(this.children, function (x) { x.classList.remove('on'); });
      b.classList.add('on');
      current = b.getAttribute('data-mt');
      load(current);
    };
    load(current);
  };



  /* ---------- 会员 / 听歌足迹 / 话题 / 播客（真实数据页） ---------- */
  function firstNum(obj, keys) {
    if (!obj) return null;
    for (var i = 0; i < keys.length; i++) {
      var v = obj[keys[i]];
      if (typeof v === 'number' && isFinite(v)) return v;
    }
    return null;
  }
  function pickList(obj, keys) {
    if (!obj) return [];
    for (var i = 0; i < keys.length; i++) {
      if (Array.isArray(obj[keys[i]])) return obj[keys[i]];
    }
    return [];
  }

  views.vip = async function (el) {
    el.innerHTML = '<div class="page-head"><h1>会员</h1><span class="sub">VIP</span></div>' + loadingHTML();
    if (!API.isLoggedIn()) { el.innerHTML = '<div class="page-head"><h1>会员</h1><span class="sub">VIP</span></div>' + needLogin('会员信息需要登录后查看'); return; }
    try {
      var res = await Promise.all([
        get('/vip/info', {}).catch(function () { return {}; }),
        get('/vip/growthpoint', {}).catch(function () { return {}; }),
        get('/vip/tasks', {}).catch(function () { return {}; })
      ]);
      var info = (res[0] && res[0].data) || {};
      var growth = (res[1] && res[1].data) || {};
      var tasks = pickList(res[2] && res[2].data, ['list', 'tasks', 'taskList']);
      var assoc = info.associator || info;
      var vipName = assoc.vipName || assoc.vipCode || '普通用户';
      var expire = assoc.expireTime ? X.fmtDate(assoc.expireTime) : '';
      var gp = firstNum(growth, ['growthpoint', 'point', 'total', 'growthPoint']) || firstNum(info, ['growthpoint', 'point']) || 0;
      el.innerHTML = '<div class="page-head"><h1>会员</h1><span class="sub">VIP</span></div>' +
        '<div class="detail-head" style="padding-top:0"><div class="detail-cover" style="width:120px"><div class="artist-cover">' + X.cover('', { size: 220, title: 'V' }) + '</div></div>' +
        '<div class="detail-main"><div class="detail-kicker">MEMBERSHIP</div><h1 class="detail-title" style="font-size:24px">' + esc(vipName) + '</h1>' +
        '<div class="detail-meta"><span>成长值 ' + esc(String(gp)) + '</span>' + (expire ? '<span>有效期至 ' + esc(expire) + '</span>' : '') + '</div>' +
        '<p class="hint">会员权益、成长值与任务均来自 /vip 接口，领取操作请在接口中心执行。</p></div></div>' +
        sec('会员任务', 'TASKS', '', tasks.length ? '<div class="rows">' + tasks.map(function (t) {
          var name = t.taskName || t.name || t.title || '会员任务';
          var reward = t.reward || t.point || t.growthPoint || '';
          return '<div class="row"><div class="row-main"><div class="row-t">' + esc(name) + '</div><div class="row-s">' + (reward ? '奖励 ' + esc(String(reward)) : '') + '</div></div>' +
            '<span class="tag">' + (t.status === 2 || t.finished ? '已完成' : '进行中') + '</span></div>';
        }).join('') + '</div>' : '<div class="empty">暂无会员任务</div>');
    } catch (e) {
      el.innerHTML = '<div class="page-head"><h1>会员</h1></div><div class="empty">会员信息加载失败</div>';
    }
  };

  views.footprint = async function (el) {
    el.innerHTML = '<div class="page-head"><h1>听歌足迹</h1><span class="sub">FOOTPRINT</span></div>' + loadingHTML();
    if (!API.isLoggedIn()) { el.innerHTML = '<div class="page-head"><h1>听歌足迹</h1><span class="sub">FOOTPRINT</span></div>' + needLogin('听歌足迹需要登录后查看'); return; }
    try {
      var res = await Promise.all([
        get('/listen/data/total', {}).catch(function () { return {}; }),
        get('/listen/data/realtime/report', { type: 'week' }).catch(function () { return {}; }),
        get('/listen/data/today/song', {}).catch(function () { return {}; })
      ]);
      var total = (res[0] && res[0].data) || {};
      var week = (res[1] && res[1].data) || {};
      var today = res[2] && res[2].data;
      var totalSec = firstNum(total, ['totalDuration', 'duration', 'total']) || 0;
      var weekSec = firstNum(week, ['duration', 'totalDuration', 'listenTime']) || 0;
      var songs = pickList(today, ['list', 'songs', 'data']);
      el.innerHTML = '<div class="page-head"><h1>听歌足迹</h1><span class="sub">FOOTPRINT</span></div>' +
        '<div class="stat-row" style="margin:8px 0 18px">' +
        '<div><b>' + (totalSec ? (totalSec / 3600).toFixed(1) : '0') + '</b><span>累计小时</span></div>' +
        '<div><b>' + (weekSec ? (weekSec / 3600).toFixed(1) : '0') + '</b><span>本周小时</span></div>' +
        '<div><b>' + songs.length + '</b><span>今日歌曲</span></div></div>' +
        sec('今日收听', 'TODAY', '', songs.length ? '<div id="fpList">' + songsHTML(songs.map(function (x) { return x.song || x.data || x; })) + '</div>' : '<div class="empty">今天还没有听歌记录</div>');
      var box = el.querySelector('#fpList');
      if (box) bindSongs(box, songs.map(function (x) { return x.song || x.data || x; }));
    } catch (e) {
      el.innerHTML = '<div class="page-head"><h1>听歌足迹</h1></div><div class="empty">足迹加载失败</div>';
    }
  };

  views.topics = async function (el) {
    el.innerHTML = '<div class="page-head"><h1>话题</h1><span class="sub">TOPICS</span></div>' + loadingHTML();
    try {
      var body = await get('/hot/topic', { limit: 30, offset: 0 });
      var list = pickList(body && body.data, ['hotTopicList', 'list', 'topics']) || pickList(body, ['hotTopicList', 'list', 'topics']);
      el.innerHTML = '<div class="page-head"><h1>话题</h1><span class="sub">TOPICS</span></div>' +
        (list.length ? '<div class="grid playlists">' + list.map(function (t) {
          var id = t.actId || t.id;
          return '<a class="card" href="#/topic/' + id + '">' + X.cover(t.coverUrl || t.picUrl || t.imgUrl, { size: 300, title: t.title || t.name }) +
            '<div class="card-title">' + esc(t.title || t.name || '话题') + '</div>' +
            '<div class="card-sub">' + esc((t.description || t.desc || '').slice(0, 30)) + '</div></a>';
        }).join('') + '</div>' : '<div class="empty">暂无热门话题</div>');
    } catch (e) {
      el.innerHTML = '<div class="page-head"><h1>话题</h1></div><div class="empty">话题加载失败</div>';
    }
  };

  views.topic = async function (el, q) {
    el.innerHTML = '<div class="page-head"><h1>话题详情</h1><span class="sub">TOPIC</span></div>' + loadingHTML();
    try {
      var body = await get('/topic/detail', { actid: q.id });
      var d = (body && body.data) || {};
      var events = pickList(d, ['events', 'eventList', 'list']);
      el.innerHTML = '<div class="page-head"><h1>' + esc(d.title || d.name || '话题详情') + '</h1></div>' +
        (d.description || d.desc ? '<p class="hint" style="line-height:2">' + esc(d.description || d.desc) + '</p>' : '') +
        sec('热门动态', 'EVENTS', '', events.length ? '<div class="rows">' + events.map(function (x) {
          var u = x.user || {};
          return '<div class="row"><div class="avatar-sm">' + X.cover(u.avatarUrl, { size: 60, title: u.nickname }) + '</div>' +
            '<div class="row-main"><div class="row-t">' + esc(u.nickname || '用户') + '</div><div class="row-s">' + esc(String(x.content || x.msg || '').slice(0, 60)) + '</div></div></div>';
        }).join('') + '</div>' : '<div class="empty">暂无动态</div>');
    } catch (e) {
      el.innerHTML = '<div class="page-head"><h1>话题详情</h1></div><div class="empty">话题加载失败</div>';
    }
  };

  views.podcast = async function (el) {
    el.innerHTML = '<div class="page-head"><h1>播客</h1><span class="sub">PODCAST</span></div>' +
      '<div class="searchbox" style="margin-bottom:14px"><svg class="ico"><use href="#i-search"></use></svg><input id="pcInput" placeholder="搜索播客名称"></div><div id="pcBody">' + loadingHTML() + '</div>';
    var body = el.querySelector('#pcBody');
    function load(name) {
      body.innerHTML = loadingHTML();
      get('/voicelist/search', { podcastName: name || '', limit: 30, offset: 0 }).then(function (b) {
        var list = pickList(b && b.data, ['list', 'voicelists', 'data']) || pickList(b, ['list', 'voicelists']);
        body.innerHTML = list.length ? '<div class="grid playlists">' + list.map(function (p) {
          return '<a class="card" href="#/podcast/' + (p.id || p.voiceListId) + '">' + X.cover(p.coverUrl || p.picUrl, { size: 300, title: p.name }) +
            '<div class="card-title">' + esc(p.name || '播客') + '</div><div class="card-sub">' + esc(p.description || '') + '</div></a>';
        }).join('') + '</div>' : '<div class="empty">没有找到播客</div>';
      }).catch(function () { body.innerHTML = '<div class="empty">播客加载失败</div>'; });
    }
    load('');
    el.querySelector('#pcInput').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') load(this.value.trim());
    });
  };

  views['podcast-detail'] = async function (el, q) {
    el.innerHTML = loadingHTML();
    try {
      var res = await Promise.all([
        get('/voicelist/detail', { id: q.id }).catch(function () { return {}; }),
        get('/voicelist/list', { voiceListId: q.id, limit: 100, offset: 0 }).catch(function () { return {}; })
      ]);
      var d = (res[0] && res[0].data) || {};
      var voices = pickList(res[1] && res[1].data, ['list', 'voices', 'data']);
      el.innerHTML = '<div class="detail-head"><div class="detail-cover" style="width:160px">' + X.cover(d.coverUrl || d.picUrl, { size: 400, title: d.name }) + '</div>' +
        '<div class="detail-main"><div class="detail-kicker">PODCAST</div><h1 class="detail-title">' + esc(d.name || '播客') + '</h1>' +
        '<div class="detail-meta"><span>' + voices.length + ' 期</span><span>' + esc((d.description || '').slice(0, 40)) + '</span></div></div></div>' +
        sec('声音列表', 'VOICES', '', voices.length ? '<div class="rows">' + voices.map(function (v, i) {
          return '<div class="row" data-voice="' + i + '"><span class="row-idx">' + String(i + 1).padStart(2, '0') + '</span>' +
            X.cover(v.coverUrl, { size: 80, title: v.name }) +
            '<div class="row-main"><div class="row-t">' + esc(v.name || '') + '</div><div class="row-s">' + esc(v.artistName || '') + '</div></div>' +
            '<span class="row-dur">' + X.fmtDur(v.duration) + '</span></div>';
        }).join('') + '</div>' : '<div class="empty">暂无声音</div>');
      var box = el.querySelector('.rows');
      if (box) box.onclick = function (e) {
        var row = e.target.closest('[data-voice]');
        if (!row) return;
        var v = voices[+row.getAttribute('data-voice')];
        var song = v.mainSong || v.song;
        if (song && song.id) Player.playSong(song);
        else X.toast('该声音暂不支持直接播放');
      };
    } catch (e) {
      el.innerHTML = '<div class="empty">播客加载失败</div>';
    }
  };



  /* ---------- 播放记录（当前歌曲 + 进度） ---------- */
  views.history = function (el) {
    var saved = X.readJSON(X.keys.queue, null) || {};
    var track = (saved.queue && saved.queue[saved.index]) || saved.track || null;
    var pos = Number(saved.pos) || 0;
    var dur = track ? (Number(track.duration) || 0) / 1000 : 0;
    var pct = dur ? Math.min(100, pos / dur * 100) : 0;
    var plays = (window.History && History.plays()) || [];

    var head = '<div class="page-head"><h1>播放记录</h1><span class="sub">RESUME</span></div>';
    var card = '';
    if (track) {
      card = '<div class="detail-head" style="padding-top:0">' +
        '<div class="detail-cover" style="width:170px">' + X.cover(track.cover, { size: 400, title: track.name }) + '</div>' +
        '<div class="detail-main"><div class="detail-kicker">上次播放 · ' + X.fmtDate(saved.savedAt || Date.now()) + '</div>' +
        '<h1 class="detail-title">' + esc(track.name) + '</h1>' +
        '<div class="detail-meta"><span>' + esc(track.artist || '未知') + '</span>' +
        (track.album ? '<span>' + esc(track.album) + '</span>' : '') +
        '<span>' + X.fmtTime(pos) + ' / ' + X.fmtTime(dur) + '</span></div>' +
        '<div class="pb-progress" style="max-width:420px;margin:8px 0 16px"><span>' + X.fmtTime(pos) + '</span>' +
        '<div class="range"><div class="range-fill" style="width:' + pct + '%"></div><div class="range-dot" style="left:' + pct + '%"></div></div>' +
        '<span>' + X.fmtTime(dur) + '</span></div>' +
        '<div class="detail-actions"><button class="btn solid" id="resumeBtn" type="button">继续播放</button>' +
        '<button class="btn" id="restartBtn" type="button">从头播放</button>' +
        '<button class="btn" id="clearPosBtn" type="button">清除进度</button></div>' +
        '<p class="hint" style="margin-top:12px">关闭应用后再次打开，点「继续播放」会从上次的 ' + X.fmtTime(pos) + ' 继续。</p>' +
        '</div></div>';
    } else {
      card = '<div class="empty"><div class="glyph">录</div>还没有播放记录<br><a class="btn small" href="#/">去听一首</a></div>';
    }

    var recent = '';
    if (plays.length) {
      var songs = plays.map(function (x) {
        return {
          id: x.id, name: x.name,
          ar: [{ name: x.artist || '未知' }],
          al: { name: x.album || '', picUrl: x.cover || '' },
          dt: x.duration || 0
        };
      });
      recent = sec('最近听过', 'RECENT', '', '<div id="histList">' + songsHTML(songs) + '</div>');
      setTimeout(function () {
        var box = el.querySelector('#histList');
        if (box) bindSongs(box, songs);
      }, 0);
    }

    el.innerHTML = head + card + recent +
      '<div class="foot-note">播放进度保存在本机；换设备或清空浏览器数据后不再保留</div>';

    var resumeBtn = el.querySelector('#resumeBtn');
    if (resumeBtn) resumeBtn.onclick = function () {
      if (window.Player && Player.resume) Player.resume();
      X.toast('正在从 ' + X.fmtTime(pos) + ' 继续播放');
    };
    var restartBtn = el.querySelector('#restartBtn');
    if (restartBtn) restartBtn.onclick = function () {
      var q = X.readJSON(X.keys.queue, null);
      if (q) { q.pos = 0; X.writeJSON(X.keys.queue, q); }
      if (window.Player && Player.resume) Player.resume();
      X.toast('从头播放');
    };
    var clearBtn = el.querySelector('#clearPosBtn');
    if (clearBtn) clearBtn.onclick = function () {
      var q = X.readJSON(X.keys.queue, null);
      if (q) { q.pos = 0; X.writeJSON(X.keys.queue, q); }
      views.history(el);
      X.toast('已清除播放进度');
    };
  };


  /* ---------- 更多（功能收敛页） ---------- */
  views.more = function (el) {
    var groups = [
      { title: '音乐', items: [
        { href: '#/favorites', icon: 'i-heart', name: '收藏', en: 'LIKED' },
        { href: '#/daily', icon: 'i-sun', name: '每日推荐', en: 'DAILY' },
        { href: '#/local', icon: 'i-disc', name: '本地音乐', en: 'LOCAL' },
        { href: '#/cloud', icon: 'i-cloud', name: '云盘', en: 'CLOUD' },
        { href: '#/recent', icon: 'i-refresh', name: '最近播放', en: 'RECENT' },
        { href: '#/history', icon: 'i-list', name: '播放记录', en: 'RESUME' }
      ] },
      { title: '发现', items: [
        { href: '#/rank', icon: 'i-chart', name: '榜单', en: 'TOPLIST' },
        { href: '#/radio', icon: 'i-radio', name: '电台', en: 'RADIO' },
        { href: '#/video', icon: 'i-video', name: '视频', en: 'VIDEO' },
        { href: '#/podcast', icon: 'i-eq', name: '播客', en: 'PODCAST' },
        { href: '#/square', icon: 'i-disc', name: '歌单广场', en: 'SQUARE' },
        { href: '#/fm', icon: 'i-radio', name: '漫游', en: 'PERSONAL FM' }
      ] },
      { title: '社区', items: [
        { href: '#/messages', icon: 'i-chat', name: '消息', en: 'MESSAGES' },
        { href: '#/topics', icon: 'i-chat', name: '话题', en: 'TOPICS' },
        { href: '#/listen', icon: 'i-eq', name: '听歌识曲', en: 'LISTEN' },
        { href: '#/vip', icon: 'i-star', name: '会员', en: 'VIP' },
        { href: '#/yunbei', icon: 'i-disc', name: '云贝', en: 'YUNBEI' },
        { href: '#/footprint', icon: 'i-home', name: '听歌足迹', en: 'FOOTPRINT' }
      ] },
      { title: '系统', items: [
        { href: '#/settings', icon: 'i-settings', name: '设置', en: 'SETTINGS' },
        { href: '#/features', icon: 'i-menu', name: '功能大全', en: 'FEATURES' },
        { href: '#/api', icon: 'i-api', name: '接口中心', en: 'API' }
      ] }
    ];

    var html = '<div class="more-page"><div class="page-head"><h1>更多</h1><span class="sub">MORE</span></div>';
    groups.forEach(function (g) {
      html += '<section class="more-group"><h2>' + esc(g.title) + '</h2><div class="more-grid">';
      g.items.forEach(function (it) {
        html += '<a class="more-card" href="' + it.href + '">' +
          '<span class="mc-ico"><svg class="ico"><use href="#' + it.icon + '"></use></svg></span>' +
          '<span><b>' + esc(it.name) + '</b><i>' + esc(it.en) + '</i></span></a>';
      });
      html += '</div></section>';
    });
    html += '</div>';
    el.innerHTML = html;
  };

  /* ---------- 本地音乐 ---------- */
  views.local = function (el) {
    var Local = window.XY.Local;
    if (!Local || !Local.available()) {
      el.innerHTML = '<div class="empty"><div class="glyph">本地</div>本地音乐仅在桌面版可用' +
        '<div style="margin-top:16px"><a class="btn small" href="#/settings">去设置</a></div></div>';
      return;
    }

    function paint() {
      var list = Local.tracks();
      var cfg = Local.config();
      var head = '<div class="page-head"><h1>本地音乐</h1><span class="sub">LOCAL LIBRARY</span></div>' +
        '<div class="local-head"><div><div class="local-path">' +
        (cfg.playDir ? '播放文件夹：' + esc(cfg.playDir) : '还没有选择音频播放文件夹') +
        '</div><div class="local-path">' + (list.length ? '共 ' + list.length + ' 首' : '扫描后会在这里列出文件') + '</div></div></div>' +
        '<div class="local-actions">' +
        '<button class="btn small solid" id="locPlayAll" type="button"' + (list.length ? '' : ' disabled') + '>播放全部</button>' +
        '<button class="btn small" id="locScan" type="button">重新扫描</button>' +
        '<button class="btn small" id="locPick" type="button">选择文件夹</button>' +
        '</div>';

      var body = '';
      if (!list.length) {
        body = '<div class="empty"><div class="glyph">本地</div>选择文件夹并扫描后，本地歌曲会出现在这里</div>';
      } else {
        body = '<div class="rows local-list">' + list.map(function (t, i) {
          var d = t.duration ? X.fmtDur(t.duration) : '';
          return '<div class="row" data-li="' + i + '"><span class="row-idx">' + String(i + 1).padStart(2, '0') + '</span>' +
            X.cover(t.cover, { size: 80, title: t.name }) +
            '<div class="row-main"><div class="row-t">' + esc(t.name) + '</div>' +
            '<div class="row-s">' + esc(t.artist || '本地文件') + (t.album ? ' · ' + esc(t.album) : '') + '</div></div>' +
            '<span class="row-dur">' + d + '</span></div>';
        }).join('') + '</div>';
      }
      el.innerHTML = head + body;

      var pick = el.querySelector('#locPick');
      if (pick) pick.onclick = function () {
        Local.pickFolder('play').then(function (dir) {
          if (!dir) return;
          X.toast('已选择文件夹，正在扫描…');
          return Local.scan().then(function () { paint(); X.toast('扫描完成'); })
            .catch(function (e) { X.toast(e.message || '扫描失败', 'err'); });
        });
      };
      var scan = el.querySelector('#locScan');
      if (scan) scan.onclick = function () {
        X.toast('正在扫描…');
        Local.scan().then(function () { paint(); X.toast('扫描完成'); })
          .catch(function (e) { X.toast(e.message || '扫描失败', 'err'); });
      };
      var all = el.querySelector('#locPlayAll');
      if (all) all.onclick = function () { Local.playAll(); };
      var rows = el.querySelector('.local-list');
      if (rows) rows.onclick = function (e) {
        var row = e.target.closest('[data-li]');
        if (!row) return;
        Local.playAt(Number(row.getAttribute('data-li')));
      };
    }
    paint();
  };

  window.Views = views;
  window.Views.clearTimers = clearTimers;
  window.Views.openMv = openMv;
  window.Views.openVideo = openVideo;
  window.Views.needLogin = needLogin;
})();

/* 兜底：某些列表重绘/第三方绑定丢失时，仍能点击歌曲行切歌 */
(function () {
  if (!window.Player) return;
  document.addEventListener('click', function (e) {
    if (!e || e.defaultPrevented || e.__xyHandled) return;
    var t = e.target;
    if (!t || !t.closest) return;
    if (t.closest('button,a,input,textarea,select,[data-menu],[data-rm],[data-like],[data-fav],[data-add],[data-dl],[data-cmt]')) return;
    var row = t.closest('.row[data-i]');
    if (!row) return;
    var p = row.parentElement;
    var songs = null;
    while (p && p !== document.body) { if (p.__xySongs) { songs = p.__xySongs; break; } p = p.parentElement; }
    if (!songs) return;
    var i = Number(row.getAttribute('data-i'));
    if (!(i >= 0) || !songs[i]) return;
    try { Player.playList(songs, i, { pauseFirst: true }); } catch (err) {}
  }, false);
})();
