/**
 * 階段の終わり（`lastNeedYear`。最初に退職する人の前年）より後に始まる・使う目標の知らせ（SPEC §3.9。T43）。
 *
 * 階段はその年で切るので、後の年の費用は要る手取りに入らない。黙って抜けると「足ります」と読めてしまうため、カードごとに知らせる。
 * 計算は変えない。
 *
 * 抜けがあるかの見方（オンのカードだけ）：
 *
 * - 自由入力の支出・大学資金・老後資金：0 円でない帯が、階段の終わりより後まで続く。翌年 1 月に使う物は、前の月までに積み終わるので抜けが無い
 * - 自由入力の毎月の収入：見ない（抜けるのが収入なら必要な年収は控えめな側にずれるだけで、「足ります」は変わらない）
 * - 家・車：買う月が階段の終わりより後で、その先に払う物がある（0 円のカードには出さない）。ローンと維持費は、ふつうの計画でも退職の後まで続くので見ない（見るとどの家にも出る）
 * - 子どもの費用：子が高校を出る前に階段が終わる（帯は階段の終わりで切ってあるので、子の年で見る）
 */

import { carPurchaseMonth } from './bands/car'
import { universityUseMonth } from './bands/childAllowance'
import { homePurchaseMonth } from './bands/home'
import type { Band, Goal, LifePlan, Notice, Year, YearMonth } from './types'
import { compareYearMonth, startOfYear } from './yearMonth'

/**
 * 階段の終わりより後に始まる・使う目標の知らせ（カードの並び順。1 枚に 1 つまで）
 *
 * @param bands 計画の帯（`expandPlan`）
 * @param lastYear 階段の最後の年（`lastNeedYear`）
 */
export function beyondRetirementNotices(
  plan: Pick<LifePlan, 'baseYearMonth' | 'children' | 'goals'>,
  bands: readonly Band[],
  lastYear: Year,
): Notice[] {
  const end = startOfYear(lastYear + 1)
  const notices: Notice[] = []
  for (const goal of plan.goals) {
    if (!goal.enabled) continue
    // 要る手取りに数える帯だけ（0 円の帯と、児童手当を大学資金に回す分は、抜けても数字が変わらない）
    const counted = bands.filter(
      (band) =>
        band.goalId === goal.id &&
        band.kind !== 'earmarked' &&
        band.monthly > 0 &&
        compareYearMonth(band.from, band.to) < 0,
    )
    if (!reachesBeyond(goal, plan, counted, end)) continue
    notices.push({
      kind: 'beyondRetirement',
      goalId: goal.id,
      lastYear,
      partly: counted.some((band) => compareYearMonth(band.from, end) < 0),
    })
  }
  return notices
}

/** その目標に、階段の終わり（`end` の前まで）に入らない分があるか */
function reachesBeyond(
  goal: Goal,
  plan: Pick<LifePlan, 'baseYearMonth' | 'children'>,
  counted: readonly Band[],
  end: YearMonth,
): boolean {
  // 0 円でない帯（積立・返済など）が、階段の終わりより後まで続くか
  const continues = counted.some((band) => compareYearMonth(band.to, end) > 0)
  switch (goal.kind) {
    // 買った後の維持費と次の車の積立は、階段の終わりで切ってあり帯に出ないので、カードの値で見る
    case 'home':
      return (
        compareYearMonth(homePurchaseMonth(goal, plan.baseYearMonth), end) >= 0 &&
        (continues || goal.monthlyUpkeep > 0)
      )
    case 'car':
      return (
        compareYearMonth(carPurchaseMonth(goal, plan.baseYearMonth), end) >= 0 &&
        (continues || goal.monthlyUpkeep > 0 || (goal.replaceEveryYears !== null && goal.price > 0))
      )
    case 'childCost': {
      const child = plan.children.find((entry) => entry.id === goal.childId)
      return child !== undefined && compareYearMonth(universityUseMonth(child), end) > 0
    }
    case 'custom':
      return goal.direction === 'expense' && continues
    case 'university':
    case 'retirement':
      return continues
  }
}
