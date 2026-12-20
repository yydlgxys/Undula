/* Undula v3 · 下载管理（play-agent 维护）
 * 入口：侧栏/更多页可跳 #/downloads，或调用 XY.Downloads.open() 弹出管理窗。
 * 桌面端由 electron/download-ipc.js 执行断点续传、标签写入与进度事件；
 * 浏览器或主程序未集成下载模块时自动退回浏览器下载，不影响其他功能。 */
(function () {
  'use strict';
  var X = window.XY;
  var store = { tasks: [], busy: false, loaded: false };
  var uiListeners = [];
  var bridgeBound = false;
  var pollTimer = null;

  function bridge() { return window.xyDownloads || null; }
  function available() { return !!(bridge() && bridge().send); }
  function call(action, payload) {
    var b = bridge();
    if (!b || !b.send) return Promise.reject(new Error('下载模块不可用（桌面版与主程序集成后启用）'));
    return Promise.resolve(b.send(action, payload || {}));
  }
  function notify() {
    uiListeners.slice().forEach(function (fn) { try { fn(store); } catch (e) {} });
  }
  function subscribe(fn) {
    if (typeof fn !== 'function') return function () {};
    uiListeners.push(fn);
    try { fn(store); } catch (e) {}
    return function () { uiListeners = uiListeners.filter(function (x) { return x !== fn; }); };
  }
  function ensureBridgeEvents() {
    if (bridgeBound) return;
    var b = bridge();
    if (!b || !b.on) return;
    bridgeBound = true;
    try { b.on(handleEvent); } catch (e) {}
  }
  function statusText(task) {
    if (!task) return '';
    if (task.status === 'queued') return '排队中';
    if (task.status === 'downloading') {
      if (!task.total) return '正在下载 · ' + fmtSize(task.received);
      return '正在下载 · ' + fmtSize(task.received) + ' / ' + fmtSize(task.total);
    }
    if (task.status === 'paused') return '已暂停 · 可继续';
    if (task.status === 'done') return '已完成' + (task.tagged ? ' · 已写入封面歌词' : '');
    if (task.status === 'error') return '失败' + (task.error ? ' · ' + task.error : '');
    return task.status || '';
  }
  function pct(task) {
    if (!task) return 0;
    if (task.status === 'done') return 100;
    if (task.total > 0) return Math.max(0, Math.min(100, Math.round(task.received / task.total * 100)));
    return 0;
  }
  function fmtSize(n) {
    n = Number(n) || 0;
    if (n >= 1073741824) return (n / 1073741824).toFixed(1) + ' GB';
    if (n >= 1048576) return (n / 1048576).toFixed(1) + ' MB';
    if (n >= 1024) return Math.round(n / 1024) + ' KB';
    return n + ' B';
  }
  function handleEvent(ev) {
    if (!ev || !ev.type) return;
    var type = ev.type;
    if (Array.isArray(ev.tasks)) {
      store.tasks = ev.tasks;
      store.busy = !!ev.busy;
      store.loaded = true;
    } else if (ev.task) {
      var found = false;
      store.tasks = store.tasks.map(function (t) {
        if (t && t.id === ev.task.id) { found = true; return ev.task; }
        return t;
      });
      if (!found) store.tasks = store.tasks.concat([ev.task]);
      store.busy = store.tasks.some(function (t) { return t.status === 'downloading' || t.status === 'queued'; });
    }
    if (type === 'done' && ev.task) X.toast('下载完成：' + ev.task.name, '', 2200);
    else if (type === 'error' && ev.task) X.toast('下载失败：' + ev.task.name + (ev.task.error ? '（' + ev.task.error + '）' : ''), 'err', 3200);
    else if (type === 'blocked-close') X.toast('下载进行中，请等待完成或取消任务后再关闭', '', 3000);
    else if (type === 'removed') store.loaded = false;
    notify();
  }
  function refresh() {
    if (!available()) return Promise.resolve(store);
    return call('list').then(function (res) {
      if (res && res.tasks) {
        store.tasks = res.tasks;
        store.busy = !!res.busy;
        store.loaded = true;
        notify();
      }
      return store;
    }).catch(function () { return store; });
  }

  /* ---------- 解析下载地址 / 歌词 ---------- */
  function pushUrl(urls, url, source) {
    if (!url) return;
    for (var i = 0; i < urls.length; i++) if (urls[i].url === url) return urls;
    urls.push({ url: String(url), source: source || '' });
    return urls;
  }
  function resolveUrls(song) {
    var urls = [];
    return API.api('/song/download/url', { id: song.id, br: 320000 }).catch(function () { return null; })
      .then(function (body) {
        var u = body && body.data && body.data.url;
        if (u) pushUrl(urls, u, '官方下载');
        return API.playCandidates(song, X.cfg().quality).catch(function () { return null; });
      })
      .then(function (res) {
        var list = (res && res.candidates) || [];
        list.forEach(function (c) { pushUrl(urls, c.url, c.source || '播放地址'); });
        return urls;
      });
  }
  function fetchLyrics(song) {
    return Promise.all([
      API.api('/lyric', { id: song.id }).catch(function () { return null; }),
      API.api('/lyric/new', { id: song.id }).catch(function () { return null; })
    ]).then(function (res) {
      var a = res[0] || {};
      var b = res[1] || {};
      return {
        lyric: (a.lrc && a.lrc.lyric) || (b.lrc && b.lrc.lyric) || '',
        translation: (a.tlyric && a.tlyric.lyric) || (b.tlyric && b.tlyric.lyric) || ''
      };
    }).catch(function () { return { lyric: '', translation: '' }; });
  }
  function extOf(url) {
    var m = /\.(mp3|flac|m4a|aac|ogg|wav|ape|wma)(?:$|[?#])/i.exec(String(url || ''));
    return m ? '.' + m[1].toLowerCase() : '.mp3';
  }
  function downloadDir() {
    return String((X.cfg().downloadFolder || '') || '');
  }

  /* ---------- 加入下载 ---------- */
  function add(song) {
    if (!song) { X.toast('请先选择曲目'); return Promise.resolve(null); }
    if (song.local || String(song.id || '').indexOf('local:') === 0) { X.toast('本地歌曲无需下载'); return Promise.resolve(null); }
    if (!available()) return webDownload(song);
    X.toast('正在解析下载地址…', '', 1500);
    return resolveUrls(song).then(function (urls) {
      if (!urls.length) throw new Error('该曲目暂不提供下载');
      return fetchLyrics(song).then(function (lyr) {
        var payload = {
          songId: song.id,
          name: song.name,
          artist: song.artist || '',
          album: song.album || '',
          urls: urls,
          ext: extOf(urls[0].url),
          quality: X.cfg().quality || '',
          coverUrl: song.cover ? X.picUrl(song.cover, 500) : '',
          lyric: lyr.lyric,
          translation: lyr.translation,
          dir: downloadDir()
        };
        return call('task', { tracks: [payload] }).then(function (res) {
          if (res && res.ok) X.toast('已加入下载：' + song.name, '', 1800);
          else X.toast((res && res.error) || '下载任务创建失败', 'err');
          refresh();
          return res;
        });
      });
    }).catch(function (err) {
      X.toast(X.errText ? X.errText(err) : '下载失败', 'err', 2800);
      return null;
    });
  }

  /* 浏览器 / 未集成下载模块：退回系统下载 */
  function webDownload(song) {
    X.toast('正在解析下载地址…', '', 1200);
    return resolveUrls(song).then(function (urls) {
      if (!urls.length) throw new Error('该曲目暂不提供下载');
      var url = urls[0].url;
      var filename = ((song.name || 'song') + ' - ' + (song.artist || '')).replace(/[\\/:*?"<>|]/g, '_') + extOf(url);
      if (window.xyDesktop && window.xyDesktop.download) {
        return window.xyDesktop.download(url, filename).then(function (ok) {
          X.toast(ok ? '已开始下载（浏览器下载，不含封面歌词标签）' : '下载失败');
        });
      }
      return fetch(url, { mode: 'cors' }).then(function (r) {
        if (!r.ok) throw new Error('下载地址不可用');
        return r.blob();
      }).then(function (blob) {
        var obj = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = obj;
        a.download = filename;
        a.rel = 'noopener';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () { URL.revokeObjectURL(obj); }, 4000);
        X.toast('已开始下载');
      });
    }).catch(function (err) {
      X.toast(X.errText ? X.errText(err) : '下载失败', 'err', 2800);
    });
  }

  /* ---------- 渲染 ---------- */
  function rowHTML(task) {
    var p = pct(task);
    var acts = '';
    if (task.status === 'downloading' || task.status === 'queued') {
      acts += '<button class="btn small" data-dl="cancel" type="button">暂停</button>';
    } else if (task.status === 'paused' || task.status === 'error') {
      acts += '<button class="btn small solid" data-dl="resume" type="button">继续</button>';
    } else if (task.status === 'done') {
      acts += '<button class="btn small" data-dl="open" type="button">打开</button>';
    }
    acts += '<button class="btn small" data-dl="remove" type="button">删除</button>';
    return '<div class="dl-row" data-id="' + X.attr(task.id) + '" data-file="' + X.attr(task.file || '') + '">' +
      '<div class="dl-cover">' + X.cover('', { size: 80, title: task.name }) + '</div>' +
      '<div class="dl-main">' +
      '<div class="dl-name">' + X.esc(task.name || '未命名曲目') + '</div>' +
      '<div class="dl-sub">' + X.esc(task.artist || '未知') + (task.album ? ' · ' + X.esc(task.album) : '') + '</div>' +
      '<div class="dl-bar"><i style="width:' + p + '%"></i></div>' +
      '<div class="dl-status" data-dl-status="1">' + X.esc(statusText(task)) + '</div>' +
      '</div>' +
      '<div class="dl-side"><span class="dl-pct">' + (task.status === 'error' ? '' : p + '%') + '</span>' +
      '<div class="dl-acts">' + acts + '</div></div>' +
      '</div>';
  }
  function listHTML(tasks) {
    if (!tasks.length) return '<div class="dl-empty">还没有下载任务</div>';
    return '<div class="dl-list">' + tasks.map(rowHTML).join('') + '</div>';
  }
  function bodyHTML() {
    var tasks = store.tasks || [];
    var active = tasks.filter(function (t) { return t.status === 'downloading' || t.status === 'queued' || t.status === 'paused' || t.status === 'error'; });
    var done = tasks.filter(function (t) { return t.status === 'done'; });
    var html = '';
    if (!available()) {
      html += '<div class="dl-hint">当前环境未集成主进程下载模块：浏览器会直接下载音频（不含封面歌词标签）。</div>';
    }
    html += '<div class="dl-toolbar">' +
      '<button class="btn small" data-dl-act="open-folder" type="button">打开文件夹</button>' +
      '<button class="btn small" data-dl-act="clear-done" type="button">清除已完成</button>' +
      '<button class="btn small" data-dl-act="refresh" type="button">刷新</button>' +
      '<span class="dl-busy">' + (store.busy ? '下载中，退出前请先完成或取消' : '空闲') + '</span>' +
      '</div>';
    html += '<div class="dl-sec"><div class="dl-sec-head"><b>正在下载</b><span>' + active.length + '</span></div>' + listHTML(active) + '</div>';
    html += '<div class="dl-sec"><div class="dl-sec-head"><b>已完成</b><span>' + done.length + '</span></div>' + listHTML(done) + '</div>';
    return html;
  }
  function bind(root, onUpdate) {
    root.addEventListener('click', function (e) {
      var act = e.target.closest('[data-dl-act]');
      if (act) {
        var name = act.getAttribute('data-dl-act');
        if (name === 'refresh') refresh();
        else if (name === 'open-folder') call('open-folder', {}).catch(function (err) { X.toast(X.errText(err), 'err'); });
        else if (name === 'clear-done') {
          X.confirm('清除已完成', '同时删除已下载的音频与封面歌词文件？', '清除').then(function (ok) {
            if (!ok) return;
            call('clear-done', { deleteFiles: true }).then(function () { return refresh(); }).catch(function (err) { X.toast(X.errText(err), 'err'); });
          });
        }
        return;
      }
      var btn = e.target.closest('[data-dl]');
      if (!btn) return;
      var action = btn.getAttribute('data-dl');
      var row = btn.closest('[data-id]');
      var id = row ? row.getAttribute('data-id') : '';
      var file = row ? row.getAttribute('data-file') : '';
      var done = function () { return refresh().then(function () { if (onUpdate) onUpdate(); }); };
      if (action === 'cancel') call('cancel', { id: id }).then(done).catch(function (err) { X.toast(X.errText(err), 'err'); });
      else if (action === 'resume') call('resume', { ids: [id] }).then(done).catch(function (err) { X.toast(X.errText(err), 'err'); });
      else if (action === 'open') call('open', { file: file }).then(function (res) { if (res && !res.ok) X.toast(res.error || '打开失败', 'err'); });
      else if (action === 'remove') {
        X.confirm('删除任务', '同时删除已下载的文件？', '删除').then(function (ok) {
          if (!ok) return;
          call('remove', { ids: [id], deleteFiles: true }).then(done).catch(function (err) { X.toast(X.errText(err), 'err'); });
        });
      }
    });
    // 页面/弹窗关闭后停止轮询
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = setInterval(function () {
      if (!root.isConnected) { if (pollTimer) { clearInterval(pollTimer); pollTimer = null; } return; }
      refresh();
    }, 2500);
  }
  function renderInto(root, opts) {
    if (!root) return;
    ensureBridgeEvents();
    root.innerHTML = bodyHTML();
    bind(root, opts && opts.onUpdate);
    refresh();
  }

  /* ---------- 页面 / 弹窗 / 设置块 ---------- */
  function pageView(page) {
    page.innerHTML = '<div class="page-head"><h1>下载</h1><span class="sub">DOWNLOADS</span></div><div id="dlPageBody" class="dl-page-body"></div>';
    var box = page.querySelector('#dlPageBody');
    renderInto(box);
    var off = subscribe(function () {
      if (!box || !box.isConnected) { try { off(); } catch (e) {} return; }
      box.innerHTML = bodyHTML();
    });
  }
  function open() {
    var modal = X.modal({
      wide: true,
      html: '<div class="modal-head"><b>下载管理</b><button class="icon-btn sm" data-close="1"><svg class="ico"><use href="#i-close"></use></svg></button></div>' +
        '<div class="modal-body"><div id="dlModalBody"></div></div>',
      onMount: function (m) {
        m.querySelector('[data-close]').onclick = function () { X.closeModal(); };
        var box = m.querySelector('#dlModalBody');
        renderInto(box);
        var off = subscribe(function () {
          if (!box || !box.isConnected) { try { off(); } catch (e) {} return; }
          box.innerHTML = bodyHTML();
        });
      }
    });
    return modal;
  }
  function settingsRender(page) {
    if (!page) return;
    var loc = X.Local ? X.Local.config() : { playDir: '', downloadDir: '' };
    page.innerHTML = '<div class="dl-set"><h3>下载</h3>' +
      '<div class="dl-set-row"><span>下载文件夹</span><input class="input" readonly value="' + X.attr(loc.downloadDir || '') + '" placeholder="默认系统下载文件夹"><button class="btn small" data-set-dl="pick-download" type="button">选择</button></div>' +
      '<div class="dl-set-row"><span>写入封面歌词</span><button class="switch ' + (X.cfg().downloadTag !== false ? 'on' : '') + '" data-set-dl="tag" type="button"></button></div>' +
      '<div class="dl-set-row"><span>本地音乐文件夹</span><input class="input" readonly value="' + X.attr(loc.playDir || '') + '" placeholder="默认下载文件夹"><button class="btn small" data-set-dl="pick-local" type="button">选择</button></div>' +
      '<div class="dl-set-row"><span>下载管理</span><button class="btn small" data-set-dl="open" type="button">打开</button></div>' +
      '</div>';
    page.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-set-dl]');
      if (!btn) return;
      var act = btn.getAttribute('data-set-dl');
      if (act === 'open') { open(); return; }
      if (act === 'tag') {
        var on = btn.classList.toggle('on');
        X.saveCfg({ downloadTag: on });
        X.toast(on ? '下载时写入封面与歌词' : '下载只保留音频');
        return;
      }
      if (!X.Local || !X.Local.available()) { X.toast('仅桌面版支持选择文件夹', 'err'); return; }
      if (act === 'pick-download') {
        X.Local.pickFolder('download').then(function (dir) { if (dir) { settingsRender(page); X.toast('下载文件夹已更新'); } });
      } else if (act === 'pick-local') {
        X.Local.pickFolder('play').then(function (dir) { if (dir) { settingsRender(page); X.toast('本地音乐文件夹已更新'); } });
      }
    });
  }

  window.XY = window.XY || {};
  XY.Downloads = {
    available: available, add: add, refresh: refresh, open: open,
    render: renderInto, subscribe: subscribe, tasks: function () { return store.tasks; },
    isBusy: function () { return !!store.busy; }, fmtSize: fmtSize
  };

  try {
    if (X.registerRoute) X.registerRoute({ re: /^\/downloads$/, view: 'downloads', title: '下载', nav: '' });
    window.Views = window.Views || {};
    window.Views.downloads = pageView;
    if (X.registerSettingsTab) X.registerSettingsTab({ id: 'downloads', name: '下载', icon: 'i-download', render: settingsRender });
  } catch (e) {}
})();
