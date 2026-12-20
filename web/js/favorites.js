/* Undula · 收藏（含未登录本地收藏与登录后同步） */
(function () {
  'use strict';
  var X = window.XY;
  var KEY = 'undula.likes.v1';

  function list() {
    try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { return []; }
  }
  function save(l) { X.persist(KEY, l); }
  function has(id) { return list().some(function (s) { return String(s.id) === String(id); }); }
  function add(song) {
    var l = list().filter(function (s) { return String(s.id) !== String(song.id); });
    l.unshift({ id: song.id, name: song.name, artist: song.artist, album: song.album, cover: song.cover, duration: song.duration });
    save(l);
  }
  function remove(id) { save(list().filter(function (s) { return String(s.id) !== String(id); })); }
  function toggle(song) {
    if (!(window.API && API.isLoggedIn && API.isLoggedIn())) { if (X.toast) X.toast('登录后才能收藏歌曲', 'err'); return false; }
    if (has(song.id)) { remove(song.id); return false; }
    add(song);
    return true;
  }
  function clear() { X.persist(KEY, null); }

  function syncAfterLogin() {
    var l = list();
    if (!l.length) return Promise.resolve(0);
    return l.reduce(function (p, s) {
      return p.then(function () {
        return API.api('/like', { id: s.id, like: true }).catch(function () {});
      });
    }, Promise.resolve()).then(function () {
      clear();
      return l.length;
    });
  }

  function refreshServerLikes() {
    if (!API.isLoggedIn()) return Promise.resolve();
    return API.api('/likelist', { uid: API.getSession().userId }).then(function (r) {
      window.XY_LIKES = window.XY_LIKES || {};
      (r.ids || []).forEach(function (id) { window.XY_LIKES[id] = true; });
    }).catch(function () {});
  }

  window.Fav = {
    list: list, has: has, add: add, remove: remove, toggle: toggle, clear: clear,
    syncAfterLogin: syncAfterLogin, refreshServerLikes: refreshServerLikes
  };
})();
