/* Undula · 快捷键帮助（? 打开） */
(function () {
  'use strict';
  var X = window.XY;
  var ROWS = [
    ['⌘ K', '打开命令面板（搜索歌曲 / 跳转页面）'],
    ['Space', '播放 / 暂停'],
    ['⇧ ← / ⇧ →', '上一首 / 下一首'],
    ['⌘ ⇧ D', '显示 / 隐藏桌面歌词（桌面版）'],
    ['⌘ ⇧ L', '锁定 / 解锁桌面歌词（桌面版）'],
    ['Esc', '关闭弹窗 / 退出全屏可视化'],
    ['?', '打开这份快捷键说明']
  ];

  function open() {
    var rows = ROWS.map(function (r) {
      return '<div class="sc-row"><kbd>' + X.esc(r[0]) + '</kbd><span>' + X.esc(r[1]) + '</span></div>';
    }).join('');
    X.modal({
      html: '<div class="modal-head"><b>快捷键</b><span class="hint" style="margin-left:auto">KEYBOARD</span>' +
        '<button class="icon-btn sm" data-close="1"><svg class="ico"><use href="#i-close"></use></svg></button></div>' +
        '<div class="modal-body"><div class="sc-list">' + rows + '</div>' +
        '<p class="hint" style="margin-top:14px">macOS 上把 ⌘ 换成 ⌘，Windows 上为 Ctrl。</p></div>',
      onMount: function (m) { m.querySelector('[data-close]').onclick = function () { X.closeModal(); }; }
    });
  }

  document.addEventListener('keydown', function (e) {
    if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    if (e.key === '?' || (e.shiftKey && e.code === 'Slash')) {
      e.preventDefault();
      open();
    }
  });

  window.XY = window.XY || {};
  XY.Shortcuts = { open: open };
})();
