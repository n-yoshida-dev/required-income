import { describe, expect, it } from 'vitest'
import type { ReviewAnswer, StepView } from '../../../src/features/review/reviewSummary'
import { answerText, changeText } from '../../../src/features/review/reviewText'

/** 答えを 1 つの文につなぐ */
function said(view: StepView, enough: ReviewAnswer['enough'] = null): string | null {
  const text = answerText({
    highest: { before: view, after: view, delta: null, previous: null },
    enough,
  })
  if (text === null) return null
  const { lead, before, value, after } = text
  return before === null ? `${lead}${value}` : `${lead}${before} ${value}万円 ${after ?? ''}`
}

describe('見直すの答えの文（T49）', () => {
  const view: StepView = { kind: 'step', fromYear: 2032, years: '2032〜2034年', gross: 9_990_000 }

  it('足りないとき・足りるとき・後の目標が計算に入っていないとき', () => {
    expect(said(view)).toBe('ピークの 2032〜2034年は、年収 999万円 が必要です')
    expect(said(view, { until: null })).toBe('ピークの 2032〜2034年でも、年収 999万円 で足ります')
    expect(said(view, { until: 2039 })).toBe('2039年までの計算では、年収 999万円 で足ります')
  })

  it('届かない・働く大人がいない・段が無い', () => {
    expect(said({ ...view, gross: null })).toBe('2032〜2034年は、年収をいくら上げても足りません')
    expect(said({ ...view, gross: null, noWorker: true })).toBe('必要な年収は、計算できません')
    expect(said({ kind: 'none' })).toBeNull()
  })

  it('変わり方は向きを言葉で。変わらなければ出さない', () => {
    expect(changeText(-400_000)).toBe('40万円 下がりました')
    expect(changeText(80_000)).toBe('8万円 上がりました')
    expect(changeText(0)).toBeNull()
  })
})
