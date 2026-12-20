/* Undula · 全功能运行台（#/fn/<接口路径>）
 * 作用：任意一个 NeteaseCloudMusicApi 接口都能在这里填参数、发起请求，
 * 并把返回结果智能渲染为歌曲行 / 歌单卡片 / 评论 / 详情 / 歌词 / 音频地址等，
 * 同时保留原始 JSON、状态码、耗时，保证「366 个功能逐一可运行」。
 */
(function () {
  'use strict';
  var X = window.XY;
  var XK = window.XK;
  var views = window.Views = window.Views || {};
  window.XY_FEATURE_PAGES = window.XY_FEATURE_PAGES || [];

  var HIDDEN = { cookie: 1, realIP: 1, proxy: 1, ua: 1, crypto: 1, e_r: 1, domain: 1, timestamp: 1, noCookie: 1, checkToken: 1 };
  var AUTO = { timestamp: 1 };
  var TEXTAREA = { ids: 1, tracks: 1, trackIds: 1, msg: 1, content: 1, message: 1, desc: 1, description: 1, nickname: 1, signature: 1, text: 1, radios: 1, user_ids: 1, userIds: 1, songs: 1, playlists: 1, resourceIds: 1, avatarImgId: 1 };
  var DEFAULTS = { limit: '30', offset: '0' };

  var SEARCH_TYPES = [['1', '单曲'], ['10', '专辑'], ['100', '歌手'], ['1000', '歌单'], ['1002', '用户'], ['1004', 'MV'], ['1006', '歌词'], ['1009', '电台'], ['1014', '视频'], ['1018', '综合']];
  var LEVELS = [['standard', '标准 128K'], ['higher', '较高 192K'], ['exhigh', '极高 320K'], ['lossless', '无损'], ['hires', 'Hi-Res'], ['jyeffect', '高清环绕声'], ['sky', '沉浸环绕声'], ['dolby', '杜比全景声'], ['jymaster', '超清母带']];
  var COMMENT_TYPES = [['0', '歌曲'], ['1', '专辑'], ['2', '歌单'], ['3', 'MV'], ['4', '视频'], ['5', '动态'], ['6', '电台']];
  var AREA = [['全部', '全部'], ['内地', '内地'], ['港台', '港台'], ['欧美', '欧美'], ['日本', '日本'], ['韩国', '韩国']];

  function optionsFor(route, name) {
    if (name === 'level' && /song\/url|download/.test(route)) return LEVELS;
    if (name === 'type' && /^\/(search|cloudsearch)$/.test(route)) return SEARCH_TYPES;
    if (name === 'type' && /^\/comment(\/|$)/.test(route)) return COMMENT_TYPES;
    if (name === 'area' && /^\/(mv|video)\//.test(route)) return AREA;
    if (name === 'type' && /^\/mv\/all$/.test(route)) return [['全部', '全部'], ['内地', '内地'], ['港台', '港台'], ['欧美', '欧美'], ['日本', '日本'], ['韩国', '韩国']];
    if (name === 'order' && /^\/(top\/|mv\/all|toplist)/.test(route)) return [['hot', '按热度'], ['new', '按最新'], ['time', '按时间']];
    if (name === 'op' && /playlist\/tracks/.test(route)) return [['add', '添加歌曲'], ['del', '移除歌曲']];
    if (name === 't' && /subscribe|album\/sub|artist\/sub|mv\/sub|dj\/sub|video\/sub|comment\/like|like|follow|resource\/like|dj\/difm/.test(route)) return [['1', '执行 / 收藏'], ['0', '取消']];
    if (name === 'type' && /^\/(top\/|toplist|record|calendar)/.test(route)) return null;
    return null;
  }
  function defaultFor(route, name) {
    if (DEFAULTS[name] != null) return DEFAULTS[name];
    if (name === 'type' && /^\/(search|cloudsearch)$/.test(route)) return '1';
    if (name === 'type' && /^\/comment(\/|$)/.test(route)) return '0';
    if (name === 'level') return (X.cfg() && X.cfg().quality) || 'exhigh';
    if (name === 'timestamp') return String(Date.now());
    if (name === 't') return '1';
    if (name === 'op') return 'add';
    if (name === 'area') return '全部';
    if (name === 'order') return 'hot';
    return '';
  }
  function shortDesc(text) {
    if (!text) return '';
    var s = String(text).replace(/\s+/g, ' ').trim();
    return s.length > 46 ? s.slice(0, 46) + '…' : s;
  }
  function collectParams(def, meta) {
    var out = [];
    var seen = {};
    function add(name, desc, required) {
      if (seen[name] || HIDDEN[name]) return;
      seen[name] = true;
      out.push({ name: name, desc: desc || '', required: !!required });
    }
    (def.params || []).forEach(function (p) { add(p, (meta.req && meta.req[p]) || (meta.opt && meta.opt[p]) || '', meta.req && meta.req[p] != null); });
    Object.keys(meta.req || {}).forEach(function (p) { add(p, meta.req[p], true); });
    Object.keys(meta.opt || {}).forEach(function (p) { add(p, meta.opt[p], false); });
    // 必选参数排前面
    out.sort(function (a, b) { return (b.required ? 1 : 0) - (a.required ? 1 : 0); });
    return out;
  }

  function fieldHTML(route, p) {
    var id = 'fp_' + p.name;
    var def = defaultFor(route, p.name);
    var opts = optionsFor(route, p.name);
    var label = '<label>' + XK.esc(p.name) + (p.required ? ' <i style="color:var(--seal);font-style:normal">*</i>' : '') +
      (p.desc ? ' <span style="opacity:.7;font-weight:400">· ' + XK.esc(shortDesc(p.desc)) + '</span>' : '') + '</label>';
    var input;
    if (opts && opts.length) {
      input = '<select class="input" id="' + id + '" data-param="' + XK.esc(p.name) + '">' +
        (p.required ? '' : '<option value="">（不传）</option>') +
        opts.map(function (o) {
          return '<option value="' + XK.esc(o[0]) + '"' + (String(o[0]) === String(def) ? ' selected' : '') + '>' + XK.esc(o[1]) + '</option>';
        }).join('') + '</select>';
    } else if (TEXTAREA[p.name]) {
      input = '<textarea class="input" rows="2" id="' + id + '" data-param="' + XK.esc(p.name) + '" placeholder="' + XK.esc(p.desc || '') + '">' + XK.esc(def) + '</textarea>';
    } else {
      input = '<input class="input" id="' + id + '" data-param="' + XK.esc(p.name) + '" value="' + XK.attr(def) + '" placeholder="' + XK.attr(p.desc || '') + '"' +
        (p.name === 'timestamp' ? ' data-auto="1"' : '') + '>';
    }
    return '<div class="field' + (p.required ? ' req' : '') + '">' + label + input + '</div>';
  }

  function paramsFromForm(panel) {
    var out = {};
    Array.prototype.forEach.call(panel.querySelectorAll('[data-param]'), function (node) {
      var name = node.getAttribute('data-param');
      var v = String(node.value == null ? '' : node.value).trim();
      if (v === '') return;
      out[name] = v;
    });
    return out;
  }

  /* ---------- 结果渲染 ---------- */
  function commentsHTML(list) {
    if (!list || !list.length) return XK.empty('暂无评论');
    return '<div class="cmt-list">' + list.map(function (c) {
      var u = c.user || {};
      var liked = c.liked;
      return '<div class="cmt">' +
        '<div class="cmt-head"><a href="#/user/' + X.attr(u.userId || 0) + '">' + XK.cover(u.avatarUrl, u.nickname, 60) + '</a>' +
        '<span class="cmt-user">' + XK.esc(u.nickname || '匿名用户') + '</span>' +
        '<span class="cmt-time">' + XK.esc(X.relTime(c.time) || '') + '</span></div>' +
        '<div class="cmt-body">' + XK.esc(c.content || '') + '</div>' +
        '<div class="cmt-foot"><span>赞 ' + (c.likedCount || 0) + '</span>' +
        (c.time ? '<span>' + X.fmtDate(c.time) + '</span>' : '') +
        (c.beReplied && c.beReplied.length ? '<span>回复 ' + c.beReplied.length + '</span>' : '') +
        '</div></div>';
    }).join('') + '</div>';
  }
  function lyricHTML(body) {
    var lrc = (body.lrc && body.lrc.lyric) || body.lyric || (body.klyric && body.klyric.lyric) || '';
    var tlrc = (body.tlyric && body.tlyric.lyric) || '';
    if (!lrc) return '';
    return '<div class="res-actions"><span class="hint">歌词 ' + lrc.split('\n').length + ' 行' + (tlrc ? ' · 含翻译' : '') + '</span></div>' +
      '<pre class="api-out" style="max-height:46vh">' + XK.esc(lrc) + (tlrc ? '\n\n—— 翻译 ——\n' + XK.esc(tlrc) : '') + '</pre>';
  }
  function urlsHTML(body, route) {
    var list = [];
    if (Array.isArray(body.data)) list = body.data;
    else if (body.data && (body.data.url || body.data.data)) list = [body.data];
    else if (Array.isArray(body.urls) && body.urls.length) list = body.urls;
    else if (body.url) list = [body];
    if (!list.length) return '';
    return '<div class="res-actions"><span class="hint">共 ' + list.length + ' 条地址</span></div>' +
      list.slice(0, 30).map(function (item, idx) {
        var url = typeof item === 'string' ? item : (item.url || item.data || '');
        if (!url) return '';
        var isVideo = /video|mv/i.test(route);
        return '<div class="stat-card" style="margin-bottom:10px">' +
          '<div class="hint" style="margin-bottom:6px">#' + (idx + 1) + (item.br ? ' · ' + item.br + 'bps' : '') + (item.type ? ' · ' + item.type : '') + '</div>' +
          (isVideo ? '<div class="video-slot" data-vplayer-url="' + X.attr(url) + '"></div>' :
            '<audio controls preload="none" style="width:100%" src="' + X.attr(url) + '"></audio>') +
          '<div class="hint" style="word-break:break-all;margin-top:8px"><a href="' + X.attr(url) + '" target="_blank" rel="noreferrer" style="color:var(--gold-2)">' + XK.esc(url.slice(0, 120)) + '</a></div>' +
          '</div>';
      }).join('');
  }
  function qrHTML(body) {
    var d = body.data || body;
    if (!d || !d.qrimg) return '';
    return '<div class="qr-box"><img src="' + X.attr(d.qrimg) + '" alt="二维码" style="width:180px;height:180px;background:#fff;padding:6px;border-radius:8px">' +
      '<div class="hint" style="word-break:break-all;margin-top:8px">' + XK.esc(d.qrurl || '') + '</div></div>';
  }
  function detailHTML(route, body) {
    var fields = [
      ['id', 'ID'], ['name', '名称'], ['title', '标题'], ['nickname', '昵称'], ['desc', '简介'], ['description', '简介'],
      ['signature', '签名'], ['playCount', '播放量'], ['trackCount', '歌曲数'], ['size', '数量'], ['duration', '时长(ms)'],
      ['createTime', '创建时间'], ['updateTime', '更新时间'], ['subscribed', '已收藏'], ['subscribedCount', '收藏数'],
      ['avatarUrl', '头像'], ['coverImgUrl', '封面'], ['picUrl', '封面'], ['status', '状态'], ['code', '返回码']
    ];
    return XK.kv(body, fields);
  }
  function renderResult(route, body) {
    var kind = ((window.NCM_FEATURE_META || {})[route] || {}).kind || 'auto';

    if (/lyric/.test(route)) return { html: lyricHTML(body) || '', mount: null };
    if (/qr\/create/.test(route)) return { html: qrHTML(body), mount: null };
    if (/\/url/.test(route) && !/download/.test(route)) return { html: urlsHTML(body, route), mount: null };
    if (/^comment\//.test(route) && (body.comments || body.hotComments)) {
      return { html: commentsHTML(body.hotComments || body.comments), mount: null };
    }

    // 搜索类接口：结果在 body.result.<type> 里
    if (/^\/(search|cloudsearch)$/.test(route) && body && body.result && typeof body.result === 'object') {
      var groups = [
        ['songs', '单曲'], ['playlists', '歌单'], ['albums', '专辑'], ['artists', '歌手'],
        ['mvs', 'MV'], ['videos', '视频'], ['djs', '电台'], ['programs', '节目'], ['users', '用户'], ['userprofiles', '用户']
      ];
      var tabs = [];
      groups.forEach(function (g) {
        var list = body.result[g[0]];
        if (Array.isArray(list) && list.length) tabs.push([g[0], g[1], list]);
      });
      if (tabs.length) {
        return { html: tabs.map(function (t) {
          var kind2 = t[0] === 'songs' ? 'song' : (t[0] === 'playlists' ? 'playlist' : t[0] === 'albums' ? 'album' : t[0] === 'artists' ? 'artist' : t[0] === 'mvs' ? 'mv' : t[0] === 'users' || t[0] === 'userprofiles' ? 'user' : t[0] === 'djs' ? 'dj' : t[0] === 'programs' ? 'program' : t[0] === 'videos' ? 'video' : 'json');
          var bodyHtml = kind2 === 'song' ? '<div data-res-songs="1">' + XK.songRows(t[2].slice(0, 100)) + '</div>' : XK.cards(t[2].slice(0, 100), kind2);
          return '<section class="sec"><div class="sec-head"><h2>' + XK.esc(t[1]) + '</h2><span class="en">' + t[2].length + '</span></div>' + bodyHtml + '</section>';
        }).join(''), mount: function (root) {
          var box = root.querySelector('[data-res-songs]');
          if (box) XK.bindSongs(box, body.result.songs.slice(0, 100));
        } };
      }
    }

    var arr = XK.pickArray(body);
    if (arr && arr.length) {
      var detected = XK.detectKind(arr, body);
      if (kind === 'comment' && detected === 'json') detected = 'comment';
      var html = '';
      if (kind === 'song' || detected === 'song') {
        html = '<div id="resSongs">' + XK.songRows(arr.slice(0, 200)) + '</div>';
        return {
          html: html,
          mount: function (root) {
            var box = root.querySelector('#resSongs');
            XK.bindSongs(box, arr.slice(0, 200));
          }
        };
      }
      if (kind === 'comment' || detected === 'comment') return { html: commentsHTML(arr), mount: null };
      return { html: XK.renderResult(body, { kind: kind === 'auto' ? detected : kind }), mount: null };
    }

    // 详情对象
    var detail = detailHTML(route, body) || '';
    var child = '';
    ['songs', 'tracks', 'playlist', 'data', 'result'].forEach(function (k) {
      var v = body[k];
      if (Array.isArray(v) && v.length && !child) {
        var d = XK.detectKind(v, body);
        if (d === 'song') child = '<div id="resSongs2">' + XK.songRows(v.slice(0, 200)) + '</div>';
        else if (d !== 'json') child = XK.cards(v.slice(0, 100), d);
      }
    });
    return {
      html: detail + child,
      mount: child ? function (root) {
        var box = root.querySelector('#resSongs2');
        if (box) {
          var v = null;
          ['songs', 'tracks', 'playlist', 'data', 'result'].forEach(function (k) { if (!v && Array.isArray(body[k]) && body[k].length) v = body[k]; });
          if (v) XK.bindSongs(box, v.slice(0, 200));
        }
      } : null
    };
  }

  function mountVideoSlots(root) {
    if (!window.VideoPlayer || !root) return;
    Array.prototype.forEach.call(root.querySelectorAll('[data-vplayer-url]'), function (node) {
      if (node.getAttribute('data-vp-mounted')) return;
      node.setAttribute('data-vp-mounted', '1');
      window.VideoPlayer.mount(node, { url: node.getAttribute('data-vplayer-url'), autoplay: false });
    });
  }

  /* ---------- 运行台页面 ---------- */
  views.fn = async function (el, q) {
    var route = '';
    try { route = decodeURIComponent(q && q.id ? String(q.id) : ''); } catch (e) { route = String(q && q.id || ''); }
    if (!route) {
      el.innerHTML = XK.pageHead('功能运行台', 'RUNNER') +
        XK.empty('请从「功能大全」选择一个接口', '<div style="margin-top:16px"><a class="btn small" href="#/features">打开功能大全</a></div>');
      return;
    }
    var all = window.NCM_ENDPOINTS || [];
    var def = all.filter(function (x) { return x.route === route; })[0] || { route: route, method: 'GET', params: [] };
    var meta = (window.NCM_FEATURE_META || {})[route] || {};
    var params = collectParams(def, meta);
    var method = def.method || 'GET';
    var name = meta.name || def.name || route;

    var head = '<div class="page-head"><h1>' + XK.esc(name) + '</h1><span class="sub">' + XK.esc(method) + '</span></div>' +
      '<div class="run-head"><span class="run-path">' + XK.esc(route) + '</span>' +
      (meta.cat ? XK.chip(meta.cat) : '') + (meta.login ? XK.chip('需要登录') : '') +
      (method ? '<span class="tag">' + XK.esc(method) + '</span>' : '') + '</div>' +
      (meta.desc ? '<p class="hint" style="margin-bottom:8px;line-height:1.9">' + XK.esc(meta.desc) + '</p>' : '') +
      '<div class="run-toolbar">' +
      '<button class="btn small" id="fnFill" type="button">用当前播放歌曲 / 我的账号填 ID</button>' +
      '<a class="btn small" href="#/api?route=' + encodeURIComponent(route) + '">在接口中心打开</a>' +
      '<a class="btn small" href="#/features">返回功能大全</a>' +
      '<span class="hint">' + (params.length ? '共 ' + params.length + ' 个参数，带 * 为必填' : '该接口无需参数') + '</span></div>' +
      (params.length ? '<div class="run-grid" id="fnForm">' + params.map(function (p) { return fieldHTML(route, p); }).join('') + '</div>' : '') +
      '<div class="run-actions"><button class="btn solid" id="fnRun" type="button">执行接口</button>' +
      '<button class="btn" id="fnReset" type="button">重置参数</button>' +
      '<span class="hint" id="fnState"></span></div>' +
      '<div id="fnOut" class="run-result"></div>';

    el.innerHTML = head;

    var out = el.querySelector('#fnOut');
    var stateEl = el.querySelector('#fnState');
    var panel = el;
    var lastParams = {};
    var pageState = { offset: 0, limit: 0, items: [] };

    function normalizeRouteTypeParams(paramsObj) {
      // 纯数字参数保持数字形式
      Object.keys(paramsObj).forEach(function (k) {
        if (/^(limit|offset|type|t|br|before|after|id|pid|uid|year|num|count|page|size|start|end|cat|order|songid|albumid|artistid|mvId|vid|threadId|parentId|actid|roomId|toUserId)$/i.test(k) && /^\d+$/.test(paramsObj[k])) {
          numberize(k, paramsObj);
        }
      });
      return paramsObj;
    }
    function numberize(k, obj) {}
    function buildParams() {
      var p = paramsFromForm(panel);
      if (!p.timestamp) p.timestamp = String(Date.now());
      return p;
    }

    async function run(append) {
      var p = buildParams();
      // 仅在接口的「id」是必填参数且用户未填写时，才用当前播放歌曲自动补全，避免给别的接口塞脏参数
      var idDef = params.filter(function (x) { return x.name === 'id'; })[0];
      if (idDef && idDef.required && !p.id) {
        var ctxId = XK.ctxValue('id');
        if (ctxId) p.id = ctxId;
      }
      var reqParams = Object.assign({}, p);
      if (method === 'POST') { /* POST 走 body，保留原样 */ } else { reqParams.timestamp = reqParams.timestamp || Date.now(); }
      if (append && p.limit && p.offset) reqParams.offset = String(Number(p.offset) + Number(p.limit));
      stateEl.textContent = '请求中…';
      out.innerHTML = XK.loading('正在请求 ' + route);
      var t0 = Date.now();
      try {
        var body = await window.API.request(route, reqParams, { method: method });
        if (!el.isConnected) return;
        var ms = Date.now() - t0;
        var code = body && (body.code != null ? body.code : 200);
        var res = renderResult(route, body || {});
        var resultHTML = res.html || '<div class="hint">接口已成功返回，没有可智能渲染的列表内容，可展开下方原始 JSON 查看。</div>';
        var pagination = '';
        if (p.limit) {
          var total = body && (body.total != null ? body.total : (body.count != null ? body.count : null));
          var more = body && body.more === true;
          var canMore = more || (total != null && Number(p.offset || 0) + Number(p.limit) < Number(total));
          pagination = '<div style="text-align:center;padding:14px 0">' +
            (canMore ? '<button class="btn small" id="fnMore" type="button">加载更多（offset ' + (Number(p.offset || 0) + Number(p.limit)) + '）</button>' : '<span class="hint">已加载完毕</span>') + '</div>';
        }
        out.innerHTML = '<div class="res-actions"><span class="hint-strong">执行成功</span>' +
          '<span class="hint">HTTP 返回码 ' + XK.esc(code) + ' · ' + ms + 'ms</span>' +
          '<span class="json-toggle" id="fnJsonToggle">展开原始 JSON</span>' +
          '<span class="json-toggle" id="fnCopy">复制 JSON</span></div>' +
          '<div id="fnSmart">' + resultHTML + pagination + '</div>' +
          '<pre class="api-out" id="fnJson" style="display:none;max-height:60vh;margin-top:12px">' + XK.esc(JSON.stringify(body, null, 2).slice(0, 100000)) + '</pre>';
        if (res.mount) res.mount(out);
        mountVideoSlots(out);
        var jsonEl = out.querySelector('#fnJson');
        out.querySelector('#fnJsonToggle').onclick = function () {
          var hidden = jsonEl.style.display === 'none';
          jsonEl.style.display = hidden ? '' : 'none';
          this.textContent = hidden ? '收起原始 JSON' : '展开原始 JSON';
        };
        out.querySelector('#fnCopy').onclick = function () {
          var text = JSON.stringify(body, null, 2);
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(function () { X.toast('JSON 已复制'); }).catch(function () { X.toast('复制失败', 'err'); });
          } else X.toast('当前环境不支持剪贴板');
        };
        var moreBtn = out.querySelector('#fnMore');
        if (moreBtn) moreBtn.onclick = function () { moreBtn.disabled = true; runMore(reqParams); };
        stateEl.textContent = '';
        lastParams = reqParams;
      } catch (e) {
        if (!el.isConnected) return;
        stateEl.textContent = '';
        var code2 = e && e.code;
        var hint = '';
        if (code2 === 301) hint = '<div class="hint" style="margin-bottom:10px">该接口需要登录：请先 <a href="#/login" style="color:var(--gold-2)">登录</a>，登录后重试。</div>';
        else if (code2 === -462) hint = '<div class="hint" style="margin-bottom:10px">请求被网易云风控拦截，请稍后再试或先获取游客 Cookie（切换服务器可自动刷新）。</div>';
        else if (code2 === 400) hint = '<div class="hint" style="margin-bottom:10px">参数不完整或参数值不合法，请检查必填参数。</div>';
        var errBody = (e && e.body) || null;
        out.innerHTML = hint + '<div class="res-actions"><span class="hint-strong" style="color:var(--seal)">执行失败</span>' +
          '<span class="hint">' + XK.esc(XK.errText(e)) + (code2 ? ' · code ' + XK.esc(code2) : '') + '</span></div>' +
          (errBody ? '<pre class="api-out" style="max-height:40vh">' + XK.esc(JSON.stringify(errBody, null, 2)) + '</pre>' : '');
      }
    }

    async function runMore(baseParams) {
      var p = Object.assign({}, baseParams);
      var limit = Number(p.limit || 30);
      var offset = Number(p.offset || 0) + limit;
      p.offset = String(offset);
      p.timestamp = String(Date.now());
      stateEl.textContent = '加载更多…';
      try {
        var body = await window.API.request(route, p, { method: method });
        if (!el.isConnected) return;
        var res = renderResult(route, body || {});
        var smart = out.querySelector('#fnSmart');
        if (smart && res.html) {
          var wrap = document.createElement('div');
          wrap.innerHTML = res.html;
          if (res.mount) res.mount(wrap);
          mountVideoSlots(wrap);
          smart.insertBefore(wrap, smart.lastElementChild);
          var moreBtn = smart.querySelector('#fnMore');
          if (moreBtn) {
            var total = body && (body.total != null ? body.total : null);
            var canMore = (body && body.more === true) || (total != null && offset + limit < Number(total));
            if (canMore) moreBtn.onclick = function () { moreBtn.disabled = true; runMore(p); };
            else if (moreBtn.parentNode) moreBtn.parentNode.innerHTML = '<span class="hint">已加载完毕</span>';
          }
        }
        stateEl.textContent = '';
      } catch (e) {
        stateEl.textContent = '';
        X.toast(XK.errText(e), 'err');
      }
    }

    var runBtn = el.querySelector('#fnRun');
    runBtn.onclick = function () { run(false); };
    var resetBtn = el.querySelector('#fnReset');
    if (resetBtn) resetBtn.onclick = function () { views.fn(el, { id: encodeURIComponent(route) }); };
    var fillBtn = el.querySelector('#fnFill');
    if (fillBtn) fillBtn.onclick = function () {
      fillBtn.disabled = true;
      var songId = XK.ctxValue('id');
      var uid = XK.ctxValue('uid');
      var filled = 0;
      Array.prototype.forEach.call(panel.querySelectorAll('[data-param]'), function (node) {
        var n = node.getAttribute('data-param');
        if (n === 'id' && songId) { node.value = songId; filled++; }
        else if ((n === 'uid' || n === 'userId' || n === 'targetUid') && uid) { node.value = uid; filled++; }
        else if (n === 'timestamp') { node.value = String(Date.now()); filled++; }
      });
      fillBtn.disabled = false;
      X.toast(filled ? '已自动填入 ' + filled + ' 个参数' : '当前没有可自动填充的上下文', '', 1800);
    };

    // 自动执行一次：文档型 / 无参数接口直接跑；有必填参数的先等用户填写
    if (!params.some(function (p) { return p.required; })) {
      run(false);
    }
  };
})();