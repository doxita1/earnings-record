import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { mockSupabase } from './mock-supabase.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const screenshots = path.join(root, '.qa-screenshots')
const temp = path.join(root, 'test-results', 'ui-temp')
for (const folder of [screenshots, temp]) mkdirSync(folder, {recursive: true})
for (const key of ['TMP', 'TEMP', 'TMPDIR']) process.env[key] = temp
const { chromium } = await import('playwright')
const { preview } = await import('vite')
const server = process.argv[2] ? undefined : await preview({
  configFile: false, root, preview: {host: '127.0.0.1', port: 0, open: false},
})
const target = process.argv[2] ?? 'http://127.0.0.1:' + server.httpServer.address().port + '/'
let browser
try {
  browser = await chromium.launch({headless: true, env: {...process.env, LOCALAPPDATA: temp, APPDATA: temp}})
  for (const [name, width, height] of [['desktop', 1440, 900], ['mobile', 390, 844]]) {
    const context = await browser.newContext({serviceWorkers: 'block', viewport: {width, height}, locale: 'zh-CN', timezoneId: 'Asia/Shanghai', isMobile: name === 'mobile', hasTouch: name === 'mobile'})
    const cloud = mockSupabase()
    await cloud.install(context, target)
    const page = await context.newPage()
    const pageErrors = []
    page.on('pageerror', e => pageErrors.push(e.message))
    await page.goto(target)
    const snap = async (view) => {
      await page.evaluate(() => window.scrollTo(0, 0))
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, view + ' 页面横向溢出')
      if (name === 'mobile') {
        const small = await page.locator('button:visible').evaluateAll(buttons => buttons.filter(b => {
          const rect = b.getBoundingClientRect()
          return rect.width < 43.99 || rect.height < 43.99
        }).map(b => b.title || b.textContent))
        assert.deepEqual(small, [], view + ' 触控区小于 44px')
      }
      await page.screenshot({path: path.join(screenshots, name + '-' + view + '.png'), animations: 'disabled'})
    }
    const overviewValue = page.locator('.hero-value')
    await overviewValue.getByText('0.00', {exact: false}).waitFor()
    assert.equal(await page.locator('.type-card').count(), 3)
    await snap('overview-empty')
    await page.getByRole('button', {name: '7天', exact: true}).click()
    await page.getByText('最近 7 天 · 全部接单总收入', {exact: true}).waitFor()
    const custom = page.getByRole('textbox', {name: '自定义最近天数'})
    await custom.fill('45')
    await custom.press('Enter')
    await page.getByText('最近 45 天 · 全部接单总收入', {exact: true}).waitFor()
    await page.getByRole('button', {name: '初音霓虹', exact: true}).click()
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'miku-dark')
    await page.reload()
    await page.getByText('最近 45 天 · 全部接单总收入', {exact: true}).waitFor()
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'miku-dark')
    await page.getByRole('button', {name: '极简素雅'}).click()
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'minimal')
    await page.getByRole('button', {name: '初音晴空'}).click()
    await page.getByRole('button', {name: '30天', exact: true}).click()
    await page.getByRole('button', {name: '体验演示数据'}).click()
    await overviewValue.getByText('5,480.00', {exact: false}).waitFor()
    await page.locator('.toast').waitFor({state: 'detached'})
    await snap('overview')
    await page.getByRole('button', {name: '查看PPT单详情'}).click()
    await page.locator('.detail-primary > strong').getByText('1,130.00', {exact: false}).waitFor()
    await page.locator('.detail-secondary > strong').getByText('5,480.00', {exact: false}).waitFor()
    assert.equal(await page.locator('.record-row').count(), 2)
    await snap('detail')
    await page.getByRole('button', {name: '今天', exact: true}).click()
    assert.equal(await page.locator('.record-row').count(), 1)
    await page.getByRole('button', {name: '清除筛选', exact: true}).click()
    await page.getByRole('button', {name: '返回所有接单类型'}).click()
    await page.getByRole('button', {name: '初音霓虹'}).click()
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'miku-dark')
    await snap('dark')
    if (name === 'mobile') {
      await custom.fill('365000')
      await page.getByText('最近 365000 天 · 全部接单总收入', {exact: true}).waitFor()
      await custom.fill('0')
      await custom.press('Enter')
      await page.getByRole('alert').filter({hasText: '请输入有效日期范围内的正整数'}).waitFor()
      await page.getByRole('button', {name: '30天', exact: true}).click()
      for (const name of ['PPT单', '小程序单', '设计单']) {
        await page.getByTitle('编辑' + name, {exact: true}).click()
        const dialog = page.getByRole('dialog')
        await dialog.getByRole('button', {name: '删除类型'}).click()
        await dialog.getByRole('button', {name: '确认删除'}).click()
        await dialog.waitFor({state: 'hidden'})
      }
      assert.equal(await page.locator('.type-card').count(), 0)
      assert.match(await overviewValue.innerText(), /5,480\.00/)
      await page.locator('.hero-add').click()
      const dialog = page.getByRole('dialog')
      await dialog.getByLabel('类型名称').fill('配音单')
      await dialog.getByRole('button', {name: '创建类型'}).click()
      await dialog.getByRole('button', {name: '配音单', exact: true}).waitFor()
      assert.equal(await dialog.getByRole('button', {name: '配音单', exact: true}).getAttribute('aria-pressed'), 'true')
      await dialog.getByLabel('接单金额（元）').fill('0.01')
      await dialog.getByRole('button', {name: '保存记录'}).click()
      await overviewValue.getByText('5,480.01', {exact: false}).waitFor()
    }
    assert.deepEqual(pageErrors, [])
    assert.deepEqual(cloud.errors, [])
    await context.close()
    console.log(name, width + '×' + height, '首页、主题、周期、演示账本、双维统计和筛选通过')
  }
} finally { await browser?.close(); await server?.close() }
