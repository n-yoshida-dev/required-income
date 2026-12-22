/**
 * 帯 1 本の作り方と確かめ方。どのカードの展開もここを通して帯を作る。
 */

import type { Band, Year, YearMonth, Yen } from '../types'
import {
  addMonths,
  assertYearMonth,
  compareYearMonth,
  laterOf,
  startOfYear,
  yearMonth,
} from '../yearMonth'

/**
 * 家・車の「買う年」から買う月を出す（SPEC §2.1。月は聞かない）。
 *
 * - 起点の年（今年）：その年の 12 月とみなす。今月から 11 月までの月で代金を貯める。
 *   起点が 12 月なら翌年の 1 月とみなし、今月の 1 か月で貯める（今年を選んだ物を「もう持っている」扱いにしない。T37）
 * - 起点の年より後：その年の 1 月
 * - 起点の年より前：その年の 12 月（もう持っている。返済は 12 月から数えた残りだけが入る）。
 *   今年買うとして入れた物が年をまたいでも、返済の始まりが 12 月のまま動かないようにする（1 月にすると返済が 11 か月早く終わってしまう）
 */
export function purchaseMonthOf(purchaseYear: Year, base: YearMonth): YearMonth {
  if (purchaseYear > base.year) return startOfYear(purchaseYear)
  const december = yearMonth(purchaseYear, 12)
  return purchaseYear === base.year ? laterOf(december, addMonths(base, 1)) : december
}

/** 金額が 0 以上の円の整数かを確かめる。違えば契約違反として投げる */
export function assertNonNegativeYen(value: Yen, label: string): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(`${label}は 0 以上の円の整数で指定してください: ${value}`)
  }
}

/**
 * 帯が契約どおりかを確かめる。違えば投げる。
 * 月額は 0 以上の整数、年月は正しい形、始まりは終わりより後でない（同じ月は長さ 0 の帯として認める）。
 */
export function assertBand(band: Band): void {
  assertNonNegativeYen(band.monthly, `帯「${band.label}」の月額`)
  assertYearMonth(band.from, `帯「${band.label}」の始まり`)
  assertYearMonth(band.to, `帯「${band.label}」の終わり`)
  if (compareYearMonth(band.from, band.to) > 0) {
    throw new RangeError(
      `帯「${band.label}」の始まり（${band.from.year}-${band.from.month}）が終わり（${band.to.year}-${band.to.month}）より後です`,
    )
  }
}

/** 帯を作る。契約に反していれば投げる */
export function makeBand(band: Band): Band {
  assertBand(band)
  return band
}
