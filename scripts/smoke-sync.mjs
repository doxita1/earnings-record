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
const { expect } = await import('playwright/test')
const hub = await createSyncServer({ port: 0, dbPath: ':memory:', staticDir: path.join(root, 'dist') })
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const synced = page => page.getByRole('heading', { name: '双端测试 · 已同步' })
const errors = []

async function signIn(browser, mobile) {
  const context = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    isMobile: mobile, hasTouch: mobile, locale: 'zh-CN',
  })
  const page = await context.newPage()
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(hub.localUrl)
  await page.locator(mobile ? '.sync-mobile' : '.sync-entry').click()
  if (!mobile) await button(page, '注册').click()
  await page.getByLabel('用户名').fill('双端测试')
  await page.getByLabel('密码', { exact: true }).fill('secret123')
  await expect(page.getByLabel('服务器 URL')).toHaveValue(hub.localUrl)
  await button(page, mobile ? '登录并同步' : '注册并同步').click()
  await synced(page).waitFor()
  const name = (mobile ? 'mobile' : 'desktop') + '-v1-sync-modal.png'
  await page.screenshot({ path: path.join(screenshots, name) })
  await button(page, '关闭弹窗').click()
  return page
}

async function syncNow(page, mobile) {
  await page.locator(mobile ? '.sync-mobile' : '.sync-entry').click()
  await Promise.all([
    page.waitForResponse(res => res.url().endsWith('/api/sync') && res.status() === 200),
    button(page.getByRole('dialog'), '立即同步').click(),
  ])
  await synced(page).waitFor()
  await button(page, '关闭弹窗').click()
}

async function verifyTemplate(page, expected) {
  await page.locator('.hero-add').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByTitle(expected.name, { exact: true }).click()
  await dialog.getByRole('button', { name: /更多信息/ }).click()
  assert.equal(await dialog.getByLabel('接单金额（元）').inputValue(), expected.amount)
  assert.equal(await button(dialog, expected.type).getAttribute('aria-pressed'), 'true')
  assert.equal(await dialog.getByLabel('简短标题').inputValue(), expected.title)
  assert.equal(await dialog.getByLabel('客户名称').inputValue(), expected.client)
  assert.equal(await dialog.getByLabel('备注').inputValue(), expected.note)
  assert.equal(await button(dialog, expected.status).getAttribute('aria-pressed'), 'true')
  return dialog
}

const original = { name: '提案尾款', amount: '73.39', type: '设计单', title: '封面精修',
  client: '海岸工作室', note: '含一次返修', status: '待收款（预收）' }
const revised = { name: '提案精修', amount: '95.50', type: 'PPT单', title: '演示文稿精修',
  client: '晴空工作室', note: '含两次返修', status: '已收款' }

let browser
try {
  browser = await chromium.launch({ env: { ...process.env, LOCALAPPDATA: temp, APPDATA: temp } })
  const desktop = await signIn(browser, false)
  await desktop.context().setOffline(true)
  await desktop.locator('.hero-add').click()
  const editor = desktop.getByRole('dialog')
  await editor.getByLabel('接单金额（元）').fill(original.amount)
  await button(editor, original.type).click()
  await editor.getByRole('button', { name: /更多信息/ }).click()
  await editor.getByLabel('简短标题').fill(original.title)
  await editor.getByLabel('客户名称').fill(original.client)
  await editor.getByLabel('备注').fill(original.note)
  await button(editor, original.status).click()
  await editor.getByLabel('存为常用模板').check()
  await editor.getByLabel('模板名称').fill(original.name)
  await button(editor, '保存待收').click()
  await button(desktop, '设定阶段目标').click()
  await button(editor, '¥3,000').click()
  await button(editor, '自然月（本月）').click()
  await button(editor, '保存目标').click()
  await desktop.locator('.sync-entry').getByText('待同步').waitFor()
  const pushed = desktop.waitForResponse(async res => {
    if (!res.url().endsWith('/api/sync') || res.status() !== 200) return false
    const { changes } = await res.json()
    return changes.orders.some(order => order.amountCents === 7339)
      && changes.templates.some(template => template.name === original.name)
      && changes.settings.some(settings => settings.goalCents === 300000 && settings.goalScope === 'month')
  })
  await desktop.context().setOffline(false)
  await pushed
  const phone = await signIn(browser, true)
  assert.match(await phone.locator('.hero-value').innerText(), /73\.39/)
  assert.equal(await phone.getByRole('progressbar', { name: '本月目标进度' }).getAttribute('aria-valuenow'), '2.4')
  assert.match(await phone.locator('.hero-goal').innerText(), /还差 ¥2,926\.61/)

  const phoneEditor = await verifyTemplate(phone, original)
  await button(phoneEditor, '管理模板').click()
  await button(phoneEditor, '编辑模板 ' + original.name).click()
  await phoneEditor.getByLabel('模板名称').fill(revised.name)
  await phoneEditor.getByLabel('接单金额（元）').fill(revised.amount)
  await button(phoneEditor, revised.type).click()
  await phoneEditor.getByLabel('简短标题').fill(revised.title)
  await phoneEditor.getByLabel('客户名称').fill(revised.client)
  await phoneEditor.getByLabel('备注').fill(revised.note)
  await button(phoneEditor, revised.status).click()
  await button(phoneEditor, '保存模板').click()
  await button(phoneEditor, '编辑模板 ' + revised.name).waitFor()
  await button(phoneEditor, '关闭弹窗').click()
  await phone.getByTitle('修改阶段目标').click()
  await phoneEditor.getByLabel('目标金额（元）').fill('50')
  await button(phoneEditor, '当前周期（最近 30 天）').click()
  await button(phoneEditor, '保存目标').click()
  await syncNow(phone, true)
  await syncNow(desktop, false)
  await desktop.getByText('目标已达成').waitFor()
  assert.equal(await desktop.getByRole('progressbar', { name: '最近 30 天目标进度' }).getAttribute('aria-valuenow'), '100')
  await verifyTemplate(desktop, { ...revised, amount: '95.5' })
  await button(editor, '关闭弹窗').click()

  await phone.locator('.hero-add').click()
  await button(phoneEditor, '管理模板').click()
  await button(phoneEditor, '删除模板 ' + revised.name).click()
  await button(phoneEditor, '确认删除').click()
  await phoneEditor.getByText('暂无常用模板').waitFor()
  await button(phoneEditor, '关闭弹窗').click()
  await phone.getByTitle('修改阶段目标').click()
  await button(phoneEditor, '清除目标').click()
  await syncNow(phone, true)
  await syncNow(desktop, false)
  await button(desktop, '设定阶段目标').waitFor()
  await desktop.locator('.hero-add').click()
  await editor.getByLabel('接单金额（元）').waitFor()
  assert.equal(await editor.getByRole('region', { name: '常用模板' }).count(), 0)
  assert.match(await desktop.locator('.hero-value').innerText(), /73\.39/)
  assert.deepEqual(errors, [])
  console.log('双设备验证通过：离线录单与模板自动推送、模板全字段与自然月目标拉取、手机编辑回传、达标、模板删除与目标清除均已跨端核对。')
} finally { await browser?.close(); await hub.close() }
