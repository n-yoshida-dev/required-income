import { describe, expect, it, vi } from 'vitest'
import {
  commitPlan,
  confirmOutlookMoves,
  openAndEvaluate,
  openPlanSession,
  returnToSample,
  startOwnPlan,
} from '../../src/app/planSession'
import { expectedMainIncome } from '../../src/domain/plan/taxBridge'
import type { Adult, LifePlan } from '../../src/domain/plan/types'
import { yearMonth } from '../../src/domain/plan/yearMonth'
import { startGuide } from '../../src/features/plan/guide'
import {
  PLAN_STORAGE_V2_KEY,
  type PlanStorageV2,
  type PlanStorageV2Remover,
} from '../../src/storage/planStorageV2'

// 年が明けて開いたとき、過ぎた見込みの段を今の年収に移す（T40。SPEC §5「年が明けたときの見込み」）。金額はどれもダミーの値

/** テスト用の保存先。中身を直に見たり書き換えたりできるように Map で持つ */
function memoryStorage() {
  const items = new Map<string, string>()
  const storage: PlanStorageV2 & PlanStorageV2Remover = {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
  }
  /** 保存の中身（JSON）を読む */
  const read = () => JSON.parse(items.get(PLAN_STORAGE_V2_KEY) ?? '{}') as Record<string, unknown>
  /** 保存の中身を差し替える */
  const write = (file: Record<string, unknown>) =>
    items.set(PLAN_STORAGE_V2_KEY, JSON.stringify(file))
  return { storage, items, read, write }
}

const nov2026 = yearMonth(2026, 11)
const jan2027 = yearMonth(2027, 1)

/** 年収 500 万円・2027 年から 700 万円の会社員 */
const worker: Adult = {
  id: 'adult-1',
  birthYear: 1990,
  workStyle: 'employee',
  annualIncome: 5_000_000,
  raiseRate: 0,
  outlookSteps: [{ year: 2027, annualIncome: 7_000_000 }],
  sideMonthlyProfit: 0,
  retirementAge: 65,
}

/** 大人だけを替えた自分の計画（起点は 2026 年 11 月） */
function planOf(...adults: Adult[]): LifePlan {
  const own = startOwnPlan(openPlanSession(memoryStorage().storage, nov2026)).plan
  return { ...own, adults, children: [], goals: [] }
}

/** 計画を保存した保存先を作る */
function savedWith(plan: LifePlan, touched: string[] = ['adults.adult-1.outlookSteps']) {
  const memory = memoryStorage()
  expect(commitPlan(plan, touched, memory.storage)).toMatchObject({ ok: true, saved: true })
  return memory
}

/** 見込みの本業の年収（計算の起点は計画の年） */
const incomeIn = (plan: LifePlan, year: number, index = 0) => {
  const adult = plan.adults[index]
  if (adult === undefined) throw new Error('大人がいない')
  return expectedMainIncome(adult, plan.baseYearMonth.year, year)
}

