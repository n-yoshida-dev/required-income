/**
 * 目標カードに出す帯と「毎月いくら」（SPEC §4.2「閉じたままで毎月いくらが読める。開くとそのカードの帯」）。
 *
 * 帯は domain の `expandGoal` が作った物をそのまま使い、ここでは計算しない（並べ方と、閉じたカードに出す 1 つの月額を選ぶだけ）。
 * オフのカードも、オンにしたらどうなるかが読めるよう、オンとして帯を出す。
 */

import {
  bandContext,
  expandGoal,
  fundPlanOf,
  type BandDefaults,
} from '../../domain/plan/bands/index'
import { CAR_BAND_LABELS } from '../../domain/plan/bands/car'
import type {
  Band,
  ChildCostTables,
  FundPlan,
  Goal,
  LifePlan,
  YearMonth,
  Yen,
} from '../../domain/plan/types'
import { compareYearMonth, laterOf, monthsBetween } from '../../domain/plan/yearMonth'

/** カードの帯。入力が契約に反していて帯にできないときは理由 */
export type GoalBandsResult = { ok: true; bands: Band[] } | { ok: false; message: string }

/**
 * カード 1 枚の帯を出す。入力の契約違反（`RangeError`）は理由として返し、カードに出す。
 * それ以外の例外はプログラムの不具合なので投げ直す
 *
 * @param tables 子どもの費用のカードが読む制度データ（`masterTables` をそのまま渡してよい）
 */
export function goalBands(
  plan: LifePlan,
  goal: Goal,
  defaults: BandDefaults,
  tables: ChildCostTables,
): GoalBandsResult {
  try {
    return {
      ok: true,
      bands: expandGoal({ ...goal, enabled: true }, bandContext(plan, defaults, tables)),
    }
  } catch (error) {
    if (error instanceof RangeError) {
      return { ok: false, message: error.message }
    }
    throw error
  }
}

/**
 * 大学資金・老後資金のカードの積立の答え（到達額とその内訳）。domain の `fundPlanOf` をそのまま返す（ここでは計算しない）。
 * 期限が過ぎている（積み立てる月が無い）・入力が契約に反するときは null（理由は帯の所に出る）
 *
 * @param tables 子どもの費用・大学資金のカードが読む制度データ（`masterTables` をそのまま渡してよい）
 */
export function goalFund(
  plan: LifePlan,
  goal: Extract<Goal, { kind: 'university' | 'retirement' }>,
  defaults: BandDefaults,
  tables: ChildCostTables,
): FundPlan | null {
  try {
    return fundPlanOf(goal, bandContext(plan, defaults, tables))
  } catch (error) {
    if (error instanceof RangeError) return null
    throw error
  }
}

/**
 * 閉じたカードに出す月額：いちばん重い月の、同時に掛かる帯の合計。
 * 家なら「頭金と諸費用の積立」の月と「返済 ＋ 修繕と税」の月のうち大きい方になる（T7）。
 * 起点の月より前の月は数えない（起点より前に終わった帯は除き、起点より前に始まった帯は起点から数える）。
 * もう買った家で返済が終わっていれば、返済は入らない（PR #86 の Codex の指摘）。
 * 数える月ごと（起点と、起点より後の帯の始まり）に、その月に掛かる帯を足し（収入は引く）、絶対値のいちばん大きい月を選ぶ。
 * 合計が負なら収入の印を付ける。帯が無い（使う月が過ぎた一度きりなど）ときは null
 *
 * @param base 計算の起点（`LifePlan.baseYearMonth`）
 */
export function cardMonthly(
  bands: readonly Band[],
  base: YearMonth,
): { monthly: Yen; income: boolean } | null {
  const counted = bands.filter(
    (band) =>
      band.kind !== 'earmarked' &&
      compareYearMonth(band.from, band.to) < 0 &&
      compareYearMonth(band.to, base) > 0,
  )
  let top: number | null = null
  for (const start of counted) {
    const point = laterOf(start.from, base)
    let net = 0
    for (const band of counted) {
      if (compareYearMonth(band.from, point) <= 0 && compareYearMonth(point, band.to) < 0) {
        net += band.kind === 'income' ? -band.monthly : band.monthly
      }
    }
    if (top === null || Math.abs(net) > Math.abs(top)) top = net
  }
  return top === null ? null : { monthly: Math.abs(top), income: top < 0 }
}

/** 貯める期間が短い積立：あと何か月で、合わせていくら */
export type ShortSaving = { months: number; total: Yen }

/**
 * 起点から始まり、`soonMonths` か月より短いうちに終わる積立なら、残りの月数と合計。それ以外は null。
 * 「月 200万円」と出すと、毎月ずっと払う額に読めるので、カードでは合計で見せる（T59）。計算には使わない。
 * 車の「次の車の積立」は買い替えのたびに続き、帯の終わりは計算の終わりであって使う時期ではないので、短くても null（PR #195 の Codex の指摘）。
 * すでに貯めた額で足りている 0 円の積立は null（「月 0万円」のまま、足りていることを見せる）
 *
 * @param soonMonths 「短い」とみなす月数（`defaults.json` の `onceSoonMonths`。「あと◯か月です」の知らせと同じ線）
 */
export function shortSaving(
  goal: Pick<Goal, 'kind'>,
  band: Band,
  base: YearMonth,
  soonMonths: number,
): ShortSaving | null {
  if (band.kind !== 'saving' || band.monthly === 0) return null
  if (goal.kind === 'car' && band.label === CAR_BAND_LABELS.nextCar) return null
  if (compareYearMonth(band.from, base) !== 0) return null
  const months = monthsBetween(base, band.to)
  if (months <= 0 || months >= soonMonths) return null
  return { months, total: band.monthly * months }
}

/**
 * 閉じたカードに出す額が、短い積立だけでできているなら、その積立（月額の代わりに「あと1か月で 200万円」と出す）。
 * いちばん重い月にほかの帯が重なるときや、別の帯のほうが重いときは null（`cardMonthly` の月額で見せる）
 */
export function cardShortSaving(
  goal: Pick<Goal, 'kind'>,
  bands: readonly Band[],
  base: YearMonth,
  soonMonths: number,
): ShortSaving | null {
  const top = cardMonthly(bands, base)
  if (top === null || top.income) return null
  for (const band of bands) {
    if (band.monthly !== top.monthly) continue
    const short = shortSaving(goal, band, base, soonMonths)
    if (short !== null) return short
  }
  return null
}
