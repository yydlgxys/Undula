/* Undula · 音频标签写入（下载完成后写入封面 / 歌词）
 * 仅用 Node 内置模块，不依赖第三方库；主进程与单测都可以直接 require。
 * mp3：重写 ID3v2.3 头，写入 TIT2 / TPE1 / TALB / USLT / APIC。
 * 其它格式：写同名 .lrc 歌词与同名图片 sidecar（播放器/系统播放器都能读到）。 */
const fs = require('node:fs')
const path = require('node:path')

const MP3_EXT = ['.mp3', '.mp2', '.mpga']
const EXT_MIME = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp'
}
const MIME_EXT = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/bmp': '.bmp'
}

/* ---------- 基础编码 ---------- */
function syncSafe (n) {
  n = Math.max(0, Number(n) || 0)
  return Buffer.from([(n >>> 21) & 0x7f, (n >>> 14) & 0x7f, (n >>> 7) & 0x7f, n & 0x7f])
}

function readSyncSafe (buf, offset) {
  if (!buf || buf.length < offset + 4) return 0
  return ((buf[offset] & 0x7f) << 21) | ((buf[offset + 1] & 0x7f) << 14) | ((buf[offset + 2] & 0x7f) << 7) | (buf[offset + 3] & 0x7f)
}

function uint32be (n) {
  const b = Buffer.alloc(4)
  b.writeUInt32BE((Number(n) || 0) >>> 0, 0)
  return b
}

function utf16Body (text) {
  // ID3v2 文本编码 1 = UTF-16 带 BOM（LE），中文兼容性最好
  return Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(String(text == null ? '' : text), 'utf16le')])
}

function frame (id, body) {
  if (!body) return null
  return Buffer.concat([Buffer.from(String(id).slice(0, 4), 'ascii'), uint32be(body.length), Buffer.from([0x00, 0x00]), body])
}

function textFrame (id, text) {
  if (text == null || String(text) === '') return null
  return frame(id, Buffer.concat([Buffer.from([0x01]), utf16Body(text)]))
}

function usltFrame (lyrics, desc) {
  if (lyrics == null || String(lyrics) === '') return null
  // 结构：[编码=1][语言 3 字节][描述 BOM+文本+NUL NUL][歌词 BOM+文本]
  const head = Buffer.concat([
    Buffer.from([0x01]), // UTF-16
    Buffer.from('und', 'ascii'), // 语言
    utf16Body(desc || ''),
    Buffer.from([0x00, 0x00]), // 描述结束符（UTF-16 双字节）
    utf16Body(lyrics)
  ])
  return frame('USLT', head)
}

function apicFrame (coverBuffer, mime) {
  if (!coverBuffer || !coverBuffer.length) return null
  const type = String(mime || 'image/jpeg').toLowerCase()
  const head = Buffer.concat([
    Buffer.from([0x00]), // ISO-8859-1 描述
    Buffer.from(type, 'ascii'),
    Buffer.from([0x00]), // MIME 结束
    Buffer.from([0x03]), // 图片类型：封面
    Buffer.from([0x00]), // 空描述
    coverBuffer
  ])
  return frame('APIC', head)
}

/* ---------- ID3v2.3 组装 ---------- */
function buildId3v23 (meta) {
  if (!meta) return null
  const frames = []
  const t = textFrame('TIT2', meta.title)
  if (t) frames.push(t)
  const a = textFrame('TPE1', meta.artist)
  if (a) frames.push(a)
  const al = textFrame('TALB', meta.album)
  if (al) frames.push(al)
  const lyr = usltFrame(meta.lyrics, '')
  if (lyr) frames.push(lyr)
  if (meta.translation) {
    const tr = usltFrame(meta.translation, 'translation')
    if (tr) frames.push(tr)
  }
  const pic = apicFrame(meta.coverBuffer, meta.coverMime)
  if (pic) frames.push(pic)
  if (!frames.length) return null
  const body = Buffer.concat(frames)
  return Buffer.concat([Buffer.from('ID3', 'ascii'), Buffer.from([0x03, 0x00, 0x00]), syncSafe(body.length), body])
}

/* 读取已有 ID3v2 头长度，重写时跳过旧标签，避免叠加多个标签块 */
function id3v2Length (head) {
  if (!head || head.length < 10) return 0
  if (head.toString('ascii', 0, 3) !== 'ID3') return 0
  const size = readSyncSafe(head, 6)
  const flags = head[5]
  const footer = (flags & 0x10) ? 10 : 0
  return 10 + size + footer
}

