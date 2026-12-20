/* Undula · 主题中心 / 主题包系统（Ctrl+Alt+C+J）：zip 主题包安装、持久化与整体换肤，可完全重构布局
 * 子窗口（aux 歌词侧栏/播放列表/底栏控件、桌面歌词）：
 *   - 只注入包内可选条目 aux.css（<style id="undtp-aux-style">），不注入 theme.css、不执行 theme.js
 *   - html 上添加 le-sub-<id> 类（id 已限 [a-z0-9_-]，类名安全），供包内 aux.css 自行作用域
 *   - 桌面歌词窗口对所有主题包额外添加 le-sub-dl（供 aux.css 区分桌面歌词与 aux 三窗）
 *   - 特例：id === 'wandering-earth' 时额外添加 le-sub-theme，
 *     兼容流浪地球主题专用的 web/css/aux-theme.css（其全部规则以 html.le-sub-theme(.le-sub-dl) 为作用域）
 *   - unloadPack / 切内置主题时移除 undtp-aux-style 与全部 le-sub-* 类
 * 主窗口不受影响：不注入 aux.css。 */
(function () {
  'use strict';

  var X = window.XY || null;

  /* ================= 常量 ================= */
  var STORE_KEY = 'undula.themepacks.v1';
  var STYLE_ID = 'undtp-style';
  var AUX_STYLE_ID = 'undtp-aux-style';
  var EVENT_NAME = 'undtp:applied';
  var MAX_TOTAL = 8 * 1024 * 1024;   /* 解压后总大小上限 8MB */
  var MAX_FILES = 200;               /* 文件数上限 */
  var ID_RE = /^[a-z0-9][a-z0-9_-]{0,30}$/;
  var ALIAS = { night: 'tide', day: 'dawn', jade: 'abyss', rouge: 'dusk', mountain: 'aurora' };
  var FORBIDDEN = { tide: 1, dawn: 1, dusk: 1, abyss: 1, aurora: 1, night: 1, day: 1, jade: 1, rouge: 1, mountain: 1 };
  var BUILTIN = [
    { id: 'tide', name: '潮汐', en: 'TIDE', swatch: 'linear-gradient(135deg,#071019,#0b2a4a 55%,#5ac8fa)' },
    { id: 'dawn', name: '晨曦', en: 'DAWN', swatch: 'linear-gradient(135deg,#f7f9fd,#e6eefb 55%,#0a84ff)' },
    { id: 'dusk', name: '暮色', en: 'DUSK', swatch: 'linear-gradient(135deg,#180f24,#301a40 55%,#b58cff)' },
    { id: 'abyss', name: '深海', en: 'ABYSS', swatch: 'linear-gradient(135deg,#03121a,#0a2c35 55%,#2dd4bf)' },
    { id: 'aurora', name: '极光', en: 'AURORA', swatch: 'linear-gradient(135deg,#0a0f1e,#1a1740 55%,#38e8b0)' }
  ];
  var BUILTIN_EN = { tide: 'TIDE', dawn: 'DAWN', dusk: 'DUSK', abyss: 'ABYSS', aurora: 'AURORA' };
  var BASE_SWATCH = {
    tide: 'linear-gradient(135deg,#071019,#0b2a4a 55%,#5ac8fa)',
    dawn: 'linear-gradient(135deg,#f7f9fd,#e6eefb 55%,#0a84ff)',
    dusk: 'linear-gradient(135deg,#180f24,#301a40 55%,#b58cff)',
    abyss: 'linear-gradient(135deg,#03121a,#0a2c35 55%,#2dd4bf)',
    aurora: 'linear-gradient(135deg,#0a0f1e,#1a1740 55%,#38e8b0)'
  };

  /* ================= 运行时状态 ================= */
  var currentPackId = null;   /* 当前注入的主题包 id */
var lastBuiltin = 'tide';   /* 切换主题包之前最近使用的自带主题：删除当前主题包时回退到它（而不是永远回 tide） */
  var currentInstance = null; /* { id, def }：包 register 的实例（含 unmount） */

  /* ================= 小工具 ================= */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function toast(msg, type) {
    if (X && X.toast) { X.toast(msg, type); return; }
    try { if (typeof console !== 'undefined' && console.warn) console.warn('[Undula 主题包]', msg); } catch (e) {}
  }

  /* ================= 内置主题与别名 ================= */
  function builtinDefs() {
    /* 主窗口：使用 core.js 改造后暴露的内置数组（避免与 themeList 互相调用） */
    var bt = (X && X.builtinThemes && X.builtinThemes.length) ? X.builtinThemes : BUILTIN;
    return bt;
  }
  function isBuiltinId(id) {
    var bt = builtinDefs();
    for (var i = 0; i < bt.length; i++) { if (bt[i] && bt[i].id === id) return true; }
    return false;
  }
  function normalizeBuiltin(id) {
    if (isBuiltinId(id)) return id;
    return ALIAS[id] || 'tide';
  }

  /* ================= 存储（localStorage，全部窗口共享） ================= */
  function readStore() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) return {};
      var v = JSON.parse(raw);
      return (v && typeof v === 'object') ? v : {};
    } catch (e) { return {}; }
  }
  function writeStore(store) {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(store));
    } catch (e) {
      toast('主题包保存失败：本地存储空间不足或不可用', 'err');
      throw new Error('主题包保存失败：本地存储空间不足或不可用');
    }
  }
  function getEntry(id) {
    var s = readStore();
    return (s[id] && typeof s[id] === 'object') ? s[id] : null;
  }

  /* ================= 二进制工具 ================= */
  var CRC_TABLE = (function () {
    var t = new Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(bytes) {
    var c = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  function u16(view, off) { return view[off] | (view[off + 1] << 8); }
  function u32(view, off) {
    return (view[off] | (view[off + 1] << 8) | (view[off + 2] << 16) | (view[off + 3] << 24)) >>> 0;
  }
  function setU16(a, o, v) { a[o] = v & 255; a[o + 1] = (v >> 8) & 255; }
  function setU32(a, o, v) { a[o] = v & 255; a[o + 1] = (v >> 8) & 255; a[o + 2] = (v >> 16) & 255; a[o + 3] = (v >>> 24) & 255; }
  function mimeOf(name) {
    var n = String(name || '').toLowerCase();
    if (/\.png$/.test(n)) return 'image/png';
    if (/\.jpe?g$/.test(n)) return 'image/jpeg';
    if (/\.gif$/.test(n)) return 'image/gif';
    if (/\.webp$/.test(n)) return 'image/webp';
    if (/\.svg$/.test(n)) return 'image/svg+xml';
    if (/\.woff2$/.test(n)) return 'font/woff2';
    if (/\.woff$/.test(n)) return 'font/woff';
    if (/\.ttf$/.test(n)) return 'font/ttf';
    if (/\.otf$/.test(n)) return 'font/otf';
    if (/\.eot$/.test(n)) return 'application/vnd.ms-fontobject';
    return 'application/octet-stream';
  }
  /* binary → base64 dataURL：分块拼接避免栈溢出 */
  function bytesToDataURL(bytes, name) {
    var bin = '';
    var CHUNK = 0x8000;
    for (var i = 0; i < bytes.length; i += CHUNK) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + CHUNK, bytes.length)));
    }
    var b64 = '';
    if (typeof btoa === 'function') b64 = btoa(bin);
    else if (typeof Buffer !== 'undefined') b64 = Buffer.from(bin, 'binary').toString('base64'); /* 自测环境兜底 */
    return 'data:' + mimeOf(name) + ';base64,' + b64;
  }
  function base64ToBytes(b64) {
    var bin = '';
    if (typeof atob === 'function') bin = atob(b64);
    else if (typeof Buffer !== 'undefined') bin = Buffer.from(b64, 'base64').toString('binary');
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function decodeText(bytes) {
    try {
      if (typeof TextDecoder !== 'undefined') return new TextDecoder('utf-8').decode(bytes);
    } catch (e) {}
    var s = '';
    var CHUNK = 0x8000;
    for (var i = 0; i < bytes.length; i += CHUNK) {
      s += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + CHUNK, bytes.length)));
    }
    return s;
  }
  function encodeText(s) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(s);
    var out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 255;
    return out;
  }
  function baseName(p) {
    var i = String(p).lastIndexOf('/');
    return i >= 0 ? String(p).slice(i + 1) : String(p);
  }

  /* ================= zip 解析（stored + deflate，按中央目录） ================= */
  function findEOCD(view) {
    var min = Math.max(0, view.length - 65557);
    for (var i = view.length - 22; i >= min; i--) {
      if (view[i] === 0x50 && view[i + 1] === 0x4b && view[i + 2] === 0x05 && view[i + 3] === 0x06) {
        var commentLen = u16(view, i + 20);
        if (i + 22 + commentLen === view.length) return i;
      }
    }
    return -1;
  }
  function parseZipEntries(buffer) {
    if (!buffer || (buffer.byteLength == null && buffer.length == null)) throw new Error('无效的 zip 数据');
    var view = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    if (view.length < 22) throw new Error('不是有效的 zip 文件');
    var eocd = findEOCD(view);
    if (eocd < 0) throw new Error('无法解析 zip：未找到结束标记，文件可能已损坏');
    var count = u16(view, eocd + 10);
    var cdSize = u32(view, eocd + 12);
    var cdOff = u32(view, eocd + 16);
    if (count === 0) throw new Error('zip 内没有任何文件');
    if (count > MAX_FILES) throw new Error('主题包文件数超过 ' + MAX_FILES + ' 个限制');
    if (cdOff + cdSize > view.length) throw new Error('zip 中央目录越界，文件可能已损坏');
    var entries = [];
    var pos = cdOff;
    var total = 0;
    for (var i = 0; i < count; i++) {
      if (pos + 46 > view.length || u32(view, pos) !== 0x02014b50) throw new Error('zip 中央目录解析失败，文件可能已损坏');
      var method = u16(view, pos + 10);
      var csize = u32(view, pos + 20);
      var usize = u32(view, pos + 24);
      var nameLen = u16(view, pos + 28);
      var extraLen = u16(view, pos + 30);
      var commentLen = u16(view, pos + 32);
      var localOff = u32(view, pos + 42);
      if (pos + 46 + nameLen + extraLen + commentLen > view.length) throw new Error('zip 中央目录解析失败，文件可能已损坏');
      var name = decodeText(view.subarray(pos + 46, pos + 46 + nameLen));
      pos += 46 + nameLen + extraLen + commentLen;
      if (/\/$/.test(name)) continue; /* 目录项跳过 */
      if (method !== 0 && method !== 8) throw new Error('不支持的压缩方式（仅支持 stored 与 deflate）：' + name);
      if (localOff + 30 > view.length || u32(view, localOff) !== 0x04034b50) throw new Error('zip 文件头解析失败，文件可能已损坏');
      var lNameLen = u16(view, localOff + 26);
      var lExtraLen = u16(view, localOff + 28);
      var dataOff = localOff + 30 + lNameLen + lExtraLen;
      if (dataOff + csize > view.length) throw new Error('zip 数据越界，文件可能已损坏');
      var comp = view.subarray(dataOff, dataOff + csize);
      if (method === 0 && usize !== comp.length) throw new Error('zip 数据损坏：stored 文件大小不符');
      total += usize;
      if (total > MAX_TOTAL) throw new Error('主题包解压后总大小超过 8MB 限制');
      entries.push({ name: name, method: method, usize: usize, comp: comp });
    }
    return entries;
  }
  /* 自动剥掉一层顶层目录前缀（xxx/theme.css → theme.css） */
  function stripCommonRoot(entries) {
    if (!entries.length) return;
    var prefix = null;
    for (var i = 0; i < entries.length; i++) {
      var idx = entries[i].name.indexOf('/');
      var p = idx > 0 ? entries[i].name.slice(0, idx + 1) : '';
      if (prefix === null) prefix = p;
      else if (p !== prefix) return; /* 根目录与子目录混杂，不做剥离 */
    }
    if (!prefix) return;
    for (var j = 0; j < entries.length; j++) entries[j].name = entries[j].name.slice(prefix.length);
  }
  function inflateRaw(comp) {
    if (typeof DecompressionStream === 'undefined') {
      return Promise.reject(new Error('当前环境不支持 deflate 解压'));
    }
    try {
      var ds = new DecompressionStream('deflate-raw');
      var stream = new Blob([comp]).stream().pipeThrough(ds);
      return new Response(stream).arrayBuffer().then(function (ab) { return new Uint8Array(ab); });
    } catch (e) {
      return Promise.reject(new Error('zip 解压失败，文件可能已损坏'));
    }
  }
  function parseZip(buffer) {
    var entries = parseZipEntries(buffer);
    stripCommonRoot(entries);
    var jobs = [];
    for (var i = 0; i < entries.length; i++) {
      (function (en) {
        if (en.method === 0) jobs.push(Promise.resolve(new Uint8Array(en.comp)));
        else jobs.push(inflateRaw(en.comp).then(function (bytes) {
          if (bytes.length !== en.usize) throw new Error('zip 解压大小不符，文件可能已损坏');
          return bytes;
        }));
      })(entries[i]);
    }
    return Promise.all(jobs).then(function (datas) {
      var files = [];
      for (var j = 0; j < entries.length; j++) files.push({ name: entries[j].name, data: datas[j] });
      return files;
    });
  }

  /* ================= CSS 资源 url 重写 ================= */
  function rewriteUrls(css, assets) {
    return String(css || '').replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, function (all, q, ref) {
      var u = ref.trim();
      if (/^(data:|https?:|#|\/)/i.test(u)) return all; /* dataURL / 外链 / 锚点 / 根路径不动 */
      var hit = assets[u] || assets[baseName(u)];
      if (hit) return 'url("' + hit + '")';
      return all;
    });
  }

  /* ================= 主题包构建（安装） ================= */
  function buildPack(files) {
    var map = {};
    for (var i = 0; i < files.length; i++) map[files[i].name] = files[i].data;
    if (!map['theme.json']) throw new Error('主题包缺少 theme.json（必须位于包根目录）');
    if (!map['theme.css']) throw new Error('主题包缺少 theme.css（必须位于包根目录，可为空文件）');
    var meta;
    try { meta = JSON.parse(decodeText(map['theme.json'])); }
    catch (e) { throw new Error('theme.json 不是合法的 JSON'); }
    if (!meta || typeof meta !== 'object') throw new Error('theme.json 内容必须是对象');
    var id = String(meta.id == null ? '' : meta.id);
    if (!ID_RE.test(id) || FORBIDDEN[id]) {
      throw new Error('主题包 id 不合法：需以小写字母或数字开头（可含 - 与 _，1-31 位），且不能与内置主题或别名重名');
    }
    var name = String(meta.name == null ? '' : meta.name).trim();
    if (!name) throw new Error('主题包缺少 name（显示名称）');
    var base = isBuiltinId(String(meta.base || '')) ? String(meta.base) : 'tide'; /* 非法 base 按 tide */
    var version = String(meta.version == null ? '' : meta.version).trim() || '1.0.0';
    var swatch = String(meta.swatch || '').trim() || BASE_SWATCH[base];
    var assets = {};
    var k;
    for (k in map) {
      if (!Object.prototype.hasOwnProperty.call(map, k)) continue;
      /* aux.css 是子窗口专用样式条目：内容单独存储，不作为资源 dataURL 暴露 */
      if (k === 'theme.json' || k === 'theme.css' || k === 'theme.js' || k === 'aux.css') continue;
      assets[k] = bytesToDataURL(map[k], k);
    }
    var css = rewriteUrls(decodeText(map['theme.css']), assets);
    var js = map['theme.js'] ? decodeText(map['theme.js']) : '';
    /* 可选条目 aux.css（可为空串）：仅在子窗口注入，url 同样重写为 dataURL */
    var aux = map['aux.css'] ? rewriteUrls(decodeText(map['aux.css']), assets) : '';
    var m = {
      id: id,
      name: name,
      version: version,
      author: meta.author == null ? '' : String(meta.author),
      description: meta.description == null ? '' : String(meta.description),
      base: base,
      swatch: swatch
    };
    if (meta.preview && assets[String(meta.preview)]) m.preview = assets[String(meta.preview)];
    var store = readStore();
    var old = store[id];
    store[id] = { meta: m, css: css, js: js, aux: aux, assets: assets };
    try { writeStore(store); }
    catch (e) {
      if (old === undefined) delete store[id]; else store[id] = old; /* 回滚内存态 */
      throw e;
    }
    var ret = {};
    for (k in m) { if (Object.prototype.hasOwnProperty.call(m, k)) ret[k] = m[k]; }
    ret.assets = assets;
    return ret;
  }
  function installZip(arrayBuffer) {
    return parseZip(arrayBuffer)
      .then(function (files) { return buildPack(files); })
      .catch(function (e) {
        var msg = (e && e.message) ? e.message : '主题包安装失败';
        toast(msg, 'err');
        throw new Error(msg);
      });
  }

  /* ================= 包实例管理 ================= */
  function ensureStyle(css) {
    try {
      var el = document.getElementById(STYLE_ID);
      if (!el) {
        el = document.createElement('style');
        el.id = STYLE_ID;
        el.setAttribute('data-undtp', '1');
        (document.head || document.documentElement).appendChild(el);
      }
      el.textContent = css || '';
      return el;
    } catch (e) { return null; }
  }
  function removeStyle() {
    try {
      var el = document.getElementById(STYLE_ID);
      if (el && el.parentNode) el.parentNode.removeChild(el);
    } catch (e) {}
  }
  /* 子窗口专用样式（包内可选条目 aux.css） */
  function ensureAuxStyle(aux) {
    try {
      var el = document.getElementById(AUX_STYLE_ID);
      if (!el) {
        el = document.createElement('style');
        el.id = AUX_STYLE_ID;
        el.setAttribute('data-undtp', '1');
        (document.head || document.documentElement).appendChild(el);
      }
      el.textContent = aux || '';
      return el;
    } catch (e) { return null; }
  }
  function removeAuxStyle() {
    try {
      var el = document.getElementById(AUX_STYLE_ID);
      if (el && el.parentNode) el.parentNode.removeChild(el);
    } catch (e) {}
  }
  function unloadPack() {
    if (currentInstance) {
      try {
        if (typeof currentInstance.def.unmount === 'function') currentInstance.def.unmount();
      } catch (e) {}
      currentInstance = null;
    }
    removeStyle();
    removeAuxStyle();
    try {
      var cls = document.documentElement.classList;
      if (currentPackId) cls.remove('le-sub-' + currentPackId);
      cls.remove('le-sub-theme', 'le-sub-dl');
    } catch (e) {}
    currentPackId = null;
  }
  function runPackScript(entry) {
    var def = null;
    var ctx = {
      register: function (d) { def = (d && typeof d === 'object') ? d : null; },
      base: (entry.meta && entry.meta.base) || 'tide',
      assets: entry.assets || {},
      toast: toast,
      api: window.API || null,
      player: window.Player || null,
      X: window.XY || null
    };
    var fn = null;
    try { fn = new Function('NCM', entry.js); }
    catch (e) { toast('主题脚本语法错误：' + e.message, 'err'); return; }
    try { fn(ctx); }
    catch (e) { toast('主题脚本执行失败：' + e.message, 'err'); }
    if (!def) return; /* register 未调用 → 无实例，只换 CSS */
    currentInstance = { id: entry.meta.id, def: def };
    if (typeof def.mount === 'function') {
      try { def.mount(ctx); } catch (e) { toast('主题 mount 失败：' + e.message, 'err'); }
    }
  }
  function dispatchApplied(id) {
    try {
      if (typeof CustomEvent !== 'undefined') document.dispatchEvent(new CustomEvent(EVENT_NAME, { detail: id }));
    } catch (e) {}
  }

  /* ================= 对外 API ================= */
  function isPack(id) {
    return !!getEntry(String(id == null ? '' : id));
  }
  function getMeta(id) {
    var e = getEntry(String(id == null ? '' : id));
    if (!e || !e.meta) return null;
    var m = {};
    var k;
    for (k in e.meta) { if (Object.prototype.hasOwnProperty.call(e.meta, k)) m[k] = e.meta[k]; }
    m.assets = e.assets || {};
    return m;
  }
  function getBase(id) {
    id = String(id == null ? '' : id);
    if (isBuiltinId(id)) return id;
    if (ALIAS[id]) return ALIAS[id];
    var e = getEntry(id);
    if (e && e.meta) return e.meta.base || 'tide';
    return 'tide';
  }
  function list() {
    var out = [];
    var bt = builtinDefs();
    for (var i = 0; i < bt.length; i++) {
      var t = bt[i] || {};
      out.push({ id: t.id, name: t.name, en: t.en || BUILTIN_EN[t.id] || '', swatch: t.swatch });
    }
    var store = readStore();
    var ids = [];
    var k;
    for (k in store) {
      if (Object.prototype.hasOwnProperty.call(store, k) && store[k] && store[k].meta) ids.push(k);
    }
    ids.sort();
    for (var j = 0; j < ids.length; j++) {
      var m = getMeta(ids[j]);
      if (!m) continue;
      out.push({ id: m.id, name: m.name, en: m.en || '', swatch: m.swatch, author: m.author, version: m.version, pack: true });
    }
    return out;
  }
  /* 主题应用主入口：返回应设置到 <html data-theme> 的内置主题 id（base）。
     本函数不直接设置 data-theme，由调用方设置。 */
  function apply(id) {
    id = String(id == null ? '' : id);
    if (isBuiltinId(id)) { lastBuiltin = id; unloadPack(); dispatchApplied(id); return id; }
    if (ALIAS[id]) { lastBuiltin = ALIAS[id]; unloadPack(); dispatchApplied(id); return ALIAS[id]; }
    var entry = getEntry(id);
    if (!entry) { unloadPack(); dispatchApplied(id); return 'tide'; }
    var base = (entry.meta && entry.meta.base) || 'tide';
    /* 子窗口（aux 歌词侧栏/播放列表/底栏播放控件、桌面歌词）：
       只注入包内可选条目 aux.css（undtp-aux-style），不注入 theme.css、不执行 theme.js；
       html 加 le-sub-<id> 类供 aux.css 自行作用域；
       仅流浪地球主题额外加 le-sub-theme（桌面歌词再加 le-sub-dl），兼容 aux-theme.css。 */
    var __sub = false;
    try { __sub = /aux-window|desktop-lyric/.test(location.pathname) || !document.getElementById('app'); } catch (e0) {}
    if (__sub) {
      var subClass = 'le-sub-' + id;
      var isLe = id === 'wandering-earth';
      var auxOk = entry.aux ? !!document.getElementById(AUX_STYLE_ID) : true;
      if (currentPackId !== id || !document.documentElement.classList.contains(subClass) || !auxOk) {
        unloadPack();
        try {
          document.documentElement.classList.add(subClass);
          if (isLe) document.documentElement.classList.add('le-sub-theme');
          /* 桌面歌词窗口对所有主题包都加 le-sub-dl：供 aux.css 区分「桌面歌词（透明黑胶暗底）」
             与 aux 三窗（白底）；流浪地球行为不变（le-sub-theme + le-sub-dl 同时存在） */
          if (/desktop-lyric/.test(location.pathname)) document.documentElement.classList.add('le-sub-dl');
        } catch (e1) {}
        if (entry.aux) ensureAuxStyle(entry.aux);
        currentPackId = id;
      }
      dispatchApplied(id);
      return base;
    }
    /* 幂等：同一包已注入且 style 存在 → 直接返回，不重建 style、不重执行 theme.js */
    if (currentPackId === id && document.getElementById(STYLE_ID)) { dispatchApplied(id); return base; }
    unloadPack();
    ensureStyle(entry.css || '');
    if (entry.js) runPackScript(entry);
    currentPackId = id;
    dispatchApplied(id);
    return base;
  }
  function isCurrent(id) {
    if (currentPackId === id) return true;
    if (X && X.cfg) {
      try { if (X.cfg().theme === id) return true; } catch (e) {}
    }
    return false;
  }
  function remove(id) {
    id = String(id == null ? '' : id);
    var entry = getEntry(id);
    if (!entry) return false;
    var wasCurrent = isCurrent(id);
    var store = readStore();
    delete store[id];
    try { writeStore(store); } catch (e) { return false; }
    if (wasCurrent) apply(lastBuiltin || 'tide'); /* 删除当前主题包 → 回退到切换前的自带主题 */
    toast('已删除主题包「' + ((entry.meta && entry.meta.name) || id) + '」');
    return true;
  }

  /* ================= 示例主题包模板 ================= */
  var TPL_PNG = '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';
  var TPL_JSON = [
    '{',
    '  "_comment": "Undula 主题包示例配置。安装前请把 id 改成你自己的（全局唯一）：以小写字母或数字开头，可含 - 与 _，最长 31 字符；不能与内置主题（tide/dawn/dusk/abyss/aurora）及别名（night/day/jade/rouge/mountain）重名。",',
    '  "id": "example-theme",',
    '  "name": "示例主题",',
    '  "version": "1.0.0",',
    '  "author": "你的名字",',
    '  "description": "基于潮汐基调的示例主题：替换强调色并改造品牌区，展示主题包的完整能力",',
    '  "base": "tide",',
    '  "_comment_base": "base 决定主题底色（内置五主题之一：tide/dawn/dusk/abyss/aurora），非法值自动按 tide 处理",',
    '  "swatch": "linear-gradient(135deg,#0a0f1e,#1a1740 55%,#38e8b0)",',
    '  "_comment_swatch": "主题中心色板卡片的背景（CSS background 值），可省略，缺省按 base 给默认渐变",',
    '  "preview": "preview.png",',
    '  "_comment_preview": "主题中心卡片封面：包内图片文件名（可选），安装时自动转 dataURL 存入 meta.preview"',
    '}'
  ].join('\n');
  var TPL_CSS = [
    '/* =========================================================',
    '   Undula 主题包 · 示例样式（theme.css）',
    '   本文件会作为追加样式整体注入（资源 url 已自动重写为 dataURL），',
    '   可以覆盖任意 CSS 变量、类与布局 —— 你拥有全部自由。',
    '   ========================================================= */',
    '',
    '/* 1. 覆盖主题变量：改一个 --gold 就能改变整套界面的强调色 */',
    ':root{',
    '  --gold:#38e8b0;',
    '  --gold-2:#7ef0df;',
    '  --seal:#0ea5e9;',
    '}',
    '',
    '/* 2. 覆盖背景与面板质感 */',
    'body{',
    '  background:linear-gradient(160deg,#04121f,#0a1a2e 60%,#06202c);',
    '}',
    '',
    '/* 3. 局部改造示例：把侧栏品牌区换成自己的签名 */',
    '.side .brand .brand-seal{',
    '  background:linear-gradient(135deg,#38e8b0,#0ea5e9);',
    '  box-shadow:0 4px 18px rgba(56,232,176,.35);',
    '}',
    '',
    '/* 4. 资源引用示例：用文件名引用即可，安装时自动转 dataURL',
    '   （模板包内已附 preview.png） */',
    '/* .some-class{ background-image:url("preview.png"); } */'
  ].join('\n');
  var TPL_JS = [
    '/* =========================================================',
    '   Undula 主题包 · 布局脚本（theme.js，可选）',
    '   本文件作为函数体，由系统按 (function(NCM){ 你的代码 })(ncmCtx) 执行。',
    '   NCM 即 ncmCtx：',
    '     NCM.register(def)  注册实例 def = { id, mount(ctx), unmount() }',
    '     NCM.base           本包的底色主题 id（theme.json 的 base）',
    '     NCM.assets         {文件名: dataURL} 资源表',
    '     NCM.toast(msg,type) 提示气泡',
    '     NCM.api / NCM.player / NCM.X  主窗口的 API / Player / XY 对象（子窗口为 null）',
    '   同一时间最多一个包实例；切换或卸载时先调用旧实例的 unmount()。',
    '   不调用 register 视为无实例（只换 CSS，脚本不再产生作用）。',
    '   ========================================================= */',
    '',
    '// —— 最简示例：应用时打个招呼（去掉注释即可生效）——',
    '// NCM.toast("主题已应用 · 底色：" + NCM.base);',
    '',
    '// —— mount / unmount 完整演示（去掉注释即可生效）——',
    '// NCM.register({',
    '//   id: "example-theme",',
    '//   mount: function (ctx) {',
    '//     console.log("example-theme 已挂载，base =", ctx.base);',
    '//   },',
    '//   unmount: function () {',
    '//     console.log("example-theme 已卸载");',
    '//   }',
    '// });',
    '',
    '// 若暂不需要脚本，保持本文件为空即可。'
  ].join('\n');
  var TPL_README = [
    'Undula 主题包规范（README）',
    '==========================',
    '',
    '【包结构】',
    '一个主题包是一个 zip 文件，可包含：',
    '  theme.json   必填。主题元信息（见下）。',
    '  theme.css    必填（可为空文件）。追加样式，可覆盖任意 CSS 变量 / 类 / 布局。',
    '  theme.js     可选。布局脚本（见下）。',
    '  aux.css      可选。子窗口专用样式（歌词侧栏 / 播放列表 / 底栏播放控件 / 桌面歌词）：',
    '               仅子窗口注入（<style id="undtp-aux-style">），不注入 theme.css、不执行 theme.js；',
    '               注入时 html 会加 le-sub-<id> 类供 aux.css 自行作用域（如 le-sub-netease-official）；',
    '               特例：id 为 wandering-earth 的主题额外加 le-sub-theme（桌面歌词再加 le-sub-dl），',
    '               兼容流浪地球专用 aux-theme.css。主窗口不注入 aux.css。',
    '  其他文件      资源（图片 / 字体），安装时全部转 dataURL；',
    '               css 中 url(名) / url("名") / url(\'名\') 会重写为对应 dataURL。',
    'zip 内若所有文件都位于同一个顶层目录（如 mytheme/theme.css），安装时自动剥掉该层前缀。',
    '',
    '【theme.json 字段】',
    '  id           必填。/^[a-z0-9][a-z0-9_-]{0,30}$/，且不能是 tide/dawn/dusk/abyss/aurora',
    '               与别名 night/day/jade/rouge/mountain。重复安装同 id 会覆盖旧版本。',
    '  name         必填。主题中心里显示的汉字名称。',
    '  version      版本号字符串，缺省 "1.0.0"。',
    '  author       作者名（可选）。',
    '  description  说明文字（可选）。',
    '  base         底色主题（可选，默认 tide）：tide/dawn/dusk/abyss/aurora 之一，',
    '               非法值自动按 tide。应用主题时 <html data-theme> 会先落到该底色。',
    '  swatch       主题中心色板卡片的 CSS background 值（可选），缺省按 base 给默认渐变。',
    '  preview      卡片封面：包内图片文件名（可选），安装时转 dataURL。',
    'JSON 里以 _ 开头的字段会被忽略，可用作注释。',
    '',
    '【theme.css】',
    '作为追加样式注入 <style id="undtp-style">（晚于内置样式，可覆盖一切）。',
    '引用包内资源直接用文件名：url("preview.png")，安装时自动替换为 dataURL；',
    'data:/http(s):// 开头的 url 保持不变。',
    '',
    '【theme.js 契约】',
    '文件内容会被当作函数体执行：(function(NCM){ 你的代码 })(ncmCtx)。',
    'ncmCtx = { register(def), base, assets, toast(msg,type), api, player, X }。',
    'register(def) 需在同步执行期间调用一次；def = { id, mount(ctx), unmount() }。',
    'mount 在注入后调用，unmount 在切换 / 卸载 / 删除时调用（异常会被忽略）。',
    '同一时间最多存在一个包实例；不调用 register 则视为无实例（只换 CSS）。',
    '',
    '【zip 约束】',
    '  压缩方法：0 stored 或 8 deflate（不支持其他）。',
    '  解压后总大小 ≤ 8MB；文件数 ≤ 200；文件名 UTF-8。',
    '  缺少 theme.json / theme.css、JSON 非法、id 非法等都会给出明确中文报错。',
    '',
    '【应用行为】',
    '  一键整体切换：卸载旧包实例 → 注入新 style → 执行 theme.js → 返回 base。',
    '  子窗口（歌词侧栏/播放列表/底栏控件/桌面歌词）：只注入 aux.css + le-sub-<id> 类，',
    '  不注入 theme.css、不执行 theme.js（布局脚本只作用于主窗口）。',
    '  内置主题或别名（night/day/jade/rouge/mountain）会卸载当前包并回到对应内置主题。',
    '  所有窗口（localStorage 同源）共享已安装的主题包。',
    '',
    '【操作入口】',
    '  主窗口：Ctrl+Alt+C 与 Ctrl+Alt+J 同时按住，打开主题中心；',
    '  也可点击主题中心里的「导出示例模板」下载本模板 zip，改好后拖回上传区即可安装。'
  ].join('\r\n');
  function zipBytes(files) {
    var d = new Date();
    var dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    var dosDate = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    var locals = [], centrals = [], names = [], crcs = [];
    var offset = 0, cdSize = 0, i, len;
    for (i = 0; i < files.length; i++) {
      names[i] = encodeText(files[i].name);
      crcs[i] = crc32(files[i].data);
      len = 30 + names[i].length;
      locals[i] = new Uint8Array(len);
      setU32(locals[i], 0, 0x04034b50);
      setU16(locals[i], 4, 20); setU16(locals[i], 6, 0x0800); /* UTF-8 文件名标志 */
      setU16(locals[i], 8, 0); /* stored */
      setU16(locals[i], 10, dosTime); setU16(locals[i], 12, dosDate);
      setU32(locals[i], 14, crcs[i]);
      setU32(locals[i], 18, files[i].data.length);
      setU32(locals[i], 22, files[i].data.length);
      setU16(locals[i], 26, names[i].length); setU16(locals[i], 28, 0);
      locals[i].set(names[i], 30);
      len = 46 + names[i].length;
      centrals[i] = new Uint8Array(len);
      setU32(centrals[i], 0, 0x02014b50);
      setU16(centrals[i], 4, 20); setU16(centrals[i], 6, 20);
      setU16(centrals[i], 8, 0x0800); setU16(centrals[i], 10, 0);
      setU16(centrals[i], 12, dosTime); setU16(centrals[i], 14, dosDate);
      setU32(centrals[i], 16, crcs[i]);
      setU32(centrals[i], 20, files[i].data.length);
      setU32(centrals[i], 24, files[i].data.length);
      setU16(centrals[i], 28, names[i].length);
      setU16(centrals[i], 30, 0); setU16(centrals[i], 32, 0);
      setU16(centrals[i], 34, 0); setU16(centrals[i], 36, 0);
      setU32(centrals[i], 38, 0); setU32(centrals[i], 42, offset);
      centrals[i].set(names[i], 46);
      offset += locals[i].length + files[i].data.length;
      cdSize += centrals[i].length;
    }
    var out = new Uint8Array(offset + cdSize + 22);
    var p = 0;
    for (i = 0; i < files.length; i++) {
      out.set(locals[i], p); p += locals[i].length;
      out.set(files[i].data, p); p += files[i].data.length;
    }
    for (i = 0; i < files.length; i++) { out.set(centrals[i], p); p += centrals[i].length; }
    setU32(out, p, 0x06054b50);
    setU16(out, p + 4, 0); setU16(out, p + 6, 0);
    setU16(out, p + 8, files.length); setU16(out, p + 10, files.length);
    setU32(out, p + 12, cdSize); setU32(out, p + 16, offset);
    setU16(out, p + 20, 0);
    return out;
  }
  function buildTemplateZip() {
    var files = [
      { name: 'theme.json', data: encodeText(TPL_JSON) },
      { name: 'theme.css', data: encodeText(TPL_CSS) },
      { name: 'theme.js', data: encodeText(TPL_JS) },
      { name: 'README.txt', data: encodeText(TPL_README) },
      { name: 'preview.png', data: base64ToBytes(TPL_PNG) }
    ];
    return new Blob([zipBytes(files)], { type: 'application/zip' });
  }

  /* ================= 主题中心弹层（仅主窗口） ================= */
  var ICO_UPLOAD = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V4m0 0L7.5 8.5M12 4l4.5 4.5"/><path d="M4.5 15.5v2.5a2.5 2.5 0 0 0 2.5 2.5h10a2.5 2.5 0 0 0 2.5-2.5v-2.5"/></svg>';
  var ICO_DOWNLOAD = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11m0 0l-4-4m4 4l4-4"/><path d="M5 20h14"/></svg>';
  var ICO_TRASH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16"/><path d="M9 7V5h6v2"/><path d="M6.5 7l1 12h9l1-12"/><path d="M10 11v4.5m4-4.5v4.5"/></svg>';
  var ICO_CLOSE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  var ICO_CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 13l4 4L19 7"/></svg>';
  var ICO_KEYBOARD = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6 10h.01M9 10h.01M12 10h.01M15 10h.01M18 10h.01M7 13h.01M10 13h.01M13 13h.01M16 13h2"/><path d="M7 16h10"/></svg>';
  var ICO_BOX = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 7.5L12 3l8.5 4.5v9L12 21l-8.5-4.5z"/><path d="M3.5 7.5L12 12l8.5-4.5M12 12v9"/></svg>';
  function openCenter() {
    if (!X || !X.modal || !X.closeModal) return;
    var html =
      '<div class="modal-head undtp-head"><b>主题中心</b><span class="undtp-head-en">THEME CENTER</span>' +
      '<button class="icon-btn sm" type="button" data-undtp-close aria-label="关闭" title="关闭">' + ICO_CLOSE + '</button></div>' +
      '<div class="modal-body undtp-body">' +
      '<div class="undtp-tip">' + ICO_KEYBOARD +
      '<span>按住 <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>C</kbd>+<kbd>J</kbd> 可快速打开；zip 主题包可整体换肤——覆盖任意 CSS 变量与样式、注入脚本，甚至完全重构布局。</span></div>' +
      '<div class="undtp-upload" data-undtp-upload role="button" tabindex="0" aria-label="上传 zip 主题包">' +
      ICO_UPLOAD + '<b>选择或拖入 zip 主题包</b>' +
      '<span>安装后自动应用；包内 theme.css / theme.js 可覆盖任意样式与布局</span>' +
      '<input type="file" accept=".zip" hidden data-undtp-file></div>' +
      '<div class="undtp-err" hidden data-undtp-err></div>' +
      '<div class="undtp-grid" data-undtp-grid></div>' +
      '</div>' +
      '<div class="modal-foot undtp-foot">' +
      '<button class="btn small" type="button" data-undtp-template>' + ICO_DOWNLOAD + '导出示例模板</button>' +
      '<button class="btn small" type="button" data-undtp-close>关闭</button>' +
      '</div>';
    X.modal({
      html: html,
      wide: true,
      onMount: function (el) {
        var grid = el.querySelector('[data-undtp-grid]');
        var errEl = el.querySelector('[data-undtp-err]');
        var zone = el.querySelector('[data-undtp-upload]');
        var fileInput = el.querySelector('[data-undtp-file]');
        function showErr(msg) {
          if (!errEl) return;
          errEl.textContent = msg || '';
          errEl.hidden = !msg;
        }
        function renderGrid() { renderGridInto(grid); }
        function pickTheme(id) {
          var base = apply(id);
          try { document.documentElement.setAttribute('data-theme', base); } catch (e) {}
          if (X && X.setTheme) { try { X.setTheme(id); } catch (e) {} }
          renderGrid();
          var items = list();
          for (var i = 0; i < items.length; i++) {
            if (items[i].id === id) { toast('已应用主题「' + items[i].name + '」'); break; }
          }
        }
        function handleFile(file) {
          if (!file) return;
          if (!/\.zip$/i.test(file.name || '')) { showErr('请选择 .zip 格式的主题包文件'); return; }
          if (file.size > 64 * 1024 * 1024) { showErr('文件过大：主题包解压后不能超过 8MB，请确认文件正确'); return; }
          readFileArrayBuffer(file).then(function (ab) {
            return installZip(ab).then(function (meta) {
              var base = apply(meta.id);
              try { document.documentElement.setAttribute('data-theme', base); } catch (e) {}
              if (X && X.setTheme) { try { X.setTheme(meta.id); } catch (e) {} }
              showErr('');
              toast('已安装并应用主题「' + meta.name + '」');
              renderGrid();
            });
          }).catch(function (e) {
            showErr((e && e.message) ? e.message : '主题包安装失败');
          });
        }
        function readFileArrayBuffer(file) {
          if (file && typeof file.arrayBuffer === 'function') return file.arrayBuffer();
          return new Promise(function (resolve, reject) {
            var r = new FileReader();
            r.onload = function () { resolve(r.result); };
            r.onerror = function () { reject(new Error('读取文件失败')); };
            r.readAsArrayBuffer(file);
          });
        }
        function removePackFlow(id, name) {
          X.confirm('删除主题包', '确定删除主题包「' + esc(name) + '」吗？删除后无法恢复。', '删除').then(function (ok) {
            if (!ok) return;
            var wasCurrent = isCurrent(id);
            var removed = remove(id);
            if (removed && wasCurrent && X.setTheme) { try { X.setTheme(lastBuiltin || 'tide'); } catch (e) {} }
            renderGrid();
          });
        }
        var closes = el.querySelectorAll('[data-undtp-close]');
        for (var i = 0; i < closes.length; i++) {
          (function (btn) { btn.addEventListener('click', X.closeModal); })(closes[i]);
        }
        if (zone && fileInput) {
          zone.addEventListener('click', function (e) {
            if (e.target && e.target.tagName === 'INPUT') return;
            fileInput.click();
          });
          zone.addEventListener('keydown', function (e) {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); }
          });
          zone.addEventListener('dragover', function (e) { e.preventDefault(); zone.classList.add('drag'); });
          zone.addEventListener('dragenter', function (e) { e.preventDefault(); zone.classList.add('drag'); });
          zone.addEventListener('dragleave', function () { zone.classList.remove('drag'); });
          zone.addEventListener('drop', function (e) {
            e.preventDefault();
            zone.classList.remove('drag');
            var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
            handleFile(f);
          });
          fileInput.addEventListener('change', function () { handleFile(fileInput.files && fileInput.files[0]); fileInput.value = ''; });
        }
        if (grid) {
          grid.addEventListener('click', function (e) {
            var t = e.target;
            var del = t && t.closest ? t.closest('[data-undtp-del]') : null;
            if (del) {
              e.stopPropagation();
              var card = del.closest('[data-undtp-id]');
              removePackFlow(card.getAttribute('data-undtp-id'), card.getAttribute('data-undtp-name') || '');
              return;
            }
            var cardEl = t && t.closest ? t.closest('[data-undtp-id]') : null;
            if (cardEl) pickTheme(cardEl.getAttribute('data-undtp-id'));
          });
        }
        var tplBtn = el.querySelector('[data-undtp-template]');
        if (tplBtn) {
          tplBtn.addEventListener('click', function () {
            try {
              var blob = buildTemplateZip();
              var url = URL.createObjectURL(blob);
              var a = document.createElement('a');
              a.href = url;
              a.download = 'undula-theme-template.zip';
              document.body.appendChild(a);
              a.click();
              setTimeout(function () { try { URL.revokeObjectURL(url); a.remove(); } catch (e) {} }, 80);
              toast('已导出示例主题包模板 undula-theme-template.zip');
            } catch (e) {
              toast('导出失败：' + ((e && e.message) || '未知错误'), 'err');
            }
          });
        }
        renderGrid();
      }
    });
  }
  function renderGridInto(gridEl) {
    if (!gridEl) return;
    var items = list();
    var cfgTheme = (X && X.cfg) ? String(X.cfg().theme || '') : '';
    var curIsPack = !!getEntry(cfgTheme) || !!currentPackId;
    gridEl.innerHTML = items.map(function (t) {
      var on = t.pack
        ? (currentPackId === t.id || cfgTheme === t.id)
        : (!curIsPack && normalizeBuiltin(cfgTheme) === t.id);
      var cover = t.preview
        ? '<div class="undtp-cover"><img src="' + esc(t.preview) + '" alt="" loading="lazy" decoding="async"></div>'
        : '<div class="undtp-cover" style="background:' + esc(t.swatch || 'linear-gradient(135deg,#071019,#0b2a4a)') + '"></div>';
      var sub = t.pack
        ? esc(t.author || '佚名') + ' · v' + esc(t.version || '1.0.0')
        : esc(t.en || '');
      return '<div class="undtp-card' + (on ? ' on' : '') + '" data-undtp-id="' + esc(t.id) + '" data-undtp-name="' + esc(t.name) + '"' +
        (t.pack ? ' data-undtp-pack="1"' : '') + ' role="button" tabindex="0">' +
        cover +
        (on ? '<span class="undtp-check">' + ICO_CHECK + '</span>' : '') +
        '<div class="undtp-meta"><div class="undtp-meta-line"><b>' + esc(t.name) + '</b>' +
        (t.pack ? '<button class="undtp-del" type="button" data-undtp-del title="删除主题包" aria-label="删除主题包">' + ICO_TRASH + '</button>' : '') +
        '</div><span>' + sub + '</span></div>' +
        '</div>';
    }).join('');
  }

  /* ================= 快捷键：Ctrl+Alt+C + Ctrl+Alt+J 同时按住 ================= */
  function registerShortcut() {
    var held = {};
    var lastOpen = 0;
    function comboOn(e) {
      return e.ctrlKey && e.altKey && (e.code === 'KeyC' || e.code === 'KeyJ');
    }
    document.addEventListener('keydown', function (e) {
      if (!comboOn(e)) return;
      held[e.code] = true;
      if (held.KeyC && held.KeyJ) {
        var now = Date.now();
        if (now - lastOpen >= 1200) {
          lastOpen = now;
          held = {};
          openCenter();
        }
      }
    });
    document.addEventListener('keyup', function (e) {
      if (e.code === 'KeyC' || e.code === 'KeyJ') held[e.code] = false;
    });
    window.addEventListener('blur', function () { held = {}; });
  }

  /* ================= 导出 ================= */
  var API = {
    isPack: isPack,
    list: list,
    getMeta: getMeta,
    getBase: getBase,
    installZip: installZip,
    remove: remove,
    apply: apply,
    buildTemplateZip: buildTemplateZip,
    openCenter: openCenter,
    registerShortcut: registerShortcut
  };
  window.UndulaThemePack = API;
  if (X) {
    try { registerShortcut(); } catch (e) {}
  }
})();
