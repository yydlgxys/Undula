const createOption = require('../util/option.js')
const qrSession = require('../util/qr-session.js')
const { cookieToJson } = require('../util/index.js')

module.exports = async (query, request) => {
  const data = {
    type: 3,
  }
  const result = await request(
    `/api/login/qrcode/unikey`,
    data,
    createOption(query),
  )
  const unikey = result.body && result.body.unikey
  const cookieList = qrSession.cleanCookieList(result.cookie || [])
  if (unikey && cookieList.length) {
    // 记下这次出码的 Cookie，轮询时复用（与官方网页版行为一致）
    qrSession.set(unikey, cookieToJson(cookieList.join('; ')))
  }
  return {
    status: 200,
    body: {
      data: Object.assign({}, result.body, {
        unikey,
        cookie: cookieList.join('; '),
      }),
      code: 200,
    },
    cookie: result.cookie,
  }
}
