// Local test. All requests are intercepted, including the lead endpoint.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
async function run() {
  const browser = await chromium.launch()
  try {
    for (const [site, channel] of [['pro','callback'], ['zerkala','invite']]) {
      const page = await browser.newPage()
      let posts = 0
      await page.route('**/*', route => {
        if (route.request().url().endsWith('/contact.js')) return route.fulfill({ path: 'public/w/contact.js', contentType: 'text/javascript' })
        if (route.request().method() === 'POST') return route.fulfill({ status: ++posts === 1 ? 500 : 200, json: { ok: posts > 1 } })
        return route.fulfill({contentType:'text/html', body:'<script>window.events=[];window.ym=(...args)=>events.push(args)</script><script src="/w/contact.js" data-endpoint="https://test.invalid/api" data-site="'+site+'" data-metrika="123456" data-policy="/policy"></script>'})
      })
      await page.goto('https://test.invalid/')
      await page.evaluate(c => window.mgContact.open(c), channel)
      const tel = page.locator('input[name=phone]')
      await tel.fill('79000000000')
      await tel.fill('79000000001')
      await page.locator('button.send').click()
      assert.equal(posts, 0)
      await page.locator('input[name=consent]').check()
      await page.locator('button.send').click()
      await page.waitForFunction(() => events.some(a => JSON.stringify(a).includes('error')), null, {timeout:3000})
      await page.locator('button.send').click()
      await page.waitForFunction(() => events.some(a => a[2] === 'lead_form'), null, {timeout:3000})
      const events = await page.evaluate(() => window.events)
      assert.equal(posts,2)
      assert.deepEqual(events.filter(e => e[1] === 'params'), ['started','ready','submitted','error','accepted'].map(k => [123456,'params',{mg_form_v1:{[channel]:{[k]:1}}}]))
      assert(!JSON.stringify(events).includes('790000'))
      console.log(site, channel, 'OK')
    }
  } finally { await browser.close() }
}
run().then(quiz).catch(e => { console.error(e); process.exitCode = 1 })

// Requires npm run build:static in sites/pro.
async function quiz() {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: {width:390,height:844} })
    page.setDefaultTimeout(4000)
    let posts = 0
    await page.addInitScript(() => { window.events = []; window.ym = (...a) => window.events.push(a) })
    await page.route('**/*', route => {
      const url = new URL(route.request().url())
      if (url.pathname === '/api/configurator/lead') {
        posts++
        return route.fulfill({ json:{ ok:true } })
      }
      if (url.hostname !== 'test.invalid' || (url.pathname !== '/' && !url.pathname.endsWith('.js') && !url.pathname.endsWith('.css'))) return route.abort()
      return route.fulfill({path:'sites/pro/out'+(url.pathname === '/' ? '/index.html' : url.pathname)})
    })
    await page.goto('https://test.invalid/')
    const quiz = page.locator('div.scroll-mt-32').filter({ has:page.locator('button[aria-pressed]') }).last()
    for (let i=0; i<6 && !await page.getByText('Показать цену',{exact:true}).count(); i++) {
      await quiz.locator('button[aria-pressed]').first().click()
      await page.waitForTimeout(420)
    }
    await page.getByText('Показать цену',{exact:true}).first().click()
    await page.locator('input[name=phone]').fill('79000000000')
    await page.locator('form button[type=submit]').click()
    assert.equal(posts,0)
    await page.locator('input[name=consent]').check()
    await page.locator('form button[type=submit]').click()
    await page.getByText('Заявка отправлена',{exact:true}).waitFor()
    assert.equal(posts,1)
    const calls = await page.evaluate(() => window.events)
    assert.deepEqual(calls.filter(a => a[1]==='params').map(a=>Object.keys(a[2].mg_form_v1.quiz)[0]),['started','ready','submitted','accepted'])
    assert(!JSON.stringify(calls).includes('790000'))
    console.log('quiz OK')
  } finally { await browser.close() }
}
