/* Undula · feat-media.js 自测脚本
 * 启动本地 NeteaseCloudMusicApi（api/server.js），逐个请求页面用到的只读接口。
 * 用法：node scripts/selftest-media.mjs
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);

/* api/util/request.js 在 require 时会读取 os.tmpdir()/anonymous_token，先确保存在 */
const tokenPath = path.join(os.tmpdir(), 'anonymous_token');
if (!fs.existsSync(tokenPath)) {
  try { fs.writeFileSync(tokenPath, '', 'utf8'); } catch (e) { /* ignore */ }
}

/* 预生成匿名 token（失败不阻塞自测） */
try {
  const generateConfig = require(path.join(root, 'api', 'generateConfig.js'));
  await generateConfig();
} catch (e) {
  console.log('[提示] 匿名 token 预生成失败，继续使用空 token：' + (e && e.message));
}

const { serveNcmApi } = require(path.join(root, 'api', 'server.js'));
const app = await serveNcmApi({ host: '127.0.0.1', port: 0, checkVersion: false });
if (!app.server.listening) {
  await new Promise((resolve) => app.server.once('listening', resolve));
}
const port = app.server.address().port;
const base = 'http://127.0.0.1:' + port;
console.log('');
console.log('本地 API：' + base);
console.log('');

/* 游客凭证（与播放器启动流程一致，避免 -462 风控） */
let cookie = '';
try {
  const res = await fetch(base + '/register/anonimous', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}'
  });
  const j = await res.json().catch(() => ({}));
  cookie = j.cookie || '';
} catch (e) { /* ignore */ }
console.log('[游客凭证] ' + (cookie ? 'OK（' + cookie.length + ' 字节）' : '未获取，部分接口可能受限'));
console.log('');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(route, params) {
  const q = new URLSearchParams(Object.assign({ timestamp: Date.now() }, params || {}));
  const url = base + route + '?' + q.toString();
  const t0 = Date.now();
  const res = await fetch(url, { headers: cookie ? { Cookie: cookie } : {}, cache: 'no-store' });
  let body = {};
  try { body = await res.json(); } catch (e) { body = {}; }
  return { status: res.status, body, ms: Date.now() - t0, url };
}

function summarize(obj) {
  if (obj == null) return 'null';
  if (Array.isArray(obj)) return obj.length + ' 条';
  if (typeof obj === 'object') {
    const keys = Object.keys(obj).slice(0, 6);
    return '字段 ' + keys.join(',');
  }
  return String(obj);
}

function pick(body, keys) {
  let cur = body;
  for (const k of keys) {
    if (cur == null) return null;
    cur = cur[k];
  }
  return cur;
}

