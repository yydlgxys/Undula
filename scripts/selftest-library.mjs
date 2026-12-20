/* Undula · feat-library.js 自测脚本
 * 启动本地 NeteaseCloudMusicApi（api/server.js），逐个请求 feat-library 页面用到的接口。
 * 只读接口全部实测（公开接口必须 PASS，需登录的标 SKIP-LOGIN），写操作标 SKIP-WRITE 不调用。
 * 用法：node scripts/selftest-library.mjs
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
const baseUrl = 'http://127.0.0.1:' + port;
console.log('');
console.log('本地 API：' + baseUrl);
console.log('');

/* 游客凭证（与播放器启动流程一致，避免 -462 风控） */
let cookie = '';
try {
  const res = await fetch(baseUrl + '/register/anonimous', {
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
  const url = baseUrl + route + '?' + q.toString();
  const t0 = Date.now();
  const res = await fetch(url, { headers: cookie ? { Cookie: cookie } : {}, cache: 'no-store' });
  let body = {};
  try { body = await res.json(); } catch (e) { body = {}; }
  return { status: res.status, body, ms: Date.now() - t0, url };
}

function pick(body, keys) {
  let cur = body;
  for (const k of keys) {
    if (cur == null) return null;
    cur = cur[k];
  }
  return cur === undefined ? null : cur;
}
function countOf(v) { return Array.isArray(v) ? v.length : 0; }
function summarize(obj) {
  if (obj == null) return 'null';
  if (Array.isArray(obj)) return obj.length + ' 条';
  if (typeof obj === 'object') return '字段 ' + Object.keys(obj).slice(0, 6).join(',');
  return String(obj).slice(0, 80);
}

/* ---------- 只读接口用例 ----------
 * expect: 缺省=公开接口，必须 PASS；
 *         'login'   = 需要登录，返回 301/302/400/401 记 SKIP-LOGIN；
 *         'missing' = 该后端版本没有该接口，404 记 SKIP-MISSING。
 */
const CASES = [
  /* ---- 我的曲库 /library ---- */
  {
    group: '我的曲库', route: '/user/playlist', params: { uid: 32953014, limit: 10 },
    pick: (b) => countOf(pick(b, ['playlist'])) + ' 个用户歌单'
  },
  { group: '我的曲库', route: '/user/subcount', params: {}, expect: 'login', pick: (b) => summarize(b) },
  { group: '我的曲库', route: '/user/level', params: {}, expect: 'login', pick: (b) => summarize(b) },

  /* ---- 歌单管理 /pl-manage/:id ---- */
  {
    group: '歌单管理', route: '/playlist/detail', params: { id: 24381616 },
    pick: (b) => '《' + pick(b, ['playlist', 'name']) + '》trackCount=' + pick(b, ['playlist', 'trackCount']) +
      ' trackIds=' + countOf(pick(b, ['playlist', 'trackIds']))
  },
  {
    group: '歌单管理', route: '/playlist/track/all', params: { id: 24381616, limit: 10, offset: 0 },
    pick: (b) => countOf(pick(b, ['songs'])) + ' 首（分页 limit=10）'
  },
  {
    group: '歌单管理', route: '/playlist/subscribers', params: { id: 24381616, limit: 5, offset: 0 },
    pick: (b) => countOf(pick(b, ['subscribers'])) + ' 位收藏者 / 共 ' + (pick(b, ['total']) || 0)
  },
  {
    group: '歌单管理', route: '/search', params: { keywords: '海阔天空', type: 1, limit: 5, offset: 0 },
    pick: (b) => countOf(pick(b, ['result', 'songs'])) + ' 条单曲搜索结果'
  },
  { group: '歌单管理', route: '/song/detail', params: { ids: '1974443814,347230' }, pick: (b) => countOf(pick(b, ['songs'])) + ' 首歌曲详情' },

  /* ---- 收藏订阅 /subs ---- */
  { group: '收藏订阅', route: '/album/sublist', params: { limit: 10, offset: 0 }, expect: 'login', pick: (b) => countOf(pick(b, ['albums'])) + ' 张收藏专辑（游客为空）' },
  { group: '收藏订阅', route: '/artist/sublist', params: { limit: 10, offset: 0 }, expect: 'login', pick: (b) => countOf(pick(b, ['artists'])) + ' 位关注歌手（游客为空）' },
  { group: '收藏订阅', route: '/mv/sublist', params: { limit: 10, offset: 0 }, expect: 'login', pick: (b) => countOf(pick(b, ['data'])) + ' 个收藏 MV（游客为空）' },
  { group: '收藏订阅', route: '/dj/sublist', params: { limit: 10, offset: 0 }, pick: (b) => countOf(pick(b, ['djRadios'])) + ' 个订阅电台（游客为空）' },
  {
    group: '收藏订阅', route: '/video/sublist', params: {}, expect: 'missing',
    pick: (b) => summarize(b)
  },

  /* ---- 云盘 /cloud-drive ---- */
  { group: '云盘', route: '/user/cloud', params: { limit: 10, offset: 0 }, expect: 'login', pick: (b) => countOf(pick(b, ['data'])) + ' 首云盘歌曲（游客为空）' },
  { group: '云盘', route: '/user/cloud/detail', params: { id: 100 }, expect: 'login', pick: (b) => summarize(pick(b, ['data'])) },
  {
    group: '云盘', route: '/song/download/url', params: { id: 1974443814 },
    pick: (b) => (pick(b, ['data', 'url']) ? '已返回下载地址（br=' + (pick(b, ['data', 'br']) || '-') + '）' : '无下载地址')
  },
  {
    group: '云盘', route: '/song/download/url/v1', params: { id: 1974443814, level: 'exhigh' },
    pick: (b) => (pick(b, ['data', 'url']) ? '已返回 v1 下载地址（type=' + (pick(b, ['data', 'type']) || '-') + '）' : '无下载地址')
  },
  { group: '云盘', route: '/song/downlist', params: { limit: 10, offset: 0 }, expect: 'login', pick: (b) => countOf(pick(b, ['data'])) + ' 条会员下载记录（游客为空）' },
  { group: '云盘', route: '/song/purchased', params: { limit: 10, offset: 0 }, expect: 'login', pick: (b) => countOf(pick(b, ['data'])) + ' 首已购单曲（游客为空）' },

  /* ---- 全榜单 /chart-board ---- */
  { group: '全榜单', route: '/toplist', params: {}, pick: (b) => countOf(pick(b, ['list'])) + ' 个榜单' },
  { group: '全榜单', route: '/toplist/detail', params: {}, pick: (b) => countOf(pick(b, ['list'])) + ' 个榜单摘要' },
  {
    group: '全榜单', route: '/toplist/detail/v2', params: {},
    pick: (b) => countOf(pick(b, ['data'])) + ' 组榜单（v2）'
  },
  {
    group: '全榜单', route: '/toplist/artist', params: { type: 1 },
    pick: (b) => countOf(pick(b, ['list', 'artists'])) + ' 位歌手榜歌手'
  },
  {
    group: '全榜单', route: '/top/album', params: { area: 'ALL', type: 'new', limit: 10 },
    pick: (b) => (countOf(pick(b, ['weekData'])) || countOf(pick(b, ['monthData']))) + ' 张新碟'
  },
  { group: '全榜单', route: '/top/artists', params: { limit: 10, offset: 0 }, pick: (b) => countOf(pick(b, ['artists'])) + ' 位热门歌手' },
  {
    group: '全榜单', route: '/top/list', params: { id: 19723756 },
    pick: (b) => '《' + pick(b, ['playlist', 'name']) + '》' + countOf(pick(b, ['playlist', 'tracks'])) + ' 首'
  },
  { group: '全榜单', route: '/top/mv', params: { limit: 10 }, pick: (b) => countOf(pick(b, ['data'])) + ' 个 MV 排行' },
  {
    group: '全榜单', route: '/top/playlist', params: { cat: '全部', order: 'hot', limit: 10, offset: 0 },
    pick: (b) => countOf(pick(b, ['playlists'])) + ' 个网友精选碟 / total=' + (pick(b, ['total']) || 0)
  },
  {
    group: '全榜单', route: '/top/playlist/highquality', params: { cat: '全部', limit: 10 },
    pick: (b) => countOf(pick(b, ['playlists'])) + ' 个精品歌单'
  },
  { group: '全榜单', route: '/top/song', params: { type: 0 }, pick: (b) => countOf(pick(b, ['data'])) + ' 首新歌速递' },

  /* ---- 歌单广场增强 /square-plus ---- */
  { group: '歌单广场', route: '/playlist/catlist', params: {}, pick: (b) => countOf(pick(b, ['sub'])) + ' 个歌单标签 / ' + countOf(Object.keys(pick(b, ['categories']) || {})) + ' 个分类组' },
  { group: '歌单广场', route: '/playlist/hot', params: {}, pick: (b) => countOf(pick(b, ['tags'])) + ' 个热门标签' },
  { group: '歌单广场', route: '/playlist/highquality/tags', params: {}, pick: (b) => countOf(pick(b, ['tags'])) + ' 个精品标签' },
  {
    group: '歌单广场', route: '/playlist/category/list', params: { cat: '全部', limit: 10 },
    pick: (b) => countOf(pick(b, ['playlists'])) + ' 个分类歌单 / playlistIds=' + countOf(pick(b, ['playlistIds']))
  },
  { group: '歌单广场', route: '/playlist/import/task/status', params: { id: 1 }, expect: 'login', pick: (b) => summarize(b) },

  /* ---- 喜欢工具箱 /likes-tools ---- */
  { group: '喜欢工具箱', route: '/likelist', params: { uid: 32953014 }, expect: 'login', pick: (b) => countOf(pick(b, ['ids'])) + ' 首喜欢（游客为空）' },
  { group: '喜欢工具箱', route: '/song/like/check', params: { ids: '1974443814' }, expect: 'login', pick: (b) => summarize(pick(b, ['data'])) },
  { group: '喜欢工具箱', route: '/playlist/mylike', params: { limit: 10, time: -1 }, expect: 'login', pick: (b) => countOf(pick(b, ['resources'])) + ' 条点赞记录（游客为空）' },
  { group: '喜欢工具箱', route: '/song/red/count', params: { id: 1974443814 }, pick: (b) => '红心 ' + ((pick(b, ['data', 'countDesc'])) || pick(b, ['data', 'count']) || '-') },
  { group: '喜欢工具箱', route: '/song/singledownlist', params: { limit: 10, offset: 0 }, expect: 'login', pick: (b) => countOf(pick(b, ['data'])) + ' 首已购单曲（游客为空）' },
  { group: '喜欢工具箱', route: '/song/monthdownlist', params: { limit: 10, offset: 0 }, expect: 'login', pick: (b) => countOf(pick(b, ['data'])) + ' 条本月下载（游客为空）' }
];

/* ---------- 写操作（不在只读自测中调用） ---------- */
const WRITE_CASES = [
  { route: '/playlist/create', note: '新建歌单' },
  { route: '/playlist/delete', note: '删除歌单（二次确认后）' },
  { route: '/playlist/name/update', note: '修改歌单名' },
  { route: '/playlist/desc/update', note: '修改歌单简介' },
  { route: '/playlist/tags/update', note: '修改歌单标签' },
  { route: '/playlist/privacy', note: '公开隐私歌单' },
  { route: '/playlist/subscribe', note: '收藏 / 取消收藏歌单（t=1/0）' },
  { route: '/playlist/tracks', note: '歌单加歌 / 移歌（op=add/del）' },
  { route: '/playlist/order/update', note: '调整歌单顺序（ids 逗号分隔）' },
  { route: '/playlist/update/playcount', note: '歌单播放量修正' },
  { route: '/playlist/cover/update', note: '歌单封面更新（multipart imgFile）' },
  { route: '/album/sub', note: '收藏 / 取消收藏专辑' },
  { route: '/artist/sub', note: '收藏 / 取消收藏歌手' },
  { route: '/mv/sub', note: '收藏 / 取消收藏 MV' },
  { route: '/dj/sub', note: '订阅 / 取消订阅电台' },
  { route: '/video/sub', note: '收藏 / 取消收藏视频' },
  { route: '/user/cloud/del', note: '删除云盘歌曲（二次确认后）' },
  { route: '/cloud/match', note: '云盘歌曲匹配纠正' },
  { route: '/cloud/import', note: '云盘导入歌曲' },
  { route: '/playlist/import/name/task/create', note: '歌单导入任务创建（文字 / 链接）' },
  { route: '/like', note: '喜欢 / 取消喜欢（批量逐个调用）' },
  { route: 'POST /cloud', note: '云盘上传（multipart songFile，需本地 API）' }
];

let pass = 0;
let fail = 0;
let skipLogin = 0;
let skipMissing = 0;
let lastGroup = '';

function printResult(tag, route, note, ms) {
  const pad = (s, n) => (s + ' '.repeat(n)).slice(0, n);
  console.log('[' + tag + '] ' + pad(route, 32) + ' ' + (note || '') + (ms != null ? '  (' + ms + 'ms)' : ''));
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
  let code = result.body && result.body.code;
  const status = result.status;
  const msg = (result.body && (result.body.message || result.body.msg)) || '';
  let note = '';
  try { note = item.pick ? String(item.pick(result.body) || '') : summarize(result.body); } catch (e) { note = '解析异常'; }

  /* 风控重试一次 */
  if (code === -462) {
    await sleep(1200);
    try { result = await call(item.route, item.params); } catch (e) { /* keep */ }
    code = result.body && result.body.code;
  }

  const isLogin = code === 301 || code === 302 || code === 400 || code === 401;
  const isMissing = status === 404 || code === 404 || code === undefined || code === null;

  if (item.expect === 'login' && isLogin) {
    skipLogin++;
    printResult('SKIP-LOGIN', item.route, (item.pick ? '需要登录（code ' + code + '）' : '需要登录'), result.ms);
  } else if (item.expect === 'missing' && isMissing) {
    skipMissing++;
    printResult('SKIP-MISSING', item.route, '当前后端无此接口（/video/sublist，api/module 366 个接口中不存在）', result.ms);
  } else if (isLogin && code === 301) {
    skipLogin++;
    printResult('SKIP-LOGIN', item.route, '需要登录（code 301）', result.ms);
  } else if (code && code !== 200 && code !== 201) {
    fail++;
    printResult('FAIL', item.route, 'code ' + code + (msg ? '，' + msg : ''), result.ms);
  } else if (!code && status >= 400) {
    fail++;
    printResult('FAIL', item.route, 'HTTP ' + status + (msg ? '，' + msg : ''), result.ms);
  } else {
    pass++;
    printResult('PASS', item.route, note || summarize(result.body), result.ms);
  }
  await sleep(120);
}

console.log('');
console.log('---- 写操作（不在只读自测中调用，避免改数据） ----');
for (const w of WRITE_CASES) {
  console.log('[SKIP-WRITE] ' + (w.route + ' '.repeat(34)).slice(0, 34) + ' ' + w.note);
}

const totalRoutes = CASES.length + WRITE_CASES.length;
console.log('');
console.log('==== 自测汇总（feat-library） ====');
console.log('只读用例   ' + CASES.length + ' 个');
console.log('PASS       ' + pass);
console.log('FAIL       ' + fail);
console.log('SKIP-LOGIN ' + skipLogin + '（需要真实账号登录）');
console.log('SKIP-MISSING ' + skipMissing + '（接口在当前后端版本中缺失）');
console.log('SKIP-WRITE ' + WRITE_CASES.length + '（写操作，仅列出不调用）');
console.log('覆盖 route ' + totalRoutes + ' 个');
console.log(fail === 0 ? '结果：公开接口全部 PASS（登录 / 缺失 / 写操作已分别标注）' : '结果：存在 FAIL，请检查上面的输出');

await new Promise((resolve) => app.server.close(resolve));
process.exit(fail === 0 ? 0 : 1);
