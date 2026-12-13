import { chromium } from 'playwright'
const browser = await chromium.launch()
const out = {}
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
const page = await ctx.newPage()
const requests = []
page.on('request', (r) => requests.push(r.url()))
const errors = []
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
await page.goto('http://127.0.0.1:4199/SokeriCycle/', { waitUntil: 'networkidle' })
out.landing = await page.evaluate(() => {
  const pill = document.querySelector('.family-link')
  const demo = [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Explore with demo data'))
  return { pill: pill ? getComputedStyle(pill).display : null, demo: Boolean(demo), h: document.documentElement.scrollHeight }
})
out.google = requests.filter((u) => u.includes('google'))
await page.screenshot({ path: 'C:/Users/Erdal Birinci/AppData/Local/Temp/cycle-landing-390.png' })
// open demo
await page.getByRole('button', { name: 'Explore with demo data' }).first().click()
await page.waitForTimeout(1200)
out.demo = await page.evaluate(() => ({
  url: location.hash,
  banner: document.querySelector('.app-banner--demo')?.textContent?.trim() ?? null,
  h1: document.querySelector('h1')?.textContent?.trim() ?? null,
  topbarLabel: document.querySelector('.app-topbar__page')?.textContent?.trim() ?? null,
  pill: document.querySelector('.family-link') ? getComputedStyle(document.querySelector('.family-link')).display : null,
}))
await page.screenshot({ path: 'C:/Users/Erdal Birinci/AppData/Local/Temp/cycle-demo-390.png' })
await ctx.close()

const c2 = await browser.newContext({ viewport: { width: 390, height: 844 } })
const p2 = await c2.newPage()
await p2.goto('http://127.0.0.1:4199/SokeriCycle/#/app', { waitUntil: 'networkidle' })
out.setupEmptyHint = await p2.evaluate(() => document.body.innerText.includes('Too short'))
out.setupHint = await p2.locator('.field-hint, .auth__form').first().innerText().catch(() => null)
await c2.close()
out.errors = errors
console.log(JSON.stringify(out, null, 2))
await browser.close()