/* 每条用例：route / 参数 / 期望 / 摘要函数（返回展示文本） */
const CASES = [
  /* ---------- 电台总览 ---------- */
  { group: '电台', route: '/dj/recommend', params: {}, pick: (b) => (pick(b, ['djRadios']) || []).length + ' 个推荐电台' },
  { group: '电台', route: '/dj/hot', params: { limit: 6 }, pick: (b) => (pick(b, ['djRadios']) || []).length + ' 个热门电台' },
  { group: '电台', route: '/dj/banner', params: {}, pick: (b) => (pick(b, ['data']) || []).length + ' 条 banner' },
  { group: '电台', route: '/dj/catelist', params: {}, pick: (b) => (pick(b, ['categories']) || []).length + ' 个分类' },
  { group: '电台', route: '/dj/category/recommend', params: {}, pick: (b) => (pick(b, ['data']) || []).length + ' 组推荐分类' },
  { group: '电台', route: '/dj/category/excludehot', params: {}, pick: (b) => (pick(b, ['data']) || []).length + ' 个非热门分类' },
  { group: '电台', route: '/dj/personalize/recommend', params: { limit: 6 }, pick: (b) => (pick(b, ['data']) || []).length + ' 个个性推荐' },
  { group: '电台', route: '/dj/today/perfered', params: {}, pick: (b) => (pick(b, ['data']) || []).length + ' 个今日优选（游客可能为空）' },
  { group: '电台', route: '/dj/radio/hot', params: { cateId: 3, limit: 6 }, pick: (b) => (pick(b, ['djRadios']) || []).length + ' 个分类热门' },
  { group: '电台', route: '/djRadio/top', params: { sortIndex: 1 }, expect: 'upstream', expectNote: '上游固定返回 302 系统错误', pick: (b) => summarize(b) },
  { group: '电台', route: '/dj/toplist', params: { type: 'new', limit: 6 }, pick: (b) => (pick(b, ['toplist']) || []).length + ' 个新晋电台' },
  { group: '电台', route: '/dj/toplist/newcomer', params: { limit: 6 }, pick: (b) => (pick(b, ['data', 'list']) || []).length + ' 位新人主播' },
  { group: '电台', route: '/dj/toplist/popular', params: { limit: 6 }, pick: (b) => (pick(b, ['data', 'list']) || []).length + ' 位热门主播' },
  { group: '电台', route: '/dj/toplist/pay', params: { limit: 6 }, pick: (b) => (pick(b, ['data', 'list']) || []).length + ' 个付费精品' },
  { group: '电台', route: '/dj/toplist/hours', params: { limit: 6 }, pick: (b) => (pick(b, ['data', 'list']) || []).length + ' 位 24h 主播' },
  { group: '电台', route: '/dj/program/toplist', params: { limit: 6 }, pick: (b) => (pick(b, ['toplist']) || []).length + ' 个节目榜节目' },
  { group: '电台', route: '/dj/program/toplist/hours', params: { limit: 6 }, pick: (b) => (pick(b, ['data', 'list']) || []).length + ' 个 24h 节目' },
  { group: '电台', route: '/dj/recommend/type', params: { type: 3 }, pick: (b) => (pick(b, ['djRadios']) || []).length + ' 个类型推荐电台' },

  /* ---------- 电台详情 / 节目 ---------- */
  { group: '电台详情', route: '/dj/detail', params: { rid: 336355127 }, pick: (b) => '电台《' + (pick(b, ['data', 'name']) || '') + '》' },
  { group: '电台详情', route: '/dj/program', params: { rid: 336355127, limit: 3 }, pick: (b) => (pick(b, ['programs']) || []).length + ' 期节目（共 ' + (pick(b, ['count']) || 0) + '）' },
  { group: '电台详情', route: '/dj/program/detail', params: { id: 1367665101 }, pick: (b) => '节目《' + (pick(b, ['program', 'name']) || '') + '》，mainSong=' + (pick(b, ['program', 'mainSong', 'id']) || '-') },
  { group: '电台详情', route: '/dj/subscriber', params: { id: 336355127, limit: 6 }, pick: (b) => (pick(b, ['subscribers']) || []).length + ' 位订阅者' },
  { group: '电台详情', route: '/dj/paygift', params: { limit: 6 }, pick: (b) => (pick(b, ['data', 'list']) || []).length + ' 个付费电台' },
  { group: '电台详情', route: '/comment/dj', params: { id: 1367665101, limit: 3 }, pick: (b) => ((pick(b, ['comments']) || []).length + (pick(b, ['hotComments']) || []).length) + ' 条节目评论' },

  /* ---------- MV ---------- */
  { group: 'MV', route: '/mv/all', params: { area: '全部', type: '全部', order: '上升最快', limit: 6 }, pick: (b) => (pick(b, ['data']) || []).length + ' 个 MV（共 ' + (pick(b, ['count']) || 0) + '）' },
  { group: 'MV', route: '/mv/first', params: { limit: 6 }, pick: (b) => (pick(b, ['data']) || []).length + ' 个最新 MV' },
  { group: 'MV', route: '/mv/exclusive/rcmd', params: { limit: 6 }, pick: (b) => (pick(b, ['data']) || []).length + ' 个网易出品 MV' },
  { group: 'MV', route: '/top/mv', params: { limit: 6 }, pick: (b) => (pick(b, ['data']) || []).length + ' 个排行 MV' },
  { group: 'MV', route: '/mv/sublist', params: {}, pick: (b) => (pick(b, ['data']) || []).length + ' 个收藏 MV（游客为空）' },
  { group: 'MV', route: '/mv/detail', params: { mvid: 5436712 }, pick: (b) => 'MV《' + (pick(b, ['data', 'name']) || '') + '》，歌手 ' + (pick(b, ['data', 'artistName']) || '') },
  { group: 'MV', route: '/mv/detail/info', params: { mvid: 5436712 }, pick: (b) => '点赞 ' + (pick(b, ['likedCount']) || 0) + ' / 评论 ' + (pick(b, ['commentCount']) || 0) },
  { group: 'MV', route: '/mv/url', params: { id: 5436712 }, pick: (b) => (pick(b, ['data', 'url']) ? '已返回播放地址' : '无播放地址') },
  { group: 'MV', route: '/simi/mv', params: { mvid: 5436712 }, pick: (b) => (pick(b, ['mvs']) || []).length + ' 个相似 MV' },
  { group: 'MV', route: '/artist/mv', params: { id: 2116, limit: 3 }, pick: (b) => (pick(b, ['mvs']) || []).length + ' 个歌手 MV' },
  { group: 'MV', route: '/comment/mv', params: { id: 5436712, limit: 3 }, pick: (b) => ((pick(b, ['comments']) || []).length + (pick(b, ['hotComments']) || []).length) + ' 条 MV 评论' },

  /* ---------- 视频 ---------- */
  { group: '视频', route: '/video/detail', params: { id: 'F55C7BE57381AE01C7AF02920787900D' }, pick: (b) => '视频《' + (pick(b, ['data', 'title']) || '') + '》' },
  { group: '视频', route: '/video/detail/info', params: { vid: 'F55C7BE57381AE01C7AF02920787900D' }, pick: (b) => '点赞 ' + (pick(b, ['likedCount']) || 0) + ' / 评论 ' + (pick(b, ['commentCount']) || 0) },
  { group: '视频', route: '/video/url', params: { id: 'F55C7BE57381AE01C7AF02920787900D' }, pick: (b) => ((pick(b, ['urls']) || [])[0] && pick(b, ['urls'])[0].url ? '已返回播放地址' : '无播放地址') },
  { group: '视频', route: '/related/allvideo', params: { id: 'F55C7BE57381AE01C7AF02920787900D' }, pick: (b) => (pick(b, ['data']) || []).length + ' 个相关视频' },

  /* ---------- 数字专辑 ---------- */
  { group: '数字专辑', route: '/album/songsaleboard', params: { type: 'daily' }, pick: (b) => (pick(b, ['products']) || []).length + ' 张数字专辑' },
  { group: '数字专辑', route: '/digitalAlbum/sales', params: { ids: '156507145' }, pick: (b) => '销量字段 ' + summarize(pick(b, ['data'])) },
  { group: '数字专辑', route: '/digitalAlbum/detail', params: { id: 156507145 }, pick: (b) => '数字专辑《' + (pick(b, ['album', 'albumName']) || '') + '》，price=' + (pick(b, ['product', 'price']) || '-') },
  { group: '数字专辑', route: '/digitalAlbum/purchased', params: { limit: 10 }, pick: (b) => (pick(b, ['paidAlbums']) || []).length + ' 张已购（游客为空）' },

  /* ---------- 播客 ---------- */
  { group: '播客', route: '/voicelist/search', params: { limit: 10 }, expect: 'login', expectNote: '工作台播客列表需登录，游客返回空', pick: (b) => (pick(b, ['data', 'list']) || []).length + ' 个播客（游客为空）' },
  { group: '播客', route: '/voicelist/list/search', params: { limit: 10 }, expect: 'login', expectNote: '声音搜索需登录，游客返回空', pick: (b) => (pick(b, ['data', 'list']) || []).length + ' 个声音（游客为空）' },
  { group: '播客', route: '/voicelist/list', params: { voiceListId: 1, limit: 5 }, expect: 'login', expectNote: '接口限制：只允许操作自己的播客', pick: (b) => summarize(b) },
  { group: '播客', route: '/voicelist/detail', params: { id: 1 }, expect: 'login', expectNote: '接口限制：只允许操作自己的播客', pick: (b) => summarize(b) },
  { group: '播客', route: '/voice/detail', params: { id: 1 }, pick: (b) => (pick(b, ['data']) ? '声音字段 ' + summarize(pick(b, ['data'])) : 'data 为空（游客 / 非本人）') },
  { group: '播客', route: '/voice/lyric', params: { id: 1 }, expect: 'login', expectNote: '未获取到权限信息（需登录且为本人声音）', pick: (b) => summarize(b) },

  /* ---------- 曲风 ---------- */
  { group: '曲风', route: '/style/list', params: {}, pick: (b) => (pick(b, ['data']) || []).length + ' 个一级曲风' },
  { group: '曲风', route: '/style/detail', params: { tagId: 1000 }, pick: (b) => '曲风《' + (pick(b, ['data', 'name']) || '') + '》' },
  { group: '曲风', route: '/style/song', params: { tagId: 1000, size: 20, cursor: 0, sort: 0 }, pick: (b) => (pick(b, ['data', 'songs']) || []).length + ' 首曲风歌曲' },
  { group: '曲风', route: '/style/album', params: { tagId: 1000, size: 20, cursor: 0, sort: 0 }, pick: (b) => (pick(b, ['data', 'albums']) || []).length + ' 张曲风专辑' },
  { group: '曲风', route: '/style/artist', params: { tagId: 1000, size: 20, cursor: 0 }, pick: (b) => (pick(b, ['data', 'artists']) || []).length + ' 位曲风歌手' },
  { group: '曲风', route: '/style/playlist', params: { tagId: 1000, size: 20, cursor: 0 }, pick: (b) => (pick(b, ['data', 'playlist']) || []).length + ' 个曲风歌单' },
  { group: '曲风', route: '/style/preference', params: {}, pick: (b) => summarize(pick(b, ['data'])) + '（游客 / 未设置时为空）' }
];

