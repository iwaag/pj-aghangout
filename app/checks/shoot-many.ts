// Screenshots of the long-task dashboard with many tasks: node checks/shoot-many.ts <app dir> <tag> <out dir> (built page; fixture AGHANGOUT_FX_MANY).
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
import { join } from 'node:path'
const app = process.argv[2]!, tag = process.argv[3]!, out = process.argv[4]!
const PORT = 6200 + Math.floor(Math.random() * 500)
const server = spawn(process.execPath, [join(app, 'fixture', 'server.ts')], { env: { ...process.env, PORT: String(PORT), AGHANGOUT_FX_MANY: '11' }, stdio: ['ignore', 'pipe', 'inherit'] })
await new Promise<void>(r => server.stdout!.once('data', () => r()))
const b = await chromium.launch()
for (const [w, h] of [[1440, 1500], [820, 1800], [390, 2200]] as const) {
  const p = await b.newPage({ viewport: { width: w, height: h } })
  await p.goto(`http://127.0.0.1:${PORT}/hangout/?cluster`)
  await p.waitForSelector('.cs-card'); await p.waitForTimeout(1500)
  await p.screenshot({ path: join(out, `${tag}-${w}.png`), fullPage: true })
  console.log(w, await p.evaluate(() => ({ cards: document.querySelectorAll('.cs-card').length, h: document.documentElement.scrollHeight, hs: document.documentElement.scrollWidth })))
  await p.close()
}
await b.close(); server.kill()
