/* Undula · 本地音乐：用户自选「音频播放文件夹」，扫描后可直接播放
 * - 默认读取下载文件夹（设置项 localFolder 可改），扫描时通过主进程 music-metadata 读封面与歌词标签
 * - 播放走 /xy-media?path=<绝对路径>，由主进程做目录白名单校验
 */
(function () {
  'use strict';
  var X = window.XY;
  var LKEY = 'undula.local.v1';
  var cache = X.readJSON(LKEY, null) || { tracks: [], scannedAt: 0, playDir: '', downloadDir: '' };
  if (!cache.tracks) cache.tracks = [];
  if (typeof cache.playDir !== 'string') cache.playDir = '';
  if (typeof cache.downloadDir !== 'string') cache.downloadDir = '';

  function api() {
    return (window.xyDesktop && window.xyDesktop.media) ? window.xyDesktop.media : null;
  }
  function available() { return !!api(); }
  function cfg() { return (X.cfg && X.cfg()) || {}; }

  function config() {
    var c = cfg();
    return {
      playDir: String(c.localFolder || cache.playDir || ''),
      downloadDir: String(c.downloadFolder || cache.downloadDir || '')
    };
  }
  function tracks() { return cache.tracks || []; }
  function persist() {
    try { X.persist(LKEY, cache); } catch (e) {}
  }
  function save(patch) {
    cache = Object.assign({}, cache, patch || {});
    persist();
    return cache;
  }

  /* 与主进程媒体配置双向对齐（设置页改文件夹后这里也跟着变） */
  function refresh() {
    var a = api();
    if (!a || !a.config) return Promise.resolve(config());
    return a.config().then(function (main) {
      main = main || {};
      var next = config();
      if (!next.playDir && main.playDir) cache.playDir = String(main.playDir);
      if (!next.downloadDir && main.downloadDir) cache.downloadDir = String(main.downloadDir);
      persist();
      return config();
    }).catch(function () { return config(); });
  }

  function defaults() {
    var a = api();
    if (!a || !a.defaults) return Promise.resolve({ downloads: '', music: '' });
    return a.defaults().catch(function () { return { downloads: '', music: '' }; });
  }

  /* 播放目录：设置 localFolder > 主进程 playDir > 主进程 downloadDir > 系统下载文件夹 */
  function resolvePlayDir() {
    var cur = config().playDir;
    if (cur) return Promise.resolve(cur);
    var a = api();
    if (!a) return Promise.resolve('');
    var mainP = a.config ? a.config().catch(function () { return {}; }) : Promise.resolve({});
    var defP = a.defaults ? a.defaults().catch(function () { return {}; }) : Promise.resolve({});
    return Promise.all([mainP, defP]).then(function (res) {
      var main = res[0] || {};
      var def = res[1] || {};
      return String(main.playDir || main.downloadDir || def.downloads || def.music || '');
    });
  }

  function pickFolder(kind) {
    var a = api();
    if (!a) return Promise.resolve('');
    return a.pickFolder(kind).then(function (dir) {
      if (!dir) return '';
      if (kind === 'play') {
        cache.playDir = dir;
        if (X.saveCfg) { try { X.saveCfg({ localFolder: dir }); } catch (e) {} }
      } else {
        cache.downloadDir = dir;
        if (X.saveCfg) { try { X.saveCfg({ downloadFolder: dir }); } catch (e) {} }
      }
      persist();
      try { document.dispatchEvent(new CustomEvent('xy:media-config', { detail: config() })); } catch (e) {}
      return dir;
    });
  }

  function scan(dir) {
    var a = api();
    if (!a) return Promise.reject(new Error('仅桌面版支持本地音乐'));
    var dirP = dir ? Promise.resolve(String(dir)) : resolvePlayDir();
    return dirP.then(function (target) {
      target = String(target || '');
      if (!target) throw new Error('请先在设置里选择音频播放文件夹');
      return a.scan(target).then(function (list) {
        cache = {
          tracks: list || [],
          scannedAt: Date.now(),
          playDir: target,
          downloadDir: cache.downloadDir || ''
        };
        if (X.saveCfg && cfg().localFolder !== target) { try { X.saveCfg({ localFolder: target }); } catch (e) {} }
        persist();
        try { document.dispatchEvent(new CustomEvent('xy:local-scan', { detail: { count: cache.tracks.length, dir: target } })); } catch (e) {}
        return cache.tracks;
      });
    });
  }

  function toSong(t) {
    return {
      id: 'local:' + t.path,
      name: t.name || t.file,
      artist: t.artist || '本地文件',
      album: t.album || '',
      duration: t.duration || 0,
      cover: t.cover || '',
      lyric: t.lyric || '',
      wordLyric: t.wordLyric || '',
      translation: t.translation || '',
      local: true,
      url: t.url || ('/xy-media?path=' + encodeURIComponent(t.path))
    };
  }
  function songs() { return tracks().map(toSong); }

  function playAt(i) {
    var list = songs();
    if (!list.length) return;
    if (window.Player) Player.playList(list, i);
  }
  function playAll() { playAt(0); }

  function lyricOf(track) {
    if (!track) return { lyric: '', wordLyric: '', translation: '' };
    return { lyric: track.lyric || '', wordLyric: track.wordLyric || '', translation: track.translation || '' };
  }

  window.XY = window.XY || {};
  XY.Local = {
    available: available, tracks: tracks, songs: songs, config: config, save: save,
    pickFolder: pickFolder, scan: scan, refresh: refresh, defaults: defaults, resolvePlayDir: resolvePlayDir,
    playAt: playAt, playAll: playAll, toSong: toSong, lyricOf: lyricOf,
    scannedAt: function () { return cache.scannedAt || 0; },
    key: LKEY
  };
})();
