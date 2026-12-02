import { test, expect } from '@playwright/test'
import { seedLibrary, verifyLibrary } from './library.mjs'

test('restaura o ZIP em um perfil novo e mescla a segunda cópia', async ({ page, browser }, testInfo) => {
  await page.goto('/')
  const sentence = await seedLibrary(page)
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Exportar biblioteca' }).click()
  const zip = testInfo.outputPath('biblioteca.zip')
  await (await download).saveAs(zip)

  const fresh = await browser.newContext({ baseURL: testInfo.project.use.baseURL })
  try {
    const target = await fresh.newPage()
    await target.goto('/')
    await expect(target.getByText('Sua biblioteca está vazia')).toBeVisible()
    for (const status of ['1 novos e 0 mesclados', '0 novos e 1 mesclados']) {
      await target.locator('input[accept*=".zip"]').setInputFiles(zip)
      await target.getByRole('button', { name: 'Mesclar com minha biblioteca' }).click()
      await expect(target.getByText(status, { exact: false })).toBeVisible()
    }
    await verifyLibrary(target, sentence)
  } finally {
    await fresh.close()
  }
})
