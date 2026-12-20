/* Undula · 下载（主进程）
 * - Range 断点续传：.part 临时文件 + 续传 + 大小/格式校验
 * - 下载完成后用 tag-writer 写入封面 / 歌词标签（mp3 ID3v2；其它格式同名 sidecar）
 * - 下载中通过 xy:download-event 推送进度；busy 时拦截窗口关闭
 * - 渲染层通过 preload 暴露的 xyDownloads.send(action, payload) 调用（见文件末尾集成说明）
 */
const fs = require('node:fs')
const path = require('node:path')
const http = require('node:http')
const https = require('node:https')
const os = require('node:os')

const tagWriter = require('./tag-writer')

let electron = null
try { electron = require('electron') } catch (e) { electron = null }
let services = null
try { services = require('./services.js') } catch (e) { services = null }

const CHANNEL = 'xy:download'
const EVENT = 'xy:download-event'
const MAX_ACTIVE = 2
const RETRY_PER_URL = 3
const MAX_TASK_KEEP = 200
const PROGRESS_INTERVAL = 250
const MAX_COVER_BYTES = 8 * 1024 * 1024

const tasks = []
const taskMap = new Map()
let seq = 0
let activeCount = 0
let registered = false
let persistTimer = null
let allowQuitOnce = false

/* ---------- 路径 ---------- */
function userDataDir () {
  if (electron && electron.app) { try { return electron.app.getPath('userData') } catch (e) {} }
  return path.join(os.tmpdir(), 'undula-download-state')
}
function stateFile () { return path.join(userDataDir(), 'xy-downloads.json') }
function defaultDownloadDir () {
  if (services && services.downloadDir) { try { const d = services.downloadDir(); if (d) return d } catch (e) {} }
  if (electron && electron.app) { try { const d = electron.app.getPath('downloads'); if (d) return d } catch (e) {} }
  try { return path.join(os.homedir(), 'Downloads') } catch (e) { return path.join(os.tmpdir(), 'Downloads') }
}
function resolveTaskDir (dir) {
  const target = String(dir || '').trim() || defaultDownloadDir()
  try { fs.mkdirSync(target, { recursive: true }) } catch (e) {}
  return target
}
function ensureDir (dir) { try { fs.mkdirSync(dir, { recursive: true }) } catch (e) {} return dir }

/* ---------- 文本 / 文件名 ---------- */
function sanitizeName (name) {
  const s = String(name == null ? '' : name)
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
  return s.slice(0, 120) || 'undula-track'
}
const AUDIO_EXT = ['.mp3', '.flac', '.m4a', '.aac', '.ogg', '.opus', '.wav', '.ape', '.wma', '.aiff']
function extFromUrl (url, contentType) {
  let ext = ''
  try { ext = path.extname(new URL(String(url)).pathname).toLowerCase() } catch (e) { ext = '' }
  if (AUDIO_EXT.indexOf(ext) >= 0) return ext
  const ct = String(contentType || '').toLowerCase()
  if (/mpeg|mp3/.test(ct)) return '.mp3'
  if (/flac/.test(ct)) return '.flac'
  if (/mp4|m4a/.test(ct)) return '.m4a'
  if (/ogg|opus/.test(ct)) return '.ogg'
  if (/wav/.test(ct)) return '.wav'
  return '.mp3'
}
function kindByMagic (buf) {
  if (!buf || buf.length < 4) return ''
  if (buf.toString('ascii', 0, 3) === 'ID3') return '.mp3'
  if (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0) return '.mp3'
  if (buf.toString('ascii', 0, 4) === 'fLaC') return '.flac'
  if (buf.toString('ascii', 4, 8) === 'ftyp') return '.m4a'
  if (buf.toString('ascii', 0, 4) === 'OggS') return '.ogg'
  if (buf.toString('ascii', 0, 4) === 'RIFF') return '.wav'
  if (buf.toString('ascii', 0, 3) === 'MAC') return '.ape'
  if (buf.toString('ascii', 0, 4) === 'FORM') return '.aiff'
  if (buf[0] === 0x30 && buf[1] === 0x26) return '.wma'
  return ''
}
function replaceExt (file, ext) { return path.join(path.dirname(file), path.basename(file, path.extname(file)) + ext) }
function uniqueFile (dir, name, artist, ext) {
  ensureDir(dir)
  const base = sanitizeName(name + (artist ? ' - ' + artist : '')).slice(0, 120) || 'undula-track'
  let target = path.join(dir, base + ext)
  let i = 2
  while (fs.existsSync(target) || fs.existsSync(target + '.part')) {
    target = path.join(dir, base + ' (' + i + ')' + ext)
    i += 1
    if (i > 200) { target = path.join(dir, base + '-' + Date.now() + ext); break }
  }
  return target
}
function isHtmlHead (buf) {
  const s = String(buf || '').trim().toLowerCase()
  return s.indexOf('<!doctype') === 0 || s.indexOf('<html') === 0 || s.indexOf('<?xml') === 0
}
function maskUrl (url) {
  try {
    const u = new URL(String(url))
    return u.protocol + '//' + u.host + u.pathname
  } catch (e) { return String(url || '').slice(0, 80) }
}
function sleep (ms) { return new Promise((r) => setTimeout(r, ms)) }

