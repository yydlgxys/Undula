// 歌曲链接
// 本地增强：320K 及以下音质优先从兼容音源（Meting）取地址，取不到时回落到网易云官方接口。
const createOption = require('../util/option.js')

const METING_BASE = process.env.METING_BASE || 'https://api.qijieya.cn/meting/'
const METING_TIMEOUT = Number(process.env.METING_TIMEOUT || 6000)

function isRedirect(status) {
  return status >= 300 && status < 400
}

// 请求 Meting 的 url 接口：可用曲目会 302 到音频地址
async function metingUrl(id) {
  const url =
    METING_BASE + '?server=netease&type=url&id=' + encodeURIComponent(id)
  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(METING_TIMEOUT),
    })
    if (isRedirect(res.status)) {
      const loc = res.headers.get('location')
      if (loc && /^https?:\/\//i.test(loc)) return loc
    }
    // 少数情况下直接 200 返回音频地址文本
    if (res.status === 200) {
      const text = (await res.text()).trim()
      if (/^https?:\/\//i.test(text)) return text
    }
  } catch (e) {
    // 兼容音源不可用时静默回落
  }
  return ''
}

module.exports = async (query, request) => {
  const ids = String(query.id).split(',')
  const br = parseInt(query.br || 999000)
  // 仅对 320K 及以下音质启用兼容音源主获取
  const useMeting = br <= 320000

  const meting = {}
  if (useMeting) {
    await Promise.all(
      ids.map(async (id) => {
        meting[id] = await metingUrl(id)
      }),
    )
  }

  const missIds = ids.filter((id) => !meting[id])
  const remote = {}
  if (missIds.length) {
    const res = await request(
      `/api/song/enhance/player/url`,
      {
        ids: JSON.stringify(missIds),
        br,
      },
      createOption(query),
    )
    ;(res.body.data || []).forEach((item) => {
      remote[item.id] = item
    })
  }

  // 按原始 id 顺序合并：兼容音源命中优先，其余用官方结果
  const result = ids.map((id) => {
    if (meting[id]) {
      return {
        id: Number(id),
        url: meting[id],
        br: Math.min(br, 320000),
        size: 0,
        md5: '',
        code: 200,
        type: 'mp3',
        level: br >= 320000 ? 'exhigh' : 'higher',
        encodeType: 'mp3',
        time: 0,
        fee: 0,
        payed: 0,
        flag: 0,
        source: 'meting',
      }
    }
    return (
      remote[id] || {
        id: Number(id),
        url: null,
        br: 0,
        size: 0,
        md5: '',
        code: 404,
        type: null,
        level: null,
        encodeType: null,
        time: 0,
        fee: 0,
        payed: 0,
        flag: 0,
      }
    )
  })

  return {
    status: 200,
    body: {
      code: 200,
      data: result,
    },
  }
}
