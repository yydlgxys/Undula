# 增强版 API 迁移说明（api/ → @neteasecloudmusicapienhanced/api 4.42.0）

> 更新日期：2026-12-06
> 迁移人：api-migrator（task-1）
> 旧文档 `docs/API-修改说明.md` 记录的是 NeteaseCloudMusicApi **4.30.0** 时期的改造；`api/` 现已是增强版 4.42.0，**以本文为准**。

---

## 1. 迁移结论（TL;DR）

| 项目 | 结果 |
|---|---|
| `api/` 版本 | `@neteasecloudmusicapienhanced/api` **4.42.0**（包名/版本来自增强版源码 `package.json`） |
| 路由数量 | 模块文件 **459** 个（旧版 366 个），**旧版路由全部保留**，无删除 |
| 依赖 | Express **5.3.0**（旧 4.x）等；`api/node_modules` 已用 npm 重装为新依赖树 |
| `electron/services.js` | **未修改**，`require('../api/server.js')` 的 `serveNcmApi({host, port, checkVersion})` 签名兼容 |
| Electron 版本 | **保持 ^33.4.11 不变**（其内置 Node 20.18.3 可跑通增强版，无需升到 ^39） |
| 旧版补丁 | 5 组全部重打（增强版均未内置），并新增 3 处兼容修复 |
| 核心接口实测 | `/inner/version`=4.42.0、`/search`、`/song/url/v1`、`/login/qr/key` 全部通过（见 §5） |

---

## 2. 替换方式

### 2.1 源码来源

`api-enhanced-main/api-enhanced-main`（已合并进 `api/`）
（对应 npm 包 `@neteasecloudmusicapienhanced/api@4.42.0`）

### 2.2 覆盖方式

1. 备份旧 `api/`（不含 node_modules）：`%TEMP%\undula-oldapi-backup`；
2. 删除 `api/` 下旧源码（保留 `node_modules` 目录本身）；
3. 用 robocopy 将增强版源码整体覆盖到 `api/`；
4. **依赖不兼容**（旧 node_modules 是 Express 4 等，增强版要求 Express 5 及 7 个新依赖），
   因此不保留旧依赖，直接重装：

```powershell
# 项目根执行（脚本会自动定位 npm，见 scripts/setup-api.mjs）
node scripts/setup-api.mjs

# 等价手动命令
cd api
npm install --omit=dev --ignore-scripts --no-audit --no-fund
```

- `--ignore-scripts` 是必须的：增强版 `package.json` 带 `prepare: husky install`，
  在 `--omit=dev` 下 husky 未安装会导致 `npm install` 失败。
- `scripts/setup-api.mjs` 已同步升级：会检测 `api/node_modules/express` 大版本与
  `package.json` 要求是否一致，不一致时自动清空 `api/node_modules` 再重装；
  同时绕过 PowerShell 执行策略拦截的 `npm.ps1`（优先用 node 同目录的 `npm-cli.js`）。

实测：

```text
[setup-api] API: @neteasecloudmusicapienhanced/api 4.42.0
[setup-api] C:\Program Files\nodejs\node.exe C:\Program Files\nodejs\node_modules\npm\bin\npm-cli.js install --omit=dev --ignore-scripts --no-audit --no-fund
up to date in 746ms
```

### 2.3 未拷贝进 api/ 的开发文件（不影响运行）

`node_modules`、`.codegraph`、`.github`、`examples`、`module_example`、`test`、
`scripts/`（增强版自己的构建脚本）、`pnpm-lock.yaml`、`pnpm-workspace.yaml`、
`tsconfig.json`、`eslint.config.js`、`.prettierrc`、`.editorconfig`、各类 `.gitignore/.npmignore`、
`Dockerfile`、`vercel.json`、`scf_bootstrap`、`AGENTS.md`、`main.test.js`、`server.test.js`。
（这些都是开发/仓库元数据；运行必需文件与 `data/`、`module/`、`plugins/`、`public/`、`util/` 全部保留。
npm 安装后额外生成 `api/package-lock.json`。）

