/* Undula · 内置字体注册与全局切换 */
(function () {
  'use strict';
  var X = window.XY;
  var SYSTEM_SANS = "'Segoe UI','PingFang SC','Microsoft YaHei','Noto Sans SC',system-ui,-apple-system,sans-serif";
  var SYSTEM_DISPLAY = "'Segoe UI Semibold','PingFang SC','Microsoft YaHei',system-ui,sans-serif";
  var LIST = [
    { id: 'system', name: '系统', note: '跟随系统', sans: SYSTEM_SANS, display: SYSTEM_DISPLAY },
    { id: 'inter', name: 'Inter', note: '拉丁无衬线', sans: "'Inter','Noto Sans SC','PingFang SC','Microsoft YaHei',sans-serif", display: "'Inter','Noto Sans SC','PingFang SC',sans-serif" },
    { id: 'manrope', name: 'Manrope', note: '几何标题', sans: "'Manrope','Inter','Noto Sans SC','PingFang SC',sans-serif", display: "'Manrope','Inter','Noto Sans SC',sans-serif" },
    { id: 'noto-sans-sc', name: '思源黑体', note: '中文黑体', sans: "'Noto Sans SC','PingFang SC','Microsoft YaHei',sans-serif", display: "'Manrope','Noto Sans SC','PingFang SC',sans-serif" },
    { id: 'mashanzheng', name: '马善政毛笔', note: '毛笔楷书', sans: "'Ma Shan Zheng','Noto Sans SC','PingFang SC',serif", display: "'Ma Shan Zheng','Noto Serif SC','PingFang SC',serif" },
    { id: 'zcoolxiaowei', name: '站酷小薇', note: '清秀楷体', sans: "'ZCOOL XiaoWei','Noto Sans SC','PingFang SC',serif", display: "'ZCOOL XiaoWei','Noto Serif SC','PingFang SC',serif" },
    { id: 'longcang', name: '龙藏手写', note: '硬笔手写', sans: "'Long Cang','Noto Sans SC','PingFang SC',cursive", display: "'Long Cang','Noto Sans SC','PingFang SC',cursive" }
  ];
  function pick(id) {
    for (var i = 0; i < LIST.length; i++) if (LIST[i].id === id) return LIST[i];
    return LIST[0];
  }
  function apply(id) {
    var f = pick(id);
    var root = document.documentElement;
    root.style.setProperty('--font-sans', f.sans);
    root.style.setProperty('--font-serif', f.display);
    root.style.setProperty('--font-display', f.display);
    root.setAttribute('data-font', f.id);
    if (X && X.saveCfg && X.cfg().fontFamily !== f.id) X.saveCfg({ fontFamily: f.id });
    return f;
  }
  window.XY = window.XY || {};
  XY.Fonts = { list: LIST, pick: pick, apply: apply };
})();
