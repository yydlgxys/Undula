/* Undula · 会员 / 音乐人 / 签到 / 听歌数据 / 一起听 / 直播 / 粉丝 / 年度报告
 * 把账号成长与社交播放类只读接口接入播放器界面（写操作统一二次确认）。
 *
 * 覆盖接口（method 均为 GET，见 web/js/endpoints.js）：
 * 会员：/vip/info /vip/info/v2 /vip/tasks /vip/growthpoint /vip/growthpoint/details
 *       /vip/growthpoint/get /vip/timemachine
 * 音乐人：/musician/data/overview /musician/play/trend /musician/cloudbean
 *         /musician/cloudbean/obtain /musician/tasks /musician/tasks/new /musician/sign
 *         /creator/authinfo/get
 * 签到：/daily_signin /signin/progress /sign/happy/info
 * 听歌数据：/listen/data/total /listen/data/today/song /listen/data/realtime/report
 *           /listen/data/year/report /listen/data/report /music/first/listen/info
 *           /threshold/detail/get
 * 年度：/summary/annual
 * 一起听：/listentogether/status /listentogether/room/create /listentogether/room/check
 *         /listentogether/accept /listentogether/heatbeat /listentogether/play/command
 *         /listentogether/sync/list/command /listentogether/sync/playlist/get /listentogether/end
 * 直播：/broadcast/channel/list /broadcast/channel/currentinfo /broadcast/channel/collect/list
 *       /broadcast/category/region/get /broadcast/sub
 * 粉丝：/fanscenter/overview/get /fanscenter/basicinfo/age/get /fanscenter/basicinfo/gender/get
 *       /fanscenter/basicinfo/province/get /fanscenter/trend/list
 *
 * 依赖全局：XY / XK / API / Player / Views
 */
