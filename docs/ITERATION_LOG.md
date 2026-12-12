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

## Iteration 3 · `v0.3.0` 月历账本 + 最近 XX 天趋势图 + 搜索筛选 + CSV/JSON 备份恢复 (`2026-12-08`)
- **执行引擎**：`codex exec -m gpt-6.2-astra -c model_reasoning_effort="ultra" -c service_tier="fast"`
- **核心交付**：
  - 交互式月历账本（`#/calendar`）：7 列周一至周日网格、跨月/闰年支持、当月 KPI 汇总、4 级 Miku 青色热力、按类型过滤、点击任意日期查看明细并直接预填日期补录；手机端底栏均衡升级为 4 键（`总览 / 日历 / 记一笔 / 记录`）。
  - 响应式 SVG 每日趋势图（`TrendChart.tsx`）：总览页展示最近 `XX` 天走势，单类型详情页展示「当前类型 vs 同期全部类型」双层对比柱状图，点击单日支持快捷筛选当天记录，手机端支持分段翻页浏览。
  - 智能搜索与状态筛选（`RecordList.tsx`）：支持标题/客户/备注/类型实时检索、`/` 快捷键聚焦、已收/待结算筛选（附待收总额提醒）及筛选合计。
  - 安全数据备份与导出（`exportImport.ts`, `DataModal.tsx`）：UTF-8 BOM Excel/WPS 兼容 CSV 导出（含防公式注入转义）、JSON 完整备份与基于 LWW 的无损合并恢复。
  - 修复 `SyncModal.tsx` 上次同步时间本地化为中文 24 小时制。
  - 同步 `android/` 至 `versionCode 3 / versionName 0.3.0`，更新 `releases/latest/` 为 `v0.3.0`。
- **总参谋验收结果**：83 项单元测试与服务端同步测试 100% 通过；10 张桌面/手机多主题截图逐张复审通过；`MikuLedger.exe` 内置同步中心启动健康检查 `version: 0.3.0` 通过；远程 GitHub Actions `v0.2.0` Android APK 构建已确认 `success`！记入 3 项像素级微调并入 Iteration 4（搜索框最小宽度防占位文字微裁切、手机顶栏云图标间距、手机趋势图底部操作条同行对齐）。

## Iteration 4 · `v1.0.0` 常用接单模板 + 阶段目标 + 初音视觉精修 + 细节全清 (`2026-12-08`)
- **执行引擎**：`codex exec -m gpt-6.2-astra -c model_reasoning_effort="ultra" -c service_tier="fast"`
- **核心交付**：
  - 常用接单模板（`OrderTemplate`）全链路支持：IndexedDB `v1 → v2` 无损升级、云端双向同步、JSON 备份恢复及兼容 `v0.3.0` 旧备份；记账弹窗支持顶部模板胶囊 1 秒速填、「管理模板」快捷增删、勾选「存为常用模板」与最近 5 位历史客户点选。
  - 阶段收入目标进度条（`goal.ts` / `GoalModal.tsx`）：支持按「当前周期（最近 XX 天）」或「自然月（本月）」设定目标并同步上云；Hero 卡片展示柔和 Miku 进度条与还差金额，达标点亮 `目标已达成 ♪` 精致徽章。
  - 初音未来视觉精修：耳机 SVG 增添发饰洋红高光与 `01` 柔光细节，新增记账/达标时声波微律动反馈（遵循 `prefers-reduced-motion`）；桌面端新增 `?` 快捷键卡（`N / S / / / G / Esc`）。
  - 像素级修复全部到位：桌面搜索框加宽不裁切、手机端顶栏云图标留白舒适、手机端趋势图底部 `查看当天记录` 与 `< >` 翻页同行对齐。
  - 同步 `android/` 至 `versionCode 4 / versionName 1.0.0`，更新 `releases/latest/` 为 `v1.0.0`。
- **总参谋验收结果**：103 项单元测试与集成测试（含真实 Chromium `v0.3.0 → v1.0.0` 迁移核对、双端模板/目标同步）100% 通过；17 张桌面/手机多主题截图审查无瑕疵；`MikuLedger.exe` 启动与 `/api/health` (`v1.0.0`) 验收通过；远程 GitHub Actions `v0.3.0`（含原生 `BackupFiles.java`）Android APK 构建再次一次 `success`！