---

## 3. 重新应用的旧版补丁（逐条比对结果）

> 全部 5 组补丁在增强版里**均未内置**，已按 4.42.0 的代码结构重写应用。

### 3.1 `module/song_url.js` —— 320K 及以下优先兼容音源（Meting）

- 新增 `metingUrl(id)`：GET `https://api.qijieya.cn/meting/?server=netease&type=url&id=<id>`，
  `redirect: manual` 读 302 `Location`（兼容直接 200 返回 URL 文本）；失败静默返回空串。
- `br <= 320000` 时先并发取全部 id 的兼容音源，未命中的 id 再请求官方
  `/api/song/enhance/player/url`，最后**按原始 id 顺序**合并。
- 命中项标记 `source: 'meting'`、`level: 'exhigh'`（320K）/`'higher'`；官方字段保持不变。
- 环境变量：`METING_BASE`（默认 `https://api.qijieya.cn/meting/`）、`METING_TIMEOUT`（默认 6000ms）。
- 增强版原有的"按 id 排序"逻辑被合并进上述结果构造，行为保持一致。

### 3.2 `module/song_url_v1.js` —— standard / higher / exhigh 优先兼容音源

- 保留增强版全部能力：`unblock=true`（unblockmusic-utils 解灰）、`sky` 的 `immerseType`、
  `vivid` 的 Android Cookie 适配、`xeapi` 加密。
- 在官方请求之前插入：`standard/higher/exhigh` 三档先取 Meting，命中即返回等价结构
  （`br` 按档位映射 128K/192K/320K，`source: 'meting'`）；未命中回落官方
  `/api/song/enhance/player/url/v1`。
- `lossless / hires / jyeffect / vivid / sky / jymaster` 不经过 Meting，仍走官方。

### 3.3 `module/register_anonimous.js` —— 游客 Cookie 缓存（12h）

- 注册成功：Cookie 清洗后写入 `%TEMP%\undula-guest-cookie.json`（含 `time`，TTL 12 小时）。
- 注册失败（被网易云限流，返回非 200）：回读缓存返回 `{ code: 200, cookie, cached: true }`，
  保证播放器启动可用；删除该临时文件可强制重新注册。
- 本轮额外改进：写入/读取时都会把 `Max-Age / Expires / Path / Domain` 等
  Set-Cookie 属性剥掉（旧缓存里混入的脏 Cookie 也会在读取时清洗），
  返回给前端的 `body.cookie` 是干净的 `name=value; ...`。
- 保留增强版的 `xeapi` 加密与 `logger` 日志。

### 3.4 `util/qr-session.js` + `login_qr_key / login_qr_create / login_qr_check` —— 二维码登录修复

- 新增 `api/util/qr-session.js`：把 `/login/qr/key` 返回的 NMTID 设备指纹 Cookie 与
  `unikey` 关联（10 分钟 TTL，最多 300 条）；`/login/qr/check` 轮询时自动复用，
  与官方网页版"出码 → 轮询"同一 Cookie 上下文。
- `/login/qr/key`：返回 `unikey` 的同时把清洗后的出码 Cookie 一并返回并记入会话表。
- `/login/qr/create`：二维码链接固定为 `type=3` PC 登录，`platform=web` 时附加 `chainId`；
  `qrimg=true` 时生成 420px PNG DataURL；响应带 `platform` 与逐次更新的 `timestamp`。
- `/login/qr/check`：合并"显式传入 Cookie + 出码会话 Cookie"；803 时把 Set-Cookie 数组
  **清洗为 `name=value` 形式**放进 `body.cookie`（不再把 `Max-Age/Expires/Path` 拼进登录 Cookie）；
  800（过期）清理会话；风控 8821 / 502 / 网络异常**不再静默**，而是按业务码 `200` +
  `body.code` 返回（修复了增强版原实现 `catch` 分支引用未定义 `result` 的 ReferenceError）。
- `server.js` 的 `NO_CACHE` 让 `/login/*` 不被 2 分钟缓存，保证扫码状态实时更新。

