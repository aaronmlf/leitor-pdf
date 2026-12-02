import { chromium } from '@playwright/test'
import { readFile, writeFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { seedLibrary, verifyLibrary } from './library.mjs'

const [mode, positionFile] = process.argv.slice(2)
let browser
for (let attempt = 0; attempt < 40; attempt++) {
  try {
    browser = await chromium.connectOverCDP('http://127.0.0.1:19221', { timeout: 2000 })
    break
  } catch (error) {
    if (attempt === 39) throw error
    await delay(500)
  }
}
try {
  const context = browser.contexts()[0]
  const page = context.pages()[0] ?? await context.waitForEvent('page', { timeout: 15000 })
  if (mode === 'seed') await writeFile(positionFile, await seedLibrary(page))
  else if (mode === 'verify') await verifyLibrary(page, await readFile(positionFile, 'utf8'))
  else throw new Error('Informe seed ou verify.')
} finally {
  await browser.close()
}