/* ---------- 快照 / 通知 ---------- */
function snapshot (task) {
  if (!task) return null
  return {
    id: task.id, songId: task.songId || '', name: task.name, artist: task.artist || '', album: task.album || '',
    file: task.file || '', dir: task.dir || '', status: task.status, error: task.error || '',
    received: task.received || 0, total: task.total || 0,
    progress: task.total ? Math.min(1, (task.received || 0) / task.total) : 0,
    resumable: !!task.resumable, tagged: !!task.tagged, tagFormat: task.tagFormat || '',
    source: task.source || '', createdAt: task.createdAt || 0, updatedAt: task.updatedAt || 0
  }
}
function listSnapshot () { return tasks.map(snapshot) }
function windows () {
  if (!electron || !electron.BrowserWindow) return []
  try { return electron.BrowserWindow.getAllWindows().filter((w) => w && !w.isDestroyed()) } catch (e) { return [] }
}
function emit (type, task, extra) {
  const payload = Object.assign({ type: type, task: task ? snapshot(task) : null }, extra || {})
  windows().forEach((w) => { try { w.webContents.send(EVENT, payload) } catch (e) {} })
}
function emitTasks (type, task, extra) {
  emit(type, task, Object.assign({ tasks: listSnapshot(), busy: isBusy() }, extra || {}))
}
function isBusy () { return tasks.some((t) => t.status === 'downloading' || t.status === 'queued') }

/* ---------- 持久化（重启后仍能续传） ---------- */
function persistNow () {
  clearTimeout(persistTimer)
  persistTimer = null
  try {
    const data = tasks.slice(-MAX_TASK_KEEP).map((t) => {
      const s = snapshot(t)
      s.urls = t.urls
      s.lyric = '' // 歌词/封面可能较大，不落盘；重试时由页面重新附带或按 songId 现取
      s.translation = ''
      s.coverUrl = t.coverUrl || ''
      return s
    })
    fs.mkdirSync(path.dirname(stateFile()), { recursive: true })
    fs.writeFileSync(stateFile(), JSON.stringify({ version: 1, tasks: data }), 'utf8')
  } catch (e) {}
}
function schedulePersist () {
  if (persistTimer) return
  persistTimer = setTimeout(persistNow, 600)
}
function normalizeUrls (raw) {
  const out = []
  const push = (url, source) => {
    const u = String(url || '').trim()
    if (!u || u.indexOf('http') !== 0) return
    if (out.some((x) => x.url === u)) return
    out.push({ url: u, source: String(source || '') })
  }
  if (Array.isArray(raw.urls)) {
    raw.urls.forEach((item) => {
      if (typeof item === 'string') push(item, '')
      else if (item && item.url) push(item.url, item.source)
    })
  }
  if (raw.url) push(raw.url, raw.source)
  return out
}
function normalizeTask (saved) {
  if (!saved || !saved.id) return null
  const urls = normalizeUrls(saved)
  if (!urls.length) return null
  const dir = String(saved.dir || '') || defaultDownloadDir()
  const file = String(saved.file || '')
  if (!file) return null
  let received = Number(saved.received) || 0
  try { if (fs.existsSync(file + '.part')) received = fs.statSync(file + '.part').size } catch (e) {}
  return {
    id: String(saved.id), songId: String(saved.songId || ''), name: sanitizeName(saved.name), artist: String(saved.artist || ''),
    album: String(saved.album || ''), urls: urls, dir: dir, file: file, part: file + '.part',
    ext: String(saved.ext || path.extname(file) || '.mp3'), status: 'paused', error: '', received: received,
    total: Number(saved.total) || 0, resumable: true, tagged: !!saved.tagged, tagFormat: saved.tagFormat || '',
    coverUrl: saved.coverUrl || '', lyric: '', translation: '', source: saved.source || '',
    createdAt: Number(saved.createdAt) || Date.now(), updatedAt: Number(saved.updatedAt) || Date.now()
  }
}
function restorePersisted () {
  let raw = ''
  try { raw = fs.readFileSync(stateFile(), 'utf8') } catch (e) { return }
  let obj = null
  try { obj = JSON.parse(raw) } catch (e) { return }
  const list = (obj && Array.isArray(obj.tasks)) ? obj.tasks : []
  list.forEach((saved) => {
    const task = normalizeTask(saved)
    if (!task || taskMap.has(task.id)) return
    tasks.push(task)
    taskMap.set(task.id, task)
  })
}

