# MikuLedger · 接单账本

MikuLedger 帮自由职业者把每一笔接单记到具体日期，按类型核对收入和待收款。Windows、Android 和网页版共用一套账本界面，打开就能在本机记账。Windows 桌面版和 Android APK 均已内置云端同步。在两端打开「账号与同步」，直接输入同一个邮箱和密码即可自动同步，无需填写任何 URL 地址。

## 开箱即用

### Windows 桌面版

1. 打开本地发布目录 `releases/latest/`，双击 **启动桌面版.bat**。也可以直接打开 `windows/MikuLedger.exe`。复制到另一台电脑时请保留整个 `windows/` 目录。源码仓库里的免安装目录由 `npm run release:local` 生成。
2. 首页预置「PPT单」「小程序单」「设计单」。点「新建接单类型」可以自定名称、图标、颜色和排序。
3. 点「记一笔」，输入金额，选类型和日期，再点「保存记录」。日期默认今天，也可以点昨天、前天或直接选某一天。在「更多信息」里可填写客户、标题和备注。收款状态在金额下方，可直接切换为「待收款（预收）」。

### Android 手机版

从对应版本的 GitHub Actions 构建下载 Android 调试 APK，安装后即可离线记账。[Android 构建记录](https://github.com/doxita1/earnings-record/actions/workflows/build-android-apk.yml)

替换旧 APK 前请先导出 JSON 备份。Android 要求覆盖安装使用相同的签名证书。若新旧调试包签名不同，请在旧应用导出 JSON 并保存到应用外，换装后通过「数据备份 → 选择 JSON 备份」恢复账本，再登录云端。

### 在手机和电脑间同步

1. 在任一端打开「账号与同步」。已有账号直接登录，新用户选择「注册」，输入邮箱和密码，昵称选填。
2. 如果看到「等待邮箱确认」，到邮件中点击确认链接，再回到应用登录。也可以在弹窗中重发验证邮件。
3. 在另一端用同一账号登录。两台设备原有的记录会合并，之后的订单、待收款、跑单记录、模板、接单类型和偏好会自动同步。两端可以使用不同网络，电脑也可以关机。

网页版可将发布目录中的 `web-pwa/` 托管在 HTTPS 静态站点，首次完整加载后可离线打开。

## 日常怎样用

| 想做的事 | 在哪里操作 |
| --- | --- |
| **一周一结，先记待收款** | 首页或接单明细点「记待收」（桌面按 `P`），输入金额，点「保存待收」。预计收款日期默认今天起 7 天，可点「最近周五」「本月底」「待定」或自选日期。 |
| **对照待收和总收入** | 工作台打开「待收款」，按类型看全部历史待收款和累计收入，也可切换最近天数查看收入。首页清单优先展示已逾期和今日预计款项，日历中的琥珀色圆点标出预计到账日。确认到账后可在 5 秒内撤销。 |
| **复用一笔老订单** | 打开原记录，点左下角「复制为今日新单」。新草稿带入金额、类型、标题、客户和备注，日期为本机今天，默认为「已收款」。如果原类型已删除，选一个当前类型，再点「保存记录」。原记录保留。 |
| **固定价格的单子反复记** | 新建订单时勾选「存为常用模板」，可给模板命名。下次在「记一笔」顶部点模板即可带入金额和常用字段。「管理模板」可以调整或删除模板。 |
| **比较某类和全部收入** | 首页点类型卡片，再输入「最近」天数，或点 7、14、30、90 天。区间包含今天。当前类型金额、单数、单均和占比旁，会显示同期全部类型总收入。收入含已收款和待结算，总览也会分别列出两者。 |
| **看一天或一段时间** | 「日历账本」用颜色深浅显示每日接单金额。点日期可看当日已收、待结算，也能为这一天补单。类型详情的双层趋势柱同时显示本类和全部类型，选单日可进入当天记录。较长周期会按日期分段显示。 |
| **找回一笔尾款** | 在「接单记录」搜索客户、标题或备注，点「待结算」。收到钱后点记录上的收款状态即可更新。 |
| **记录客户跑单** | 从工作台或首页预收清单进入「跑单记录」，点「记一笔跑单」（桌面按 `R`）。只需填金额和日期，也可以补充客户、接单类型和备注，日后搜索或导出跑单 CSV。 |
| **待收订单确定收不回来** | 在「待收款」明细点「标为跑单」，该笔金额随即移出总收入和待收款，并按今天的日期记为损失。5 秒内点「撤销」可恢复原单。独立录入的跑单金额仅计入损失统计。 |
| **设收入目标或换主题** | 在总览点「设定阶段目标」，选当前最近天数或自然月，首页会显示进度与差额。顶栏可切换「初音晴空」「初音霓虹」「极简素雅」三套主题。 |

### 同步与账号

账本先写入本地。首次登录会将当前本机账本合并到该账号，后续修改自动双向同步，也可点「立即同步」。断网时仍可记账，恢复联网后会自动补传。退出登录会保留本机账本。升级 v1.2.0 后，本机历史和备份仍可使用，首次云端登录会从头合并。

登录后，在「账号与同步」展开「修改密码」，输入原密码和至少 6 位的新密码。改密成功后，当前设备可继续同步，其他设备的刷新会话会被注销，现有访问令牌到期后需要用新密码重新登录。

### 对账、备份与恢复

- **给客户对账**　打开「数据备份」，选「最近 XX 天」或「全部历史记录」，再选一种接单类型或「全部类型」，点「导出 CSV」。CSV 含预计收款日期，Excel 和 WPS 可直接打开。近期天数跟随首页的统计周期。已删除但仍有历史记录的类型也可以单独导出。
- **换机或留存快照**　选择「导出 JSON 备份」，保存到可信的位置。文件包含接单和跑单记录、客户、备注、类型、模板及偏好，采用明文 JSON。换机前先导出，之后在新设备选「选择 JSON 备份」合并恢复。旧备份缺少预计日期的订单会显示「未设预计日」，导入旧备份也会保留本机已有跑单。同一记录按版本合并，备份中的删除标记也会生效。

## 桌面快捷键

| 按键 | 操作 |
| --- | --- |
| `N` | 新建一笔接单 |
| `P` | 新建待收款，默认一周后到账 |
| `R` | 记一笔跑单，日期默认今天 |
| `/` | 聚焦明细搜索，必要时先切到「接单记录」 |
| `S` | 立即同步，尚未登录时打开「账号与同步」 |
| `G` | 设置阶段收入目标 |
| `?` | 显示快捷键速查 |
| `Esc` | 关闭当前弹窗或收起移动导航 |

编辑输入框时可正常打字。弹窗正在保存时会等待操作完成。

## 本地开发与构建

使用 Node.js 24 和 npm，在仓库根目录执行命令。桌面发布需 Windows，Electron 固定为 `45.5.0`，`@supabase/supabase-js` 固定为 `2.120.0`。默认构建使用内置的公开项目配置。需要构建连接其他 Supabase 项目的版本时，可在构建前设置 `VITE_SUPABASE_URL` 和 `VITE_SUPABASE_PUBLISHABLE_KEY`。客户端只使用公开密钥，数据隔离由数据库 RLS 执行。

| 目的 | 命令 |
| --- | --- |
| 安装锁定依赖 | `npm ci` |
| 启动前端开发服务器 | `npm run dev` |
| 运行旧版自托管参考服务 | `node server/index.mjs` |
| 构建并启动 Electron | `npm run electron:dev` |
| 单元与集成测试 | `npm test` |
| 类型检查及生产构建 | `npm run build` |
| 同步 Android 网页资源 | 先运行 `npm run build`，再运行 `npx cap sync android` |
| 构建 Android 调试 APK | 配好 JDK 21 和 Android SDK，进入 `android/`，运行 `.\gradlew.bat assembleDebug`（Windows）或 `./gradlew assembleDebug`（Linux/macOS）。产物位于 `app/build/outputs/apk/debug/` |
| 生成 Windows 免安装包、网页和发布说明 | `npm run release:local` |

运行 `npm run release:local` 生成 Windows 桌面版和网页包，默认输出到 `releases/latest/`。若该目录被正在运行的桌面版占用，当前版本会输出到 `releases/v1.4.0/`，旧程序可继续使用。Android 调试 APK 由 GitHub Actions 构建。

同步验收使用本地模拟的 Supabase Auth、RPC 和 Realtime。单元和浏览器测试均使用隔离的数据，不向线上项目注册账号或发送邮件。浏览器验收先执行 `npx playwright install chromium` 和 `npm run build`。表单、同步、旧版迁移及各轮视觉回归可分别运行以下脚本，截图保存到 `.qa-screenshots/`。迁移验收会读取本地 Git 标签 `v0.3.0`。最后一项需先生成 Windows 本地发布包。

```sh
node scripts/check-forms.mjs
node scripts/smoke-ui.mjs
node scripts/smoke-sync.mjs
node scripts/smoke-iteration3.mjs
node scripts/smoke-iteration4.mjs
node scripts/smoke-iteration5.mjs
node scripts/smoke-iteration6.mjs
node scripts/smoke-iteration8.mjs
node scripts/smoke-migration.mjs
node scripts/smoke-release.mjs
```

## 工程目录

```text
src/
  App.tsx、main.tsx           应用入口、页面导航和账本操作
  components/                记账表单、类型、趋势、月历、同步与备份界面
  domain/                    金额、自然日、统计、目标、合并及导入导出
  storage/                   IndexedDB 本地存储与旧版数据迁移
  sync/                      账号、同步请求与自动重试时机
  themes/                    三套主题和桌面、移动端布局
  tests/                     Vitest 单元与集成测试
  register-sw.ts             网页离线资源注册
supabase/migrations/         云端账本表、RLS 策略、Realtime 发布和增量同步 RPC
server/                      旧版 HTTP / SQLite 自托管参考、账本字段校验
electron/                    单实例桌面窗口、离线加载与窗口位置保存
android/                     Capacitor 原生工程及系统文件导出
public/、build/              PWA 清单、网页和桌面图标
scripts/                     构建发布、离线缓存生成、Playwright 验收
.github/workflows/           Android APK 构建与标签发布工作流
docs/                        架构设计与迭代记录
index.html、vite.config.ts    网页入口及前端构建
package*.json、tsconfig.json  依赖、命令及 TypeScript 配置
capacitor.config.ts          Android 应用配置
electron-builder.yml         Windows 发布配置
docker-compose.yml           同步中心容器、端口及持久卷
dist/、release-build/        网页产物与桌面构建中间文件
releases/latest/             windows/、web-pwa/、可选 android/、启动脚本和版本说明
.qa-screenshots/、test-results/  视觉验收截图及隔离的测试数据
```
