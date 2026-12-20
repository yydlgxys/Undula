// 歌曲链接 - v1
// 此版本不再采用 br 作为音质区分的标准
// 而是采用 standard, exhigh, lossless, hires, jyeffect(高清臻音), vivid(臻音全景声), jymaster(超清母带), sky(沉浸环绕声) 进行音质判断
// 当unblock为true时, 会尝试使用unblockmusic-utils进行解锁, 同时音质设置不会生效, 但仍然为必须传入参数
// 当level为sky时, 可通过 immerseType 选择沉浸声类型, 支持 c512(新版c51类型)、ste2(新版环绕立体声类型)、aac2(新版aac类型)、c51(c51类型)、ste(环绕立体声类型)、aac(aac类型), 默认为 c51
// 本地增强：standard/higher/exhigh 三档优先从兼容音源（Meting）取地址，取不到时回落到网易云官方接口。

const logger = require('../util/logger.js')
const createOption = require('../util/option.js')
const { cookieToJson } = require('../util/index.js')

const METING_BASE = process.env.METING_BASE || 'https://api.qijieya.cn/meting/'
const METING_TIMEOUT = Number(process.env.METING_TIMEOUT || 6000)
const LOW_LEVELS = new Set(['standard', 'higher', 'exhigh'])
const LEVEL_BR = { standard: 128000, higher: 192000, exhigh: 320000 }

async function metingUrl(id) {
  const url =
    METING_BASE + '?server=netease&type=url&id=' + encodeURIComponent(id)
  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(METING_TIMEOUT),
    })
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location')
      if (loc && /^https?:\/\//i.test(loc)) return loc
    }
    if (res.status === 200) {
      const text = (await res.text()).trim()
      if (/^https?:\/\//i.test(text)) return text
    }
  } catch (e) {}
  return ''
}

module.exports = async (query, request) => {
  const {
    matchID,
  } = require('@neteasecloudmusicapienhanced/unblockmusic-utils')
  require('dotenv').config({ quiet: true })
  const level = query.level || 'exhigh'
  const data = {
    ids: '[' + query.id + ']',
    level: level,
    encodeType: 'flac',
  }
  const options = createOption(query, 'xeapi')
  if (query.unblock === 'true') {
    try {
      const result = await matchID(query.id, query.source)
      logger.info('Starting unblock(uses modules unblock):', query.id, result)
      const useProxy = process.env.ENABLE_PROXY || 'false'
      let proxyUrl = ''
      if (result.data.url && result.data.url.includes('kuwo')) {
        proxyUrl =
          useProxy === 'true' && process.env.PROXY_URL
            ? process.env.PROXY_URL + result.data.url
            : result.data.url
      }
      return {
        status: 200,
        body: {
          code: 200,
          msg: 'Warning: Customizing unblock sources is not supported on this endpoint. Please use `/song/url/match` instead.',
          data: [
            {
              id: Number(query.id),
              url: result.data.url,
              type: 'flac',
              level: level,
              freeTrialInfo: 'null',
              fee: 0,
              proxyUrl: proxyUrl || '',
            },
          ],
        },
        cookie: [],
      }
    } catch (e) {
      console.error('Error in unblocking music:', e)
    }
  }
  if (data.level == 'sky') {
    data.immerseType = query.immerseType || 'c51'
  }
  if (data.level == 'vivid') {
    data.encodeType = 'mp3'
    const cookie = options.cookie
    options.cookie = {
      ...(typeof cookie === 'string' ? cookieToJson(cookie) : cookie),
      os: 'android',
      appver: '9.5.61',
    }
  }

  // 320K 及以下（standard / higher / exhigh）优先兼容音源
  if (LOW_LEVELS.has(level)) {
    const meting = await metingUrl(query.id)
    if (meting) {
      return {
        status: 200,
        body: {
          code: 200,
          data: [
            {
              id: Number(query.id),
              url: meting,
              br: LEVEL_BR[level] || 320000,
              size: 0,
              md5: '',
              code: 200,
              type: 'mp3',
              level: level,
              encodeType: 'mp3',
              time: 0,
              fee: 0,
              payed: 0,
              flag: 0,
              source: 'meting',
            },
          ],
        },
      }
    }
  }

  return request(`/api/song/enhance/player/url/v1`, data, options)
}