/* ---------- 任务创建 ---------- */
function createTask (raw) {
  if (!raw) return null
  const urls = normalizeUrls(raw)
  if (!urls.length) return null
  const name = sanitizeName(raw.name || raw.title || '未命名曲目')
  const artist = String(raw.artist || '')
  const dir = resolveTaskDir(raw.dir)
  const ext = String(raw.ext || extFromUrl(urls[0].url))
  const file = uniqueFile(dir, name, artist, ext)
  return {
    id: 'dl-' + (++seq) + '-' + Date.now().toString(36),
    songId: raw.songId != null ? String(raw.songId) : '',
    name: name, artist: artist, album: String(raw.album || ''),
    urls: urls, dir: dir, ext: ext, file: file, part: file + '.part',
    status: 'queued', error: '', received: 0, total: Number(raw.total) || 0,
    coverUrl: String(raw.coverUrl || ''), coverBase64: String(raw.coverBase64 || ''),
    lyric: String(raw.lyric || ''), translation: String(raw.translation || ''),
    quality: String(raw.quality || ''), source: '', resumable: true, tagged: false,
    canceled: false, createdAt: Date.now(), updatedAt: Date.now()
  }
}
function addTasks (items) {
  const created = []
  ;(Array.isArray(items) ? items : [items]).forEach((raw) => {
    const task = createTask(raw)
    if (!task) return
    tasks.push(task)
    taskMap.set(task.id, task)
    created.push(task)
    emitTasks('queued', task)
  })
  if (created.length) { schedulePersist(); pump() }
  return created
}

