# 全天计划 · Day Planner（Web / PWA）

把一天按时间轴排好的个人计划应用：**零运行时依赖、可安装、离线可用**，并配齐了从开发到公开发布所需的工程与文档。

> 🌐 在线访问：**https://zyx0816.github.io/day-planner/**（GitHub Pages，HTTPS，手机 / 电脑浏览器直接打开，可安装为应用）
> 📦 源码仓库：<https://github.com/zyx0816/day-planner>

![桌面端界面](docs/screenshot-desktop.png)

## 亮点

**计划与体验**

- **全天时间轴**：00:00 – 24:00 纵向时间轴，按 15 分钟刻度摆放计划块，自动滚动到当前时间并显示「现在」红线
- **新建计划**：点「新建计划」或直接点时间轴空白处（自动预填点击的时刻），填写标题、开始时间、时长、分类、备注
- **6 种分类**：工作 / 学习 / 运动健康 / 生活 / 休息 / 其他，各有配色，统计面板按分类汇总时长
- **重叠并排 + 提醒**：时间重叠的计划自动并排显示并带斜纹边框，编辑弹窗里实时提示与哪项重叠（仍可保存）
- **完成打卡**：点计划左侧圆圈标记完成，统计总时长 / 已完成 / 待完成 / 完成率与进度条
- **鼠标拖拽调整**：按住计划块上下拖动改开始时间、拖右下角手柄改时长（15 分钟一档，自动吸附）
- **三套模板**：工作日 / 周末 / 学习日，一键「追加到当天」或「覆盖当天」
- **复制到其他日期**：把当天计划追加或覆盖到任意日期（如「复制到明天」）
- **删除可撤销**：删除计划（或键盘 Delete）后可在提示条点「撤销」恢复
- **备份与迁移**：导出 / 导入 JSON 文件；导入按日期合并，不覆盖其他日期
- **深色 / 浅色主题**、全键盘操作（Enter 编辑、空格切换完成、Delete 删除）、ARIA 标签、适配 `prefers-reduced-motion`

**工程与发布**

- 纯 HTML / CSS / JavaScript（ES Modules），**零运行时依赖、无需构建、无需 `npm install`**
- 核心逻辑（时间换算、重叠布局、统计、模板、数据清洗）与 UI 完全分离，可脱离浏览器测试
- PWA：`manifest.webmanifest` + `sw.js`（离线可用）+ 安装按钮 + maskable 图标
- 图标与截图均由脚本自动生成（零依赖 PNG 编码器 + 无头浏览器 CDP）
- `node --test` 覆盖引擎与存储的 34 项单元测试；`npm run smoke` 用真实无头浏览器跑 16 组端到端冒烟用例（含 Service Worker 离线重载）
- 隐私政策页 `privacy.html`、发布指南 `docs/PUBLISHING.md`、一键部署脚本 `npm run deploy`

## 快速开始

需要 Node.js ≥ 18（本项目在 Node 24 下开发验证）。

```powershell
cd day-planner
npm start          # 等价于 node scripts/serve.mjs
# 浏览器打开 http://127.0.0.1:4173/
```

Windows 下也可以直接双击项目根目录的 **`start.bat`**：它会自动启动本地服务器并打开浏览器。

- **不要直接双击 `index.html`**：浏览器会拦截 ES Module 脚本，页面无法运行（页面顶部会出现操作指引）。
- 如果端口被占用，可换端口：`node scripts/serve.mjs --port 4180`，然后访问 `http://127.0.0.1:4180/`。

### 让别人也能访问

`http://127.0.0.1:4173/` 只对本机有效，发给别人打不开。分享有两种方式：

- **同一 Wi-Fi / 局域网（临时）**：双击项目根目录的 **`start-lan.bat`**（会弹出 UAC 请求管理员权限，仅放行「专用/域网络」的 4173 端口并启动服务）。窗口里会显示 `http://<你的局域网IP>:4173/`，对方连同一个 Wi-Fi 后用浏览器打开即可。
- **公网永久访问（推荐）**：部署到任意 HTTPS 静态托管（项目全部使用相对路径，子路径部署无需改动）：
  - **GitHub Pages**：推送仓库 → Settings → Pages → Source 选 `Deploy from a branch` → 选 `main` 和 `/(root)` → 得到 `https://<用户名>.github.io/<仓库名>/`
  - **Cloudflare Pages / Netlify / Vercel**：导入仓库，Build command 留空，Output directory 填项目根目录
  - 部署后是 `https://` 地址，任何人均可访问，还可安装为 PWA、离线使用

