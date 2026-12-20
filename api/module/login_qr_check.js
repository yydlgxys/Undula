const createOption = require('../util/option.js')
const qrSession = require('../util/qr-session.js')
const { cookieToJson } = require('../util/index.js')

// 二维码登录轮询：800 过期 / 801 等待扫码 / 802 已扫码待确认 / 803 授权成功（返回 Cookie）
// 为兼容网易云风控，扫码后如返回 502，可带 noCookie=true 参数重试（官方文档建议）。
module.exports = async (query, request) => {
  const key = query.key
  const data = {
    key,
    type: 3,
  }

  // 合并 Cookie：优先请求里显式传入的，其次复用出码时保存的会话 Cookie
  let explicit = {}
  if (typeof query.cookie === 'string') explicit = cookieToJson(query.cookie)
  else if (query.cookie && typeof query.cookie === 'object') explicit = query.cookie
  const stored = qrSession.get(key) || {}
  const cookie = Object.assign({}, stored, explicit)

  const option = Object.assign(createOption(query), {
    cookie,
  })

  try {
    const result = await request(
      `/api/login/qrcode/client/login`,
      data,
      option,
    )
    const rawCookie = Array.isArray(result.cookie) ? result.cookie : []
    const cookieList = qrSession.cleanCookieList(rawCookie)
    const body = Object.assign({}, result.body)
    // 803 时把 MUSIC_U 等登录凭证以干净的 name=value 形式返回
    if (cookieList.length) body.cookie = cookieList.join('; ')
    if (body.code === 800) qrSession.del(key)
    return {
      status: 200,
      body,
      cookie: rawCookie,
    }
  } catch (error) {
    // 风控 / 502 / 8821 等异常也按业务码返回，前端据此给出提示，不再静默失败
    const errBody =
      error && error.body && typeof error.body === 'object'
        ? error.body
        : {
            code: (error && error.status) || 502,
            message:
              (error && error.body && error.body.msg) || '扫码状态查询失败',
          }
    return {
      status: 200,
      body: Object.assign({}, errBody, { cookie: '' }),
      cookie: [],
    }
  }
}
