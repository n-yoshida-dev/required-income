/**
 * 知らせの一文（`noticeText`・`noticeLines`）のうち、T10 で足した大学資金・老後資金のカードの知らせ。
 * カードの名前（`ownerNames`）を渡すと頭に添え、NISA は置き場の選択肢と同じ「NISA」から始める。どの口座・どの枠がよいかは言わない（D31）
 */

import { describe, expect, it } from 'vitest'
import type { Notice } from '../../../src/domain/plan/types'
import { noticeLines, noticeText } from '../../../src/features/home/noticeText'

const names = new Map([
  ['u1', '大学資金（1人目）'],
  ['r1', '老後資金'],
])

/** NISA の上限の知らせ（金額はダミー） */
const nisa = (overrides: Partial<Extract<Notice, { kind: 'nisaLimit' }>>): Notice => ({
  kind: 'nisaLimit',
  goalId: 'r1',
  owner: 'household',
  account: 'adult',
  limit: 'annual',
  year: 2041,
  amount: 7400000,
  cap: 7200000,
  holders: 2,
  ...overrides,
})

describe('noticeText（T10）', () => {
  it('NISA の上限：子の名義は「NISA（子の名義）」、世帯は人数ぶん。正式な枠の名前は出さない', () => {
    expect(
      noticeText(
        nisa({
          goalId: 'u1',
          owner: 'child',
          account: 'minor',
          year: 2034,
          amount: 720000,
          cap: 600000,
          holders: 1,
        }),
        names,
      ),
    ).toBe('大学資金（1人目）：NISA（子の名義）：2034年の積立 72万円が、年の上限 60万円を超えます')
    expect(
      noticeText(nisa({ limit: 'lifetime', year: 2045, amount: 36100000, cap: 36000000 })),
    ).toBe('NISA（2人分）：2045年に元本が 3,610万円になり、生涯の上限 3,600万円を超えます')
    expect(noticeText(nisa({ holders: 1, cap: 3600000 }))).toBe(
      'NISA：2041年の積立 740万円が、年の上限 360万円を超えます',
    )
  })

  it('今月使う一度きりの出費は「過ぎています」と言わない（T44）', () => {
    expect(noticeText({ kind: 'onceGoalThisMonth', goalId: 'g', name: '旅行' })).toBe(
      '「旅行」は今月使うため、計算に含めていません',
    )
    expect(noticeText({ kind: 'onceGoalPast', goalId: 'g', name: '旅行' })).toBe(
      '「旅行」の使う時期が過ぎています',
    )
  })

  it('児童手当だけで届く・期限が過ぎた', () => {
    expect(noticeText({ kind: 'allowanceCovers', goalId: 'u1', withSaved: false }, names)).toBe(
      '大学資金（1人目）：児童手当だけで足ります',
    )
    expect(noticeText({ kind: 'allowanceCovers', goalId: 'u1', withSaved: true }, names)).toBe(
      '大学資金（1人目）：児童手当とすでに貯めた額だけで足ります',
    )
    expect(noticeText({ kind: 'fundDeadlinePast', goalId: 'r1' }, names)).toBe(
      '老後資金：使う時期が過ぎているため、計算に含めていません',
    )
  })
})

describe('noticeText（T39）', () => {
  it('使う月が近い：大学資金は時期をずらす話をせず、老後資金は使い始める年を遅らせる話を添える', () => {
    expect(
      noticeText(
        { kind: 'fundSavingSoon', goalId: 'u1', fund: 'university', monthsLeft: 4 },
        names,
      ),
    ).toBe(
      '大学資金（1人目）：使う時期まであと4か月です。すでに貯めた額を入れると、必要な年収が下がります',
    )
    expect(
      noticeText({ kind: 'fundSavingSoon', goalId: 'r1', fund: 'retirement', monthsLeft: 1 }),
    ).toBe(
      '使う時期まであと1か月です。すでに貯めた額を入れるか、使い始める年を遅らせると、必要な年収が下がります',
    )
  })
})

describe('noticeText（T43）', () => {
  it('階段の終わりより後の目標：入る分が無ければ「含まれていません」、一部が入っていれば「その後の分は」', () => {
    const beyond = { kind: 'beyondRetirement', goalId: 'r1', lastYear: 2039 } as const
    expect(noticeText({ ...beyond, partly: false }, names)).toBe(
      '老後資金：2039年までの計算のため、この目標は含まれていません',
    )
    expect(noticeText({ ...beyond, partly: true }, names)).toBe(
      '老後資金：2039年までの計算のため、その後の分は含まれていません',
    )
    // カードの中では名前を添えない
    expect(noticeText({ ...beyond, partly: false })).toBe(
      '2039年までの計算のため、この目標は含まれていません',
    )
  })

  it('大人が全員「働いていない」：「届きません」と言わない', () => {
    expect(noticeText({ kind: 'noWorker', adults: 2 })).toBe(
      '働いている人がいないため、必要な年収を計算できません',
    )
  })
})

describe('noticeLines', () => {
  it('同じカード・同じ名義の年の上限と生涯の上限は、前置きをくり返さず 1 文にまとめる', () => {
    const annual = nisa({})
    const lifetime = nisa({ limit: 'lifetime', year: 2045, amount: 36100000, cap: 36000000 })
    expect(noticeLines([annual, lifetime], names)).toEqual([
      '老後資金：NISA（2人分）：2041年の積立 740万円が、年の上限 720万円を、2045年に元本が 3,610万円になり、生涯の上限 3,600万円を超えます',
    ])
  })

  it('ほかの知らせ・別のカードの知らせはまとめない。並びは元の順', () => {
    const other = nisa({ goalId: 'u1', owner: 'child', account: 'minor', cap: 600000, holders: 1 })
    const lifetime = nisa({ limit: 'lifetime', year: 2045, amount: 36100000, cap: 36000000 })
    const lines = noticeLines([{ kind: 'fundDeadlinePast', goalId: 'r1' }, other, lifetime])
    expect(lines).toHaveLength(3)
    expect(lines[0]).toBe('使う時期が過ぎているため、計算に含めていません')
    expect(lines[1]?.startsWith('NISA（子の名義）：')).toBe(true)
    expect(lines[2]?.startsWith('NISA（2人分）：2045年に元本')).toBe(true)
  })
})
