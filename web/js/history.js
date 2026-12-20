/* Undula · 本地搜索与播放记录 */
(function () {
  'use strict';
  var X = window.XY;
  var SKEY = 'undula.search.history.v1';
  var PKEY = 'undula.play.history.v1';
  var MAX_S = 8;
  var MAX_P = 100;

  function read(key) {
    try { var v = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; }
  }
  function write(key, v) { X.persist(key, v); }

  function addSearch(kw) {
    kw = String(kw || '').trim();
    if (!kw) return;
    var list = read(SKEY).filter(function (x) { return x !== kw; });
    list.unshift(kw);
    write(SKEY, list.slice(0, MAX_S));
  }
  function searches() { return read(SKEY); }
  function removeSearch(kw) { kw = String(kw || ''); write(SKEY, read(SKEY).filter(function (x) { return x !== kw; })); }
  function clearSearches() { write(SKEY, []); }

  function addPlay(song) {
    if (!song || !song.id) return;
    var item = {
      id: song.id,
      name: song.name,
      artist: song.artist,
      album: song.album,
      cover: song.cover,
      duration: song.duration,
      time: Date.now()
    };
    var list = read(PKEY).filter(function (x) { return String(x.id) !== String(song.id); });
    list.unshift(item);
    write(PKEY, list.slice(0, MAX_P));
  }
  function plays() { return read(PKEY); }
  function clearPlays() { write(PKEY, []); }
  function removePlay(id) { write(PKEY, read(PKEY).filter(function (x) { return String(x.id) !== String(id); })); }

  window.History = {
    addSearch: addSearch, searches: searches, removeSearch: removeSearch, clearSearches: clearSearches,
    addPlay: addPlay, plays: plays, clearPlays: clearPlays, removePlay: removePlay
  };
})();