(function () {
  'use strict';

  var X = window.XY;
  var XK = window.XK;
  var API = window.API;
  var esc = X.esc;
  var attr = X.attr;
  var views = window.Views = window.Views || {};
  var pages = window.XY_FEATURE_PAGES = window.XY_FEATURE_PAGES || [];

  /* =========================================================
   * 一、基础工具
   * ========================================================= */
  function alive(el) { return !!(el && el.isConnected); }
  function arr(v) { return Array.isArray(v) ? v : []; }
  function obj(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
  function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }
  function has(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function fmtDate(ts) { var n = num(ts); return n > 0 ? X.fmtDate(n) : ''; }
  function dateStr(ts) {
    var d = new Date(num(ts) || Date.now());
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function rel(ts) { try { return X.relTime(num(ts)); } catch (e) { return ''; } }

  /* 请求：统一带 timestamp，绕开浏览器与接口端缓存 */
  function withTs(params) {
    var out = {};
    if (params) {
      Object.keys(params).forEach(function (k) {
        if (params[k] !== undefined && params[k] !== null && params[k] !== '') out[k] = params[k];
      });
    }
    out.timestamp = Date.now();
    return out;
  }
  function GET(path, params) { return XK.get(path, withTs(params)); }
  function POST(path, params) { return XK.post(path, withTs(params)); }
  function tryGet(path, params, fallback) {
    return GET(path, params).catch(function () { return fallback === undefined ? null : fallback; });
  }
  function tryPost(path, params, fallback) {
    return POST(path, params).catch(function () { return fallback === undefined ? null : fallback; });
  }
  function codeOf(body) { return body && typeof body.code === 'number' ? body.code : 200; }
  function msgOf(body) { return (body && (body.message || body.msg)) || ''; }
  function isOk(body) { var c = codeOf(body); return c === 200 || c === 201 || c === 2000; }
  function isLoginCode(c) { return c === 301 || c === 401; }
  function errText(e) { return XK.errText(e); }
  function unwrap(body) {
    if (body == null) return null;
    if (body && typeof body === 'object' && has(body, 'data') && body.data !== null && body.data !== undefined) return body.data;
    return body;
  }

  /* 文本化：接口里字符串 / 数组 / 对象统一转可展示文本 */
  function textOf(v) {
    if (v == null) return '';
    if (typeof v === 'string') return v;
    if (typeof v === 'number' || typeof v === 'boolean') return String(v);
    if (Array.isArray(v)) return v.map(textOf).filter(Boolean).join(' / ');
    if (typeof v === 'object') {
      var keys = ['text', 'content', 'desc', 'description', 'name', 'title', 'msg', 'message'];
      for (var i = 0; i < keys.length; i++) {
        if (typeof v[keys[i]] === 'string' && v[keys[i]]) return v[keys[i]];
      }
      return '';
    }
    return String(v);
  }

  /* 深度查找数值 / 字符串字段（接口层级不稳定时兜底） */
  function pickNum(o, keys) {
    var found = null;
    function walk(node, depth) {
      if (found !== null || !node || typeof node !== 'object' || depth > 3) return;
      for (var i = 0; i < keys.length; i++) {
        var v = node[keys[i]];
        if (typeof v === 'number' && isFinite(v)) { found = v; return; }
        if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v)) { found = Number(v); return; }
      }
      var ks = Object.keys(node);
      for (var j = 0; j < ks.length; j++) {
        if (node[ks[j]] && typeof node[ks[j]] === 'object') walk(node[ks[j]], depth + 1);
      }
    }
    walk(o, 0);
    return found;
  }
  function pickStr(o, keys) {
    var found = null;
    function walk(node, depth) {
      if (found !== null || !node || typeof node !== 'object' || depth > 3) return;
      for (var i = 0; i < keys.length; i++) {
        var v = node[keys[i]];
        if (typeof v === 'string' && v) { found = v; return; }
      }
      var ks = Object.keys(node);
      for (var j = 0; j < ks.length; j++) {
        if (node[ks[j]] && typeof node[ks[j]] === 'object') walk(node[ks[j]], depth + 1);
      }
    }
    walk(o, 0);
    return found;
  }
  function findArray(o, keys) {
    if (Array.isArray(o)) return o;
    if (!o || typeof o !== 'object') return null;
    for (var i = 0; i < keys.length; i++) {
      if (Array.isArray(o[keys[i]])) return o[keys[i]];
    }
    var ks = Object.keys(o);
    for (var j = 0; j < ks.length; j++) {
      if (Array.isArray(o[ks[j]]) && o[ks[j]].length) return o[ks[j]];
    }
    return null;
  }

  /* 字段中文名 */
  var FIELD_LABEL = {
    playCount: '播放量', songCount: '歌曲数', fansCount: '粉丝数', followCount: '关注数',
    collectCount: '收藏数', commentCount: '评论数', shareCount: '分享数', downloadCount: '下载数',
    totalPlay: '累计播放', yesterdayPlay: '昨日播放', yesterdayPlayCount: '昨日播放',
    weekPlayCount: '本周播放', monthPlayCount: '本月播放', growthPoint: '成长值',
    level: '等级', vipLevel: '会员等级', yesterdayPoint: '昨日成长', score: '分数',
    count: '数量', total: '总数', totalCount: '目标', curCount: '当前', newFans: '新增粉丝',
    lostFans: '流失粉丝', totalFans: '粉丝总数', activeCount: '活跃数', userCount: '用户数',
    listenCount: '收听数', listenTime: '收听时长', duration: '时长', totalDuration: '总时长',
    createTime: '创建时间', updateTime: '更新时间', expireTime: '到期时间', startTime: '开始时间',
    endTime: '结束时间', signTime: '签到时间', gender: '性别', age: '年龄', province: '地区',
    regionName: '地区', name: '名称', title: '标题', desc: '描述', cloudBean: '云豆',
    beanCount: '云豆', taskCount: '任务数', finishCount: '完成数', rank: '排名',
    songName: '歌曲', artistName: '歌手', albumName: '专辑', programName: '节目',
    channelName: '电台', roomId: '房间号', inviteCount: '邀请数', fans: '粉丝数',
    point: '积分', exp: '经验', continuousDays: '连续签到', signDays: '签到天数',
    totalDays: '累计签到', time: '时间', date: '日期', value: '数值', num: '数值',
    weekday: '星期', type: '类型', status: '状态', progress: '进度',
    listenSongs: '听歌数量', topSongName: '年度歌曲', topArtistName: '年度歌手', topAlbumName: '年度专辑',
    summary: '总结', happySignCount: '乐签次数', signCount: '签到次数', totalSignDays: '累计签到',
    continuous: '连续签到', streak: '连续签到', signStatus: '签到状态', firstListenTime: '初次收听时间',
    songName: '歌曲', albumName: '专辑', artistNames: '歌手', scoreDuration: '统计周期（天）',
    year: '年份', list: '列表', stages: '阶段', details: '明细', modules: '模块'
  };
  function labelOf(key) {
    if (FIELD_LABEL[key]) return FIELD_LABEL[key];
    var s = String(key || '');
    s = s.replace(/([A-Z])/g, ' $1').replace(/_/g, ' ');
    s = s.replace(/^./, function (c) { return c.toUpperCase(); });
    return s;
  }

  /* 时间 / 时长展示 */
  function durationText(v) {
    var n = num(v);
    if (!n) return '0 分钟';
    var sec = n;
    if (sec > 100000) sec = sec / 1000; // 多数接口返回毫秒
    if (sec >= 3600) return (sec / 3600).toFixed(1).replace(/\.0$/, '') + ' 小时';
    if (sec >= 60) return Math.round(sec / 60) + ' 分钟';
    return Math.round(sec) + ' 秒';
  }
  function msProgress() {
    var a = window.Player && Player.audio;
    return Math.round((a && a.currentTime ? a.currentTime : 0) * 1000);
  }
  function currentSong() {
    try { return window.Player && Player.current ? Player.current() : null; } catch (e) { return null; }
  }
  function isPlaying() {
    try { return !!(window.Player && Player.isPlaying && Player.isPlaying()); } catch (e) { return false; }
  }

  /* =========================================================
   * 二、通用 HTML 片段
   * ========================================================= */
  function pageHead(title, en, desc) { return XK.pageHead(title, en, desc); }
  function loading(text) { return XK.loading(text || '正在拾取…'); }
  function empty(text) { return XK.empty(text); }
  function hint(text) {
    return text ? '<p class="hint" style="line-height:1.9;margin:6px 0">' + esc(text) + '</p>' : '';
  }
  function note(text) {
    return '<div class="run-toolbar"><span class="hint" style="margin:0">' + esc(text) + '</span></div>';
  }
  function statCard(value, label) {
    return '<div class="stat-card"><b>' + esc(value == null || value === '' ? '-' : value) + '</b><span>' + esc(label) + '</span></div>';
  }
  function statGrid(items) {
    return '<div class="stat-grid">' + (items || []).map(function (it) {
      return statCard(it[0], it[1]);
    }).join('') + '</div>';
  }
  function coverBox(url, title, size) {
    size = size || 54;
    var src = url ? X.picUrl(url, size * 2) : '';
    return '<div class="cover" style="width:' + size + 'px;height:' + size + 'px;flex:none">' +
      (src ? '<img src="' + attr(src) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">' : '') +
      '<span class="cover-fallback" style="font-size:' + Math.round(size / 2.8) + 'px">' + esc(X.fallbackChar(title)) + '</span></div>';
  }
  function avatarBox(url, name, size) {
    size = size || 40;
    return '<div class="cover" style="width:' + size + 'px;height:' + size + 'px;flex:none;border-radius:50%">' +
      (url ? '<img src="' + attr(X.picUrl(url, size * 2)) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">' : '') +
      '<span class="cover-fallback" style="font-size:' + Math.round(size / 2.6) + 'px">' + esc(X.fallbackChar(name)) + '</span></div>';
  }
  function progressBar(pct, label) {
    pct = Math.max(0, Math.min(100, num(pct)));
    return '<div style="height:6px;border-radius:3px;background:rgba(128,128,128,.18);overflow:hidden;flex:1;min-width:60px">' +
      '<div style="height:100%;width:' + pct.toFixed(1) + '%;background:linear-gradient(90deg,var(--gold),var(--seal));border-radius:3px"></div></div>' +
      (label ? '<span style="font-size:11px;color:var(--dim);min-width:48px;text-align:right">' + esc(label) + '</span>' : '');
  }
  function tabsBar(items, active, name) {
    return '<div class="tabs" data-tabs="' + attr(name || 'tabs') + '">' + items.map(function (it) {
      return '<button type="button" data-tab="' + attr(it[0]) + '" class="' + (String(it[0]) === String(active) ? 'on' : '') + '">' + esc(it[1]) + '</button>';
    }).join('') + '</div>';
  }
  function bindTabBar(scope, name, cb) {
    if (!scope) return;
    var bar = scope.querySelector('[data-tabs="' + (name || 'tabs') + '"]');
    if (!bar) return;
    bar.addEventListener('click', function (e) {
      var b = e.target.closest('[data-tab]');
      if (!b || b.classList.contains('on')) return;
      Array.prototype.forEach.call(bar.children, function (x) { x.classList.remove('on'); });
      b.classList.add('on');
      cb(b.getAttribute('data-tab'));
    });
  }

  /* 对象 -> 键值列（跳过嵌套对象 / 控制字段） */
  function kvFromObject(o, limit, skip) {
    o = obj(o);
    var lines = [];
    Object.keys(o).forEach(function (k) {
      if (lines.length >= (limit || 16)) return;
      if (skip && skip[k]) return;
      if (k === 'code' || k === 'message' || k === 'msg') return;
      var v = o[k];
      if (v === null || v === undefined || v === '') return;
      if (typeof v === 'object') return;
      lines.push([k, labelOf(k)]);
    });
    return lines.length ? XK.kv(o, lines) : '';
  }

  /* 对象 -> 可读区块（数组交给 smartList，嵌套对象递归一层） */
  function renderObjectBlocks(o, depth, skipKeys) {
    depth = depth || 0;
    if (!o || typeof o !== 'object' || depth > 2) return '';
    var html = '';
    var scalars = [];
    var children = [];
    Object.keys(o).forEach(function (k) {
      if (k === 'code' || k === 'message' || k === 'msg') return;
      if (skipKeys && skipKeys[k]) return;
      var v = o[k];
      if (v === null || v === undefined || v === '') return;
      if (typeof v === 'object') children.push([k, v]);
      else scalars.push([k, labelOf(k)]);
    });
    if (scalars.length) html += XK.kv(o, scalars);
    children.forEach(function (c) {
      var k = c[0], v = c[1];
      if (Array.isArray(v)) {
        if (!v.length) return;
        html += '<div class="row-t" style="margin:14px 0 6px;color:var(--gold-2)">' + esc(labelOf(k)) + '</div>' + smartListHTML(v, '暂无数据');
      } else {
        var sub = renderObjectBlocks(v, depth + 1);
        if (sub) html += '<div class="row-t" style="margin:14px 0 6px;color:var(--gold-2)">' + esc(labelOf(k)) + '</div>' + sub;
      }
    });
    return html;
  }

  /* 单条通用行 */
  function genericRow(x) {
    if (x == null) return '';
    if (typeof x !== 'object') return '<div class="row"><div class="row-main"><div class="row-t">' + esc(String(x)) + '</div></div></div>';
    var title = x.name || x.title || x.songName || x.taskName || x.itemKey || x.label || x.desc || x.description || '条目';
    var sub = x.artist || x.artistName || x.nickname || x.userName || x.description || x.itemValue || x.desc || '';
    sub = textOf(sub);
    if (sub === title) sub = '';
    var val = pickNum(x, ['count', 'value', 'num', 'score', 'point', 'growthPoint', 'cloudBean', 'playCount', 'total', 'curCount']);
    var time = x.time || x.date || x.createTime || x.updateTime || x.signTime;
    return '<div class="row"><div class="row-main"><div class="row-t">' + esc(String(title).slice(0, 80)) + '</div>' +
      (sub ? '<div class="row-s">' + esc(String(sub).slice(0, 120)) + '</div>' : '') + '</div>' +
      (val != null ? '<span class="row-dur">' + esc(X.fmtCount(val)) + '</span>' : '') +
      (time ? '<span class="tag">' + esc(fmtDate(time) || String(time).slice(0, 10)) + '</span>' : '') + '</div>';
  }
  function songLike(s) { return !!(s && (s.ar || s.artists) && (s.al || s.album) && (s.name || s.title)); }
  function smartListHTML(list, emptyText) {
    list = arr(list);
    if (!list.length) return empty(emptyText || '暂无内容');
    var mapped = list.map(function (x) {
      if (x && typeof x === 'object' && (x.song || x.track || x.data)) return x.song || x.track || x.data;
      return x;
    });
    var songCount = mapped.filter(songLike).length;
    if (songCount && songCount >= Math.ceil(mapped.length * 0.6)) {
      return '<div data-smart-songs="1">' + XK.songRows(mapped) + '</div>';
    }
    return '<div class="rows">' + list.slice(0, 60).map(genericRow).join('') + '</div>';
  }
  function bindSmart(root, list) {
    if (!root) return;
    var box = root.querySelector ? root.querySelector('[data-smart-songs]') : null;
    if (!box) return;
    var mapped = arr(list).map(function (x) {
      if (x && typeof x === 'object' && (x.song || x.track || x.data)) return x.song || x.track || x.data;
      return x;
    }).filter(songLike);
    if (mapped.length) XK.bindSongs(box, mapped);
  }

  /* 横向趋势柱状图 */
  function trendChartHTML(data, opts) {
    opts = opts || {};
    var list = findArray(data, ['list', 'data', 'items', 'trend', 'result', 'statistics', 'records']);
    if (!list || !list.length) return '';
    var points = list.slice(-40).map(function (it) {
      if (it == null || typeof it !== 'object') return { label: '', value: num(it) };
      var label = it.date || it.time || it.day || it.ymd || it.name || it.dateTime || '';
      var labelText = (typeof label === 'number' && label > 1000000000) ? fmtDate(label) : String(textOf(label) || '');
      if (labelText.length > 10) labelText = labelText.slice(0, 10);
      var val = pickNum(it, ['count', 'value', 'num', 'fans', 'newFans', 'total', 'playCount', 'play', 'score']);
      return { label: labelText, value: val == null ? 0 : val };
    });
    var sum = 0;
    var max = 1;
    points.forEach(function (p) { sum += p.value; if (p.value > max) max = p.value; });
    var bars = '<div style="display:flex;gap:3px;align-items:flex-end;height:140px;overflow-x:auto;padding:8px 2px 0">' +
      points.map(function (p) {
        var h = Math.max(3, Math.round(p.value / max * 100));
        var short = p.label.length > 5 ? p.label.slice(-5) : p.label;
        return '<div title="' + attr(p.label + '：' + p.value) + '" style="flex:1 1 8px;min-width:8px;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;height:100%;gap:4px">' +
          '<div style="width:100%;max-width:14px;height:' + h + '%;background:linear-gradient(180deg,var(--gold),rgba(var(--gold-rgb),.25));border-radius:2px 2px 0 0"></div>' +
          '<span style="font-size:9px;color:var(--dim);white-space:nowrap">' + esc(short) + '</span></div>';
      }).join('') + '</div>';
    return statGrid([
      [points.length, opts.daysLabel || '统计天数'],
      [X.fmtCount(sum), opts.sumLabel || '期间合计'],
      [X.fmtCount(max), opts.maxLabel || '单日峰值']
    ]) + bars;
  }

  /* 分布数据 -> 进度条列表 */
  function distributionRows(data) {
    var list = null;
    if (Array.isArray(data)) list = data;
    else if (data && typeof data === 'object') {
      var keys = ['list', 'data', 'items', 'result', 'ageList', 'genderList', 'provinceList', 'statistics', 'distribute', 'distribution'];
      for (var i = 0; i < keys.length; i++) {
        if (Array.isArray(data[keys[i]])) { list = data[keys[i]]; break; }
      }
      if (!list) {
        var mapItems = [];
        Object.keys(data).forEach(function (k) {
          if (typeof data[k] === 'number') mapItems.push({ name: k, count: data[k] });
        });
        if (mapItems.length) list = mapItems;
      }
    }
    if (!list || !list.length) return '';
    var total = 0;
    var rows = list.slice(0, 24).map(function (it) {
      var label = it && (it.name || it.title || it.age || it.gender || it.province || it.range || it.key || it.desc || it.label);
      var val = pickNum(it, ['count', 'value', 'num', 'total', 'userCount', 'fans', 'percent', 'rate']);
      label = String(textOf(label) || '未知');
      if (label === '1') label = '男';
      else if (label === '2') label = '女';
      else if (label === '0') label = '未知';
      val = val == null ? 0 : val;
      total += val;
      return { label: label, value: val };
    });
    return '<div class="kv">' + rows.map(function (r) {
      var pct = total ? (r.value / total * 100) : 0;
      return '<div class="kv-line"><span class="kv-k">' + esc(r.label) + '</span>' +
        '<span class="kv-v" style="flex:1;display:flex;align-items:center;gap:10px">' +
        progressBar(pct, X.fmtCount(r.value) + ' 人') +
        '<span style="font-size:11px;color:var(--dim);min-width:40px;text-align:right">' + pct.toFixed(1) + '%</span></span></div>';
    }).join('') + '</div>';
  }
  function distributionHTML(body, emptyText) {
    if (!body) return empty(emptyText);
    var c = codeOf(body);
    if (isLoginCode(c)) return empty('需要登录后查看' + (emptyText || ''));
    if (c === 302) return empty('接口暂未返回数据（code 302）');
    if (!isOk(body)) return empty(msgOf(body) || emptyText);
    return distributionRows(unwrap(body)) || empty(emptyText);
  }

  /* 统计概况：指定字段优先，找不到时把对象里的数字字段兜底成统计卡 */
  var STAT_KEYS = [
    ['playCount', '播放量'], ['songCount', '作品数'], ['fansCount', '粉丝数'],
    ['collectCount', '收藏数'], ['commentCount', '评论数'], ['shareCount', '分享数'],
    ['downloadCount', '下载数'], ['totalPlay', '累计播放'], ['yesterdayPlayCount', '昨日播放'],
    ['weekPlayCount', '本周播放'], ['monthPlayCount', '本月播放'], ['newFans', '新增粉丝'],
    ['lostFans', '流失粉丝'], ['followCount', '关注数']
  ];
  function overviewStats(o, fallbackDepth) {
    var out = [];
    STAT_KEYS.forEach(function (it) {
      var v = pickNum(o, [it[0]]);
      if (v != null) out.push([X.fmtCount(v), it[1]]);
    });
    if (!out.length && fallbackDepth !== false) {
      var seen = 0;
      (function walk(node, depth) {
        if (!node || typeof node !== 'object' || depth > 2 || seen >= 8) return;
        Object.keys(node).forEach(function (k) {
          if (seen >= 8) return;
          var v = node[k];
          if (typeof v === 'number' && isFinite(v) && !/id$|time$|^code$/i.test(k)) {
            out.push([X.fmtCount(v), labelOf(k)]);
            seen++;
          } else if (v && typeof v === 'object') {
            walk(v, depth + 1);
          }
        });
      })(o, 0);
    }
    return out;
  }

  /* 登录失效统一提示 */
  function loginTip(el, text) {
    if (!alive(el)) return;
    var box = el.querySelector('[data-login-tip]');
    if (box) box.innerHTML = XK.needLogin(text || '登录状态已失效，请重新登录');
  }

  /* =========================================================
   * 三、会员中心 /member
   * ========================================================= */
  function claimIdsOf(it) {
    var v = it && it.unGetIds;
    if (Array.isArray(v) && v.length) return v.join(',');
    if (typeof v === 'string' && v) return v;
    if (typeof v === 'number' && v) return String(v);
    if (v && typeof v === 'object') {
      var parts = [];
      Object.keys(v).forEach(function (k) { if (v[k] != null && v[k] !== '') parts.push(String(v[k])); });
      if (parts.length) return parts.join(',');
    }
    return '';
  }
  function vipCardHTML(title, item) {
    var o = obj(item);
    var code = num(o.vipCode);
    var exp = num(o.expireTime);
    var active = code > 0 && (!exp || exp > Date.now());
    var state = code <= 0 ? '未开通' : (active ? '生效中' : '已过期');
    return '<div class="stat-card">' +
      (o.iconUrl ? '<img src="' + attr(X.picUrl(o.iconUrl, 96)) + '" alt="" style="width:34px;height:34px;object-fit:contain;margin-bottom:8px" loading="lazy" referrerpolicy="no-referrer">' : '') +
      '<b>' + esc(title) + '</b><span>' + esc('Lv.' + (num(o.vipLevel) || 0) + ' · ' + state) + '</span>' +
      (exp ? '<span style="display:block;margin-top:6px;font-size:11px;color:var(--dim)">' +
        esc(active ? '有效期至 ' + fmtDate(exp) : '已于 ' + fmtDate(exp) + ' 到期') + '</span>' : '') +
      '</div>';
  }
  function vipTaskStatus(code) {
    var c = num(code);
    if (c >= 100) return '已领取';
    if (c >= 20) return '已完成';
    if (c > 0) return '进行中';
    return '未完成';
  }
  function vipTasksHTML(groups) {
    groups = arr(groups);
    if (!groups.length) return empty('暂无会员任务');
    return groups.map(function (g) {
      var items = arr(g && (g.taskItems || g.tasks || g.list));
      var title = (g && (g.seqName || g.name || g.title)) || '会员任务';
      var rows = items.map(function (it) {
        var ids = claimIdsOf(it);
        var name = it.action || it.name || it.title || it.taskName || '会员任务';
        var reward = num(it.growthPoint || it.point);
        var canClaim = !!ids && it.needReceive !== false;
        return '<div class="row">' + coverBox(it.iconUrl, name, 40) +
          '<div class="row-main"><div class="row-t">' + esc(name) + '</div>' +
          '<div class="row-s">' + esc(it.description || it.desc || (reward ? '成长值 +' + reward : '会员成长任务')) + '</div></div>' +
          (reward ? '<span class="row-dur" style="color:var(--gold-2)">+' + reward + '</span>' : '') +
          (canClaim
            ? '<button class="btn small solid" data-claim="' + attr(ids) + '" data-name="' + attr(name) + '">领取</button>'
            : '<span class="tag">' + esc(vipTaskStatus(it.status)) + '</span>') +
          '</div>';
      }).join('');
      return '<div style="margin-bottom:14px"><div class="row-t" style="margin:6px 0 8px;color:var(--gold-2)">' + esc(title) + '</div>' +
        (items.length ? '<div class="rows">' + rows + '</div>' : empty('该组暂无任务')) + '</div>';
    }).join('');
  }
  function growthDetailHTML(list) {
    list = arr(list);
    if (!list.length) return empty('暂无成长值领取记录');
    return '<div class="rows">' + list.slice(0, 50).map(function (it) {
      var name = it.name || it.title || it.taskName || it.desc || it.description || it.action || '成长值记录';
      var score = pickNum(it, ['score', 'growthPoint', 'point', 'value', 'points', 'change']);
      var time = it.time || it.createTime || it.updateTime || it.date;
      var positive = score == null || score >= 0;
      return '<div class="row"><div class="row-main"><div class="row-t">' + esc(String(name).slice(0, 80)) + '</div>' +
        (time ? '<div class="row-s">' + esc(fmtDate(time) || String(time).slice(0, 19)) + '</div>' : '') + '</div>' +
        (score != null ? '<span class="row-dur" style="color:' + (positive ? 'var(--gold-2)' : 'var(--seal)') + '">' +
          (positive ? '+' : '') + score + '</span>' : '') +
        '</div>';
    }).join('') + '</div>';
  }
  function timemachineHTML(m) {
    var o = obj(m);
    var info = [];
    if (num(o.notVipLimitNum)) info.push('非会员可查看最近 ' + num(o.notVipLimitNum) + ' 条记录');
    if (o.showcashier) info.push('开通黑胶 VIP 可解锁完整时光机');
    if (num(o.recordTime)) info.push('记录时间 ' + fmtDate(o.recordTime));
    var extra = info.length ? hint(info.join('；')) : '';
    var d = o.detail;
    if (d == null) return empty('暂无可展示的时光机数据') + extra;
    if (Array.isArray(d)) {
      return '<div data-tm-list="1">' + smartListHTML(d, '暂无时光机记录') + '</div>' + extra;
    }
    if (typeof d === 'object') return (renderObjectBlocks(d) || empty('暂无时光机数据')) + extra;
    return '<div class="stat-grid">' + statCard(String(d), '时光机') + '</div>' + extra;
  }

  views.member = async function (el) {
    if (XK.withLogin(el, '会员中心展示黑胶会员、成长值与会员任务，请先登录后查看')) return;
    el.innerHTML = pageHead('会员中心', 'MEMBERSHIP', '黑胶会员状态、成长值与会员任务、成长值明细与黑胶时光机。') + loading('正在核对会员信息…');
    var res = await Promise.all([
      tryGet('/vip/info', {}),
      tryGet('/vip/info/v2', {}),
      tryGet('/vip/growthpoint', {}),
      tryGet('/vip/tasks', {}),
      tryGet('/vip/growthpoint/details', { limit: 30, offset: 0 }),
      tryGet('/vip/timemachine', { limit: 40 })
    ]);
    if (!alive(el)) return;
    var infoBody = res[0] || {};
    if (isLoginCode(codeOf(infoBody))) {
      el.innerHTML = pageHead('会员中心', 'MEMBERSHIP') + XK.needLogin('登录状态已失效，请重新登录后查看会员信息');
      return;
    }
    var info = unwrap(infoBody) || {};
    var info2 = unwrap(res[1]) || {};
    var growth = unwrap(res[2]) || {};
    var tasksData = unwrap(res[3]) || {};
    var details = unwrap(res[4]) || {};
    var machine = unwrap(res[5]) || {};
    var assoc = obj(info.associator);
    var musicPkg = obj(info.musicPackage);
    var redplus = obj(info.redplus);
    var userLevel = obj(growth.userLevel);
    var levelCard = obj(growth.levelCard);
    var taskGroups = arr(tasksData.taskList);
    var claimCount = 0;
    taskGroups.forEach(function (g) {
      arr(g.taskItems).forEach(function (it) { if (claimIdsOf(it)) claimCount++; });
    });
    var stateHTML = '<div class="stat-grid">' +
      vipCardHTML('黑胶 VIP', assoc) +
      vipCardHTML('音乐包', musicPkg) +
      vipCardHTML('黑胶 PLUS', redplus) +
      '</div>';
    var growthHTML = statGrid([
      [userLevel.level != null ? 'Lv.' + userLevel.level : '-', '会员等级'],
      [userLevel.growthPoint != null ? userLevel.growthPoint : '-', '当前成长值'],
      [userLevel.yesterdayPoint != null ? userLevel.yesterdayPoint : '-', '昨日成长'],
      [levelCard.levelName || userLevel.levelName || '-', '等级称号'],
      [claimCount, '可领取奖励'],
      [details.maxTaskScore != null ? details.maxTaskScore : '-', '本期成长上限']
    ]) +
      (levelCard.privilegeName || levelCard.privilegeSubTitle ? hint((levelCard.privilegeName || '') + ' · ' + (levelCard.privilegeSubTitle || '')) : '') +
      (info2.userId || info2.now ? '<div class="kv">' +
        (info2.userId ? '<div class="kv-line"><span class="kv-k">用户 ID</span><span class="kv-v">' + esc(info2.userId) + '</span></div>' : '') +
        (info2.now ? '<div class="kv-line"><span class="kv-k">服务器时间</span><span class="kv-v">' + esc(X.fmtDate(info2.now)) + '</span></div>' : '') +
        '</div>' : '');
    var detailList = arr(details.details);
    var detailHTML = growthDetailHTML(detailList) +
      (details.hasMore ? note('还有更多成长值记录，可通过接口分页查看') : '');
    var tmHTML = timemachineHTML(machine);
    el.innerHTML = pageHead('会员中心', 'MEMBERSHIP', '黑胶会员状态、成长值与会员任务、成长值明细与黑胶时光机。') +
      XK.sec('会员状态', 'MEMBERSHIP STATUS', stateHTML) +
      XK.sec('成长值', 'GROWTH', growthHTML) +
      XK.sec('会员任务', 'TASKS', vipTasksHTML(taskGroups)) +
      XK.sec('成长值明细', 'GROWTH RECORDS', detailHTML) +
      XK.sec('黑胶时光机', 'TIME MACHINE', tmHTML);
    /* 领取成长值 */
    el.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-claim]');
      if (!btn) return;
      var ids = btn.getAttribute('data-claim');
      var name = btn.getAttribute('data-name') || '会员任务';
      if (!ids) { X.toast('暂无可领取的成长值', 'err'); return; }
      XK.ask('领取成长值', '确定为「' + esc(name) + '」领取成长值奖励吗？', '领取').then(function (ok) {
        if (!ok) return;
        btn.disabled = true;
        GET('/vip/growthpoint/get', { ids: ids }).then(function (body) {
          if (!alive(el)) return;
          if (!isOk(body)) { btn.disabled = false; X.toast(msgOf(body) || '领取失败', 'err'); return; }
          X.toast('成长值领取成功');
          if (window.XY.rerender) window.XY.rerender();
        }).catch(function (e2) {
          if (alive(el)) btn.disabled = false;
          X.toast(errText(e2), 'err');
        });
      });
    });
  };

  /* =========================================================
   * 四、音乐人中心 /musicman
   * ========================================================= */
  function musicianBlocked(body) {
    if (!body) return false;
    var c = codeOf(body);
    if (c === 10000 || c === 600) return true;
    return /不是音乐人|不是音乐人|用户不是音乐人|需要音乐人/.test(msgOf(body));
  }
  function musicianTaskStatus(code) {
    var c = num(code);
    if (c >= 100) return '已领取';
    if (c >= 20) return '可领取';
    if (c >= 10) return '进行中';
    return '未开始';
  }
  function musicianTaskRow(it) {
    var name = it.taskName || it.name || it.title || it.action || it.desc || '音乐人任务';
    var desc = it.description || it.rule || it.remark || it.taskDesc || '';
    var bean = pickNum(it, ['cloudBean', 'bean', 'reward', 'beanCount', 'score']);
    var status = it.status != null ? it.status : it.taskStatus;
    var canClaim = num(status) === 20 || it.canObtain === true || it.obtainable === true;
    var id = it.userMissionId != null ? it.userMissionId : (it.id != null ? it.id : it.missionId);
    var period = it.period != null ? it.period : '';
    return '<div class="row"><div class="row-main"><div class="row-t">' + esc(String(name).slice(0, 80)) + '</div>' +
      (desc ? '<div class="row-s">' + esc(String(desc).slice(0, 140)) + '</div>' : '') + '</div>' +
      (bean != null ? '<span class="row-dur" style="color:var(--gold-2)">' + esc(bean) + ' 云豆</span>' : '') +
      (canClaim && id != null
        ? '<button class="btn small solid" data-obtain="' + attr(id) + '" data-period="' + attr(period) + '" data-name="' + attr(name) + '">领取云豆</button>'
        : '<span class="tag">' + esc(musicianTaskStatus(status)) + '</span>') +
      '</div>';
  }
  function musicianTasksHTML(data) {
    var list = arr(data);
    if (!list.length) {
      list = arr(findArray(data, ['list', 'tasks', 'taskList', 'items', 'stages']));
    }
    if (!list.length) return empty('暂无音乐人任务');
    return '<div class="rows">' + list.map(function (it) {
      if (it && Array.isArray(it.taskItems)) return it.taskItems.map(musicianTaskRow).join('');
      if (it && Array.isArray(it.tasks)) return it.tasks.map(musicianTaskRow).join('');
      return musicianTaskRow(it);
    }).join('') + '</div>';
  }
  function musicianTrendHTML(data) {
    return trendChartHTML(data, { daysLabel: '统计天数', sumLabel: '期间播放', maxLabel: '单日最高' }) ||
      empty('暂无播放趋势数据（需要音乐人账号）');
  }

  views.musicman = async function (el) {
    if (XK.withLogin(el, '音乐人中心需要登录音乐人账号后查看')) return;
    el.innerHTML = pageHead('音乐人中心', 'MUSICIAN', '音乐人数据概况、播放趋势、云豆任务与创作者认证。') + loading('正在读取音乐人数据…');
    var end = dateStr(Date.now());
    var start = dateStr(Date.now() - 29 * 86400000);
    var res = await Promise.all([
      tryGet('/creator/authinfo/get', {}),
      tryGet('/musician/data/overview', {}),
      tryGet('/musician/play/trend', { startTime: start, endTime: end }),
      tryGet('/musician/cloudbean', {}),
      tryGet('/musician/tasks', {}),
      tryGet('/musician/tasks/new', {})
    ]);
    if (!alive(el)) return;
    var creatorBody = res[0] || {};
    var ovBody = res[1] || {};
    if (isLoginCode(codeOf(ovBody)) || isLoginCode(codeOf(res[4]))) {
      el.innerHTML = pageHead('音乐人中心', 'MUSICIAN') + XK.needLogin('登录状态已失效，请重新登录音乐人账号');
      return;
    }
    var blocked = musicianBlocked(ovBody) || musicianBlocked(res[2]) || musicianBlocked(res[3]) || musicianBlocked(res[4]);
    var ov = unwrap(ovBody) || {};
    var trend = unwrap(res[2]) || {};
    var bean = unwrap(res[3]) || {};
    var oldTasks = unwrap(res[4]) || {};
    var newTasks = unwrap(res[5]) || {};
    var creator = unwrap(creatorBody);
    var stats = overviewStats(ov);
    var overviewHTML = blocked
      ? empty('当前账号不是音乐人，无法读取数据概况。若已入驻音乐人，请确认登录的是音乐人账号。')
      : (stats.length ? statGrid(stats) : (renderObjectBlocks(ov) || empty('暂无数据概况')));
    var beanValue = pickNum(bean, ['cloudBean', 'bean', 'beanCount', 'count', 'total', 'num']);
    var beanHTML = statGrid([
      [beanValue != null ? beanValue : '-', '当前云豆'],
      [musicianBlocked(res[4]) ? '不可用' : arr(findArray(oldTasks, ['list', 'tasks', 'taskList'])).length, '旧版任务'],
      [musicianBlocked(res[5]) ? '不可用' : arr(findArray(newTasks, ['list', 'tasks', 'taskList', 'stages'])).length, '新版任务']
    ]) + (typeof bean === 'object' ? kvFromObject(bean, 10) : '') +
      '<div class="mini-actions" style="margin-top:10px"><button class="btn small solid" id="mmSign">音乐人签到</button>' +
      '<span class="hint" style="margin:0">签到可完成「登录音乐人中心」任务，再到任务列表领取云豆</span></div>';
    var creatorHTML;
    if (creator && typeof creator === 'object' && Object.keys(creator).filter(function (k) {
      return k !== 'code' && k !== 'msg' && k !== 'message' && creator[k] != null && creator[k] !== '';
    }).length) {
      creatorHTML = renderObjectBlocks(creator);
    } else {
      creatorHTML = empty('未获取到创作者认证信息（普通账号无此数据）');
    }
    el.innerHTML = pageHead('音乐人中心', 'MUSICIAN', '音乐人数据概况、播放趋势、云豆任务与创作者认证。') +
      (blocked ? note('当前账号未通过音乐人校验，部分数据不可用；仍是音乐人可尝试重新登录。') : '') +
      XK.sec('数据概况', 'OVERVIEW', overviewHTML) +
      XK.sec('播放趋势', 'PLAY TREND', musicianTrendHTML(trend)) +
      XK.sec('云豆', 'CLOUD BEAN', beanHTML) +
      XK.sec('音乐人任务', 'TASKS',
        tabsBar([['old', '旧版任务'], ['new', '新版任务']], 'old', 'mmTasks') +
        '<div id="mmTaskBody" style="margin-top:10px">' + musicianTasksHTML(findArray(oldTasks, ['list', 'tasks', 'taskList']) || oldTasks) + '</div>') +
      XK.sec('创作者认证', 'CREATOR', creatorHTML);

    function paintTasks(tab) {
      var box = el.querySelector('#mmTaskBody');
      if (!box) return;
      var src = tab === 'new' ? newTasks : oldTasks;
      var body = tab === 'new' ? res[5] : res[4];
      if (musicianBlocked(body)) { box.innerHTML = empty('任务数据需要音乐人账号'); return; }
      box.innerHTML = musicianTasksHTML(findArray(src, ['list', 'tasks', 'taskList', 'items', 'stages']) || src);
    }
    bindTabBar(el, 'mmTasks', paintTasks);
    var signBtn = el.querySelector('#mmSign');
    if (signBtn) {
      signBtn.addEventListener('click', function () {
        XK.ask('音乐人签到', '确定执行音乐人签到吗？签到后可到任务列表领取云豆奖励。', '签到').then(function (ok) {
          if (!ok) return;
          signBtn.disabled = true;
          GET('/musician/sign', {}).then(function (body) {
            if (!alive(el)) return;
            signBtn.disabled = false;
            if (!isOk(body)) { X.toast(msgOf(body) || '音乐人签到失败', 'err'); return; }
            X.toast('音乐人签到成功');
            if (window.XY.rerender) window.XY.rerender();
          }).catch(function (e2) {
            if (alive(el)) signBtn.disabled = false;
            X.toast(errText(e2), 'err');
          });
        });
      });
    }
    el.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-obtain]');
      if (!btn) return;
      var id = btn.getAttribute('data-obtain');
      var period = btn.getAttribute('data-period');
      var name = btn.getAttribute('data-name') || '音乐人任务';
      XK.ask('领取云豆', '确定为「' + esc(name) + '」领取云豆奖励吗？', '领取').then(function (ok) {
        if (!ok) return;
        btn.disabled = true;
        GET('/musician/cloudbean/obtain', { id: id, period: period }).then(function (body) {
          if (!alive(el)) return;
          if (!isOk(body)) { btn.disabled = false; X.toast(msgOf(body) || '领取失败', 'err'); return; }
          X.toast('云豆领取成功');
          if (window.XY.rerender) window.XY.rerender();
        }).catch(function (e2) {
          if (alive(el)) btn.disabled = false;
          X.toast(errText(e2), 'err');
        });
      });
    });
  };



  /* =========================================================
   * 五、每日签到 /signin
   * ========================================================= */
  function signDaysHTML(p) {
    var list = findArray(p, ['progress', 'list', 'days', 'records', 'signList', 'signDays', 'recent', 'calendar', 'signinList']);
    if (!list || !list.length) return '';
    return '<div style="display:flex;gap:8px;flex-wrap:wrap;margin:14px 0 4px">' + list.slice(0, 35).map(function (d, i) {
      if (d == null) return '';
      var it = typeof d === 'object' ? d : { signed: !!d };
      var signed = !!(it.signed || it.status === 1 || it.sign === true || it.done || it.finished || it.signStatus === 1 || it.code === 200);
      var label = it.day || it.date || it.name || it.title || (i + 1);
      var text = String(textOf(label) || (i + 1));
      if (text.length > 6) text = text.slice(-2);
      return '<div style="width:46px;height:54px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;border:1px solid ' +
        (signed ? 'var(--gold)' : 'var(--line)') + ';border-radius:9px;background:' + (signed ? 'rgba(var(--gold-rgb),.12)' : 'transparent') + '">' +
        '<span style="font-size:13px;color:' + (signed ? 'var(--gold-2)' : 'var(--ink-2)') + '">' + esc(text) + '</span>' +
        '<span style="font-size:10px;color:var(--dim)">' + (signed ? '已签' : '未签') + '</span></div>';
    }).join('') + '</div>';
  }
  function signProgressHTML(body) {
    if (!body) return empty('签到进度加载失败');
    var c = codeOf(body);
    if (isLoginCode(c)) return empty('签到进度需要登录后查看');
    if (c === 302) return empty('签到进度暂不可用（' + (msgOf(body) || '系统错误') + '）');
    if (!isOk(body)) return empty(msgOf(body) || '签到进度暂不可用');
    var p = unwrap(body) || {};
    var continuous = pickNum(p, ['continuousDays', 'continuous', 'streak', 'continueDay', 'signDays', 'continuousSignDays']);
    var total = pickNum(p, ['totalDays', 'totalSignDays', 'signCount', 'total', 'count']);
    var signed = p.todaySign || p.signedToday || p.isSign || p.todaySigned || p.signStatus === 1;
    var stats = statGrid([
      [continuous != null ? continuous : '-', '连续签到（天）'],
      [total != null ? X.fmtCount(total) : '-', '累计签到（天）'],
      [signed ? '已签到' : '未签到', '今日状态']
    ]);
    var skip = {
      continuousDays: 1, continuous: 1, streak: 1, continueDay: 1, signDays: 1, continuousSignDays: 1,
      totalDays: 1, totalSignDays: 1, signCount: 1, total: 1, count: 1, todaySign: 1, signedToday: 1,
      isSign: 1, todaySigned: 1, signStatus: 1, moduleId: 1, progress: 1, list: 1, days: 1, records: 1,
      signList: 1, signinList: 1, calendar: 1, recent: 1
    };
    return stats + signDaysHTML(p) + kvFromObject(p, 8, skip);
  }
  function happyInfoHTML(body) {
    if (!body) return empty('乐签信息加载失败');
    var c = codeOf(body);
    if (isLoginCode(c)) return empty('乐签信息需要登录后查看');
    if (c === 302) return empty('乐签信息暂不可用（' + (msgOf(body) || '系统错误') + '）');
    if (!isOk(body)) return empty(msgOf(body) || '乐签信息暂不可用');
    var d = unwrap(body);
    if (d == null) return empty('暂无乐签信息');
    if (Array.isArray(d)) return smartListHTML(d, '暂无乐签信息');
    if (typeof d === 'object') {
      return renderObjectBlocks(d) || empty('暂无乐签信息');
    }
    return statGrid([[String(d), '乐签信息']]);
  }

  views.signin = async function (el) {
    if (XK.withLogin(el, '每日签到需要登录后执行，签到可累积经验与连续签到天数')) return;
    el.innerHTML = pageHead('每日签到', 'CHECK IN', '查看连续签到进度与乐签信息，选择安卓端或网页端签到；签到前会二次确认。') + loading('正在读取签到进度…');
    var res = await Promise.all([
      tryGet('/signin/progress', {}),
      tryGet('/sign/happy/info', {})
    ]);
    if (!alive(el)) return;
    var pBody = res[0] || {};
    if (isLoginCode(codeOf(pBody))) {
      el.innerHTML = pageHead('每日签到', 'CHECK IN') + XK.needLogin('登录状态已失效，请重新登录后签到');
      return;
    }
    var session = API.getSession ? (API.getSession() || {}) : {};
    var profile = obj(session.profile);
    var hello = profile.nickname ? '当前账号：' + profile.nickname : '当前账号已登录';
    el.innerHTML = pageHead('每日签到', 'CHECK IN', '查看连续签到进度与乐签信息，选择安卓端或网页端签到；签到前会二次确认。') +
      note(hello + '。安卓端签到可获得 3 点经验，网页端签到可获得 2 点经验。') +
      '<div class="run-toolbar" style="margin-bottom:14px">' +
      '<button class="btn small solid" data-sign="0">安卓端签到（+3 经验）</button>' +
      '<button class="btn small" data-sign="1">网页端签到（+2 经验）</button>' +
      '<span class="hint" style="margin-left:auto">同一天重复签到会被网易云拒绝</span></div>' +
      XK.sec('签到进度', 'PROGRESS', signProgressHTML(pBody)) +
      XK.sec('乐签信息', 'HAPPY SIGN', happyInfoHTML(res[1]));

    Array.prototype.forEach.call(el.querySelectorAll('[data-sign]'), function (btn) {
      btn.addEventListener('click', function () {
        var type = btn.getAttribute('data-sign');
        var label = type === '1' ? '网页端签到（+2 经验）' : '安卓端签到（+3 经验）';
        XK.ask('每日签到', '确定执行「' + label + '」吗？同一天重复签到会被网易云拒绝。', '签到').then(function (ok) {
          if (!ok) return;
          btn.disabled = true;
          GET('/daily_signin', { type: type }).then(function (body) {
            if (!alive(el)) return;
            btn.disabled = false;
            var part = type === '1' ? (body && body.web) : (body && body.android);
            var code = part && typeof part.code === 'number' ? part.code : codeOf(body);
            var point = part && part.point;
            if (code === 200) {
              X.toast('签到成功' + (point ? '，获得 ' + point + ' 点经验' : ''));
              if (window.XY.rerender) window.XY.rerender();
            } else if (code === -2) {
              X.toast('今天已经签到过了', '', 2200);
            } else {
              X.toast((part && (part.msg || part.message)) || msgOf(body) || '签到失败', 'err');
            }
          }).catch(function (e2) {
            if (alive(el)) btn.disabled = false;
            X.toast(errText(e2), 'err');
          });
        });
      });
    });
  };

  /* =========================================================
   * 六、听歌数据 /listen-stats
   * ========================================================= */
  function firstDuration(o) {
    var v = pickNum(o, ['totalDuration', 'duration', 'listenTime', 'totalTime', 'seconds', 'total', 'playDuration']);
    return v == null ? 0 : v;
  }
  function reportHTML(body, label) {
    if (!body) return empty('收听报告加载失败');
    var c = codeOf(body);
    if (isLoginCode(c)) return empty('需要登录后查看' + (label || '') + '报告');
    if (c === 302) return empty('暂无可用的' + (label || '') + '报告（上游返回系统错误）');
    if (!isOk(body)) return empty(msgOf(body) || ('暂无' + (label || '') + '报告'));
    var d = unwrap(body);
    if (d == null || (typeof d === 'object' && !Array.isArray(d) && !Object.keys(d).length)) return empty('该周期暂无' + (label || '') + '报告数据');
    var html = renderObjectBlocks(d);
    return html || empty('该周期暂无' + (label || '') + '报告数据');
  }
  function thresholdHTML(data) {
    var groups = Array.isArray(data) ? data : arr(findArray(data, ['list', 'items', 'detail', 'data']));
    if (!groups.length) return empty('暂无达人达标信息');
    var typeName = { 1: '视频笔记达人', 2: '歌单达人', 3: '声音达人', 4: '创作达人', 5: '图文笔记达人' };
    return groups.map(function (g) {
      var items = arr(g && g.items);
      var title = typeName[num(g && g.userType)] || ('达人类型 ' + (num(g && g.userType) || '-'));
      var head = '<div class="row-t" style="margin:6px 0 8px;color:var(--gold-2)">' + esc(title) +
        (g && g.status ? '<span class="tag" style="margin-left:8px">已达标</span>' : '') + '</div>';
      if (!items.length) return '<div style="margin-bottom:14px">' + head + empty('该类型暂无达标项') + '</div>';
      return '<div style="margin-bottom:14px">' + head + '<div class="rows">' + items.map(function (it) {
        var cur = num(it && it.curCount);
        var total = num(it && it.totalCount);
        var pct = total ? Math.min(100, cur / total * 100) : 0;
        return '<div class="row"><div class="row-main"><div class="row-t">' + esc((it && it.itemKey) || '达标项') + '</div>' +
          '<div class="row-s">' + esc((it && it.itemValue) || ('当前 ' + cur + ' / ' + total)) + '</div>' +
          '<div style="display:flex;align-items:center;gap:8px;margin-top:6px">' + progressBar(pct) + '</div></div>' +
          '<span class="tag">' + esc((it && it.status) ? '已达标' : cur + ' / ' + total) + '</span></div>';
      }).join('') + '</div></div>';
    }).join('');
  }
  function todaySongsHTML(data) {
    var list = findArray(data, ['songs', 'list', 'songList', 'data', 'records', 'tracks']);
    if (!list || !list.length) return empty('今天还没有听歌记录');
    var mapped = list.map(function (x) {
      return x && typeof x === 'object' && (x.song || x.data || x.track) ? (x.song || x.data || x.track) : x;
    });
    return '<div data-ls-today="1">' + XK.songRows(mapped) + '</div>';
  }

  function endOfYear(year) {
    var y = num(year) || new Date().getFullYear();
    return new Date(y, 11, 31, 23, 59, 59).getTime();
  }
  function endOfMonth() {
    var d = new Date();
    return new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59).getTime();
  }

  views['listen-stats'] = async function (el) {
    if (XK.withLogin(el, '听歌数据记录在账号中，登录后查看累计时长、今日收听与年度报告')) return;
    el.innerHTML = pageHead('听歌数据', 'LISTEN DATA', '累计 / 本周 / 本月 / 年度收听时长、今日收听、周期报告、回忆坐标与达人阈值。') + loading('正在统计听歌数据…');
    var nowYear = new Date().getFullYear();
    var years = [];
    for (var yi = 0; yi < 6; yi++) years.push(String(nowYear - 1 - yi));
    var state = { reportTab: 'week', year: years[0] };
    var current = currentSong();
    var res = await Promise.all([
      tryGet('/listen/data/total', {}),
      tryGet('/listen/data/today/song', {}),
      tryGet('/listen/data/realtime/report', { type: 'week' }),
      tryGet('/listen/data/realtime/report', { type: 'month' }),
      tryGet('/listen/data/year/report', {}),
      tryGet('/threshold/detail/get', {}),
      current && current.id ? tryGet('/music/first/listen/info', { id: current.id }) : null
    ]);
    if (!alive(el)) return;
    var totalBody = res[0] || {};
    if (isLoginCode(codeOf(totalBody))) {
      el.innerHTML = pageHead('听歌数据', 'LISTEN DATA') + XK.needLogin('登录状态已失效，请重新登录后查看听歌数据');
      return;
    }
    var totalD = unwrap(totalBody) || {};
    var todayD = unwrap(res[1]) || {};
    var weekD = unwrap(res[2]) || {};
    var monthD = unwrap(res[3]) || {};
    var yearD = unwrap(res[4]) || {};
    var thresholdD = unwrap(res[5]) || {};
    var blockedAll = codeOf(totalBody) === 302 || codeOf(res[1]) === 302;
    var todayList = findArray(todayD, ['songs', 'list', 'songList', 'data', 'records', 'tracks']);
    var todayCount = todayList ? todayList.length : (pickNum(todayD, ['songCount', 'count', 'total']) || 0);
    var thresholdGroups = Array.isArray(thresholdD) ? thresholdD : arr(findArray(thresholdD, ['list', 'items', 'detail', 'data']));
    var creatorLevel = 0;
    thresholdGroups.forEach(function (g) { var l = num(g && g.level); if (l > creatorLevel) creatorLevel = l; });
    var statsHTML = statGrid([
      [durationText(firstDuration(totalD)), '累计收听'],
      [durationText(firstDuration(weekD)), '本周收听'],
      [durationText(firstDuration(monthD)), '本月收听'],
      [durationText(firstDuration(yearD)), '最近年度'],
      [todayCount, '今日歌曲'],
      [creatorLevel ? 'Lv.' + creatorLevel : '-', '达人等级']
    ]) + (blockedAll ? note('听歌数据接口当前返回 302（可能未开通 VIP 或上游限制），部分卡片会显示为 0。') : '');
    var yearOptions = years.map(function (y) {
      return '<option value="' + attr(y) + '"' + (y === state.year ? ' selected' : '') + '>' + esc(y) + ' 年</option>';
    }).join('');
    var reportToolbar = '<div class="run-toolbar" style="margin-top:10px">' +
      '<span class="hint" style="margin:0">年份</span><select class="input" id="lsYear" style="max-width:130px">' + yearOptions + '</select>' +
      '<button class="btn small solid" id="lsReportLoad">读取报告</button>' +
      '<span class="hint" style="margin-left:auto">年度报告需要选择「年度」标签后读取</span></div>';
    el.innerHTML = pageHead('听歌数据', 'LISTEN DATA', '累计 / 本周 / 本月 / 年度收听时长、今日收听、周期报告、回忆坐标与达人阈值。') +
      statsHTML +
      XK.sec('今日收听', 'TODAY', todaySongsHTML(todayD)) +
      XK.sec('收听报告', 'REPORT',
        tabsBar([['week', '本周'], ['month', '本月'], ['year', '年度']], state.reportTab, 'lsReport') +
        reportToolbar + '<div id="lsReport" style="margin-top:10px">' + empty('正在读取本周报告…') + '</div>') +
      XK.sec('回忆坐标', 'MEMORY',
        '<div class="run-toolbar"><span class="hint" style="margin:0">歌曲 ID</span>' +
        '<input class="input" id="lsSongId" style="max-width:220px" placeholder="输入歌曲 ID，例如 347230" value="' + attr(current && current.id ? current.id : '') + '">' +
        '<button class="btn small solid" id="lsFirstBtn">查询回忆坐标</button></div>' +
        '<div id="lsFirst" style="margin-top:10px">' + (res[6] ? reportHTML(res[6], '回忆坐标') : empty('播放一首歌曲或输入歌曲 ID 后查询回忆坐标')) + '</div>') +
      XK.sec('达人阈值', 'THRESHOLD', thresholdHTML(thresholdD));

    var todayBox = el.querySelector('[data-ls-today]');
    if (todayBox && todayList) {
      var mappedSongs = todayList.map(function (x) {
        return x && typeof x === 'object' && (x.song || x.data || x.track) ? (x.song || x.data || x.track) : x;
      });
      XK.bindSongs(todayBox, mappedSongs);
    }

    function loadReport(tab) {
      state.reportTab = tab;
      var box = el.querySelector('#lsReport');
      if (!box) return;
      var yearSel = el.querySelector('#lsYear');
      if (yearSel) state.year = yearSel.value;
      var params = { type: tab };
      if (tab === 'month') params.endTime = endOfMonth();
      if (tab === 'year') params.endTime = endOfYear(state.year);
      box.innerHTML = loading('正在读取' + (tab === 'week' ? '本周' : tab === 'month' ? '本月' : state.year + ' 年') + '报告…');
      GET('/listen/data/report', params).then(function (body) {
        if (!alive(el) || !box.isConnected) return;
        box.innerHTML = reportHTML(body, tab === 'week' ? '本周' : tab === 'month' ? '本月' : '年度');
      }).catch(function (e) {
        if (box.isConnected) box.innerHTML = empty(errText(e));
      });
    }
    bindTabBar(el, 'lsReport', loadReport);
    var reportLoad = el.querySelector('#lsReportLoad');
    if (reportLoad) reportLoad.addEventListener('click', function () { loadReport(state.reportTab); });
    var yearSel2 = el.querySelector('#lsYear');
    if (yearSel2) yearSel2.addEventListener('change', function () {
      state.year = yearSel2.value;
      if (state.reportTab === 'year') loadReport('year');
    });
    loadReport('week');

    function loadFirstListen(songId) {
      var box = el.querySelector('#lsFirst');
      if (!box) return;
      if (!songId) { box.innerHTML = empty('请输入或播放一首歌曲后查询回忆坐标'); return; }
      box.innerHTML = loading('正在查询回忆坐标…');
      GET('/music/first/listen/info', { id: songId }).then(function (body) {
        if (!alive(el) || !box.isConnected) return;
        if (!isOk(body)) { box.innerHTML = empty(msgOf(body) || '暂无这首歌曲的回忆坐标'); return; }
        var d = unwrap(body);
        if (d == null || (typeof d === 'object' && !Array.isArray(d) && !Object.keys(d).length)) {
          box.innerHTML = empty('暂无这首歌曲的回忆坐标数据');
          return;
        }
        box.innerHTML = (Array.isArray(d) ? smartListHTML(d, '暂无回忆坐标') : (renderObjectBlocks(d) || empty('暂无回忆坐标数据')));
      }).catch(function (e) {
        if (box.isConnected) box.innerHTML = empty(errText(e));
      });
    }
    var firstBtn = el.querySelector('#lsFirstBtn');
    var songInput = el.querySelector('#lsSongId');
    if (firstBtn && songInput) {
      firstBtn.addEventListener('click', function () {
        loadFirstListen(String(songInput.value || '').trim());
      });
    }
  };

  /* =========================================================
   * 七、年度总结 /annual
   * ========================================================= */
  views.annual = async function (el, q) {
    if (XK.withLogin(el, '年度听歌报告记录了你的年度听歌轨迹，登录后查看')) return;
    var YEARS = ['2024', '2023', '2022', '2021', '2020', '2019', '2018', '2017'];
    var year = String((q && q.year) || '2024');
    if (YEARS.indexOf(year) < 0) year = '2024';
    el.innerHTML = pageHead('年度总结', 'ANNUAL REPORT', '按年份回看年度听歌报告；目前接口支持 2017-2024 年。') +
      '<div class="run-toolbar"><span class="hint" style="margin:0">选择年份</span>' +
      '<select class="input" id="anYear" style="max-width:150px">' + YEARS.map(function (y) {
        return '<option value="' + attr(y) + '"' + (y === year ? ' selected' : '') + '>' + esc(y) + ' 年</option>';
      }).join('') + '</select>' +
      '<button class="btn small solid" id="anLoad">查看报告</button>' +
      '<span class="hint" style="margin-left:auto">数据由 /summary/annual 提供</span></div>' +
      '<div id="anBody" style="margin-top:14px">' + loading('正在翻阅年度报告…') + '</div>';

    function load() {
      var sel = el.querySelector('#anYear');
      var box = el.querySelector('#anBody');
      if (!sel || !box) return;
      var y = sel.value;
      box.innerHTML = loading('正在读取 ' + y + ' 年度报告…');
      GET('/summary/annual', { year: y }).then(function (body) {
        if (!alive(el) || !box.isConnected) return;
        var c = codeOf(body);
        if (isLoginCode(c)) { box.innerHTML = XK.needLogin('登录状态已失效，请重新登录后查看年度报告'); return; }
        if (c === 302 || c >= 400) {
          box.innerHTML = empty('暂无 ' + y + ' 年年度报告：' + (msgOf(body) || '接口暂未返回数据') + '。可切换其它年份试试。');
          return;
        }
        var d = unwrap(body);
        if (d == null || (typeof d === 'object' && !Array.isArray(d) && !Object.keys(d).length)) {
          box.innerHTML = empty('暂无 ' + y + ' 年年度报告数据：可能该年份未开放，或账号当年听歌数据为空。');
          return;
        }
        if (Array.isArray(d)) {
          box.innerHTML = '<div data-an-list="1">' + smartListHTML(d, '暂无报告内容') + '</div>';
          bindSmart(box, d);
          return;
        }
        var stats = [];
        var statKeys = {};
        Object.keys(d).forEach(function (k) {
          if (typeof d[k] === 'number' && isFinite(d[k]) && stats.length < 12) {
            stats.push([X.fmtCount(d[k]), labelOf(k)]);
            statKeys[k] = 1;
          }
        });
        var html = (stats.length ? statGrid(stats) : '') + renderObjectBlocks(d, 0, statKeys);
        box.innerHTML = (html || XK.jsonView(d, 4000)) +
          '<p class="hint" style="margin-top:10px">报告内容按接口返回字段自动整理；若字段显示为英文，说明该年份数据结构未收录到本地字段表。</p>';
      }).catch(function (e) {
        if (box.isConnected) box.innerHTML = empty('年度报告加载失败：' + errText(e));
      });
    }
    var btn = el.querySelector('#anLoad');
    if (btn) btn.addEventListener('click', load);
    var sel2 = el.querySelector('#anYear');
    if (sel2) sel2.addEventListener('change', load);
    load();
  };



  /* =========================================================
   * 八、一起听 /together
   * ========================================================= */
  function syncIdsOf(data) {
    var d = obj(unwrap(data));
    var p = obj(d.playlist || d);
    var out = [];
    function pushList(v) {
      if (!Array.isArray(v)) return;
      v.forEach(function (x) {
        if (x == null || x === '') return;
        if (typeof x === 'object') { if (x.id != null) out.push(x.id); return; }
        out.push(x);
      });
    }
    if (p.displayList) { pushList(p.displayList.result); pushList(p.displayList); }
    if (p.randomList) { pushList(p.randomList.result); pushList(p.randomList); }
    return out.filter(function (x, i) { return out.indexOf(x) === i; });
  }

  views.together = async function (el) {
    if (XK.withLogin(el, '一起听需要登录后使用：创建或加入房间后可与好友同步播放')) return;
    var st = { roomId: '', inviterId: '', roomInfo: null, clientSeq: 1, active: false, beating: false };
    el.innerHTML = pageHead('一起听', 'LISTEN TOGETHER', '创建或加入一起听房间，与好友同步播放；页面打开期间每 3 秒自动发送心跳，切页后自动停止。') +
      '<div id="tgBody">' + loading('正在读取一起听状态…') + '</div>';
    var body = el.querySelector('#tgBody');
    function roomId() { return st.roomId || (st.roomInfo && st.roomInfo.roomId) || ''; }

    function heartbeat() {
      if (!alive(el) || !st.active) return;
      if (st.beatBusy) return;
      var rid = roomId();
      if (!rid) return;
      st.beatBusy = true;
      var track = currentSong();
      GET('/listentogether/heatbeat', {
        roomId: rid,
        songId: track && track.id ? track.id : 0,
        playStatus: isPlaying() ? 'PLAY' : 'PAUSE',
        progress: msProgress()
      }).then(function (b) {
        if (!alive(el)) return;
        var tip = el.querySelector('#tgBeat');
        if (tip) tip.textContent = '心跳已发送 ' + new Date().toLocaleTimeString();
        var d = unwrap(b);
        if (d && typeof d === 'object' && d.status === 'CLOSED') {
          X.toast('一起听房间已结束', 'err');
          st.active = false;
          paintGate();
        }
      }).catch(function () {}).finally(function () { st.beatBusy = false; });
    }
    function startBeat() {
      if (st.beating) return;
      st.beating = true;
      heartbeat();
      st.beatTimer = XK.every(heartbeat, 3000);
    }
    function stopBeat() {
      st.beating = false;
      if (st.beatTimer) { clearInterval(st.beatTimer); st.beatTimer = null; }
    }

    function guideHTML() {
      return XK.sec('玩法说明', 'GUIDE',
        '<div class="kv">' +
        '<div class="kv-line"><span class="kv-k">创建房间</span><span class="kv-v">生成房间号后分享给好友，好友凭房间号加入</span></div>' +
        '<div class="kv-line"><span class="kv-k">同步播放</span><span class="kv-v">播放 / 暂停 / 切歌 / 进度按钮会向房间发送播放指令</span></div>' +
        '<div class="kv-line"><span class="kv-k">同步队列</span><span class="kv-v">把当前播放队列同步到房间，好友可读取同一份列表</span></div>' +
        '<div class="kv-line"><span class="kv-k">心跳</span><span class="kv-v">页面打开期间每 3 秒上报歌曲与进度，切页自动清理定时器</span></div>' +
        '</div>');
    }

    function paintGate() {
      stopBeat();
      st.active = false;
      st.roomId = '';
      st.roomInfo = null;
      body.onclick = null;
      body.innerHTML = XK.sec('开始一起听', 'BEGIN',
        '<div class="run-toolbar"><button class="btn small solid" id="tgCreate">创建房间</button>' +
        '<span class="hint" style="margin-left:auto">创建后把房间号发给好友，好友用房间号加入</span></div>' +
        '<div class="run-grid" style="margin-top:12px">' +
        '<div class="field"><label>房间号</label><input class="input" id="tgRoomInput" placeholder="粘贴好友发来的房间号"></div>' +
        '<div class="field"><label>邀请人用户 ID（可选）</label><input class="input" id="tgInviterInput" placeholder="好友的用户 ID"></div></div>' +
        '<div class="mini-actions" style="margin:12px 0 16px">' +
        '<button class="btn small" id="tgCheckBtn">检查房间</button>' +
        '<button class="btn small solid" id="tgJoinBtn">加入房间</button></div>' +
        '<div id="tgCheck">' + empty('输入房间号后可以先检查房间是否可加入') + '</div>') + guideHTML();

      var createBtn = body.querySelector('#tgCreate');
      if (createBtn) createBtn.addEventListener('click', function () {
        XK.ask('创建一起听房间', '确定创建一个新的一起听房间吗？创建后可将房间号分享给好友。', '创建').then(function (ok) {
          if (!ok) return;
          createBtn.disabled = true;
          GET('/listentogether/room/create', {}).then(function (b) {
            if (!alive(el)) return;
            createBtn.disabled = false;
            if (!isOk(b)) { X.toast(msgOf(b) || '创建房间失败', 'err'); return; }
            var d = unwrap(b) || {};
            var info = d.roomInfo || d;
            if (!info || !info.roomId) { X.toast('创建成功但未返回房间号，请刷新后再试', 'err'); return; }
            st.inviterId = info.creatorId || (API.getSession() || {}).userId || '';
            paintRoom(info);
            startBeat();
            X.toast('房间创建成功，可以分享房间号了');
          }).catch(function (e2) {
            if (alive(el)) createBtn.disabled = false;
            X.toast(errText(e2), 'err');
          });
        });
      });

      var checkBtn = body.querySelector('#tgCheckBtn');
      var joinBtn = body.querySelector('#tgJoinBtn');
      function readInputs() {
        var rid = String(((body.querySelector('#tgRoomInput') || {}).value) || '').trim();
        var inviter = String(((body.querySelector('#tgInviterInput') || {}).value) || '').trim();
        return { rid: rid, inviter: inviter };
      }
      if (checkBtn) checkBtn.addEventListener('click', function () {
        var v = readInputs();
        var box = body.querySelector('#tgCheck');
        if (!v.rid) { if (box) box.innerHTML = empty('请先填写房间号'); return; }
        if (box) box.innerHTML = loading('正在检查房间…');
        GET('/listentogether/room/check', { roomId: v.rid }).then(function (b) {
          if (!alive(el) || !box || !box.isConnected) return;
          if (!isOk(b)) { box.innerHTML = empty(msgOf(b) || '房间检查失败'); return; }
          var d = unwrap(b) || {};
          box.innerHTML = statGrid([
            [d.joinable ? '可加入' : '不可加入', '是否可加入'],
            [d.status || '-', '房间状态'],
            [d.type || '-', '房间类型']
          ]) + hint(d.copywriting || '');
        }).catch(function (e2) { if (box && box.isConnected) box.innerHTML = empty(errText(e2)); });
      });
      if (joinBtn) joinBtn.addEventListener('click', function () {
        var v = readInputs();
        if (!v.rid) { X.toast('请先填写房间号', 'err'); return; }
        XK.ask('加入一起听', '确定加入房间「' + esc(v.rid) + '」吗？', '加入').then(function (ok) {
          if (!ok) return;
          joinBtn.disabled = true;
          GET('/listentogether/accept', { roomId: v.rid, inviterId: v.inviter }).then(function (b) {
            if (!alive(el)) return;
            joinBtn.disabled = false;
            if (!isOk(b)) { X.toast(msgOf(b) || '加入房间失败', 'err'); return; }
            st.roomId = v.rid;
            st.inviterId = v.inviter;
            paintRoom({ roomId: v.rid, roomUsers: [] });
            startBeat();
            X.toast('已加入一起听房间');
            refreshRoom();
          }).catch(function (e2) {
            if (alive(el)) joinBtn.disabled = false;
            X.toast(errText(e2), 'err');
          });
        });
      });
    }

    function refreshRoom() {
      GET('/listentogether/status', {}).then(function (b) {
        if (!alive(el) || !st.active) return;
        var d = unwrap(b) || {};
        if (isOk(b) && d.inRoom && d.roomInfo) paintRoom(d.roomInfo);
      }).catch(function () {});
    }

    function sendPlayCommand(type, targetId, formerId, progress) {
      var rid = roomId();
      if (!rid) { X.toast('请先创建或加入房间', 'err'); return; }
      var track = currentSong();
      var tid = targetId || (track && track.id);
      if (!tid) { X.toast('当前没有可同步的歌曲，先播放一首歌曲', 'err'); return; }
      var payload = {
        roomId: rid,
        commandType: type,
        progress: progress != null ? progress : msProgress(),
        playStatus: type === 'PAUSE' ? 'PAUSE' : 'PLAY',
        formerSongId: formerId || '-1',
        targetSongId: tid,
        clientSeq: st.clientSeq++
      };
      GET('/listentogether/play/command', payload).then(function (b) {
        if (!alive(el)) return;
        if (!isOk(b)) { X.toast(msgOf(b) || '指令发送失败', 'err'); return; }
        X.toast(type === 'PLAY' ? '已同步播放' : type === 'PAUSE' ? '已同步暂停' : type === 'GOTO' ? '已同步切歌' : '已同步进度');
      }).catch(function (e2) { X.toast(errText(e2), 'err'); });
    }

    function syncQueue() {
      var rid = roomId();
      if (!rid) { X.toast('请先创建或加入房间', 'err'); return; }
      var ids = arr(window.Player && Player.state && Player.state.queue).map(function (s) { return s && s.id; }).filter(Boolean);
      if (!ids.length) { X.toast('当前播放队列为空，无法同步', 'err'); return; }
      XK.ask('同步播放列表', '确定把当前播放队列（' + ids.length + ' 首）同步到房间里吗？房间内所有人都会看到这份列表。', '同步').then(function (ok) {
        if (!ok) return;
        var userId = (API.getSession() || {}).userId || '';
        GET('/listentogether/sync/list/command', {
          roomId: rid,
          commandType: 'REPLACE',
          userId: userId,
          version: st.clientSeq++,
          randomList: ids.join(','),
          displayList: ids.join(',')
        }).then(function (b) {
          if (!alive(el)) return;
          if (!isOk(b)) { X.toast(msgOf(b) || '同步播放列表失败', 'err'); return; }
          X.toast('已同步播放列表');
          loadRoomPlaylist();
        }).catch(function (e2) { X.toast(errText(e2), 'err'); });
      });
    }

    function loadRoomPlaylist() {
      var rid = roomId();
      var box = el.querySelector('#tgPlaylist');
      if (!rid || !box) return;
      box.innerHTML = loading('正在读取房间播放列表…');
      GET('/listentogether/sync/playlist/get', { roomId: rid }).then(function (b) {
        if (!alive(el) || !box.isConnected) return;
        if (!isOk(b)) { box.innerHTML = empty(msgOf(b) || '房间播放列表读取失败'); return; }
        var ids = syncIdsOf(b);
        if (!ids.length) { box.innerHTML = empty('房间播放列表为空，可以点击「同步当前队列」推送'); return; }
        GET('/song/detail', { ids: ids.slice(0, 50).join(',') }).then(function (sb) {
          if (!alive(el) || !box.isConnected) return;
          var bd = unwrap(sb) || {};
          var songs = Array.isArray(bd) ? bd : arr(bd.songs);
          if (!songs.length) { box.innerHTML = empty('房间播放列表为空'); return; }
          box.innerHTML = XK.songRows(songs);
          XK.bindSongs(box, songs);
        }).catch(function () { if (box && box.isConnected) box.innerHTML = empty('房间歌曲详情读取失败'); });
      }).catch(function (e2) { if (box && box.isConnected) box.innerHTML = empty(errText(e2)); });
    }

    function endRoom() {
      var rid = roomId();
      if (!rid) return;
      XK.ask('结束一起听', '确定结束当前一起听房间吗？房间内所有人都会退出。', '结束').then(function (ok) {
        if (!ok) return;
        GET('/listentogether/end', { roomId: rid }).then(function (b) {
          if (!alive(el)) return;
          if (!isOk(b)) { X.toast(msgOf(b) || '结束房间失败', 'err'); return; }
          X.toast('一起听已结束');
          paintGate();
          var checkBox = body.querySelector('#tgCheck');
          if (checkBox) checkBox.innerHTML = empty('房间已结束，可以创建新房间或加入好友的房间');
        }).catch(function (e2) { X.toast(errText(e2), 'err'); });
      });
    }

    function paintRoom(info) {
      st.roomInfo = info || st.roomInfo || {};
      st.roomId = st.roomInfo.roomId || st.roomId;
      st.active = true;
      var users = arr(st.roomInfo.roomUsers);
      body.innerHTML = XK.sec('房间信息', 'ROOM',
        '<div class="stat-grid">' +
        statCard(roomId(), '房间号') +
        statCard(users.length ? users.length : '-', '在线人数') +
        statCard(st.inviterId || st.roomInfo.creatorId || '-', '邀请人') +
        statCard(st.roomInfo.roomType || 'FRIEND', '房间类型') +
        '</div>' +
        '<div class="mini-actions" style="margin:4px 0 12px">' +
        '<button class="btn small solid" data-tg-cmd="PLAY">播放</button>' +
        '<button class="btn small" data-tg-cmd="PAUSE">暂停</button>' +
        '<button class="btn small" data-tg-cmd="NEXT">切歌</button>' +
        '<button class="btn small" data-tg-seek="1">同步进度</button>' +
        '<button class="btn small" data-tg-sync="1">同步当前队列</button>' +
        '<button class="btn small" data-tg-list="1">获取房间列表</button>' +
        '<button class="btn small" data-tg-refresh="1">刷新房间</button>' +
        '<button class="btn small" data-tg-end="1">结束一起听</button></div>' +
        '<div class="hint" id="tgBeat">页面打开期间每 3 秒自动发送心跳</div>' +
        '<div class="rows" style="margin-top:10px">' + (users.length ? users.map(function (u) {
          return '<div class="row">' + avatarBox(u.avatarUrl, u.nickname || '听友', 40) +
            '<div class="row-main"><div class="row-t">' + esc(u.nickname || '听友') + '</div>' +
            '<div class="row-s">用户 ' + esc(String(u.userId || u.id || '-')) + '</div></div></div>';
        }).join('') : '<div class="empty">房间里还没有其他听友，把房间号发给好友吧</div>') + '</div>') +
        XK.sec('房间播放列表', 'PLAYLIST', '<div id="tgPlaylist">' + empty('点击「获取房间列表」读取同步播放列表') + '</div>') +
        guideHTML();

      body.onclick = function (e) {
        var cmd = e.target.closest('[data-tg-cmd]');
        if (cmd) {
          var type = cmd.getAttribute('data-tg-cmd');
          var track = currentSong();
          if (!track || !track.id) { X.toast('当前没有正在播放的歌曲，先播放一首歌曲', 'err'); return; }
          if (type === 'PLAY') {
            if (!isPlaying()) Player.toggle();
            sendPlayCommand('PLAY', track.id);
          } else if (type === 'PAUSE') {
            if (isPlaying()) Player.toggle();
            sendPlayCommand('PAUSE', track.id);
          } else if (type === 'NEXT') {
            var q = arr(window.Player && Player.state && Player.state.queue);
            var idx = num(window.Player && Player.state && Player.state.index);
            var next = q.length ? q[(idx + 1) % q.length] : null;
            if (!next || !next.id) { X.toast('播放队列为空，无法切歌', 'err'); return; }
            sendPlayCommand('GOTO', next.id, track.id, 0);
            Player.next();
          }
          return;
        }
        if (e.target.closest('[data-tg-seek]')) { sendPlayCommand('seek'); return; }
        if (e.target.closest('[data-tg-sync]')) { syncQueue(); return; }
        if (e.target.closest('[data-tg-list]')) { loadRoomPlaylist(); return; }
        if (e.target.closest('[data-tg-refresh]')) { refreshRoom(); X.toast('正在刷新房间状态'); return; }
        if (e.target.closest('[data-tg-end]')) { endRoom(); return; }
      };
    }

    GET('/listentogether/status', {}).then(function (b) {
      if (!alive(el)) return;
      if (!isOk(b)) {
        body.innerHTML = empty('一起听状态读取失败：' + (msgOf(b) || '请稍后重试')) +
          '<div style="margin-top:12px"><button class="btn small" id="tgRetry">重试</button></div>';
        var retry = body.querySelector('#tgRetry');
        if (retry) retry.addEventListener('click', function () { if (window.XY.rerender) window.XY.rerender(); });
        return;
      }
      var d = unwrap(b) || {};
      if (d.inRoom && d.roomInfo) {
        st.inviterId = d.roomInfo.creatorId || '';
        paintRoom(d.roomInfo);
        startBeat();
        loadRoomPlaylist();
      } else {
        paintGate();
      }
    }).catch(function (e) {
      if (!alive(el)) return;
      body.innerHTML = empty(errText(e)) +
        '<div style="margin-top:12px"><button class="btn small" id="tgRetry">重试</button></div>';
      var retry = body.querySelector('#tgRetry');
      if (retry) retry.addEventListener('click', function () { if (window.XY.rerender) window.XY.rerender(); });
    });
  };

  /* =========================================================
   * 九、广播电台 /broadcast
   * ========================================================= */
  function channelOf(x) {
    if (x && typeof x === 'object' && (x.channel || x.data)) return x.channel || x.data;
    return x;
  }
  function channelRowHTML(ch) {
    ch = channelOf(ch) || {};
    var id = ch.id != null ? ch.id : ch.channelId;
    var name = ch.name || ch.channelName || '广播电台';
    var subed = !!ch.subed;
    var tags = [];
    if (ch.regionName) tags.push(ch.regionName);
    if (ch.source === 'RADIO_GPT') tags.push('智能电台');
    if (ch.score) tags.push('热度 ' + X.fmtCount(ch.score));
    if (subed) tags.push('已收藏');
    return '<div class="row" data-ch="' + attr(id) + '">' + coverBox(ch.coverUrl || ch.channelCoverUrl, name, 52) +
      '<div class="row-main"><div class="row-t">' + esc(name) + '</div>' +
      '<div class="row-s">' + esc(tags.join(' · ')) + '</div></div>' +
      '<div class="row-act">' +
      '<button class="icon-btn sm" data-bc-detail="' + attr(id) + '" title="电台信息"><svg class="ico"><use href="#i-chevron"></use></svg></button>' +
      '<button class="icon-btn sm' + (subed ? ' on' : '') + '" data-bc-sub="' + attr(id) + '" data-bc-t="' + (subed ? '0' : '1') + '" title="' + (subed ? '取消收藏' : '收藏') + '">' +
      '<svg class="ico"><use href="#i-heart' + (subed ? '-fill' : '') + '"></use></svg></button>' +
      '</div></div>';
  }

  views.broadcast = async function (el) {
    var st = { cat: '', region: '', list: [], seen: {}, lastId: '', hasMore: false, collected: [] };
    el.innerHTML = pageHead('广播电台', 'BROADCAST', '按分类与地区浏览广播电台，查看电台信息、收藏频道，并试听直播流。') + loading('正在调频…');
    var res = await Promise.all([
      tryGet('/broadcast/category/region/get', {}),
      tryGet('/broadcast/channel/list', { limit: 30 }),
      tryGet('/broadcast/channel/collect/list', { limit: 50 })
    ]);
    if (!alive(el)) return;
    var meta = unwrap(res[0]) || {};
    var cats = arr(meta.categoryList);
    var regions = arr(meta.regionList);
    var first = unwrap(res[1]) || {};
    st.list = arr(first.list);
    st.hasMore = !!first.hasMore;
    st.list.forEach(function (ch) { if (ch && ch.id != null) st.seen[ch.id] = 1; });
    st.lastId = st.list.length ? st.list[st.list.length - 1].id : '';
    var collectBody = res[2] || {};
    st.collected = arr(unwrap(collectBody));

    function catOptions() {
      return '<option value="">全部</option>' + cats.map(function (c) {
        return '<option value="' + attr(c.id) + '">' + esc(c.name) + '</option>';
      }).join('');
    }
    function regionOptions() {
      return '<option value="">全部</option>' + regions.map(function (r) {
        return '<option value="' + attr(r.id) + '">' + esc(r.name) + '</option>';
      }).join('');
    }
    el.innerHTML = pageHead('广播电台', 'BROADCAST', '按分类与地区浏览广播电台，查看电台信息、收藏频道，并试听直播流。') +
      statGrid([
        [cats.length, '分类'],
        [regions.length, '地区'],
        [st.list.length, '当前电台'],
        [st.collected.length, '我的收藏']
      ]) +
      '<div class="run-toolbar">' +
      '<span class="hint" style="margin:0">分类</span><select class="input" id="bcCat" style="max-width:150px">' + catOptions() + '</select>' +
      '<span class="hint" style="margin:0">地区</span><select class="input" id="bcRegion" style="max-width:150px">' + regionOptions() + '</select>' +
      '<button class="btn small" id="bcReload">刷新列表</button>' +
      '<span class="hint" style="margin-left:auto">数据来自 /broadcast/channel/list</span></div>' +
      '<div id="bcDetail" style="margin-top:14px"></div>' +
      XK.sec('全部电台', 'CHANNELS', '<div id="bcList"></div><div id="bcMore" style="text-align:center;padding:16px 0"></div>') +
      XK.sec('我的收藏', 'COLLECTED', '<div id="bcCollect"></div>');

    function paintList() {
      var box = el.querySelector('#bcList');
      if (!box) return;
      box.innerHTML = st.list.length
        ? '<div class="rows">' + st.list.map(channelRowHTML).join('') + '</div>'
        : empty('没有找到符合条件的广播电台');
      var moreBox = el.querySelector('#bcMore');
      if (moreBox) {
        moreBox.innerHTML = st.hasMore
          ? '<button class="btn small" id="bcMoreBtn">加载更多</button>'
          : '<span class="hint">' + (st.list.length ? '已经到底了' : '') + '</span>';
        var mb = moreBox.querySelector('#bcMoreBtn');
        if (mb) mb.addEventListener('click', function () {
          mb.disabled = true;
          mb.textContent = '加载中…';
          GET('/broadcast/channel/list', {
            categoryId: st.cat || 0,
            regionId: st.region || 0,
            limit: 30,
            lastId: st.lastId || ''
          }).then(function (b) {
            if (!alive(el)) return;
            if (!isOk(b)) { mb.disabled = false; mb.textContent = '加载更多'; X.toast(msgOf(b) || '加载失败', 'err'); return; }
            var d = unwrap(b) || {};
            var list = arr(d.list);
            list.forEach(function (ch) {
              if (ch && ch.id != null && !st.seen[ch.id]) { st.seen[ch.id] = 1; st.list.push(ch); }
            });
            st.lastId = list.length ? list[list.length - 1].id : st.lastId;
            st.hasMore = !!d.hasMore;
            paintList();
          }).catch(function (e2) {
            if (alive(el)) { mb.disabled = false; mb.textContent = '加载更多'; }
            X.toast(errText(e2), 'err');
          });
        });
      }
    }
    function paintCollect() {
      var box = el.querySelector('#bcCollect');
      if (!box) return;
      if (st.collected.length) {
        box.innerHTML = '<div class="rows">' + st.collected.map(channelRowHTML).join('') + '</div>';
        return;
      }
      box.innerHTML = isLoginCode(codeOf(collectBody))
        ? empty('登录后可查看收藏的广播电台')
        : empty('还没有收藏广播电台，可在电台列表中点击心形按钮收藏');
    }

    function loadDetail(id) {
      var box = el.querySelector('#bcDetail');
      if (!box) return;
      box.innerHTML = loading('正在读取电台信息…');
      GET('/broadcast/channel/currentinfo', { id: id }).then(function (b) {
        if (!alive(el) || !box.isConnected) return;
        if (!isOk(b)) {
          box.innerHTML = XK.sec('电台信息', 'CHANNEL', empty('该电台暂时无法收听：' + (msgOf(b) || '可能已下架')));
          return;
        }
        var d = unwrap(b) || {};
        var audioHTML = d.playUrl
          ? '<div class="field" style="margin-top:10px"><label>直播流试听（浏览器可能不支持 HLS 格式）</label>' +
            '<audio controls preload="none" src="' + attr(d.playUrl) + '" style="width:100%;margin-top:6px"></audio></div>' +
            '<p class="hint" style="word-break:break-all">播放地址：' + esc(d.playUrl) + '</p>'
          : '<p class="hint">该电台暂未返回直播流地址</p>';
        box.innerHTML = XK.sec('电台信息', 'CHANNEL',
          '<div class="detail-head" style="padding-top:0">' +
          '<div class="detail-cover" style="width:140px">' + coverBox(d.channelCoverUrl, d.channelName, 140) + '</div>' +
          '<div class="detail-main"><div class="detail-kicker">' + esc(d.regionName || 'BROADCAST') + '</div>' +
          '<h1 class="detail-title" style="font-size:22px">' + esc(d.channelName || '广播电台') + '</h1>' +
          '<div class="detail-meta">' +
          (d.programName ? '<span>节目 ' + esc(d.programName) + '</span>' : '<span>正在直播</span>') +
          (d.thirdChannelId ? '<span>频道 ' + esc(d.thirdChannelId) + '</span>' : '') +
          (d.startTime ? '<span>开播 ' + esc(fmtDate(d.startTime)) + '</span>' : '') +
          '</div>' +
          '<div class="detail-actions">' +
          '<button class="btn small solid" data-bc-sub="' + attr(id) + '" data-bc-t="1">收藏频道</button>' +
          '<button class="btn small" data-bc-close="1">收起</button></div>' +
          audioHTML + '</div></div>');
      }).catch(function (e2) {
        if (box && box.isConnected) box.innerHTML = empty(errText(e2));
      });
    }

    function toggleSub(id, t, btn) {
      var act = t === '1' ? '收藏' : '取消收藏';
      XK.ask(act + '广播电台', '确定要' + act + '这个广播电台吗？', act).then(function (ok) {
        if (!ok) return;
        if (btn) btn.disabled = true;
        GET('/broadcast/sub', { id: id, t: t }).then(function (b) {
          if (!alive(el)) return;
          if (btn) btn.disabled = false;
          if (!isOk(b)) { X.toast(msgOf(b) || (act + '失败'), 'err'); return; }
          X.toast(act + '成功');
          if (window.XY.rerender) window.XY.rerender();
        }).catch(function (e2) {
          if (alive(el) && btn) btn.disabled = false;
          X.toast(errText(e2), 'err');
        });
      });
    }

    function reloadList() {
      var catSel = el.querySelector('#bcCat');
      var regionSel = el.querySelector('#bcRegion');
      st.cat = catSel ? catSel.value : '';
      st.region = regionSel ? regionSel.value : '';
      st.list = [];
      st.seen = {};
      st.lastId = '';
      var listBox = el.querySelector('#bcList');
      if (listBox) listBox.innerHTML = loading('正在调频…');
      var moreBox = el.querySelector('#bcMore');
      if (moreBox) moreBox.innerHTML = '';
      GET('/broadcast/channel/list', {
        categoryId: st.cat || 0,
        regionId: st.region || 0,
        limit: 30
      }).then(function (b) {
        if (!alive(el)) return;
        if (!isOk(b)) { if (listBox) listBox.innerHTML = empty(msgOf(b) || '电台列表读取失败'); return; }
        var d = unwrap(b) || {};
        st.list = arr(d.list);
        st.list.forEach(function (ch) { if (ch && ch.id != null) st.seen[ch.id] = 1; });
        st.lastId = st.list.length ? st.list[st.list.length - 1].id : '';
        st.hasMore = !!d.hasMore;
        paintList();
      }).catch(function (e2) {
        if (listBox && listBox.isConnected) listBox.innerHTML = empty(errText(e2));
      });
    }

    paintList();
    paintCollect();
    var reloadBtn = el.querySelector('#bcReload');
    if (reloadBtn) reloadBtn.addEventListener('click', reloadList);
    var catSel = el.querySelector('#bcCat');
    if (catSel) catSel.addEventListener('change', reloadList);
    var regionSel = el.querySelector('#bcRegion');
    if (regionSel) regionSel.addEventListener('change', reloadList);
    el.addEventListener('click', function (e) {
      var sub = e.target.closest('[data-bc-sub]');
      if (sub) {
        e.preventDefault();
        e.stopPropagation();
        toggleSub(sub.getAttribute('data-bc-sub'), sub.getAttribute('data-bc-t'), sub);
        return;
      }
      if (e.target.closest('[data-bc-close]')) {
        var detailBox = el.querySelector('#bcDetail');
        if (detailBox) detailBox.innerHTML = '';
        return;
      }
      var detail = e.target.closest('[data-bc-detail]');
      if (detail) { loadDetail(detail.getAttribute('data-bc-detail')); return; }
      var row = e.target.closest('[data-ch]');
      if (row) loadDetail(row.getAttribute('data-ch'));
    });
  };

  /* =========================================================
   * 十、粉丝中心 /fans-center
   * ========================================================= */
  views['fans-center'] = async function (el) {
    if (XK.withLogin(el, '粉丝中心需要登录后查看粉丝概况与分布数据')) return;
    el.innerHTML = pageHead('粉丝中心', 'FANS CENTER', '粉丝概况、年龄 / 性别 / 地域分布与粉丝趋势。') + loading('正在统计粉丝数据…');
    var res = await Promise.all([
      tryGet('/fanscenter/overview/get', {}),
      tryGet('/fanscenter/basicinfo/age/get', {}),
      tryGet('/fanscenter/basicinfo/gender/get', {}),
      tryGet('/fanscenter/basicinfo/province/get', {}),
      tryGet('/fanscenter/trend/list', { type: 0 })
    ]);
    if (!alive(el)) return;
    var bodies = res.map(function (x) { return x || {}; });
    if (isLoginCode(codeOf(bodies[0]))) {
      el.innerHTML = pageHead('粉丝中心', 'FANS CENTER') + XK.needLogin('登录状态已失效，请重新登录后查看粉丝数据');
      return;
    }
    var unavailable = bodies.every(function (b) { return !isOk(b); });
    var ov = unwrap(bodies[0]) || {};
    var stats = overviewStats(ov);
    var overviewHTML;
    if (unavailable) {
      overviewHTML = empty('粉丝中心数据暂不可用（接口返回 code ' + codeOf(bodies[0]) + '，该功能通常需要创作者 / 音乐人权限）');
    } else if (stats.length) {
      overviewHTML = statGrid(stats);
    } else if (ov && typeof ov === 'object' && Object.keys(ov).length) {
      overviewHTML = renderObjectBlocks(ov) || empty('暂无粉丝概况数据');
    } else {
      overviewHTML = empty('暂无粉丝概况数据');
    }
    var trendData = unwrap(bodies[4]);
    el.innerHTML = pageHead('粉丝中心', 'FANS CENTER', '粉丝概况、年龄 / 性别 / 地域分布与粉丝趋势。') +
      overviewHTML +
      XK.sec('粉丝年龄分布', 'AGE', distributionHTML(bodies[1], '暂无年龄分布')) +
      XK.sec('粉丝性别分布', 'GENDER', distributionHTML(bodies[2], '暂无性别分布')) +
      XK.sec('粉丝地域分布', 'REGION', distributionHTML(bodies[3], '暂无地域分布')) +
      XK.sec('粉丝趋势', 'TREND',
        tabsBar([['0', '新增关注'], ['1', '新增取关']], '0', 'fcTrend') +
        '<div id="fcTrend" style="margin-top:10px">' +
        (trendChartHTML(trendData, { daysLabel: '统计天数', sumLabel: '期间合计', maxLabel: '单日峰值' }) || empty('该区间暂无粉丝趋势数据')) +
        '</div>');
    bindTabBar(el, 'fcTrend', function (val) {
      var box = el.querySelector('#fcTrend');
      if (!box) return;
      box.innerHTML = loading('正在读取粉丝趋势…');
      GET('/fanscenter/trend/list', { type: val }).then(function (b) {
        if (!alive(el) || !box.isConnected) return;
        if (!isOk(b)) { box.innerHTML = empty(msgOf(b) || '粉丝趋势暂不可用'); return; }
        var d = unwrap(b);
        box.innerHTML = trendChartHTML(d, { daysLabel: '统计天数', sumLabel: '期间合计', maxLabel: '单日峰值' }) || empty('该区间暂无粉丝趋势数据');
      }).catch(function (e2) { if (box.isConnected) box.innerHTML = empty(errText(e2)); });
    });
  };

  /* =========================================================
   * 十一、注册页面（app.js 依此生成路由 / 功能卡片）
   * ========================================================= */
  pages.push(
    { path: '/member', view: 'member', title: '会员中心', en: 'MEMBERSHIP', cat: '会员', icon: 'i-lock', desc: '黑胶会员状态、成长值、成长值明细、会员任务领取与黑胶时光机' },
    { path: '/musicman', view: 'musicman', title: '音乐人中心', en: 'MUSICIAN', cat: '音乐人', icon: 'i-user', desc: '音乐人数据概况、播放趋势、云豆、任务领取、签到与创作者认证' },
    { path: '/signin', view: 'signin', title: '每日签到', en: 'CHECK IN', cat: '签到', icon: 'i-check', desc: '每日签到（安卓端 / 网页端）、连续签到进度与乐签信息' },
    { path: '/listen-stats', view: 'listen-stats', title: '听歌数据', en: 'LISTEN DATA', cat: '听歌', icon: 'i-chart', desc: '累计 / 周 / 月 / 年收听时长、今日收听、周期报告、回忆坐标与达人阈值' },
    { path: '/annual', view: 'annual', title: '年度总结', en: 'ANNUAL', cat: '听歌', icon: 'i-disc', desc: '按年份回看 2017-2024 年度听歌报告与榜单数据' },
    { path: '/together', view: 'together', title: '一起听', en: 'LISTEN TOGETHER', cat: '一起听', icon: 'i-list', desc: '创建 / 加入房间、3 秒心跳、播放 / 暂停 / 切歌指令与同步播放列表' },
    { path: '/broadcast', view: 'broadcast', title: '广播电台', en: 'BROADCAST', cat: '直播', icon: 'i-radio', desc: '分类地区筛选、广播电台详情、频道收藏与直播流试听' },
    { path: '/fans-center', view: 'fans-center', title: '粉丝中心', en: 'FANS CENTER', cat: '用户', icon: 'i-user', desc: '粉丝概况、粉丝年龄 / 性别 / 地域分布与新增关注趋势' }
  );
})();
