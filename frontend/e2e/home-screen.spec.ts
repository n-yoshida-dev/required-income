import { expect, test, type Page } from '@playwright/test'

// ホーム画面に置ける形（T28）と、知らせ先の案内（T29）と、タブの題名（T27）の通しテスト。
// 公開の側は GitHub Pages のサブパス（/required-income/）で出るので、リンクの行き先はページの URL から数えて確かめる。

/** `<head>` の link の href を、ページの URL から数えた絶対の URL にして返す */
async function linkUrl(page: Page, rel: string): Promise<string> {
  const href = await page.locator(`head link[rel="${rel}"]`).getAttribute('href')
  expect(href, `link rel="${rel}" が無い`).not.toBeNull()
  return new URL(href ?? '', page.url()).toString()
}

test('タブの題名とホーム画面の名前が本人の選んだ名前で、manifest とアイコンがビルドした物から読める', async ({
  page,
}) => {
  await page.goto('./')
  // 題名とホーム画面の名前は本人が選んだ（W40。2026-11-29）
  await expect(page).toHaveTitle('ライフプラン逆算シミュレーター')
  await expect(page.locator('head meta[name="apple-mobile-web-app-title"]')).toHaveAttribute(
    'content',
    'ライフプラン',
  )

  // manifest：JSON として読め、名前・開き方・アイコンがある
  const manifestUrl = await linkUrl(page, 'manifest')
  const manifestResponse = await page.request.get(manifestUrl)
  expect(manifestResponse.status()).toBe(200)
  const manifest = (await manifestResponse.json()) as {
    name: string
    short_name: string
    display: string
    start_url: string
    icons: { src: string; sizes: string }[]
  }
  expect(manifest.name).toBe('ライフプラン逆算シミュレーター')
  expect(manifest.short_name).toBe('ライフプラン')
  expect(manifest.display).toBe('standalone')
  expect(manifest.icons.map((icon) => icon.sizes)).toEqual(
    expect.arrayContaining(['192x192', '512x512']),
  )

  // アイコン：manifest のアイコン（manifest の URL から数える）と、iPhone 用のアイコンが PNG で返る
  const iconUrls = [
    ...manifest.icons.map((icon) => new URL(icon.src, manifestUrl).toString()),
    await linkUrl(page, 'apple-touch-icon'),
  ]
  for (const url of iconUrls) {
    const response = await page.request.get(url)
    expect(response.status(), `${url} が読めない`).toBe(200)
    expect(response.headers()['content-type']).toContain('image/png')
  }

  // 開く所（start_url）がアプリの入口に当たる
  const startResponse = await page.request.get(new URL(manifest.start_url, manifestUrl).toString())
  expect(startResponse.status()).toBe(200)
})

test('「ながめる」のいちばん下に、知らせ先のリンクがあり、横にはみ出さない', async ({ page }) => {
  await page.goto('./')
  const link = page.getByRole('link', { name: 'GitHub で知らせてください' })
  await expect(link).toBeVisible()
  await expect(link).toHaveAttribute(
    'href',
    'https://github.com/n-yoshida-dev/required-income/issues',
  )
  // 別のタブで開く（アプリの画面と入れた数字はそのまま残す）
  await expect(link).toHaveAttribute('target', '_blank')
  const size = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }))
  expect(size.scrollWidth).toBeLessThanOrEqual(size.clientWidth)
})

test('入力の途中の「ながめる」には、知らせ先を出さない（今やること 1 つだけ）', async ({
  page,
}) => {
  await page.goto('./')
  await page.getByRole('button', { name: '自分の数字にする' }).click()
  await page.getByRole('link', { name: 'ながめる' }).click()
  await expect(page.getByRole('link', { name: '続きを入れる' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'GitHub で知らせてください' })).toHaveCount(0)
})