/* ---------- HTTP 工具 ---------- */
function openStream (url, headers, redirects) {
  return new Promise((resolve, reject) => {
    let u
    try { u = new URL(String(url)) } catch (e) { reject(new Error('下载地址无效')); return }
    const lib = u.protocol === 'https:' ? https : http
    let req
    try {
      req = lib.get(u, { headers: headers }, (res) => {
        const code = res.statusCode || 0
        if (code >= 300 && code < 400 && res.headers.location && redirects > 0) {
          res.resume()
          openStream(new URL(res.headers.location, u).toString(), headers, redirects - 1).then(resolve, reject)
          return
        }
        resolve({ req: req, res: res })
      })
    } catch (e) { reject(e); return }
    try { req.setTimeout(45000, () => req.destroy(new Error('连接超时'))) } catch (e) {}
    req.on('error', reject)
  })
}
function readHeadBytes (file, len) {
  const fd = fs.openSync(file, 'r')
  try {
    const size = Math.min(len, fs.fstatSync(fd).size)
    const buf = Buffer.alloc(size)
    fs.readSync(fd, buf, 0, size, 0)
    return buf
  } finally { try { fs.closeSync(fd) } catch (e) {} }
}
function partSize (file) {
  try { return fs.statSync(file).size } catch (e) { return 0 }
}
function truncate (file) {
  try { fs.closeSync(fs.openSync(file, 'w')) } catch (e) {}
}
function parseContentRange (value) {
  const m = /bytes\s+(\d+)-(\d+)\/(\d+|\*)/i.exec(String(value || ''))
  return m ? { start: Number(m[1]), end: Number(m[2]), total: m[3] === '*' ? 0 : Number(m[3]) } : null
}
function fetchBuffer (url, maxBytes, redirects) {
  return new Promise((resolve, reject) => {
    openStream(url, { 'User-Agent': 'Undula/1.1', Accept: 'image/*,*/*' }, redirects == null ? 4 : redirects).then((opened) => {
      const res = opened.res
      if ((res.statusCode || 0) >= 400) { res.resume(); reject(new Error('HTTP ' + res.statusCode)); return }
      const chunks = []
      let size = 0
      res.on('data', (chunk) => {
        size += chunk.length
        if (size > (maxBytes || MAX_COVER_BYTES)) { try { opened.req.destroy() } catch (e) {} reject(new Error('文件过大')); return }
        chunks.push(chunk)
      })
      res.on('end', () => resolve({ buffer: Buffer.concat(chunks), contentType: res.headers['content-type'] || '' }))
      res.on('error', reject)
    }, reject)
  })
}
function httpGetJson (url, timeout) {
  return new Promise((resolve) => {
    let done = false
    const finish = (val) => { if (done) return; done = true; resolve(val) }
    let req
    try {
      req = http.get(url, { headers: { 'User-Agent': 'Undula/1.1', Accept: 'application/json' }, timeout: timeout || 8000 }, (res) => {
        if ((res.statusCode || 0) >= 400) { res.resume(); finish(null); return }
        const chunks = []
        res.on('data', (c) => chunks.push(c))
        res.on('end', () => { try { finish(JSON.parse(Buffer.concat(chunks).toString('utf8'))) } catch (e) { finish(null) } })
        res.on('error', () => finish(null))
      })
    } catch (e) { finish(null); return }
    req.on('error', () => finish(null))
    req.on('timeout', () => { try { req.destroy() } catch (e) {} finish(null) })
  })
}

/* ---------- 断点续传核心 ---------- */
async function downloadFromUrl (task, url) {
  let start = partSize(task.part)
  if (start > 0 && task.total > 0 && start > task.total) { truncate(task.part); start = 0 }
  const baseHeaders = () => ({ 'User-Agent': 'Undula/1.1 (download)', Accept: '*/*' })
  const headers = baseHeaders()
  if (start > 0) headers.Range = 'bytes=' + start + '-'
  let opened = await openStream(url, headers, 5)
  let res = opened.res
  let code = res.statusCode || 0
  if (task.canceled) { try { opened.req.destroy() } catch (e) {} throw new Error('已取消') }
  if (code === 416) {
    // Range 越界：服务器认为已无剩余数据，清空 .part 重下
    truncate(task.part)
    start = 0
    opened = await openStream(url, baseHeaders(), 5)
    res = opened.res
    code = res.statusCode || 0
  } else if (code === 200 && start > 0) {
    // 服务器不支持 Range：只能从头下载
    truncate(task.part)
    start = 0
  }
  if (code >= 400) { res.resume(); throw new Error('HTTP ' + code) }
  if (code !== 200 && code !== 206) { res.resume(); throw new Error('HTTP ' + code) }
  task._req = opened.req
  const cr = parseContentRange(res.headers['content-range'])
  const len = Number(res.headers['content-length'] || 0)
  const total = cr && cr.total ? cr.total : (len > 0 ? start + len : 0)
  if (cr && cr.start !== start) {
    truncate(task.part)
    res.resume()
    throw new Error('Range 响应不匹配，正在重新下载')
  }
  task.total = Math.max(total, start)
  task.received = start
  task.format = extFromUrl(url, res.headers['content-type'])
  emit('progress', task)

  return new Promise((resolve, reject) => {
    let settled = false
    let bytes = start
    let lastEmit = 0
    const out = fs.createWriteStream(task.part, { flags: start > 0 ? 'a' : 'w' })
    const fail = (err) => {
      if (settled) return
      settled = true
      try { opened.req.destroy() } catch (e) {}
      try { out.destroy() } catch (e) {}
      reject(err || new Error('下载中断'))
    }
    const done = () => {
      if (settled) return
      settled = true
      const size = partSize(task.part)
      if (task.total && size !== task.total) {
        reject(new Error('下载不完整（' + size + '/' + task.total + '），已保留断点'))
        return
      }
      resolve({ total: task.total, size: size })
    }
    res.on('data', (chunk) => {
      if (task.canceled) { fail(new Error('已取消')); return }
      bytes += chunk.length
      task.received = bytes
      const now = Date.now()
      if (now - lastEmit > PROGRESS_INTERVAL) { lastEmit = now; task.updatedAt = now; emit('progress', task) }
    })
    res.on('error', (err) => fail(err))
    res.on('aborted', () => fail(new Error('连接中断，已保留断点')))
    out.on('error', (err) => fail(err))
    out.on('finish', done)
    res.pipe(out)
  })
}
async function attemptDownload (task) {
  let lastErr = null
  for (let ci = 0; ci < task.urls.length; ci++) {
    const candidate = task.urls[ci]
    for (let attempt = 0; attempt < RETRY_PER_URL; attempt++) {
      if (task.canceled) throw new Error('已取消')
      try {
        const r = await downloadFromUrl(task, candidate.url)
        task.source = candidate.source || ''
        task.received = r.size
        task.total = r.total || task.total
        task.updatedAt = Date.now()
        emit('progress', task)
        return
      } catch (err) {
        if (task.canceled) throw err
        lastErr = err
        task.error = String(err && err.message ? err.message : err)
        emit('retry', task)
        await sleep(500 * (attempt + 1))
      }
    }
  }
  throw lastErr || new Error('下载失败')
}

