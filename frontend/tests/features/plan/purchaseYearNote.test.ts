import { describe, expect, it } from 'vitest'
import { yearMonth } from '../../../src/domain/plan/yearMonth'
import {
  purchaseYearNote,
  THIS_YEAR_PURCHASE_NOTE,
  THIS_YEAR_PURCHASE_NOTE_IN_DECEMBER,
} from '../../../src/features/plan/purchaseYearNote'

// 架空の起点の年 2031。補足は計算での買う月（purchaseMonthOf）に合わせる（T37）
describe('purchaseYearNote', () => {
  it('今年を選ぶと、1〜11 月の起点では「12月に買う」の補足を出す', () => {
    expect(purchaseYearNote(2031, yearMonth(2031, 1))).toBe(THIS_YEAR_PURCHASE_NOTE)
    expect(purchaseYearNote(2031, yearMonth(2031, 11))).toBe(THIS_YEAR_PURCHASE_NOTE)
  })

  it('12 月の起点では、計算が来年 1 月に買う扱いなので「来年1月に買う」の補足を出す', () => {
    expect(purchaseYearNote(2031, yearMonth(2031, 12))).toBe(THIS_YEAR_PURCHASE_NOTE_IN_DECEMBER)
    expect(THIS_YEAR_PURCHASE_NOTE_IN_DECEMBER).toBe(
      '今月が12月なので、来年1月に買うとして計算します。もう買ったなら去年を選んでください。',
    )
  })

  it('今年でない年（去年・来年）には補足を出さない', () => {
    expect(purchaseYearNote(2030, yearMonth(2031, 6))).toBeNull()
    expect(purchaseYearNote(2032, yearMonth(2031, 6))).toBeNull()
    expect(purchaseYearNote(2032, yearMonth(2031, 12))).toBeNull()
  })
})