describe('年が明けたとき、過ぎた見込みの段を今の年収に移す（T40）', () => {
  it('2026 年に「500 万円・2027 年から 700 万円」で保存し、2027 年 1 月に開くと、今の年収が 700 万円になり、知らせを持つ', () => {
    const plan = planOf(worker)
    const { storage } = savedWith(plan)
    const { session, result } = openAndEvaluate(storage, jan2027)
    expect(session.plan.adults).toEqual([{ ...worker, annualIncome: 7_000_000, outlookSteps: [] }])
    expect(session.outlookMoves).toEqual([{ personId: 'adult-1', annualIncome: 7_000_000 }])
    expect(session.touched).toContain('adults.adult-1.annualIncome')
    expect(result.ok && result.evaluation.currentGross).toBe(7_000_000)

    // 去年の保存のときの「2027 年からの見込み」と、移したあとの計算が、先の年まで同じ
    for (const year of [2027, 2028, 2040]) {
      expect(incomeIn(session.plan, year)).toBe(incomeIn(plan, year))
    }
  })

  it('昇給の割合があっても、段の年に開けば、先の年の見込みは去年の保存のときと同じ', () => {
    const plan = planOf({ ...worker, raiseRate: 0.02 })
    const { storage } = savedWith(plan)
    const opened = openPlanSession(storage, jan2027).plan
    for (const year of [2027, 2030, 2040]) {
      expect(incomeIn(opened, year)).toBe(incomeIn(plan, year))
    }
  })

  it('2 年続けて開かずに段を 2 つまたいだら、いちばん新しい段の年収にする。先の段は残す', () => {
    const steps = [
      { year: 2031, annualIncome: 9_000_000 },
      { year: 2028, annualIncome: 8_000_000 },
      { year: 2027, annualIncome: 7_000_000 },
    ]
    const { storage } = savedWith(planOf({ ...worker, outlookSteps: steps }))
    const session = openPlanSession(storage, yearMonth(2028, 3))
    expect(session.plan.adults[0]).toMatchObject({
      annualIncome: 8_000_000,
      outlookSteps: [{ year: 2031, annualIncome: 9_000_000 }],
    })
    expect(session.outlookMoves).toHaveLength(1)
  })

  it('年が明けてから本人が今の年収を直したら、開き直してもその値を使う（段は 2 回移されない）', () => {
    const { storage, read } = savedWith(planOf(worker))
    const session = openPlanSession(storage, jan2027)
    const [adult] = session.plan.adults
    if (adult === undefined) throw new Error('大人がいない')
    const mine = { ...session.plan, adults: [{ ...adult, annualIncome: 7_500_000 }] }
    commitPlan(mine, session.touched, storage)
    expect(read().savedYear).toBe(2027)

    const again = openPlanSession(storage, yearMonth(2027, 2))
    expect(again.plan.adults[0]?.annualIncome).toBe(7_500_000)
    expect(again.outlookMoves).toEqual([])
    expect(openPlanSession(storage, yearMonth(2028, 1)).plan.adults[0]?.annualIncome).toBe(
      7_500_000,
    )
  })

  it('年が明けてから、過ぎた年の段を本人がもう一度入れても、今の年収を書き換えない', () => {
    const plan: LifePlan = { ...planOf(worker), baseYearMonth: jan2027 }
    const { storage } = savedWith(plan)
    const session = openPlanSession(storage, yearMonth(2027, 5))
    expect(session.plan.adults).toEqual([worker])
    expect(session.outlookMoves).toEqual([])
  })

  it('保存した年の項目が無い保存は、2026 年に保存した物として扱う', () => {
    const { storage, read, write } = savedWith(planOf(worker))
    const { savedYear, ...old } = read()
    expect(savedYear).toBe(2026)
    write(old)
    expect(openPlanSession(storage, nov2026).plan.adults).toEqual([worker])
    expect(openPlanSession(storage, jan2027).plan.adults[0]?.annualIncome).toBe(7_000_000)
  })

  it('保存した年と同じかそれより前の段は、今までどおり無視する（移さない・外さない）', () => {
    const past = { ...worker, outlookSteps: [{ year: 2026, annualIncome: 3_000_000 }] }
    const { storage } = savedWith(planOf(past))
    for (const today of [nov2026, jan2027]) {
      const session = openPlanSession(storage, today)
      expect(session.plan.adults).toEqual([past])
      expect(session.outlookMoves).toEqual([])
      expect(session.touched).toEqual(['adults.adult-1.outlookSteps'])
    }
  })

  it('大人 2 人で片方だけ段があれば、その人の年収だけが変わる', () => {
    const partner: Adult = {
      ...worker,
      id: 'adult-2',
      annualIncome: 3_000_000,
      outlookSteps: [{ year: 2030, annualIncome: 4_000_000 }],
      sideMonthlyProfit: 10_000,
    }
    const { storage } = savedWith(planOf(partner, worker), [])
    const session = openPlanSession(storage, jan2027)
    expect(session.plan.adults).toEqual([
      partner,
      { ...worker, annualIncome: 7_000_000, outlookSteps: [] },
    ])
    expect(session.outlookMoves).toEqual([{ personId: 'adult-1', annualIncome: 7_000_000 }])
    expect(session.touched).toEqual(['adults.adult-1.annualIncome'])
  })

  it('働いていない大人の段も移すが、欄が画面に無いので知らせない。働き方は変えない', () => {
    const { storage } = savedWith(planOf({ ...worker, workStyle: 'notWorking' }))
    const session = openPlanSession(storage, jan2027)
    expect(session.plan.adults[0]).toMatchObject({
      workStyle: 'notWorking',
      annualIncome: 7_000_000,
      outlookSteps: [],
    })
    expect(session.outlookMoves).toEqual([])
  })

  it('退職の年を過ぎた人の段も移すが、計算では 0 なので知らせない', () => {
    // 2027 年に 65 歳（退職の年齢）になる人。2026 年に開いた計画では、まだ働いている
    const partner: Adult = { ...worker, id: 'adult-2', birthYear: 1962 }
    const { storage } = savedWith(planOf(worker, partner))
    const session = openPlanSession(storage, jan2027)
    expect(incomeIn(session.plan, 2027, 1)).toBe(0)
    expect(session.plan.adults[1]).toMatchObject({ annualIncome: 7_000_000, outlookSteps: [] })
    expect(session.outlookMoves.map((move) => move.personId)).toEqual(['adult-1'])
  })

  it('段の年収が今の年収と同じなら、段だけを外して知らせない', () => {
    const same = { ...worker, outlookSteps: [{ year: 2027, annualIncome: 5_000_000 }] }
    const { storage } = savedWith(planOf(same))
    const session = openPlanSession(storage, jan2027)
    expect(session.plan.adults).toEqual([{ ...same, outlookSteps: [] }])
    expect(session.outlookMoves).toEqual([])
  })
})

