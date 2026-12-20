/* Undula · 开发者工具（日志 / 控制台 / 诊断） */
(function () {
  'use strict';
  var MAX = 600;
  var entries = [];
  var seq = 0;
  var enabled = true;
  var listeners = [];

  function push(e) {
    if (e.type === 'api' && !enabled) return;
    e.id = 'L' + (++seq);
    e.time = e.time || Date.now();
    entries.push(e);
    if (entries.length > MAX) entries.splice(0, entries.length - MAX);
    listeners.forEach(function (fn) { try { fn(entries); } catch (err) {} });
  }

  function format(e) {
    var d = new Date(e.time);
    var hh = String(d.getHours()).padStart(2, '0');
    var mm = String(d.getMinutes()).padStart(2, '0');
    var ss = String(d.getSeconds()).padStart(2, '0');
    var ms = String(d.getMilliseconds()).padStart(3, '0');
    var t = hh + ':' + mm + ':' + ss + '.' + ms;
    if (e.type === 'api') {
      return t + ' [API] ' + e.method + ' ' + e.path + ' → ' + e.status + (e.code != null ? ' (' + e.code + ')' : '') + ' ' + e.ms + 'ms' + (e.message ? ' ' + e.message : '');
    }
    return t + ' [' + String(e.level || 'log').toUpperCase() + '] ' + e.message;
  }

  function text() {
    return entries.map(format).join('\n');
  }

  function clear() { entries.length = 0; listeners.forEach(function (fn) { try { fn(entries); } catch (e) {} }); }

  ['log', 'info', 'warn', 'error'].forEach(function (level) {
    var orig = console[level] ? console[level].bind(console) : function () {};
    console[level] = function () {
      try {
        var msg = Array.prototype.slice.call(arguments).map(function (a) {
          if (typeof a === 'string') return a;
          try { return JSON.stringify(a); } catch (e) { return String(a); }
        }).join(' ');
        push({ type: 'log', level: level, message: msg });
      } catch (e) {}
      orig.apply(console, arguments);
    };
  });

  window.DevLog = {
    entries: entries,
    push: push,
    clear: clear,
    text: text,
    format: format,
    setEnabled: function (v) { enabled = !!v; },
    isEnabled: function () { return enabled; },
    onChange: function (fn) { listeners.push(fn); return function () { var i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); }; }
  };
})();
