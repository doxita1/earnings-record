# MikuLedger · 接单账本

MikuLedger 帮自由职业者把每一笔接单记到具体日期，按类型核对收入和待收款。Windows、Android 和网页版共用一套账本界面，打开就能在本机记账。需要在手机与电脑之间接着用时，再登录同一个同步中心。

## 开箱即用

### Windows 桌面版

1. 打开本地发布目录 `releases/latest/`，双击 **启动桌面版.bat**。也可以直接打开 `windows/MikuLedger.exe`。复制到另一台电脑时请保留整个 `windows/` 目录。源码仓库里的免安装目录由 `npm run release:local` 生成。
2. 首页预置「PPT单」「小程序单」「设计单」。点「新建接单类型」可以自定名称、图标、颜色和排序。
3. 点「记一笔」，输入金额，选类型和日期，再点「保存记录」。日期默认今天，也可以点昨天、前天或直接选某一天。在「更多信息」里可填写客户、标题和备注。收款状态在金额下方，可直接切换为「待收款（预收）」。

### Android 手机版

| 使用方式 | 操作 |
| --- | --- |
| **同一 Wi-Fi 扫码** | 电脑打开桌面版，点侧栏底部「账号与同步」，启用「局域网同步中心」。手机连接同一 Wi-Fi，扫「手机扫码直连」的二维码。打开后，在支持的浏览器菜单中选择「添加到主屏幕」。 |
| **安装 APK** | 到仓库的 Releases 下载对应版本的 `MikuLedger-android-debug.apk`，或在 Actions 中打开一次成功的「Android debug APK」运行，下载同名 Artifact 并解压。把 APK 传到手机，打开并按系统提示允许本次安装。[Releases](https://github.com/doxita1/earnings-record/releases) · [Android 构建记录](https://github.com/doxita1/earnings-record/actions/workflows/build-android-apk.yml) |

扫码只传递地址。要同步，请在电脑和手机上登录**同一个中心的同一个账号**。APK 首次打开就可离线记账，要连接电脑，在「同步服务器地址」里填桌面二维码旁的完整地址。手机上的 `localhost` 指向手机自身。

普通局域网 HTTP 可以在线访问，主屏幕入口能否添加取决于浏览器。需要断网后仍能重新打开时，使用 APK，或先联网访问一次部署在 HTTPS 上的网页版。桌面内置中心随桌面程序运行。

### 公网云服务器

**Docker Compose** 已有发布包时，将 `releases/latest/server/` 与 `releases/latest/web-pwa/` 按原目录关系复制到 Linux 服务器。进入 `server/` 后执行下面一行，Compose 会启动网页和同步 API，并将 SQLite 保存在命名卷 `ledger-data`。

```sh
BIND_ADDRESS=127.0.0.1 docker compose up -d --build
```

从源码部署时，先在仓库根目录安装 Node.js 24 并执行 `npm ci`、`npm run build`，然后在**仓库根目录**执行同一条 Compose 命令。预构建发布包可跳过前端构建。

**Node.js 24** 也可以直接运行服务。以下命令适用于发布包根目录或已生成 `dist/` 的源码根目录。运行服务的用户需要对数据目录有写权限。

```sh
HOST=127.0.0.1 PORT=3939 DATA_DIR="$PWD/../miku-sync-data" node server/index.mjs
```

两种方式都可以先在服务器上执行 `curl http://127.0.0.1:3939/api/health`。本版应返回 `"ok":true` 和 `"version":"1.2.0"`。公网入口请使用 HTTPS，只开放反向代理的端口。例如，将实际域名指向服务器，在同机 Caddy 的配置中加入以下站点，再重载 Caddy。

```caddyfile
ledger.example.com {
    reverse_proxy 127.0.0.1:3939
}
```

用浏览器访问自己的 HTTPS 域名即可打开网页。桌面和 APK 在「账号与同步 → 同步服务器地址」填写该域名并点「测试连接」。数据库路径、持久卷和迁移操作见 [同步服务说明](server/README.md)。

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
| **设收入目标或换主题** | 在总览点「设定阶段目标」，选当前最近天数或自然月，首页会显示进度与差额。顶栏可切换「初音晴空」「初音霓虹」「极简素雅」三套主题。 |

### 同步与账号

账本先写入本地。首次登录会将当前本机账本合并到该账号，后续修改自动双向同步，也可点「立即同步」。断网时仍可记账，恢复连接后再同步即可。更换中心相当于连接另一套账号与数据库。

登录后，在「账号与同步」展开「修改密码」，输入原密码和至少 6 位的新密码。改密成功后，当前设备可继续同步，其他已登录设备需要用新密码重新登录。

### 对账、备份与恢复

- **给客户对账**　打开「数据备份」，选「最近 XX 天」或「全部历史记录」，再选一种接单类型或「全部类型」，点「导出 CSV」。CSV 含预计收款日期，Excel 和 WPS 可直接打开。近期天数跟随首页的统计周期。已删除但仍有历史记录的类型也可以单独导出。
- **换机或留存快照**　选择「导出 JSON 备份」，保存到可信的位置。文件包含完整记录、客户、备注、类型、模板及偏好，采用明文 JSON。换机前先导出，之后在新设备选「选择 JSON 备份」合并恢复。旧备份缺少预计日期的订单会显示「未设预计日」。同一记录按版本合并，备份中的删除标记也会生效。
- **迁移同步中心**　应用内 JSON 用于恢复账本内容。要同时迁移服务端账号和会话，请先停服，备份整个服务数据目录或 Docker 数据卷，再用相同配置恢复。

## 桌面快捷键

| 按键 | 操作 |
| --- | --- |
| `N` | 新建一笔接单 |
| `P` | 新建待收款，默认一周后到账 |
| `/` | 聚焦明细搜索，必要时先切到「接单记录」 |
| `S` | 立即同步，尚未登录时打开「账号与同步」 |
| `G` | 设置阶段收入目标 |
| `?` | 显示快捷键速查 |
| `Esc` | 关闭当前弹窗或收起移动导航 |

编辑输入框时可正常打字。弹窗正在保存时会等待操作完成。

## 本地开发与构建

使用 Node.js 24 和 npm，在仓库根目录执行命令。桌面发布需 Windows，Electron 固定为 `45.5.0`。

| 目的 | 命令 |
| --- | --- |
| 安装锁定依赖 | `npm ci` |
| 启动前端开发服务器 | `npm run dev` |
| 启动本地同步服务 | `node server/index.mjs` |
| 构建并启动 Electron | `npm run electron:dev` |
| 单元与集成测试 | `npm test` |
| 类型检查及生产构建 | `npm run build` |
| 同步 Android 网页资源 | 先运行 `npm run build`，再运行 `npx cap sync android` |
| 构建 Android 调试 APK | 配好 JDK 21 和 Android SDK，进入 `android/`，运行 `.\gradlew.bat assembleDebug`（Windows）或 `./gradlew assembleDebug`（Linux/macOS）。产物位于 `app/build/outputs/apk/debug/` |
| 生成 Windows 免安装包、网页和独立服务 | `npm run release:local` |

浏览器验收先执行 `npx playwright install chromium` 和 `npm run build`。表单、同步、旧版迁移及各轮视觉回归可分别运行以下脚本，截图保存到 `.qa-screenshots/`。迁移验收会读取本地 Git 标签 `v0.3.0`。最后一项需先生成 Windows 本地发布包。

```sh
node scripts/check-forms.mjs
node scripts/smoke-ui.mjs
node scripts/smoke-sync.mjs
node scripts/smoke-iteration3.mjs
node scripts/smoke-iteration4.mjs
node scripts/smoke-iteration5.mjs
node scripts/smoke-iteration6.mjs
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
server/                      HTTP / SQLite 同步中心、字段校验、Dockerfile
electron/                    桌面窗口、内置同步中心、受限 preload 接口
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
releases/latest/             windows/、web-pwa/、server/、启动脚本和版本说明
.qa-screenshots/、test-results/  视觉验收截图及隔离的测试数据
```