describe('移した結果をいつ保存に書くか（T40）', () => {
  it('開いただけでは保存を書き換えない（開き直しても同じ結果になり、知らせも残る）', () => {
    const { storage, items } = savedWith(planOf(worker))
    const before = items.get(PLAN_STORAGE_V2_KEY)
    const first = openPlanSession(storage, jan2027)
    expect(items.get(PLAN_STORAGE_V2_KEY)).toBe(before)
    expect(openPlanSession(storage, jan2027)).toEqual(first)
  })

  it('知らせを閉じると移した結果を保存し、開き直しても同じ年収で、知らせは出ない。案内の進み具合は残る', () => {
    const memory = memoryStorage()
    commitPlan(planOf(worker), [], memory.storage, startGuide())
    const session = openPlanSession(memory.storage, jan2027)
    expect(confirmOutlookMoves(session, memory.storage)).toBe(true)
    const again = openPlanSession(memory.storage, jan2027)
    expect(again).toEqual({ ...session, outlookMoves: [] })
    expect(again.guide).toEqual({ done: [] })
  })
})

describe('変わった保存・時計でも落ちない（T40）', () => {
  it('端末の時計が保存した年より前に戻っていても、そのまま開く', () => {
    const plan: LifePlan = {
      ...planOf({ ...worker, outlookSteps: [{ year: 2030, annualIncome: 7_000_000 }] }),
      baseYearMonth: yearMonth(2028, 4),
    }
    const { storage } = savedWith(plan)
    const { session, result } = openAndEvaluate(storage, nov2026)
    expect(session.origin).toBe('saved')
    expect(session.plan.adults).toEqual(plan.adults)
    expect(session.outlookMoves).toEqual([])
    expect(result.ok).toBe(true)
  })

  it.each([['文字'], [null], [2026.5], [{}]])(
    '保存した年だけ壊れていても（%j）計画は開き、2026 年の保存として扱う',
    (savedYear) => {
      const { storage, read, write } = savedWith(planOf(worker))
      write({ ...read(), savedYear })
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
      const session = openPlanSession(storage, jan2027)
      expect(session.origin).toBe('saved')
      expect(session.plan.adults[0]?.annualIncome).toBe(7_000_000)
      expect(warn).toHaveBeenCalled()
      warn.mockRestore()
    },
  )

  it('見本の世帯・壊れた保存・見本に戻したあとは、知らせを持たない', () => {
    const { storage, items } = memoryStorage()
    expect(openPlanSession(storage, jan2027).outlookMoves).toEqual([])
    items.set(PLAN_STORAGE_V2_KEY, 'x')
    expect(openPlanSession(storage, jan2027).outlookMoves).toEqual([])
    const saved = savedWith(planOf(worker))
    const returned = returnToSample(saved.storage, jan2027)
    expect(returned.ok && returned.session.outlookMoves).toEqual([])
  })
})
