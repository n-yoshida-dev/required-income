/**
 * 階段の終わり（最初に退職する人の前年）より後に始まる・使う目標と、働く大人がいない計画の知らせ（SPEC §3.9。T43）。
 * 金額はすべてダミー
 */

import { describe, expect, it } from 'vitest'
import sampleJson from '../../../src/data/app/sample-household.json'
import { retirementGoalTemplate, sampleLifePlan } from '../../../src/domain/plan/defaults'
import { evaluate } from '../../../src/domain/plan/evaluate'
import { countedUntilYear, noWorkerIn } from '../../../src/domain/plan/stepReading'
import { everyoneRetired } from '../../../src/domain/plan/taxBridge'
import type {
  CarGoal,
  ChildCostGoal,
  CustomGoal,
  Goal,
  HomeGoal,
  LifePlan,
  Notice,
  RetirementGoal,
  UniversityGoal,
} from '../../../src/domain/plan/types'
import { yearMonth } from '../../../src/domain/plan/yearMonth'
import { adult, defaults, makePlan, monthly, tables } from './planFixtures'

/** 50 歳で退職する人（1990 年生まれ。起点は 2031-01）。階段は 2039 年まで */
const early = (goals: Goal[], overrides: Partial<LifePlan> = {}): LifePlan =>
  makePlan({
    adults: [adult({ birthYear: 1990, annualIncome: 6000000, retirementAge: 50 })],
    goals,
    ...overrides,
  })

const home = (overrides: Partial<HomeGoal> = {}): HomeGoal => ({
  id: 'home',
  enabled: true,
  kind: 'home',
  purchaseYear: 2045,
  price: 30000000,
  downPayment: 3000000,
  loanYears: 35,
  monthlyUpkeep: 20000,
  saved: 0,
  ...overrides,
})

const car = (overrides: Partial<CarGoal> = {}): CarGoal => ({
  id: 'car',
  enabled: true,
  kind: 'car',
  purchaseYear: 2045,
  price: 2000000,
  payment: { type: 'loan', years: 5 },
  monthlyUpkeep: 10000,
  replaceEveryYears: null,
  saved: 0,
  ...overrides,
})

const once = (at: [number, number], overrides: Partial<CustomGoal> = {}): CustomGoal =>
  ({
    id: 'trip',
    enabled: true,
    kind: 'custom',
    name: '旅行',
    amountType: 'once',
    direction: 'expense',
    amount: 1000000,
    at: yearMonth(...at),
    saved: 0,
    ...overrides,
  }) as CustomGoal

const retirement = (byYear: number): RetirementGoal => ({
  id: 'old',
  enabled: true,
  kind: 'retirement',
  targetAmount: 10000000,
  byYear,
  vehicle: 'deposit',
  saved: 0,
})

/** 起点の年に 5 歳の子（2044 年 3 月に高校を出る） */
const child = { id: 'c1', birthYear: 2025, birthMonth: 6 } as const

const childCost: ChildCostGoal = {
  id: 'child',
  enabled: true,
  kind: 'childCost',
  childId: 'c1',
  schools: { elementary: 'public', juniorHigh: 'public', highSchool: 'public' },
  cramSchools: [],
  lessonsMonthly: null,
  childcareMonthly: null,
}

const university: UniversityGoal = {
  id: 'univ',
  enabled: true,
  kind: 'university',
  childId: 'c1',
  targetAmount: 3000000,
  allocateChildAllowance: false,
  vehicle: 'deposit',
  saved: 0,
}

const noticesOf = (plan: LifePlan): Notice[] => evaluate(plan, tables, defaults).notices
const beyondOf = (plan: LifePlan) =>
  noticesOf(plan).flatMap((notice) =>
    notice.kind === 'beyondRetirement' ? [[notice.goalId, notice.lastYear, notice.partly]] : [],
  )

