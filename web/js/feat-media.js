/* Undula · 电台 / 节目 / MV / 视频 / 数字专辑 / 播客 / 曲风
 * 将 NeteaseCloudMusicApi 4.30.0 中 media 相关只读接口接入播放器界面。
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

  function pad2(n) {
    n = String(n);
    return n.length < 2 ? '0' + n : n;
  }

  function arr(v) { return Array.isArray(v) ? v : []; }

  function cnt(n) { return X.fmtCount(n); }

  function rel(ts) {
    if (!ts) return '';
    try { return X.relTime(ts) || ''; } catch (e) { return ''; }
  }

  function dateStr(ts) {
    var n = Number(ts) || 0;
    if (!n) return '';
    var d = new Date(n);
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function errText(e) { return XK.errText(e); }

  /* 带时间戳的只读请求（避免浏览器 / 中间层缓存） */
  function get(path, params) {
    var out = {};
    if (params) {
      for (var k in params) {
        if (Object.prototype.hasOwnProperty.call(params, k)) out[k] = params[k];
      }
    }
    if (!out.timestamp) out.timestamp = Date.now();
    return XK.get(path, out);
  }

  /* 请求包装：失败转成 {__error}，页面其余部分照常渲染 */
  function soft(p) {
    return p.then(function (b) { return b; }, function (e) { return { __error: e }; });
  }
  function okOf(r) { return r && !r.__error ? r : {}; }
  function errOf(r) { return r && r.__error ? r.__error : null; }

  function pageHead(title, sub, desc) { return XK.pageHead(title, sub, desc); }
  function loading(text) { return XK.loading(text || '正在拾取…'); }
  function emptyBox(text) { return XK.empty(text); }
  function sec(title, en, body, more) { return XK.sec(title, en, body, more); }

  function moreBtn(label) {
    return '<div class="load-more" style="text-align:center;padding:16px 0">' +
      '<button class="btn small" data-more="1">' + esc(label || '加载更多') + '</button></div>';
  }

  function loginBox(text) {
    return '<div class="empty"><div class="glyph">U</div>' + esc(text || '此功能需要登录后使用') +
      '<div style="margin-top:14px"><a class="btn small" href="#/login">前往登录</a></div></div>';
  }

  function hint(text) { return '<p class="hint" style="line-height:1.9;margin:6px 0">' + text + '</p>'; }

  function textBlock(s) {
    return esc(String(s || '')).replace(/\r\n/g, '\n').replace(/\n/g, '<br>');
  }

  /* 把接口里可能出现的字符串 / 数组 / 对象统一转成可展示文本 */
  function textOf(v) {
    if (v == null) return '';
    if (typeof v === 'string') return v;
    if (typeof v === 'number' || typeof v === 'boolean') return String(v);
    if (Array.isArray(v)) return v.map(textOf).filter(Boolean).join('\n');
    if (typeof v === 'object') {
      var keys = ['text', 'content', 'desc', 'description', 'name', 'title', 'msg'];
      for (var i = 0; i < keys.length; i++) {
        if (typeof v[keys[i]] === 'string' && v[keys[i]]) return v[keys[i]];
      }
      return '';
    }
    return String(v);
  }

  /* =========================================================
   * 二、歌曲与播放
   * ========================================================= */
  function songFrom(item) {
    if (!item) return null;
    var base = item;
    if (base.data) base = base.data;
    var raw = base.mainSong || base.song || base.mainTrack || base;
    if (raw && !raw.id && raw.song) raw = raw.song;
    if (!raw || !raw.id) return null;
    var artists = arr(raw.ar).length ? arr(raw.ar) : (arr(raw.artists).length ? arr(raw.artists) : (raw.artist ? [{ name: raw.artist }] : []));
    var album = raw.al || raw.album || {};
    var cover = raw.cover || raw.picUrl || album.picUrl || album.blurPicUrl || base.coverUrl || base.cover || '';
    return {
      id: raw.id,
      name: raw.name || base.name || '未命名音频',
      ar: artists,
      al: { id: album.id || 0, name: album.name || '', picUrl: cover },
      dt: raw.dt || raw.duration || base.duration || 0,
      fee: raw.fee,
      mv: raw.mv || 0
    };
  }

  function programSong(p) {
    if (!p) return null;
    var s = songFrom(p.mainSong || p.song || p);
    if (s && !s.al.picUrl) s.al.picUrl = p.coverUrl || '';
    return s;
  }

  function songsOfPrograms(list) {
    var out = [];
    arr(list).forEach(function (p) {
      var s = programSong(p);
      if (s) out.push(s);
    });
    return out;
  }

  function playSongs(songs, index) {
    if (!arr(songs).length) { X.toast('暂无可播放的音频', 'err'); return; }
    Player.playList(songs, index || 0);
  }

  function queueSongs(songs) {
    if (!arr(songs).length) { X.toast('暂无可加入队列的音频', 'err'); return; }
    Player.addToQueue(songs);
  }

  /* =========================================================
   * 三、渲染片段
   * ========================================================= */
  function detailHead(coverUrl, kicker, title, metaHtml, actionsHtml, desc) {
    return '<div class="detail-head">' +
      '<div class="detail-cover">' + X.cover(coverUrl, { size: 400, title: title }) + '</div>' +
      '<div class="detail-main"><div class="detail-kicker">' + esc(kicker || '') + '</div>' +
      '<h1 class="detail-title">' + esc(title || '') + '</h1>' +
      '<div class="detail-meta">' + (metaHtml || '') + '</div>' +
      '<div class="detail-actions">' + (actionsHtml || '') + '</div>' +
      (desc ? '<div class="detail-desc" data-desc="1">' + esc(desc) + '</div>' : '') +
      '</div></div>';
  }

  function bindDescToggle(root) {
    var d = root.querySelector('[data-desc]');
    if (d) d.onclick = function () { this.classList.toggle('open'); };
  }

  function chipsRow(label, values, active, attr) {
    return '<div class="mini-actions" style="margin:4px 0 8px">' +
      '<span class="hint" style="min-width:44px">' + esc(label) + '</span>' +
      values.map(function (v) {
        var val = (v && typeof v === 'object') ? v.value : v;
        var text = (v && typeof v === 'object') ? v.label : v;
        return '<button class="chip' + (String(val) === String(active) ? ' on' : '') + '" ' +
          attr + '="' + X.attr(val) + '">' + esc(text) + '</button>';
      }).join('') + '</div>';
  }

  function radioCards(list, opts) {
    opts = opts || {};
    list = arr(list).filter(Boolean);
    if (!list.length) return emptyBox(opts.emptyText || '暂无电台');
    return '<div class="grid">' + list.map(function (r) {
      var id = r.id || r.radioId || r.djRadioId;
      var name = r.name || (r.dj && r.dj.nickname) || '电台';
      var cover = r.picUrl || r.coverUrl || (r.dj && r.dj.avatarUrl) || r.avatarUrl || '';
      var badge = r.rank ? '第 ' + r.rank + ' 名' : (r.programCount ? r.programCount + ' 期' : (r.playCount ? cnt(r.playCount) : ''));
      var sub = r.creatorName || r.rcmdText || r.rcmdtext || (r.dj && r.dj.nickname) || r.category || '';
      return '<a class="card" href="#/dj/' + X.attr(id) + '">' +
        X.cover(cover, { size: 300, title: name, badge: badge }) +
        '<div class="card-title">' + esc(name) + '</div>' +
        (sub ? '<div class="card-sub">' + esc(String(sub).slice(0, 38)) + '</div>' : '') + '</a>';
    }).join('') + '</div>';
  }

  function anchorCards(list, opts) {
    opts = opts || {};
    list = arr(list).filter(Boolean);
    if (!list.length) return emptyBox(opts.emptyText || '暂无主播');
    return '<div class="grid">' + list.map(function (u) {
      var id = u.id || u.userId;
      var name = u.nickName || u.nickname || '主播';
      return '<a class="card" href="#/user/' + X.attr(id) + '">' +
        '<div class="artist-cover">' + X.cover(u.avatarUrl || u.avatar, { size: 300, title: name }) + '</div>' +
        '<div class="card-title" style="text-align:center">' + esc(name) + '</div>' +
        '<div class="card-sub" style="text-align:center">第 ' + esc(String(u.rank || '-')) + ' 名 · 热度 ' + cnt(u.score) + '</div></a>';
    }).join('') + '</div>';
  }

  function unwrapProgram(x) { return x && x.program ? x.program : x; }

  function programCards(list, opts) {
    opts = opts || {};
    var items = arr(list).map(unwrapProgram).filter(function (p) { return p && p.id; });
    if (!items.length) return emptyBox(opts.emptyText || '暂无节目');
    return '<div class="grid">' + items.map(function (p) {
      var name = p.name || '节目';
      return '<a class="card" href="#/program/' + X.attr(p.id) + '">' +
        X.cover(p.coverUrl, { size: 300, title: name }) +
        '<div class="card-title">' + esc(name) + '</div>' +
        '<div class="card-sub">' + esc((p.radio && p.radio.name) || (p.dj && p.dj.nickname) || '') + '</div></a>';
    }).join('') + '</div>';
  }

  function mvCards(list) {
    list = arr(list).filter(Boolean);
    if (!list.length) return emptyBox('暂无 MV');
    return '<div class="grid videos">' + list.map(function (m) {
      var name = m.name || m.title || 'MV';
      var cover = m.cover || m.picUrl || m.imgurl || '';
      return '<a class="card" href="#/mv/' + X.attr(m.id) + '"><div class="cover" style="aspect-ratio:16/9">' +
        (cover ? '<img src="' + X.attr(X.picUrl(cover, 500)) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' : '') +
        '<span class="cover-fallback">' + esc(X.fallbackChar(name)) + '</span>' +
        (m.playCount ? '<span class="badge">' + cnt(m.playCount) + '</span>' : '') + '</div>' +
        '<div class="card-title">' + esc(name) + '</div>' +
        '<div class="card-sub">' + esc(m.artistName || (m.artists && m.artists[0] && m.artists[0].name) || '') + '</div></a>';
    }).join('') + '</div>';
  }

  function videoCards(list) {
    list = arr(list).filter(Boolean);
    if (!list.length) return emptyBox('暂无视频');
    return '<div class="grid videos">' + list.map(function (v) {
      var vid = v.vid || v.videoId || v.id;
      var name = v.title || v.name || '视频';
      var cover = v.coverUrl || v.cover || '';
      var creator = (arr(v.creator)[0] && (arr(v.creator)[0].userName || arr(v.creator)[0].nickname)) || v.creatorName || '';
      return '<a class="card" href="#/video-detail/' + X.attr(vid) + '"><div class="cover" style="aspect-ratio:16/9">' +
        (cover ? '<img src="' + X.attr(X.picUrl(cover, 500)) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' : '') +
        '<span class="cover-fallback">' + esc(X.fallbackChar(name)) + '</span>' +
        (v.playTime ? '<span class="badge">' + cnt(v.playTime) + '</span>' : '') + '</div>' +
        '<div class="card-title">' + esc(name) + '</div>' +
        '<div class="card-sub">' + esc(String(creator).slice(0, 30)) + '</div></a>';
    }).join('') + '</div>';
  }

  function digitalCards(list, salesMap) {
    list = arr(list).filter(Boolean);
    if (!list.length) return emptyBox('暂无数字专辑');
    return '<div class="grid">' + list.map(function (p) {
      var albumId = p.albumId || p.id;
      var sales = salesMap ? salesMap[String(albumId)] : null;
      var num = (sales != null) ? sales : p.saleNum;
      var badge = p.rank ? '第 ' + p.rank + ' 名' : '';
      var price = (p.price != null && p.price !== '') ? ' · ￥' + p.price : '';
      return '<a class="card" href="#/digital/' + X.attr(albumId) + '">' +
        X.cover(p.coverUrl, { size: 300, title: p.albumName, badge: badge }) +
        '<div class="card-title">' + esc(p.albumName || '数字专辑') + '</div>' +
        '<div class="card-sub">' + esc(p.artistName || '') + (num != null ? ' · 销量 ' + cnt(num) : '') + esc(price) + '</div></a>';
    }).join('') + '</div>';
  }

  function podcastCards(list) {
    list = arr(list).filter(Boolean);
    if (!list.length) return emptyBox('暂无播客');
    return '<div class="grid">' + list.map(function (p) {
      var id = p.voiceListId || p.id || p.podcastId;
      var name = p.name || p.podcastName || '播客';
      var cover = p.coverUrl || p.picUrl || p.cover || '';
      var desc = textOf(p.description || p.desc);
      return '<div class="card" data-vlid="' + X.attr(id) + '" style="cursor:pointer">' +
        X.cover(cover, { size: 300, title: name }) +
        '<div class="card-title">' + esc(name) + '</div>' +
        (desc ? '<div class="card-sub">' + esc(textOf(desc).slice(0, 36)) + '</div>' : '') + '</div>';
    }).join('') + '</div>';
  }

  function voiceRows(list) {
    var items = arr(list).filter(function (v) { return v && (v.id || v.voiceId); });
    if (!items.length) return emptyBox('暂无声音');
    return '<div class="rows">' + items.map(function (v, i) {
      var id = v.id || v.voiceId;
      var name = v.name || v.title || '未命名声音';
      var coverUrl = v.coverUrl || v.cover || '';
      var user = (v.user && v.user.nickname) || (v.creator && v.creator.nickname) || v.artistName || '';
      var dur = v.duration || v.durationms || v.durationMs || 0;
      return '<a class="row" href="#/voice/' + X.attr(id) + '">' +
        '<span class="row-idx">' + pad2(i + 1) + '</span>' +
        X.cover(coverUrl, { size: 80, title: name }) +
        '<div class="row-main"><div class="row-t">' + esc(name) + '</div>' +
        '<div class="row-s">' + esc(user) + (v.createTime ? ' · ' + esc(dateStr(v.createTime)) : '') + '</div></div>' +
        '<span class="row-dur">' + X.fmtDur(dur) + '</span></a>';
    }).join('') + '</div>';
  }

  function programRows(programs) {
    var list = arr(programs);
    if (!list.length) return emptyBox('暂无节目');
    return '<div class="rows">' + list.map(function (p, i) {
      var song = programSong(p);
      return '<div class="row" data-pg="' + i + '">' +
        '<span class="row-idx">' + pad2(i + 1) + '</span>' +
        X.cover(p.coverUrl, { size: 80, title: p.name }) +
        '<div class="row-main"><div class="row-t">' + esc(p.name || '未命名节目') + '</div>' +
        '<div class="row-s">' + esc((p.radio && p.radio.name) || (p.dj && p.dj.nickname) || '') +
        (p.createTime ? ' · ' + esc(dateStr(p.createTime)) : '') +
        (p.listenerCount ? ' · 播放 ' + cnt(p.listenerCount) : '') + '</div></div>' +
        '<span class="row-dur">' + X.fmtDur(p.duration) + '</span>' +
        '<div class="row-act"><button class="icon-btn sm" data-playpg="' + i + '" title="播放本节目"' +
        (song ? '' : ' disabled') + '><svg class="ico"><use href="#i-play"></use></svg></button></div></div>';
    }).join('') + '</div>';
  }

  function bindProgramRows(root, programs) {
    if (!root) return;
    var list = arr(programs);
    root.onclick = function (e) {
      var play = e.target.closest('[data-playpg]');
      if (play) {
        var p0 = list[+play.getAttribute('data-playpg')];
        var s = p0 ? programSong(p0) : null;
        if (s) playSongs([s], 0);
        else X.toast('该节目暂无可用播放地址', 'err');
        e.stopPropagation();
        return;
      }
      var row = e.target.closest('[data-pg]');
      if (!row) return;
      var p = list[+row.getAttribute('data-pg')];
      if (p && p.id) location.hash = '#/program/' + p.id;
    };
  }

  function commentHTML(c) {
    var u = c.user || c.userInfo || {};
    var replied = arr(c.beReplied)[0];
    return '<div class="cmt"><div class="cmt-head">' +
      X.cover(u.avatarUrl, { size: 60, title: u.nickname }) +
      '<span class="cmt-user">' + esc(u.nickname || '匿名用户') + '</span>' +
      '<span class="cmt-time">' + esc(rel(c.time)) + '</span></div>' +
      '<div class="cmt-body">' + esc(c.content || '') + '</div>' +
      '<div class="cmt-foot"><span>赞 ' + cnt(c.likedCount) + '</span>' +
      (replied ? '<span>回复：' + esc(String(replied.content || '').slice(0, 60)) + '</span>' : '') +
      '</div></div>';
  }

  function commentsHTML(body) {
    body = body || {};
    var hot = arr(body.hotComments);
    var list = arr(body.comments);
    if (!hot.length && !list.length) return emptyBox('暂无评论');
    var html = '';
    if (hot.length) {
      html += '<div class="hint" style="margin:2px 0 4px;letter-spacing:.1em">热门评论 · ' + hot.length + '</div>' +
        hot.map(commentHTML).join('');
    }
    if (list.length) {
      html += '<div class="hint" style="margin:16px 0 4px;letter-spacing:.1em">最新评论 · ' +
        (body.total != null ? body.total : list.length) + '</div>' + list.map(commentHTML).join('');
    }
    return html;
  }

  /* 曲风标签图片：接口返回形如 yyimgs/xxx==/109951... 的资源路径 */
  function stylePic(p) {
    if (!p) return '';
    var s = String(p);
    if (/^https?:\/\//i.test(s)) return s;
    s = s.replace(/^yyimgs\//, '');
    if (!/\.(jpg|jpeg|png|webp)$/i.test(s)) {
      if (s.slice(-1) !== '/') s += '.jpg';
    }
    return 'https://p1.music.126.net/' + s;
  }

  /* =========================================================
   * 四、电台总览 /dj-hub
   * ========================================================= */
  views['dj-hub'] = async function (el) {
    var cache = {};
    var store = { cats: [], catRec: [], exclude: [] };
    el.innerHTML = pageHead('电台', 'DJ RADIO', '精选推荐、分类热门与各路榜单，点击卡片进入电台详情。') +
      XK.tabsHTML([['rec', '推荐'], ['hot', '热门'], ['chart', '榜单'], ['cat', '分类']], 'rec') +
      '<div id="djHubBody" style="margin-top:12px">' + loading('正在拾取电台…') + '</div>';
    var body = el.querySelector('#djHubBody');
    var tabsEl = el.querySelector('.tabs');
    var seq = 0;

    function paint(tab) {
      if (!alive(body)) return;
      if (cache[tab]) { body.innerHTML = cache[tab]; bindTab(tab, body); return; }
      var my = ++seq;
      body.innerHTML = loading('正在拾取电台…');
      buildTab(tab).then(function (html) {
        if (my !== seq || !alive(body)) return;
        cache[tab] = html;
        body.innerHTML = html;
        bindTab(tab, body);
      }).catch(function (e) {
        if (my !== seq || !alive(body)) return;
        body.innerHTML = XK.empty(errText(e));
      });
    }

    function buildTab(tab) {
      if (tab === 'hot') return buildHot();
      if (tab === 'chart') return buildChart();
      if (tab === 'cat') return buildCat();
      return buildRec();
    }

    function bindTab(tab, root) {
      if (tab === 'hot') bindHot(root);
      else if (tab === 'chart') bindChart(root);
      else if (tab === 'cat') bindCat(root);
    }

    /* ---- 推荐 ---- */
    async function buildRec() {
      var res = await Promise.all([
        soft(get('/dj/recommend')),
        soft(get('/dj/personalize/recommend', { limit: 6 })),
        soft(get('/dj/today/perfered')),
        soft(get('/dj/banner'))
      ]);
      var rec = arr(okOf(res[0]).djRadios);
      var per = arr(okOf(res[1]).data);
      var today = arr(okOf(res[2]).data);
      var banners = arr(okOf(res[3]).data);
      var html = '';
      if (banners.length) html += sec('电台企划', 'BANNER', bannerStrip(banners));
      html += sec('为你推荐', 'FOR YOU', rec.length ? radioCards(rec) : emptyBox('暂无推荐电台'));
      if (per.length) html += sec('个性推荐', 'PERSONAL', radioCards(per));
      html += sec('今日优选', 'TODAY', today.length ? radioCards(today) : loginBox('登录后可查看今日优选电台'));
      return html;
    }

    function bannerStrip(list) {
      return '<div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(320px,1fr))">' + list.map(function (b) {
        var img = b.pic || b.picUrl || b.imageUrl || '';
        var inner = '<div class="cover" style="aspect-ratio:16/9">' +
          (img ? '<img src="' + X.attr(X.picUrl(img, 900)) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' : '') +
          '<span class="cover-fallback">' + esc(X.fallbackChar(b.typeTitle || '电台')) + '</span></div>' +
          '<div class="card-title">' + esc(b.typeTitle || b.title || '电台企划') + '</div>';
        return b.url
          ? '<a class="card" href="' + X.attr(b.url) + '" target="_blank" rel="noopener noreferrer">' + inner + '</a>'
          : '<div class="card">' + inner + '</div>';
      }).join('') + '</div>';
    }

    /* ---- 热门 ---- */
    async function buildHot() {
      var res = await Promise.all([
        soft(get('/dj/hot', { limit: 18 })),
        soft(get('/dj/catelist')),
        soft(get('/djRadio/top', { sortIndex: 1 })),
        soft(get('/dj/paygift', { limit: 12 }))
      ]);
      var hot = arr(okOf(res[0]).djRadios);
      store.cats = arr(okOf(res[1]).categories);
      var top = okOf(res[2]);
      var pay = arr((okOf(res[3]).data || {}).list);
      var topArr = XK.pickArray(top);
      var topHtml;
      if (top && top.code && top.code !== 200) {
        topHtml = '<div class="empty">电台排行榜接口暂不可用（code ' + esc(String(top.code)) + '，上游系统错误）</div>';
      } else if (topArr && topArr.length) {
        topHtml = radioCards(topArr);
      } else {
        topHtml = emptyBox('暂无排行榜数据');
      }
      var catsHtml = store.cats.length
        ? '<div class="chips" id="djHotCats" style="margin:8px 0 12px">' + store.cats.map(function (c) {
          return '<button class="chip" data-cate="' + X.attr(c.id) + '">' + esc(c.name) + '</button>';
        }).join('') + '</div><div id="djHotBody">' + loading('正在拾取分类热门…') + '</div>'
        : emptyBox('暂无分类');
      return sec('热门电台', 'HOT', hot.length ? radioCards(hot) : emptyBox('暂无热门电台')) +
        sec('分类热门', 'BY CATEGORY', catsHtml) +
        sec('电台排行榜', 'RADIO TOP', topHtml) +
        sec('付费精选', 'PAY RADIO', pay.length ? radioCards(pay) : emptyBox('暂无付费精选'));
    }

    function bindHot(root) {
      var chips = root.querySelector('#djHotCats');
      var box = root.querySelector('#djHotBody');
      if (!chips || !box) return;
      function load(cateId) {
        if (!alive(box)) return;
        box.innerHTML = loading('正在拾取分类热门…');
        get('/dj/radio/hot', { cateId: cateId, limit: 12 }).then(function (b) {
          if (!alive(box)) return;
          var list = arr(b.djRadios);
          box.innerHTML = list.length ? radioCards(list) : XK.empty('该分类暂无电台');
        }).catch(function (e) {
          if (alive(box)) box.innerHTML = XK.empty(errText(e));
        });
      }
      chips.onclick = function (e) {
        var b = e.target.closest('[data-cate]');
        if (!b) return;
        Array.prototype.forEach.call(chips.querySelectorAll('[data-cate]'), function (x) { x.classList.remove('on'); });
        b.classList.add('on');
        load(b.getAttribute('data-cate'));
      };
      var first = chips.querySelector('[data-cate]');
      if (first) {
        first.classList.add('on');
        load(first.getAttribute('data-cate'));
      }
    }

    /* ---- 榜单 ---- */
    async function buildChart() {
      var res = await Promise.all([
        soft(get('/dj/toplist', { type: 'new', limit: 12 })),
        soft(get('/dj/toplist/newcomer', { limit: 12 })),
        soft(get('/dj/toplist/popular', { limit: 12 })),
        soft(get('/dj/toplist/pay', { limit: 12 })),
        soft(get('/dj/toplist/hours', { limit: 12 })),
        soft(get('/dj/program/toplist', { limit: 12 })),
        soft(get('/dj/program/toplist/hours', { limit: 12 }))
      ]);
      var radios = arr(okOf(res[0]).toplist);
      var newcomer = arr((okOf(res[1]).data || {}).list);
      var popular = arr((okOf(res[2]).data || {}).list);
      var pay = arr((okOf(res[3]).data || {}).list);
      var hours = arr((okOf(res[4]).data || {}).list);
      var progTop = arr(okOf(res[5]).toplist);
      var progHours = arr((okOf(res[6]).data || {}).list);
      return sec('电台榜', 'RADIO TOPLIST',
        '<div class="seg" id="djTopType" style="margin:6px 0 12px">' +
        '<button class="on" data-ttype="new">新晋电台</button><button data-ttype="hot">热门电台</button></div>' +
        '<div id="djTopList">' + (radios.length ? radioCards(radios) : emptyBox('暂无数据')) + '</div>') +
        sec('主播新人榜', 'NEWCOMER', anchorCards(newcomer)) +
        sec('最热主播榜', 'POPULAR', anchorCards(popular)) +
        sec('24 小时主播榜', '24H', anchorCards(hours)) +
        sec('付费精品', 'PAY', radioCards(pay)) +
        sec('节目榜', 'PROGRAM TOP', programCards(progTop)) +
        sec('24 小时节目榜', '24H PROGRAM', programCards(progHours));
    }

    function bindChart(root) {
      var typeEl = root.querySelector('#djTopType');
      var listBox = root.querySelector('#djTopList');
      if (!typeEl || !listBox) return;
      typeEl.onclick = function (e) {
        var b = e.target.closest('[data-ttype]');
        if (!b) return;
        Array.prototype.forEach.call(typeEl.children, function (x) { x.classList.remove('on'); });
        b.classList.add('on');
        var type = b.getAttribute('data-ttype');
        listBox.innerHTML = loading();
        get('/dj/toplist', { type: type, limit: 12 }).then(function (b2) {
          if (!alive(listBox)) return;
          var l = arr(b2.toplist);
          listBox.innerHTML = l.length ? radioCards(l) : XK.empty('暂无数据');
        }).catch(function (err) {
          if (alive(listBox)) listBox.innerHTML = XK.empty(errText(err));
        });
      };
    }

    /* ---- 分类 ---- */
    async function buildCat() {
      var res = await Promise.all([
        soft(get('/dj/catelist')),
        soft(get('/dj/category/recommend')),
        soft(get('/dj/category/excludehot'))
      ]);
      store.cats = arr(okOf(res[0]).categories);
      store.catRec = arr(okOf(res[1]).data);
      store.exclude = arr(okOf(res[2]).data);
      var catChips = store.cats.length
        ? '<div class="chips" id="djCatChips" style="margin:8px 0 12px">' + store.cats.map(function (c) {
          return '<button class="chip" data-cate="' + X.attr(c.id) + '">' + esc(c.name) + '</button>';
        }).join('') + '</div><div id="djTypeBox">' + loading('正在拾取类型推荐…') + '</div>'
        : emptyBox('暂无分类');
      var recHtml = store.catRec.length ? store.catRec.map(function (g) {
        var radios = arr(g.radios);
        return '<div style="margin:14px 0 4px"><div class="hint" style="letter-spacing:.1em;margin-bottom:6px">' +
          esc(g.categoryName || g.name || '分类') + '</div>' +
          (radios.length ? radioCards(radios.slice(0, 6)) : '<div class="empty">该分类暂无电台</div>') + '</div>';
      }).join('') : emptyBox('暂无分类推荐');
      var exChips = store.exclude.length
        ? '<div class="chips" id="djExChips" style="margin:8px 0">' + store.exclude.map(function (c) {
          return '<button class="chip" data-cate="' + X.attr(c.id) + '">' + esc(c.name) + '</button>';
        }).join('') + '</div>'
        : '';
      return sec('类型推荐', 'TYPES', catChips) +
        sec('分类精选', 'CATEGORY', recHtml) +
        sec('非热门类型', 'MORE TYPES', exChips || emptyBox('暂无类型'));
    }

    function bindCat(root) {
      var box = root.querySelector('#djTypeBox');
      function load(cateId) {
        if (!box || !alive(box)) return;
        box.innerHTML = loading('正在拾取类型推荐…');
        get('/dj/recommend/type', { type: cateId }).then(function (b) {
          if (!alive(box)) return;
          var list = arr(b.djRadios);
          box.innerHTML = list.length ? radioCards(list) : XK.empty('该类型暂无推荐电台');
        }).catch(function (e) {
          if (alive(box)) box.innerHTML = XK.empty(errText(e));
        });
      }
      var catChips = root.querySelector('#djCatChips');
      if (catChips) {
        catChips.onclick = function (e) {
          var b = e.target.closest('[data-cate]');
          if (!b) return;
          Array.prototype.forEach.call(catChips.querySelectorAll('[data-cate]'), function (x) { x.classList.remove('on'); });
          b.classList.add('on');
          load(b.getAttribute('data-cate'));
        };
        var first = catChips.querySelector('[data-cate]');
        if (first) {
          first.classList.add('on');
          load(first.getAttribute('data-cate'));
        }
      }
      var exChips = root.querySelector('#djExChips');
      if (exChips) {
        exChips.onclick = function (e) {
          var b = e.target.closest('[data-cate]');
          if (!b) return;
          load(b.getAttribute('data-cate'));
          if (box && box.scrollIntoView) box.scrollIntoView({ behavior: 'smooth', block: 'center' });
        };
      }
    }

    XK.bindTabs(tabsEl, paint);
    paint('rec');
  };

  function subscriberCards(list) {
    list = arr(list).filter(Boolean);
    if (!list.length) return emptyBox('暂无订阅者');
    return '<div class="grid">' + list.map(function (u) {
      var id = u.userId || u.id;
      var name = u.nickname || u.nickName || '用户';
      return '<a class="card" href="#/user/' + X.attr(id) + '">' +
        '<div class="artist-cover">' + X.cover(u.avatarUrl, { size: 200, title: name }) + '</div>' +
        '<div class="card-title" style="text-align:center">' + esc(name) + '</div>' +
        '<div class="card-sub" style="text-align:center">' + esc(String(u.signature || '').slice(0, 24)) + '</div></a>';
    }).join('') + '</div>';
  }

  /* =========================================================
   * 五、电台详情 /dj/:id
   * ========================================================= */
  views['dj-detail'] = async function (el, q) {
    var rid = String((q && q.id) || '');
    el.innerHTML = loading('正在载入电台…');
    if (!rid) { el.innerHTML = pageHead('电台详情', 'RADIO') + emptyBox('缺少电台 id'); return; }
    var res = await Promise.all([
      soft(get('/dj/detail', { rid: rid })),
      soft(get('/dj/program', { rid: rid, limit: 30, offset: 0 })),
      soft(get('/dj/subscriber', { id: rid, limit: 12 })),
      soft(get('/dj/paygift', { limit: 8 }))
    ]);
    if (!alive(el)) return;
    var detail = okOf(res[0]);
    var d = detail.data || (detail.id ? detail : {});
    if (!d || !d.id) {
      el.innerHTML = pageHead('电台详情', 'RADIO') + emptyBox('电台不存在或加载失败');
      return;
    }
    var progBody = okOf(res[1]);
    var programs = arr(progBody.programs);
    var total = Number(progBody.count || d.programCount || programs.length) || programs.length;
    var subs = arr(okOf(res[2]).subscribers);
    var pay = arr((okOf(res[3]).data || {}).list);
    var subed = !!d.subed;
    var latest = null;
    if (programs.length && programs[0].id) {
      var lr = await soft(get('/dj/program/detail', { id: programs[0].id }));
      if (!alive(el)) return;
      latest = okOf(lr).program || null;
    }
    var dj = d.dj || {};
    var meta = (dj.nickname ? '<a href="#/user/' + X.attr(dj.userId) + '">' + esc(dj.nickname) + '</a>' : '') +
      (d.category ? '<span>' + esc(d.category) + '</span>' : '') +
      '<span>' + total + ' 期</span>' +
      '<span>' + cnt(d.subCount) + ' 订阅</span>' +
      '<span>' + cnt(d.playCount) + ' 播放</span>';
    var actions = '<button class="btn solid" data-playall="1"><svg class="ico" style="width:16px;height:16px"><use href="#i-play"></use></svg>播放全部</button>' +
      '<button class="btn" data-sub="1">' + (subed ? '已订阅' : '订阅') + '</button>' +
      '<button class="btn" data-queueall="1">全部入列</button>';
    var html = detailHead(d.picUrl, 'RADIO · ' + (d.category || '电台'), d.name, meta, actions, textOf(d.desc));
    if (latest) {
      html += sec('最新一期', 'LATEST',
        '<div class="rows"><div class="row" data-latest="1">' +
        '<span class="row-idx">' + pad2(latest.serialNum || 1) + '</span>' +
        X.cover(latest.coverUrl, { size: 80, title: latest.name }) +
        '<div class="row-main"><div class="row-t">' + esc(latest.name || '') + '</div>' +
        '<div class="row-s">' + esc(rel(latest.createTime)) + ' · ' + cnt(latest.listenerCount) + ' 播放</div></div>' +
        '<span class="row-dur">' + X.fmtDur(latest.duration) + '</span>' +
        '<div class="row-act"><button class="icon-btn sm" data-playlatest="1" title="播放本节目"><svg class="ico"><use href="#i-play"></use></svg></button></div></div></div>' +
        ((latest.description || latest.programDesc)
          ? '<p class="hint" style="margin-top:8px;line-height:1.9">' + esc(textOf(latest.description || latest.programDesc).slice(0, 180)) + '</p>'
          : ''));
    }
    html += sec('节目列表', 'PROGRAMS',
      '<div id="djProgramList">' + programRows(programs) + '</div>' +
      (total > programs.length ? moreBtn('加载更多节目') : (programs.length ? hint('共 ' + total + ' 期') : '')));
    html += sec('最近订阅', 'SUBSCRIBERS',
      subs.length ? subscriberCards(subs) : (API.isLoggedIn() ? emptyBox('暂无订阅者') : loginBox('登录后可查看订阅者')));
    html += sec('付费精选', 'PAY RADIO', pay.length ? radioCards(pay) : emptyBox('暂无付费精选'));
    el.innerHTML = html;
    bindDescToggle(el);

    var songs = songsOfPrograms(programs);
    var playAll = el.querySelector('[data-playall]');
    if (playAll) playAll.onclick = function () { playSongs(songs, 0); };
    var queueAll = el.querySelector('[data-queueall]');
    if (queueAll) queueAll.onclick = function () { queueSongs(songs); };

    var subBtn = el.querySelector('[data-sub]');
    if (subBtn) {
      subBtn.onclick = function () {
        if (!API.isLoggedIn()) { X.toast('登录后可订阅电台', 'err'); return; }
        var next = !subed;
        subBtn.disabled = true;
        get('/dj/sub', { rid: rid, t: next ? 1 : 0 }).then(function () {
          if (!alive(el)) return;
          subed = next;
          subBtn.disabled = false;
          subBtn.textContent = next ? '已订阅' : '订阅';
          X.toast(next ? '已订阅电台' : '已取消订阅');
        }).catch(function (e) {
          if (!alive(el)) return;
          subBtn.disabled = false;
          X.toast(errText(e), 'err');
        });
      };
    }

    var listBox = el.querySelector('#djProgramList');
    if (listBox) bindProgramRows(listBox, programs);

    if (latest) {
      var latestRow = el.querySelector('[data-latest]');
      if (latestRow) latestRow.onclick = function () { location.hash = '#/program/' + latest.id; };
      var playLatest = el.querySelector('[data-playlatest]');
      if (playLatest) playLatest.onclick = function (e) {
        e.stopPropagation();
        var s = programSong(latest);
        if (s) playSongs([s], 0);
      };
    }

    var moreEl = el.querySelector('.load-more [data-more]');
    if (moreEl) {
      moreEl.onclick = function () {
        moreEl.disabled = true;
        moreEl.textContent = '加载中…';
        get('/dj/program', { rid: rid, limit: 30, offset: programs.length }).then(function (b) {
          if (!alive(el)) return;
          var more2 = arr(b.programs);
          programs = programs.concat(more2);
          var box = el.querySelector('#djProgramList');
          if (box) {
            box.innerHTML = programRows(programs);
            bindProgramRows(box, programs);
          }
          songs = songsOfPrograms(programs);
          var wrap = el.querySelector('.load-more');
          if (programs.length >= total || !more2.length) {
            if (wrap) wrap.innerHTML = '<span class="hint">已经到底了</span>';
          } else {
            moreEl.disabled = false;
            moreEl.textContent = '加载更多节目';
          }
        }).catch(function (e) {
          if (!alive(el)) return;
          moreEl.disabled = false;
          moreEl.textContent = '加载更多节目';
          X.toast(errText(e), 'err');
        });
      };
    }
  };

  /* =========================================================
   * 六、节目详情 /program/:id
   * ========================================================= */
  views['program-detail'] = async function (el, q) {
    var pid = String((q && q.id) || '');
    el.innerHTML = loading('正在载入节目…');
    if (!pid) { el.innerHTML = pageHead('节目详情', 'PROGRAM') + emptyBox('缺少节目 id'); return; }
    var res = await Promise.all([
      soft(get('/dj/program/detail', { id: pid })),
      soft(get('/comment/dj', { id: pid, limit: 20, offset: 0 }))
    ]);
    if (!alive(el)) return;
    var body = okOf(res[0]);
    var p = body.program || body.data || {};
    if (!p || (!p.id && !p.mainSong)) {
      el.innerHTML = pageHead('节目详情', 'PROGRAM') + emptyBox('节目不存在或加载失败');
      return;
    }
    var comments = okOf(res[1]);
    var song = programSong(p);
    var radio = p.radio || {};
    var radioId = radio.id || radio.radioId || p.radioId || p.radioID || '';
    var dj = p.dj || {};
    var meta = (radioId ? '<a href="#/dj/' + X.attr(radioId) + '">' + esc(radio.name || '所属电台') + '</a>' : '') +
      (dj.nickname ? '<span>' + esc(dj.nickname) + '</span>' : '') +
      (p.createTime ? '<span>' + esc(dateStr(p.createTime)) + '</span>' : '') +
      '<span>' + esc(X.fmtDur(p.duration)) + '</span>' +
      '<span>' + cnt(p.listenerCount) + ' 播放</span>' +
      '<span>' + cnt(p.commentCount) + ' 评论</span>';
    var actions = '<button class="btn solid" data-play="1">播放节目</button>' +
      '<button class="btn" data-queue="1">加入队列</button>' +
      (radioId ? '<a class="btn" href="#/dj/' + X.attr(radioId) + '">去电台</a>' : '');

    var relRes = await Promise.all([
      radioId ? soft(get('/dj/program', { rid: radioId, limit: 10, offset: 0 })) : Promise.resolve({}),
      soft(get('/dj/program/toplist', { limit: 8 }))
    ]);
    if (!alive(el)) return;
    var related = arr(okOf(relRes[0]).programs).filter(function (x) { return x && String(x.id) !== pid; }).slice(0, 8);
    var top = arr(okOf(relRes[1]).toplist);
    var cmtTotal = Number(comments.total || (arr(comments.comments).length)) || 0;
    var cmtOffset = arr(comments.comments).length;
    var hasMoreCmt = !!comments.more || cmtTotal > cmtOffset;

    el.innerHTML = detailHead(p.coverUrl, 'PROGRAM', p.name || '节目', meta, actions, textOf(p.description || p.programDesc)) +
      sec('同一电台', 'SAME RADIO', related.length ? programRows(related) : emptyBox('暂无相关节目')) +
      sec('节目榜', 'PROGRAM TOP', top.length ? programCards(top) : emptyBox('暂无榜单数据')) +
      sec('评论', 'COMMENTS', '<div id="progComments">' + commentsHTML(comments) + '</div>' +
        (hasMoreCmt ? moreBtn('加载更多评论') : ''));
    bindDescToggle(el);

    var playBtn = el.querySelector('[data-play]');
    if (playBtn) playBtn.onclick = function () {
      if (song) playSongs([song], 0);
      else X.toast('该节目暂无可用播放地址', 'err');
    };
    var queueBtn = el.querySelector('[data-queue]');
    if (queueBtn) queueBtn.onclick = function () {
      if (song) queueSongs([song]);
      else X.toast('该节目暂无可用播放地址', 'err');
    };
    if (related.length) {
      var relRows = el.querySelectorAll('.rows');
      if (relRows.length) bindProgramRows(relRows[0], related);
    }
    var cmtMore = el.querySelector('.load-more [data-more]');
    if (cmtMore) {
      cmtMore.onclick = function () {
        cmtMore.disabled = true;
        cmtMore.textContent = '加载中…';
        get('/comment/dj', { id: pid, limit: 20, offset: cmtOffset }).then(function (b) {
          if (!alive(el)) return;
          var list = arr(b.comments);
          var box = el.querySelector('#progComments');
          if (box && list.length) box.insertAdjacentHTML('beforeend', list.map(commentHTML).join(''));
          cmtOffset += list.length;
          hasMoreCmt = !!b.more;
          if (!hasMoreCmt) {
            var wrap = el.querySelector('.load-more');
            if (wrap) wrap.innerHTML = '<span class="hint">已经到底了</span>';
          } else {
            cmtMore.disabled = false;
            cmtMore.textContent = '加载更多评论';
          }
        }).catch(function (e) {
          if (!alive(el)) return;
          cmtMore.disabled = false;
          cmtMore.textContent = '加载更多评论';
          X.toast(errText(e), 'err');
        });
      };
    }
  };

  /* =========================================================
   * 七、MV 总览 /mv-hub
   * ========================================================= */
  views['mv-hub'] = async function (el) {
    var AREAS = ['全部', '内地', '港台', '欧美', '日本', '韩国'];
    var TYPES = ['全部', '官方版', '原生', '现场版', '网易出品'];
    var ORDERS = ['上升最快', '最热', '最新'];
    var st = { area: '全部', type: '全部', order: '上升最快', all: [] };
    el.innerHTML = pageHead('MV', 'MUSIC VIDEO', '按地区、类型、排序筛选 MV，并查看最新、网易出品、排行榜与我的收藏。') +
      '<div id="mvFilters"></div>' +
      sec('全部 MV', 'ALL', '<div id="mvAllBox">' + loading('正在拾取 MV…') + '</div>') +
      '<div id="mvSections">' + loading('正在拾取 MV…') + '</div>';
    var filtersEl = el.querySelector('#mvFilters');
    var allBox = el.querySelector('#mvAllBox');
    var sections = el.querySelector('#mvSections');

    function paintFilters() {
      filtersEl.innerHTML = chipsRow('地区', AREAS, st.area, 'data-area') +
        chipsRow('类型', TYPES, st.type, 'data-mtype') +
        chipsRow('排序', ORDERS, st.order, 'data-order');
    }

    function allParams(offset) {
      return { area: st.area, type: st.type, order: st.order, limit: 24, offset: offset || 0 };
    }

    function loadAll(append) {
      if (!alive(allBox)) return;
      if (!append) {
        st.all = [];
        allBox.innerHTML = loading('正在拾取 MV…');
      } else {
        var m0 = allBox.querySelector('[data-more]');
        if (m0) { m0.disabled = true; m0.textContent = '加载中…'; }
      }
      get('/mv/all', allParams(append ? st.all.length : 0)).then(function (b) {
        if (!alive(allBox)) return;
        var list = arr(b.data);
        st.all = append ? st.all.concat(list) : list;
        var html = st.all.length ? mvCards(st.all) : emptyBox('暂无 MV');
        if (st.all.length) {
          html += b.hasMore
            ? moreBtn('加载更多 MV')
            : '<div class="hint" style="text-align:center;padding:14px 0">共显示 ' + st.all.length + ' 个 MV</div>';
        }
        allBox.innerHTML = html;
        var mb = allBox.querySelector('[data-more]');
        if (mb) mb.onclick = function () { loadAll(true); };
      }).catch(function (e) {
        if (alive(allBox)) allBox.innerHTML = XK.empty(errText(e));
      });
    }

    function loadTop() {
      var box = el.querySelector('#mvTopBox');
      if (!alive(box)) return;
      box.innerHTML = loading('正在拾取 MV 排行…');
      get('/top/mv', { area: st.area === '全部' ? '' : st.area, limit: 12 }).then(function (b) {
        if (!alive(box)) return;
        var list = arr(b.data);
        box.innerHTML = sec('MV 排行', 'TOP', list.length ? mvCards(list) : emptyBox('暂无排行数据'));
      }).catch(function (e) {
        if (alive(box)) box.innerHTML = sec('MV 排行', 'TOP', XK.empty(errText(e)));
      });
    }

    var res = await Promise.all([
      soft(get('/mv/first', { limit: 12 })),
      soft(get('/mv/exclusive/rcmd', { limit: 12 })),
      soft(get('/top/mv', { limit: 12 })),
      soft(get('/mv/sublist', {}))
    ]);
    if (!alive(el)) return;
    paintFilters();
    filtersEl.onclick = function (e) {
      var a = e.target.closest('[data-area]');
      var t = e.target.closest('[data-mtype]');
      var o = e.target.closest('[data-order]');
      if (a) st.area = a.getAttribute('data-area');
      else if (t) st.type = t.getAttribute('data-mtype');
      else if (o) st.order = o.getAttribute('data-order');
      else return;
      paintFilters();
      loadAll(false);
      loadTop();
    };
    loadAll(false);

    var first = arr(okOf(res[0]).data);
    var exclusive = arr(okOf(res[1]).data);
    var top = arr(okOf(res[2]).data);
    var sub = arr(okOf(res[3]).data);
    sections.innerHTML =
      sec('最新 MV', 'LATEST', first.length ? mvCards(first) : emptyBox('暂无最新 MV')) +
      sec('网易出品', 'EXCLUSIVE', exclusive.length ? mvCards(exclusive) : emptyBox('暂无网易出品 MV')) +
      '<div id="mvTopBox">' + sec('MV 排行', 'TOP', top.length ? mvCards(top) : emptyBox('暂无排行数据')) + '</div>' +
      sec('我的收藏', 'MY MV', sub.length ? mvCards(sub) : (API.isLoggedIn() ? emptyBox('还没有收藏的 MV') : loginBox('登录后可查看收藏的 MV')));
  };

  /* =========================================================
   * 八、MV 详情 /mv/:id
   * ========================================================= */
  views['mv-detail'] = async function (el, q) {
    var id = String((q && q.id) || '');
    el.innerHTML = loading('正在载入 MV…');
    if (!id) { el.innerHTML = pageHead('MV 详情', 'MV') + emptyBox('缺少 MV id'); return; }
    var res = await Promise.all([
      soft(get('/mv/detail', { mvid: id })),
      soft(get('/mv/detail/info', { mvid: id })),
      soft(get('/mv/url', { id: id })),
      soft(get('/simi/mv', { mvid: id })),
      soft(get('/comment/mv', { id: id, limit: 20, offset: 0 }))
    ]);
    if (!alive(el)) return;
    var mvBody = okOf(res[0]);
    var d = mvBody.data || {};
    if (!d.id) {
      el.innerHTML = pageHead('MV 详情', 'MV') + emptyBox('MV 不存在或已下架');
      return;
    }
    var info = okOf(res[1]);
    var playUrl = (okOf(res[2]).data || {}).url || '';
    var simi = arr(okOf(res[3]).mvs);
    var comments = okOf(res[4]);
    var subed = !!mvBody.subed || !!d.subed;
    var artists = arr(d.artists).length ? arr(d.artists) : (d.artistName ? [{ id: d.artistId, name: d.artistName }] : []);
    var artistLinks = artists.map(function (a) {
      return a.id ? '<a href="#/artist/' + X.attr(a.id) + '">' + esc(a.name || '') + '</a>' : esc(a.name || '');
    }).join(' / ');
    var meta = '<span>' + artistLinks + '</span>' +
      (d.publishTime ? '<span>' + esc(String(d.publishTime).slice(0, 10)) + '</span>' : '') +
      '<span>' + esc(X.fmtDur(d.duration)) + '</span>' +
      '<span>' + cnt(d.playCount) + ' 播放</span>' +
      '<span>' + cnt(d.commentCount || info.commentCount) + ' 评论</span>' +
      '<span>' + cnt(info.likedCount) + ' 点赞</span>';
    var actions = '<button class="btn solid" data-playmv="1"><svg class="ico" style="width:16px;height:16px"><use href="#i-play"></use></svg>播放 MV</button>' +
      '<button class="btn" data-submv="1">' + (subed ? '已收藏' : '收藏 MV') + '</button>' +
      (d.artistId ? '<a class="btn" href="#/artist/' + X.attr(d.artistId) + '">歌手主页</a>' : '');
    var player = playUrl
      ? '<div class="video-slot" id="mvVideoSlot"></div>' +
        '<div class="hint" style="margin-top:6px">自研视频播放器：支持进度拖拽、独立音量、倍速、画中画与全屏；若无法播放可点「播放 MV」重新取地址。</div>'
      : '<div class="empty" style="margin:14px 0">暂无可用播放地址（可能受版权限制）</div>';

    el.innerHTML = detailHead(d.cover, 'MUSIC VIDEO', d.name || 'MV', meta, actions, textOf(d.desc || d.briefDesc)) +
      player +
      sec('相似 MV', 'SIMILAR', simi.length ? mvCards(simi) : emptyBox('暂无相似 MV')) +
      sec('歌手其他 MV', 'ARTIST MV', '<div id="artistMvBox">' + loading() + '</div>') +
      sec('评论', 'COMMENTS', commentsHTML(comments));
    bindDescToggle(el);

    var mvSlotEl = el.querySelector('#mvVideoSlot');
    var mvPlayer = (mvSlotEl && window.VideoPlayer) ? window.VideoPlayer.mount(mvSlotEl, { url: playUrl, poster: X.picUrl(d.cover, 800), autoplay: false }) : null;
    function refetchUrl() {
      get('/mv/url', { id: id }).then(function (b) {
        if (!alive(el)) return;
        var u = (b.data || {}).url || '';
        if (!u) { X.toast('暂无可用播放地址', 'err'); return; }
        if (mvPlayer) { mvPlayer.setUrl(u, true); X.toast('已重新获取播放地址'); }
        else X.toast('播放器未就绪，请刷新页面重试', 'err');
      }).catch(function (e) { X.toast(errText(e), 'err'); });
    }
    var playBtn = el.querySelector('[data-playmv]');
    if (playBtn) playBtn.onclick = refetchUrl;

    var subBtn = el.querySelector('[data-submv]');
    if (subBtn) {
      subBtn.onclick = function () {
        if (!API.isLoggedIn()) { X.toast('登录后可收藏 MV', 'err'); return; }
        var next = !subed;
        subBtn.disabled = true;
        get('/mv/sub', { mvid: id, t: next ? 1 : 0 }).then(function () {
          if (!alive(el)) return;
          subed = next;
          subBtn.disabled = false;
          subBtn.textContent = next ? '已收藏' : '收藏 MV';
          X.toast(next ? '已收藏 MV' : '已取消收藏');
        }).catch(function (e) {
          if (!alive(el)) return;
          subBtn.disabled = false;
          X.toast(errText(e), 'err');
        });
      };
    }

    var amBox = el.querySelector('#artistMvBox');
    if (d.artistId) {
      get('/artist/mv', { id: d.artistId, limit: 8 }).then(function (b) {
        if (!alive(amBox)) return;
        var list = arr(b.mvs);
        amBox.innerHTML = list.length ? mvCards(list) : XK.empty('暂无该歌手的其他 MV');
      }).catch(function (e) {
        if (alive(amBox)) amBox.innerHTML = XK.empty(errText(e));
      });
    } else if (amBox) {
      amBox.innerHTML = XK.empty('未知歌手');
    }
  };

  /* =========================================================
   * 九、视频详情 /video-detail/:id
   * ========================================================= */
  views['video-detail'] = async function (el, q) {
    var id = String((q && q.id) || '');
    el.innerHTML = loading('正在载入视频…');
    if (!id) { el.innerHTML = pageHead('视频详情', 'VIDEO') + emptyBox('缺少视频 id'); return; }
    var res = await Promise.all([
      soft(get('/video/detail', { id: id })),
      soft(get('/video/detail/info', { vid: id })),
      soft(get('/video/url', { id: id })),
      soft(get('/related/allvideo', { id: id }))
    ]);
    if (!alive(el)) return;
    var v = okOf(res[0]).data || {};
    if (!v.vid && !v.title) {
      el.innerHTML = pageHead('视频详情', 'VIDEO') + emptyBox('视频不存在或已下架');
      return;
    }
    var info = okOf(res[1]);
    var urls = arr(okOf(res[2]).urls);
    var playUrl = (urls[0] && urls[0].url) || '';
    var related = arr(okOf(res[3]).data);
    var creator = v.creator || {};
    var subed = !!v.subscribed;
    var vid = v.vid || id;
    var meta = (creator.userId ? '<a href="#/user/' + X.attr(creator.userId) + '">' + esc(creator.nickname || '创作者') + '</a>' : '') +
      (v.publishTime ? '<span>' + esc(dateStr(v.publishTime)) + '</span>' : '') +
      '<span>' + esc(X.fmtDur(v.durationms)) + '</span>' +
      '<span>' + cnt(v.playTime) + ' 播放</span>' +
      '<span>' + cnt(info.likedCount || v.praisedCount) + ' 点赞</span>' +
      '<span>' + cnt(v.commentCount) + ' 评论</span>' +
      '<span>' + cnt(v.shareCount) + ' 分享</span>';
    var actions = '<button class="btn solid" data-playvideo="1"><svg class="ico" style="width:16px;height:16px"><use href="#i-play"></use></svg>播放视频</button>' +
      '<button class="btn" data-subvideo="1">' + (subed ? '已收藏' : '收藏视频') + '</button>' +
      (creator.userId ? '<a class="btn" href="#/user/' + X.attr(creator.userId) + '">创作者主页</a>' : '');
    var player = playUrl
      ? '<div class="video-slot" id="videoSlot"></div>' +
        '<div class="hint" style="margin-top:6px">自研视频播放器：支持进度拖拽、独立音量、倍速、画中画与全屏；地址由 /video/url 获取，失效可点「播放视频」。</div>'
      : '<div class="empty" style="margin:14px 0">暂无可用播放地址（该视频可能需要登录或受版权限制）</div>';

    el.innerHTML = detailHead(v.coverUrl, 'VIDEO', v.title || '视频', meta, actions, textOf(v.description)) +
      player +
      sec('相关视频', 'RELATED', related.length ? videoCards(related) : emptyBox('暂无相关视频'));
    bindDescToggle(el);

    var videoSlotEl = el.querySelector('#videoSlot');
    var videoPlayer = (videoSlotEl && window.VideoPlayer) ? window.VideoPlayer.mount(videoSlotEl, { url: playUrl, poster: X.picUrl(v.coverUrl, 800), autoplay: false }) : null;
    var playBtn = el.querySelector('[data-playvideo]');
    if (playBtn) playBtn.onclick = function () {
      get('/video/url', { id: vid }).then(function (b) {
        if (!alive(el)) return;
        var list = arr(b.urls);
        var u = list[0] && list[0].url;
        if (!u) { X.toast('暂无可用播放地址', 'err'); return; }
        if (videoPlayer) { videoPlayer.setUrl(u, true); X.toast('已重新获取播放地址'); }
        else X.toast('播放器未就绪，请刷新页面重试', 'err');
      }).catch(function (e) { X.toast(errText(e), 'err'); });
    };

    var subBtn = el.querySelector('[data-subvideo]');
    if (subBtn) {
      subBtn.onclick = function () {
        if (!API.isLoggedIn()) { X.toast('登录后可收藏视频', 'err'); return; }
        var next = !subed;
        subBtn.disabled = true;
        get('/video/sub', { id: vid, t: next ? 1 : 0 }).then(function () {
          if (!alive(el)) return;
          subed = next;
          subBtn.disabled = false;
          subBtn.textContent = next ? '已收藏' : '收藏视频';
          X.toast(next ? '已收藏视频' : '已取消收藏');
        }).catch(function (e) {
          if (!alive(el)) return;
          subBtn.disabled = false;
          X.toast(errText(e), 'err');
        });
      };
    }
  };

  /* =========================================================
   * 十、数字专辑总览 /digital-hub
   * ========================================================= */
  views['digital-hub'] = async function (el) {
    var st = { type: 'daily', albumType: 0 };
    el.innerHTML = pageHead('数字专辑', 'DIGITAL ALBUM', '数字专辑与数字单曲的销售日榜、周榜、年榜与总榜。') +
      XK.tabsHTML([['daily', '日榜'], ['week', '周榜'], ['year', '年榜'], ['total', '总榜']], 'daily') +
      '<div class="mini-actions" id="digType" style="margin:12px 0 6px">' +
      '<button class="chip on" data-atype="0">数字专辑</button>' +
      '<button class="chip" data-atype="1">数字单曲</button></div>' +
      '<div id="digitalBody">' + loading('正在统计销量…') + '</div>';
    var body = el.querySelector('#digitalBody');
    var tabsEl = el.querySelector('.tabs');
    var typeEl = el.querySelector('#digType');

    function paint(list, sales) {
      if (!alive(body)) return;
      body.innerHTML = '<div class="hint" style="margin:0 0 10px">共 ' + list.length + ' 张 · 销量来自 /digitalAlbum/sales</div>' +
        digitalCards(list, sales || {});
    }

    function load() {
      if (!alive(body)) return;
      body.innerHTML = loading('正在统计销量…');
      var params = { type: st.type, albumType: st.albumType };
      if (st.type === 'year') params.year = new Date().getFullYear();
      get('/album/songsaleboard', params).then(function (b) {
        if (!alive(body)) return;
        var list = arr(b.products);
        if (!list.length) { body.innerHTML = XK.empty('该榜单暂无数据'); return; }
        var ids = list.map(function (p) { return p.albumId; }).filter(Boolean).slice(0, 30).join(',');
        if (!ids) { paint(list, {}); return; }
        get('/digitalAlbum/sales', { ids: ids }).then(function (sb) {
          paint(list, sb.data || {});
        }).catch(function () { paint(list, {}); });
      }).catch(function (e) {
        if (alive(body)) body.innerHTML = XK.empty(errText(e));
      });
    }

    XK.bindTabs(tabsEl, function (t) {
      st.type = t;
      load();
    });
    typeEl.onclick = function (e) {
      var b = e.target.closest('[data-atype]');
      if (!b) return;
      Array.prototype.forEach.call(typeEl.children, function (x) { x.classList.remove('on'); });
      b.classList.add('on');
      st.albumType = Number(b.getAttribute('data-atype')) || 0;
      load();
    };
    load();
  };

  /* =========================================================
   * 十一、数字专辑详情 /digital/:id
   * ========================================================= */
  views['digital-detail'] = async function (el, q) {
    var id = String((q && q.id) || '');
    el.innerHTML = loading('正在载入数字专辑…');
    if (!id) { el.innerHTML = pageHead('数字专辑详情', 'DIGITAL ALBUM') + emptyBox('缺少专辑 id'); return; }
    var res = await Promise.all([
      soft(get('/digitalAlbum/detail', { id: id })),
      soft(get('/digitalAlbum/sales', { ids: id })),
      soft(get('/digitalAlbum/purchased', { limit: 30 }))
    ]);
    if (!alive(el)) return;
    var raw = okOf(res[0]);
    var album = raw.album || (raw.data && raw.data.album) || {};
    var product = raw.product || (raw.data && raw.data.product) || {};
    if (!album.albumName && !album.albumId && !raw.style) {
      el.innerHTML = pageHead('数字专辑详情', 'DIGITAL ALBUM') + emptyBox('数字专辑不存在或已下架');
      return;
    }
    var salesData = okOf(res[1]).data || {};
    var saleNum = salesData[String(id)];
    if (saleNum == null) saleNum = product.saleNum;
    var paidBody = okOf(res[2]);
    var paid = arr(paidBody.paidAlbums).length ? arr(paidBody.paidAlbums) : arr(paidBody.data && paidBody.data.paidAlbums);
    var bought = null;
    paid.forEach(function (p) {
      if (String(p.albumId || p.id) === id && !bought) bought = p;
    });
    var name = album.albumName || product.albumName || '数字专辑';
    var artists = arr(album.artistInfoList).length ? arr(album.artistInfoList) : (album.artistName ? [{ id: album.artistId, name: album.artistName }] : []);
    var artistLinks = artists.map(function (a) {
      return a.id ? '<a href="#/artist/' + X.attr(a.id) + '">' + esc(a.name || '') + '</a>' : esc(a.name || '');
    }).join(' / ');
    var meta = '<span>' + (artistLinks || '未知歌手') + '</span>' +
      (product.price != null ? '<span>价格 ￥' + esc(String(product.price)) + '</span>' : '') +
      (saleNum != null ? '<span>销量 ' + cnt(saleNum) + '</span>' : '') +
      (product.pubTime ? '<span>发行 ' + esc(dateStr(product.pubTime)) + '</span>' : '') +
      (bought ? '<span class="tag">已购买</span>' : '');
    var actions = '<button class="btn solid" data-buy="1">购买数字专辑</button>' +
      (album.artistId ? '<a class="btn" href="#/artist/' + X.attr(album.artistId) + '">歌手主页</a>' : '') +
      '<button class="btn" data-refresh="1">刷新销量</button>';
    var desc = textOf(product.descr || product.buynotes || product.donateMsg || album.description);

    var paidHtml;
    if (!API.isLoggedIn()) {
      paidHtml = loginBox('登录后可查看我的数字专辑');
    } else if (!paid.length) {
      paidHtml = emptyBox('还没有购买过数字专辑');
    } else {
      paidHtml = '<div class="grid">' + paid.map(function (p) {
        var pid = p.albumId || p.id;
        var pname = p.albumName || p.name || '数字专辑';
        var isCurrent = String(pid) === id;
        return '<a class="card" href="#/digital/' + X.attr(pid) + '">' +
          X.cover(p.coverUrl || p.picUrl, { size: 300, title: pname, badge: isCurrent ? '当前' : '' }) +
          '<div class="card-title">' + esc(pname) + '</div>' +
          '<div class="card-sub">' + esc(p.artistName || '') + '</div></a>';
      }).join('') + '</div>';
    }

    el.innerHTML = detailHead(album.coverUrl || album.blurImgUrl, 'DIGITAL ALBUM', name, meta, actions, desc) +
      (bought ? '<div class="stat-card" style="margin:0 0 16px"><b>已购买</b><span>该数字专辑已在你的账号中，无需重复购买</span></div>' : '') +
      sec('购买说明', 'PURCHASE',
        hint('数字专辑为虚拟商品，购买接口 /digitalAlbum/ordering 会返回支付地址；本页面仅发起下单，支付请在网易云音乐客户端或返回的支付页完成。') +
        hint('接口会真实创建订单，请确认数量与支付方式后再提交。')) +
      sec('我的数字专辑', 'PURCHASED', paidHtml);
    bindDescToggle(el);

    el.querySelector('[data-refresh]').onclick = function () {
      X.toast('已刷新当前页数据', '', 900);
      window.Views['digital-detail'](el, { id: id });
    };

    function openBuy() {
      if (!API.isLoggedIn()) {
        X.toast('请先登录后购买数字专辑', 'err');
        location.hash = '#/login';
        return;
      }
      XK.formModal({
        title: '购买数字专辑',
        desc: '真实支付，请谨慎',
        fields: [
          { key: 'quantity', label: '购买数量', type: 'number', value: '1', required: true, tip: '数字专辑按张购买，单次最多 10 张' },
          { key: 'payment', label: '支付方式', type: 'select', value: '0', options: [{ value: '0', label: '支付宝' }, { value: '3', label: '微信支付' }] }
        ],
        okText: '前往下单'
      }).then(function (vals) {
        if (!vals) return;
        var qty = parseInt(vals.quantity, 10) || 1;
        if (qty < 1) qty = 1;
        if (qty > 10) qty = 10;
        var payment = String(vals.payment) === '3' ? 3 : 0;
        XK.ask('确认购买',
          '即将购买《' + esc(name) + '》' + qty + ' 张，支付方式：' + (payment === 3 ? '微信支付' : '支付宝') +
          '。<br>这是真实的支付下单操作，请确认后再继续。', '确认下单').then(function (ok) {
          if (!ok) return;
          get('/digitalAlbum/ordering', { id: id, payment: payment, quantity: qty }).then(function (b) {
            var data = b.data || {};
            var payUrl = data.url || data.payUrl || data.payURL || b.url || '';
            if (payUrl) {
              X.modal({
                html: '<div class="modal-head"><b>订单已创建</b><button class="icon-btn sm" data-close="1"><svg class="ico"><use href="#i-close"></use></svg></button></div>' +
                  '<div class="modal-body"><p class="hint" style="line-height:1.9">请打开以下支付地址完成付款（真实支付，请谨慎）。</p>' +
                  '<div style="margin:12px 0"><a class="btn small solid" target="_blank" rel="noopener noreferrer" href="' + X.attr(payUrl) + '">打开支付页面</a></div>' +
                  '<pre class="api-out" style="white-space:pre-wrap;word-break:break-all">' + esc(payUrl) + '</pre></div>'
              });
              var box = document.querySelector('#modalRoot .modal');
              if (box) {
                var close = box.querySelector('[data-close]');
                if (close) close.onclick = function () { X.closeModal(); };
              }
            } else if (b.code === 200) {
              X.toast('订单已创建，请在网易云音乐客户端完成支付');
            } else {
              X.toast(b.message || b.msg || '下单失败', 'err');
            }
          }).catch(function (e) { X.toast(errText(e), 'err'); });
        });
      });
    }
    var buyBtn = el.querySelector('[data-buy]');
    if (buyBtn) buyBtn.onclick = openBuy;
  };

  /* =========================================================
   * 十二、播客声音总览 /voice-hub
   * ========================================================= */
  views['voice-hub'] = async function (el) {
    el.innerHTML = pageHead('播客声音', 'PODCAST VOICE', '播客工作台接口：搜索播客、查看播客声音、搜索声音并进入声音详情。') +
      (API.isLoggedIn() ? '' : hint('播客工作台接口需要登录，且通常只能查看自己创建的播客与声音。')) +
      XK.tabsHTML([['pod', '播客'], ['voice', '声音搜索']], 'pod') +
      '<div id="voiceHubBody" style="margin-top:12px"></div>';
    var body = el.querySelector('#voiceHubBody');
    var tabsEl = el.querySelector('.tabs');

    function show(tab) {
      if (!alive(body)) return;
      if (tab === 'voice') buildVoiceTab();
      else buildPodTab();
    }

    function buildPodTab() {
      body.innerHTML = '<div class="searchbox" style="max-width:520px;height:38px;margin:0 0 14px">' +
        '<svg class="ico"><use href="#i-search"></use></svg>' +
        '<input id="vhPodInput" placeholder="搜索播客名称，回车加载"></div>' +
        '<div id="vhPodList">' + loading() + '</div><div id="vhVoiceList"></div>';
      var input = body.querySelector('#vhPodInput');
      var listBox = body.querySelector('#vhPodList');
      var voiceBox = body.querySelector('#vhVoiceList');

      function loadPods(name) {
        if (!alive(listBox)) return;
        listBox.innerHTML = loading('正在搜寻播客…');
        voiceBox.innerHTML = '';
        get('/voicelist/search', { podcastName: name || '', limit: 30, offset: 0 }).then(function (b) {
          if (!alive(listBox)) return;
          var list = arr((b.data || {}).list);
          if (!list.length) {
            listBox.innerHTML = XK.empty(esc('没有找到播客' + (b.message || b.msg ? '（' + (b.message || b.msg) + '）' : '')));
            return;
          }
          listBox.innerHTML = podcastCards(list);
        }).catch(function (e) {
          if (alive(listBox)) listBox.innerHTML = XK.empty(errText(e));
        });
      }

      function openPod(vlid) {
        if (!alive(voiceBox)) return;
        voiceBox.innerHTML = loading('正在读取该播客的声音…');
        get('/voicelist/list', { voiceListId: vlid, limit: 50, offset: 0 }).then(function (b) {
          if (!alive(voiceBox)) return;
          var list = arr((b.data || {}).list);
          voiceBox.innerHTML = '<div class="sec-head" style="margin:18px 0 6px"><h2>播客声音</h2><span class="en">VOICES</span></div>' +
            (list.length ? voiceRows(list) : XK.empty(esc('该播客暂无声音' + (b.message || b.msg ? '（' + (b.message || b.msg) + '）' : ''))));
        }).catch(function (e) {
          if (alive(voiceBox)) voiceBox.innerHTML = XK.empty(esc('读取播客声音失败：' + errText(e)));
        });
      }

      listBox.onclick = function (e) {
        var card = e.target.closest('[data-vlid]');
        if (!card) return;
        openPod(card.getAttribute('data-vlid'));
      };
      if (input) {
        input.onkeydown = function (e) {
          if (e.key === 'Enter') loadPods(this.value.trim());
        };
      }
      loadPods('');
    }

    function buildVoiceTab() {
      body.innerHTML = '<div class="searchbox" style="max-width:520px;height:38px;margin:0 0 14px">' +
        '<svg class="ico"><use href="#i-search"></use></svg>' +
        '<input id="vhVoiceInput" placeholder="搜索声音名称，回车加载"></div>' +
        '<div id="vhVoiceResult">' + loading() + '</div>';
      var input = body.querySelector('#vhVoiceInput');
      var box = body.querySelector('#vhVoiceResult');

      function loadVoices(name) {
        if (!alive(box)) return;
        box.innerHTML = loading('正在搜寻声音…');
        get('/voicelist/list/search', { name: name || '', limit: 30, offset: 0 }).then(function (b) {
          if (!alive(box)) return;
          var list = arr((b.data || {}).list);
          box.innerHTML = list.length
            ? '<div class="hint" style="margin:0 0 8px">找到 ' + list.length + ' 个声音</div>' + voiceRows(list)
            : XK.empty(esc('没有找到声音' + (b.message || b.msg ? '（' + (b.message || b.msg) + '）' : '')));
        }).catch(function (e) {
          if (alive(box)) box.innerHTML = XK.empty(errText(e));
        });
      }
      if (input) {
        input.onkeydown = function (e) {
          if (e.key === 'Enter') loadVoices(this.value.trim());
        };
      }
      loadVoices('');
    }

    XK.bindTabs(tabsEl, show);
    show('pod');
  };

  /* =========================================================
   * 十三、声音详情 /voice/:id
   * ========================================================= */
  views['voice-detail'] = async function (el, q) {
    var id = String((q && q.id) || '');
    el.innerHTML = loading('正在载入声音…');
    if (!id) { el.innerHTML = pageHead('声音详情', 'VOICE') + emptyBox('缺少声音 id'); return; }
    var res = await Promise.all([
      soft(get('/voice/detail', { id: id })),
      soft(get('/voice/lyric', { id: id }))
    ]);
    if (!alive(el)) return;
    var v = okOf(res[0]).data;
    if (!v || (!v.id && !v.name && !v.title)) {
      el.innerHTML = pageHead('声音详情', 'VOICE') +
        '<div class="empty"><div class="glyph">U</div>声音不存在，或该声音需要登录 / 仅作者本人可见' +
        '<div style="margin-top:14px"><a class="btn small" href="#/voice-hub">返回播客声音</a></div></div>';
      return;
    }
    var lyricBody = okOf(res[1]);
    var lyricData = lyricBody.data && typeof lyricBody.data === 'object' ? lyricBody.data : {};
    var lyricRaw = lyricData.lyric || lyricData.lrc || lyricBody.lyric || lyricBody.lrc || '';
    var listId = v.voiceListId || v.radioId || (v.voiceList && v.voiceList.id) || (v.radio && v.radio.id) || '';
    var pod = {};
    if (listId) {
      var pr = await soft(get('/voicelist/detail', { id: listId }));
      if (!alive(el)) return;
      pod = okOf(pr).data || {};
    }
    var owner = v.user || v.creator || {};
    var ownerName = owner.nickname || v.nickname || v.artistName || '播客';
    var ownerId = owner.userId || v.userId || v.ownerId || '';
    var session = API.getSession ? API.getSession() : {};
    var own = !!(ownerId && session.userId && String(ownerId) === String(session.userId));
    var rawSong = v.mainSong || v.song || (v.program && v.program.mainSong) || null;
    var song = rawSong ? songFrom(rawSong) : null;
    if (!song && (v.songId || v.mainTrackId)) {
      song = songFrom({
        id: v.songId || v.mainTrackId,
        name: v.name || '声音',
        ar: [{ name: ownerName }],
        al: { name: pod.name || '', picUrl: v.coverUrl || '' },
        dt: v.duration || v.durationms || 0
      });
    }
    var meta = (ownerId ? '<a href="#/user/' + X.attr(ownerId) + '">' + esc(ownerName) + '</a>' : '<span>' + esc(ownerName) + '</span>') +
      (v.createTime ? '<span>' + esc(dateStr(v.createTime)) + '</span>' : '') +
      '<span>' + esc(X.fmtDur(v.duration || v.durationms)) + '</span>' +
      (v.playCount ? '<span>' + cnt(v.playCount) + ' 播放</span>' : '') +
      (v.listenerCount ? '<span>' + cnt(v.listenerCount) + ' 收听</span>' : '') +
      (v.displayStatus ? '<span>' + esc(v.displayStatus) + '</span>' : '');
    var actions = '';
    if (song) {
      actions += '<button class="btn solid" data-playvoice="1"><svg class="ico" style="width:16px;height:16px"><use href="#i-play"></use></svg>播放声音</button>' +
        '<button class="btn" data-queuevoice="1">加入队列</button>';
    }
    if (listId) actions += '<a class="btn" href="#/podcast/' + X.attr(listId) + '">播客主页</a>';

    var lyricHtml = lyricRaw
      ? '<div class="cmt-body" style="line-height:2">' + textBlock(String(lyricRaw).replace(/\[[^\]]*\]/g, '')) + '</div>'
      : emptyBox('暂无歌词');
    var podHtml = pod.name
      ? '<div class="mini-actions" style="align-items:center;gap:14px">' +
        '<div style="width:96px;flex:none">' + X.cover(pod.coverUrl || pod.picUrl, { size: 200, title: pod.name }) + '</div>' +
        '<div style="flex:1;min-width:0"><div class="card-title">' + esc(pod.name) + '</div>' +
        '<div class="card-sub">' + esc(textOf(pod.description || pod.desc).slice(0, 90)) + '</div>' +
        '<div style="margin-top:8px"><a class="btn small" href="#/podcast/' + X.attr(listId) + '">进入播客</a></div></div></div>'
      : emptyBox('未获取到所属播客信息（/voicelist/detail 通常仅作者本人可读）');
    var manageHtml = own
      ? '<div class="mini-actions"><button class="btn small" data-delvoice="1">删除这条声音</button>' +
        hint('删除为不可恢复操作，需要二次确认；仅可删除自己发布的声音。') + '</div>'
      : hint('仅可删除自己发布的声音（当前账号不是该声音作者）。');

    el.innerHTML = detailHead(v.coverUrl, 'PODCAST VOICE', v.name || v.title || '声音', meta, actions, textOf(v.description || v.desc)) +
      (song ? '' : hint('该声音接口未返回可播放的音频字段，暂不提供播放按钮。')) +
      sec('所属播客', 'PODCAST', podHtml) +
      sec('歌词', 'LYRIC', lyricHtml) +
      sec('管理', 'MANAGE', manageHtml);
    bindDescToggle(el);

    if (song) {
      var playBtn = el.querySelector('[data-playvoice]');
      if (playBtn) playBtn.onclick = function () { playSongs([song], 0); };
      var queueBtn = el.querySelector('[data-queuevoice]');
      if (queueBtn) queueBtn.onclick = function () { queueSongs([song]); };
    }

    var delBtn = el.querySelector('[data-delvoice]');
    if (delBtn) {
      delBtn.onclick = function () {
        XK.ask('删除声音', '确定删除《' + esc(v.name || v.title || '该声音') + '》吗？删除后不可恢复。', '继续删除').then(function (ok) {
          if (!ok) return;
          XK.ask('再次确认', '这是第二次确认：删除后无法找回，确认继续？', '确认删除').then(function (ok2) {
            if (!ok2) return;
            get('/voice/delete', { ids: id }).then(function (b) {
              if (b && b.code && b.code !== 200) { X.toast(b.message || b.msg || '删除失败', 'err'); return; }
              X.toast('已删除该声音');
              XK.later(function () { location.hash = '#/voice-hub'; }, 900);
            }).catch(function (e) { X.toast(errText(e), 'err'); });
          });
        });
      };
    }
  };

  /* =========================================================
   * 十四、曲风列表 /styles
   * ========================================================= */
  views.styles = async function (el) {
    el.innerHTML = pageHead('曲风', 'STYLE', '按曲风浏览歌曲、专辑、歌手与歌单，并查看我的曲风偏好。') + loading('正在拾取曲风…');
    var body = await soft(get('/style/list'));
    if (!alive(el)) return;
    var list = arr(okOf(body).data);
    if (!list.length) list = arr(okOf(body));
    if (!list.length) {
      el.innerHTML = pageHead('曲风', 'STYLE') +
        XK.empty(errOf(body) ? errText(errOf(body)) : '暂无曲风数据');
      return;
    }
    var html = pageHead('曲风', 'STYLE', '按曲风浏览歌曲、专辑、歌手与歌单，并查看我的曲风偏好。');
    html += '<div class="stat-grid">' +
      '<div class="stat-card"><b>' + list.length + '</b><span>一级曲风</span></div>' +
      '<div class="stat-card"><b>' + list.reduce(function (n, g) { return n + arr(g.childrenTags).length; }, 0) + '</b><span>细分曲风</span></div>' +
      '<div class="stat-card"><b>/style/song</b><span>曲风歌曲</span></div>' +
      '</div>';
    html += list.map(function (g) {
      var children = arr(g.childrenTags);
      var all = [g].concat(children);
      var cards = all.map(function (t) {
        var id = t.tagId;
        var name = t.tagName || '曲风';
        return '<a class="card" href="#/style/' + X.attr(id) + '">' +
          X.cover(stylePic(t.picUrl), { size: 300, title: name }) +
          '<div class="card-title">' + esc(name) + '</div>' +
          '<div class="card-sub">' + esc(t.enName || '') + '</div></a>';
      }).join('');
      return sec(g.tagName || '曲风', g.enName || '', '<div class="grid">' + cards + '</div>');
    }).join('');
    el.innerHTML = html;
  };

  /* =========================================================
   * 十五、曲风详情 /style/:id
   * ========================================================= */
  views['style-detail'] = async function (el, q) {
    var tagId = String((q && q.id) || '');
    el.innerHTML = loading('正在载入曲风…');
    if (!tagId) { el.innerHTML = pageHead('曲风详情', 'STYLE') + emptyBox('缺少曲风 id'); return; }
    var res = await Promise.all([
      soft(get('/style/detail', { tagId: tagId })),
      soft(get('/style/preference'))
    ]);
    if (!alive(el)) return;
    var d = okOf(res[0]).data || {};
    if (!d.tagId && !d.name) {
      el.innerHTML = pageHead('曲风详情', 'STYLE') + emptyBox('曲风不存在或加载失败');
      return;
    }
    var pref = okOf(res[1]).data || {};
    var prefList = arr(pref.tagPreferenceVos).length ? arr(pref.tagPreferenceVos) : arr(pref.tags);
    var localPrefs = arr(X.cfg().mediaStylePrefs);
    var cover = arr(d.cover)[0] || '';
    var meta = (d.enName ? '<span>' + esc(d.enName) + '</span>' : '') +
      (d.parentNames ? '<span>' + esc(textOf(d.parentNames)) + '</span>' : '') +
      (d.songNum ? '<span>' + esc(String(d.songNum)) + ' 首歌曲</span>' : '') +
      (d.artistNum ? '<span>' + esc(String(d.artistNum)) + ' 位歌手</span>' : '') +
      (tagId ? '<span>tagId ' + esc(tagId) + '</span>' : '');
    var actions = '<button class="btn solid" data-playall="1"><svg class="ico" style="width:16px;height:16px"><use href="#i-play"></use></svg>播放该曲风</button>' +
      '<a class="btn" href="#/styles">全部曲风</a>';

    function prefHtml() {
      var serverChips = prefList.length ? prefList.map(function (t) {
        var nn = t && typeof t === 'object' ? (t.tagName || t.name || '') : String(t || '');
        return '<span class="chip">' + esc(nn) + '</span>';
      }).join('') : '';
      var localChips = localPrefs.map(function (t) { return '<span class="chip on">' + esc(t.name || '') + '</span>'; }).join('');
      return '<div class="mini-actions" style="gap:8px;margin:4px 0 8px">' +
        '<span class="hint">账号偏好</span>' +
        (serverChips || '<span class="hint">' + (API.isLoggedIn() ? '接口暂未返回账号曲风偏好' : '登录后可读取账号曲风偏好') + '</span>') + '</div>' +
        '<div class="mini-actions" style="gap:8px;margin:4px 0 8px">' +
        '<span class="hint">本地偏好</span>' + (localChips || '<span class="hint">暂无</span>') + '</div>' +
        hint('NeteaseCloudMusicApi 4.30.0 的 /style/preference 仅提供读取，未提供写入端点；这里的偏好保存在播放器本地。') +
        '<div class="mini-actions" style="margin-top:8px">' +
        '<button class="btn small" data-savepref="1">把《' + esc(d.name || '本曲风') + '》加入本地偏好</button>' +
        (localPrefs.length ? '<button class="btn small" data-clepref="1">清空本地偏好</button>' : '') + '</div>';
    }

    el.innerHTML = detailHead(cover, 'STYLE', d.name || '曲风', meta, actions, textOf(d.desc)) +
      sec('我的曲风偏好', 'PREFERENCE', '<div id="stylePrefBox">' + prefHtml() + '</div>') +
      XK.tabsHTML([['song', '歌曲'], ['album', '专辑'], ['artist', '歌手'], ['playlist', '歌单']], 'song') +
      '<div id="styleBody" style="margin-top:12px">' + loading() + '</div>';
    bindDescToggle(el);

    var prefBox = el.querySelector('#stylePrefBox');
    if (prefBox) {
      prefBox.onclick = function (e) {
        var save = e.target.closest('[data-savepref]');
        var clear = e.target.closest('[data-clepref]');
        if (save) {
          var exists = localPrefs.some(function (t) { return String(t.tagId) === tagId; });
          if (!exists) localPrefs.push({ tagId: tagId, name: d.name || ('曲风 ' + tagId) });
          X.saveCfg({ mediaStylePrefs: localPrefs });
          prefBox.innerHTML = prefHtml();
          X.toast('已加入本地曲风偏好');
        } else if (clear) {
          localPrefs = [];
          X.saveCfg({ mediaStylePrefs: localPrefs });
          prefBox.innerHTML = prefHtml();
          X.toast('已清空本地曲风偏好');
        }
      };
    }

    var state = { tab: 'song', items: [], more: false };
    var body = el.querySelector('#styleBody');
    var tabsEl = el.querySelector('.tabs');
    var PATHS = { song: '/style/song', album: '/style/album', artist: '/style/artist', playlist: '/style/playlist' };

    function paint(tab) {
      if (!alive(body)) return;
      var html;
      if (tab === 'song') html = state.items.length ? XK.songRows(state.items) : emptyBox('暂无歌曲');
      else if (tab === 'album') html = XK.cards(state.items, 'album', { emptyText: '暂无专辑' });
      else if (tab === 'artist') html = XK.cards(state.items, 'artist', { emptyText: '暂无歌手' });
      else html = XK.cards(state.items, 'playlist', { emptyText: '暂无歌单' });
      html += state.items.length
        ? (state.more ? moreBtn('加载更多') : hint('已显示 ' + state.items.length + ' 项'))
        : '';
      body.innerHTML = html;
      var mb = body.querySelector('[data-more]');
      if (mb) mb.onclick = function () { load(tab, true); };
      if (tab === 'song') XK.bindSongs(body, state.items);
    }

    function load(tab, append) {
      if (!alive(body)) return;
      if (!append) {
        state.items = [];
        body.innerHTML = loading();
      } else {
        var mb = body.querySelector('[data-more]');
        if (mb) { mb.disabled = true; mb.textContent = '加载中…'; }
      }
      var params = { tagId: tagId, size: 20, cursor: append ? state.items.length : 0 };
      if (tab === 'song' || tab === 'album') params.sort = 0;
      get(PATHS[tab], params).then(function (b) {
        if (!alive(body) || state.tab !== tab) return;
        var data = b.data || {};
        var page = data.page || {};
        var list = tab === 'song' ? arr(data.songs)
          : tab === 'album' ? arr(data.albums)
            : tab === 'artist' ? arr(data.artists)
              : arr(data.playlist);
        state.items = append ? state.items.concat(list) : list;
        state.more = !!page.more;
        paint(tab);
      }).catch(function (e) {
        if (alive(body) && state.tab === tab) body.innerHTML = XK.empty(errText(e));
      });
    }

    tabsEl.onclick = function (e) {
      var b = e.target.closest('[data-tab]');
      if (!b) return;
      Array.prototype.forEach.call(tabsEl.children, function (x) { x.classList.remove('on'); });
      b.classList.add('on');
      state.tab = b.getAttribute('data-tab');
      state.items = [];
      state.more = false;
      load(state.tab, false);
    };

    var playAll = el.querySelector('[data-playall]');
    if (playAll) {
      playAll.onclick = function () {
        playAll.disabled = true;
        get('/style/song', { tagId: tagId, size: 30, cursor: 0, sort: 0 }).then(function (b) {
          if (!alive(el)) return;
          playAll.disabled = false;
          var songs = arr((b.data || {}).songs);
          if (!songs.length) { X.toast('该曲风暂无歌曲', 'err'); return; }
          Player.playList(songs, 0);
        }).catch(function (e) {
          if (alive(el)) playAll.disabled = false;
          X.toast(errText(e), 'err');
        });
      };
    }

    load('song', false);
  };

  /* =========================================================
   * 十六、注册页面（app.js 依此生成路由 / 功能卡片）
   * ========================================================= */
  window.XY_FEATURE_PAGES = window.XY_FEATURE_PAGES || [];
  window.XY_FEATURE_PAGES.push(
    {
      path: '/dj-hub', view: 'dj-hub', title: '电台', en: 'DJ RADIO', cat: '电台', icon: 'i-radio',
      desc: '电台推荐、分类热门、新晋 / 热门电台榜、主播榜、付费精品与节目榜'
    },
    {
      path: '/dj/:id', view: 'dj-detail', title: '电台详情', en: 'RADIO', cat: '电台', icon: 'i-radio',
      desc: '电台封面简介、节目分页列表、订阅 / 取消订阅、订阅者与付费精选'
    },
    {
      path: '/program/:id', view: 'program-detail', title: '节目详情', en: 'PROGRAM', cat: '电台', icon: 'i-radio',
      desc: '电台节目详情、播放、同电台节目、节目榜与节目评论'
    },
    {
      path: '/mv-hub', view: 'mv-hub', title: 'MV', en: 'MUSIC VIDEO', cat: '视频', icon: 'i-video',
      desc: 'MV 全部 / 最新 / 网易出品 / 排行榜 / 我的收藏，支持地区、类型、排序筛选'
    },
    {
      path: '/mv/:id', view: 'mv-detail', title: 'MV 详情', en: 'MV', cat: '视频', icon: 'i-video',
      desc: 'MV 播放、收藏、相似 MV、歌手其他 MV 与 MV 评论'
    },
    {
      path: '/video-detail/:id', view: 'video-detail', title: '视频详情', en: 'VIDEO', cat: '视频', icon: 'i-video',
      desc: '视频播放、收藏、创作者主页与相关视频'
    },
    {
      path: '/digital-hub', view: 'digital-hub', title: '数字专辑', en: 'DIGITAL ALBUM', cat: '数字专辑', icon: 'i-disc',
      desc: '数字专辑 / 数字单曲销售日榜、周榜、年榜、总榜与实时销量'
    },
    {
      path: '/digital/:id', view: 'digital-detail', title: '数字专辑详情', en: 'DIGITAL ALBUM', cat: '数字专辑', icon: 'i-disc',
      desc: '数字专辑详情、销量、购买下单表单与我的数字专辑'
    },
    {
      path: '/voice-hub', view: 'voice-hub', title: '播客声音', en: 'PODCAST VOICE', cat: '播客', icon: 'i-radio',
      desc: '播客搜索、播客声音列表与声音搜索'
    },
    {
      path: '/voice/:id', view: 'voice-detail', title: '声音详情', en: 'VOICE', cat: '播客', icon: 'i-radio',
      desc: '声音详情、歌词、所属播客，以及仅作者可用的声音删除'
    },
    {
      path: '/styles', view: 'styles', title: '曲风', en: 'STYLE', cat: '曲风', icon: 'i-eq',
      desc: '全部曲风分类与细分风格入口'
    },
    {
      path: '/style/:id', view: 'style-detail', title: '曲风详情', en: 'STYLE', cat: '曲风', icon: 'i-eq',
      desc: '曲风详情、按歌曲 / 专辑 / 歌手 / 歌单浏览与曲风偏好'
    }
  );
})();
