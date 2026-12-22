/**
 * 家・車の「買う年」の欄の下に出す補足（SPEC §2.1。T37）。
 * 買う月の決まりは domain の `purchaseMonthOf`。補足は、その計算での買う月に合わせる。
 * 今年もう買った物を今年のまま入れると、代金をもう一度数えてしまうので、去年を選ぶよう添える
 */

import { purchaseMonthOf } from '../../domain/plan/bands/band'
import type { Year, YearMonth } from '../../domain/plan/types'

/** 今年を選んだときの補足（計算は今年の 12 月に買う扱い） */
export const THIS_YEAR_PURCHASE_NOTE =
  '今年は12月に買うとして計算します。もう買ったなら去年を選んでください。'

/** 今月が 12 月で今年を選んだときの補足（計算は来年の 1 月に買う扱い） */
export const THIS_YEAR_PURCHASE_NOTE_IN_DECEMBER =
  '今月が12月なので、来年1月に買うとして計算します。もう買ったなら去年を選んでください。'

/** 買う年が今年（起点の年）なら、計算での買う月に合う補足を返す。ほかの年は出さない（null） */
export function purchaseYearNote(purchaseYear: Year, base: YearMonth): string | null {
  if (purchaseYear !== base.year) return null
  return purchaseMonthOf(purchaseYear, base).year === purchaseYear
    ? THIS_YEAR_PURCHASE_NOTE
    : THIS_YEAR_PURCHASE_NOTE_IN_DECEMBER
}
