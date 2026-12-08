import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createSyncServer } from '../server/syncServer.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const screenshots = path.join(root, '.qa-screenshots')
const temp = path.join(root, 'test-results', 'sync-temp')
for (const folder of [screenshots, temp]) mkdirSync(folder, { recursive: true })
for (const key of ['TEMP', 'TMP', 'TMPDIR']) process.env[key] = temp
const { chromium } = await import('playwright')
const hub = await createSyncServer({ port: 0, dbPath: ':memory:', staticDir: path.join(root, 'dist') })
let browser
try {
  browser = await chromium.launch()
  for (const mobile of [false, true]) {
    const context = await browser.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 }, isMobile: mobile, hasTouch: mobile })
    const page = await context.newPage()
    await page.goto(hub.localUrl)
    await page.locator(mobile ? '.sync-mobile' : '.sync-entry').click()
    if (!mobile) await page.getByRole('button', { name: '注册', exact: true }).click()
    await page.getByLabel('用户名').fill('双端测试')
    await page.getByLabel('密码', { exact: true }).fill('secret123')
    await page.waitForFunction(origin => document.querySelector('input[type=url]')?.value === origin, hub.localUrl)
    await page.getByRole('button', { name: mobile ? '登录并同步' : '注册并同步' }).click()
    await page.getByRole('heading', { name: '双端测试 · 已同步' }).waitFor()
    await page.screenshot({ path: path.join(screenshots, (mobile ? 'mobile' : 'desktop') + '-sync-modal.png') })
    await page.getByRole('button', { name: '关闭弹窗' }).click()
    if (!mobile) {
      await context.setOffline(true)
      await page.getByRole('region', { name: '全部接单收入' }).getByRole('button', { name: '记一笔' }).click()
      await page.getByLabel('接单金额（元）').fill('73.39')
      const pushed = page.waitForResponse(async res => res.url().endsWith('/api/sync') && res.status() === 200 && (await res.json()).changes.orders.some(order => order.amountCents === 7339))
      await page.getByRole('button', { name: '保存记录' }).click()
      await page.locator('.sync-entry').getByText('待同步').waitFor()
      await context.setOffline(false)
      await pushed
    }
    assert.match(await page.locator('.hero-value').innerText(), /73\.39/)
    await context.close()
  }
  console.log('真实双端注册、自动推送、手机登录拉取及弹窗截图通过。')
} finally { await browser?.close(); await hub.close() }
