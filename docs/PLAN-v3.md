# Undula v3 · 需求 → 实现映射（唯一事实来源）

> 所有子智能体只改自己 scope 内的文件；共享文件（index.html / app.js / core.js / views.js）由 lead 统一维护。
> 每完成一项把状态改为 DONE 并注明文件。

## 0. 总原则

- 彻底移除旧版视觉痕迹：旧配色、旧字体标题、旧主题名、旧文案全部替换为 Undula v3 视觉。
- 极简 UI：页面按钮/设置项只保留短标签；长说明只出现在教程（更多 → 教程）。
- 全局动画：所有状态变化有动画（滚动菜单/歌词滚动/背景视频/进度条除外），子窗口同样弹性布局动画。
- SVG sprite 去重：一个图标一个 symbol，仅用 use 引用；禁止内联重复路径。
- 字体内置于 web/fonts，可在设置预览并全局切换。
- 启动页只有「∞」，主页全部数据加载完成后才进入。
- 底栏封面无白边（object-fit + 背景底色 + 无边框）。

## 1. 工作流与文件所有权

| 工作流 | 负责人 | 独占文件 |
| --- | --- | --- |
| 基础外壳/主题/字体/加载/底栏 | lead | index.html, app.js, core.js, views.js(必要时), css/v3.css, 字体 |
| 多窗口液态玻璃/图钉/置顶/桌面歌词主题 | win-agent | electron/main.js, electron/preload.js, web/desktop-lyric.html, web/js/win-shell.js, web/css/liquid.css |
| 歌词系统/更多页/发音翻译/可视化 | lyric-agent | web/js/lyrics-v3.js, web/css/lyrics-v3.css, web/js/lyric-scroll.js, web/js/lyric-state.js |
| 设置弹窗/我的页/更多页/队列拖拽 | shell-agent | web/js/settings.js, web/js/settings-v3.js, web/css/settings-v3.css, web/js/queue-drag.js |
| 播放过渡/预加载/进度缓存/本地/下载 | play-agent | web/js/player.js, web/js/local-media.js, web/js/downloads.js, web/css/player-v3.css, electron/download-ipc.js |
| 账号/Cookie 登录/多账号/多路/容灾 | auth-agent | web/js/api.js, web/js/session-keepalive.js, web/js/accounts.js, web/js/login-v3.js, web/css/login-v3.css |
| 右键菜单/快捷键/时钟定时/菜单项 | interaction-agent | web/js/context-menu.js, web/js/clock.js, web/css/interactions.css |
| 视觉资产/字体/CSS 主题 | visual-agent | web/fonts/*, web/css/fonts.css, web/css/theme.css 调色（与 lead 协商） |

## 2. 需求清单

### 一、全局 UI / 主题 / 动画
- [x] 1.1 去旧痕迹（颜色/字体/文案/教程）— lead+visual
- [x] 1.2 极简文案 — lead+各 agent
- [x] 1.3 全局动画反馈（统一 motion tokens，弹窗/列表/按钮/切换动画）— visual+lead
- [x] 1.4 弹性布局（子窗口 resize 动画）— win-agent
- [x] 1.5 SVG 去重（sprite 单一定义）— lead（index.html）
- [x] 1.6 字体内置 + 预览 + 全局切换 — visual-agent + lead settings
- [x] 1.7 ∞ 启动页 + 主页预加载完再进入 — lead
- [x] 1.8 底栏封面白边 — lead (CSS)

### 二、多窗口分离 + 液态玻璃
- [x] 2.1 子窗口液态玻璃（除主窗）— win-agent
- [x] 2.2 图钉分离：歌词菜单/播放列表/底栏封面；分离后可拖动缩放；图钉→关闭标；关闭后底栏播放控件从下方弹回 — win-agent + interaction?
- [x] 2.3 各子窗口置顶开关（设置）— win-agent
- [x] 2.4 子窗口元素不穿模 — win-agent（z-index/裁剪/布局）
- [x] 2.5 主题同步；桌面歌词去掉独立颜色，只随主题 — win-agent

### 三、歌词系统
- [x] 3.1 滚动模式：平滑 / 弹性（Apple Music 参考）— lyric-agent
- [x] 3.2 歌词页重构（不可滑动整页；封面下收藏量/评论数/时长 + 收藏/更多；更多页横栏：评论/歌手信息/歌曲信息/均衡器/歌曲频谱/播放模式；设置：音质/倍速/歌词字号/滚动延迟 + 歌词效果预览；字号不作用于底栏可分离歌词页）— lyric-agent
- [x] 3.3 5 个格式化调整按钮 → 下拉菜单 — lyric-agent
- [x] 3.4 逐字歌词逐字飞入中央；普通歌词整句飞入 — lyric-agent
- [x] 3.5 发音（上方）+ 翻译（下方）+ 设置开关 + 预设演示「这是一句歌词」/「这是歌词翻译」— lyric-agent
- [x] 3.6 MV 背景开关（有官方 MV 时作为歌词页/可视化背景）— lyric-agent + player
- [x] 3.7 可视化页控件显示歌名歌手 — lyric-agent

### 四、右键菜单与快捷键
- [x] 4.1 右键菜单：收藏/歌曲信息/加入队列/收藏到歌单/下载（无 SVG）；长按 1s 且位移 <6px 触发；歌词页封面右键（无加入队列）— interaction-agent
- [x] 4.2 全局快捷键：Ctrl+Alt+(...) 主窗口置顶并唤起；Ctrl+(...) 收藏当前媒体 — interaction-agent (+electron)
- [x] 4.3 顶栏时钟图标 + 定时关闭 — interaction-agent

### 五、播放/缓存/下载
- [x] 5.1 切歌 0.5s 内淡出→切→淡入，不改音量设置 — play-agent
- [x] 5.2 预加载上下各 2 首（去重）— play-agent
- [x] 5.3 每 5s 缓存进度，重启可续播（修复旧 bug）— play-agent
- [x] 5.4 本地音乐文件夹 + 标签封面/歌词 — play-agent
- [x] 5.5 下载：写入封面/歌词标签；断点续传；下载管理页（进度/删除）；缓存中禁止关软件 — play-agent
### 六、菜单/设置/页面
- [x] 6.1 设置改弹出菜单 + 液态玻璃 + 左侧分类按首字母排序 + 顶部头像点击进我的 — shell-agent
- [x] 6.2 我的页只留 登录/注册/切换账号/退出登录/重新登录（未登录：登录/注册/切换）— shell-agent
- [x] 6.3 更多页加教程；设置从更多页提到「更多」上一项（侧栏/菜单顺序）— shell-agent+lead
- [x] 6.4 队列长按拖动重排 + 拖到顶/底自动滚动 — shell-agent
### 七、账号/登录/网络
- [x] 7.1 启动 Cookie 过期先静默续期 — auth-agent
- [x] 7.2 去掉邮箱/密码登录；增加 Cookie 登录（校验→续期→再校验→失败提示）— auth-agent
- [x] 7.3 设置中复制当前 Cookie — auth-agent
- [x] 7.4 多账号（≤5），切换流程同登录；失败续期→失败提示并删除记录 — auth-agent
- [x] 7.5 多路探测（默认关，UI 不解释本质）— auth-agent（+player 音源统一显示官方）
- [x] 7.6 去掉兼容音源设置，统一显示网易云官方接口 — auth-agent+lead
- [x] 7.7 本地 API 失败自动切公共服务器 — auth-agent
### 八、异常
- [x] 8.1 所有错误弹窗原因 — lead+各 agent
- [x] 8.2 账号修改失败统一提示「这是正常现象，且不会影响网易云音乐 App 及账号的正常使用」— auth-agent
- [x] 8.3 修复歌曲/封面/歌词不匹配（按 track id 校验）— play-agent

## 3. 集成契约

- 新页面：在自有脚本里直接定义 `Views.xxx = function(page, q) {}`，或注册 `window.XY_ROUTES = [{re, view, title, nav}]`；lead 在 app.js 合并 XY_ROUTES。
- 新设置分类：`window.XY_SETTINGS_TABS = [{ id, name, icon, render(page) }]`；shell-agent 的设置弹窗读取该注册表，其它 agent 可注册自己的设置块。
- 新顶栏按钮：lead 统一在 index.html 加，模块通过 `XY.Topbar.register({id, icon, title, onClick})` 注册。
- 全局弹窗/提示：X.modal / X.toast；错误统一 X.errorDialog(err)（lead 提供）。
- 配置：所有新配置键必须先在 core.js DEFAULT_CONFIG 声明（lead 维护）；agent 通过 X.cfg()/X.saveCfg() 使用。
