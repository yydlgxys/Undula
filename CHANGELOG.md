# 更新日志（CHANGELOG）

## v1.1.0 — 主题系统 + 主题包（2026-12-20）

### 新增
- **主题系统**：`web/js/theme-pack.js` + `web/css/theme-pack.css`；主题包 = `theme.json` + `theme.css` + `theme.js` + 资源；zip 安装/应用/切换/回滚；主题中心（`Ctrl+Alt+C+J`，或 设置 → 外观 → 主题中心）；一键上传/切换；切回内置干净卸载。
- **主题包规范**（`docs/主题包规范.md`）：主题可覆盖任意 CSS 变量/样式、注入脚本重构布局；`NCM.register({ id, name, version, mount, unmount })`；`NCM.assets` dataURL 模块；`ctx = { register, base, assets, toast, api, player, X }`。
- **主题「流浪地球 · UEG 音频终端」**：三模式场景（矿场/冰原/宇宙）、HUD/歌词/浓雾/菜单/设置/主题中心；设置 → 关于 注入「作者的话」（仅主题激活时显示）。

### 变更
- 歌词更多页（`#/lyrics/more`）移除「歌词调整」下拉（设置 → 歌词 保留调整项）。
- **验证码提示统一**：登录（手机验证码）、设置页注册/绑定手机、资料初始化页输入框占位符由「6 位验证码」改为「**请输入验证码**」；不显示具体位数；无位数校验限制（网易云验证码一般为 4 位数字，可直接输入）。
- 单文件版重建（`scripts/build-singlefile.mjs`）。

### 修复
- 登录后左侧/收藏 nav 不显示。
- 设置页「更多」展开高度被截断（`.me-more.open`）。
- 歌词页窄屏底部被播放条遮挡（≤820px padding）。
- 主题场景菜单点击被 `html[data-le-mode]` 抢先匹配导致失效（限定 `button[data-le-mode]`/`button[data-le-act]`）。
- 主题「作者的话」首次进入不注入（MutationObserver 同步注入）。

### 验证
- 场景统一验收：pass=true、9 步全 0；API 25/25、split 14/14、spec pass；三模式 hard=[]、无 NaN、确定性 A/B ✓。
- 主题端到端 22/0；关于页 9/9；代码审计 22/0/0；UI 冒烟 28/0。
