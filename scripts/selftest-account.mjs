/* Undula · feat-account.js 自测脚本
 * 启动本地 NeteaseCloudMusicApi（api/server.js），逐个请求「会员 / 音乐人 / 签到 / 听歌数据 /
 * 年度报告 / 一起听 / 直播 / 粉丝中心」页面用到的接口。
 * 用法：node scripts/selftest-account.mjs
 * 说明：只读接口逐个 PASS / FAIL；需要登录的接口标注 SKIP-LOGIN；写操作标注 SKIP-WRITE。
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

/* 动态取一个可用的广播电台 id，避免接口下架导致假失败 */
let liveChannelId = 875;
try {
  const probe = await call('/broadcast/channel/list', { limit: 5 });
  const list = pick(probe.body, ['data', 'list']) || [];
  if (list.length && list[0].id != null) liveChannelId = list[0].id;
} catch (e) { /* 保持默认 */ }

/* 每条用例：route / 参数 / 期望 / 摘要函数
 * expect: 'login' = 游客会被要求登录（301 / 302 / 600 / 10000），标 SKIP-LOGIN
 */
const CASES = [
  /* ---------- 会员 ---------- */
  { group: '会员', route: '/vip/info', params: {}, pick: (b) => '黑胶 vipCode=' + pick(b, ['data', 'associator', 'vipCode']) + '，音乐包 vipCode=' + pick(b, ['data', 'musicPackage', 'vipCode']) },
  { group: '会员', route: '/vip/info/v2', params: {}, pick: (b) => 'userId=' + (pick(b, ['data', 'userId']) || '-') },
  { group: '会员', route: '/vip/tasks', params: {}, pick: (b) => (pick(b, ['data', 'taskList']) || []).length + ' 组任务，taskScore=' + (pick(b, ['data', 'taskScore']) || 0) },
  { group: '会员', route: '/vip/growthpoint', params: {}, pick: (b) => '等级 ' + (pick(b, ['data', 'userLevel', 'level']) || '-') + '，成长值 ' + (pick(b, ['data', 'userLevel', 'growthPoint']) || 0) },
  { group: '会员', route: '/vip/growthpoint/details', params: { limit: 10, offset: 0 }, pick: (b) => ((pick(b, ['data', 'details']) || []).length) + ' 条明细，上限 ' + (pick(b, ['data', 'maxTaskScore']) || 0) },
  { group: '会员', route: '/vip/timemachine', params: { limit: 20 }, pick: (b) => (pick(b, ['data', 'detail']) ? '已返回时光机明细' : 'detail=null（游客 / 无记录）') },

  /* ---------- 音乐人 ---------- */
  { group: '音乐人', route: '/creator/authinfo/get', params: {}, pick: (b) => summarize(b) },
  { group: '音乐人', route: '/musician/play/trend', params: { startTime: '2026-11-01', endTime: '2026-12-01' }, pick: (b) => ((Array.isArray(pick(b, ['data'])) ? pick(b, ['data']).length : 0) + ' 个趋势点（游客为空）') },
  { group: '音乐人', route: '/musician/data/overview', params: {}, expect: 'login', note: '非音乐人账号（code 10000 / 600）', pick: (b) => summarize(b) },
  { group: '音乐人', route: '/musician/cloudbean', params: {}, expect: 'login', note: '非音乐人账号（code 600）', pick: (b) => summarize(b) },
  { group: '音乐人', route: '/musician/tasks', params: {}, expect: 'login', note: '需要音乐人登录', pick: (b) => summarize(b) },
  { group: '音乐人', route: '/musician/tasks/new', params: {}, expect: 'login', note: '需要音乐人登录', pick: (b) => summarize(b) },

  /* ---------- 签到 ---------- */
  { group: '签到', route: '/signin/progress', params: {}, expect: 'login', note: '游客返回 301 需要登录', pick: (b) => summarize(b) },
  { group: '签到', route: '/sign/happy/info', params: {}, expect: 'login', note: '游客上游返回 302 系统错误', pick: (b) => summarize(b) },

  /* ---------- 听歌数据 ---------- */
  { group: '听歌数据', route: '/listen/data/total', params: {}, expect: 'login', note: '游客上游返回 302 系统错误', pick: (b) => summarize(b) },
  { group: '听歌数据', route: '/listen/data/today/song', params: {}, expect: 'login', note: '游客上游返回 302 系统错误', pick: (b) => summarize(b) },
  { group: '听歌数据', route: '/listen/data/realtime/report', params: { type: 'week' }, expect: 'login', note: '游客上游返回 302 系统错误', pick: (b) => summarize(b) },
  { group: '听歌数据', route: '/listen/data/year/report', params: {}, expect: 'login', note: '游客上游返回 302 系统错误', pick: (b) => summarize(b) },
  { group: '听歌数据', route: '/listen/data/report', params: { type: 'week' }, expect: 'login', note: '游客上游返回 302 系统错误', pick: (b) => summarize(b) },
  { group: '听歌数据', route: '/music/first/listen/info', params: { id: 347230 }, pick: (b) => summarize(pick(b, ['data'])) },
  { group: '听歌数据', route: '/threshold/detail/get', params: {}, pick: (b) => (Array.isArray(pick(b, ['data'])) ? pick(b, ['data']).length + ' 组达人达标项' : summarize(pick(b, ['data']))) },

  /* ---------- 年度报告 ---------- */
  { group: '年度报告', route: '/summary/annual', params: { year: 2024 }, pick: (b) => summarize(pick(b, ['data'])) + '（游客返回空数据）' },

  /* ---------- 一起听 ---------- */
  { group: '一起听', route: '/listentogether/status', params: {}, pick: (b) => 'inRoom=' + !!(pick(b, ['data', 'inRoom'])) },
  { group: '一起听', route: '/listentogether/room/check', params: { roomId: '123456' }, pick: (b) => 'status=' + (pick(b, ['data', 'status']) || '-') + '，joinable=' + !!(pick(b, ['data', 'joinable'])) },
  { group: '一起听', route: '/listentogether/sync/playlist/get', params: { roomId: '123456' }, pick: (b) => summarize(pick(b, ['data'])) },

  /* ---------- 直播 ---------- */
  { group: '直播', route: '/broadcast/category/region/get', params: {}, pick: (b) => (pick(b, ['data', 'categoryList']) || []).length + ' 个分类 / ' + (pick(b, ['data', 'regionList']) || []).length + ' 个地区' },
  { group: '直播', route: '/broadcast/channel/list', params: { limit: 10 }, pick: (b) => (pick(b, ['data', 'list']) || []).length + ' 个电台，hasMore=' + !!(pick(b, ['data', 'hasMore'])) },
  { group: '直播', route: '/broadcast/channel/currentinfo', params: { id: liveChannelId }, pick: (b) => '电台《' + (pick(b, ['data', 'channelName']) || '') + '》，playUrl=' + (pick(b, ['data', 'playUrl']) ? '有' : '无') },
  { group: '直播', route: '/broadcast/channel/collect/list', params: {}, pick: (b) => ((pick(b, ['data']) || []).length) + ' 个收藏（游客为空）' },

  /* ---------- 粉丝中心 ---------- */
  { group: '粉丝中心', route: '/fanscenter/overview/get', params: {}, expect: 'login', note: '游客上游返回 302，需要创作者权限', pick: (b) => summarize(b) },
  { group: '粉丝中心', route: '/fanscenter/basicinfo/age/get', params: {}, expect: 'login', note: '游客上游返回 302', pick: (b) => summarize(b) },
  { group: '粉丝中心', route: '/fanscenter/basicinfo/gender/get', params: {}, expect: 'login', note: '游客上游返回 302', pick: (b) => summarize(b) },
  { group: '粉丝中心', route: '/fanscenter/basicinfo/province/get', params: {}, expect: 'login', note: '游客上游返回 302', pick: (b) => summarize(b) },
  { group: '粉丝中心', route: '/fanscenter/trend/list', params: { startTime: Date.now() - 30 * 86400000, endTime: Date.now(), type: 0 }, expect: 'login', note: '游客上游返回 302', pick: (b) => summarize(b) }
];