describe('階段の終わりより後に始まる・使う目標（beyondRetirement）', () => {
  it('早期退職の人が、退職の後に買う車：要る手取りに 1 円も入らないので、知らせる', () => {
    const plan = early([car()])
    const result = evaluate(plan, tables, defaults)
    // 抜け落ちが起きる条件：どの年の内訳にも車が出ず、「足りる」になる
    expect(result.years.at(-1)?.year).toBe(2039)
    expect(result.years.flatMap((y) => y.byGoal).some((g) => g.goalId === 'car')).toBe(false)
    expect(result.nextStep).toBeNull()
    expect(beyondOf(plan)).toEqual([['car', 2039, false]])
    expect(countedUntilYear(result.notices)).toBe(2039)
  })

  it('家：頭金の積立だけが入り、返済と維持費が抜けるときは「一部」', () => {
    expect(beyondOf(early([home()]))).toEqual([['home', 2039, true]])
    // 頭金も貯まっていれば、入る物が無い
    expect(beyondOf(early([home({ saved: 30000000 })]))).toEqual([['home', 2039, false]])
  })

  it('家・車は買う月で見る。階段の年のうちに買えば、ローンが退職の後まで続いても知らせない', () => {
    expect(beyondOf(early([home({ purchaseYear: 2039 }), car({ purchaseYear: 2039 })]))).toEqual([])
    expect(beyondOf(early([home({ purchaseYear: 2040 }), car({ purchaseYear: 2040 })]))).toEqual([
      ['home', 2039, true],
      ['car', 2039, false],
    ])
  })

  it('家・車は、その先に払う物が無ければ（0 円）知らせない。どれか 1 つでもあれば知らせる', () => {
    const freeHome = { price: 0, downPayment: 0, monthlyUpkeep: 0 }
    expect(beyondOf(early([home(freeHome)]))).toEqual([])
    expect(beyondOf(early([home({ ...freeHome, monthlyUpkeep: 10000 })]))).toEqual([
      ['home', 2039, false],
    ])
    expect(beyondOf(early([home({ monthlyUpkeep: 0 })]))).toEqual([['home', 2039, true]])

    const freeCar = { price: 0, monthlyUpkeep: 0 }
    expect(beyondOf(early([car({ ...freeCar, replaceEveryYears: 5 })]))).toEqual([])
    expect(beyondOf(early([car({ ...freeCar, monthlyUpkeep: 10000 })]))).toEqual([
      ['car', 2039, false],
    ])
    expect(beyondOf(early([car({ monthlyUpkeep: 0 })]))).toEqual([['car', 2039, false]])
    // 現金でもう貯まっている車も、買い替えるなら次の車の積立が抜ける
    const paid = { payment: { type: 'cash' }, saved: 2000000, monthlyUpkeep: 0 } as const
    expect(beyondOf(early([car(paid)]))).toEqual([])
    expect(beyondOf(early([car({ ...paid, replaceEveryYears: 5 })]))).toEqual([
      ['car', 2039, false],
    ])
  })

  it('自由入力の毎月の収入は、後まで続いても・後から始まっても知らせない（「足ります」は控えめな側にずれるだけ）', () => {
    const income = { direction: 'income' } as const
    expect(beyondOf(early([monthly('g', 10000, [2035, 1], [2045, 1], income)]))).toEqual([])
    expect(beyondOf(early([monthly('g', 10000, [2041, 1], [2045, 1], income)]))).toEqual([])
  })

  it('自由入力の毎月：始まりが後なら全部、またがるなら一部。終わりの年までに終われば知らせない', () => {
    expect(beyondOf(early([monthly('g', 10000, [2041, 1], [2045, 1])]))).toEqual([
      ['g', 2039, false],
    ])
    expect(beyondOf(early([monthly('g', 10000, [2035, 1], [2045, 1])]))).toEqual([
      ['g', 2039, true],
    ])
    expect(beyondOf(early([monthly('g', 10000, [2035, 1], [2040, 1])]))).toEqual([])
    expect(beyondOf(early([monthly('g', 0, [2041, 1], [2045, 1])]))).toEqual([])
  })

  it('一度きり：積み終わる前に階段が終わるときだけ。翌年 1 月に使う物と、もう貯まっている物は抜けが無い', () => {
    expect(beyondOf(early([once([2045, 6])]))).toEqual([['trip', 2039, true]])
    expect(beyondOf(early([once([2040, 1])]))).toEqual([])
    expect(beyondOf(early([once([2040, 2])]))).toEqual([['trip', 2039, true]])
    expect(beyondOf(early([once([2045, 6], { saved: 1000000 })]))).toEqual([])
  })

  it('老後資金：期限が退職の年なら知らせない（既定の形）。それより先なら知らせる', () => {
    expect(beyondOf(early([retirement(2040)]))).toEqual([])
    expect(beyondOf(early([retirement(2050)]))).toEqual([['old', 2039, true]])
  })

  it('老後資金の既定の期限：年上の人が先に退職するなら出さず、年下の人が先に退職するなら出す', () => {
    const older = adult({ birthYear: 1985, annualIncome: 6000000 })
    const beyondWith = (youngerRetiresAt: number) => {
      const adults = [
        older,
        adult({ id: 'adult-2', birthYear: 1990, retirementAge: youngerRetiresAt }),
      ]
      return beyondOf(
        makePlan({ adults, goals: [retirementGoalTemplate(defaults, adults, 'old')] }),
      )
    }
    expect(beyondWith(65)).toEqual([])
    expect(beyondWith(50)).toEqual([['old', 2039, true]])
  })

  it('子どもの費用・大学資金：子が高校を出る前に階段が終わるなら知らせる', () => {
    expect(beyondOf(early([childCost, university], { children: [child] }))).toEqual([
      ['child', 2039, true],
      ['univ', 2039, true],
    ])
    const later = early([childCost, university], {
      children: [child],
      adults: [adult({ birthYear: 1990, annualIncome: 6000000, retirementAge: 60 })],
    })
    expect(beyondOf(later)).toEqual([])
  })

  it('オフのカードは知らせない', () => {
    expect(beyondOf(early([car({ enabled: false })]))).toEqual([])
  })

  it('大人が 2 人なら、先に退職する人の前年で見る', () => {
    const plan = makePlan({
      adults: [adult(), adult({ id: 'adult-2', birthYear: 1990, retirementAge: 50 })],
      goals: [car({ purchaseYear: 2042 })],
    })
    expect(beyondOf(plan)).toEqual([['car', 2039, false]])
  })

  it('見本の世帯（家のローンが退職の後まで続く、ふつうの計画）では出さない', () => {
    for (const base of [yearMonth(2026, 11), yearMonth(2026, 12), yearMonth(2027, 1)]) {
      const notices = noticesOf(sampleLifePlan(defaults, sampleJson.values, base))
      expect(countedUntilYear(notices)).toBeNull()
      expect(noWorkerIn(notices)).toBe(false)
    }
  })
})

