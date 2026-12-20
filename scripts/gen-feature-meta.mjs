// 生成 web/js/feature-meta.js：把官方文档中的接口说明/参数说明抽取为运行时元数据
// 用法：node scripts/gen-feature-meta.mjs
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.argv[2] || process.cwd());
const docsPath = path.join(root, 'api', 'public', 'docs', 'home.md');
const lines = fs.readFileSync(docsPath, 'utf8').split(/\r?\n/);

const CATS = [
  ['login', '登录'], ['logout', '登录'], ['register', '登录'], ['captcha', '登录'], ['cellphone', '登录'],
  ['activate', '登录'], ['nickname', '登录'], ['avatar', '登录'], ['binding', '登录'], ['rebind', '登录'],
  ['song', '歌曲'], ['lyric', '歌曲'], ['check', '歌曲'], ['scrobble', '歌曲'], ['search', '搜索'], ['cloudsearch', '搜索'],
  ['personalized', '发现'], ['banner', '发现'], ['homenew', '发现'], ['homepage', '发现'], ['recommend', '推荐'],
  ['playlist', '歌单'], ['top', '榜单'], ['toplist', '榜单'], ['album', '专辑'], ['digitalAlbum', '数字专辑'], ['digitalalbum', '数字专辑'], ['digital', '数字专辑'],
  ['artist', '歌手'], ['mv', '视频'], ['video', '视频'], ['mlog', '视频'], ['dj', '电台'], ['djRadio', '电台'], ['program', '电台'], ['radio', '电台'],
  ['topic', '社区'], ['event', '社区'], ['comment', '评论'], ['hug', '评论'], ['user', '用户'], ['follow', '用户'], ['fans', '用户'], ['fanscenter', '用户'], ['ugc', '用户'], ['get', '用户'],
  ['like', '收藏'], ['likelist', '收藏'], ['star', '收藏'], ['subscription', '收藏'],
  ['cloud', '云盘'], ['cloudsong', '云盘'],
  ['daily', '推荐'], ['personal', '推荐'], ['fm', '推荐'], ['history', '推荐'], ['recent', '推荐'], ['record', '听歌'], ['listen', '听歌'], ['audio', '听歌'],
  ['msg', '消息'], ['notice', '消息'], ['notification', '消息'], ['send', '消息'], ['text', '消息'], ['inner', '系统'], ['batch', '系统'], ['resource', '系统'],
  ['style', '曲风'], ['genre', '曲风'], ['vip', '会员'], ['vipinfo', '会员'], ['yunbei', '云贝'], ['sign', '签到'],
  ['musician', '音乐人'], ['voice', '播客'], ['voicelist', '播客'], ['sheet', '歌单'], ['list', '榜单'], ['rank', '榜单'], ['play', '听歌'],
  ['broadcast', '直播'], ['listentogether', '一起听'], ['summary', '听歌'], ['threshold', '系统'], ['calendar', '发现'], ['weblog', '系统'], ['eapi', '系统'], ['api', '系统'], ['creator', '音乐人'], ['starpick', '评论'], ['music', '歌曲'], ['playmode', '听歌'], ['share', '系统']
];
function cat(route) {
  const seg = route.split('/').filter(Boolean);
  for (const [k, v] of CATS) if (seg[0] === k) return v;
  return '其他';
}
function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

function parseParams(text) {
  // text: 一段参数说明，提取 `name` 或 **name** 或 name: 描述
  const out = {};
  const re = /(?:^|\n)\s*(?:[-*]\s*)?(?:\*\*)?`?([A-Za-z][A-Za-z0-9_]*)`?(?:\*\*)?\s*[:：]?\s*([^\n]*)/g;
  let m;
  while ((m = re.exec(text))) {
    const name = m[1];
    if (['http', 'https', 'GET', 'POST', 'true', 'false', 'cookie'].includes(name)) continue;
    let desc = (m[2] || '').replace(/^`|`$/g, '').trim();
    if (!out[name]) out[name] = desc.slice(0, 120);
  }
  return out;
}

