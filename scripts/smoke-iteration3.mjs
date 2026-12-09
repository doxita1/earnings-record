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
const cloud = mockSupabase({ now: () => new Date('2026-12-08T10:20:00Z') })
let browser
try {
  browser = await chromium.launch({headless: true, env: {...process.env, LOCALAPPDATA: temp, APPDATA: temp}})
  for (const [name, width, height] of [['desktop', 1440, 900], ['mobile', 390, 844]]) {
    const context = await browser.newContext({serviceWorkers: 'block', viewport: {width, height}, locale: 'en-US', timezoneId: 'Asia/Shanghai', isMobile: name === 'mobile', hasTouch: name === 'mobile'})
    await cloud.install(context, target)
    const page = await context.newPage()
    const pageErrors = []
    page.on('pageerror', e => pageErrors.push(e.message))
    page.setDefaultTimeout(5000)
    await page.clock.setFixedTime(new Date('2026-12-08T10:00:00Z'))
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
      await page.screenshot({path: path.join(screenshots, name + '-' + view + '.png'), animations: 'disabled', style: '.toasts{visibility:hidden}'})
    }
    const button = name => page.getByRole('button', {name, exact:true})
    await button('体验演示数据').click()
    await page.locator('.hero-value').getByText('5,480.00',{exact:false}).waitFor()
    await page.getByLabel('收入趋势柱状图').waitFor()
    const custom=page.getByRole('textbox',{name:'自定义最近天数'})
    for(const days of [90,365,30]){await custom.fill(String(days));await custom.press('Enter');await page.locator('.trend .panel-heading').getByText('最近 '+days+' 天').waitFor();assert.ok(await page.locator('.trend svg g').count()<=30)}
    await button(name==='mobile'?'日历':'日历账本').click()
    await button('2026-12-07').click()
    await snap('calendar')
    for(const [theme,id] of [['初音霓虹','miku-dark'],['极简素雅','minimal'],['初音晴空','miku-light']]){await button(theme).click();await page.waitForFunction(id=>document.documentElement.dataset.theme===id,id);if(id!=='miku-light')await snap('calendar-'+id)}
    await button('为这一天记一笔').click()
    assert.equal(await page.getByLabel('具体日期').inputValue(),'2026-12-07')
    await page.getByLabel('接单金额（元）').fill('88.10')
    await page.locator('.lm-disclosure').click()
    await page.getByLabel('简短标题').fill('验收补录')
    await page.getByRole('dialog').getByRole('button',{name:'待收款（预收）',exact:true}).click()
    await button('保存待收').click()
    await page.locator('.cal-detail').getByText('验收补录').waitFor()
    if(name==='mobile')await button('展开导航').click()
    await button('数据备份').click()
    await snap('data-modal')
    const download = async label => {const received=page.waitForEvent('download');await button(label).click();return await received}
    await page.getByLabel('导出范围').selectOption('all')
    const csv=await download('导出 CSV')
    const {readFile}=await import('node:fs/promises')
    const bytes=await readFile(await csv.path());assert.equal(bytes.subarray(0,3).toString('hex'),'efbbbf');assert.ok(bytes.toString().includes('验收补录'))
    const json=await download('导出 JSON 备份');assert.equal(json.suggestedFilename(),'MikuLedger-backup-2026-12-08.json')
    const backup=JSON.parse(await readFile(await json.path(),'utf8'))
    const upload=content=>page.getByLabel('选择 JSON 备份').setInputFiles({name:'backup.json',mimeType:'application/json',buffer:Buffer.from(content)})
    await upload('{}');await page.getByRole('alert').waitFor()
    const order=backup.orders.find(order=>order.title==='验收补录');order.title='恢复验证';order.updatedAt='2026-12-09T00:00:00.000Z'
    await upload(JSON.stringify(backup));await page.locator('.cal-detail').getByText('恢复验证').waitFor()
    await button(name==='mobile'?'记录':'接单记录').click()
    const search=page.getByLabel('搜索记录');await search.waitFor();if(name==='desktop'){await page.keyboard.press('/');assert.ok(await search.evaluate(el=>el===document.activeElement))}
    await search.fill('恢复验证');await page.locator('.filter-pills').getByText('待结算',{exact:true}).click()
    assert.match(await page.locator('.search-tools strong').innerText(),/共 1 单.*88.10/)
    await page.locator('.filter-pills').getByText('已收款',{exact:true}).click();await page.getByText('没有符合条件的记录').waitFor()
    await page.evaluate(()=>location.hash='#/overview');await button('查看PPT单详情').click();await page.getByLabel('收入趋势柱状图').waitFor();await snap('detail-trend')
    const last=page.locator('.trend svg g').last();await last.click();if(name==='mobile')await button('查看当天记录').click();assert.equal(await page.getByLabel('筛选具体日期').inputValue(),'2026-12-08')
    if(name==='desktop'){
      await page.evaluate(()=>localStorage.setItem('miku-ledger.sync.v2',JSON.stringify({user:{id:'qa',username:'qa',displayName:'验收'},serverUrl:'https://old.example.test',token:'a'.repeat(64),lastServerSeq:98})))
      await page.reload()
      await button('账号与同步').click()
      await button('登录并同步').waitFor()
      await button('注册').click()
      await page.getByLabel('邮箱', {exact:true}).fill('locale@example.test')
      await page.getByLabel('密码', {exact:true}).fill('sample-password')
      await button('注册并同步').click()
      await page.getByRole('dialog').getByText(/2026\/12\/08 18:20:00/).waitFor()
    }
    assert.deepEqual(pageErrors,[]);assert.deepEqual(cloud.errors,[]);await context.close();console.log(name+' iteration 3 passed')
  }
}finally{await browser?.close();await server?.close()}
