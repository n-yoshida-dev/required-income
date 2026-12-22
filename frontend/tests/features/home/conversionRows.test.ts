/**
 * 埋め方の換算の行の呼び方（T35）。行の呼び方（本人・パートナー）が、その行で動かす年収の持ち主と合うこと。
 * 金額はどれも架空（`.claude/rules/dummy-values.md`）
 */

import { describe, expect, it } from 'vitest'
import { householdTaxAt, incomeConversions } from '../../../src/domain/plan/requiredIncome'
import { expectedLevels, householdTaxInput } from '../../../src/domain/plan/taxBridge'
import type { LifePlan, SolveContext, StepConversions } from '../../../src/domain/plan/types'
import { conversionRows } from '../../../src/features/home/conversionRows'
import { adult, defaults, makePlan, tables } from '../../domain/plan/planFixtures'

/** 計画とある年から、換算の材料を作る（requiredIncome.test.ts と同じ形） */
const contextOf = (plan: LifePlan, year: number): SolveContext => ({
  plan,
  year,
  expected: expectedLevels(plan, year),
  taxInput: householdTaxInput(plan, year, defaults.taxBridge),
  settings: defaults.taxBridge,
  sideMonthlyStep: defaults.search.sideMonthlyStep.value,
  tables,
})

/** 本物の換算を、見込みの手取り＋`extra` に届くように作り、段 1 つぶんの換算にする */
const conversionsOf = (plan: LifePlan, extra: number): StepConversions => {
  const ctx = contextOf(plan, 2033)
  const target = householdTaxAt(ctx, ctx.expected).netIncome + extra
  return { fromYear: 2033, shortfallNet: extra, ...incomeConversions(ctx, target, null) }
}

/** 行の名前と「今 → 届く額」の今の側だけ（持ち主の見分けに使う） */
const nameAndCurrent = (conversions: StepConversions, selfId: string) =>
  conversionRows(conversions, selfId).map((row) => [row.name, row.range?.split(' → ')[0] ?? null])

describe('conversionRows の呼び方（T35）', () => {
  it('本人がいちばん稼ぐ世帯：今までどおり「本業を上げるなら」「副業なら」「パートナーの収入を上げるなら」', () => {
    const plan = makePlan({
      adults: [
        adult({ annualIncome: 6000000 }),
        adult({ id: 'adult-2', birthYear: 1981, annualIncome: 3000000 }),
      ],
    })
    expect(nameAndCurrent(conversionsOf(plan, 1000000), 'adult-1')).toEqual([
      ['本業を上げるなら', '600万円'],
      ['副業なら', null],
      ['パートナーの収入を上げるなら', '300万円'],
    ])
  })

  it('パートナーの方が稼ぐ世帯：本業・副業の行はパートナーの物、3 つ目の行は本人の物と呼ぶ', () => {
    // 本人 300 万・パートナー 600 万。前は「本業を上げるなら 600万円 → …」「パートナーの収入を上げるなら 300万円 → …」と逆だった
    const plan = makePlan({
      adults: [
        adult({ annualIncome: 3000000 }),
        adult({ id: 'adult-2', birthYear: 1981, annualIncome: 6000000 }),
      ],
    })
    expect(nameAndCurrent(conversionsOf(plan, 1000000), 'adult-1')).toEqual([
      ['パートナーの本業を上げるなら', '600万円'],
      ['パートナーの副業なら', null],
      ['本人の収入を上げるなら', '300万円'],
    ])
  })

  it('本人が働いていず、パートナーだけが働く世帯：行はパートナーの本業と副業だけ', () => {
    const plan = makePlan({
      adults: [
        adult({ workStyle: 'notWorking', annualIncome: 0 }),
        adult({ id: 'adult-2', birthYear: 1981, annualIncome: 5000000 }),
      ],
    })
    expect(nameAndCurrent(conversionsOf(plan, 500000), 'adult-1')).toEqual([
      ['パートナーの本業を上げるなら', '500万円'],
      ['パートナーの副業なら', null],
    ])
  })

  it('大人が 1 人の世帯：今までどおり「本業を上げるなら」「副業なら」の 2 行', () => {
    const plan = makePlan()
    expect(nameAndCurrent(conversionsOf(plan, 500000), 'adult-1')).toEqual([
      ['本業を上げるなら', '480万円'],
      ['副業なら', null],
    ])
  })

  it('換算が無い段（見込みで届いている段）は空', () => {
    expect(conversionRows(null, 'adult-1')).toEqual([])
  })
})