/* ---------- 标签 / 收尾 ---------- */
async function fetchLyricsBySongId (task) {
  if (!task.songId || !services || !services.status) return { lyric: '', translation: '' }
  let port = 0
  try { port = services.status().apiPort } catch (e) { port = 0 }
  if (!port) return { lyric: '', translation: '' }
  const base = 'http://127.0.0.1:' + port
  const [a, b] = await Promise.all([
    httpGetJson(base + '/lyric?id=' + encodeURIComponent(task.songId) + '&timestamp=' + Date.now()),
    httpGetJson(base + '/lyric/new?id=' + encodeURIComponent(task.songId) + '&timestamp=' + Date.now())
  ])
  const pick = (body, key) => (body && body[key] && body[key].lyric) || ''
  const lyric = pick(a, 'lrc') || pick(b, 'lrc') || ''
  const translation = pick(a, 'tlyric') || pick(b, 'tlyric') || ''
  return { lyric: lyric, translation: translation }
}
async function buildTagMeta (task) {
  let coverBuffer = null
  try {
    if (task.coverBase64) {
      const raw = String(task.coverBase64).replace(/^data:[^;]+;base64,/, '')
      coverBuffer = Buffer.from(raw, 'base64')
    } else if (task.coverUrl) {
      const got = await fetchBuffer(task.coverUrl, MAX_COVER_BYTES)
      coverBuffer = got && got.buffer
    }
  } catch (e) { coverBuffer = null }
  let lyric = task.lyric || ''
  let translation = task.translation || ''
  if (!lyric) {
    try {
      const got = await fetchLyricsBySongId(task)
      lyric = got.lyric || lyric
      translation = got.translation || translation
    } catch (e) {}
  }
  const coverMime = coverBuffer && tagWriter.coverMimeFromBuffer(coverBuffer) || ''
  return {
    title: task.name, artist: task.artist, album: task.album,
    lyrics: lyric, translation: translation,
    coverBuffer: coverBuffer, coverMime: coverMime
  }
}
async function finalize (task) {
  const size = partSize(task.part)
  if (!size) throw new Error('下载文件为空')
  if (task.total && size !== task.total) throw new Error('文件大小校验失败（' + size + '/' + task.total + '）')
  const head = readHeadBytes(task.part, 16)
  if (isHtmlHead(head)) throw new Error('下载内容不是音频（可能是错误页），请稍后重试')
  const kind = kindByMagic(head)
  if (!kind) throw new Error('文件校验失败：无法识别音频格式')
  if (kind !== task.ext) task.ext = kind
  let target = task.file
  if (path.extname(target).toLowerCase() !== task.ext) target = replaceExt(target, task.ext)
  if (fs.existsSync(target)) target = uniqueFile(task.dir, task.name, task.artist, task.ext)
  try { fs.renameSync(task.part, target) } catch (err) { throw new Error('保存文件失败：' + (err && err.message ? err.message : err)) }
  task.file = target
  task.received = size
  if (task.total === 0) task.total = size
  try {
    const meta = await buildTagMeta(task)
    const r = await tagWriter.writeTags(target, meta)
    task.tagged = !!(r && r.ok)
    task.tagFormat = (r && r.format) || ''
  } catch (err) {
    task.tagError = String(err && err.message ? err.message : err)
  }
}

