/* Undula · 本地服务（与 Electron 解耦，可单独用 node 启动调试） */
const path = require('node:path')
const express = require('express')
const { createProxyMiddleware } = require('http-proxy-middleware')

const state = {
  apiPort: 0,
  uiPort: 0,
  apiServer: null,
  uiServer: null,
  startedAt: 0,
}

/* ---------- 本地媒体（用户自选文件夹：音频播放 / 下载 / 背景） ----------
 * 页面跑在 http://127.0.0.1:<uiPort>，无法直接读盘，统一走 /xy-media 静态通道。
 * 只放行用户显式选择过的目录与文件，避免变成任意文件读取。 */
const MEDIA_AUDIO_EXT = ['.mp3', '.flac', '.wav', '.m4a', '.aac', '.ogg', '.opus', '.wma', '.ape', '.aiff', '.alac']
const MEDIA_MIME = {
  '.mp3': 'audio/mpeg', '.flac': 'audio/flac', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.aac': 'audio/aac',
  '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.wma': 'audio/x-ms-wma', '.ape': 'audio/x-ape',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif',
  '.bmp': 'image/bmp', '.avif': 'image/avif',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.m4v': 'video/mp4', '.mkv': 'video/x-matroska'
}
const mediaCache = { cfg: null }

function mediaElectronApp () { try { return require('electron').app } catch (e) { return null } }
function mediaCfgFile () {
  const a = mediaElectronApp()
  if (a) { try { return require('node:path').join(a.getPath('userData'), 'xy-media.json') } catch (e) {} }
  return require('node:path').join(process.cwd(), 'xy-media.json')
}
function readMediaCfg () {
  if (mediaCache.cfg) return mediaCache.cfg
  mediaCache.cfg = { playDir: '', downloadDir: '', scanDir: '', extraFiles: [] }
  try { Object.assign(mediaCache.cfg, JSON.parse(require('node:fs').readFileSync(mediaCfgFile(), 'utf8'))) } catch (e) {}
  return mediaCache.cfg
}
function saveMediaCfg (patch) {
  const cfg = Object.assign(readMediaCfg(), patch || {})
  if (!Array.isArray(cfg.extraFiles)) cfg.extraFiles = []
  mediaCache.cfg = cfg
  try {
    require('node:fs').mkdirSync(require('node:path').dirname(mediaCfgFile()), { recursive: true })
    require('node:fs').writeFileSync(mediaCfgFile(), JSON.stringify(cfg), 'utf8')
  } catch (e) {}
  return cfg
}
let mediaCacheDirMemo = ''
function mediaCacheDir (sub) {
  const path = require('node:path')
  if (!mediaCacheDirMemo) {
    const a = mediaElectronApp()
    if (a) { try { mediaCacheDirMemo = path.join(a.getPath('userData'), 'xy-media-cache') } catch (e) { mediaCacheDirMemo = '' } }
    if (!mediaCacheDirMemo) {
      try { mediaCacheDirMemo = path.join(require('node:os').tmpdir(), 'undula-media-cache') } catch (e) { mediaCacheDirMemo = path.join(process.cwd(), '.undula-media-cache') }
    }
    try { require('node:fs').mkdirSync(mediaCacheDirMemo, { recursive: true }) } catch (e) {}
  }
  const dir = sub ? path.join(mediaCacheDirMemo, sub) : mediaCacheDirMemo
  try { require('node:fs').mkdirSync(dir, { recursive: true }) } catch (e) {}
  return dir
}
/* 内嵌封面写成本地缓存文件（比 data: URI 更稳：不受 URL 拼接影响，也能被 <img> 缓存） */
function cacheCover (data, mime) {
  const fs = require('node:fs')
  const path = require('node:path')
  const crypto = require('node:crypto')
  if (!data || !data.length) return ''
  const extMap = { 'image/jpeg': '.jpg', 'image/jpg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif', 'image/bmp': '.bmp' }
  const ext = extMap[String(mime || '').toLowerCase()] || '.jpg'
  const hash = crypto.createHash('md5').update(data).digest('hex')
  const file = path.join(mediaCacheDir('covers'), hash + ext)
  try { if (!fs.existsSync(file)) fs.writeFileSync(file, data) } catch (e) { return '' }
  return '/xy-media?path=' + encodeURIComponent(file)
}
function mediaRoots () {
  const path = require('node:path')
  const cfg = readMediaCfg()
  return [cfg.playDir, cfg.downloadDir, cfg.scanDir].filter(Boolean)
    .map((r) => path.resolve(String(r)).toLowerCase())
    .concat([path.resolve(mediaCacheDir()).toLowerCase()])
}
function mediaAllowed (p) {
  const path = require('node:path')
  const cfg = readMediaCfg()
  const abs = path.resolve(String(p)).toLowerCase()
  if ((cfg.extraFiles || []).some((x) => path.resolve(String(x)).toLowerCase() === abs)) return true
  return mediaRoots().some((r) => abs === r || abs.startsWith(r + path.sep))
}
function serveMedia (req, res) {
  const fs = require('node:fs')
  const path = require('node:path')
  const target = String((req.query && req.query.path) || '')
  if (!target) { res.status(400).json({ error: 'path required' }); return }
  const abs = path.resolve(target)
  if (!mediaAllowed(abs)) { res.status(403).json({ error: 'forbidden' }); return }
  let st
  try { st = fs.statSync(abs) } catch (e) { res.status(404).json({ error: 'not found' }); return }
  if (!st.isFile()) { res.status(404).json({ error: 'not a file' }); return }
  const ext = path.extname(abs).toLowerCase()
  res.setHeader('Content-Type', MEDIA_MIME[ext] || 'application/octet-stream')
  res.setHeader('Accept-Ranges', 'bytes')
  res.setHeader('Cache-Control', 'no-cache')
  const range = String(req.headers.range || '')
  if (range) {
    const m = /bytes=(\d*)-(\d*)/.exec(range)
    const start = m && m[1] ? parseInt(m[1], 10) : 0
    const end = m && m[2] ? parseInt(m[2], 10) : st.size - 1
    if (start >= st.size) { res.status(416).setHeader('Content-Range', 'bytes */' + st.size); res.end(); return }
    res.status(206)
    res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + st.size)
    res.setHeader('Content-Length', String(end - start + 1))
    fs.createReadStream(abs, { start, end }).pipe(res)
    return
  }
  res.setHeader('Content-Length', String(st.size))
  fs.createReadStream(abs).pipe(res)
}