function readHead (file, size) {
  const fd = fs.openSync(file, 'r')
  try {
    const len = Math.min(size || 10, fs.fstatSync(fd).size)
    const buf = Buffer.alloc(len)
    fs.readSync(fd, buf, 0, len, 0)
    return buf
  } finally {
    try { fs.closeSync(fd) } catch (e) {}
  }
}

/* 把新 ID3v2 头写到文件开头，保留原音频数据（原子替换，失败不改动原文件） */
function rewriteMp3WithTag (file, tagBuffer) {
  return new Promise((resolve, reject) => {
    const tmp = file + '.id3tmp'
    const head = readHead(file, 10)
    const skip = id3v2Length(head)
    let done = false
    function finish (err) {
      if (done) return
      done = true
      if (err) {
        try { fs.unlinkSync(tmp) } catch (e) {}
        reject(err)
        return
      }
      try {
        fs.renameSync(tmp, file)
        resolve({ ok: true, format: 'id3v2', skipped: skip })
      } catch (e) { reject(e) }
    }
    let out
    try { out = fs.createWriteStream(tmp) } catch (e) { finish(e); return }
    out.once('error', finish)
    out.once('finish', function () { out.close(function () { finish(null) }) })
    try { out.write(tagBuffer) } catch (e) { finish(e); return }
    const src = fs.createReadStream(file, { start: skip })
    src.once('error', finish)
    src.pipe(out)
  })
}

/* ---------- 非 mp3：同名 sidecar ---------- */
function sidecarBase (file) {
  const dir = path.dirname(file)
  const base = path.basename(file, path.extname(file))
  return { dir: dir, base: base }
}

function coverMimeFromBuffer (buf) {
  if (!buf || buf.length < 4) return ''
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg'
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png'
  if (buf.toString('ascii', 0, 4) === 'GIF8') return 'image/gif'
  if (buf.toString('ascii', 0, 4) === 'RIFF') return 'image/bmp'
  if (buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp'
  return 'image/jpeg'
}

function writeSidecars (file, meta) {
  const out = []
  const info = sidecarBase(file)
  if (meta && meta.lyrics) {
    let lrc = String(meta.lyrics)
    if (meta.translation && !/\[by:/i.test(lrc)) {
      // 翻译作为附加段落写入同一个 lrc，保持原文时间轴可读
      lrc += '\n' + String(meta.translation)
    }
    const lrcPath = path.join(info.dir, info.base + '.lrc')
    // 带 BOM 的 UTF-8：Windows 本地播放器识别中文更稳
    try { fs.writeFileSync(lrcPath, '\ufeff' + lrc, 'utf8'); out.push(lrcPath) } catch (e) {}
  }
  if (meta && meta.coverBuffer && meta.coverBuffer.length) {
    const mime = meta.coverMime || coverMimeFromBuffer(meta.coverBuffer)
    const ext = MIME_EXT[mime] || '.jpg'
    const coverPath = path.join(info.dir, info.base + ext)
    try { fs.writeFileSync(coverPath, meta.coverBuffer); out.push(coverPath) } catch (e) {}
  }
  return { ok: true, format: 'sidecar', files: out }
}

function isMp3 (file) {
  return MP3_EXT.indexOf(String(path.extname(file) || '').toLowerCase()) >= 0
}

/* 对外主入口：下载完成后调用。
 * meta: { title, artist, album, lyrics, translation, coverBuffer, coverMime }
 * 返回 { ok, format, files? }，失败抛错由调用方决定是否降级。 */
async function writeTags (file, meta) {
  meta = meta || {}
  if (!file || !fs.existsSync(file)) throw new Error('文件不存在：' + file)
  if (isMp3(file)) {
    const tag = buildId3v23(meta)
    if (!tag) return { ok: true, format: 'none', files: [] }
    const r = await rewriteMp3WithTag(file, tag)
    return { ok: true, format: 'id3v2', files: [], skipped: r.skipped, bytes: tag.length }
  }
  return writeSidecars(file, meta)
}

module.exports = {
  writeTags,
  buildId3v23,
  writeSidecars,
  coverMimeFromBuffer,
  id3v2Length,
  _internal: { syncSafe, readSyncSafe, uint32be, textFrame, usltFrame, apicFrame, frame, readHead, rewriteMp3WithTag }
}
