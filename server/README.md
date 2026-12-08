# MikuLedger 同步服务 · 1.1.0

两台设备须选择同一个服务器并登录同一个账号。不同中心的账号和数据库相互独立。二维码只包含网址，不含密码或令牌。

- **局域网 / VPS（Node 24）**：运行 `node server/index.mjs`。网页取自同级 `dist` 或发布包 `web-pwa`；手机连同一 Wi-Fi，打开终端显示的地址。Windows 防火墙仅对可信专用网络放行。HTTP 明文不能保护密码或账本，不要在不可信网络使用。局域网 HTTP 不提供 Service Worker 离线缓存，离线打开请用 APK 或 HTTPS PWA。
- **Docker**：源码根目录运行 `npm ci && npm run build`、`docker compose up -d --build`。发布包则进入 `server` 目录直接运行 `docker compose up -d --build`。SQLite 使用持久卷。VPS 请在前面配置 HTTPS 反向代理，不要直接向公网开放 3939。
- **Railway / Render**：用仓库的 `server` 作为服务根目录、选择 Dockerfile，挂持久磁盘到 `/data`（需可写），单实例部署，使用平台 HTTPS 域名。平台端口读取 `PORT`。此方式默认部署 API，客户端填该域名；要同域托管网页，把构建的 `dist` 挂到 `STATIC_DIR`。
- **配置 / 验收**：`HOST`、`PORT`、`DATA_DIR`、`STATIC_DIR` 可覆盖；访问 `/api/health`。备份时停服务后复制整个数据目录。公网开放注册前请设置反代限流和访问策略。