## 操作方式

| 场景 | 操作 |
| --- | --- |
| 新建 | 点「新建计划」，或点击时间轴空白处（预填该时刻） |
| 编辑 | 点击计划块，或键盘聚焦后按 `Enter` |
| 改时间 | 鼠标按住计划块上下拖动（15 分钟吸附）；触屏请点开弹窗改时间 |
| 改时长 | 鼠标拖计划块右下角手柄；或在弹窗里改「时长（分钟）」 |
| 完成打卡 | 点击计划左侧圆圈，或键盘聚焦后按 `空格` |
| 删除 | 编辑弹窗里的「删除」，或键盘 `Delete` / `Backspace`；提示条可「撤销」 |
| 日期 | 日期栏前后箭头 / 日期选择器 / 「回到今天」 |
| 键盘 | `Enter` 编辑 · `空格` 切换完成 · `Delete` 删除 |

> 时间重叠不会阻止保存：重叠的计划会并排显示并带斜纹边框，方便你决定是否调整。

## 常用命令

| 命令 | 作用 |
| --- | --- |
| `npm start` | 启动本地静态服务器（默认 `127.0.0.1:4173`） |
| `npm test` | 运行 `node --test` 单元测试（22 项引擎 + 12 项存储） |
| `npm run smoke` | 无头 Edge / Chrome 端到端冒烟测试（16 组用例，需本机有 Edge 或 Chrome） |
| `npm run deploy` | 一键部署 / 更新到 GitHub Pages（设备码授权或 `GITHUB_TOKEN`） |
| `npm run check` | 对所有 JS 文件执行 `node --check` 语法检查 |
| `npm run icons` | 重新生成 `assets/icons/*.png` |
| `npm run shots` | 用无头浏览器重新生成 `docs/screenshot-*.png` |

## 目录结构

```
day-planner/
├─ index.html                 应用页面
├─ privacy.html               隐私政策页（上架必备）
├─ styles.css                 全部样式（主题变量 / 时间轴 / 分类配色 / 弹窗 / 响应式）
├─ manifest.webmanifest       PWA 清单（名称、图标、截图、独立窗口）
├─ sw.js                      Service Worker：App Shell 离线缓存
├─ src/
│  ├─ planner.js              核心引擎（纯逻辑：时间换算、计划块、重叠布局、统计、模板）
│  ├─ storage.js              localStorage 封装、数据清洗、导入导出
│  └─ main.js                 UI：渲染、交互、拖拽、弹窗、主题、PWA
├─ tests/
│  ├─ planner.test.mjs        引擎单元测试（22 项）
│  └─ storage.test.mjs        存储单元测试（12 项）
├─ scripts/
│  ├─ serve.mjs               零依赖本地静态服务器
│  ├─ generate-icons.mjs      零依赖 PNG 图标生成器
│  ├─ smoke.mjs               CDP 端到端冒烟测试
│  ├─ capture-screenshots.mjs 截图生成
│  └─ deploy-github.mjs       一键部署到 GitHub Pages
├─ assets/
│  ├─ favicon.svg
│  └─ icons/                  icon-192 / icon-512 / icon-maskable-512 / apple-touch-icon
├─ docs/
│  ├─ PUBLISHING.md           发布 / 上架指南
│  └─ screenshot-*.png        界面截图（README 与商店素材）
├─ start.bat                  Windows 一键启动脚本（启动服务并打开浏览器）
├─ start-lan.bat              Windows 局域网共享脚本（管理员放行防火墙 + 启动）
├─ package.json
└─ LICENSE
```

## 核心设计

```
planner.js（纯逻辑，无 DOM）           main.js（UI）
├─ 时间工具：labelToMinutes / snap      ├─ 渲染时间轴与计划块（layoutBlocks）
├─ 计划块：create / sanitize / 增删改    ├─ 弹窗表单校验 + 重叠提示
├─ 布局：findConflicts / layoutBlocks   ├─ 鼠标拖拽改时间 / 改时长
├─ 统计：summarize（总时长 / 完成率）    ├─ 模板、复制到其他日期
└─ 模板：PRESETS / buildPresetBlocks    └─ 主题、导入导出、PWA 注册
```

