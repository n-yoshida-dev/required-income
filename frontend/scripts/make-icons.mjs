// アイコンの元（public/favicon.svg）から、ホーム画面とアプリの一覧で使う PNG を作る。
// 打ち方：frontend/ で `node scripts/make-icons.mjs`。アイコンの絵を変えたときだけ打ち、できた PNG もコミットする。
// 絵を描くのは、通しテストで入れてある Playwright の Chromium（ライブラリを足さないため）。
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

/** 作る PNG。名前は public/ の中の名前で、index.html と manifest.webmanifest が指す */
const OUTPUTS = [
  { file: 'apple-touch-icon.png', size: 180 }, // iPhone のホーム画面
  { file: 'icon-192.png', size: 192 }, // Android のホーム画面
  { file: 'icon-512.png', size: 512 }, // Android の起動画面・アプリの一覧
]

const publicDir = fileURLToPath(new URL('../public/', import.meta.url))

/** SVG を決めた大きさで描き、PNG に書き出す。失敗したら例外のまま止める（半端な PNG を残さない） */
async function main() {
  const svg = await readFile(`${publicDir}favicon.svg`, 'utf8')
  const browser = await chromium.launch()
  try {
    for (const { file, size } of OUTPUTS) {
      const page = await browser.newPage({ viewport: { width: size, height: size } })
      await page.setContent(
        `<html><body style="margin:0">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`,
      )
      await page.locator('svg').screenshot({ path: `${publicDir}${file}` })
      await page.close()
      console.log(`書いた：public/${file}（${size}px）`)
    }
  } finally {
    await browser.close()
  }
}

main().catch((error) => {
  console.error('アイコンを作れなかった：', error)
  process.exitCode = 1
})
