#!/usr/bin/env node
/* feat-discover.js 只读接口自测：本地启动 API，游客凭证，逐个请求并打印 PASS/FAIL */
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const tokenFile = path.join(os.tmpdir(), 'anonymous_token')
if (!fs.existsSync(tokenFile)) fs.writeFileSync(tokenFile, '', 'utf-8')
const { serveNcmApi } = require(path.join(root, 'api', 'server.js'))

let port = 0
function req(method, urlPath, body) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : ''
    const r = http.request({
      host: '127.0.0.1', port, path: urlPath, method,
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
    }, (res) => {
      let d = ''
      res.on('data', (c) => (d += c))
      res.on('end', () => { try { resolve({ status: res.statusCode, body: JSON.parse(d) }) } catch (e) { resolve({ status: res.statusCode, body: d }) } })
    })
    r.on('error', reject)
    r.end(payload)
  })
}
const tests = [
  ['/personalized?timestamp=' + Date.now() + '&limit=3', '推荐歌单', (b) => (b.result || []).length],
  ['/personalized/newsong?timestamp=' + Date.now() + '&limit=3', '推荐新歌', (b) => (b.result || []).length],
  ['/personalized/mv?timestamp=' + Date.now(), '推荐 MV', (b) => (b.result || b.data || []).length],
  ['/personalized/djprogram?timestamp=' + Date.now(), '推荐电台', (b) => (b.result || b.data || []).length],
  ['/personalized/privatecontent?timestamp=' + Date.now(), '独家内容', (b) => (b.result || b.data || []).length],
  ['/recommend/resource?timestamp=' + Date.now(), '每日推荐歌单', (b) => (b.recommend || []).length],
  ['/recommend/songs?timestamp=' + Date.now(), '每日推荐歌曲', (b) => (((b.data || {}).dailySongs) || []).length],
  ['/homepage/block/page?timestamp=' + Date.now(), '首页模块', (b) => (((b.data || {}).blocks) || []).length],
  ['/homepage/dragon/ball?timestamp=' + Date.now(), '首页龙珠', (b) => (b.data || []).length || 1],
  ['/banner?type=0&timestamp=' + Date.now(), 'Banner', (b) => (b.banners || []).length],
  ['/calendar?timestamp=' + Date.now(), '音乐日历', (b) => (b.code === 200 ? 1 : 0)],
  ['/search/default?timestamp=' + Date.now(), '默认搜索', (b) => (((b.data || {}).showKeyword) ? 1 : 0)],
  ['/search/suggest?keywords=' + encodeURIComponent('周杰伦') + '&type=mobile&timestamp=' + Date.now(), '搜索联想', (b) => ((((b.result || {}).allMatch) || []).length)],
  ['/search/match?keywords=' + encodeURIComponent('周杰伦') + '&timestamp=' + Date.now(), '精确匹配', (b) => b.code === 200 ? 1 : 0],
  ['/search/multimatch?keywords=' + encodeURIComponent('周杰伦') + '&timestamp=' + Date.now(), '综合匹配', (b) => (b.result || []).length || 1],
  ['/search/hot?timestamp=' + Date.now(), '热搜榜', (b) => (((b.result || {}).hots) || []).length],
  ['/search/hot/detail?timestamp=' + Date.now(), '热搜详情', (b) => (b.data || []).length],
  ['/cloudsearch?keywords=' + encodeURIComponent('周杰伦') + '&limit=3&timestamp=' + Date.now(), '综合搜索', (b) => ((((b.result || {}).songs) || []).length)],
  ['/playmode/song/vector?ids=347230,347231&timestamp=' + Date.now(), '歌曲向量', (b) => b.code === 200 ? 1 : 0],
  ['/check/music?id=347230&timestamp=' + Date.now(), '歌曲可用性', (b) => b.code === 200 ? 1 : 0],
  ['/countries/code/list?timestamp=' + Date.now(), '国家区号', (b) => (b.data || []).length]
]
const postTests = [
  ['/personal_fm', '漫游队列', (b) => (b.data || b.songs || []).length],
  ['/personal/fm/mode', '漫游模式', (b) => b.code === 200 ? 1 : 0, { mode: 'DEFAULT', limit: 3, timestamp: Date.now() }],
  ['/nickname/check', '昵称查重', (b) => b.code !== undefined ? 1 : 0, { nickname: 'undula_test_' + Date.now(), timestamp: Date.now() }],
  ['/cellphone/existence/check', '手机号预检', (b) => b.code !== undefined ? 1 : 0, { phone: '13800138000', timestamp: Date.now() }]
]
const skipLogin = ['/playmode/intelligence/list', '/user/account', '/user/detail', '/user/update', '/avatar/upload', '/user/binding', '/rebind', '/setting', '/user/replacephone', '/user/bindingcellphone', '/scrobble', '/fm_trash']
const skipWrite = ['/activate/init/profile', '/captcha/sent', '/captcha/verify']

async function main() {
  const app = await serveNcmApi({ host: '127.0.0.1', port: 0, checkVersion: false })
  await new Promise((r) => (app.server.listening ? r() : app.server.once('listening', r)))
  port = app.server.address().port
  console.log('API', port)
  const realLog = console.log
  console.log = function () { const f = String(arguments[0] == null ? '' : arguments[0]); if (/^\[(OK|ERR)\]|^server running/.test(f)) return; realLog.apply(console, arguments) }
  let pass = 0, fail = 0
  const failed = []
  for (const [p, name, pick] of tests) {
    try {
      const r = await req('GET', p)
      const n = r.body && r.body.code === 200 ? pick(r.body) : -1
      const ok = r.status === 200 && r.body && r.body.code === 200 && (n > 0 || n === 0 || n === true)
      if (ok) { pass++; console.log('[PASS]', name, n) } else { fail++; failed.push(name); console.log('[FAIL]', name, JSON.stringify(r.body).slice(0, 160)) }
    } catch (e) { fail++; failed.push(name); console.log('[FAIL]', name, e.message) }
  }
  for (const [p, name, pick, body] of postTests) {
    try {
      const r = await req('POST', p, body)
      const ok = r.status === 200 && r.body && (r.body.code === 200 || r.body.code === 450)
      if (ok) { pass++; console.log('[PASS]', name, pick(r.body)) } else { fail++; failed.push(name); console.log('[FAIL]', name, JSON.stringify(r.body).slice(0, 160)) }
    } catch (e) { fail++; failed.push(name); console.log('[FAIL]', name, e.message) }
  }
  for (const p of skipLogin) console.log('[SKIP-LOGIN]', p)
  for (const p of skipWrite) console.log('[SKIP-WRITE]', p)
  console.log('\n==== 自测汇总 ====')
  console.log('PASS ' + pass + ' FAIL ' + fail)
  app.server.close()
  process.exit(fail ? 1 : 0)
}
main().catch((e) => { console.error('FATAL', e); process.exit(2) })
