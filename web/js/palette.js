/* Undula · 命令面板（⌘K / Ctrl+K）：让所有页面与歌曲都能键盘直达，界面可以更干净 */
(function () {
  'use strict';
  var X = window.XY;
  var host = null, input = null, listEl = null, timer = null, items = [], cursor = 0, searchToken = 0;

  var PAGES = [
    { name: '发现', en: 'HOME', href: '#/' },
    { name: '搜索', en: 'SEARCH', href: '#/search' },
    { name: '歌词', en: 'LYRICS', href: '#/lyrics' },
    { name: '我的', en: 'ME', href: '#/me' },
    { name: '更多', en: 'MORE', href: '#/more' },
    { name: '收藏', en: 'LIKED', href: '#/favorites' },
    { name: '每日推荐', en: 'DAILY', href: '#/daily' },
    { name: '本地音乐', en: 'LOCAL', href: '#/local' },
    { name: '云盘', en: 'CLOUD', href: '#/cloud' },
    { name: '榜单', en: 'TOPLIST', href: '#/rank' },
    { name: '电台', en: 'RADIO', href: '#/radio' },
    { name: '视频', en: 'VIDEO', href: '#/video' },
    { name: '播客', en: 'PODCAST', href: '#/podcast' },
    { name: '最近播放', en: 'RECENT', href: '#/recent' },
    { name: '设置', en: 'SETTINGS', href: '#/settings' },
    { name: '功能大全', en: 'FEATURES', href: '#/features' },
    { name: '接口中心', en: 'API', href: '#/api' }
  ];

  function ensure() {
    if (host) return;
    host = document.createElement('div');
    host.className = 'palette';
    host.innerHTML = '<div class="pal-mask"></div>' +
      '<div class="pal-box" role="dialog" aria-modal="true">' +
      '<div class="pal-input"><svg class="ico"><use href="#i-search"></use></svg>' +
      '<input id="palInput" placeholder="搜索歌曲，或输入页面名…" autocomplete="off" spellcheck="false">' +
      '<kbd>ESC</kbd></div><div class="pal-list" id="palList"></div></div>';
    document.body.appendChild(host);
    input = host.querySelector('#palInput');
    listEl = host.querySelector('#palList');
    host.querySelector('.pal-mask').onclick = close;
    input.oninput = onInput;
    input.onkeydown = onKey;
    host.onclick = function (e) {
      var row = e.target.closest('[data-pal]');
      if (row) activate(Number(row.getAttribute('data-pal')));
    };
  }

  function open() {
    ensure();
    host.classList.add('on');
    document.documentElement.classList.add('pal-open');
    input.value = '';
    cursor = 0;
    render(PAGES.slice(0, 8).map(function (p) { return { type: 'page', name: p.name, en: p.en, href: p.href }; }));
    setTimeout(function () { input.focus(); }, 30);
  }
  function close() {
    if (!host) return;
    host.classList.remove('on');
    document.documentElement.classList.remove('pal-open');
    if (input) input.blur();
  }
  function isOpen() { return !!(host && host.classList.contains('on')); }

  function render(list) {
    items = list;
    cursor = Math.min(cursor, Math.max(0, items.length - 1));
    if (!items.length) { listEl.innerHTML = '<div class="pal-empty">没有找到匹配项</div>'; return; }
    var html = '', group = '';
    items.forEach(function (it, i) {
      if (it.type !== group) {
        group = it.type;
        html += '<div class="pal-group">' + (group === 'page' ? '页面' : '歌曲') + '</div>';
      }
      html += '<div class="pal-item' + (i === cursor ? ' on' : '') + '" data-pal="' + i + '">' +
        '<span class="pal-name">' + X.esc(it.name) + '</span>' +
        '<span class="pal-meta">' + X.esc(it.type === 'page' ? it.en : (it.artist || '')) + '</span></div>';
    });
    listEl.innerHTML = html;
  }

  function localPages(q) {
    var k = q.trim().toLowerCase();
    return PAGES.filter(function (p) {
      return !k || p.name.toLowerCase().indexOf(k) >= 0 || p.en.toLowerCase().indexOf(k) >= 0 || p.href.indexOf(k) >= 0;
    }).slice(0, 6).map(function (p) { return { type: 'page', name: p.name, en: p.en, href: p.href }; });
  }

  function onInput() {
    var q = input.value.trim();
    cursor = 0;
    if (!q) { render(localPages('')); return; }
    var pages = localPages(q);
    render(pages);
    if (q.length < 2) return;
    var token = ++searchToken;
    clearTimeout(timer);
    timer = setTimeout(function () {
      if (!window.API) return;
      API.api('/search', { keywords: q, type: 1, limit: 6, timestamp: Date.now() }).then(function (body) {
        if (token !== searchToken || !isOpen()) return;
        var songs = (body && body.result && body.result.songs) || [];
        var mapped = songs.map(function (s) {
          return {
            type: 'song', id: s.id, name: s.name,
            artist: (s.artists || s.ar || []).map(function (a) { return a.name; }).join(' / '),
            raw: s
          };
        });
        if (mapped.length) render(pages.concat(mapped));
      }).catch(function () {});
    }, 320);
  }

  function onKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); if (items.length) { cursor = (cursor + 1) % items.length; render(items); } return; }
    if (e.key === 'ArrowUp') { e.preventDefault(); if (items.length) { cursor = (cursor - 1 + items.length) % items.length; render(items); } return; }
    if (e.key === 'Enter') { e.preventDefault(); activate(cursor); }
  }

  function activate(i) {
    var it = items[i];
    if (!it) return;
    if (it.type === 'page') { close(); location.hash = it.href; }
    else if (it.type === 'song') {
      close();
      if (window.Player) Player.playSong(it.raw);
      X.toast('正在播放：' + it.name);
    }
  }

  document.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); open(); }
    else if (e.key === '/' && !isOpen() && document.activeElement && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) {
      e.preventDefault(); open();
    }
  });
  window.addEventListener('blur', function () { if (isOpen()) close(); });

  window.XY = window.XY || {};
  XY.Palette = { open: open, close: close, isOpen: isOpen };
})();
