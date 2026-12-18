import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
const OUT = process.env.SHOT_DIR ?? 'out'
mkdirSync(OUT, { recursive: true })
const PORT = 6700 + Math.floor(Math.random() * 300)
const server = spawn(process.execPath, ['fixture/server.ts'], { env: { ...process.env, PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'inherit'] })
await new Promise<void>(r => server.stdout!.once('data', () => r()))
const b = await chromium.launch()
for (const w of [1440, 390]) {
  const p = await b.newPage({ viewport: { width: w, height: 900 } })
  await p.goto(`http://127.0.0.1:${PORT}/hangout/`)
  await p.waitForSelector('[data-link=gallery]'); await p.waitForTimeout(800)
  console.log(w, await p.getAttribute('[data-link=gallery]', 'href'), await p.evaluate(() => document.documentElement.scrollWidth))
  await p.screenshot({ path: `${OUT}/gallery-${w}.png` })
}
await b.close(); server.kill()
