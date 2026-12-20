/* Undula · 歌单 / 收藏 / 播放列表管理 */
(function () {
  'use strict';
  var X = window.XY;

  function uid() { var s = API.getSession(); return s.userId || 0; }
  function requireLogin(msg) {
    if (API.isLoggedIn()) return true;
    X.toast(msg || '请先登录');
    return false;
  }

  function myPlaylists() {
    return API.api('/user/playlist', { uid: uid(), limit: 1000 }).then(function (b) {
      return (b.playlist || []).filter(function (p) { return p.creator && p.creator.userId === uid(); });
    });
  }

  function createPlaylist(name) {
    return API.api('/playlist/create', { name: name }).then(function (b) {
      if (b && b.id) { X.toast('歌单已创建'); return b.id; }
      throw new Error((b && b.message) || '创建失败');
    });
  }

  function promptCreate() {
    return new Promise(function (resolve) {
      var m = X.modal({
        html: '<div class="modal-head"><b>新建歌单</b></div>' +
          '<div class="modal-body"><div class="field"><label>歌单名称</label><input class="input" id="plName" placeholder="给歌单起个名字" maxlength="40"></div></div>' +
          '<div class="modal-foot"><button class="btn small" data-no="1">取消</button><button class="btn small solid" data-yes="1">创建</button></div>',
        onMount: function (el) {
          var input = el.querySelector('#plName');
          setTimeout(function () { input.focus(); }, 60);
          el.querySelector('[data-no]').onclick = function () { X.closeModal(); resolve(null); };
          el.querySelector('[data-yes]').onclick = function () {
            var name = (input.value || '').trim();
            if (!name) { input.focus(); return; }
            X.closeModal();
            createPlaylist(name).then(resolve).catch(function (e) { X.toast(e.message, 'err'); resolve(null); });
          };
          input.addEventListener('keydown', function (e) { if (e.key === 'Enter') el.querySelector('[data-yes]').click(); });
        }
      });
    });
  }

  function addToPlaylist(song) {
    if (!requireLogin('登录后可将歌曲收藏到歌单')) return;
    if (!song || !song.id) return;
    X.modal({
      html: '<div class="modal-head"><b>收藏到歌单</b></div>' +
        '<div class="modal-body"><div class="loading-line"><i></i>读取歌单…</div></div>' +
        '<div class="modal-foot"><button class="btn small" data-new="1">新建歌单</button></div>',
      onMount: function (el) {
        var body = el.querySelector('.modal-body');
        el.querySelector('[data-new]').onclick = function () {
          X.closeModal();
          promptCreate().then(function (id) {
            if (id) addTrack(id, song);
          });
        };
        myPlaylists().then(function (list) {
          if (!list.length) { body.innerHTML = '<div class="empty">还没有自建歌单，点下方「新建歌单」</div>'; return; }
          body.innerHTML = '<div class="rows">' + list.map(function (p, i) {
            return '<div class="row" data-pid="' + p.id + '" data-i="' + i + '">' + X.cover(p.coverImgUrl, { size: 80, title: p.name }) +
              '<div class="row-main"><div class="row-t">' + X.esc(p.name) + '</div><div class="row-s">' + (p.trackCount || 0) + ' 首</div></div>' +
              '<svg class="ico"><use href="#i-chevron"></use></svg></div>';
          }).join('') + '</div>';
          body.onclick = function (e) {
            var row = e.target.closest('[data-pid]');
            if (!row) return;
            var pid = row.getAttribute('data-pid');
            X.closeModal();
            addTrack(pid, song);
          };
        }).catch(function (e) { body.innerHTML = '<div class="empty">' + X.esc(e.message) + '</div>'; });
      }
    });
  }

  function addTrack(pid, song) {
    API.api('/playlist/tracks', { op: 'add', pid: pid, tracks: song.id }).then(function () {
      X.toast('已收藏到歌单');
      // 若正停留在该歌单页，刷新曲目
      if (location.hash === '#/playlist/' + pid && window.XY.rerender) window.XY.rerender();
    }).catch(function (e) { X.toast(e.message || '收藏失败', 'err'); });
  }

  function removeTrack(pid, songId) {
    return API.api('/playlist/tracks', { op: 'del', pid: pid, tracks: songId });
  }

  function editPlaylist(p) {
    X.modal({
      html: '<div class="modal-head"><b>编辑歌单</b></div>' +
        '<div class="modal-body">' +
        '<div class="field"><label>名称</label><input class="input" id="edName" value="' + X.attr(p.name) + '" maxlength="40"></div>' +
        '<div class="field"><label>标签（逗号分隔）</label><input class="input" id="edTags" value="' + X.attr((p.tags || []).join(',')) + '"></div>' +
        '<div class="field"><label>简介</label><textarea class="input" id="edDesc" rows="4">' + X.esc(p.description || '') + '</textarea></div></div>' +
        '<div class="modal-foot"><button class="btn small" data-no="1">取消</button><button class="btn small solid" data-yes="1">保存</button></div>',
      onMount: function (el) {
        el.querySelector('[data-no]').onclick = function () { X.closeModal(); };
        el.querySelector('[data-yes]').onclick = function () {
          var name = el.querySelector('#edName').value.trim();
          var tags = el.querySelector('#edTags').value.trim();
          var desc = el.querySelector('#edDesc').value;
          var tasks = [];
          if (name && name !== p.name) tasks.push(API.api('/playlist/name/update', { id: p.id, name: name }));
          if (tags !== (p.tags || []).join(',')) tasks.push(API.api('/playlist/tags/update', { id: p.id, tags: tags }));
          if (desc !== (p.description || '')) tasks.push(API.api('/playlist/desc/update', { id: p.id, desc: desc }));
          if (!tasks.length) { X.closeModal(); return; }
          Promise.all(tasks).then(function () {
            X.toast('歌单已更新'); X.closeModal();
            if (window.Views && location.hash.indexOf('#/playlist/') === 0) window.Views.playlist(document.querySelector('#view .view-page'), { id: p.id });
          }).catch(function (e) { X.toast(e.message || '更新失败', 'err'); });
        };
      }
    });
  }

  function deletePlaylist(id) {
    return X.confirm('删除歌单', '删除后不可恢复，确定删除这个歌单吗？', '删除').then(function (ok) {
      if (!ok) return false;
      return API.api('/playlist/delete', { id: id }).then(function () {
        X.toast('歌单已删除');
        location.hash = '#/me';
        return true;
      }).catch(function (e) { X.toast(e.message || '删除失败', 'err'); return false; });
    });
  }

  function subscribe(id, on) {
    return API.api('/playlist/subscribe', { id: id, t: on ? 1 : 0 });
  }

  function saveQueueAsPlaylist() {
    if (!requireLogin('登录后可将播放列表保存为歌单')) return;
    var queue = (window.Player && Player.state.queue) || [];
    if (!queue.length) { X.toast('播放列表为空'); return; }
    promptCreate().then(function (pid) {
      if (!pid) return;
      var ids = queue.map(function (s) { return s.id; }).join(',');
      API.api('/playlist/tracks', { op: 'add', pid: pid, tracks: ids }).then(function () {
        X.toast('已保存为歌单（' + queue.length + ' 首）');
      }).catch(function (e) { X.toast(e.message || '保存失败', 'err'); });
    });
  }

  function clearQueue() {
    if (!window.Player) return;
    Player.state.queue = [];
    Player.state.index = -1;
    Player.state.track = null;
    Player.audio.pause();
    Player.audio.removeAttribute('src');
    document.querySelector('#pbTitle').textContent = '未在播放';
    document.querySelector('#pbSub').textContent = 'Undula';
    Player.renderQueue();
    X.toast('播放列表已清空');
  }

  window.Manage = {
    myPlaylists: myPlaylists, createPlaylist: createPlaylist, promptCreate: promptCreate,
    addToPlaylist: addToPlaylist, addTrack: addTrack, removeTrack: removeTrack,
    editPlaylist: editPlaylist, deletePlaylist: deletePlaylist, subscribe: subscribe,
    saveQueueAsPlaylist: saveQueueAsPlaylist, clearQueue: clearQueue
  };
})();