/* 下载目录：用户设置优先，未设置时默认系统下载文件夹（需求 5.4/5.5） */
function downloadDir () {
  const fs = require('node:fs')
  const dir = String(readMediaCfg().downloadDir || '')
  if (dir && fs.existsSync(dir)) return dir
  const a = mediaElectronApp()
  if (a) { try { const d = a.getPath('downloads'); if (d) return d } catch (e) {} }
  return ''
}
function sidecarPath (file, ext) {
  const fs = require('node:fs')
  const path = require('node:path')
  const dir = path.dirname(file)
  const base = path.basename(file, path.extname(file))
  const target = path.join(dir, base + ext)
  try { if (fs.statSync(target).isFile()) return target } catch (e) {}
  return ''
}
function findSidecarCover (file) {
  const fs = require('node:fs')
  const path = require('node:path')
  const dir = path.dirname(file)
  const base = path.basename(file, path.extname(file))
  const names = [base + '.jpg', base + '.jpeg', base + '.png', base + '.webp', base + '.bmp',
    'cover.jpg', 'cover.jpeg', 'cover.png', 'folder.jpg', 'folder.png', 'front.jpg', 'front.png', 'album.jpg', 'album.png']
  for (const n of names) {
    const p = path.join(dir, n)
    try { const st = fs.statSync(p); if (st.isFile() && st.size > 0) return p } catch (e) {}
  }
  return ''
}
/* 从 music-metadata 结果里提取歌词 / 翻译 / 逐字歌词。
 * 兼容：ID3 USLT、FLAC/OGG LYRICS / UNSYNCEDLYRICS、SYLT、自定义 YRC 标签。 */
