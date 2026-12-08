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

