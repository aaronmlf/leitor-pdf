import { expect } from '@playwright/test'

export async function seedLibrary(page) {
  await page.getByRole('button', { name: 'Experimentar com o livro de demonstração' }).click()
  await page.locator('.book-open').click()
  await page.getByRole('button', { name: 'Próxima frase' }).click()
  await page.getByRole('button', { name: 'Marcar frase atual' }).click()
  await expect(page.getByRole('button', { name: 'Frase marcada' })).toBeVisible()
  await page.getByRole('button', { name: 'Voz', exact: true }).click()
  await page.getByLabel('Mostrar só vozes locais').check()
  const sentence = await page.locator('[data-current]').innerText()
  await page.getByRole('button', { name: 'Voltar para a biblioteca' }).click()
  return sentence
}

export async function verifyLibrary(page, sentence) {
  await expect(page.locator('.book-open')).toHaveCount(1)
  await page.locator('.book-open').click()
  await expect(page.locator('[data-current]')).toHaveText(sentence)
  await expect(page.getByRole('button', { name: 'Frase marcada' })).toBeVisible()
  await page.getByRole('button', { name: 'Voz', exact: true }).click()
  await expect(page.getByLabel('Mostrar só vozes locais')).toBeChecked()
}