/* ---------- 任务执行 ---------- */
function pump () {
  if (activeCount >= MAX_ACTIVE) return
  const nextTask = tasks.find((t) => t.status === 'queued')
  if (!nextTask) return
  nextTask.status = 'downloading'
  nextTask.canceled = false
  nextTask.error = ''
  nextTask.updatedAt = Date.now()
  activeCount += 1
  emitTasks('start', nextTask)
  runTask(nextTask).catch(() => {}).finally(() => { activeCount -= 1; pump() })
}
async function runTask (task) {
  try {
    await attemptDownload(task)
    await finalize(task)
    task.status = 'done'
    task.error = ''
    task.resumable = false
    task.updatedAt = Date.now()
    emitTasks('done', task)
    try { if (electron && electron.Notification && electron.Notification.isSupported()) new electron.Notification({ title: '下载完成', body: task.name }).show() } catch (e) {}
  } catch (err) {
    task.updatedAt = Date.now()
    if (task.canceled) {
      task.status = 'paused'
      emitTasks('paused', task)
    } else {
      task.status = 'error'
      task.error = String(err && err.message ? err.message : err)
      task.resumable = true
      emitTasks('error', task)
    }
  }
  schedulePersist()
}

/* ---------- 操作 ---------- */
function cancelTask (id) {
  const task = taskMap.get(id)
  if (!task) return { ok: false, error: '任务不存在', tasks: listSnapshot() }
  if (task.status === 'done') return { ok: false, error: '任务已完成', tasks: listSnapshot() }
  task.canceled = true
  try { if (task._req) task._req.destroy() } catch (e) {}
  if (task.status === 'queued') {
    task.status = 'paused'
    emitTasks('paused', task)
  }
  schedulePersist()
  return { ok: true, tasks: listSnapshot() }
}
function resumeTask (ids) {
  const list = (Array.isArray(ids) ? ids : [ids]).map(String)
  let n = 0
  list.forEach((id) => {
    const task = taskMap.get(id)
    if (!task) return
    if (task.status !== 'paused' && task.status !== 'error') return
    task.status = 'queued'
    task.canceled = false
    task.error = ''
    task.updatedAt = Date.now()
    n += 1
    emitTasks('queued', task)
  })
  if (n) { schedulePersist(); pump() }
  return { ok: true, resumed: n, tasks: listSnapshot() }
}
function removeTasks (ids, deleteFiles) {
  const list = (Array.isArray(ids) ? ids : [ids]).map(String)
  const removed = []
  list.forEach((id) => {
    const task = taskMap.get(id)
    if (!task) return
    task.canceled = true
    try { if (task._req) task._req.destroy() } catch (e) {}
    if (deleteFiles) {
      [task.file, task.part, task.lrcFile].forEach((p) => { try { if (p && fs.existsSync(p)) fs.unlinkSync(p) } catch (e) {} })
      // 同名 sidecar（lrc / 封面）一起清掉，避免留下孤儿文件
      try {
        const dir = path.dirname(task.file || '')
        const base = path.basename(task.file || '', path.extname(task.file || ''))
        ;['.lrc', '.jpg', '.jpeg', '.png', '.webp'].forEach((ext) => {
          const p = path.join(dir, base + ext)
          try { if (fs.existsSync(p)) fs.unlinkSync(p) } catch (e) {}
        })
      } catch (e) {}
    }
    taskMap.delete(id)
    const idx = tasks.indexOf(task)
    if (idx >= 0) tasks.splice(idx, 1)
    removed.push(id)
  })
  if (removed.length) {
    schedulePersist()
    emitTasks('removed', null, { removed: removed })
  }
  return { ok: true, removed: removed, tasks: listSnapshot() }
}
function openTaskPath (target) {
  if (!target) return { ok: false, error: '文件不存在' }
  try {
    if (electron && electron.shell) {
      if (fs.existsSync(target) && !fs.statSync(target).isDirectory()) electron.shell.showItemInFolder(target)
      else electron.shell.openPath(target)
      return { ok: true }
    }
  } catch (e) { return { ok: false, error: String(e && e.message ? e.message : e) } }
  return { ok: false, error: '仅桌面版支持打开文件夹' }
}