const sections = [];
let cur = null;
for (let i = 0; i < lines.length; i++) {
  const line = lines[i];
  const h = /^#{2,6}\s+(.+?)\s*$/.exec(line);
  if (h) { cur = { title: h[1].trim(), text: '' }; sections.push(cur); continue; }
  if (cur) cur.text += line + '\n';
}
function routeOf(text) {
  let m = /\*\*接口地址\s*[:：]\*\*\s*[`]?([^`\s]+)[`]?/.exec(text);
  if (m) return m[1];
  m = /\*\*调用例子\s*[:：]\*\*\s*[`]?([^`\s?]+)/.exec(text);
  if (m) return m[1];
  m = /\*\*接口地址\s*[:：]\*\*\s*([^\s]+)/.exec(text);
  if (m) return m[1];
  return '';
}

const meta = {};
for (const s of sections) {
  const route = routeOf(s.text);
  if (!route || !route.startsWith('/')) continue;
  const cleanRoute = route.replace(/[,，。].*$/, '').replace(/\/$/, '') || '/';
  if (meta[cleanRoute]) continue;
  let name = s.title.replace(/^[0-9]+[.、]\s*/, '').replace(/接口$/, '').trim();
  if (!name) name = cleanRoute;
  // 说明：优先 说明 行，否则第一段正文
  let desc = '';
  const dm = /(?:说明|描述)\s*[:：]\s*([^\n]+)/.exec(s.text);
  if (dm) desc = dm[1].trim();
  else {
    const first = s.text.split(/\n/).map(x => x.trim()).find(x => x && !x.startsWith('!>') && !x.startsWith('**') && !x.startsWith('`') && !x.startsWith('//'));
    desc = first || '';
  }
  desc = desc.replace(/\s+/g, ' ').slice(0, 160);
  // 参数
  const req = {}; const opt = {};
  const parts = s.text.split(/(\*\*必选参数\*\*|必选参数\s*[:：]|\*\*可选参数\*\*|可选参数\s*[:：])/);
  for (let i = 1; i < parts.length; i += 2) {
    const kind = /必选/.test(parts[i]) ? 'req' : 'opt';
    const body = parts[i + 1] || '';
    const stop = body.search(/\*\*(接口地址|调用例子|返回|响应)/);
    const seg = stop >= 0 ? body.slice(0, stop) : body;
    const parsed = parseParams(seg);
    Object.assign(kind === 'req' ? req : opt, parsed);
  }
  meta[cleanRoute] = { name, desc, req, opt, cat: cat(cleanRoute) };
}