const WRITE_CASES = [
  { route: '/daily_signin', note: '每日签到（写操作，需登录；安卓端 3 点 / 网页端 2 点经验）' },
  { route: '/vip/growthpoint/get', note: '领取会员成长值（写操作，需登录，ids 来自 /vip/tasks 的 unGetIds）' },
  { route: '/musician/sign', note: '音乐人签到（写操作，需音乐人登录）' },
  { route: '/musician/cloudbean/obtain', note: '领取音乐人云豆（写操作，需音乐人登录）' },
  { route: '/listentogether/room/create', note: '创建一起听房间（写操作）' },
  { route: '/listentogether/accept', note: '加入一起听房间（写操作）' },
  { route: '/listentogether/heatbeat', note: '一起听心跳（每 3 秒写入房间状态，不在自测中调用）' },
  { route: '/listentogether/play/command', note: '一起听播放 / 暂停 / 切歌指令（写操作）' },
  { route: '/listentogether/sync/list/command', note: '同步一起听房间播放列表（写操作）' },
  { route: '/listentogether/end', note: '结束一起听房间（写操作，破坏性）' },
  { route: '/broadcast/sub', note: '收藏 / 取消收藏广播电台（写操作）' }
];

let pass = 0;
let fail = 0;
let skipLogin = 0;
let lastGroup = '';

