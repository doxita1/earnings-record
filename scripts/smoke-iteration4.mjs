import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createSyncServer } from '../server/syncServer.mjs'
import { mockSupabase } from './mock-supabase.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const screenshots = path.join(root, '.qa-screenshots')
const temp = path.join(root, 'test-results', 'iteration4')
for (const directory of [screenshots, temp]) mkdirSync(directory, { recursive: true })
for (const key of ['TMP', 'TEMP', 'TMPDIR']) process.env[key] = temp
const { chromium } = await import('playwright')
const hub = await createSyncServer({ port: 0, dbPath: ':memory:', staticDir: path.join(root, 'dist') })
let browser

async function verifyLayout(page, mobile) {
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), page.viewportSize().width, '页面水平溢出')
  if (!mobile) return
  const targets = await page.locator('button:visible,[role=button]:visible').evaluateAll(items => items.filter(item => {
    const rect = item.getBoundingClientRect()
    return rect.width < 43.99 || rect.height < 43.99
  }).map(item => item.getAttribute('aria-label') || item.title || item.textContent))
  assert.deepEqual(targets, [], '手机按钮触控区域小于 44px')
}

async function screenshot(page, mobile, view) {
  await verifyLayout(page, mobile)
  const name = (mobile ? 'mobile' : 'desktop') + '-v1-' + view + '.png'
  await page.screenshot({ path: path.join(screenshots, name), animations: 'disabled', style: '.toasts{visibility:hidden}' })
}

