import { describe, expect, it } from 'vitest'
import type { Adult, LifePlan, RetirementGoal } from '../../../src/domain/plan/types'
import { followRetirementYear } from '../../../src/features/plan/followRetirement'
import { touchedKey } from '../../../src/features/plan/touched'
import { adult, makePlan } from '../../domain/plan/planFixtures'

const retirement = (id: string, byYear: number): RetirementGoal => ({
  id,
  enabled: true,
  kind: 'retirement',
  targetAmount: 1_000_000,
  byYear,
  vehicle: 'nisa',
  saved: 0,
})

// 退職の年は、生まれ年 ＋ 退職の年齢（65 歳）
const self = adult({ birthYear: 1979 }) // 2044 年
const older = adult({ id: 'adult-2', birthYear: 1975 }) // 2040 年
const younger = adult({ id: 'adult-2', birthYear: 1985 }) // 2050 年

/** 大人を直したあとの、老後資金の期限（カードの順） */
function byYearsAfter(before: LifePlan, adults: Adult[], touched: string[] = []): number[] {
  return followRetirementYear(before, { ...before, adults }, touched).goals.map((goal) =>
    goal.kind === 'retirement' ? goal.byYear : 0,
  )
}

describe('老後資金の期限を、大人の直しに付いてこさせる（T44）', () => {
  it('年上の大人を外すと、残った大人の退職の年になる。直した印のあるカードは動かさない', () => {
    const before = makePlan({
      adults: [self, older],
      goals: [retirement('r1', 2040), retirement('r2', 2050)],
    })
    expect(byYearsAfter(before, [self], [touchedKey('goals', 'r2', 'byYear')])).toEqual([
      2044, 2050,
    ])
  })

  it('年上の大人を足すと、その人の退職の年になる', () => {
    const before = makePlan({ adults: [self], goals: [retirement('r1', 2044)] })
    expect(byYearsAfter(before, [self, older])).toEqual([2040])
  })

  it('年下の大人を外す・退職の年齢を直すだけなら動かない', () => {
    const before = makePlan({ adults: [self, younger], goals: [retirement('r1', 2044)] })
    expect(byYearsAfter(before, [self])).toEqual([2044])
    expect(byYearsAfter(before, [self, { ...younger, retirementAge: 60 }])).toEqual([2044])
  })

  it('年収だけの直しでは、前からずれている期限にも触らない', () => {
    const before = makePlan({ adults: [self], goals: [retirement('r1', 2030)] })
    expect(byYearsAfter(before, [{ ...self, annualIncome: 1_000_000 }])).toEqual([2030])
  })
})
