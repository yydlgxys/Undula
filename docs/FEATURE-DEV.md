# Undula · 全功能扩展开发约定（给协作开发者 / 子代理）

本文件约定新增功能页面的实现方式。目标：把 NeteaseCloudMusicApi（api/module 下 366 个接口）
逐一接入播放器界面，而不是只停留在「接口中心」的原始 JSON。

## 一、只允许改动的文件

每名开发者**只新建自己负责的那一个文件**，不要修改以下共享文件（由主负责人统一集成）：

- web/index.html
- web/js/app.js
- web/js/views.js
- web/js/settings.js
- web/js/core.js / api.js / player.js / manage.js / favorites.js / history.js
- web/css/theme.css / layout.css

已经接入的脚本顺序（web/index.html）：

    js/endpoints.js -> core.js -> devtools.js -> api.js -> favorites.js -> history.js
    -> player.js -> manage.js -> views.js -> kit.js -> feature-meta.js
    -> feat-social.js -> feat-media.js -> feat-library.js -> feat-account.js
    -> feat-discover.js -> feature-runner.js -> settings.js -> app.js

## 二、页面注册约定

每个功能文件必须用「注册表」向主框架登记自己的页面（app.js 会据此生成路由，功能大全页会据此生成卡片）：

    window.XY_FEATURE_PAGES = window.XY_FEATURE_PAGES || [];
    window.XY_FEATURE_PAGES.push({
      path: '/dj/:id',        // 路由；可用 :name 占位，参数会以 q.name 传入视图
      view: 'dj-detail',      // window.Views 上的函数名
      title: '电台详情',       // 顶栏标题
      en: 'DJ RADIO',         // 功能卡片英文名（可省略）
      desc: '电台节目列表、订阅、赞赏与听众', // 功能卡片描述
      cat: '电台',             // 功能分类（与接口中心分类一致）
      icon: 'i-radio'         // 图标 id（见 web/index.html 里的 <symbol id="i-xxx">）
    });

    window.Views = window.Views || {};
    window.Views['dj-detail'] = async function (el, q) { ... };

- 视图签名：`async function (el, q)`。`el` 是本次渲染独立的容器（切页后 `el.isConnected === false`，
  异步回调写 DOM 前务必判断，避免覆盖新页面）。
- 视图内**不要**自己监听 hashchange；导航统一用 `location.hash = '#/xxx'`。
- 不要使用 emoji；中文文案；不要引入第三方库；不要用 `innerHTML +=` 拼大段字符串（一次性赋值可以）。

## 三、共享工具 window.XK（web/js/kit.js）

    XK.get(path, params)              -> API.api(...) 自动带 cookie，失败会 reject ApiError
    XK.post(path, params)             -> POST 版本
    XK.raw(path, params, opts)        -> 直接 API.request
    XK.errText(err) / XK.isLoginError(err)
    XK.loading(text) / XK.empty(text) / XK.needLogin(text)
    XK.pageHead(title, sub, desc)     -> 页头 HTML
    XK.sec(title, en, bodyHTML, moreHref)
    XK.cover(url, title, size)
    XK.songRows(songs)                -> 歌曲行 HTML；XK.bindSongs(root, songs) 绑定播放/喜欢/收藏/入队/下载
    XK.cards(list, kind)              -> kind: playlist/album/artist/mv/video/dj/program/voice/user/digital
    XK.grid(html)                     -> <div class="grid">
    XK.jsonView(obj) / XK.kv(obj, [['field','标签'],...])
    XK.formModal({title, fields:[{key,label,type,value,required,placeholder,options,rows,tip}], okText})
                                      -> Promise<values|null>，自带取消/校验
    XK.ask(title, text, okText)       -> Promise<bool>
    XK.tabsHTML(items, active) / XK.bindTabs(root, cb)
    XK.pagerHTML(hasMore)              -> "加载更多" 按钮 HTML（存在时给按钮加 data-more 自行绑定）
    XK.requireLogin(msg) / XK.withLogin(el, text)
    XK.ctxValue(name) / XK.fillParams(names)  // 自动取当前播放歌曲/登录用户填 id
    XK.pickArray(body) / XK.renderResult(body) / XK.mountResult(root, body)
    XK.later(fn, ms) / XK.every(fn, ms) / XK.clearAll()  // 切页时框架会自动 clearAll

已有全局：`XY(X)`（工具/主题/弹窗/提示）、`API`（isLoggedIn/getSession/api/saveSession/...）、
`Player`（playList/addToQueue/toggle/state）、`Manage`（addToPlaylist/promptCreate）、`Fav`。

## 四、可用 CSS 类

主题内已有：`page-head` `sec/sec-head/sec-rule` `grid/grid.playlists/card/card-title/card-sub`
`rows/row/row-idx/row-main/row-t/row-s/row-dur/row-act/row-tags/tag`
`detail-head/detail-cover/detail-main/detail-kicker/detail-title/detail-meta/detail-desc/detail-actions/detail-tabs`
`tabs` `chips` `seg` `switch` `btn(.solid/.small/.ghost)` `icon-btn(.sm)` `field/input`
`searchbox` `empty/loading-line` `risk` `qr-box` `api-out` `stat-row` `radio-line` `theme-grid` `modal-*`。

features.css 新增：`feature-grid/feature-card(.fc-ico/.fc-main/.fc-t/.fc-d/.fc-tag)`、`kv(.kv-line/.kv-k/.kv-v)`、
`run-grid/run-actions/run-toolbar/run-result/res-actions`、`cat-strip/fn-cat/fn-list/fn-item`、
`stat-grid/stat-card`、`cmt(.cmt-head/.cmt-user/.cmt-time/.cmt-body/.cmt-foot)`、`mini-actions`、`inline-code`。

## 五、登录与错误

- 需要登录的页面先 `if (XK.withLogin(el, '...')) return;`
- 所有请求都要 catch，`el.isConnected` 为 false 时直接 return；失败时回退为 `XK.empty(XK.errText(e))`。
- 写操作（删除/发送/购买/订阅）前用 `XK.ask` 确认一次；成功后 `X.toast`。
- 分页：接口返回 `more` / 数量判断，用 `offset += limit` 追加。

## 六、自测要求（必须做）

1. `node --check web/js/<你的文件>.js`
2. 新建 `scripts/selftest-<模块>.mjs`：启动本地 API（`require('../api/server.js').serveNcmApi({host:'127.0.0.1',port:0,checkVersion:false})`），
   用 http 请求你页面里用到的**只读接口**（带上 `timestamp` 防缓存），打印每个接口 PASS/FAIL 与数据摘要。
   运行 `node scripts/selftest-<模块>.mjs` 要求全部 PASS（个别需要登录的接口可标注 SKIP-LOGIN）。
3. 在最终回复里列出：新增文件、注册的页面与路由、覆盖的接口列表、自测输出摘要。

## 七、接口清单查询

- 全部接口：`web/js/endpoints.js`（window.NCM_ENDPOINTS，含 route/name/method/params）
- 中文说明与参数说明：`web/js/feature-meta.js`（window.NCM_FEATURE_META[route] = {name,desc,req,opt,cat,kind,login}）
- 官方文档：`api/public/docs/home.md`