function readLyricTags (meta) {
  const common = (meta && meta.common) || {}
  const native = (meta && meta.native) || {}
  const texts = []
  let translation = ''
  if (Array.isArray(common.lyrics)) {
    common.lyrics.forEach((x) => { if (typeof x === 'string' && x.trim()) texts.push(x) })
  }
  Object.keys(native).forEach((type) => {
    const list = native[type] || []
    if (!Array.isArray(list)) return
    list.forEach((tag) => {
      if (!tag) return
      const id = String(tag.id || '').toUpperCase()
      const v = tag.value
      if (id === 'USLT' || id === 'ULT') {
        if (v && typeof v === 'object') {
          const desc = String(v.description || '')
          const text = String(v.text || '')
          if (text.trim()) texts.push(text)
          if (/translat|翻译|譯/.test(desc) && text.trim()) translation = text
        } else if (typeof v === 'string' && v.trim()) texts.push(v)
        return
      }
      if (/LYRIC|UNSYNC|SYNC|^YRC$/.test(id)) {
        const items = Array.isArray(v) ? v : [v]
        items.forEach((item) => {
          if (typeof item === 'string' && item.trim()) texts.push(item)
          else if (item && typeof item === 'object') {
            const str = item.text || item.value || item.lyric || ''
            if (typeof str === 'string' && str.trim()) texts.push(str)
            if (/TRANS|翻译/.test(String(item.id || '').toUpperCase())) translation = str
          }
        })
      }
    })
  })
  texts.sort((a, b) => String(b).length - String(a).length)
  const lyric = texts[0] || ''
  const word = texts.filter((t) => /^\s*\[\d+\s*,\s*\d+\]/m.test(String(t)))[0] || ''
  return { lyric: String(lyric || ''), wordLyric: String(word || ''), translation: String(translation || '') }
}

function walkAudio (dir, depth, out) {
  const fs = require('node:fs')
  const path = require('node:path')
  if (depth > 4 || out.length > 3000) return
  let list = []
  try { list = fs.readdirSync(dir, { withFileTypes: true }) } catch (e) { return }
  for (const ent of list) {
    if (out.length > 3000) return
    const full = path.join(dir, ent.name)
    if (ent.isDirectory()) { if (!ent.name.startsWith('.')) walkAudio(full, depth + 1, out) }
    else if (MEDIA_AUDIO_EXT.indexOf(path.extname(ent.name).toLowerCase()) >= 0) out.push(full)
  }
}

async function scanAudio (dir) {
  const fs = require('node:fs')
  const path = require('node:path')
  const abs = path.resolve(String(dir || ''))
  if (!abs || !fs.existsSync(abs)) throw new Error('文件夹不存在')
  const files = []
  walkAudio(abs, 0, files)
  let mm = null
  try { mm = require('music-metadata') } catch (e) { mm = null }
  const out = []
  for (const file of files) {
    const base = {
      path: file, file: path.basename(file), name: path.basename(file, path.extname(file)),
      artist: '', album: '', duration: 0, cover: '', lyric: '', wordLyric: '', translation: '',
      format: String(path.extname(file) || '').replace(/^\./, '').toLowerCase(), bitrate: 0
    }
    if (mm) {
      try {
        const meta = await mm.parseFile(file, { duration: true, skipCovers: false })
        const c = meta.common || {}
        base.name = c.title || base.name
        base.artist = (c.artists && c.artists.join(' / ')) || c.artist || ''
        base.album = c.album || ''
        base.duration = Math.round((meta.format && meta.format.duration || 0) * 1000)
        base.bitrate = (meta.format && meta.format.bitrate) || 0
        const pic = c.picture && c.picture[0]
        if (pic && pic.data && pic.data.length) {
          // 内嵌封面：优先落盘成 /xy-media 可访问的缓存文件
          const coverUrl = cacheCover(pic.data, pic.format)
          if (coverUrl) base.cover = coverUrl
          else if (pic.data.length < 600000) base.cover = 'data:' + (pic.format || 'image/jpeg') + ';base64,' + Buffer.from(pic.data).toString('base64')
          base.embeddedCover = true
        }
        const tags = readLyricTags(meta)
        base.lyric = tags.lyric
        base.wordLyric = tags.wordLyric
        base.translation = tags.translation
      } catch (e) {
        base.error = String(e && e.message ? e.message : e)
      }
    }
    // 同名 sidecar 优先级最高：用户手动改过歌词 / 封面时以文件为准
    const lrcFile = sidecarPath(file, '.lrc')
    if (lrcFile) {
      try {
        let txt = fs.readFileSync(lrcFile, 'utf8')
        if (txt.charCodeAt(0) === 0xfeff) txt = txt.slice(1)
        if (txt.trim()) { base.lyric = txt; base.lrcFile = lrcFile }
      } catch (e) {}
    }
    const yrcFile = sidecarPath(file, '.yrc')
    if (yrcFile) {
      try {
        let txt = fs.readFileSync(yrcFile, 'utf8')
        if (txt.charCodeAt(0) === 0xfeff) txt = txt.slice(1)
        if (txt.trim()) { base.wordLyric = txt; base.yrcFile = yrcFile; if (!base.lyric) base.lyric = txt }
      } catch (e) {}
    }
    if (!base.cover) {
      const coverFile = findSidecarCover(file)
      if (coverFile) { base.cover = '/xy-media?path=' + encodeURIComponent(coverFile); base.coverFile = coverFile }
    }
    out.push(base)
  }
  out.sort((a, b) => String(a.file).localeCompare(String(b.file), 'zh-CN'))
  return out
}