### 3.5 `server.js` —— port:0 / 缓存策略 / 日志脱敏

1. **port 0 支持**：`options.port === 0 ? 0 : Number(...)`，Electron 可申请系统随机空闲端口；
   启动日志打印 `server.address().port` 的真实端口。
2. **缓存策略**：默认仍缓存 GET 2 分钟（上游行为，避免高频触发风控）；以下路径**不缓存**：
   登录/登出/注册/验证码/二维码轮询、`/inner`、用户会话与账号写操作、
   收藏/关注/订阅、歌单增删改、评论、私信、云盘、签到、云贝、会员、一起听、直播、
   电台、设置、`/dislike`、`/device`、`/relay`、`/sati` 等等（正则见 `server.js` 的 `NO_CACHE`）。
3. **日志脱敏**：`[INFO] Request Success` 与 `[ERROR]` 里的 URL 统一过 `safeUrl()`，
   `cookie / proxy / realIP / ua` 参数替换为 `***`，单行截断 300 字符。

---

## 4. 迁移新增的兼容修复（旧版没有、增强版在 Electron 下跑必需）

### 4.1 `%TEMP%\anonymous_token` ENOENT

增强版 `util/request.js` 在 **require 阶段**同步读取 `%TEMP%\anonymous_token`。
该文件原本由 `app.js / main.js` 创建，但 Electron 只 `require('api/server.js')`、不会执行 `app.js`，
在全新机器上会直接 `ENOENT` 导致 API 启动失败。

- `api/server.js`：在 require `./util/request` **之前**确保该文件存在（空文件即可）；
- `api/util/request.js`：读取失败时兜底创建空文件，不再抛错。

### 4.2 Electron 不执行 app.js → 启动时补齐增强版配置

增强版 `app.js` 会在启动时生成 `%TEMP%\xeapi_public_key`（以及游客 token），
注册游客、评论/点赞等走 `xeapi` 的 23 个模块依赖它。
Electron 不走 `app.js`，迁移前这些接口会报 `xeapi public key is missing`。

修复：`api/server.js` 的 `serveNcmApi()` 在监听前调用新增的 `initEnhancedConfig()`：

1. 先用本进程 `deviceId` 拉取并写入 `xeapi_public_key`（避免 deviceId 为空时上游不返回 sk）；
2. 再调用增强版 `generateConfig()`（补游客 token / 公钥刷新等）。

- 整体 try/catch + **超时保护**（`XY_API_CONFIG_TIMEOUT`，默认 12000ms），失败或超时**不阻塞** API 启动；
  实测本机启动耗时约 0.5~0.8s。
- 也支持 `serveNcmApi({ ..., skipEnhancedConfig: true })` 跳过（自测脚本可用）。

### 4.3 其它小修

- `require('dotenv').config({ quiet: true })`：去掉 dotenv 17 每次启动的推广提示。
- `generateConfig.js`：三处 `console.log(error)` 改为单行 `logger.warn(...)`，
  避免 neapi 配置解析失败时每次启动都刷一整段堆栈（见 §7）。

---

## 5. 实测记录

### 5.1 直接 node 起 server（随机端口）

```powershell
cd api
node -e "const {serveNcmApi}=require('./server.js'); serveNcmApi({host:'127.0.0.1',port:0,checkVersion:false})"
# → [INFO] Server started successfully @ http://127.0.0.1:58843（约 550~800ms）
```

### 5.2 Invoke-RestMethod 实测（node 起 server 后逐条请求）

```powershell
$base = 'http://127.0.0.1:45200'
Invoke-RestMethod "$base/inner/version"
Invoke-RestMethod "$base/search?keywords=$([uri]::EscapeDataString('周杰伦'))&limit=3"
Invoke-RestMethod "$base/song/url/v1?id=347230&level=exhigh"
Invoke-RestMethod "$base/login/qr/key"
Invoke-RestMethod "$base/login/qr/create?key=<unikey>&qrimg=true"
```

实测输出（2026-12-06）：

