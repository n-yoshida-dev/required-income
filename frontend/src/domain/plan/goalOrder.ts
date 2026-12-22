/**
 * 同じ種類のカードが 2 枚以上あるときの順（「（2台目）」「（1軒目）」）。カードの名前と帯の名前の両方に添え、見分けられるようにする（T44）。
 * 子ごとのカードの「（1人目）」と同じ考え方。1 枚だけなら添えない
 */

import type { Goal } from './types'

/** 順の数え方。何枚でも足せて、名前を付けられない種類だけ */
const COUNTERS: Partial<Record<Goal['kind'], string>> = { car: '台目', home: '軒目' }

/** カードに添える順。オフのカードも数える（オン・オフで名前が変わらないように）。添えないなら空 */
export function goalOrderSuffix(goal: Goal, goals: readonly Goal[]): string {
  const counter = COUNTERS[goal.kind]
  if (counter === undefined) return ''
  const same = goals.filter((other) => other.kind === goal.kind)
  const index = same.findIndex((other) => other.id === goal.id)
  return same.length < 2 || index < 0 ? '' : `（${index + 1}${counter}）`
}