function registerMediaIpc () {
  let electron = null
  try { electron = require('electron') } catch (e) { return }
  const { ipcMain, dialog, BrowserWindow } = electron
  if (!ipcMain || !dialog) return // 纯 Node（测试/单进程）环境没有 Electron IPC
  if (registerMediaIpc.done) return
  registerMediaIpc.done = true
  ipcMain.handle('xy:media-config', () => readMediaCfg())
  ipcMain.handle('xy:media-config-set', (e, patch) => saveMediaCfg(patch))
  ipcMain.handle('xy:media-scan', async (e, dir) => {
    const target = path.resolve(String(dir || readMediaCfg().playDir || readMediaCfg().downloadDir || downloadDir() || ''))
    if (!target) throw new Error('请先选择音频文件夹')
    const list = await scanAudio(target)
    // 记录一个可读根，/xy-media 才能放行该目录（默认下载文件夹也能直接播放）
    if (target !== readMediaCfg().playDir) saveMediaCfg({ scanDir: target })
    return list
  })
  ipcMain.handle('xy:media-defaults', () => {
    const out = { downloads: '', music: '' }
    const a = mediaElectronApp()
    if (a) {
      try { out.downloads = a.getPath('downloads') } catch (err) {}
      try { out.music = a.getPath('music') } catch (err) {}
    }
    if (!out.downloads) {
      try { out.downloads = path.join(require('node:os').homedir(), 'Downloads') } catch (err) {}
    }
    return out
  })
  ipcMain.handle('xy:media-pick', async (e, kind) => {
    const isDir = kind === 'play' || kind === 'download'
    const filters = kind === 'bg-image'
      ? [{ name: '图片', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'avif'] }]
      : kind === 'bg-video'
        ? [{ name: '视频', extensions: ['mp4', 'webm', 'mov', 'm4v', 'mkv'] }]
        : undefined
    const win = BrowserWindow.getFocusedWindow()
    const r = win
      ? await dialog.showOpenDialog(win, { properties: isDir ? ['openDirectory'] : ['openFile'], filters })
      : await dialog.showOpenDialog({ properties: isDir ? ['openDirectory'] : ['openFile'], filters })
    if (r.canceled || !r.filePaths || !r.filePaths[0]) return ''
    const picked = r.filePaths[0]
    if (isDir) saveMediaCfg(kind === 'play' ? { playDir: picked } : { downloadDir: picked })
    else if (kind === 'bg-image' || kind === 'bg-video') {
      const cfg = readMediaCfg()
      const extras = (cfg.extraFiles || []).filter((x) => x !== picked)
      extras.push(picked)
      saveMediaCfg({ extraFiles: extras.slice(-20) })
    }
    return picked
  })
}