const WRITE_CASES = [
  { route: '/dj/sub', note: '订阅 / 取消订阅电台（写操作，需登录）' },
  { route: '/mv/sub', note: '收藏 / 取消收藏 MV（写操作，需登录）' },
  { route: '/video/sub', note: '收藏 / 取消收藏视频（写操作，需登录）' },
  { route: '/digitalAlbum/ordering', note: '数字专辑下单（真实支付写操作，不在自测中调用）' },
  { route: '/voice/delete', note: '删除声音（写操作，仅作者本人）' }
];

let pass = 0;
let fail = 0;
let skip = 0;
let lastGroup = '';

function printResult(tag, route, note, ms) {
  const pad = (s, n) => (s + ' '.repeat(n)).slice(0, n);
  console.log('[' + tag + '] ' + pad(route, 34) + ' ' + (note || '') + (ms != null ? '  (' + ms + 'ms)' : ''));
}

for (const item of CASES) {
  if (item.group !== lastGroup) {
    console.log('---- ' + item.group + ' ----');
    lastGroup = item.group;
  }
  let result;
  try {
    result = await call(item.route, item.params);
  } catch (e) {
    fail++;
    printResult('FAIL', item.route, '请求异常：' + e.message);
    continue;
  }
  const code = result.body && result.body.code;
  const msg = (result.body && (result.body.message || result.body.msg)) || '';
  let note = '';
  try { note = item.pick ? String(item.pick(result.body) || '') : summarize(result.body); } catch (e) { note = '解析异常'; }

  if (code === -462) {
    await sleep(1200);
    try { result = await call(item.route, item.params); } catch (e) { /* keep */ }
  }
  const code2 = result.body && result.body.code;

  if (item.expect === 'upstream' && (code2 === 302 || code2 === 301)) {
    skip++;
    printResult('SKIP-UPSTREAM', item.route, item.expectNote + '（code ' + code2 + '）', result.ms);
  } else if (item.expect === 'login' && (code2 === 301 || code2 === 302 || code2 === 400 || code2 === 401)) {
    skip++;
    printResult('SKIP-LOGIN', item.route, item.expectNote + '（code ' + code2 + (msg ? '，' + msg : '') + '）', result.ms);
  } else if (code2 === 301 || code2 === 401) {
    skip++;
    printResult('SKIP-LOGIN', item.route, '需要登录（code ' + code2 + '）', result.ms);
  } else if (code2 && code2 !== 200) {
    fail++;
    printResult('FAIL', item.route, 'code ' + code2 + (msg ? '，' + msg : ''), result.ms);
  } else {
    pass++;
    printResult('PASS', item.route, note || summarize(result.body), result.ms);
  }
  await sleep(120);
}

console.log('');
console.log('---- 写操作（不在只读自测中调用） ----');
for (const w of WRITE_CASES) {
  console.log('[SKIP-WRITE] ' + (w.route + ' '.repeat(34)).slice(0, 34) + ' ' + w.note);
}

console.log('');
console.log('==== 自测汇总 ====');
console.log('PASS  ' + pass);
console.log('FAIL  ' + fail);
console.log('SKIP  ' + skip + '（SKIP-LOGIN ' + skip + ' / SKIP-WRITE ' + WRITE_CASES.length + '）');
console.log('覆盖只读接口 ' + CASES.length + ' 个 + 写操作 ' + WRITE_CASES.length + ' 个，共 ' + (CASES.length + WRITE_CASES.length) + ' 个 route');
console.log(fail === 0 ? '结果：全部通过（需要登录 / 上游异常的接口已标注 SKIP）' : '结果：存在 FAIL，请检查上面的输出');

await new Promise((resolve) => app.server.close(resolve));
process.exit(fail === 0 ? 0 : 1);
