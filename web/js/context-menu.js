/* Undula v3 · 歌曲右键菜单 / 全局快捷键 / 快捷键设置（interaction-agent 维护）
 * 依赖：XY（core.js）、Player / Fav / Manage / API（运行时）
 *
 * 对外接口：
 *   XY.ContextMenu.open(x, y, song, opts)   直接弹歌曲菜单
 *   XY.ContextMenu.openFor(el, x, y)        按元素解析歌曲后弹菜单
 *   XY.ContextMenu.resolveSong(el)           解析元素对应歌曲（可能返回 Promise）
 *   XY.ContextMenu.close() / isOpen()
 *   XY.registerContextItem({ label, when(ctx), onClick(ctx) }) 追加自定义菜单项
 *   XY.GlobalShortcuts.apply() / format(event) / normalize(str) / defaults
 *   XY.ShortcutSettings.html() / render(page)  给设置弹窗使用的渲染函数
 *
 * 歌曲来源约定（其它模块可选用）：
 *   [data-song]        歌曲 id 或 JSON 字符串
 *   [data-song-json]   JSON 字符串（优先）
 *   [data-song-id]     歌曲 id
 *   [data-song-cover]  标记当前歌曲封面元素（歌词页封面等）
 *   歌曲行 .row[data-i] 通过列表容器 onclick 捕获实际歌曲对象，无需额外标记
 */