async function handleAction (action, payload) {
  payload = payload || {}
  try {
    switch (action) {
      case 'list':
        return { ok: true, tasks: listSnapshot(), busy: isBusy(), active: activeCount }
      case 'busy':
        return { ok: true, busy: isBusy(), active: activeCount }
      case 'task': {
        const items = payload.tracks || (payload.url ? [payload] : (Array.isArray(payload) ? payload : []))
        const created = addTasks(items)
        return { ok: true, added: created.map(snapshot), tasks: listSnapshot(), busy: isBusy() }
      }
      case 'cancel':
        return cancelTask(String(payload.id || ''))
      case 'resume':
        return resumeTask(payload.ids || payload.id || [])
      case 'remove':
        return removeTasks(payload.ids || payload.id || [], payload.deleteFiles !== false)
      case 'open':
        return openTaskPath(String(payload.file || ''))
      case 'open-folder': {
        const first = tasks.filter((t) => t.file)[0]
        return openTaskPath(String(payload.dir || (first && first.dir) || defaultDownloadDir()))
      }
      case 'clear-done': {
        const ids = tasks.filter((t) => t.status === 'done').map((t) => t.id)
        return removeTasks(ids, payload.deleteFiles !== false)
      }
      case 'defaults':
        return { ok: true, dir: defaultDownloadDir(), busy: isBusy() }
      default:
        return { ok: false, error: '未知下载操作：' + action, tasks: listSnapshot() }
    }
  } catch (err) {
    return { ok: false, error: String(err && err.message ? err.message : err), tasks: listSnapshot() }
  }
}

/* ---------- 关窗保护：下载中禁止退出 ---------- */
function installWindowGuards () {
  if (!electron || !electron.app || !electron.BrowserWindow) return
  const guard = (win) => {
    if (!win || win.__undulaDownloadGuard) return
    win.__undulaDownloadGuard = true
    win.on('close', (event) => {
      if (allowQuitOnce || !isBusy()) return
      event.preventDefault()
      try {
        win.webContents.send(EVENT, { type: 'blocked-close', busy: true, tasks: listSnapshot() })
        if (win.isMinimized && win.isMinimized()) win.restore()
        win.focus()
      } catch (e) {}
    })
  }
  try { electron.app.on('browser-window-created', (e, win) => guard(win)) } catch (e) {}
  try { electron.BrowserWindow.getAllWindows().forEach(guard) } catch (e) {}
  try {
    electron.app.on('before-quit', (event) => {
      if (allowQuitOnce || !isBusy()) return
      event.preventDefault()
      emit('blocked-close', null, { busy: true, quit: true, tasks: listSnapshot() })
      // 5 秒内再次退出请求直接放行，避免用户被任务彻底卡住
      allowQuitOnce = true
      setTimeout(() => { allowQuitOnce = false }, 5000)
    })
  } catch (e) {}
}

/* ---------- 注册 ---------- */
function registerDownloadIpc (opts) {
  opts = opts || {}
  if (opts.electron) electron = opts.electron
  if (opts.services) services = opts.services
  if (registered) return true
  registered = true
  restorePersisted()
  installWindowGuards()
  if (electron && electron.ipcMain) {
    try {
      electron.ipcMain.handle(CHANNEL, (event, action, payload) => handleAction(String(action || ''), payload || {}))
    } catch (e) {}
  }
  schedulePersist()
  return true
}

module.exports = {
  registerDownloadIpc,
  isBusy,
  list: listSnapshot,
  handleAction,
  _internals: {
    sanitizeName,
    extFromUrl,
    kindByMagic,
    parseContentRange,
    uniqueFile,
    readHeadBytes,
    createTask,
    normalizeUrls,
    stateFile,
    defaultDownloadDir
  }
}