- 时间统一用「当天 00:00 起的分钟数」表示：`0 = 00:00`，`540 = 09:00`，`1440 = 24:00`，全程没有时区歧义。
- 所有修改（`addBlock` / `updateBlock` / `moveBlock` / `resizeBlock` / …）都返回新数组，不修改入参，方便测试与撤销。
- 重叠布局用「区间图贪心着色」：按开始时间排序后分簇，簇内把每个计划放进最早结束的那一列，得到 `{ block, column, columns }`，UI 直接用 `column / columns` 算左右位置。
- 本地存储结构（`day-planner:v1`）：

```json
{
  "settings": { "theme": null, "lastCategory": "work" },
  "days": {
    "2026-12-23": [
      { "id": "b-...", "title": "写代码", "start": 540, "duration": 90, "category": "work", "done": false, "note": "" }
    ]
  }
}
```

- 读取时会完整清洗：非法日期键、无效计划、重复 id、超长字段都会被修正或丢弃；最多保留最近 400 天，避免本地存储无限膨胀。

### 引擎 API 速览（`src/planner.js`）

```js
import {
  createBlock, addBlock, updateBlock, removeBlock, toggleDone,
  moveBlock, resizeBlock, cloneBlocks,
  findConflicts, layoutBlocks, summarize,
  buildPresetBlocks, labelToMinutes, minutesToLabel, formatDuration,
} from './src/planner.js';

const blocks = addBlock([], { title: '写代码', start: 540, duration: 90, category: 'work' });
layoutBlocks(blocks); // [{ block, column: 0, columns: 1 }]
summarize(blocks);    // { count: 1, totalMinutes: 90, completionRate: 0, byCategory: {...} }
```

## 测试与验证

```powershell
npm run check   # 语法检查
npm test        # 单元测试：时间换算、计划块清洗、增删改、重叠检测与布局、统计、模板、存储与导入导出
npm run smoke   # 端到端：新建 / 重叠 / 打卡 / 编辑 / 点空白新建 / 模板 / 复制 / 切日期 / 撤销 / 键盘 / 主题 / 导出导入 / SW 离线
```

`npm run smoke` 会临时启动本地服务器与无头 Edge / Chrome，通过 Chrome DevTools Protocol 驱动真实页面并模拟断网刷新，验证 PWA 离线能力；找不到浏览器时会提示可用 `BROWSER_PATH` 指定路径。

也可以对**已部署的线上站点**跑同一套用例（验证 HTTPS、子路径与线上 Service Worker）：

```powershell
$env:SMOKE_URL = 'https://zyx0816.github.io/day-planner/'; npm run smoke; $env:SMOKE_URL = ''
```

## 发布与上架

### 已配置：一键部署到 GitHub Pages

```powershell
npm run deploy
```

脚本 `scripts/deploy-github.mjs` 会：GitHub 设备码授权（或读取环境变量 `GITHUB_TOKEN`）→ 创建 / 复用公开仓库 → 提交并推送到 `main`（SSH）→ 开启 GitHub Pages → 等待构建并校验公网资源。

当前线上地址：**<https://zyx0816.github.io/day-planner/>**（仓库：<https://github.com/zyx0816/day-planner>）。

本项目是标准 PWA：部署到 HTTPS 后即可作为网页发布，也可以用 PWABuilder 打包进 Microsoft Store / Google Play 等商店。完整检查清单与各商店提交步骤见 **[docs/PUBLISHING.md](docs/PUBLISHING.md)**。

要点：

1. 部署到任意 HTTPS 静态托管（GitHub Pages / Cloudflare Pages / Netlify / Vercel / 自有服务器均可）。
2. 发新版本时同步修改 `sw.js` 的 `CACHE_NAME` 版本号，避免用户停留在旧缓存。
3. 上架前准备：图标（已生成）、截图（已生成）、隐私政策 URL（`/privacy.html`）、应用描述与开发者账号。

## 浏览器支持与限制

- 需要支持 ES Modules、`<dialog>`、Service Worker 的现代浏览器：Chrome / Edge 90+、Safari 15.4+、Firefox 98+。
- 离线与安装能力要求 HTTPS（或 `localhost`）。
- 拖拽改时间 / 改时长目前面向鼠标与触控笔；触屏设备请点击计划块在弹窗里修改时间与时长（避免与页面滚动冲突）。
- 浏览器禁用存储时应用仍可正常运行，只是计划与偏好不会保存。
- 数据只存在当前浏览器，换设备 / 清站点数据前请先用「导出」备份，再到新设备「导入」。

## 隐私

不收集、不上传任何数据；计划、主题与偏好仅保存在本机 `localStorage`。详见 [privacy.html](privacy.html)。

## License

[MIT](LICENSE)