async function exerciseLedger(mobile) {
  const width = mobile ? 390 : 1440, height = mobile ? 844 : 900
  const context = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile,
    serviceWorkers: 'block', timezoneId: 'Asia/Shanghai', locale: 'zh-CN' })
  const cloud = mockSupabase()
  await cloud.install(context, hub.localUrl)
  const page = await context.newPage()
  if (mobile) await page.emulateMedia({ reducedMotion: 'reduce' })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.setDefaultTimeout(7000)
  const button = name => page.getByRole('button', { name, exact: true })
  const dialog = page.getByRole('dialog')
  const dialogButton = name => dialog.getByRole('button', { name, exact: true })
  const top = () => page.evaluate(() => window.scrollTo(0, 0))
  const templateChip = title => dialog.getByRole('button', { name: new RegExp(title + '.*¥') })
  const showMore = () => dialog.getByRole('button', { name: /更多信息/ }).click()
  const closeForm = () => dialog.waitFor({ state: 'hidden' })
  const add = () => page.locator(mobile ? '.bottom-add' : '.hero-add').click()

  await page.clock.setFixedTime(new Date('2026-12-08T10:00:00Z'))
  await page.goto(hub.localUrl)
  await button('体验演示数据').click()
  await page.locator('.hero-value').getByText('5,480.00', { exact: false }).waitFor()
  await top()
  if (mobile) {
    const brand = await page.locator('.mobile-brand .brand').boundingBox()
    const cloud = await page.locator('.sync-mobile').boundingBox()
    const gap = cloud.x - (brand.x + brand.width)
    assert.ok(gap >= 12, '品牌至同步按钮的间距 ' + gap)
    console.log('手机品牌到云同步热区间距', gap, 'px')
  } else {
    await page.keyboard.press('?')
    for (const key of ['N', 'S', '/', 'G', 'Esc']) await dialog.locator('kbd').getByText(key, { exact: true }).waitFor()
    await screenshot(page, mobile, 'shortcuts')
    await page.keyboard.press('Escape')
    await button('快捷键').click()
    await page.mouse.click(8, 8)
    await closeForm()
    await page.keyboard.press('/')
    await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '搜索记录')
    await page.keyboard.type('g?n/s')
    assert.equal(await page.getByLabel('搜索记录').inputValue(), 'g?n/s')
    await button('收入总览').click()
    await page.keyboard.press('s')
    await dialog.waitFor()
    await page.keyboard.press('Escape')
  }

  if (mobile) await button('设定阶段目标').click()
  else await page.keyboard.press('g')
  await dialogButton('¥10,000').click()
  assert.equal(await page.getByLabel('目标金额（元）').inputValue(), '10000')
  await page.getByLabel('目标金额（元）').fill('6300')
  if (!mobile) await screenshot(page, mobile, 'goal-settings')
  await dialogButton('保存目标').click()
  await closeForm()
  const bar = page.getByRole('progressbar')
  assert.equal(await bar.getAttribute('aria-valuenow'), '87')
  const createTemplate = async (title, amount, type, client, note, status) => {
    await add()
    await page.getByLabel('接单金额（元）').fill(amount)
    await dialogButton(type).click()
    await showMore()
    await page.getByLabel('简短标题').fill(title)
    await dialogButton(client).click()
    assert.equal(await page.getByLabel('客户名称').inputValue(), client)
    await page.getByLabel('备注', { exact: true }).fill(note)
    await dialogButton(status).click()
    await page.getByLabel('存为常用模板').check()
    assert.equal(await page.getByLabel('模板名称').inputValue(), title)
    await dialogButton(status === '已收款' ? '保存记录' : '保存待收').click()
    await closeForm()
  }
  await createTemplate('PPT 精修', '300', 'PPT单', '晴空工作室', '统一封面与母版', '待收款（预收）')
  await createTemplate('海报排版', '220', '设计单', '方格设计', '交付印刷文件', '已收款')
  await top()
  assert.match(await page.locator('.hero-goal').innerText(), /还差 ¥300.00/)
  await screenshot(page, mobile, 'overview-goal')
  if (!mobile) await page.keyboard.press('n')
  else await add()
  await dialogButton('昨天').click()
  await templateChip('PPT 精修').click()
  assert.equal(await page.getByLabel('接单金额（元）').inputValue(), '300')
  assert.equal(await dialogButton('PPT单').getAttribute('aria-pressed'), 'true')
  assert.equal(await page.getByLabel('具体日期').inputValue(), '2026-12-07')
  await screenshot(page, mobile, 'order-templates')
  await showMore()
  assert.equal(await page.getByLabel('简短标题').inputValue(), 'PPT 精修')
  assert.equal(await page.getByLabel('客户名称').inputValue(), '晴空工作室')
  assert.equal(await page.getByLabel('备注', {exact:true}).inputValue(), '统一封面与母版')
  assert.equal(await dialogButton('待收款（预收）').getAttribute('aria-pressed'), 'true')
  if (mobile) {
    await page.getByLabel('客户名称').evaluate(el => el.closest('.lm-extra-fields').scrollIntoView({block:'start'}))
    await screenshot(page, mobile, 'history-clients')
  }
  await dialogButton('保存待收').click()
  await closeForm()
  await page.locator('.goal-reached').waitFor()
  assert.equal(await bar.getAttribute('aria-valuenow'), '100')
  const motion = await page.locator('.equalizer.feedback rect').first().evaluate(el => getComputedStyle(el).animationName)
  assert.equal(motion, mobile ? 'none' : 'income-beat')
  await button('初音霓虹').click()
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'miku-dark')
  await top()
  await screenshot(page, mobile, 'dark-goal-reached')
  await page.locator('.hero-goal').click()
  await dialogButton('自然月（本月）').click()
  await dialogButton('¥5,000').click()
  await dialogButton('保存目标').click()
  await closeForm()
  assert.match(await page.locator('.hero-goal').innerText(), /本月目标[\s\S]*还差 ¥530.00/)
  await button('极简素雅').click()
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'minimal')
  await top()
  await screenshot(page, mobile, 'minimal-month')
  await page.locator('.hero-goal').click()
  await dialogButton('清除目标').click()
  await button('设定阶段目标').waitFor()
  await button('初音晴空').click()

  await add()
  await page.getByLabel('接单金额（元）').fill('88')
  await dialogButton('管理模板').click()
  await dialogButton('编辑模板 海报排版').click()
  await page.getByLabel('模板名称').fill('印刷海报')
  await page.getByLabel('接单金额（元）').fill('260')
  await dialogButton('保存模板').click()
  await dialogButton('删除模板 PPT 精修').click()
  await dialogButton('确认删除').click()
  await dialogButton('返回记账').click()
  assert.equal(await page.getByLabel('接单金额（元）').inputValue(), '88')
  assert.equal(await templateChip('PPT 精修').count(), 0)
  await templateChip('印刷海报').click()
  assert.equal(await page.getByLabel('接单金额（元）').inputValue(), '260')
  await dialogButton('取消').click()
  await button('查看PPT单详情').click()
  await page.getByRole('heading', {name:'接单明细'}).waitFor()
  const search = page.getByPlaceholder('搜索标题、客户、备注', {exact:true})
  if (mobile) {
    const detail = await button('查看当天记录').boundingBox()
    const previous = await button('较早日期').boundingBox()
    const next = await button('较晚日期').boundingBox()
    assert.ok(detail.x + detail.width <= previous.x && previous.x + previous.width <= next.x)
    assert.ok(Math.abs(detail.y + detail.height/2 - next.y - next.height/2) <= 1)
    const footer = await page.locator('.trend-footer').boundingBox()
    assert.ok(Math.abs(detail.x - footer.x - (footer.x + footer.width - next.x - next.width)) <= 1)
    await button('较早日期').click()
    await button('较晚日期').click()
    await top()
    await screenshot(page, mobile, 'trend-controls')
    await page.locator('.records-panel').evaluate(el => el.scrollIntoView({block:'start'}))
  } else {
    assert.ok((await search.boundingBox()).width >= 220)
    await top()
  }
  await screenshot(page, mobile, 'detail-fixed')
  await search.fill('统一封面')
  assert.match(await page.locator('.search-tools strong').innerText(), /共 2 单.*600.00/)
  assert.deepEqual(errors, [])
  assert.deepEqual(cloud.errors, [])
  console.log((mobile ? '390×844' : '1440×900') + ' 模板、客户、目标、主题、快捷键和布局通过')
  await context.close()
}

try {
  browser = await chromium.launch({ env: { ...process.env, APPDATA: temp, LOCALAPPDATA: temp } })
  await exerciseLedger(false)
  await exerciseLedger(true)
} finally {
  await browser?.close()
  await hub.close()
}
