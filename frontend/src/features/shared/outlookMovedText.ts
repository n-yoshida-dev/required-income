/** 年が明けて見込みを今の年収に移した知らせの文（T40。画面の部品は `OutlookMovedNotice.tsx`） */

import type { LifePlan, OutlookMove } from '../../domain/plan/types'
import { adultName } from './adultNames'
import { formatMan } from './format'

/**
 * 知らせの文。移した物が無ければ null。
 * 大人が 2 人の世帯では、だれの年収かを付ける。言葉は「計画」の収入の欄と同じ（自営業は所得）
 */
export function outlookMovedText(
  plan: Pick<LifePlan, 'adults' | 'baseYearMonth'>,
  moves: readonly OutlookMove[],
): string | null {
  const parts = plan.adults.flatMap((adult, index) => {
    const move = moves.find((entry) => entry.personId === adult.id)
    if (move === undefined) return []
    const owner = plan.adults.length > 1 ? `${adultName(index)}の` : ''
    const income = adult.workStyle === 'selfEmployed' ? '所得' : '年収'
    return [`${owner}今の${income}を見込みの${formatMan(move.annualIncome, { digits: 1 })}に`]
  })
  if (parts.length === 0) return null
  return `${plan.baseYearMonth.year}年になったので、${parts.join('、')}しました`
}
