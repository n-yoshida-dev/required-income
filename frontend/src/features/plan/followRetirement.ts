/**
 * 老後資金のカードの期限（使い始める年）を、大人の生まれ年・退職の年齢に付いてこさせる（SPEC §2.1。T44）。
 * 期限の既定は「年上の大人が退職する年」なので、直した印の無い期限は、大人を直したときに既定を出し直す。
 * 本人が直した期限（印のある物）は動かさない。大人が変わらない直しでは何もしない（保存の値のまま）
 */

import { defaultRetirementYear } from '../../domain/plan/defaults'
import type { LifePlan } from '../../domain/plan/types'
import { isTouched, touchedKey } from './touched'

/**
 * @param before 直す前の計画
 * @param next 直した後の計画
 * @param touched 直した後の印
 */
export function followRetirementYear(
  before: Pick<LifePlan, 'adults'>,
  next: LifePlan,
  touched: readonly string[],
): LifePlan {
  if (before.adults === next.adults) return next
  const byYear = defaultRetirementYear(next.adults)
  // 年収など、期限の既定を動かさない直しでは触らない
  if (byYear === defaultRetirementYear(before.adults)) return next
  return {
    ...next,
    goals: next.goals.map((goal) =>
      goal.kind === 'retirement' && !isTouched(touched, touchedKey('goals', goal.id, 'byYear'))
        ? { ...goal, byYear }
        : goal,
    ),
  }
}
