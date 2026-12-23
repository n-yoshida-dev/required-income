import { expect, test, type Page } from '@playwright/test'

/** 階段の段の読み上げ名（年と金額）を上から順に。計算の結果が同じかを比べる */
async function stairLabels(page: Page): Promise<string[]> {
  return page
    .getByRole('group', { name: 'グラフ' })
    .getByRole('button')
    .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label') ?? ''))
}

/** 階段の読みが `times` 回続けて同じになるまで待ち、その読みを返す（描き直しの途中の読みを覚えない） */
async function steadyStairs(page: Page, times = 4): Promise<string[]> {
  let latest: string[] = []
  let same = 0
  await expect
    .poll(
      async () => {
        const now = await stairLabels(page)
        same = now.length > 0 && JSON.stringify(now) === JSON.stringify(latest) ? same + 1 : 1
        latest = now
        return now.length > 0 && same >= times
      },
      { intervals: [150] },
    )
    .toBe(true)
  return latest
}

// T34（Astra の指摘 2）：数の欄を消している途中の数字で計算・保存しない。
// 生活費「40」を 1 字ずつ消して空にし、そのまま下のタブで「結果」へ移っても、40 で計算した結果が出る（途中の 4 ではない）
test('生活費を消して空のまま下のタブで移っても、消す前の値で計算・保存される', async ({ page }) => {
  await page.goto('./')
  await page.getByRole('button', { name: '自分の数字で試す' }).click()
  await page
    .getByRole('navigation', { name: '計画の区分' })
    .getByRole('link', { name: /^\d 目標/ })
    .click()
  await page.getByRole('button', { name: '家', exact: true }).click()
  await page.getByRole('button', { name: 'この家を追加' }).click()
  await page.getByRole('button', { name: '必要な年収を見る' }).click()
  await steadyStairs(page)

  /** 暮らしの区分の生活費の欄を開く */
  const openLiving = async () => {
    await page.getByRole('link', { name: '計画' }).click()
    await page
      .getByRole('navigation', { name: '計画の区分' })
      .getByRole('link', { name: /^\d 暮らし/ })
      .click()
    return page.getByRole('textbox', { name: /^生活費/ })
  }

  // 生活費を 40 万円にした結果を覚える（見本の値は使わない。見本の欄は押すと空になる）
  let living = await openLiving()
  await living.click()
  await living.pressSequentially('40')
  await page.getByRole('link', { name: '結果' }).click()
  const with40 = await steadyStairs(page)

  // 「40」を 1 字ずつ消して空にし、欄を押したまま下のタブで「結果」へ移る
  living = await openLiving()
  await expect(living).toHaveValue('40')
  await living.click()
  await living.press('End')
  await living.press('Backspace')
  await expect(living).toHaveValue('4')
  await living.press('Backspace')
  await expect(living).toHaveValue('')
  await page.getByRole('link', { name: '結果' }).click()
  expect(await steadyStairs(page)).toEqual(with40)

  // 開き直しても 40 のまま。欄にも 40 が出る
  await page.reload()
  expect(await steadyStairs(page)).toEqual(with40)
  living = await openLiving()
  await expect(living).toHaveValue('40')
})

// 既定値のままの欄を押して打つと、打った数字だけが入る（本人の指摘：家族の生まれ年の欄を押して打つと、元の数字に足されていた）。
// 単体テストは change の出来事で確かめるので、ここでは押して 1 字ずつ打つ（キーボードの打ち方）で確かめる。

test('家族の生まれ年：見本のままの欄を押して打つと、打った年だけが入り、打たずに離れると元に戻る', async ({
  page,
}) => {
  await page.goto('./')
  await page.getByRole('button', { name: '自分の数字で試す' }).click()
  const family = page.getByRole('region', { name: '家族の生まれ年' })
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
