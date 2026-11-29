import { expect, test } from '@playwright/test'

// 既定値のままの欄を押して打つと、打った数字だけが入る（本人の指摘：家族の生まれ年の欄を押して打つと、元の数字に足されていた）。
// 単体テストは change の出来事で確かめるので、ここでは押して 1 字ずつ打つ（キーボードの打ち方）で確かめる。

test('家族の生まれ年：見本のままの欄を押して打つと、打った年だけが入り、打たずに離れると元に戻る', async ({
  page,
}) => {
  await page.goto('./')
  await page.getByRole('button', { name: '自分の数字にする' }).click()
  const family = page.getByRole('region', { name: '家族の生まれ年を入れましょう' })
  const self = family.getByRole('textbox', { name: /^本人\s*の生まれ年/ })
  const partner = family.getByRole('textbox', { name: /^パートナー\s*の生まれ年/ })

  // 打たずに離れると、元の年が戻る
  const partnerBefore = await partner.inputValue()
  await partner.click()
  await expect(partner).toHaveValue('')
  await expect(partner).toHaveAttribute('placeholder', partnerBefore)
  await self.click()
  await expect(partner).toHaveValue(partnerBefore)

  // 押して打つと、打った年だけが入る（年は見本と重ならない架空の年）
  await self.pressSequentially('1977')
  await expect(self).toHaveValue('1977')
  await partner.click()
  await expect(self).toHaveValue('1977')

  // 一度直した欄は、押しても消えない
  await self.click()
  await expect(self).toHaveValue('1977')
})
