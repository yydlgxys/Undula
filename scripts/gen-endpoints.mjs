// 生成接口清单：扫描 api/module/*.js + public/docs/home.md
import fs from 'node:fs'
import path from 'node:path'

const root = process.argv[2] || path.resolve(process.cwd(), '..')
const modDir = path.join(root, 'api', 'module')
const docs = path.join(root, 'api', 'public', 'docs', 'home.md')

const TICK = String.fromCharCode(96)

// 1) 文档里的中文名：### 标题 + **接口地址 :** /xxx
const nameByRoute = new Map()
{
  const lines = fs.readFileSync(docs, 'utf8').split(/\r?\n/)
  let current = ''
  for (const line of lines) {
    const h = /^#{2,5}\s+(.+?)\s*$/.exec(line)
    if (h) { current = h[1].replace(/^\d+[.、]\s*/, '').trim(); continue }
    const a = /\*\*接口地址\s*[:：]\*\*\s*[\x60]?([^\x60\s]+)[\x60]?/.exec(line)
    if (a && current && !nameByRoute.has(a[1])) nameByRoute.set(a[1], current)
  }
}

const CATS = [
  ['login', '登录'], ['logout', '登录'], ['register', '登录'], ['captcha', '登录'], ['cellphone', '登录'], ['activate', '登录'], ['nickname', '登录'], ['avatar', '登录'], ['bindings', '登录'], ['binding', '登录'],
  ['song', '歌曲'], ['lyric', '歌曲'], ['check', '歌曲'], ['scrobble', '歌曲'], ['search', '搜索'], ['cloudsearch', '搜索'], ['personalized', '发现'], ['banner', '发现'],
  ['playlist', '歌单'], ['top', '榜单'], ['album', '专辑'], ['artist', '歌手'], ['mv', '视频'], ['video', '视频'], ['mlog', '视频'],
  ['dj', '电台'], ['program', '电台'], ['radio', '电台'], ['topic', '社区'], ['event', '社区'], ['comment', '评论'], ['user', '用户'], ['follow', '用户'], ['fans', '用户'],
  ['like', '收藏'], ['likelist', '收藏'], ['star', '收藏'], ['subscription', '收藏'], ['cloud', '云盘'], ['cloudsong', '云盘'], ['daily', '推荐'], ['recommend', '推荐'],
  ['personal', '推荐'], ['fm', '推荐'], ['history', '推荐'], ['recent', '推荐'], ['msg', '消息'], ['notice', '消息'], ['notification', '消息'], ['send', '消息'], ['text', '消息'],
  ['inner', '系统'], ['batch', '系统'], ['style', '曲风'], ['genre', '曲风'], ['vip', '会员'], ['vipinfo', '会员'], ['yunbei', '云贝'], ['sign', '签到'], ['homenew', '发现'],
  ['homepage', '发现'], ['digitalAlbum', '数字专辑'], ['digitalalbum', '数字专辑'], ['musician', '音乐人'], ['voice', '播客'], ['record', '听歌'],
  ['ugc', '用户'], ['resource', '资源'], ['audio', '音频'], ['sheet', '歌单'], ['list', '榜单'], ['rank', '榜单'], ['play', '播放']
]

function cat(route) {
  const seg = route.split('/').filter(Boolean)
  for (const [k, v] of CATS) if (seg[0] === k) return v
  return '其他'
}

const SPECIAL = {
  'daily_signin.js': '/daily_signin',
  'fm_trash.js': '/fm_trash',
  'personal_fm.js': '/personal_fm'
}
const files = fs.readdirSync(modDir).filter(f => f.endsWith('.js'))
const list = []
for (const file of files) {
  const src = fs.readFileSync(path.join(modDir, file), 'utf8')
  const base = file.replace(/\.js$/, '')
  const route = SPECIAL[file] || ('/' + base.replace(/_/g, '/'))
  const params = new Set()
  for (const m of src.matchAll(/query\.([A-Za-z0-9_]+)/g)) params.add(m[1])
  const method = /method\s*:\s*['"]post['"]/i.test(src) ? 'POST' : 'GET'
  const name = nameByRoute.get(route) || base.replace(/_/g, ' ')
  list.push({ route, name, module: base, method, params: [...params] })
}
list.sort((a, b) => a.route.localeCompare(b.route))

const out = '// 由 scripts/gen-endpoints.mjs 自动生成，请勿手改\nwindow.NCM_ENDPOINTS = ' + JSON.stringify(list) + ';\n'
fs.mkdirSync(path.join(root, 'web', 'js'), { recursive: true })
fs.writeFileSync(path.join(root, 'web', 'js', 'endpoints.js'), out)
console.log('routes', list.length, 'named', list.filter(x => nameByRoute.has(x.route)).length, 'bytes', out.length)