## Iteration 5 · `v1.1.0` 安全加固 + 实用细节打磨 + 精品用户文档 + 双端发布 (`2026-12-08`)
- **执行引擎**：`codex exec -m gpt-6.2-astra -c model_reasoning_effort="ultra" -c service_tier="fast"`
- **核心交付**：
  - 服务端安全与账号能力加固：畸形静态 URL 返回 `400`、增补 `X-Frame-Options: DENY` 与 `Referrer-Policy: no-referrer` 安全头、过期会话自动清理、新增在线修改密码 `POST /api/auth/password`（验证原密码、更新随机盐与哈希、保留当前设备并注销同账号其他设备会话）。
  - 高频实用体验升级：编辑旧单支持一键「复制为今日新单」（自动填今日日期与已收款状态）、导出 CSV 支持「日期范围 × 指定接单类型」组合筛选、错地址/断网全程友好中文提示且不阻塞本地记账。
  - 仓库根目录精品中文使用指南 `README.md`（覆盖 Windows 桌面、Android 扫码/APK、Docker/Node 24 公网部署、快捷键、备份恢复与开发命令）。
  - 同步 `android/` 至 `versionCode 5 / versionName 1.1.0`，更新本地 `releases/latest/` 为 `v1.1.0`。
- **总参谋验收结果**：109 项单元测试与集成测试 100% 通过；8/8 份 Playwright 全链路脚本全部通过（含 20 张新截图审查无瑕疵）；实测发布版 `MikuLedger.exe` 启动与重启持久化 + 内置同步中心 `v1.1.0` 健康检查全部通过；远程 GitHub Actions `v1.0.0` 与 `v1.1.0` Android APK 构建全绿并同步拉取安装包至 `releases/latest/android/`。

## Iteration 6 · `v1.2.0` 待收项 / 预收款与预计收款日期 (`2026-12-08`)
- **需求来源**：用户实测反馈——部分一周一结等接单场景需要先录入预收金额与预计到账日期，要求录入极简便，且随时同时看清总收入与待收款。
- **执行引擎**：`codex exec -m gpt-6.2-astra -c model_reasoning_effort="ultra" -c service_tier="fast"`
- **核心交付**：
  - 领域与全链路兼容：`OrderRecord` 新增可空 `expectedPayDate`（本地自然日 `YYYY-MM-DD`），新建 `src/domain/receivables.ts`（一键计算 `+7天 / 最近周五 / 本月底`、全历史跨期未收汇总、紧迫度分组与倒计时文案）；全面兼容旧版 IndexedDB、老客户端云同步、旧 JSON 备份，CSV 新增「预计收款日期」列。
  - 2 秒极简便录入：首页与明细页新增 `+ 记待收` 入口（桌面快捷键 `P`），记账弹窗主操作区直接提供「已收款 / 待收款（预收）」切换；切到待收自动展示「预计收款日期」快捷行（默认 `+7天` 一周结，一键选 `最近周五 / 本月底 / 待定` 或任意日期）。
  - 处处同看总收入与待收款：首页 Hero 卡与「待收款 / 预收清单」卡片直观展示全部待收总额与倒计时，支持一键「确认到账」（5 秒撤销）；新增独立 `#/receivables`「待收款」专页并排对比「全部待收」与「累计/近期总收入」；单类型详情双 KPI 卡补充各自已收/待收拆分；月历账本标注预计到账日并支持点击查看与一键结清。
  - 同步 `android/` 至 `versionCode 6 / versionName 1.2.0`，发布完整可运行 `v1.2.0` 桌面版。
- **总参谋验收结果**：134/134 项单元与集成测试 100% 通过；全部 8 份 Playwright 验收与回归脚本通过；21 张桌面/手机三主题截图逐张复审无瑕；发布版 EXE 启动、`/api/health` (`1.2.0`) 与重启持久化通过。