```text
=== GET /inner/version ===
{"code":200,"data":{"version":"4.42.0"}}

=== GET /search?keywords=周杰伦 (summary) ===
{"code":200,"songCount":3,"firstSong":"布拉格广场","firstArtist":"蔡依林"}

=== GET /song/url/v1?id=347230&level=exhigh ===
{"code":200,"id":347230,"br":320000,"level":"exhigh","source":"meting","urlPrefix":"https://m701.music.126.net/20261206144253/5"}

=== GET /login/qr/key ===
{"code":200,"unikey":"3383b0fe-a970-43c4-ad04-bf77a94972f8","cookieLen":0}

=== GET /login/qr/create?key=<unikey>&qrimg=true ===
{"code":200,"qrurl":"https://music.163.com/login?codekey=3383b0fe-a970-43c4-ad04-bf77a94972f8","qrimgLen":4650,"platform":"pc"}
```

结论：4 个必测接口全部符合要求；`/song/url/v1` 命中 Meting 兼容音源（`source: meting`，320K），
二维码 key / 二维码图 / 轮询全部可用。

### 5.3 补丁行为专项测试

```text
QR key:     {"code":200,"unikey":"e7d0feb3-...","cookie":"NMTID=00ObExF1COeIT_yBkZBnJJq1BIzMukAAAGiSf-Z4A"}   ← 出码 Cookie 已清洗并记录
QR create:  {"code":200,"qrurl":"https://music.163.com/login?codekey=...","qrimgLen":4622,"platform":"pc","hasTimestamp":true}
QR check:   {"status":200,"code":801,"message":"等待扫码"}                                                       ← 轮询实时、未被缓存
multi song/url: [{id:347230,source:meting,level:exhigh,br:320000},{id:33894312,source:meting,level:exhigh,br:320000}]  ← 多 id 按原顺序合并
lossless:   {"status":200,"code":200,"url":true,"level":"standard"}                                                ← lossless 不走 Meting，走官方
redaction log: "/inner/version?cookie=***&proxy=***"                                                               ← 日志脱敏生效（无明文 SECRET_TOKEN）
```

另外：`serveNcmApi({ port: 0 })` 实测随机端口（如 58843/50709/56955）正常，
`/song/url` 的 `br<=320000` 路径同样命中 `source: meting`。

### 5.4 Electron 33（内置 Node 20.18.3）兼容性实测

Electron 33.4.11 内置 Node **20.18.3**（增强版 `app.js` 有 Node>=22 检查，但 Electron 只 require `server.js`，
不经过该检查）。用 `ELECTRON_RUN_AS_NODE=1` 直接跑 Electron 的 Node：

```powershell
$env:ELECTRON_RUN_AS_NODE='1'
& .\node_modules\electron\dist\electron.exe -e "console.log(process.versions.node, process.versions.electron)"
# → 20.18.3 33.4.11
```

同一运行时下走 `electron/services.js` 的真实启动路径（`startApi` → `startUi` 反代）：

```text
API_PORT 65335
API_DIRECT {"code":200,"data":{"version":"4.42.0"}}
UI_PORT 39125
API_VIA_PROXY {"code":200,"data":{"version":"4.42.0"}}
UI_HTML_STATUS 200
```

以及 `electron/services.js` 的 API 调用方式（**未改动该文件**）：

```js
const { serveNcmApi } = require('../api/server.js')
serveNcmApi({ host: '127.0.0.1', port: Number(...), checkVersion: false })  // 签名/返回值不变：Promise<Express & {server}>
```

**结论：无需升级 Electron。** `package.json` 保持 `"electron": "^33.4.11"` 未动。
（若将来单独用 `node api/app.js` 启动，才需要 Node >= 22。）

### 5.5 项目自带 API 自测套件

```powershell
node scripts/run-selftests.mjs
```

```text
[PASS] selftest-discover.mjs   （25/25）
[PASS] selftest-library.mjs
[PASS] selftest-media.mjs
[PASS] selftest-social.mjs
[FAIL] selftest-account.mjs    （17 PASS / 1 FAIL）
```

