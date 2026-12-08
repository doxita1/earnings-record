# MikuLedger · 接单账本 — 快速迭代日志

记录总参谋（Antigravity）协同开发引擎（Codex CLI · `gpt-6.2-astra` `ultra` `fast`）的每一轮迭代进展、验收结果与可运行版本产出。

---

## Iteration 0 · 仓库初始化与架构定稿 (`2026-12-08`)
- 初始化本地 Git 仓库（`main` 分支）并绑定远程 `https://github.com/doxita1/earnings-record.git`。
- 完成本机工具链勘察：Node.js v24.22.1（内置 `node:sqlite`）、Electron `45.5.0` 本地缓存就绪、Playwright Chromium 就绪、`codex-cli 0.167.1` 就绪。
- 制定跨平台（Windows Electron 桌面端 + Android PWA/Capacitor + Node SQLite 同步服务）架构规范与五阶段快速迭代路线图。

## Iteration 1 · `v0.1.0` 核心 MVP + Miku 主题 + Windows 桌面版 (`2026-12-08`)
- **执行引擎**：`codex exec -m gpt-6.2-astra -c model_reasoning_effort="ultra" -c service_tier="fast"`
- **核心交付**：
  - 精确领域引擎：整数分金额运算（`moneyUtils.ts`）、本地时区安全日期工具（`dateUtils.ts`）、自定义最近 `XX` 天双维度统计（`stats.ts`：当前接单类型总收入 vs 同期全部类型总收入及占比）。
  - Local-First IndexedDB 存储与示例类型预置（`PPT单`、`小程序单`、`设计单`，均可自由增删改排序自定义图标配色）。
  - 完整 UI 与三套主题切换：**初音晴空（Miku Light）**、**初音霓虹（Miku Dark）**、**极简素雅（Minimal）**，原创初音 01 耳机 + 声波 SVG 视觉。
  - 3 秒极速记账弹窗（`+50/+100/+200/+500`、今天/昨天/前天/日历精确日期、一键切换已收款/待结算、删除 5 秒撤销 Toast）。
  - Electron `45.5.0` Windows 桌面壳与 `releases/latest/` 本地可运行打包（`MikuLedger.exe` + `启动桌面版.bat` + `web-pwa/`）。
- **总参谋验收结果**：55 项单元测试 100% 通过，`tsc --noEmit && vite build` 0 错误，Desktop (`1440×900`) 与 Mobile (`390×844`) 12 张真实截图逐张视觉审查通过，EXE 连续两次重启持久化验证通过。

## Iteration 2 · `v0.2.0` 账号登录 + 本地/云端双向同步 + 手机扫码直连 + Android 原生工程 (`2026-12-08`)
- **执行引擎**：`codex exec -m gpt-6.2-astra -c model_reasoning_effort="ultra" -c service_tier="fast"`
- **核心交付**：
  - 零三方编译依赖同步后端 `server/syncServer.mjs`（Node 24 原生 `node:sqlite` WAL + `scrypt` 盐哈希 + SHA-256 会话令牌 + 严格递增 `server_seq` 免疫跨设备时钟偏差 + LWW 与软删除墓碑防误复活 + 内置 PWA 静态托管 + Docker 云部署配置）。
  - Local-First 双向同步客户端与基线种子保护（初始预置类型采用 `1970-01-01` 基线时间戳，新设备登录绝不覆盖云端定制；登录后无损合并本地历史，断网记账恢复即自动同步）。
  - Windows 桌面端内置局域网同步中心（自动过滤虚拟 VPN 网卡筛选真实局域网 IP + 清晰 SVG 扫码直连二维码），支持一键开关。
  - Capacitor Android 原生工程（`android/`，`com.mikuledger.app`，已同步 Miku 图标与局域网明文访问策略）及 `.github/workflows/build-android-apk.yml` 自动构建发布 `.apk` 流水线。
  - `releases/latest/` 同步更新为 `v0.2.0`（含内置同步中心的 `MikuLedger.exe`、独立 `server/`、`启动手机同步服务.bat` 与部署文档）。
- **总参谋验收结果**：60 项单元与真实服务端双端同步测试全部通过；Playwright 实测断网记账 ¥73.39 -> 联网自动同步 -> 独立手机端登录核对一致；实测启动打包后 `MikuLedger.exe` 且 `/api/health` 返回 `ok: true`；同步弹窗与二维码截图视觉验收通过（记入 1 项细节待下轮打磨：上次同步时间统一改为 `zh-CN` 格式）。


