# NeteaseCloudMusicApi 4.30.0 改造说明

本目录中的 api 来自 npm 包 NeteaseCloudMusicApi@4.30.0。为保证播放器可用，除上游功能外做了以下改造。

## 1. module/song_url.js —— 320K 以下优先兼容音源

- 新增 metingUrl(id)：请求 https://api.qijieya.cn/meting/?server=netease&type=url&id=<id>，
  读取 302 的 Location 得到音频地址；失败返回空串（不抛错）。
- 当 br <= 320000 时，先并发获取全部 id 的兼容音源地址；
- 未取到的 id 再请求官方 /api/song/enhance/player/url；
- 按原始 id 顺序合并结果，兼容音源条目标记 source: meting、level: exhigh 或 higher；
- 官方接口返回的字段（md5 / size / type / fee 等）保持不变；
- 环境变量：METING_BASE（默认 https://api.qijieya.cn/meting/）、METING_TIMEOUT（默认 6000ms）。

## 2. module/song_url_v1.js —— 同上，适配 level 语义

- standard / higher / exhigh 三档优先兼容音源；
- lossless / hires / jyeffect / sky / jymaster 保持官方接口；
- 兼容音源命中时返回等价结构（br 按档位映射 128K / 192K / 320K）。

## 3. module/register_anonimous.js —— 游客 Cookie 缓存

- 注册成功后把 Cookie 写入 %TEMP%\undula-guest-cookie.json（含时间戳，TTL 12 小时）；
- 再次注册失败（被网易云限流返回 code 400）时，返回缓存中的 Cookie，保证播放器启动可用；
- 删除该临时文件可强制重新注册。

## 4. server.js —— 支持 port: 0

- 原实现 Number(options.port || process.env.PORT || '3000') 会把 0 当成假值退化成 3000；
- 改为 options.port === 0 ? 0 : ...，使 Electron 可以申请系统随机空闲端口，避免占用 3000。

## 5. 二维码登录修复（login_qr_key / login_qr_create / login_qr_check + util/qr-session.js）

问题：播放器扫码后一直停在「等待扫码」，无法完成登录（用户反馈怀疑时间戳/缓存）。

修复内容：

1. **时间戳必须逐次更新**：三个接口（/login/qr/key、/login/qr/create、/login/qr/check）
   前端每次调用都带全新的 timestamp，并且接口端对 /login/* 路由**禁用 2 分钟缓存**，
   任何调用方都不会拿到上一次的 key / 二维码 / 扫码状态。
2. **Cookie 上下文绑定**：新增 util/qr-session.js，把 /login/qr/key 返回的 NMTID 设备指纹
   Cookie 与 unikey 关联保存（10 分钟 TTL），/login/qr/check 轮询时自动带上，
   与官方网页版「出码 → 轮询」使用同一套 Cookie 的行为一致。
3. **Cookie 清洗**：check 命中 803 时，把 Set-Cookie 数组清洗为 name=value 形式再返回给播放器，
   不再把 Max-Age / Expires / Path 等属性拼进登录 Cookie（避免后续接口鉴权异常）。
4. **错误不再静默**：原实现在异常分支引用未定义的 result 会抛 ReferenceError，
   现改为把风控码（如 8821）、502、网络错误原样返回，前端可展示明确提示。
5. **业务状态码透传**：前端接口层对 800/801/802/803/8821 原样返回、不再当作 HTTP 错误抛出——
   这是「一直提示轮询失败，但手机端其实已完成授权」的根因（803 被 reject，播放器永远拿不到登录 Cookie）。
6. **noCookie 支持**：check 支持官方文档建议的 noCookie=true（扫码后返回 502 时使用），
   同时支持平台切换：platform=pc（type=3 桌面端）与 platform=web（附加 chainId），
   播放器扫码页可一键切换。

## 6. server.js —— 缓存策略调整

- 默认仍缓存 GET 2 分钟（上游行为，避免高频触发网易风控）；
- 但以下路由不缓存：登录 / 登出 / 注册 / 验证码 / 二维码轮询、用户会话（/user/account 等）、
  以及全部写操作类接口（收藏、关注、订阅、歌单增删改、私信、评论、云盘、签到、云贝、会员、一起听等）。
- 目的：登录后立刻生效、扫码状态实时更新、收藏/关注后列表立即刷新。

## 7. server.js —— 日志脱敏

- [OK] / [ERR] 日志里的 cookie、proxy、realIP、ua 参数替换为 ***，单行截断 300 字符，
  避免完整登录 Cookie 被打印到控制台/日志文件，也避免刷屏。

## 8. 新增 scripts/gen-feature-meta.mjs（不属于 api 目录）

- 从 api/public/docs/home.md + api/module 自动抽取 366 个接口的中文名、说明、
  必选/可选参数说明与分类，生成 web/js/feature-meta.js，供「功能大全 / 全功能运行台」使用。

## 未改动的部分

- 路由、参数、返回结构、CORS、静态资源、/docs 全部保持上游原样；
- 因此网页端、接口中心与全功能运行台都可以按官方文档直接调用；
- 升级上游版本时，只需重新应用以上改动（或直接用本目录覆盖）。