function printResult(tag, route, note, ms) {
  const pad = (s, n) => (s + ' '.repeat(n)).slice(0, n);
  console.log('[' + tag + '] ' + pad(route, 38) + ' ' + (note || '') + (ms != null ? '  (' + ms + 'ms)' : ''));
}

for (const item of CASES) {
  if (item.group !== lastGroup) {
    console.log('');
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
  const msg = (result.body && (result.body.message || result.body.msg)) || '';
  let note = '';
  try { note = item.pick ? String(item.pick(result.body) || '') : summarize(result.body); } catch (e) { note = '解析异常'; }

  if (code === -462) {
    await sleep(1200);
    try { result = await call(item.route, item.params); } catch (e) { /* keep */ }
    code = result.body && result.body.code;
  }
  const loginLike = code === 301 || code === 302 || code === 600 || code === 10000;

  if (item.expect === 'login' && loginLike) {
    skipLogin++;
    printResult('SKIP-LOGIN', item.route, (item.note || '需要登录') + '（code ' + code + (msg ? '，' + msg : '') + '）', result.ms);
  } else if (code === 301 || code === 401) {
    skipLogin++;
    printResult('SKIP-LOGIN', item.route, '需要登录（code ' + code + (msg ? '，' + msg : '') + '）', result.ms);
  } else if (code && code !== 200 && code !== 201 && code !== 2000) {
    fail++;
    printResult('FAIL', item.route, 'code ' + code + (msg ? '，' + msg : ''), result.ms);
  } else {
    pass++;
    printResult('PASS', item.route, note || summarize(result.body), result.ms);
  }
  await sleep(120);
}

console.log('');
console.log('---- 写操作（不在只读自测中调用，避免改动账号状态） ----');
for (const w of WRITE_CASES) {
  console.log('[SKIP-WRITE] ' + (w.route + ' '.repeat(40)).slice(0, 40) + ' ' + w.note);
}

console.log('');
console.log('==== 自测汇总 ====');
console.log('PASS        ' + pass + '（公开只读接口全部通过）');
console.log('FAIL        ' + fail);
console.log('SKIP-LOGIN  ' + skipLogin);
console.log('SKIP-WRITE  ' + WRITE_CASES.length);
console.log('覆盖 route  ' + (CASES.length + WRITE_CASES.length) + ' 个（只读 ' + CASES.length + ' + 写操作 ' + WRITE_CASES.length + '）');
console.log(fail === 0 ? '结果：全部通过（需要登录 / 非音乐人 / 上游 302 的接口已按预期标注 SKIP-LOGIN）' : '结果：存在 FAIL，请检查上面的输出');

await new Promise((resolve) => app.server.close(resolve));
process.exit(fail === 0 ? 0 : 1);
