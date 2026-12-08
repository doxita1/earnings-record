# MikuLedger · 接单账本 — 架构与产品设计文档

> **项目定位**：面向自由职业者/接单创作者的跨平台（Windows 桌面端 + Android 手机端）接单收入记录软件。核心理念：**本地优先、零摩擦记账、云端自动同步、按接单类型与自定义最近 XX 天精准统计、初音未来（Hatsune Miku）高质感主题**。

---

## 1. 核心需求清单（必须 100% 达成）

1. **外层接单类型管理（自定义）**
   - 首页外层清晰展示用户自定义的所有「接单类型」（初始预置示例：`PPT单`、`小程序单`、`设计单`，均可自由增删改、排序、自定义图标与主题色）。
   - 点击任意接单类型即可进入该类型的专属收入视图，同时支持切换「全部类型」总览。
2. **精准到某一天的记录**
   - 每笔接单记录精确绑定本地自然日 `date`（`YYYY-MM-DD`，禁止 UTC 跨日偏移）。
   - 金额内部采用 **整数分（`amountCents: number`）** 存储与计算，彻底消除浮点数精度误差。
   - 记一笔默认选中「今天」，提供「昨天 / 前天 / 日历选择」一键切换；支持按天分组浏览与月历视图点击具体某天查看/补录。
3. **自定义最近 XX 天双维度统计（核心亮点）**
   - 用户可随时输入任意正整数 `XX`（并提供 `7 / 14 / 30 / 90` 天快捷按钮），统计区间为含今天在内的最近 `XX` 天：`[today - (XX - 1)d, today]`，界面明确显示起止日期范围。
   - 在任意接单类型页面及总览页，核心 KPI 区直接、直观地呈现：
     - **最近 XX 天 · 当前类型总收入**（金额、单数、均价、占同期总收入百分比）
     - **同期（最近 XX 天）· 全部类型总收入**（总金额、总单数、各类型构成对比条）
4. **用户登录 + 本地与云端双向同步**
   - **Local-First（本地优先）**：数据默认持久化至本地 IndexedDB，离线或未登录时完全可用；登录后本地历史数据自动无损合并到云端账号。
   - **真实账号认证与云端同步服务（`server/`）**：基于 Node.js 24 原生 `node:sqlite` + `scrypt` 加盐密码哈希 + HMAC-SHA256 令牌认证，实现增量双向同步（`updatedAt` 最后写入胜出 + `deletedAt` 软删除墓碑防误复活）。
   - **桌面内置同步中心 + 手机扫码互联**：Windows 桌面端内置可选的一键局域网同步中心（默认端口 `3939`，致敬 Miku `39`），界面自动展示局域网 IP 与二维码，Android 手机扫码即可直连同步；同时支持填写任意自托管/公网云服务器地址实现公网云同步。
5. **跨平台支持：Windows 桌面端 + Android 端**
   - **Windows 桌面端**：Electron (`45.5.0`) 打包为本地免安装可运行目录 `releases/latest/windows/` + 一键启动脚本 `releases/latest/启动桌面版.bat`。
   - **Android 端**：
     - 完整移动优先响应式 UI（底部导航栏、触控热区 ≥ 44px、安全区适配）+ 离线可安装 PWA（支持手机浏览器直接「添加到主屏幕」）。
     - 完整 Capacitor Android 原生工程（`android/`）+ GitHub Actions 自动构建可安装 `.apk` 流水线（`.github/workflows/android-apk.yml`）。
6. **初音未来（Hatsune Miku）专属主题**
   - 默认提供两套精致 Miku 主题 + 一套极简模式，支持顶栏一键切换：
     - **初音晴空（Miku Light）**：主色 `#39C5BB`（初音葱绿青）、强调色 `#E83E8C`（发饰洋红）、清透薄荷白背景 `#F3FBF9`、深青炭文字 `#132229`，清爽高对比、耐看护眼。
     - **初音霓虹（Miku Dark）**：演唱会深邃炭黑底 `#0E141B`、磨砂玻璃卡片 `#16202B`、青色 `#39C5BB` 音律律动点缀与洋红 `#FF4D94` 徽章。
     - **极简素雅（Minimal）**：低饱和中性商务浅色模式，满足严肃办公场景。
   - 专属自定义 SVG 视觉元素：`01` 印记徽章、简约耳机/双马尾图标、音律均衡器微动效装饰，以及定制 Miku 应用图标。

## 2. 提升体验的精选增强功能（克制、直观、不繁琐）

