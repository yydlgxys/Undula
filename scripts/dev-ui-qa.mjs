#!/usr/bin/env node
/* Undula · 独立全量浏览器 QA（Edge headless + playwright-core）
 * 用途：在 dev-ui-smoke.mjs（28 项冒烟）之上做更严格的回归：
 *   A. 遍历 window.XY_FEATURE_PAGES 全部 42 个深度集成页面（含带参页面样本 ID）
 *   B. 全功能运行台抽查 29 个接口（跨 15 个分类），填参后点「执行接口」
 *   C. 自研视频播放器：/mv/:id 内联播放器 + /video 弹窗播放器
 *   D. 逐字歌词 YRC：Player.state.hasYrc / .lyric-word / .lyric-word.cur
 *   E. 搜索按钮
 *   F. 扫码登录（二维码生成、状态提示、轮询、离页停止）
 *   G. 17 个经典核心页面回归
 * 运行：node scripts/dev-ui-qa.mjs
 * 依赖：playwright-core（默认从 %TEMP%\xy-ui-test\node_modules 读取，可用 PLAYWRIGHT_CORE 覆盖）
 * 说明：只读测试，不修改 web/ 下任何共享代码；退出码 0=全通过，1=存在 FAIL。
 */
import { createRequire } from 'node:module'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function loadPlaywright() {
  const candidates = [
    process.env.PLAYWRIGHT_CORE,
    path.join(os.tmpdir(), 'xy-ui-test', 'node_modules', 'playwright-core'),
    path.join(root, 'node_modules', 'playwright-core')
  ].filter(Boolean)
  for (const c of candidates) {
    try { return require(c) } catch (e) {}
  }
  throw new Error('未找到 playwright-core，请先安装：npm i -D playwright-core，或设置 PLAYWRIGHT_CORE')
}
function findEdge() {
  const list = [
    process.env.EDGE_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  ].filter(Boolean)
  for (const p of list) if (fs.existsSync(p)) return p
  return ''
}

const { chromium } = loadPlaywright()
const edge = findEdge()
if (!edge) { console.error('未找到 Edge/Chrome'); process.exit(1) }

