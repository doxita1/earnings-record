import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { preview } from 'vite'

const root = fileURLToPath(new URL('../', import.meta.url))
const results = path.join(root, 'test-results')
mkdirSync(results, { recursive: true })
const run = mkdtempSync(path.join(results, 'release-smoke-'))
const temp = path.join(run, 'temp')
mkdirSync(temp)
for (const key of ['TEMP', 'TMP', 'TMPDIR']) process.env[key] = temp
const { chromium, _electron } = await import('playwright')
const release = path.join(root, 'releases/latest')
const childEnv = { ...process.env, APPDATA: path.join(run, 'roaming'), LOCALAPPDATA: path.join(run, 'local') }
mkdirSync(childEnv.APPDATA)
mkdirSync(childEnv.LOCALAPPDATA)

async function verifyPwa(outDir) {
  const server = await preview({
    configFile: false, root, base: '/ledger-qa/', build: { outDir },
    preview: { host: '127.0.0.1', port: 0, open: false },
  })
  let browser
  let serverClosed = false
  try {
    const url = `http://127.0.0.1:${server.httpServer.address().port}/ledger-qa/`
    browser = await chromium.launch({ env: childEnv })
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
    const page = await context.newPage()
    await page.goto(url)
    await page.getByRole('heading', { name: '收入总览' }).waitFor()
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller))
    const manifest = await page.evaluate(async () => {
      const href = document.querySelector('link[rel="manifest"]').href
      const data = await (await fetch(href)).json()
      return { startUrl: new URL(data.start_url, href).href, sizes: data.icons.map(icon => icon.sizes) }
    })
    assert.equal(manifest.startUrl, url)
    assert.deepEqual(manifest.sizes, ['192x192', '512x512'])
    await server.close()
    serverClosed = true
    await context.setOffline(true)
    const response = await page.reload()
    assert.equal(response?.fromServiceWorker(), true)
    await page.getByRole('heading', { name: '收入总览' }).waitFor()
    await page.getByRole('button', { name: '查看PPT单详情' }).click()
    await page.getByRole('heading', { name: 'PPT单', exact: true }).waitFor()
    console.log('PWA 已通过子目录安装资源、断网重载及离线页面切换验证。')
  } finally {
    await browser?.close()
    if (!serverClosed) await server.close()
  }
}

async function verifyDesktop() {
  const profile = path.join(run, 'desktop-profile')
  const launch = () => _electron.launch({
    executablePath: path.join(release, 'windows/MikuLedger.exe'),
    cwd: root, env: childEnv, args: ['--user-data-dir=' + profile],
  })
  const visibleWindow = async app => {
    const page = await app.firstWindow()
    await app.evaluate(async ({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0]
      if (!win.isVisible()) await new Promise(resolve => win.once('show', () => resolve()))
    })
    return page
  }
  let app = await launch()
  try {
    const page = await visibleWindow(app)
    await page.getByRole('heading', { name: '收入总览' }).waitFor()
    assert.equal(await page.title(), 'MikuLedger · 接单账本')
    assert.ok(page.url().startsWith('file:'))
    const hub = await page.evaluate(() => window.mikuDesktop.getSyncHubInfo())
    assert.equal(hub.running, true, hub.error)
    assert.equal(hub.localUrl, 'http://127.0.0.1:3939')
    const health = await (await fetch(hub.localUrl + '/api/health')).json()
    assert.equal(health.ok, true)
    assert.equal(health.version, '0.3.0')
    const home = await fetch(hub.localUrl)
    assert.equal(home.status, 200)
    assert.match(await home.text(), /MikuLedger/)
    await page.locator('.sync-entry').click()
    await page.getByRole('dialog').waitFor()
    mkdirSync(path.join(root, '.qa-screenshots'), { recursive: true })
    if(hub.lanUrls.length) await page.getByRole('img', { name: '手机访问二维码' }).waitFor()
    await page.screenshot({ path: path.join(root, '.qa-screenshots/desktop-sync-hub.png'), animations: 'disabled' })
    await page.getByRole('button', { name: '关闭弹窗' }).click()
    console.log('已验证发布 EXE 的内置服务和 PWA 首页：', hub.localUrl, health)
    const state = await app.evaluate(({ app, BrowserWindow, Menu }) => {
      const win = BrowserWindow.getAllWindows()[0]
      return {
        profile: app.getPath('userData'), bounds: win.getBounds(),
        minSize: win.getMinimumSize(), menuHidden: Menu.getApplicationMenu() === null,
      }
    })
    assert.equal(path.resolve(state.profile), profile)
    assert.deepEqual(state.minSize, [380, 640])
    assert.equal(state.menuHidden, true)
    assert.equal(state.bounds.width, 1280)
    assert.equal(state.bounds.height, 840)
    await page.getByRole('button', { name: '初音霓虹', exact: true }).click()
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'miku-dark')
    await page.getByRole('region', { name: '全部接单收入' }).getByRole('button', { name: '记一笔' }).click()
    await page.getByLabel('接单金额（元）').fill('73.39')
    await page.getByRole('button', { name: '保存记录' }).click()
    await page.locator('.hero-value').getByText('73.39', { exact: false }).waitFor()
    const bounds = await app.evaluate(({ BrowserWindow, screen }) => {
      const win = BrowserWindow.getAllWindows()[0]
      const { x, y } = screen.getPrimaryDisplay().workArea
      win.setBounds({ x: x + 32, y: y + 40, width: 890, height: 700 })
      return win.getNormalBounds()
    })
    await app.close()
    app = undefined
    const saved = JSON.parse(readFileSync(path.join(profile, 'window-state.json'), 'utf8'))
    assert.deepEqual(saved, { ...bounds, maximized: false })
    app = await launch()
    const reopened = await visibleWindow(app)
    await reopened.locator('.hero-value').getByText('73.39', { exact: false }).waitFor()
    assert.equal(await reopened.locator('html').getAttribute('data-theme'), 'miku-dark')
    assert.deepEqual(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds()), bounds)
    await reopened.screenshot({ path: path.join(run, 'desktop-reopened.png') })
    console.log('桌面版已通过 EXE 启动、窗口尺寸/位置恢复以及账目/主题跨进程持久化验证。')
  } finally {
    await app?.close()
  }
}

const webOnly = process.argv.includes('--web-only')
await verifyPwa(webOnly ? path.join(root, 'dist') : path.join(release, 'web-pwa'))
if (!webOnly) await verifyDesktop()
console.log('验收目录', run)