// 结果类型启发式
function kindOf(route) {
  if (/\/(song|songs|detail|top\/song|personalized\/newsong)\b/.test(route) || /\/song\//.test(route)) return 'song';
  if (/\/artist(s)?\/(song|album|mv|video)/.test(route)) return 'mixed';
  if (/\/comment/.test(route)) return 'comment';
  if (/\/user\/follow|followeds|mutualfollow/.test(route)) return 'user';
  if (/\/mv|\/video/.test(route)) return 'mixed';
  if (/\/dj|\/program|\/radio/.test(route)) return 'mixed';
  if (/\/voice|voicelist/.test(route)) return 'mixed';
  if (/\/playlist|\/top\/playlist|\/sheet/.test(route)) return 'playlist';
  if (/\/album|\/digitalAlbum/.test(route)) return 'mixed';
  return 'auto';
}
const loginRe = /\/(like|follow|subscribe|msg|send|user\/playlist|user\/cloud|cloud\/|playlist\/(create|delete|update|tracks|track|order|privacy|name|desc|tags|cover|update)|daily_signin|yunbei|musician|vip|user\/account|user\/detail|logout|login\/refresh|user\/update|avatar|binding|rebind|comment\/like|hug|event|record|scrobble|song\/like|likelist|listen\/data|user\/comment|user\/event|user\/follow|user\/subcount|user\/level|user\/medal|msg|notice|setting|playmode)/;
for (const r of Object.keys(meta)) {
  meta[r].kind = kindOf(r);
  meta[r].login = loginRe.test(r);
}

// 文档缺失的接口用兜底名称
const endpointsSrc = fs.readFileSync(path.join(root, 'web', 'js', 'endpoints.js'), 'utf8');
const mjson = JSON.parse(endpointsSrc.slice(endpointsSrc.indexOf('['), endpointsSrc.lastIndexOf(']') + 1));
// 用模块源码参数过滤：文档里枚举值的换行容易被误识别成参数名，以模块实际 query.xxx 为准
const moduleParams = new Map()
for (const e of mjson) moduleParams.set(e.route, new Set(e.params || []))
for (const route of Object.keys(meta)) {
  const allowed = moduleParams.get(route)
  if (!allowed) continue
  ;['req', 'opt'].forEach((kind) => {
    Object.keys(meta[route][kind] || {}).forEach((p) => {
      if (!allowed.has(p)) delete meta[route][kind][p]
    })
  })
}

const WIKI = {
  '/album/songsaleboard': '数字专辑销售榜', '/api': '接口调试', '/broadcast/sub': '直播订阅', '/cloudsearch': '云搜索',
  '/creator/authinfo/get': '创作者认证信息', '/eapi/decrypt': 'EAPI 解密', '/fanscenter/basicinfo/age/get': '粉丝年龄分布',
  '/fanscenter/basicinfo/gender/get': '粉丝性别分布', '/fanscenter/basicinfo/province/get': '粉丝地域分布',
  '/fanscenter/overview/get': '粉丝概况', '/fanscenter/trend/list': '粉丝趋势', '/listentogether/accept': '一起听加入',
  '/listentogether/end': '结束一起听', '/listentogether/heatbeat': '一起听心跳', '/listentogether/play/command': '一起听播放指令',
  '/listentogether/room/check': '检查一起听房间', '/listentogether/room/create': '创建一起听房间', '/listentogether/status': '一起听状态',
  '/listentogether/sync/list/command': '同步播放列表指令', '/listentogether/sync/playlist/get': '获取同步播放列表',
  '/login/refresh': '刷新登录', '/logout': '退出登录', '/msg/private/history': '私信历史', '/playlist/category/list': '歌单分类',
  '/playmode/song/vector': '歌曲向量', '/threshold/detail/get': '听歌阈值详情', '/toplist/detail/v2': '榜单详情 v2',
  '/user/bindingcellphone': '绑定手机号', '/user/detail/new': '用户详情 v2', '/weblog': 'Web 日志',
  '/yunbei/expense': '云贝支出', '/yunbei/receipt': '云贝签到'
};
for (const e of mjson) {
  if (!meta[e.route]) {
    meta[e.route] = { name: WIKI[e.route] || e.name || e.route, desc: 'NetEaseCloudMusicApi 提供的接口：' + e.route, req: {}, opt: {}, cat: cat(e.route) };
    meta[e.route].kind = kindOf(e.route);
    meta[e.route].login = loginRe.test(e.route);
  }
}

const out = '// 由 scripts/gen-feature-meta.mjs 自动生成（数据源：api/public/docs/home.md + api/module）\n' +
  '// 每个接口的中文名、说明、必选/可选参数说明与分类；供全功能运行台与功能大全使用。\n' +
  'window.NCM_FEATURE_META = ' + JSON.stringify(meta, null, 0) + ';\n';
const outPath = path.join(root, 'web', 'js', 'feature-meta.js');
fs.writeFileSync(outPath, out, 'utf8');
console.log('routes', Object.keys(meta).length, 'bytes', out.length, '->', outPath);