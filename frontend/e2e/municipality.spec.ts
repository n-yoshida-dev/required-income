import { expect, test } from '@playwright/test'

// 市区町村の欄：架空のコードを見せずに始まり、名前の一部を打って候補から選べ、開き直しても名前のまま残る
test('市区町村を名前の一部から選ぶ → 次へ進める → 開き直しても名前で残る', async ({ page }) => {
  await page.goto('./')
  await page.getByRole('button', { name: '自分の数字で試す' }).click()
  const openLiving = () =>
    page
      .getByRole('navigation', { name: '計画の区分' })
      .getByRole('link', { name: /^\d 暮らし/ })
      .click()
  await openLiving()

  const input = page.getByRole('combobox', { name: /^市区町村/ })
  await expect(input).toHaveValue('')

  // 決まらない字のままでは進めず、理由が出て欄へ戻る
  await input.click()
  await input.pressSequentially('横浜')
  await expect(page.getByRole('option', { name: '神奈川県 横浜市', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '次へ：目標' }).click()
  await expect(page.getByRole('alert')).toContainText('候補から選んでください')
  await expect(input).toBeFocused()

  await input.fill('横浜')
  await page.getByRole('option', { name: '神奈川県 横浜市', exact: true }).click()
  await expect(input).toHaveValue('神奈川県 横浜市')
  await expect(page.getByRole('listbox')).toHaveCount(0)
  const size = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }))
  expect(size.scrollWidth).toBeLessThanOrEqual(size.clientWidth)

  await page.getByRole('button', { name: '次へ：目標' }).click()
  await expect(page).toHaveURL(/#\/plan\/goals/)

  await page.reload()
  await openLiving()
  await expect(input).toHaveValue('神奈川県 横浜市')
})
