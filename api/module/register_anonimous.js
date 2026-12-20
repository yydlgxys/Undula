// 获取游客cookie

const CryptoJS = require('crypto-js')
const path = require('path')
const fs = require('fs')
const os = require('os')
const ID_XOR_KEY_1 = '3go8&$8*3*3h0k(2)2'
const logger = require('../util/logger.js')

const createOption = require('../util/option.js')
const { generateDeviceId } = require('../util/index')

// 游客 cookie 本地缓存：网易云对匿名注册有频率限制，
// 成功一次后缓存起来，后续启动直接复用，避免重复注册被限流。
const GUEST_CACHE = path.join(os.tmpdir(), 'undula-guest-cookie.json')
const GUEST_TTL = 12 * 60 * 60 * 1000

function readGuestCache() {
  try {
    const raw = fs.readFileSync(GUEST_CACHE, 'utf-8')
    const obj = JSON.parse(raw)
    if (obj && obj.cookie && Date.now() - obj.time < GUEST_TTL) return obj
  } catch (e) {}
  return null
}

function writeGuestCache(cookie) {
  try {
    fs.writeFileSync(
      GUEST_CACHE,
      JSON.stringify({
        cookie,
        userId: global.anonimousUserId || 0,
        time: Date.now(),
      }),
      'utf-8',
    )
  } catch (e) {}
}

// Set-Cookie 属性名，清洗时丢弃
const COOKIE_ATTRS = /^(max-age|expires|path|domain|samesite|secure|httponly|version)$/i

// 从 Set-Cookie 数组提取 name=value（去掉 Max-Age/Expires/Path 等属性）
function cleanCookieList(list) {
  const out = []
  const seen = {}
  for (const raw of list || []) {
    const first = String(raw || '').split(';')[0].trim()
    if (!first) continue
    const eq = first.indexOf('=')
    if (eq <= 0) continue
    const name = first.slice(0, eq).trim()
    if (!name || seen[name]) continue
    seen[name] = true
    out.push(first)
  }
  return out
}

// 兼容旧版缓存（历史缓存里可能混入了 Max-Age/Expires 等属性，读取时清洗）
function cleanCookieString(str) {
  const out = []
  const seen = {}
  for (const part of String(str || '').split(';')) {
    const first = part.trim()
    if (!first) continue
    const eq = first.indexOf('=')
    if (eq <= 0) continue
    const name = first.slice(0, eq).trim()
    if (!name || COOKIE_ATTRS.test(name) || seen[name]) continue
    seen[name] = true
    out.push(first)
  }
  return out.join('; ')
}

// function getRandomFromList(list) {
//   return list[Math.floor(Math.random() * list.length)]
// }
function cloudmusic_dll_encode_id(some_id) {
  let xoredString = ''
  for (let i = 0; i < some_id.length; i++) {
    const charCode =
      some_id.charCodeAt(i) ^ ID_XOR_KEY_1.charCodeAt(i % ID_XOR_KEY_1.length)
    xoredString += String.fromCharCode(charCode)
  }
  const wordArray = CryptoJS.enc.Utf8.parse(xoredString)
  const digest = CryptoJS.MD5(wordArray)
  return CryptoJS.enc.Base64.stringify(digest)
}

module.exports = async (query, request) => {
  const deviceId = generateDeviceId()
  logger.info(`Successfully registered anonimous token, deviceId: ${deviceId}`)
  global.deviceId = deviceId
  const encodedId = CryptoJS.enc.Base64.stringify(
    CryptoJS.enc.Utf8.parse(
      `${deviceId} ${cloudmusic_dll_encode_id(deviceId)}`,
    ),
  )
  const data = {
    username: encodedId,
  }
  let result = await request(
    `/api/register/anonimous`,
    data,
    createOption(query, 'xeapi'),
  )
  if (result.body.code === 200) {
    const cookieList = cleanCookieList(result.cookie)
    const cookieStr = cookieList.join('; ')
    result = {
      status: 200,
      body: {
        ...result.body,
        cookie: cookieStr,
      },
      cookie: result.cookie,
    }
    writeGuestCache(cookieStr)
  } else {
    // 注册被限流时，退回最近一次成功的游客 cookie
    const cached = readGuestCache()
    if (cached) {
      logger.warn('register_anonimous 被限流，回读本地游客 Cookie 缓存')
      const cachedCookie = cleanCookieString(cached.cookie)
      return {
        status: 200,
        body: {
          code: 200,
          userId: cached.userId || 0,
          cookie: cachedCookie,
          cached: true,
        },
      }
    }
  }
  return result
}