唯一 FAIL 项：`/broadcast/channel/currentinfo?id=1069201` 返回 `code 400，广播电台已下架`。
用同一接口的其它在线电台验证：

```text
currentinfo id=1069201 status=200 code=400 hasData=false   ← 自测脚本硬编码的电台已下架（上游数据变化）
currentinfo id=172     status=200 code=200 hasData=true
currentinfo id=175     status=200 code=200 hasData=true
```

**属于上游电台数据变化，不是迁移回归。**

---

## 6. 对上层的影响

- `electron/services.js`、`electron/main.js`、`web/**` **未做任何修改**；
- `serveNcmApi` 的入参 `{ host, port, checkVersion }` 与返回 `Promise<Express & {server}>` 保持兼容，
  `port: 0` 语义保留（随机端口）；
- 增强版路由是旧版超集（366 → 459 个模块），网页端/接口中心/全功能运行台的既有调用不受影响；
- `api/package.json` 的 `engines.node` 变为 `>=22`（仅 `npm install` 时的提示，Electron 运行时不受影响）。

## 7. 已知限制与遗留风险

1. **neapi 配置初始化失败（上游变化）**：启动日志会有一条
   `[WARN] neapi 配置初始化失败（不影响主链路）：unexpected end of file`。
   增强版 `/api/gorilla/algorithm/record` 返回的 zstd 配置在本网络下解析失败，
   少数使用 `neapi` 加密的接口（如 `/register/neapikey`、`/decrypt` 相关）可能不可用；
   `eapi / weapi / xeapi` 主链路不受影响（实测所有页面接口正常）。
2. **游客注册被限流**：增强版注册走 `xeapi`，网易云对匿名注册限流较严。
   本机已由 12h 缓存兜底（日志 `register_anonimous 被限流，回读本地游客 Cookie 缓存`）。
   全新机器首次启动若恰逢限流且无缓存，游客登录可能失败一次，前端会回落到远程 API / 重试；稍后再试即可。
3. **兼容音源依赖第三方**：`api.qijieya.cn/meting` 不可用时自动回落官方接口，
   此时非 VIP 账号可能拿不到完整 320K（上游限制）。可用 `METING_BASE` 换源。
4. **二维码出码 Cookie 不一定存在**：上游有时不在 `/login/qrcode/unikey` 响应里带 NMTID；
   此时 `qr-session` 不记录 Cookie，轮询仍可工作（实测 801/803 流程正常）。
5. **未在本任务内跑完整 `npm start` GUI**：验证通过 `ELECTRON_RUN_AS_NODE` +
   `services.startApi/startUi` 的真实代码路径完成；GUI 启动由主智能体在集成阶段统一验证。
6. **打包**：`api/node_modules` 需要随包分发（根 `package.json` 的 `build.files` 已包含
   `api/**` 与 `api/node_modules/**`）。换机/清理后先执行 `npm run setup:api`。
7. **package-lock**：`api/package-lock.json` 由 npm 生成（增强版仓库原本用 pnpm-lock，未拷贝）。
   如需完全复现依赖，建议保留 `api/package-lock.json`。

## 8. 回滚 / 再升级

- 旧版源码备份：`%TEMP%\undula-oldapi-backup`（临时目录，可能被系统清理）；
  正式回滚建议重新拉取 `NeteaseCloudMusicApi@4.30.0` 并按旧 `docs/API-修改说明.md` 重打补丁。
- 再升级增强版：用新源码整体覆盖 `api/`（排除 node_modules 与开发文件），
  运行 `node scripts/setup-api.mjs`，然后按本文 §3 / §4 重新应用补丁
  （补丁点集中在：`module/song_url.js`、`module/song_url_v1.js`、`module/register_anonimous.js`、
  `module/login_qr_*.js`、`util/qr-session.js`、`util/request.js`、`server.js`、`generateConfig.js`）。
- 依赖检查：`api/node_modules/express` 大版本必须与 `api/package.json` 一致（当前 5.x）。
