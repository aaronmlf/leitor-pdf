import { test, expect } from '@playwright/test'

const origin = 'Primeira frase de origem.'
const localBookmark = 'Outra frase local.'
const distantBookmark = 'Marcador final distante.'
const bookText = [
  'Capítulo 1',
  '',
  `${origin} Aqui aparece maçã um. ${localBookmark}`,
  '',
  'Capítulo 2',
  '',
  `Primeira frase distante. Aqui aparece maçã dois. ${distantBookmark}`,
].join('\n')

const currentSentence = page => page.locator('[data-current]')
const returnButton = page => page.getByRole('button', { name: 'Voltar à posição anterior', exact: true })

async function selectSentence(page, text) {
  await page.getByRole('button', { name: text, exact: true }).click()
  await expect(currentSentence(page)).toHaveText(text)
}

async function openChapter(page, title) {
  await page.getByRole('button', { name: 'Sumário', exact: true }).click()
  await page.getByRole('navigation', { name: 'Capítulos do livro' })
    .getByRole('button', { name: title, exact: true }).click()
  await expect(page.locator('.reader-panel')).toHaveCount(0)
}

async function markCurrentSentence(page) {
  await page.getByRole('button', { name: 'Marcar frase atual', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Frase marcada', exact: true })).toBeVisible()
}

async function openBookmark(page, text) {
  await page.getByRole('button', { name: 'Marcadores', exact: true }).click()
  await page.getByRole('list', { name: 'Marcadores salvos' })
    .locator('.reader-list-action').filter({ hasText: text }).click()
  await expect(page.locator('.reader-panel')).toHaveCount(0)
  await expect(currentSentence(page)).toHaveText(text)
}

async function openSearch(page) {
  await page.getByRole('button', { name: 'Buscar no livro', exact: true }).click()
  await page.getByRole('searchbox', { name: 'Palavra ou trecho' }).fill('maca')
  await expect(page.getByRole('status').filter({ hasText: '2 resultados' })).toBeVisible()
}

async function nextSearchResult(page, number) {
  await page.getByRole('button', { name: 'Próximo', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: `Resultado ${number} de 2` })).toBeVisible()
}

async function returnToOrigin(page) {
  await returnButton(page).click()
  await expect(page.locator('.reader-panel')).toHaveCount(0)
  await expect(currentSentence(page)).toHaveText(origin)
  await expect(currentSentence(page)).toBeFocused()
  await expect(returnButton(page)).toHaveCount(0)
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('Sua biblioteca está vazia')).toBeVisible()
  await page.locator('input[accept*=".txt"]').setInputFiles({
    name: 'Retorno QA.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from(bookText),
  })
  await page.locator('.book-open').click()
  await expect(currentSentence(page)).toHaveText(origin)

  await openChapter(page, 'Capítulo 2')
  await selectSentence(page, distantBookmark)
  await markCurrentSentence(page)
  await openChapter(page, 'Capítulo 1')
  await selectSentence(page, localBookmark)
  await markCurrentSentence(page)
  await selectSentence(page, origin)
})

for (const viewport of [{ width: 320, height: 568 }, { width: 1280, height: 800 }]) {
  test.describe(`retorno em ${viewport.width} × ${viewport.height}`, () => {
    test.use({ viewport })

    test('volta do marcador em uma ação e reabre na posição restaurada', async ({ page }) => {
      await openBookmark(page, distantBookmark)
      await returnToOrigin(page)
      await page.getByRole('button', { name: 'Voltar para a biblioteca' }).click()
      await page.locator('.book-open').click()
      await expect(currentSentence(page)).toHaveText(origin)
      await expect(returnButton(page)).toHaveCount(0)
    })

    test('conserva a origem ao alternar busca e vários marcadores', async ({ page }) => {
      await openSearch(page)
      await nextSearchResult(page, 1)
      await page.getByRole('button', { name: 'Ver no texto', exact: true }).click()
      await expect(currentSentence(page)).toHaveText('Aqui aparece maçã um.')

      await openBookmark(page, distantBookmark)
      await expect(currentSentence(page).locator('mark')).toHaveCount(0)
      await openBookmark(page, localBookmark)
      await openSearch(page)
      await nextSearchResult(page, 1)
      await nextSearchResult(page, 2)
      await returnToOrigin(page)

      await openBookmark(page, distantBookmark)
      await openSearch(page)
      await nextSearchResult(page, 1)
      await returnToOrigin(page)
    })
  })
}

test('encerra o retorno quando o usuário escolhe navegar diretamente', async ({ page }) => {
  await selectSentence(page, localBookmark)
  await openBookmark(page, localBookmark)
  await expect(returnButton(page)).toHaveCount(0)

  await openBookmark(page, distantBookmark)
  await expect(returnButton(page)).toBeVisible()
  await openChapter(page, 'Capítulo 1')
  await expect(returnButton(page)).toHaveCount(0)

  await openBookmark(page, distantBookmark)
  await page.getByRole('button', { name: 'Frase anterior', exact: true }).click()
  await expect(currentSentence(page)).toHaveText('Aqui aparece maçã dois.')
  await expect(returnButton(page)).toHaveCount(0)
})
