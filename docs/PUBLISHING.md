# 发布与上架指南

本项目是标准 PWA：部署到 HTTPS 后即可作为网页发布；也可以用 PWABuilder 等工具打包进应用商店。下面是上架前检查清单、部署方式、各商店提交流程与版本发布流程。

## 1. 上架前检查清单

- [ ] `npm run check`、`npm test`、`npm run smoke` 全部通过
- [ ] 版本号同步：`package.json` 的 `version`、页脚版本号、`sw.js` 的 `CACHE_NAME`
- [ ] 图标齐全：192×192、512×512、maskable 512×512、apple-touch-icon 180×180（`npm run icons`）
- [ ] 截图更新：`npm run shots`（桌面 / 深色 / 移动端）
- [ ] 隐私政策可访问：`/privacy.html`，并把联系方式替换为你的真实信息
- [ ] HTTPS 部署完成；根路径或子路径访问均正常（项目全部使用相对路径 `./`）
- [ ] 真机 / 桌面浏览器实测：安装提示出现、离线刷新可用、深色模式、键盘操作、导出导入
- [ ] Chrome DevTools → Lighthouse 的 PWA / 无障碍 / 最佳实践尽量全绿
- [ ] 准备好商店素材与开发者账号：应用名、简短 / 完整描述、分类、关键词、联系方式

## 2. 部署为 HTTPS 网站

纯静态站点，无需构建命令：

- **GitHub Pages**：推送仓库 → Settings → Pages → 选择分支与目录
- **Cloudflare Pages / Netlify / Vercel**：导入仓库，Build command 留空，Output directory 填项目根目录
- **自有服务器**：把整个目录放到 Nginx / Caddy 的静态站点目录，并配置有效 HTTPS 证书

注意事项：

- Service Worker 只在**安全上下文**（HTTPS 或 `localhost`）生效；`http://192.168.x.x` 只能调试，不能安装 / 离线。
- 部署在子路径（如 `https://user.github.io/day-planner/`）无需改动，相对路径已适配。
- 发布新版本请同步修改 `sw.js` 的 `CACHE_NAME`（例如 `day-planner-v1.0.1`），否则老用户可能继续命中旧缓存。
- 本应用不含任何后端，用户数据只保存在各自浏览器里；换设备靠「导出 / 导入」JSON 文件。

## 3. 用 PWABuilder 打包（推荐入口）

1. 打开 <https://www.pwabuilder.com>，输入已部署的 HTTPS 地址。
2. 检查 Report：manifest、Service Worker、图标、截图是否全部通过。
3. 选择目标平台生成安装包：
   - **Windows / Microsoft Store**：生成 `.msixbundle`
   - **Android / Google Play**：生成 TWA（Trusted Web Activity）包
   - **iOS**：生成 Capacitor / Xcode 工程（需要 Mac 上的 Xcode 才能归档上传）

### Microsoft Store（Windows）

- 需要 Microsoft Partner Center 开发者账号（个人可注册，费用以后台为准）。
- 上传 PWABuilder 生成的 MSIX 包，填写应用名、描述、分类、截图、隐私政策 URL。
- 提交审核；审核时长与要求以 Partner Center 最新说明为准。

### Google Play（Android）

- 需要 Google Play Console 开发者账号（一次性注册费，以后台为准）。
- 提交 PWABuilder / Bubblewrap 生成的 AAB。
- 在站点根目录放置 Digital Asset Links：`https://你的域名/.well-known/assetlinks.json`，否则 TWA 顶部会显示地址栏。
- Play 的「数据安全」表单可如实填写：不收集、不共享任何数据。

### Apple App Store（iOS）

- 只能在 macOS + Xcode 上完成签名与上传。
- 可用 PWABuilder 的 iOS 包或 Capacitor 把同一份静态资源包进 `WKWebView`。
- 需要 Apple Developer Program 账号，并按当前要求准备对应尺寸截图（如 6.7"、6.1"），注意说明「数据仅保存在本机」。

### 桌面端（可选）

- 如果不想上架、只想发给别人用，也可以用 Electron / Tauri 包一层生成 exe / 安装器；本项目优先推荐 PWA（体积小、跨平台、自动更新）。

## 4. 商店素材模板

- **应用名（≤30 字符）**：全天计划 Day Planner
- **简短描述（≤80 字符）**：把一天按时间轴排好：分类、打卡、重叠提醒、模板、复制到其他日期，离线可用。
- **完整描述**：

  > 全天计划是一款把一天按时间轴排好的计划应用：点一下空白时间格就能新建计划，支持 6 种分类、完成打卡、总时长与完成率统计；时间重叠的计划会自动并排显示并提醒；内置工作日 / 周末 / 学习日三套模板，可一键追加或覆盖；支持复制到其他日期、撤销删除、导出 / 导入 JSON 备份。鼠标可拖动调整时间与时长，深色 / 浅色主题，全键盘操作。纯本地运行，不联网、无广告、无追踪，可离线使用并安装到桌面。

- **分类**：效率 / 工具 / 生活
- **关键词**：日程, 计划, 时间轴, 待办, Day Planner, 效率, 离线, PWA
- **隐私政策 URL**：`https://你的域名/privacy.html`
- **截图素材**：`docs/screenshot-desktop.png`（1280×800）、`docs/screenshot-desktop-dark.png`（1280×800）、`docs/screenshot-mobile.png`（780×1688）

## 5. 版本发布流程（建议）

1. 本地验证：`npm run check && npm test && npm run smoke`
2. 更新版本号：`package.json` 的 `version`、页面页脚版本号、`sw.js` 的 `CACHE_NAME`
3. 需要时重生成素材：`npm run icons`、`npm run shots`
4. 部署到 HTTPS 站点，桌面与手机各实测一次安装与离线刷新
5. 如已上架，在商店后台提交新版本
6. 打 Git tag（如 `v1.0.1`）

## 6. 需要你自行完成的事项

- 注册各商店开发者账号并完成实名 / 身份验证
- 补充隐私政策页中的联系邮箱 / 开发者名称（当前为通用占位说明）
- 按目标商店最新规范准备额外尺寸截图或商店专属素材
- 确认各平台最新审核政策（政策会不定期调整）
