const QRCode = require('qrcode')
const {
  generateChainId,
  getCookieHeader,
  hasCookie,
  cookieObjToString,
} = require('../util/index')

function normalizeCookie(cookie) {
  if (!cookie) return ''
  if (typeof cookie === 'string') return cookie
  try {
    return cookieObjToString(cookie)
  } catch (e) {
    return ''
  }
}

module.exports = (query) => {
  return new Promise(async (resolve) => {
    const platform = query.platform || 'pc'
    const headerCookie = getCookieHeader(query.headers)
    const rawCookie = hasCookie(query.cookie)
      ? query.cookie
      : hasCookie(headerCookie)
        ? headerCookie
        : ''
    const cookie = normalizeCookie(rawCookie)

    // 二维码内容：type=3 的 PC 登录链接；platform=web 时附加 chainId 供网页端识别
    let url = 'https://music.163.com/login?codekey=' + encodeURIComponent(query.key)
    if (platform === 'web') {
      const chainId = generateChainId(cookie)
      url += '&chainId=' + encodeURIComponent(chainId)
    }
    let qrimg = ''
    if (query.qrimg) {
      try {
        qrimg = await QRCode.toDataURL(url, { margin: 1, width: 420 })
      } catch (e) {
        qrimg = ''
      }
    }
    return resolve({
      code: 200,
      status: 200,
      body: {
        code: 200,
        data: {
          qrurl: url,
          qrimg,
          platform,
          timestamp: Date.now(),
        },
      },
    })
  })
}