- **3 秒极速记账弹窗**：大字号金额输入、类型速选、快捷金额增补（`+50/+100/+200/+500`）、日期速选、备注/客户名、收款状态（默认「已收款」，可选「待结算」并支持列表一键标记已收款）。
- **常用接单模板**：保存高频单型（如「PPT 精修 ¥300」），一键快速入账。
- **交互式月历账本**：日历格子直观展示每日入账热力与金额，点击具体日期直接筛选并支持为该日记一笔。
- **可视化数据图表**：自定义最近 XX 天的「每日收入趋势图（当前类型 vs 全部类型）」及「类型占比环形图」。
- **阶段收入目标**：可选设置近期/本月收入目标，展示 Miku 青色达成进度条与达标徽章。
- **搜索筛选 + 撤销删除 + 数据导出**：关键词/客户/收款状态筛选、删除后 5 秒 Toast 一键撤销、UTF-8 BOM CSV（Excel/WPS 不乱码）导出、JSON 完整备份与导入恢复。
- **桌面端快捷操作**：`N` 新建接单、`S` 立即同步、`/` 聚焦搜索、`Esc` 关闭弹窗。

## 3. 技术栈与目录结构

```text
e:\AntiGravity-project\earings-recode/
├── src/                      # React 19 + TypeScript + Vite + Tailwind CSS v4 前端核心
│   ├── domain/               # 纯领域模型、整数分金额运算、本地自然日/最近XX天计算引擎、同步合并算法
│   ├── storage/              # IndexedDB Local-First 持久层 + 导入导出
│   ├── sync/                 # Auth & 增量云同步客户端
│   ├── components/           # 外层类型卡片、双维度KPI卡、记一笔弹窗、日历、图表、登录与同步弹窗、Miku SVG视觉
│   ├── themes/               # Miku Light / Miku Dark / Minimal CSS 变量体系
│   └── tests/                # Vitest 单元测试与同步集成测试
├── server/                   # Node.js 24 + node:sqlite 账号认证与云端/局域网双向同步服务（兼托管PWA）
├── electron/                 # Windows 桌面端主进程、preload、内置局域网同步中心、原生窗口与快捷键
├── android/                  # Capacitor Android 原生项目（由 Iteration 2 生成并同步）
├── public/                   # PWA manifest、Service Worker、Miku 应用图标
├── scripts/                  # 本地构建与 releases/latest/ 发布脚本、Playwright 视觉验收脚本
├── .github/workflows/        # CI 测试与 Android APK 自动构建工作流
├── docs/                     # 架构文档、迭代日志、使用指南
└── releases/latest/          # [本地不入Git] 每次迭代自动更新的最新可直接运行版本
    ├── windows/              # 免安装 Windows 桌面端（MikuLedger.exe）
    ├── server/               # 独立云端/局域网同步服务包（含一键启动与部署文件）
    ├── web-pwa/              # 静态 Web / Android PWA 构建产物
    ├── 启动桌面版.bat         # 双击即用 Windows 桌面版
    ├── 启动手机同步服务.bat   # 双击启动局域网服务供手机访问同步
    └── RELEASE_INFO.txt      # 当前构建版本与使用说明
```

## 4. 工程协作纪律（总参谋 Antigravity + Codex CLI）

v0.2.0 实现：桌面、手机网页、Android 共享 IndexedDB 本地账本。未登录时不依赖网络；登录后按实体合并（较新 `updatedAt` 胜出，相同时间优先墓碑），以服务端单调序号而非设备时间增量拉取。Electron 同步中心与独立服务运行同一份 HTTP/SQLite 实现，但数据库独立；扫码仅选择地址，不传递会话。部署和备份见 `server/README.md`。

- **开发执行引擎**：所有核心功能开发、迭代增强与缺陷修复通过 `codex exec -m gpt-6.2-astra -c model_reasoning_effort="ultra" -c service_tier="fast"` 下发精准任务单执行。
- **每轮迭代强制验收门禁**：
  1. `npm test` 单元测试与同步集成测试 100% 通过；
  2. `npm run build` 前端与服务端类型检查、构建 0 错误；
  3. Playwright 自动化端到端测试 + 真实渲染截图（Desktop `1440×900` + Android Mobile `390×844`），总参谋逐张肉眼审图验收；
  4. 打包最新可运行桌面版与服务端到 `releases/latest/` 并执行真实启动冒烟测试；
  5. 语义化 Git Commit + Tag，并推送至 `https://github.com/doxita1/earnings-record.git`。