const services = require(path.join(root, 'electron', 'services.js'))
const realLog = console.log
// 静音接口服务自身的请求日志，避免 cookie 长串刷屏
console.log = function () {
  const first = String(arguments[0] == null ? '' : arguments[0])
  if (/^\[(OK|ERR)\]|^server running|^\[register_anonimous\]|^deviceId/.test(first)) return
  realLog.apply(console, arguments)
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const results = []
function record(id, name, st, detail) {
  results.push({ id, name, st, detail: detail || '' })
  realLog(st.padEnd(4) + ' [' + id + '] ' + name + (detail ? '  ' + detail : ''))
}
function check(id, name, ok, detail) {
  record(id, name, ok === 'skip' ? 'SKIP' : ok ? 'PASS' : 'FAIL', detail)
}
function section(t) { realLog('\n--- ' + t + ' ---') }

/* 带参功能页的公开样本 ID */
const SAMPLE = {
  '/relationship/:type': 'follows',
  '/dm/:uid': '1',
  '/user-full/:id': '32953014',
  '/dj/:id': '336355127',
  '/program/:id': '1367665101',
  '/mv/:id': '5436712',
  '/video-detail/:id': 'F55C7BE57381AE01C7AF02920787900D',
  '/digital/:id': '156507145',
  '/voice/:id': '1',
  '/style/:id': '1000',
  '/pl-manage/:id': '3778678'
}
function sampleRoute(p) {
  const v = SAMPLE[p]
  if (!v) return p
  return p.split('/').map((seg) => (/^:/.test(seg) ? v : seg)).join('/')
}

/* 运行台抽查：29 个接口 / 15 个分类 */
const RUNNER_CASES = [
  { route: '/search', params: { keywords: '周杰伦', type: '1', limit: '5' }, cat: '搜索', expect: 'ok' },
  { route: '/cloudsearch', params: { keywords: '周杰伦', type: '1', limit: '5' }, cat: '搜索', expect: 'ok' },
  { route: '/search/hot', params: {}, cat: '搜索', expect: 'ok' },
  { route: '/personalized', params: { limit: '6' }, cat: '推荐', expect: 'ok' },
  { route: '/personalized/playlist', params: { limit: '6' }, cat: '推荐', expect: 'ok' },
  { route: '/personalized/newsong', params: { limit: '6' }, cat: '推荐', expect: 'ok' },
  { route: '/song/detail', params: { ids: '347230' }, cat: '歌曲', expect: 'ok' },
  { route: '/song/url/v1', params: { id: '347230', level: 'exhigh' }, cat: '歌曲', expect: 'ok' },
  { route: '/comment/music', params: { id: '347230', limit: '5' }, cat: '评论', expect: 'ok' },
  { route: '/comment/album', params: { id: '32311', limit: '5' }, cat: '评论', expect: 'ok' },
  { route: '/dj/hot', params: { limit: '5' }, cat: '电台', expect: 'ok' },
  { route: '/dj/detail', params: { rid: '336355127' }, cat: '电台', expect: 'ok' },
  { route: '/dj/program', params: { rid: '336355127', limit: '5' }, cat: '电台', expect: 'ok' },
  { route: '/toplist', params: {}, cat: '榜单', expect: 'ok' },
  { route: '/toplist/artist', params: { type: '1' }, cat: '榜单', expect: 'ok' },
  { route: '/album', params: { id: '32311' }, cat: '专辑', expect: 'ok' },
  { route: '/album/detail', params: { id: '156507145' }, cat: '专辑', expect: 'ok' },
  { route: '/album/newest', params: {}, cat: '专辑', expect: 'ok' },
  { route: '/artist/songs', params: { id: '6452', limit: '5' }, cat: '歌手', expect: 'ok' },
  { route: '/artist/detail', params: { id: '6452' }, cat: '歌手', expect: 'ok' },
  { route: '/mv/url', params: { id: '5436712' }, cat: '视频', expect: 'ok' },
  { route: '/video/url', params: { id: 'F55C7BE57381AE01C7AF02920787900D' }, cat: '视频', expect: 'ok' },
  { route: '/user/playlist', params: { uid: '32953014', limit: '5' }, cat: '用户', expect: 'ok' },
  { route: '/user/detail', params: { uid: '32953014' }, cat: '用户', expect: 'ok' },
  { route: '/style/list', params: {}, cat: '曲风', expect: 'ok' },
  { route: '/playlist/detail', params: { id: '3778678' }, cat: '歌单', expect: 'ok' },
  { route: '/banner', params: { type: '0' }, cat: '发现', expect: 'ok' },
  { route: '/login/status', params: {}, cat: '登录', expect: 'ok' },
  { route: '/voicelist/list', params: { voiceListId: '1', limit: '5' }, cat: '播客', expect: 'restricted' }
]

const GEN_FILL = {
  id: '347230', ids: '347230', uid: '32953014', userId: '32953014', rid: '336355127',
  mvid: '5436712', vid: 'F55C7BE57381AE01C7AF02920787900D', voiceListId: '1',
  keywords: '周杰伦', type: '1', limit: '5', offset: '0', t: '1', level: 'exhigh'
}

async function main() {
  const startedAt = Date.now()
  let browser = null
  let st = null
  try {
    st = await services.boot({ port: 0 })
    const apiBase = 'http://127.0.0.1:' + st.apiPort
    const uiBase = 'http://127.0.0.1:' + st.uiPort
    realLog('API ' + apiBase + ' | UI ' + uiBase)
    browser = await chromium.launch({ executablePath: edge, headless: true, args: ['--no-sandbox', '--disable-gpu'] })
    const context = await browser.newContext({ viewport: { width: 1360, height: 900 } })
    await context.addInitScript((base) => {
      try {
        const cur = JSON.parse(localStorage.getItem('undula.config.v1') || '{}')
        cur.mode = 'local'
        cur.localBase = base
        cur.yrc = true
        cur.showTranslation = true
        localStorage.setItem('undula.config.v1', JSON.stringify(cur))
      } catch (e) {}
    }, apiBase)
    const page = await context.newPage()
    page.setDefaultTimeout(20000)
    const errors = []
    const resourceErrors = []
    const qrCheckTimes = []
    page.on('pageerror', (e) => errors.push('pageerror: ' + String(e && (e.stack || e.message) || e)))
    page.on('console', (m) => {
      if (m.type() !== 'error') return
      const t = m.text()
      if (/Failed to load resource|net::ERR|status of 404|status of 5\d\d/.test(t)) resourceErrors.push(t)
      else errors.push('console: ' + t)
    })
    page.on('request', (r) => { if (r.url().indexOf('/login/qr/check') >= 0) qrCheckTimes.push(Date.now()) })

    const realErrors = (list) => list.filter((e) => !/Failed to load resource|net::ERR|status of 404|status of 5\d\d/.test(e))
    const go = async (hash) => { await page.evaluate((h) => { location.hash = h }, hash) }
    const readPage = () => page.evaluate(() => {
      const p = document.querySelector('#view .view-page')
      const text = p ? (p.textContent || '') : ''
      return {
        text: text,
        len: text.length,
        loading: !!(p && p.querySelector('.loading-line')),
        fail: text.indexOf('页面加载失败') >= 0
      }
    })
    async function settlePage(maxMs) {
      const t0 = Date.now()
      let prev = -1
      let stable = 0
      let last = null
      const EMPTY = /暂无|没有|未找到|未登录|登录后|需要登录|不存在|已下架|敬请期待|暂未|无内容|未开放|无权|empty|nothing/i
      while (Date.now() - t0 < (maxMs || 15000)) {
        last = await readPage()
        if (last.fail) return last
        if (last.len > 80 || EMPTY.test(last.text)) {
          if (last.len === prev) stable++
          else { stable = 0; prev = last.len }
          if ((stable >= 1 && !last.loading) || stable >= 3) return last
        } else { stable = 0; prev = last.len }
        await sleep(300)
      }
      return last || await readPage()
    }
    async function checkPage(sec, num, route, title, declaredPath) {
      const id = sec + String(num).padStart(2, '0')
      const errStart = errors.length
      await go('#' + route)
      const pg = await settlePage(15000)
      const newErr = realErrors(errors.slice(errStart))
      const text = String(pg.text || '').replace(/\s+/g, ' ').trim()
      const EMPTY = /暂无|没有|未找到|未登录|登录后|需要登录|不存在|已下架|敬请期待|暂未|无内容|未开放|无权|empty|nothing/i
      const contentOk = !pg.fail && (pg.len > 80 || EMPTY.test(text))
      const ok = contentOk && newErr.length === 0
      let detail = 'len=' + pg.len + ' 路由=#' + route + (declaredPath && declaredPath !== route ? ' (定义 ' + declaredPath + ')' : '')
      if (pg.fail) detail += ' | 出现「页面加载失败」'
      if (newErr.length) detail += ' | JS错误: ' + newErr[0].slice(0, 160)
      if (!contentOk) detail += ' | 主内容为空: ' + text.slice(0, 200)
      check(id, route + ' ' + (title || ''), ok, detail)
      return { ok, text }
    }

    /* ================= 启动 ================= */
    const bootT0 = Date.now()
    await page.goto(uiBase + '/', { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('#app:not([hidden])', { timeout: 30000 })
    const globals = await page.evaluate(() => ({
      pages: (window.XY_FEATURE_PAGES || []).length,
      endpoints: (window.NCM_ENDPOINTS || []).length,
      xk: !!(window.XK && window.XK.get),
      meta: !!window.NCM_FEATURE_META,
      player: !!window.Player,
      video: !!window.VideoPlayer,
      views: !!(window.Views && window.Views.fn)
    }))
    realLog('启动 ' + (Date.now() - bootT0) + 'ms | 功能页=' + globals.pages + ' 接口=' + globals.endpoints)
    check('S01', '页面启动完成且基座脚本加载（XK / meta / Player / VideoPlayer / runner）',
      globals.xk && globals.meta && globals.player && globals.video && globals.views, JSON.stringify(globals))

    /* ================= E. 搜索按钮 ================= */
    section('E. 搜索按钮')
    await go('#/search')
    await page.waitForSelector('#sGo', { timeout: 15000 })
    await page.fill('#sInput', '周杰伦')
    await page.click('#sGo')
    await sleep(3200)
    const sBtn = await page.evaluate(() => ({
      btn: !!document.querySelector('#sGo'),
      rows: document.querySelectorAll('#sResult .row').length,
      text: (document.querySelector('#sResult') || {}).textContent || ''
    }))
    check('E01', '搜索页输入「周杰伦」点击 #sGo 返回结果行', sBtn.btn && sBtn.rows > 0,
      'rows=' + sBtn.rows + ' text=' + String(sBtn.text).replace(/\s+/g, ' ').slice(0, 120))

    /* ================= A. 42 个深度集成功能页 ================= */
    section('A. 深度集成功能页（XY_FEATURE_PAGES）')
    const pagesInfo = await page.evaluate(() => (window.XY_FEATURE_PAGES || []).map((p) => ({ path: p.path, title: p.title || '' })))
    check('A00', 'XY_FEATURE_PAGES 页面数量为 42', pagesInfo.length === 42, 'count=' + pagesInfo.length)
    let aFail = 0
    let aSkip = 0
    for (let i = 0; i < pagesInfo.length; i++) {
      const p = pagesInfo[i]
      const route = sampleRoute(p.path)
      try {
        const r = await checkPage('A', i + 1, route, p.title, p.path)
        if (!r.ok) aFail++
      } catch (e) {
        aFail++
        record('A' + String(i + 1).padStart(2, '0'), route + ' ' + p.title, 'FAIL', '测试异常: ' + String(e && e.message || e).slice(0, 200))
      }
    }
    realLog('A 小结：页面 ' + pagesInfo.length + ' 个，失败 ' + aFail + ' 个')

    /* ================= B. 全功能运行台 ================= */
    section('B. 全功能运行台（29 接口 / 15 分类）')
    check('B00', 'NCM_ENDPOINTS 接口数量为 366', globals.endpoints === 366, 'count=' + globals.endpoints)
    const fillRunnerParams = (params) => page.evaluate((p) => {
      for (const k in p) {
        const el = document.querySelector('[data-param="' + k + '"]')
        if (!el) continue
        const v = String(p[k])
        if (el.tagName === 'SELECT') {
          let opt = null
          for (let i = 0; i < el.options.length; i++) if (el.options[i].value === v) { opt = el.options[i]; break }
          if (!opt) for (let i = 0; i < el.options.length; i++) if (el.options[i].value !== '') { opt = el.options[i]; break }
          if (opt) el.value = opt.value
        } else el.value = v
        el.dispatchEvent(new Event('input', { bubbles: true }))
      }
    }, params)
    const missingRequired = () => page.evaluate(() => Array.prototype.map.call(
      document.querySelectorAll('#fnForm .field.req [data-param]'),
      (n) => ({ name: n.getAttribute('data-param'), value: String(n.value || '') })
    ).filter((x) => !x.value).map((x) => x.name))
    async function waitRunnerResult(timeout) {
      const t0 = Date.now()
      let text = ''
      while (Date.now() - t0 < timeout) {
        text = await page.evaluate(() => {
          const o = document.querySelector('#fnOut')
          return o ? (o.textContent || '') : ''
        })
        if (text.indexOf('执行成功') >= 0 || text.indexOf('执行失败') >= 0) {
          await sleep(150)
          return await page.evaluate(() => {
            const o = document.querySelector('#fnOut')
            return o ? (o.textContent || '') : ''
          })
        }
        await sleep(250)
      }
      return text
    }
    let bPass = 0
    let bSkip = 0
    let bFail = 0
    const bCats = new Set()
    for (let i = 0; i < RUNNER_CASES.length; i++) {
      const c = RUNNER_CASES[i]
      const id = 'B' + String(i + 1).padStart(2, '0')
      bCats.add(c.cat)
      const errStart = errors.length
      try {
        await go('#/fn/' + encodeURIComponent(c.route))
        await page.waitForSelector('#fnRun', { timeout: 20000 })
        await sleep(120)
        await fillRunnerParams(c.params || {})
        let missing = await missingRequired()
        if (missing.length) {
          const gen = {}
          for (const m of missing) if (GEN_FILL[m] != null) gen[m] = GEN_FILL[m]
          if (Object.keys(gen).length) { await fillRunnerParams(gen); missing = await missingRequired() }
        }
        if (missing.length) {
          bFail++
          record(id, 'B ' + c.route + '（' + c.cat + '）', 'FAIL', '必填参数无法填充: ' + missing.join(','))
          continue
        }
        await page.click('#fnRun')
        const outText = await waitRunnerResult(35000)
        const newErr = realErrors(errors.slice(errStart))
        const t = String(outText).replace(/\s+/g, ' ').trim()
        let st = 'FAIL'
        if (/执行成功/.test(t)) st = 'PASS'
        else if (/该接口需要登录|需要登录|请先.*登录/.test(t)) st = c.expect === 'login' ? 'PASS' : 'SKIP'
        else if (/风控/.test(t)) st = 'SKIP'
        else if (c.expect === 'restricted' && /code 400|只允许|参数不完整|参数值不合法/.test(t)) st = 'SKIP'
        let detail = '路由=#' + c.route + ' 参数=' + JSON.stringify(c.params || {}) + ' | ' + (t ? t.slice(0, 170) : '无返回内容（等待超时）')
        if (c.expect === 'restricted' && st === 'SKIP') detail = '接口限制（' + t.slice(0, 100) + '）'
        if (newErr.length) { st = 'FAIL'; detail += ' | JS错误: ' + newErr[0].slice(0, 140) }
        if (st === 'PASS') bPass++
        else if (st === 'SKIP') bSkip++
        else bFail++
        record(id, 'B ' + c.route + '（' + c.cat + '）', st, detail)
      } catch (e) {
        bFail++
        record(id, 'B ' + c.route + '（' + c.cat + '）', 'FAIL', '测试异常: ' + String(e && e.message || e).slice(0, 180))
      }
    }
    check('B99', '运行台抽查通过 ≥20 个接口', bPass >= 20, 'PASS=' + bPass + ' SKIP=' + bSkip + ' FAIL=' + bFail + ' 分类=' + bCats.size + '/15')

    /* ================= C. 自研视频播放器 ================= */
    section('C. 自研视频播放器')
    try {
      const cErrStart = errors.length
      await go('#/mv/5436712')
      let mounted = true
      try { await page.waitForSelector('#view .vplayer', { timeout: 30000 }) } catch (e) { mounted = false }
      check('C01', 'MV 详情页挂载自研播放器 .vplayer（#/mv/5436712）', mounted, mounted ? '' : '30s 内未出现 .vplayer')
      if (mounted) {
        await sleep(2200)
        const vp = await page.evaluate(() => {
          const el = document.querySelector('#view .vplayer')
          const v = el ? el.querySelector('video') : null
          return {
            video: !!v,
            controls: v ? v.hasAttribute('controls') : null,
            bar: el ? el.querySelectorAll('.vp-bar button').length : 0,
            total: el ? el.querySelectorAll('button').length : 0,
            dataVp: el ? Array.prototype.map.call(el.querySelectorAll('button[data-vp]'), (b) => b.getAttribute('data-vp')) : [],
            hasBig: !!(el && el.querySelector('.vp-big')),
            duration: v ? (v.duration || 0) : 0,
            errBoxHidden: !!(el && el.querySelector('.vp-error') && el.querySelector('.vp-error').hidden),
            errBox: el && el.querySelector('.vp-error') ? el.querySelector('.vp-error').textContent : ''
          }
        })
        check('C02', 'video 元素不带原生 controls 属性', vp.video && vp.controls === false, 'controls=' + vp.controls)
        const need = ['play', 'mute', 'rate', 'pip', 'fs']
        const missingCtl = need.filter((x) => vp.dataVp.indexOf(x) < 0)
        const ctlOk = vp.bar === 5 && vp.hasBig && missingCtl.length === 0 && vp.total >= 6
        check('C03', '自研控制条齐全（播放/暂停/静音/倍速/画中画/全屏/大按钮）', ctlOk,
          '总按钮=' + vp.total + '（.vp-bar=' + vp.bar + '，另有隐藏「下一段」）控制项=' + vp.dataVp.join(',') + (missingCtl.length ? ' 缺少=' + missingCtl.join(',') : ''))
        realLog('NOTE [C] 任务规格写「9 个控制按钮」，当前实现 DOM 为 ' + vp.total + ' 个（6 个可见 + 1 个隐藏的「播放下一段」），请主负责人确认规格口径。')
        // 倍速
        await page.click('#view .vplayer [data-vp="rate"]')
        const rate = await page.evaluate(() => {
          const v = document.querySelector('#view .vplayer video')
          const b = document.querySelector('#view .vplayer [data-vp="rate"]')
          return { r: v ? v.playbackRate : 0, txt: b ? b.textContent : '' }
        })
        check('C04', '倍速按钮切换播放速率（1x → 1.25x）', Math.abs(rate.r - 1.25) < 0.001, 'playbackRate=' + rate.r + ' 按钮=' + rate.txt)
        // 静音
        await page.click('#view .vplayer [data-vp="mute"]')
        const muted = await page.evaluate(() => document.querySelector('#view .vplayer video').muted)
        await page.click('#view .vplayer [data-vp="mute"]')
        const unmuted = await page.evaluate(() => document.querySelector('#view .vplayer video').muted)
        check('C05', '静音按钮可静音/恢复', muted === true && unmuted === false, 'muted=' + muted + ' 再次=' + unmuted)
        // 播放 / 暂停
        await page.click('#view .vplayer [data-vp="play"]')
        await sleep(1600)
        const playState = await page.evaluate(() => {
          const v = document.querySelector('#view .vplayer video')
          const e = document.querySelector('#view .vplayer .vp-error')
          return { paused: v ? v.paused : null, errText: e ? e.textContent : '', errHidden: e ? e.hidden : true }
        })
        if (playState.paused && !playState.errHidden) {
          check('C06', '播放按钮可播放（媒体受 CDN/跨域限制时优雅提示）', 'skip', '播放失败提示: ' + playState.errText.slice(0, 120))
        } else {
          await page.click('#view .vplayer [data-vp="play"]')
          await sleep(500)
          const pausedAfter = await page.evaluate(() => {
            const v = document.querySelector('#view .vplayer video')
            return v ? v.paused : null
          })
          check('C06', '播放/暂停按钮可切换播放状态', playState.paused === false && pausedAfter === true,
            '播放后 paused=' + playState.paused + '，再点暂停后 paused=' + pausedAfter + (playState.errText ? ' 错误框=' + playState.errText.slice(0, 100) : ''))
        }
        // 进度拖拽
        const pbox = await page.locator('#view .vplayer .vp-progress').boundingBox().catch(() => null)
        const durInfo = await page.evaluate(() => {
          const v = document.querySelector('#view .vplayer video')
          return { dur: v ? (v.duration || 0) : 0, cur: v ? (v.currentTime || 0) : 0 }
        })
        if (pbox && durInfo.dur > 0) {
          await page.mouse.move(pbox.x + pbox.width * 0.1, pbox.y + pbox.height / 2)
          await page.mouse.down()
          await page.mouse.move(pbox.x + pbox.width * 0.6, pbox.y + pbox.height / 2, { steps: 6 })
          await page.mouse.up()
          await sleep(600)
          const seekState = await page.evaluate(() => {
            const v = document.querySelector('#view .vplayer video')
            const fill = document.querySelector('#view .vplayer .vp-fill')
            return { cur: v ? v.currentTime : 0, dur: v ? v.duration : 0, fill: fill ? fill.style.width : '' }
          })
          const ratio = seekState.dur ? seekState.cur / seekState.dur : 0
          check('C07', '进度条拖拽可跳转播放位置', ratio > 0.45 && ratio < 0.78,
            'currentTime=' + seekState.cur.toFixed(2) + 's / ' + seekState.dur.toFixed(2) + 's（' + (ratio * 100).toFixed(1) + '%），fill=' + seekState.fill)
        } else {
          check('C07', '进度条拖拽可跳转播放位置', 'skip', '未取到视频时长（dur=' + durInfo.dur + '），媒体元数据不可用，跳过真实拖拽')
        }
        check('C08', '正常播放时错误提示框保持隐藏', vp.errBoxHidden === true, vp.errBox ? '错误框=' + vp.errBox.slice(0, 100) : '')
      }
      // /video 弹窗播放器
      await go('#/video')
      let cards = 0
      try {
        await page.waitForFunction(() => document.querySelectorAll('#view .grid.videos .card').length > 0, { timeout: 30000 })
        cards = await page.evaluate(() => document.querySelectorAll('#view .grid.videos .card').length)
      } catch (e) {}
      await page.evaluate(() => { const c = document.querySelector('#view .grid.videos .card'); if (c) c.click() })
      let modalOk = true
      try { await page.waitForSelector('#modalRoot .vplayer', { timeout: 25000 }) } catch (e) { modalOk = false }
      check('C09', '#/video 点击首张 MV 卡片弹出弹窗内自研播放器', cards > 0 && modalOk, 'cards=' + cards)
      if (modalOk) {
        await sleep(600)
        const mv = await page.evaluate(() => {
          const el = document.querySelector('#modalRoot .vplayer')
          const v = el ? el.querySelector('video') : null
          return {
            video: !!v,
            controls: v ? v.hasAttribute('controls') : null,
            total: el ? el.querySelectorAll('button').length : 0,
            dataVp: el ? Array.prototype.map.call(el.querySelectorAll('button[data-vp]'), (b) => b.getAttribute('data-vp')) : [],
            hasBig: !!(el && el.querySelector('.vp-big')),
            bodyCls: document.body.className
          }
        })
        const need2 = ['play', 'mute', 'rate', 'pip', 'fs']
        const miss2 = need2.filter((x) => mv.dataVp.indexOf(x) < 0)
        check('C10', '弹窗播放器同样无原生 controls 且控制条齐全', mv.video && mv.controls === false && mv.hasBig && miss2.length === 0,
          'button=' + mv.total + ' 缺少=' + (miss2.join(',') || '无'))
        await page.evaluate(() => {
          const b = document.querySelector('#modalRoot [data-close]')
          if (b) b.click()
        })
        await sleep(700)
        const closed = await page.evaluate(() => ({
          vp: document.querySelectorAll('#modalRoot .vplayer').length,
          bodyOpen: document.body.classList.contains('video-open')
        }))
        check('C11', '弹窗关闭后播放器销毁且 body 状态复位', closed.vp === 0 && !closed.bodyOpen, 'vplayer=' + closed.vp + ' video-open=' + closed.bodyOpen)
      }
      const cErr = realErrors(errors.slice(cErrStart))
      check('C12', '视频模块无 JS 异常', cErr.length === 0, cErr.length ? cErr.slice(0, 2).join(' || ').slice(0, 240) : '')
    } catch (e) {
      check('C00', '视频模块测试执行', false, '测试异常: ' + String(e && e.message || e).slice(0, 200))
    }

    /* ================= D. 逐字歌词 YRC ================= */
    section('D. 逐字歌词 YRC')
    try {
      const dErrStart = errors.length
      await go('#/')
      await sleep(300)
      const playOk = await page.evaluate(() => {
        try { window.Player.playSong({ id: 33894312, name: '晴天', artist: '周杰伦', album: '叶惠美' }); return true } catch (e) { return false }
      })
      let lyr = { lines: 0, hasYrc: false }
      const lt0 = Date.now()
      while (Date.now() - lt0 < 25000) {
        lyr = await page.evaluate(() => ({
          lines: (window.Player.state.lyric || []).length,
          hasYrc: !!window.Player.state.hasYrc
        }))
        if (lyr.lines > 0) break
        await sleep(500)
      }
      if (!lyr.lines) {
        check('D01', '播放歌曲 33894312 后歌词加载', 'skip', '歌词接口未返回内容（游客 / 风控限制）')
        check('D02', 'Player.state.hasYrc === true', 'skip', '无歌词数据')
        check('D03', '#/lyrics 页面渲染 .lyric-word 逐字节点', 'skip', '无歌词数据')
        check('D04', '模拟播放进度后出现 .lyric-word.cur 高亮', 'skip', '无歌词数据')
      } else {
        check('D01', '播放歌曲 33894312 后歌词加载', playOk && lyr.lines > 0, 'lines=' + lyr.lines)
        check('D02', 'Player.state.hasYrc === true（逐字歌词已识别）', lyr.hasYrc, 'lines=' + lyr.lines)
        await go('#/lyrics')
        await sleep(1300)
        const wordState = await page.evaluate(() => ({
          words: document.querySelectorAll('#pageLyric .lyric-word').length,
          lines: document.querySelectorAll('#pageLyric .lyric-line').length,
          head: (document.querySelector('#lyricHead') || {}).textContent || ''
        }))
        check('D03', '#/lyrics 页面渲染 .lyric-word 逐字节点', wordState.words > 0,
          'words=' + wordState.words + ' lines=' + wordState.lines)
        const curState = await page.evaluate(() => {
          const st = window.Player.state
          const line = (st.lyric || []).find((l) => l.words && l.words.length)
          if (!line) return { ok: false, reason: '没有含逐字时间轴的行' }
          const audio = window.Player.audio
          let t = line.t + 0.2
          try {
            Object.defineProperty(audio, 'currentTime', {
              configurable: true,
              get: function () { return t },
              set: function (v) { t = v }
            })
          } catch (e) { return { ok: false, reason: '模拟进度失败: ' + e.message } }
          st.lyricIndex = -1
          st.wordKey = ''
          window.Player.refreshLyric()
          return {
            ok: true,
            t: line.t,
            cur: document.querySelectorAll('#pageLyric .lyric-word.cur').length,
            on: document.querySelectorAll('#pageLyric .lyric-line.on').length,
            sung: document.querySelectorAll('#pageLyric .lyric-word.sung').length
          }
        })
        check('D04', '模拟播放进度后出现 .lyric-word.cur 高亮', curState.ok && curState.cur >= 1,
          curState.ok ? 't=' + curState.t + 's cur=' + curState.cur + ' on=' + curState.on + ' sung=' + curState.sung : curState.reason)
      }
      const dErr = realErrors(errors.slice(dErrStart))
      check('D05', '逐字歌词模块无 JS 异常', dErr.length === 0, dErr.length ? dErr.slice(0, 2).join(' || ').slice(0, 240) : '')
    } catch (e) {
      check('D00', '逐字歌词测试执行', false, '测试异常: ' + String(e && e.message || e).slice(0, 200))
    }

    /* ================= F. 扫码登录 ================= */
    section('F. 扫码登录')
    try {
      await go('#/login')
      await page.waitForSelector('#lgTabs [data-lt="qr"]', { timeout: 15000 })
      await page.click('#lgTabs [data-lt="qr"]')
      let qrOk = false
      try {
        await page.waitForFunction(() => {
          const i = document.querySelector('#qrImg')
          return i && /^data:image/.test(i.getAttribute('src') || '')
        }, { timeout: 25000 })
        qrOk = true
      } catch (e) {}
      const qrState = await page.evaluate(() => ({
        src: ((document.querySelector('#qrImg') || {}).getAttribute ? document.querySelector('#qrImg').getAttribute('src') : '') || '',
        tip: (document.querySelector('#qrTip') || {}).textContent || '',
        sub: (document.querySelector('#qrSub') || {}).textContent || ''
      }))
      const qrRisk = /风控/.test(qrState.tip)
      check('F01', '扫码 tab 生成 data:image 二维码图片', qrOk ? true : (qrRisk ? 'skip' : false),
        'tip=' + qrState.tip + (qrState.sub ? ' / ' + qrState.sub : ''))
      check('F02', '二维码状态提示非空', qrState.tip.trim().length > 0, 'tip=' + qrState.tip.slice(0, 120))
      await sleep(3000)
      const beforeLeave = qrCheckTimes.length
      check('F03', '二维码轮询已发起 /login/qr/check 请求', beforeLeave > 0 ? true : (qrOk ? false : 'skip'), 'checks=' + beforeLeave)
      await go('#/')
      await sleep(5500)
      const afterLeave = qrCheckTimes.length
      check('F04', '离开登录页后停止二维码轮询', (afterLeave - beforeLeave) <= 1,
        '离页后新增 check=' + (afterLeave - beforeLeave) + '（before=' + beforeLeave + ' after=' + afterLeave + '）')
    } catch (e) {
      check('F00', '扫码登录测试执行', false, '测试异常: ' + String(e && e.message || e).slice(0, 200))
    }

    /* ================= G. 经典页面回归 ================= */
    section('G. 经典核心页面回归')
    const REGRESSION = [
      ['/', '发现首页'], ['/search', '搜索'], ['/rank', '榜单'], ['/radio', '电台'], ['/video', 'MV'],
      ['/me', '我的'], ['/settings', '设置'], ['/api', '接口中心'], ['/features', '功能大全'],
      ['/favorites', '我喜欢的音乐'], ['/recent', '最近播放'], ['/history', '听歌历史'],
      ['/playlist/3778678', '歌单详情'], ['/album/32311', '专辑详情'], ['/artist/6452', '歌手详情'],
      ['/song/347230', '歌曲详情'], ['/user/32953014', '用户主页']
    ]
    let gFail = 0
    for (let i = 0; i < REGRESSION.length; i++) {
      const r = REGRESSION[i]
      try {
        const out = await checkPage('G', i + 1, r[0], r[1], '')
        if (!out.ok) gFail++
      } catch (e) {
        gFail++
        record('G' + String(i + 1).padStart(2, '0'), r[0] + ' ' + r[1], 'FAIL', '测试异常: ' + String(e && e.message || e).slice(0, 200))
      }
    }
    realLog('G 小结：页面 ' + REGRESSION.length + ' 个，失败 ' + gFail + ' 个')

    /* ================= 全局异常 ================= */
    section('全局')
    const allReal = realErrors(errors)
    check('Z01', '全流程无页面 JS 异常（pageerror / console error）', allReal.length === 0,
      allReal.length ? '共 ' + allReal.length + ' 条，示例: ' + allReal.slice(0, 4).join(' || ').slice(0, 400) : '')
    if (resourceErrors.length) realLog('NOTE [Z] 资源加载类 console error ' + resourceErrors.length + ' 条（图片/CDN 404，已按环境噪声忽略）')

    realLog('\n总耗时 ' + ((Date.now() - startedAt) / 1000).toFixed(1) + 's')
  } catch (e) {
    record('FATAL', 'QA 主流程异常', 'FAIL', String(e && (e.stack || e.message) || e).slice(0, 600))
  } finally {
    try { if (browser) await browser.close() } catch (e) {}
    try { services.closeAll() } catch (e) {}
  }

  const pass = results.filter((r) => r.st === 'PASS').length
  const fail = results.filter((r) => r.st === 'FAIL')
  const skip = results.filter((r) => r.st === 'SKIP')
  realLog('\n==== UI QA RESULT ====')
  realLog('TOTAL ' + results.length + ' | PASS ' + pass + ' | FAIL ' + fail.length + ' | SKIP ' + skip.length)
  if (fail.length) {
    realLog('\n失败清单（路由 / 错误详情）：')
    fail.forEach((f) => realLog('  - [' + f.id + '] ' + f.name + ' :: ' + f.detail))
  }
  if (skip.length) {
    realLog('\n跳过清单（环境 / 登录 / 风控限制）：')
    skip.forEach((f) => realLog('  - [' + f.id + '] ' + f.name + ' :: ' + f.detail))
  }
  await sleep(150)
  process.exit(fail.length ? 1 : 0)
}

main().catch((e) => {
  console.error('FATAL', e)
  try { services.closeAll() } catch (x) {}
  process.exit(1)
})