function status () {
  return {
    apiPort: state.apiPort,
    uiPort: state.uiPort,
    apiBase: state.apiPort ? 'http://127.0.0.1:' + state.apiPort : '',
    proxyBase: '/api',
    startedAt: state.startedAt,
    version: '1.0.0',
  }
}

function startApi (opts) {
  opts = opts || {}
  /* 打包后 api/ 放在 resources/api（不走 asar），开发时用项目内目录 */
  const apiEntry = process.resourcesPath && require('node:fs').existsSync(require('node:path').join(process.resourcesPath, 'api', 'server.js'))
    ? require('node:path').join(process.resourcesPath, 'api', 'server.js')
    : require('node:path').join(__dirname, '..', 'api', 'server.js')
  const { serveNcmApi } = require(apiEntry)
  const appExt = serveNcmApi({
    host: '127.0.0.1',
    port: Number(opts.port || process.env.XY_API_PORT || 0),
    checkVersion: false,
  })
  return Promise.resolve(appExt).then((server) => {
    const s = server.server || server
    return new Promise((resolve, reject) => {
      if (s.listening) {
        state.apiServer = s
        state.apiPort = s.address().port
        state.startedAt = Date.now()
        return resolve({ server: s, port: state.apiPort })
      }
      s.once('listening', () => {
        state.apiServer = s
        state.apiPort = s.address().port
        state.startedAt = Date.now()
        resolve({ server: s, port: state.apiPort })
      })
      s.once('error', reject)
      setTimeout(() => reject(new Error('API 启动超时')), 15000)
    })
  })
}

function startUi (getApiPort, opts) {
  opts = opts || {}
  const ui = express()
  const webDir = opts.webDir || path.join(__dirname, '..', 'web')
  // 动态目标：重启接口后端口变化也能立即生效
  ui.use('/api', createProxyMiddleware({
    target: 'http://127.0.0.1:1',
    router: function () { return 'http://127.0.0.1:' + getApiPort() },
    changeOrigin: true,
    pathRewrite: { '^/api': '' },
    proxyTimeout: 30000,
  }))
  ui.get('/xy-media', serveMedia)
  ui.use(express.static(webDir, { maxAge: 0 }))
  ui.get('*', (req, res) => res.sendFile(path.join(webDir, 'index.html')))
  // 固定 UI 端口：localStorage 按 origin（含端口）隔离，端口固定后登录态 / 主题 / 队列才能跨启动保留。
  // 若端口被占用，依次尝试后续端口，最后回退系统随机端口（此时登录态仍由主进程状态文件兜底恢复）。
  const preferred = Number(opts.port || process.env.XY_UI_PORT || 39123)
  return new Promise((resolve, reject) => {
    let attempt = 0
    function listen(port) {
      const server = ui.listen(port, '127.0.0.1')
      server.once('listening', () => {
        state.uiServer = server
        state.uiPort = server.address().port
        resolve({ server: server, port: state.uiPort })
      })
      server.once('error', (err) => {
        attempt += 1
        if (err && err.code === 'EADDRINUSE' && attempt <= 20) {
          listen(preferred + attempt)
          return
        }
        if (attempt <= 21) {
          listen(0)
          return
        }
        reject(err)
      })
    }
    listen(preferred)
  })
}

async function boot (opts) {
  registerMediaIpc()
  const api = await startApi(opts)
  const ui = await startUi(() => state.apiPort, opts)
  return Object.assign(status(), { apiServer: api.server, uiServer: ui.server })
}

async function restartApi (opts) {
  if (state.apiServer) {
    try { state.apiServer.close() } catch (e) {}
    state.apiServer = null
  }
  await startApi(opts)
  return status()
}

function closeAll () {
  try { state.uiServer && state.uiServer.close() } catch (e) {}
  try { state.apiServer && state.apiServer.close() } catch (e) {}
  state.uiServer = null
  state.apiServer = null
}

module.exports = {
  boot, restartApi, status, closeAll, startApi, startUi,
  readMediaCfg, saveMediaCfg, scanAudio, downloadDir, mediaAllowed, mediaCacheDir, cacheCover,
  readLyricTags, findSidecarCover, sidecarPath
}