(function () {
  'use strict';
  var X = window.XY;
  if (!X) return;

  var DEFAULT_SHORTCUTS = { topWindow: 'Ctrl+Alt+T', favorite: 'Ctrl+Alt+F' };
  var POP_ID = 'context-menu';
  var LONG_PRESS_MS = 1000;
  var LONG_PRESS_MOVE = 6;

  /* ---------- 小工具 ---------- */
  function editable(target) {
    return !!(target && target.closest && target.closest('input,textarea,select,[contenteditable="true"]'));
  }
  function textOf(node) {
    return node ? String(node.textContent || '').trim() : '';
  }
  function getPlayer() { return window.Player || null; }
  function getState() {
    var p = getPlayer();
    return (p && p.state) || {};
  }
  function currentTrack() {
    var p = getPlayer();
    if (!p || !p.current) return null;
    return toSong(p.current());
  }
  function tryParse(str) {
    if (str == null) return null;
    var s = String(str).trim();
    if (!s) return null;
    if (s.charAt(0) === '{' || s.charAt(0) === '[') {
      try { return JSON.parse(s); } catch (e) { return null; }
    }
    return s;
  }
  /* 统一成 { id, name, artist, album, cover, duration }；已是该结构时不重复归一化 */
  function toSong(raw) {
    if (!raw || raw.id == null) return null;
    var p = getPlayer();
    var s = raw;
    var looksNormalized = !raw.ar && !raw.artists && !raw.al && typeof raw.artist === 'string';
    if (!looksNormalized && p && p.normalize) {
      try { s = p.normalize(raw); } catch (e) { s = raw; }
    }
    var album = s.album;
    return {
      id: s.id,
      name: s.name || '未知曲目',
      artist: s.artist || '未知',
      album: typeof album === 'string' ? album : ((album && album.name) || ''),
      cover: s.cover || (album && album.picUrl) || '',
      duration: Number(s.duration || s.dt || 0) || 0
    };
  }

  /* ---------- 元素 → 歌曲 ---------- */
  function surfaceFor(target) {
    if (!target || target.nodeType !== 1) target = target && target.parentElement;
    if (!target || !target.closest) return null;

    var cover = target.closest('.lyr-cover,.lyr-cover-wrap,.lp-cover,.pf-cover,.pb-cover,[data-song-cover],[data-c="cover"]');
    if (cover) return { el: cover, kind: 'cover' };

    var dataSong = target.closest('[data-song]');
    if (dataSong && !editable(target)) return { el: dataSong, kind: 'card' };

    var byId = target.closest('[data-song-id]');
    if (byId && !editable(target)) return { el: byId, kind: 'card' };

    var qrow = target.closest('#queue .row[data-qi], .queue .row[data-qi]');
    if (qrow) return { el: qrow, kind: 'queue' };

    var row = target.closest('.row[data-i]');
    if (row && !row.hasAttribute('data-pid') && row.querySelector('.row-t') && row.querySelector('.row-dur')) {
      return { el: row, kind: 'row' };
    }
    return null;
  }

  function rowHint(row) {
    var t = row.querySelector('.row-t');
    var s = row.querySelector('.row-s');
    var artist = textOf(s).split(' · ')[0] || '';
    return { name: textOf(t), artist: artist };
  }

  function guessFromQueue(row) {
    var queue = getState().queue || [];
    if (!queue.length) return null;
    var hint = rowHint(row);
    for (var i = 0; i < queue.length; i++) {
      var s = queue[i];
      if (!s) continue;
      if (hint.name && s.name === hint.name &&
        (!hint.artist || !s.artist || s.artist.indexOf(hint.artist) >= 0 || hint.artist.indexOf(s.artist) >= 0)) {
        return toSong(s);
      }
    }
    return null;
  }

  /* 歌曲行本身不带数据：找到持有 onclick 的列表容器，用空壳事件让容器把 songs 数组交给
   * 临时的 Player.playList 捕获，从而拿到真实歌曲对象（不触发播放、不产生网络请求）。 */
  function captureRow(row) {
    if (row.__xySong) return row.__xySong;
    var root = row.parentNode;
    while (root && root !== document.body) {
      if (typeof root.onclick === 'function') break;
      root = root.parentNode;
    }
    if (!root || root === document.body || typeof root.onclick !== 'function') return guessFromQueue(row);
    var list = root.__xySongs || null;
    if (!list) {
      var player = getPlayer();
      var orig = player && player.playList;
      var cap = null;
      if (player) {
        player.playList = function (songs, index) { cap = { songs: songs, index: index }; };
      }
      try {
        root.onclick({
          target: row,
          currentTarget: root,
          preventDefault: function () {},
          stopPropagation: function () {},
          stopImmediatePropagation: function () {}
        });
      } catch (e) {
        cap = null;
      } finally {
        if (player && orig !== undefined) player.playList = orig;
      }
      if (cap && cap.songs && cap.songs.length) { root.__xySongs = cap.songs; list = cap.songs; }
    }
    if (list) {
      var idx = Number(row.getAttribute('data-i'));
      var picked = toSong(list[idx]);
      if (picked) { row.__xySong = picked; return picked; }
    }
    return guessFromQueue(row);
  }

  function fetchSong(id) {
    if (!window.API || !API.api) return Promise.resolve(null);
    return API.api('/song/detail', { ids: id }).then(function (body) {
      var raw = body && body.songs && body.songs[0];
      return raw ? toSong(raw) : null;
    }).catch(function () { return null; });
  }

  function resolveSurface(surface) {
    if (!surface) return null;
    var el = surface.el;
    if (surface.kind === 'cover') return currentTrack();
    if (surface.kind === 'queue') {
      var queue = getState().queue || [];
      return toSong(queue[Number(el.getAttribute('data-qi'))]);
    }
    var cached = el.__xySong;
    if (cached) return cached;
    if (surface.kind === 'row') return captureRow(el);

    var raw = el.getAttribute('data-song-json') || el.getAttribute('data-song') || el.getAttribute('data-song-id');
    var parsed = tryParse(raw);
    if (parsed && typeof parsed === 'object') return toSong(parsed);
    if (parsed && /^\d+$/.test(String(parsed))) return fetchSong(parsed);
    return null;
  }

  /* ---------- 收藏状态与操作 ---------- */
  var pendingLike = {};
  function isLiked(id) {
    if (window.API && API.isLoggedIn && API.isLoggedIn()) {
      return !!(window.XY_LIKES && window.XY_LIKES[id]);
    }
    return !!(window.Fav && Fav.has(id));
  }
  function paintLikeState(id, on) {
    var rows = document.querySelectorAll('.row[data-i]');
    Array.prototype.forEach.call(rows, function (row) {
      var s = row.__xySong;
      if (!s || String(s.id) !== String(id)) return;
      var btn = row.querySelector('[data-like]');
      if (!btn) return;
      btn.classList.toggle('on', !!on);
      var use = btn.querySelector('use');
      if (use) use.setAttribute('href', on ? '#i-heart-fill' : '#i-heart');
    });
    var track = getState().track;
    if (track && String(track.id) === String(id)) {
      var pb = document.getElementById('pbLike');
      if (pb) {
        pb.classList.toggle('on', !!on);
        var pbUse = pb.querySelector('use');
        if (pbUse) pbUse.setAttribute('href', on ? '#i-heart-fill' : '#i-heart');
      }
    }
    try { document.dispatchEvent(new CustomEvent('xy:like', { detail: { id: id, liked: !!on } })); } catch (e) {}
  }
  function toggleLike(song) {
    if (!song || song.id == null) return;
    var id = song.id;
    if (pendingLike[id]) return;
    if (!window.API || !API.isLoggedIn || !API.isLoggedIn()) {
      X.toast('登录后才能收藏歌曲', 'err');
      return;
    }
    pendingLike[id] = true;
    var next = !(window.XY_LIKES && window.XY_LIKES[id]);
    API.api('/like', { id: id, like: next }).then(function () {
      delete pendingLike[id];
      window.XY_LIKES = window.XY_LIKES || {};
      window.XY_LIKES[id] = next;
      paintLikeState(id, next);
      X.toast(next ? '已收藏' : '已取消收藏');
    }).catch(function (err) {
      delete pendingLike[id];
      X.toast(X.errText ? X.errText(err) : '操作失败', 'err');
    });
  }

  /* ---------- 歌曲信息弹窗 ---------- */
  function showSongInfo(song) {
    var rows = [
      ['歌曲', song.name || '未知'],
      ['歌手', song.artist || '未知'],
      ['专辑', song.album || '未知'],
      ['时长', song.duration ? X.fmtDur(song.duration) : '未知'],
      ['歌曲 ID', song.id == null ? '未知' : String(song.id)]
    ];
    var meta = rows.map(function (r) {
      return '<div class="xy-info-row"><span class="xy-info-k">' + X.esc(r[0]) + '</span><span class="xy-info-v">' + X.esc(r[1]) + '</span></div>';
    }).join('');
    X.modal({
      html: '<div class="modal-head"><b>歌曲信息</b><button class="icon-btn sm" data-close="1"><svg class="ico"><use href="#i-close"></use></svg></button></div>' +
        '<div class="modal-body"><div class="xy-songinfo">' + X.cover(song.cover || '', { size: 220, title: song.name }) +
        '<div class="xy-songinfo-meta"><b class="xy-songinfo-title">' + X.esc(song.name || '') + '</b>' +
        '<div class="xy-songinfo-sub">' + X.esc(song.artist || '') + '</div>' + meta + '</div></div></div>',
      onMount: function (m) {
        var close = m.querySelector('[data-close]');
        if (close) close.onclick = function () { X.closeModal(); };
      }
    });
  }

  /* ---------- 菜单项 ---------- */
  var ACTIONS = {
    like: function (song) { toggleLike(song); },
    info: function (song) { showSongInfo(song); },
    queue: function (song) { if (getPlayer()) getPlayer().addToQueue(song); },
    fav: function (song) { if (window.Manage) window.Manage.addToPlaylist(song); },
    download: function (song) { if (getPlayer()) getPlayer().downloadSong(song); }
  };

  function extensionItems(kind) {
    var list = window.XY_CONTEXT_ITEMS || [];
    var out = [];
    list.forEach(function (item, i) {
      if (!item || !item.label) return;
      if (item.kind && item.kind !== 'all' && item.kind !== kind) return;
      var fn = item.onClick || item.action;
      if (typeof fn !== 'function') return;
      out.push({ id: 'ext' + i, label: item.label, action: fn });
    });
    return out;
  }

  function buildItems(song, opts) {
    var liked = isLiked(song.id);
    var items = [
      { id: 'like', label: liked ? '取消收藏' : '收藏', action: ACTIONS.like },
      { id: 'info', label: '歌曲信息', action: ACTIONS.info }
    ];
    if (opts.allowQueue !== false) items.push({ id: 'queue', label: '加入播放队列', action: ACTIONS.queue });
    items.push({ id: 'fav', label: '收藏到歌单', action: ACTIONS.fav });
    items.push({ id: 'download', label: '下载', action: ACTIONS.download });
    var ext = extensionItems(opts.kind || 'song');
    if (ext.length) {
      items.push({ id: '__sep', separator: true });
      items = items.concat(ext);
    }
    return items;
  }

  /* ---------- 菜单 DOM ---------- */
  var menuEl = null;
  var menuContext = null;
  var closeTimer = null;

  function menuHTML(song, items, opts) {
    var head = '';
    if (opts.head !== false) {
      head = '<div class="xy-pop-head"><b>' + X.esc(song.name || '') + '</b><span>' + X.esc(song.artist || '') + '</span></div>';
    }
    var list = items.map(function (item) {
      if (item.separator) return '<div class="xy-pop-sep"></div>';
      return '<button type="button" role="menuitem" class="xy-pop-item" data-xact="' + X.attr(item.id) + '">' + X.esc(item.label) + '</button>';
    }).join('');
    return head + '<div class="xy-pop-list">' + list + '</div>';
  }

  function ensureMenu() {
    if (menuEl) {
      if (!menuEl.parentNode) document.body.appendChild(menuEl);
      return menuEl;
    }
    menuEl = document.createElement('div');
    menuEl.className = 'xy-pop xy-cm';
    menuEl.setAttribute('role', 'menu');
    menuEl.setAttribute('tabindex', '-1');
    menuEl.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    menuEl.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-xact]');
      if (!btn || !menuContext) return;
      var id = btn.getAttribute('data-xact');
      var ctx = menuContext;
      var picked = null;
      for (var i = 0; i < ctx.items.length; i++) {
        if (ctx.items[i].id === id) { picked = ctx.items[i]; break; }
      }
      if (!picked || !picked.action) return;
      closeMenu();
      setTimeout(function () {
        try { picked.action(ctx.song, { kind: ctx.kind, sourceEl: ctx.sourceEl }); }
        catch (err) { X.toast(X.errText ? X.errText(err) : '操作失败', 'err'); }
      }, 40);
    });
    menuEl.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.preventDefault(); closeMenu(); return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        var nodes = menuEl.querySelectorAll('.xy-pop-item:not([disabled])');
        if (!nodes.length) return;
        var idx = Array.prototype.indexOf.call(nodes, document.activeElement);
        var next = e.key === 'ArrowDown' ? (idx + 1) % nodes.length : (idx <= 0 ? nodes.length - 1 : idx - 1);
        nodes[next].focus();
      }
    });
    document.body.appendChild(menuEl);
    return menuEl;
  }

  function placePop(pop, x, y) {
    pop.style.left = '0px';
    pop.style.top = '0px';
    var w = pop.offsetWidth;
    var h = pop.offsetHeight;
    var vw = window.innerWidth;
    var vh = window.innerHeight;
    var pad = 8;
    var left = x;
    var top = y;
    if (left + w + pad > vw) left = Math.max(pad, vw - w - pad);
    if (left < pad) left = pad;
    if (top + h + pad > vh) {
      var up = y - h - 12;
      top = up >= pad ? up : Math.max(pad, vh - h - pad);
    }
    pop.style.left = Math.round(left) + 'px';
    pop.style.top = Math.round(top) + 'px';
  }

  function closeMenu(immediate) {
    clearTimeout(closeTimer);
    menuContext = null;
    if (!menuEl) return;
    menuEl.classList.remove('open');
    if (immediate) {
      if (menuEl.parentNode) menuEl.parentNode.removeChild(menuEl);
      return;
    }
    closeTimer = setTimeout(function () {
      if (menuEl && menuEl.parentNode) menuEl.parentNode.removeChild(menuEl);
    }, 140);
  }
  function isOpen() {
    return !!(menuEl && menuEl.parentNode && menuEl.classList.contains('open'));
  }

  function openAt(x, y, song, opts) {
    opts = opts || {};
    var s = toSong(song);
    if (!s) return false;
    closeMenu(true);
    var items = buildItems(s, opts);
    var pop = ensureMenu();
    clearTimeout(closeTimer);
    pop.innerHTML = menuHTML(s, items, opts);
    pop.classList.remove('open');
    menuContext = { song: s, items: items, kind: opts.kind || 'song', sourceEl: opts.sourceEl || null };
    placePop(pop, x, y);
    requestAnimationFrame(function () { pop.classList.add('open'); });
    try { document.dispatchEvent(new CustomEvent('xy:pop-open', { detail: { id: POP_ID } })); } catch (e) {}
    return true;
  }

  function openForSurface(surface, x, y) {
    var song = resolveSurface(surface);
    var opts = {
      kind: surface.kind,
      allowQueue: surface.kind !== 'cover',
      sourceEl: surface.el
    };
    if (song && typeof song.then === 'function') {
      song.then(function (s) {
        if (s) openAt(x, y, s, opts);
        else X.toast('未能识别这首歌', 'err', 1600);
      });
      return true;
    }
    if (!song) {
      X.toast('未能识别这首歌，请刷新页面后重试', 'err', 1800);
      return false;
    }
    return openAt(x, y, song, opts);
  }

  /* ---------- 右键 / 长按 ---------- */
  var lp = null;
  var lpTimer = null;
  var suppressClickUntil = 0;

  function cancelLongPress() {
    if (lpTimer) { clearTimeout(lpTimer); lpTimer = null; }
    lp = null;
  }

  function onContextMenu(e) {
    if (editable(e.target)) return;
    if (menuEl && menuEl.contains(e.target)) { e.preventDefault(); return; }
    var surface = surfaceFor(e.target);
    if (!surface) {
      if (isOpen()) closeMenu();
      return;
    }
    e.preventDefault();
    cancelLongPress();
    var x = e.clientX;
    var y = e.clientY;
    if (!x && !y) {
      var rect = surface.el.getBoundingClientRect();
      x = rect.left + Math.min(140, Math.max(16, rect.width / 2));
      y = rect.top + Math.min(32, Math.max(16, rect.height / 2));
    }
    openForSurface(surface, x, y);
  }

  function onPointerDown(e) {
    if (menuEl && menuEl.parentNode && !menuEl.contains(e.target)) closeMenu();
    if (e.button != null && e.button !== 0) return;
    if (editable(e.target)) return;
    var surface = surfaceFor(e.target);
    if (!surface) { cancelLongPress(); return; }
    if (e.target.closest('button,input,textarea,select') && !e.target.closest('[data-song]')) {
      cancelLongPress();
      return;
    }
    cancelLongPress();
    lp = { surface: surface, x: e.clientX, y: e.clientY };
    lpTimer = setTimeout(function () {
      var ctx = lp;
      lp = null;
      lpTimer = null;
      if (!ctx) return;
      suppressClickUntil = Date.now() + 900;
      if (!ctx.surface.el.isConnected) return;
      openForSurface(ctx.surface, ctx.x, ctx.y);
    }, LONG_PRESS_MS);
  }

  function onPointerMove(e) {
    if (!lp) return;
    if (Math.abs(e.clientX - lp.x) > LONG_PRESS_MOVE || Math.abs(e.clientY - lp.y) > LONG_PRESS_MOVE) {
      cancelLongPress();
    }
  }

  function onPointerUp() {
    cancelLongPress();
  }

  function onClickCapture(e) {
    if (!suppressClickUntil) return;
    if (Date.now() > suppressClickUntil) { suppressClickUntil = 0; return; }
    suppressClickUntil = 0;
    e.preventDefault();
    e.stopPropagation();
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();
  }

  function onKeyDown(e) {
    if (e.key === 'Escape' && isOpen()) { e.preventDefault(); closeMenu(); }
  }

  document.addEventListener('contextmenu', onContextMenu, true);
  document.addEventListener('pointerdown', onPointerDown, true);
  document.addEventListener('pointermove', onPointerMove, true);
  document.addEventListener('pointerup', onPointerUp, true);
  document.addEventListener('pointercancel', onPointerUp, true);
  document.addEventListener('click', onClickCapture, true);
  document.addEventListener('keydown', onKeyDown, true);
  document.addEventListener('scroll', function () { if (isOpen()) closeMenu(); }, true);
  document.addEventListener('xy:pop-open', function (e) {
    if (e && e.detail && e.detail.id !== POP_ID && isOpen()) closeMenu();
  });
  window.addEventListener('resize', function () { if (isOpen()) closeMenu(); }, true);
  window.addEventListener('blur', function () { if (isOpen()) closeMenu(); });

  /* ---------- 快捷键配置（渲染层） ---------- */
  function desktopApi() {
    var d = window.xyDesktop;
    return (d && d.shortcuts) || null;
  }
  function cfgShortcuts() {
    var cfg = (X.cfg() && X.cfg().shortcuts) || {};
    return {
      topWindow: cfg.topWindow || DEFAULT_SHORTCUTS.topWindow,
      favorite: cfg.favorite || DEFAULT_SHORTCUTS.favorite
    };
  }
  function keyFromEvent(e) {
    var code = e.code || '';
    if (/^Key[A-Z]$/.test(code)) return code.slice(3);
    if (/^Digit[0-9]$/.test(code)) return code.slice(5);
    if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) return code;
    var map = {
      Space: 'Space', Enter: 'Enter', NumpadEnter: 'Enter', Tab: 'Tab', Escape: 'Esc',
      Backspace: 'Backspace', Delete: 'Delete', Insert: 'Insert', Home: 'Home', End: 'End',
      PageUp: 'PageUp', PageDown: 'PageDown', ArrowUp: 'Up', ArrowDown: 'Down',
      ArrowLeft: 'Left', ArrowRight: 'Right', Minus: '-', Equal: '=', BracketLeft: '[',
      BracketRight: ']', Semicolon: ';', Quote: 'QUOTE', Comma: ',', Period: '.',
      Slash: '/', Backslash: 'BACKSLASH', Backquote: 'BACKQUOTE'
    };
    if (map[code]) {
      if (map[code] === 'QUOTE') return String.fromCharCode(39);
      if (map[code] === 'BACKSLASH') return String.fromCharCode(92);
      if (map[code] === 'BACKQUOTE') return String.fromCharCode(96);
      return map[code];
    }
    if (e.key && e.key.length === 1 && /[a-z0-9]/i.test(e.key)) return e.key.toUpperCase();
    return '';
  }
  function eventCombo(e) {
    if (!e) return '';
    var mods = [];
    if (e.ctrlKey) mods.push('Ctrl');
    if (e.altKey) mods.push('Alt');
    if (e.shiftKey) mods.push('Shift');
    if (e.metaKey) mods.push('Meta');
    var key = keyFromEvent(e);
    if (!key || !mods.length) return '';
    return mods.concat([key]).join('+');
  }
  var KEY_NAMES = {
    ESC: 'Esc', ESCAPE: 'Esc', RETURN: 'Enter', SPACE: 'Space', TAB: 'Tab',
    UP: 'Up', DOWN: 'Down', LEFT: 'Left', RIGHT: 'Right', ARROWUP: 'Up', ARROWDOWN: 'Down',
    ARROWLEFT: 'Left', ARROWRIGHT: 'Right', PAGEUP: 'PageUp', PAGEDOWN: 'PageDown',
    BACKSPACE: 'Backspace', DELETE: 'Delete', INSERT: 'Insert', HOME: 'Home', END: 'End'
  };
  function normalizeKeyName(rawKey) {
    var k = String(rawKey || '').trim();
    if (!k) return '';
    if (/^[a-z]$/i.test(k)) return k.toUpperCase();
    if (/^[0-9]$/.test(k)) return k;
    if (/^f([1-9]|1[0-9]|2[0-4])$/i.test(k)) return 'F' + k.slice(1);
    var up = k.toUpperCase();
    if (KEY_NAMES[up]) return KEY_NAMES[up];
    if (k.length === 1 && k !== ' ' && k.charCodeAt(0) >= 33 && k.charCodeAt(0) <= 126) return k;
    return '';
  }
  function normalizeCombo(str) {
    var s = String(str == null ? '' : str).trim();
    if (!s) return '';
    var parts = s.split('+');
    var flags = {};
    var key = '';
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i].trim();
      if (!p) continue;
      var low = p.toLowerCase();
      if (low === 'ctrl' || low === 'control' || low === 'cmdorctrl' || low === 'commandorcontrol') {
        flags.ctrl = true;
      } else if (low === 'alt' || low === 'option' || low === 'opt') {
        flags.alt = true;
      } else if (low === 'shift') {
        flags.shift = true;
      } else if (low === 'meta' || low === 'super' || low === 'cmd' || low === 'command' || low === 'win') {
        flags.meta = true;
      } else {
        key = normalizeKeyName(p);
      }
    }
    var labels = [];
    if (flags.ctrl) labels.push('Ctrl');
    if (flags.alt) labels.push('Alt');
    if (flags.shift) labels.push('Shift');
    if (flags.meta) labels.push('Meta');
    if (!key || !labels.length) return '';
    return labels.concat([key]).join('+');
  }
  function matchCombo(e, combo) {
    var want = normalizeCombo(combo);
    if (!want) return false;
    return eventCombo(e) === want;
  }

  /* 主窗口置顶 + 唤起：统一走 win-agent 在 preload 暴露的 window.xyDesktop.win 通道，
   * 本模块不直接调用 setAlwaysOnTop，避免与其 xy:always-on-top 通道冲突。 */
  function raiseMainWindow() {
    var d = window.xyDesktop || {};
    var win = d.win;
    if (win && (win.setAlwaysOnTop || win.show || win.focus)) {
      try { if (win.setAlwaysOnTop) win.setAlwaysOnTop('main', true); } catch (e) {}
      try { if (win.show) win.show(); } catch (e) {}
      try { if (win.focus) win.focus(); } catch (e) {}
      return true;
    }
    X.toast('主窗口置顶并唤起需桌面版');
    return false;
  }

  function applyDesktop(silent) {
    var cfg = cfgShortcuts();
    var api = desktopApi();
    if (!api || !api.apply) {
      if (!silent) X.toast('已保存；全局快捷键需桌面版生效');
      return Promise.resolve(null);
    }
    return api.apply(cfg).then(function (res) {
      if (!res || res.ok) {
        if (!silent) X.toast('快捷键已保存');
        return res;
      }
      var bad = (res.results || []).filter(function (r) { return !r.ok; }).map(function (r) { return r.accelerator; });
      if (!silent) X.toast('快捷键注册失败：' + (bad.join('、') || '未知') + '，可能已被其它程序占用', 'err', 3200);
      return res;
    }).catch(function () {
      if (!silent) X.toast('快捷键保存失败', 'err');
      return null;
    });
  }

  function saveKind(kind, value) {
    var combo = normalizeCombo(value);
    if (!combo) { X.toast('快捷键格式不正确，示例：Ctrl+Alt+X', 'err'); return ''; }
    var next = cfgShortcuts();
    if (kind === 'top') next.topWindow = combo;
    else next.favorite = combo;
    if (next.topWindow === next.favorite) { X.toast('两个快捷键不能相同', 'err'); return ''; }
    X.saveCfg({ shortcuts: next });
    applyDesktop(false);
    return combo;
  }
  function shortcutValue(kind) {
    var cfg = cfgShortcuts();
    return kind === 'top' ? cfg.topWindow : cfg.favorite;
  }

  function bindRecord(input, kind) {
    if (input.__xyRecording) return;
    input.__xyRecording = true;
    var old = input.value;
    input.classList.add('recording');
    input.value = '按下快捷键…';
    function cleanup() {
      input.__xyRecording = false;
      input.classList.remove('recording');
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onOutside, true);
    }
    function finish(combo, cancelled) {
      cleanup();
      if (cancelled || !combo) { input.value = old; return; }
      input.value = combo;
      var saved = saveKind(kind, combo);
      if (!saved) input.value = shortcutValue(kind);
    }
    function onKey(e) {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') { finish('', true); return; }
      var combo = eventCombo(e);
      if (!combo) return;
      finish(combo, false);
    }
    function onOutside(e) {
      if (e.target === input) return;
      finish('', true);
    }
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onOutside, true);
  }

  function shortcutRow(label, id, kind, value, tip) {
    return '<div class="field xy-key-field"><label>' + X.esc(label) + '</label>' +
      '<div class="xy-keyrow">' +
      '<input class="input xy-key-input" id="' + id + '" data-key="' + kind + '" value="' + X.attr(value) + '" placeholder="Ctrl+Alt+X" spellcheck="false" autocomplete="off">' +
      '<button class="btn small" type="button" data-record="' + kind + '">录制</button>' +
      '<button class="btn small" type="button" data-reset="' + kind + '">默认</button>' +
      '</div><div class="hint xy-key-hint">' + X.esc(tip) + '</div></div>';
  }
  function shortcutSettingsHTML() {
    var cfg = cfgShortcuts();
    return '<div class="xy-set">' +
      shortcutRow('主窗口置顶并唤起', 'xyKeyTop', 'top', cfg.topWindow, '在任意窗口按下后，主窗口强制置顶并唤起；最小化时自动恢复。') +
      shortcutRow('收藏当前媒体', 'xyKeyFav', 'favorite', cfg.favorite, '按下后收藏正在播放的歌曲。') +
      '<p class="hint xy-key-hint">格式：Ctrl+Alt+X（至少包含一个修饰键，也可点「录制」直接按键）' +
      (desktopApi() ? '' : '；全局快捷键需桌面版，网页版仅在本页生效') + '</p></div>';
  }
  function commitShortcutInput(input) {
    if (!input || input.__xyRecording) return;
    var kind = input.getAttribute('data-key');
    var current = shortcutValue(kind);
    var combo = normalizeCombo(input.value);
    if (!combo) {
      input.value = current;
      X.toast('快捷键格式不正确，示例：Ctrl+Alt+X', 'err');
      return;
    }
    if (combo !== current) {
      var saved = saveKind(kind, combo);
      if (!saved) { input.value = current; return; }
    }
    input.value = combo;
  }
  function resetShortcut(kind, input) {
    var def = kind === 'top' ? DEFAULT_SHORTCUTS.topWindow : DEFAULT_SHORTCUTS.favorite;
    var saved = saveKind(kind, def);
    if (saved) {
      if (input) input.value = saved;
      X.toast('已恢复默认快捷键');
    }
  }
  function bindShortcutSettings(root) {
    if (!root || root.__xyShortcutBound) return;
    root.__xyShortcutBound = true;
    Array.prototype.forEach.call(root.querySelectorAll('.xy-key-input'), function (input) {
      input.__xyKeyBound = true;
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); input.blur(); }
      });
      input.addEventListener('focusout', function () { commitShortcutInput(input); });
    });
    root.addEventListener('click', function (e) {
      var rec = e.target.closest('[data-record]');
      if (rec) {
        var kind = rec.getAttribute('data-record');
        var input = root.querySelector('.xy-key-input[data-key="' + kind + '"]');
        if (input) bindRecord(input, kind);
        return;
      }
      var reset = e.target.closest('[data-reset]');
      if (reset) resetShortcut(reset.getAttribute('data-reset'), root.querySelector('.xy-key-input[data-key="' + reset.getAttribute('data-reset') + '"]'));
    });
  }
  /* 若其它模块只把 shortcutSettingsHTML() 的字符串塞进设置页（没有调用 render(元素)），
   * 下面的全局委托仍能让输入框 / 录制 / 默认按钮生效。 */
  document.addEventListener('focusout', function (e) {
    var input = e.target;
    if (!input || !input.classList || !input.classList.contains('xy-key-input') || input.__xyKeyBound) return;
    commitShortcutInput(input);
  }, true);
  document.addEventListener('change', function (e) {
    var input = e.target;
    if (!input || !input.classList || !input.classList.contains('xy-key-input') || input.__xyKeyBound) return;
    commitShortcutInput(input);
  }, true);
  document.addEventListener('click', function (e) {
    if (!e.target || !e.target.closest) return;
    var rec = e.target.closest('[data-record]');
    if (rec) {
      var field = rec.closest('.xy-key-field');
      var input = field && field.querySelector('.xy-key-input');
      if (input && !input.__xyKeyBound) bindRecord(input, rec.getAttribute('data-record'));
      return;
    }
    var reset = e.target.closest('[data-reset]');
    if (reset) {
      var field2 = reset.closest('.xy-key-field');
      var input2 = field2 && field2.querySelector('.xy-key-input');
      if (input2 && input2.__xyKeyBound) return;
      resetShortcut(reset.getAttribute('data-reset'), input2);
    }
  });
  function renderShortcutSettings(page) {
    var html = shortcutSettingsHTML();
    if (typeof page === 'string') return html;
    if (page && page.nodeType === 1) {
      page.innerHTML = html;
      bindShortcutSettings(page);
      return html;
    }
    return html;
  }

  if (X.registerSettingsTab) {
    X.registerSettingsTab({
      id: 'shortcuts',
      name: '快捷键',
      icon: 'i-keyboard',
      render: renderShortcutSettings
    });
  }

  /* ---------- 桌面全局快捷键接入 ---------- */
  function bootShortcuts() {
    var api = desktopApi();
    var isElectron = !!(window.__APP_BOOT__ && window.__APP_BOOT__.isElectron);
    if (api && api.onFavorite) {
      try {
        api.onFavorite(function () {
          var track = getState().track;
          if (track && getPlayer() && getPlayer().likeCurrent) getPlayer().likeCurrent();
          else X.toast('当前没有正在播放的媒体');
        });
      } catch (e) {}
    }
    if (api && api.onTop) {
      try {
        api.onTop(function () { raiseMainWindow(); });
      } catch (e) {}
    }
    if (isElectron || api) applyDesktop(true);
    document.addEventListener('keydown', function (e) {
      if (isElectron) return;
      if (e.repeat || editable(e.target)) return;
      var cfg = cfgShortcuts();
      if (matchCombo(e, cfg.favorite)) {
        e.preventDefault();
        var track = getState().track;
        if (track && getPlayer() && getPlayer().likeCurrent) getPlayer().likeCurrent();
        else X.toast('当前没有正在播放的媒体');
        return;
      }
      if (matchCombo(e, cfg.topWindow)) {
        e.preventDefault();
        X.toast('主窗口置顶并唤起需桌面版');
      }
    });
  }

  X.ContextMenu = {
    open: openAt,
    openFor: function (el, x, y) {
      var surface = el && el.__xySurface ? el.__xySurface : surfaceFor(el);
      if (!surface) return false;
      return openForSurface(surface, x, y);
    },
    resolveSong: function (el) {
      var surface = el && el.__xySurface ? el.__xySurface : surfaceFor(el);
      if (!surface) return null;
      return resolveSurface(surface);
    },
    surfaceFor: surfaceFor,
    close: closeMenu,
    isOpen: isOpen,
    toSong: toSong
  };
  X.GlobalShortcuts = {
    apply: function () { return applyDesktop(false); },
    applySilent: function () { return applyDesktop(true); },
    format: eventCombo,
    normalize: normalizeCombo,
    save: saveKind,
    defaults: DEFAULT_SHORTCUTS,
    value: shortcutValue,
    raiseMainWindow: raiseMainWindow
  };
  X.ShortcutSettings = { html: shortcutSettingsHTML, render: renderShortcutSettings };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootShortcuts);
  else bootShortcuts();
})();
