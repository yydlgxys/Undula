// 二维码登录会话：把 /login/qr/key 返回的 Cookie（NMTID/设备指纹）关联到 unikey，
// 供 /login/qr/check 轮询时复用，避免每次轮询都换一套 Cookie 上下文导致扫码状态不同步。
const TTL = 10 * 60 * 1000
const MAX = 300
const store = new Map()

function prune() {
  const now = Date.now()
  for (const [key, item] of store) {
    if (now - item.ts > TTL) store.delete(key)
  }
  while (store.size > MAX) {
    const first = store.keys().next()
    if (first.done) break
    store.delete(first.value)
  }
}

module.exports = {
  set(key, cookie) {
    if (!key) return
    prune()
    store.set(String(key), { cookie: cookie || {}, ts: Date.now() })
  },
  get(key) {
    if (!key) return null
    const item = store.get(String(key))
    if (!item) return null
    if (Date.now() - item.ts > TTL) {
      store.delete(String(key))
      return null
    }
    return item.cookie || null
  },
  del(key) {
    if (key) store.delete(String(key))
  },
  // 从 Set-Cookie 数组提取 name=value，去掉 Max-Age/Expires/Path/Domain 等属性
  cleanCookieList(list) {
    const out = []
    const seen = {}
    for (const raw of list || []) {
      const first = String(raw || '').split(';')[0].trim()
      if (!first) continue
      const eq = first.indexOf('=')
      if (eq <= 0) continue
      const name = first.slice(0, eq).trim()
      const value = first.slice(eq + 1).trim()
      if (!name || seen[name]) continue
      seen[name] = true
      out.push(name + '=' + value)
    }
    return out
  },
}