## Iteration 7 · `v1.3.0` 内置 Supabase 云端直连（免填 URL 直接登录 + 跨端实时同步） (`2026-12-09`)
- **需求来源**：用户反馈——安卓端与电脑端应直接输入账号密码登录并同步数据，不需要填写任何服务器 URL 地址。
- **云端基础设施（总参谋通过 Supabase MCP 直建并核验）**：
  - 在用户 Supabase 项目（东京区 `ap-northeast-1`，实测直连可用）执行迁移 `supabase/migrations/20261209150000_create_miku_ledger_sync_schema.sql`：创建 `ledger_user_state`、`ledger_entities`，开启严格行级安全（RLS）并撤销 `anon`/`public` 访问，启用 Supabase Realtime，部署 `SECURITY INVOKER` 原子双向 LWW 同步函数 `public.sync_ledger`。
  - Supabase Security Advisor 检查 0 安全告警；实库验证匿名请求 401 拒绝、跨账号 0 行泄漏、幂等重传不递增 `server_seq` 与过期修改拦截。
- **客户端与双端改造（`codex-cli` · `gpt-6.2-astra` `ultra` `fast`）**：
  - 锁定安装 `@supabase/supabase-js@2.120.0`，将公开项目 URL 与 Publishable Key 内置至 Windows 桌面版和 Android 端（设置 `detectSessionInUrl: false` 保护 Hash 路由）。
  - 彻底移除界面所有服务器 URL 输入框、测试连接与局域网同步中心卡片，桌面端不再拉起本地 `3939` 端口服务；登录弹窗精简为「邮箱 + 密码」直连登录/注册（完整支持邮箱确认与重发邮件提示、在线改密并注销其他设备、断网离线记账与联网自动补传）。
  - 接入 Supabase Realtime 跨端实时订阅（实测从手机记一笔到桌面更新仅 ~836 ms），老版 `v1.2.0` 升级自动迁移旧同步状态且 100% 保留本地账本。
  - 同步 `android/` 至 `versionCode 7 / versionName 1.3.0`，更新本地 `releases/latest/` 为 `v1.3.0`。
- **总参谋验收结果**：150/150 单元与集成测试通过；9/9 Playwright 脚本通过；25 张三主题桌面/手机截图复审无瑕（确认零 URL 输入框）；真实启动 `releases/latest/windows/MikuLedger.exe` 断网重启持久化验证通过；同步验证 GitHub Actions `v1.3.0` Android APK 构建并同步最新安装包至 `releases/latest/android/`。

## Iteration 8 · `v1.4.0` 跑单记录小模块 (`2026-12-12`)
- **需求来源**：用户需求——新增一个小模块，用于记录被跑单日期和跑单金额，专门记下没给钱直接跑单的客户损失。
- **云端升级（总参谋通过 Supabase MCP 直建并核验）**：
  - 应用迁移 `supabase/migrations/20261212151200_add_runaways_store_to_sync.sql`，扩展 `ledger_entities.store_name` 约束与 `public.sync_ledger` 原子同步函数支持 `runaways` 存储集，实库验证通过且 100% 兼容旧版客户端。
- **核心交付（`codex-cli` · `gpt-6.2-astra` `ultra` `fast`）**：
  - 独立 `RunawayRecord` 领域模型、IndexedDB `v2 → v3` 无损升级、全链路 Supabase 双向云同步与 JSON/CSV 备份导出，**财务口径完全隔离**（跑单金额绝不计入总收入、已收款、待收款、目标进度或趋势图）。
  - 2 秒极简录入弹窗 `RunawayModal.tsx`（桌面快捷键 `R`）：仅「跑单金额」和「被跑单日期」必填，跑单客户（含历史客户速选）、关联接单类型与备注均轻量选填；采用初音发饰洋红语义色与青色收入天然区分。
  - 独立「跑单记录」专页 `RunawaysView.tsx`（`#/runaways`）：展示累计跑单损失、最近 `XX` 天损失、最近跑单日期与最高单笔损失，支持按客户/备注搜索避坑与单独导出 CSV。
  - 与「待收款」联动：待收明细行新增一键「标为跑单」，原子移出待收并写入跑单记录，支持 5 秒 Toast 一键无损撤回。
  - 同步 `android/` 至 `versionCode 8 / versionName 1.4.0`，更新本地 `releases/latest/` 桌面版为 `v1.4.0`。
- **总参谋验收结果**：171/171 单元与集成测试通过；10/10 Playwright 脚本通过；15 张桌面/手机三主题截图审查无瑕；发布版 EXE 断网重启持久化验证通过；同步拉取 GitHub Actions `v1.4.0` Android APK 至 `releases/latest/android/`。








