/**
 * 年が明けて開いたとき、過ぎた見込みの段を今の年収に移す（SPEC §5「年が明けたときの見込み」。T40）。
 *
 * 計算（`taxBridge.ts` の `expectedMainIncome`）は起点の年以前の段を使わない（今の年収は `annualIncome` が持つ）。
 * 起点は開くたびに今日から作るので、移さないと、年が明けたとたんに「この年からこの年収」が消えて前の年収に戻る。
 */

import type { Adult, LifePlan, OutlookMove, OutlookStep, Year } from './types'

/**
 * 保存した年より後で、起点の年以下の段があれば、大人ごとにそのいちばん新しい段の年収を今の年収にし、過ぎた段を外す。
 *
 * - 保存した年と同じかそれより前の段は移さない（保存した時点で過ぎていた段。本人が直した今の年収に、古い段を勝たせないため）
 * - 当たる段の無い大人には触らない。働き方・退職・副業も変えない
 * - 起点の年が保存した年より前（端末の時計が戻った）なら、当たる段が無いので何もしない
 *
 * @returns 移したあとの計画と、移した大人（移していなければ空で、計画は受け取った物のまま）
 */
export function rolloverOutlook(
  plan: LifePlan,
  savedYear: Year,
): { plan: LifePlan; moves: OutlookMove[] } {
  const baseYear = plan.baseYearMonth.year
  const moves: OutlookMove[] = []
  const adults = plan.adults.map((adult): Adult => {
    const latest = latestStep(adult.outlookSteps, savedYear, baseYear)
    if (latest === null) return adult
    moves.push({ personId: adult.id, annualIncome: latest.annualIncome })
    return {
      ...adult,
      annualIncome: latest.annualIncome,
      outlookSteps: adult.outlookSteps.filter((step) => step.year > baseYear),
    }
  })
  return moves.length === 0 ? { plan, moves } : { plan: { ...plan, adults }, moves }
}

/** `after` より後で `until` 以下のいちばん新しい段。無ければ null（同じ年が 2 つなら後の行。`expectedMainIncome` と同じ） */
function latestStep(steps: readonly OutlookStep[], after: Year, until: Year): OutlookStep | null {
  let latest: OutlookStep | null = null
  for (const step of steps) {
    if (step.year > after && step.year <= until && step.year >= (latest?.year ?? step.year)) {
      latest = step
    }
  }
  return latest
}
