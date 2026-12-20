/* Undula · 社交 / 消息 / 评论 / 用户扩展（feat-social.js）自测脚本
 * 启动本地 NeteaseCloudMusicApi，逐个请求页面用到的只读接口，打印 PASS / FAIL / SKIP-LOGIN。
 * 运行：node scripts/selftest-social.mjs
 */
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/* 兼容部分环境下 anonymous_token 文件缺失导致 ENOENT */
const tokenFile = path.join(os.tmpdir(), 'anonymous_token');
try {
  if (!fs.existsSync(tokenFile)) fs.writeFileSync(tokenFile, '', { flag: 'a' });
} catch (e) { /* 忽略：只影响游客凭证缓存 */ }

process.chdir(ROOT);
const require = createRequire(import.meta.url);
const { serveNcmApi } = require(path.join(ROOT, 'api', 'server.js'));

const write = (s) => process.stdout.write(String(s) + '\n');
const realLog = console.log;
const realError = console.error;

function httpGet(base, route, params) {
  return new Promise((resolve) => {
    const q = { timestamp: Date.now(), r: Math.random().toString(36).slice(2) };
    for (const k of Object.keys(params || {})) {
      if (params[k] !== undefined && params[k] !== null && params[k] !== '') q[k] = params[k];
    }
    const qs = Object.keys(q).map((k) => encodeURIComponent(k) + '=' + encodeURIComponent(q[k])).join('&');
    const req = http.get(base + route + '?' + qs, { headers: { Accept: 'application/json' }, timeout: 20000 }, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (d) => { data += d; });
      res.on('end', () => {
        let body;
        try { body = data ? JSON.parse(data) : {}; } catch (e) { body = { parseError: String(data).slice(0, 200) }; }
        resolve({ status: res.statusCode, body });
      });
    });
    req.on('timeout', () => { req.destroy(); resolve({ status: 0, body: { error: 'timeout' } }); });
    req.on('error', (e) => resolve({ status: 0, body: { error: e.message } }));
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(base, route, params) {
  let last = null;
  for (let i = 0; i < 3; i++) {
    last = await httpGet(base, route, params);
    if (last.status >= 200 && last.status < 500) return last;
    await sleep(700);
  }
  return last;
}

const stats = { pass: 0, fail: 0, skip: 0, failed: [] };
function pass(name, detail) { stats.pass++; write('PASS        ' + name + '  ' + (detail || '')); }
function fail(name, detail) { stats.fail++; stats.failed.push(name); write('FAIL        ' + name + '  ' + (detail || '')); }
function skip(name, detail) { stats.skip++; write('SKIP-LOGIN  ' + name + '  ' + (detail || '')); }

const pick = (o, keys) => {
  for (const k of keys) {
    const v = o && o[k];
    if (v !== undefined && v !== null) return v;
  }
  return undefined;
};
const arrLen = (v) => (Array.isArray(v) ? v.length : 0);

async function expectOk(base, name, route, params) {
  const r = await get(base, route, params);
  const code = r.body && r.body.code;
  if (r.status === 200 && (code === 200 || code === 201)) { pass(name); return { ok: true, body: r.body }; }
  fail(name, 'status=' + r.status + ' code=' + code + ' msg=' + String((r.body && (r.body.msg || r.body.message)) || ''));
  return { ok: false, body: r.body };
}
async function expectLoginOrOk(base, name, route, params) {
  const r = await get(base, route, params);
  const code = r.body && r.body.code;
  const msg = String((r.body && (r.body.msg || r.body.message)) || '');
  if (r.status === 200 && code === 200) { pass(name, '无需登录也可调用，已返回数据'); return { ok: true, body: r.body }; }
  if (code === 301 || code === 302 || /login|登录/i.test(msg)) { skip(name, 'code=' + code + ' ' + msg); return { ok: false, body: r.body }; }
  fail(name, 'status=' + r.status + ' code=' + code + ' msg=' + msg);
  return { ok: false, body: r.body };
}
function skipWrite(name, reason) { skip(name, reason || '写操作，需要登录账号，按约定不调用'); }

const UID = '548345';            // 公开测试用户（用于关注/粉丝/动态等只读接口）
const SONG_ID = 186016;          // 晴天
const ALBUM_ID = 1426751;
const PLAYLIST_ID = 24381616;
const MV_ID = 5436712;
const DJ_ID = 795269;
const FALLBACK_VID = 'BFB0ABD6F5B0F069D3AC90021A1E680E';
const FALLBACK_THREAD = 'A_EV_2_37922754341_548345';
const FALLBACK_CID = 4956438;

async function main() {
  console.log = () => {};
  const app = await serveNcmApi({ host: '127.0.0.1', port: 0, checkVersion: false });
  await new Promise((resolve) => { if (app.server.listening) return resolve(); app.server.once('listening', resolve); });
  const base = 'http://127.0.0.1:' + app.server.address().port;
  write('本地 API: ' + base);
  write('======== 社交 / 消息 / 评论 / 用户扩展 接口自测 ========');

  let cookie = '';
  const reg = await get(base, '/register/anonimous', {});
  cookie = (reg.body && reg.body.cookie) || '';
  write('游客 Cookie: ' + (cookie ? '已获取' : '未获取（只读接口可能返回空数据）'));
  const C = cookie ? { cookie } : {};

  /* ---- 用户资料 / 统计 ---- */
  const dn = await expectOk(base, '/user/detail/new', '/user/detail/new', Object.assign({ uid: UID }, C));
  const dd = await expectOk(base, '/user/detail', '/user/detail', Object.assign({ uid: UID }, C));
  const prof = (dn.body && (dn.body.profile || (dn.body.data && dn.body.data.profile))) || (dd.body && dd.body.profile) || {};
  if (dn.ok) write('            用户: ' + (prof.nickname || '未返回昵称') + ' / 关注 ' + (prof.follows || 0) + ' / 粉丝 ' + (prof.followeds || 0));
  const sub = await expectOk(base, '/user/subcount', '/user/subcount', C);
  if (sub.ok) write('            歌单 ' + (sub.body.createdPlaylistCount || 0) + ' / 收藏歌单 ' + (sub.body.subPlaylistCount || 0) + ' / MV ' + (sub.body.mvCount || 0));
  const lv = await expectLoginOrOk(base, '/user/level', '/user/level', C);
  if (lv.ok) write('            等级 ' + pick(lv.body.data || lv.body, ['level']));
  const medal = await expectOk(base, '/user/medal', '/user/medal', Object.assign({ uid: UID }, C));
  if (medal.ok) write('            徽章 ' + pick(medal.body.data || {}, ['medalNum']) + ' 枚');
  const mf = await expectOk(base, '/user/mutualfollow/get', '/user/mutualfollow/get', Object.assign({ uid: UID }, C));
  if (mf.ok) write('            互关: ' + String(mf.body.data));

  /* ---- 关注 / 粉丝 / 关注混合 ---- */
  const fol = await expectOk(base, '/user/follows', '/user/follows', Object.assign({ uid: UID, limit: 5, offset: 0 }, C));
  if (fol.ok) write('            关注列表 ' + arrLen(fol.body.follow) + ' 条, more=' + !!fol.body.more);
  const fans = await expectOk(base, '/user/followeds', '/user/followeds', Object.assign({ uid: UID, limit: 5, offset: 0 }, C));
  if (fans.ok) write('            粉丝列表 ' + arrLen(fans.body.followeds) + ' 条, more=' + !!fans.body.more);
  await expectLoginOrOk(base, '/user/follow/mixed', '/user/follow/mixed', Object.assign({ size: 5, cursor: 0, scene: 0 }, C));

  /* ---- 社区动态 / 话题 ---- */
  const ev = await expectOk(base, '/event', '/event', Object.assign({ pagesize: 5, lasttime: -1 }, C));
  if (ev.ok) write('            动态流 ' + arrLen(ev.body.event) + ' 条, more=' + !!ev.body.more);
  const ht = await expectOk(base, '/hot/topic', '/hot/topic', Object.assign({ limit: 10, offset: 0 }, C));
  if (ht.ok) write('            热门话题 ' + arrLen(ht.body.hot) + ' 条');
  const ts = await expectOk(base, '/topic/sublist', '/topic/sublist', Object.assign({ limit: 10, offset: 0 }, C));
  if (ts.ok) write('            收藏专栏 ' + arrLen(ts.body.data) + ' 条');
  const uev = await expectOk(base, '/user/event', '/user/event', Object.assign({ uid: UID, limit: 5, lasttime: -1 }, C));
  let threadId = FALLBACK_THREAD;
  if (uev.ok) {
    const events = uev.body.events || [];
    write('            用户动态 ' + events.length + ' 条');
    if (events[0]) threadId = events[0].threadId || (events[0].info && events[0].info.threadId) || threadId;
  }
  const upl = await expectOk(base, '/user/playlist', '/user/playlist', Object.assign({ uid: UID, limit: 5, offset: 0 }, C));
  if (upl.ok) write('            用户歌单 ' + arrLen(upl.body.playlist) + ' 个');
  const uch = await expectOk(base, '/user/comment/history', '/user/comment/history', Object.assign({ uid: UID, limit: 5, time: 0 }, C));
  if (uch.ok) {
    const data = uch.body.data || {};
    write('            评论历史 ' + arrLen(data.comments) + ' 条, hasMore=' + !!data.hasMore);
  }

  /* ---- 消息 ---- */
  const rc = await expectOk(base, '/msg/recentcontact', '/msg/recentcontact', C);
  if (rc.ok) write('            最近联系人 ' + arrLen(rc.body.data && rc.body.data.follow) + ' 个');
  const mp = await expectOk(base, '/msg/private', '/msg/private', Object.assign({ limit: 5, offset: 0 }, C));
  if (mp.ok) write('            私信会话 ' + arrLen(mp.body.msgs) + ' 条');
  const mph = await expectOk(base, '/msg/private/history', '/msg/private/history', Object.assign({ uid: 9003, limit: 5 }, C));
  if (mph.ok) write('            私信历史 ' + arrLen(mph.body.msgs) + ' 条 (与云音乐小秘书)');

  /* ---- 社交状态 ---- */
  const ss = await expectOk(base, '/user/social/status', '/user/social/status', Object.assign({ uid: UID }, C));
  if (ss.ok) write('            状态详情: ' + JSON.stringify(ss.body.data || {}).slice(0, 80));
  await expectLoginOrOk(base, '/user/social/status/rcmd', '/user/social/status/rcmd', C);
  await expectLoginOrOk(base, '/user/social/status/support', '/user/social/status/support', C);

  /* ---- 评论：按资源类型 ---- */
  const cm = await expectOk(base, '/comment/music', '/comment/music', Object.assign({ id: SONG_ID, limit: 5, offset: 0 }, C));
  let cid = FALLBACK_CID, cUid = UID;
  if (cm.ok) {
    const hot = (cm.body.hotComments || [])[0] || (cm.body.comments || [])[0] || {};
    cid = hot.commentId || cid;
    cUid = (hot.user && hot.user.userId) || cUid;
    write('            歌曲评论 ' + arrLen(cm.body.comments) + ' 条, 热评 ' + arrLen(cm.body.hotComments) + ' 条, total=' + cm.body.total);
  }
  const ca = await expectOk(base, '/comment/album', '/comment/album', Object.assign({ id: ALBUM_ID, limit: 5, offset: 0 }, C));
  if (ca.ok) write('            专辑评论 ' + arrLen(ca.body.comments) + ' 条, total=' + ca.body.total);
  const cp = await expectOk(base, '/comment/playlist', '/comment/playlist', Object.assign({ id: PLAYLIST_ID, limit: 5, offset: 0 }, C));
  if (cp.ok) write('            歌单评论 ' + arrLen(cp.body.comments) + ' 条, total=' + cp.body.total);
  const cmv = await expectOk(base, '/comment/mv', '/comment/mv', Object.assign({ id: MV_ID, limit: 5, offset: 0 }, C));
  if (cmv.ok) write('            MV 评论 ' + arrLen(cmv.body.comments) + ' 条, total=' + cmv.body.total);
  const tlv = await get(base, '/video/timeline/recommend', C);
  let vid = FALLBACK_VID;
  if (tlv.body && Array.isArray(tlv.body.datas) && tlv.body.datas[0]) {
    const d0 = tlv.body.datas[0].data || tlv.body.datas[0];
    vid = d0.vid || d0.videoId || vid;
  }
  const cv = await expectOk(base, '/comment/video', '/comment/video', Object.assign({ id: vid, limit: 5, offset: 0 }, C));
  if (cv.ok) write('            视频评论 ' + arrLen(cv.body.comments) + ' 条, total=' + cv.body.total + ' (vid=' + vid + ')');
  const cdj = await expectOk(base, '/comment/dj', '/comment/dj', Object.assign({ id: DJ_ID, limit: 5, offset: 0 }, C));
  if (cdj.ok) write('            电台评论 ' + arrLen(cdj.body.comments) + ' 条, total=' + cdj.body.total);
  const cev = await expectOk(base, '/comment/event', '/comment/event', Object.assign({ threadId, id: 1, limit: 5, offset: 0 }, C));
  if (cev.ok) write('            动态评论 ' + arrLen(cev.body.comments) + ' 条, total=' + cev.body.total + ' (threadId=' + threadId + ')');

  /* ---- 评论：热评 / 楼层 / 新版 / 抱一抱 ---- */
  const chot = await expectOk(base, '/comment/hot', '/comment/hot', Object.assign({ id: SONG_ID, type: 0, limit: 5, offset: 0 }, C));
  if (chot.ok) write('            热评 ' + arrLen(chot.body.hotComments) + ' 条, total=' + chot.body.total);
  const cfl = await expectOk(base, '/comment/floor', '/comment/floor', Object.assign({ id: SONG_ID, type: 0, parentCommentId: cid, limit: 5 }, C));
  if (cfl.ok) write('            楼层回复 ' + arrLen((cfl.body.data || {}).comments) + ' 条 (parentCommentId=' + cid + ')');
  const cnew = await expectOk(base, '/comment/new', '/comment/new', Object.assign({ id: SONG_ID, type: 0, pageSize: 5, pageNo: 1, sortType: 2 }, C));
  if (cnew.ok) {
    const d = cnew.body.data || {};
    write('            新版评论 ' + arrLen(d.comments) + ' 条, total=' + d.totalCount + ', hasMore=' + !!d.hasMore);
  }
  const chug = await expectOk(base, '/comment/hug/list', '/comment/hug/list', Object.assign({ uid: cUid, cid, sid: SONG_ID, type: 0, page: 1, pageSize: 5 }, C));
  if (chug.ok) {
    const d = chug.body.data || {};
    write('            抱一抱列表 ' + arrLen(d.hugComments) + ' 条, 共 ' + (d.hugTotalCounts || 0) + ' 次');
  }

  /* ---- 写操作：需要登录账号，按约定不调用，仅标注 ---- */
  skipWrite('/follow', '关注 / 取消关注，需要登录');
  skipWrite('/comment', '发表 / 删除评论，需要登录');
  skipWrite('/comment/like', '评论点赞，需要登录');
  skipWrite('/hug/comment', '抱一抱评论，需要登录');
  skipWrite('/event/forward', '转发动态，需要登录');
  skipWrite('/event/del', '删除动态，需要登录');
  skipWrite('/send/text', '发送私信文本，需要登录');
  skipWrite('/send/song', '发送歌曲私信，需要登录');
  skipWrite('/send/playlist', '发送歌单私信，需要登录');
  skipWrite('/send/album', '发送专辑私信，需要登录');
  skipWrite('/user/social/status/edit', '编辑社交状态，需要登录');

  app.server.close();
  write('');
  write('================ 自测汇总 ================');
  write('PASS=' + stats.pass + '  FAIL=' + stats.fail + '  SKIP-LOGIN=' + stats.skip);
  if (stats.failed.length) write('失败项: ' + stats.failed.join(', '));
  write(stats.fail ? '结果: 存在失败项，请检修' : '结果: 全部可公开测试接口通过');
  process.exit(stats.fail ? 1 : 0);
}

main().catch((e) => {
  console.error = realError;
  console.log = realLog;
  realError('自测脚本异常:', e);
  process.exit(1);
});