describe('片方だけが退職の年齢を過ぎている世帯', () => {
  const retired = adult({ birthYear: 1965, retirementAge: 60 })
  const working = adult({ id: 'adult-2' })

  it('段は無いが、大人がみな退職しているわけではない。無い年までの計算を言う知らせも出さない', () => {
    const plan = makePlan({ adults: [retired, working], goals: [car()] })
    const result = evaluate(plan, tables, defaults)
    expect(result.steps).toEqual([])
    expect(everyoneRetired(plan)).toBe(false)
    expect(result.notices).toEqual([])
  })

  it('全員が過ぎていれば everyoneRetired。退職の年齢に達した年から数える', () => {
    const plan = makePlan({ adults: [retired, adult({ id: 'adult-2', birthYear: 1966 })] })
    expect(everyoneRetired(plan)).toBe(true)
    expect(everyoneRetired({ ...plan, baseYearMonth: yearMonth(2030, 12) })).toBe(false)
  })
})

describe('働く大人がいない計画（noWorker）', () => {
  const idle = adult({ workStyle: 'notWorking', annualIncome: 0 })
  /** 知らせの種類（ダミーの自治体の国保の概算は、この試験に関わらないので除く） */
  const kinds = (plan: LifePlan) =>
    noticesOf(plan)
      .map((notice) => notice.kind)
      .filter((kind) => kind !== 'municipalityApproximated')

  it('全員が「働いていない」なら「届きません」の代わりに 1 回だけ知らせる。後の目標の知らせも重ねない', () => {
    const couple = makePlan({
      adults: [idle, { ...idle, id: 'adult-2' }],
      goals: [monthly('g', 50000, [2034, 1], [2036, 1]), car({ purchaseYear: 2050 })],
    })
    expect(evaluate(couple, tables, defaults).steps.length).toBeGreaterThan(1)
    expect(kinds(couple)).toEqual(['noWorker'])
    expect(kinds(makePlan({ adults: [idle] }))).toEqual(['noWorker'])
    // 大人の人数を添える（1 人の世帯に「大人がみな」と言わないため）
    expect(noticesOf(couple)).toContainEqual({ kind: 'noWorker', adults: 2 })
    expect(noticesOf(makePlan({ adults: [idle] }))).toContainEqual({ kind: 'noWorker', adults: 1 })
  })

  it('1 人でも働いていれば出さず、解けない段は今までどおり「届きません」', () => {
    const plan = makePlan({
      adults: [adult(), { ...idle, id: 'adult-2' }],
      goals: [monthly('g-huge', 9000000, [2034, 1], [2036, 1])],
    })
    expect(kinds(plan)).toEqual(['unsolvableStep'])
  })

  it('働いていなくても、副業の所得で足りていれば出さない', () => {
    const plan = makePlan({ adults: [{ ...idle, sideMonthlyProfit: 1000000 }] })
    expect(evaluate(plan, tables, defaults).nextStep).toBeNull()
    expect(kinds(plan)).toEqual([])
  })

  it('全員が退職の年齢を過ぎていれば出さない。片方だけなら出す', () => {
    const past = { ...idle, birthYear: 1960 }
    expect(kinds(makePlan({ adults: [past] }))).toEqual([])
    expect(kinds(makePlan({ adults: [past, { ...idle, id: 'adult-2' }] }))).toEqual(['noWorker'])
  })
})
