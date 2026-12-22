// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { evaluatePlan, openPlanSession, todayYearMonth } from '../../src/app/planSession'
import { AppRouter } from '../../src/app/router'
import type { Adult, LifePlan } from '../../src/domain/plan/types'
import { yearMonth } from '../../src/domain/plan/yearMonth'
import { manNumber } from '../../src/features/shared/format'
import { outlookMovedText } from '../../src/features/shared/outlookMovedText'
import { PLAN_STORAGE_V2_KEY, savePlanV2 } from '../../src/storage/planStorageV2'

// 画面ごと描くテストは、最初の 1 件が jsdom・React・ルーターの初回と見本の世帯の evaluate の初回をまとめて背負う。
// 全体を並列で回すと既定の 5 秒を超えることがあるので、このファイルだけ延ばす（前の版の goalSeek.test.ts と同じ扱い。タグ `v1-final` にある）
vi.setConfig({ testTimeout: 30000 })

/**
 * 画面の切り替えと「ながめる」の煙テスト（TODO の T4 の完了条件）。
 * 開くと、ボタンを押さずに見本の世帯の「次の段」と階段が出ることを確かめる。
 */
describe('AppRouter', () => {
  beforeEach(() => {
    localStorage.clear()
    window.location.hash = ''
  })
  afterEach(() => {
    cleanup()
  })

  /** 画面と同じ手順で、見本の世帯の答えを作る */
  function expectedSample() {
    const session = openPlanSession(localStorage, todayYearMonth(new Date()))
    const result = evaluatePlan(session.plan)
    if (!result.ok) throw new Error(result.message)
    return result.evaluation
  }

  it('保存が無ければ、開いただけで見本の世帯の概要の枠（次の段）と階段が出る', () => {
    const evaluation = expectedSample()
    render(<AppRouter />)

    const next = screen.getByRole('region', { name: '概要' })
    const gross = evaluation.nextStep?.requiredGross
    if (gross === undefined || gross === null) throw new Error('見本の世帯に次の段が無い')
    expect(next.textContent).toContain(manNumber(gross))
    expect(next.textContent).toContain(`${evaluation.nextStep?.fromYear}年から`)

    const stairs = screen.getByRole('group', { name: '階段' })
    expect(within(stairs).getAllByRole('button')).toHaveLength(evaluation.steps.length)
    expect(screen.getByText('見本')).toBeTruthy()
  })

  it('文は先頭の概要の枠にまとめ、図は図だけ（D42）：箇条書き 3 つ、図の題に終わりの年、図の下に説明の文を置かない', () => {
    const evaluation = expectedSample()
    render(<AppRouter />)
    const last = evaluation.steps.at(-1)
    if (last === undefined) throw new Error('段が無い')

    // 概要の枠：今の年収との差／その年に変わること／その先の流れ（見本の世帯はいちばん高い段と、下がって落ち着く最後の段がある）
    const summary = screen.getByRole('region', { name: '概要' })
    const points = [...summary.querySelectorAll('.summary__points > li')].map(
      (li) => li.textContent,
    )
    expect(points).toHaveLength(3)
    expect(points[0]).toMatch(/^今の年収 /)
    expect(points[1]).toContain(`${evaluation.nextStep?.fromYear}年に変わること`)
    const reachable = evaluation.steps.flatMap((step) =>
      step.requiredGross === null ? [] : [step.requiredGross],
    )
    const peak = Math.max(...reachable)
    expect(points[2]).toContain(`いちばん高いのは `)
    expect(points[2]).toContain(`${manNumber(peak)}万円`)
    expect(points[2]).toContain(`${last.fromYear}年からは`)
    if (last.requiredGross === null) throw new Error('見本の世帯の最後の段が解けない')
    expect(points[2]).toMatch(new RegExp(`ので ${manNumber(last.requiredGross)}万円に下がります$`))

    // 図：題だけ。図の下に「…ので、要る年収が下がります」などの文を置かない（上の 1 段ぶんの形も無い）
    const section = screen.getByRole('region', {
      name: `この先、年収がいくら要るか（${last.toYear}年まで）`,
    })
    expect(section.textContent).not.toMatch(/ので|下がります|変わること/)
    expect(document.querySelector('.next, .next__stair, .home__falls')).toBeNull()
    // 画面のどこにも「世帯年収」の字を出さない（W19。「年収」と注にする）
    expect(document.body.textContent).not.toContain('世帯年収')
  })

  it('段を押すと、その段の内訳が出る。もう一度押すと閉じる', () => {
    const evaluation = expectedSample()
    render(<AppRouter />)
    const last = evaluation.steps[evaluation.steps.length - 1]
    if (last === undefined) throw new Error('段が無い')

    const buttons = within(screen.getByRole('group', { name: '階段' })).getAllByRole('button')
    const button = buttons[buttons.length - 1]
    if (button === undefined) throw new Error('段のボタンが無い')
    fireEvent.click(button)
    const name = `${last.fromYear}〜${last.toYear}年の内訳`
    expect(screen.getByRole('region', { name })).toBeTruthy()
    fireEvent.click(button)
    expect(screen.queryByRole('region', { name })).toBeNull()
  })

  it('見込みで届かない段を押すと換算の行が出て、届いている段では出ない（押した段と換算を fromYear でつなぐ）', () => {
    const evaluation = expectedSample()
    render(<AppRouter />)
    const shortIndex = evaluation.steps.findIndex(
      (step) => step.requiredGross === null || step.requiredGross > step.expectedGross,
    )
    const reachedIndex = evaluation.steps.findIndex(
      (step) => step.requiredGross !== null && step.requiredGross <= step.expectedGross,
    )
    if (shortIndex < 0 || reachedIndex < 0) throw new Error('見本の世帯に届かない段と届く段が無い')
    const buttons = within(screen.getByRole('group', { name: '階段' })).getAllByRole('button')

    const shortButton = buttons[shortIndex]
    if (shortButton === undefined) throw new Error('届かない段のボタンが無い')
    fireEvent.click(shortButton)
    const fills = within(screen.getByRole('list', { name: '埋め方の換算' })).getAllByRole(
      'listitem',
    )
    expect(fills.map((item) => item.textContent ?? '').join(' ')).toContain('本業を上げるなら')
    expect(screen.getByText('個人事業税は含まない')).toBeTruthy()

    const reachedButton = buttons[reachedIndex]
    if (reachedButton === undefined) throw new Error('届く段のボタンが無い')
    fireEvent.click(reachedButton)
    expect(screen.queryByRole('list', { name: '埋め方の換算' })).toBeNull()
  })

  it('タブで計画・見直すへ移れる', () => {
    render(<AppRouter />)
    // 「計画」は 4 つの区分のページ。案内の無い見本では家族から開き、題（h1）は区分の題（T21）
    fireEvent.click(screen.getByRole('link', { name: '計画' }))
    expect(window.location.hash).toBe('#/plan/family')
    expect(
      screen.getByRole('heading', { level: 1, name: '家族の生まれ年を入れましょう' }),
    ).toBeTruthy()
    fireEvent.click(screen.getByRole('link', { name: '見直す' }))
    expect(screen.getByRole('heading', { name: '見直す' })).toBeTruthy()
    fireEvent.click(screen.getByRole('link', { name: 'ながめる' }))
    expect(screen.getByRole('region', { name: '概要' })).toBeTruthy()
  })

  it('保存が壊れていれば、見本で開いたことを知らせる', () => {
    localStorage.setItem(PLAN_STORAGE_V2_KEY, '{壊れた')
    render(<AppRouter />)
    expect(screen.getByRole('alert').textContent).toContain('見本で開いています')
    expect(screen.getByRole('region', { name: '概要' })).toBeTruthy()
  })

  it('保存が今の版で計算できなければ、真っ白にせず見本で開き、理由を出す', () => {
    const session = openPlanSession(localStorage, todayYearMonth(new Date()))
    savePlanV2(
      {
        ...session.plan,
        goals: [
          ...session.plan.goals,
          // 形は正しいが計算できないカード（頭金が価格を超える家。帯にするとき投げる）。金額はダミー
          {
            id: 'goal-overpaid',
            enabled: true,
            kind: 'home',
            saved: 0,
            purchaseYear: 2033,
            price: 30000000,
            downPayment: 31000000,
            loanYears: 35,
            monthlyUpkeep: 20000,
          },
        ],
      },
      [],
      localStorage,
    )
    render(<AppRouter />)
    const alert = screen.getByRole('alert').textContent ?? ''
    expect(alert).toContain('保存を今の版で開けなかった')
    expect(alert).toContain('頭金')
    expect(screen.getByText('見本')).toBeTruthy()
    expect(screen.getByRole('region', { name: '概要' })).toBeTruthy()
  })
})

describe('年が明けて見込みを今の年収に移した知らせ（T40）', () => {
  const thisYear = new Date().getFullYear()

  /** 去年「今年から 700 万円」と入れて保存した計画を、端末に置く（金額はダミー） */
  function saveLastYear(): void {
    const { plan } = openPlanSession(localStorage, { year: thisYear - 1, month: 11 })
    const [first, ...others] = plan.adults
    if (first === undefined) throw new Error('見本の大人がいない')
    const outlookSteps = [{ year: thisYear, annualIncome: 7_000_000 }]
    const adults = [{ ...first, annualIncome: 5_000_000, outlookSteps }, ...others]
    savePlanV2({ ...plan, adults }, [], localStorage)
  }

  const notice = () => screen.queryByText(/になったので/)

  beforeEach(() => {
    localStorage.clear()
    window.location.hash = ''
    saveLastYear()
  })
  afterEach(() => {
    cleanup()
  })

  it('3 つの画面のどれにも出て、閉じるまで開き直しても残り、閉じると次からは出ない', () => {
    render(<AppRouter />)
    expect(notice()?.textContent).toBe(
      `${thisYear}年になったので、本人の今の年収を見込みの700万円にしました`,
    )
    fireEvent.click(screen.getByRole('link', { name: '計画' }))
    expect(notice()).toBeTruthy()
    fireEvent.click(screen.getByRole('link', { name: '見直す' }))
    expect(notice()).toBeTruthy()

    cleanup()
    render(<AppRouter />)
    expect(notice()).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '閉じる' }))
    expect(notice()).toBeNull()

    cleanup()
    render(<AppRouter />)
    expect(notice()).toBeNull()
    const reopened = openPlanSession(localStorage, todayYearMonth(new Date()))
    expect(reopened.plan.adults[0]?.annualIncome).toBe(7_000_000)
  })

  it('ほかの欄を直しても残り、その年収を直すと消える。開き直しても直した年収のまま', () => {
    window.location.hash = '#/plan/living'
    render(<AppRouter />)
    const type = (name: RegExp, value: string) => {
      const field = screen.getAllByRole('textbox', { name })[0]
      if (field === undefined) throw new Error('欄が無い')
      fireEvent.change(field, { target: { value } })
      fireEvent.blur(field)
    }
    type(/家賃/, '8')
    expect(notice()).toBeTruthy()
    fireEvent.click(screen.getByRole('link', { name: /収入/, current: false }))
    type(/^年収（額面）/, '750')
    expect(notice()).toBeNull()

    cleanup()
    render(<AppRouter />)
    expect(notice()).toBeNull()
    const reopened = openPlanSession(localStorage, todayYearMonth(new Date()))
    expect(reopened.plan.adults[0]?.annualIncome).toBe(7_500_000)
    expect(reopened.plan.living.monthlyRent).toBe(80_000)
  })

  it('大人が 1 人ならだれの年収かを付けず、2 人なら 1 人ずつ言う。自営業は所得と言う', () => {
    const { plan } = openPlanSession(localStorage, { year: 2027, month: 1 })
    const [first] = plan.adults
    if (first === undefined) throw new Error('見本の大人がいない')
    const self: Adult = { ...first, id: 'a', workStyle: 'employee' }
    const partner: Adult = { ...first, id: 'b', workStyle: 'selfEmployed' }
    const planOf = (...adults: Adult[]): LifePlan => ({ ...plan, adults })
    const moves = [
      { personId: 'a', annualIncome: 7_000_000 },
      { personId: 'b', annualIncome: 4_125_000 },
    ]
    expect(outlookMovedText(planOf(self), moves)).toBe(
      '2027年になったので、今の年収を見込みの700万円にしました',
    )
    expect(outlookMovedText(planOf(self, partner), moves)).toBe(
      '2027年になったので、本人の今の年収を見込みの700万円に、パートナーの今の所得を見込みの412.5万円にしました',
    )
    expect(outlookMovedText(planOf(self, partner), moves.slice(1))).toBe(
      '2027年になったので、パートナーの今の所得を見込みの412.5万円にしました',
    )
    expect(outlookMovedText(planOf(self, partner), [])).toBeNull()
  })
})

describe('知らせを閉じられない・言わなくなるとき（T40）', () => {
  /** 2026 年の保存（2027 年から本人 700 万円・パートナー 400 万円）を置き、2027 年 1 月の時計にする。金額はダミー */
  function openIn2027(change: (adult: Adult) => Partial<Adult> = () => ({})): void {
    const { plan } = openPlanSession(localStorage, yearMonth(2026, 11))
    const steps = [7_000_000, 4_000_000]
    const adults = plan.adults.map((adult, index): Adult => ({
      ...adult,
      workStyle: 'employee',
      annualIncome: 3_000_000,
      outlookSteps: [{ year: 2027, annualIncome: steps[index] ?? 0 }],
      ...change(adult),
    }))
    savePlanV2({ ...plan, adults }, [], localStorage)
    vi.setSystemTime(new Date(2027, 0, 5))
  }

  const notice = () => screen.queryByText(/になったので/)?.textContent ?? null

  beforeEach(() => {
    localStorage.clear()
    window.location.hash = ''
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it.each([
    ['ながめる', '#/'],
    ['計画', '#/plan/income'],
    ['見直す', '#/review'],
  ])(
    '%s：閉じるときに保存できなければ、知らせを残して書けなかったと言い、書けたら消える',
    (_name, hash) => {
      openIn2027()
      window.location.hash = hash
      render(<AppRouter />)
      vi.spyOn(console, 'error').mockImplementation(() => undefined)
      const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('容量超過')
      })
      fireEvent.click(screen.getByRole('button', { name: '閉じる' }))
      expect(notice()).not.toBeNull()
      expect(screen.getAllByText(/この端末に保存できませんでした/)).toHaveLength(1)

      setItem.mockRestore()
      fireEvent.click(screen.getByRole('button', { name: '閉じる' }))
      expect(notice()).toBeNull()
      expect(screen.queryByText(/この端末に保存できませんでした/)).toBeNull()
    },
  )

  it('働き方を変えると、その人のぶんを言わなくなる（働いていない・自営業のどちらに替えても）', () => {
    for (const label of ['働いていない', '自営業']) {
      localStorage.clear()
      openIn2027()
      window.location.hash = '#/plan/income'
      render(<AppRouter />)
      expect(notice()).toBe(
        '2027年になったので、本人の今の年収を見込みの700万円に、パートナーの今の年収を見込みの400万円にしました',
      )
      const own = screen.getAllByRole('radio', { name: label })[0]
      if (own === undefined) throw new Error('働き方の欄が無い')
      fireEvent.click(own)
      expect(notice()).toBe('2027年になったので、パートナーの今の年収を見込みの400万円にしました')
      cleanup()
    }
  })

  it('ほかの欄に誤りがあって保存を止めているあいだでも、働き方を変えたら言わなくなる', () => {
    openIn2027((adult) => ({
      // 2028 年の見込みが 2 行ある（欄をまたぐ問題）ので、保存は止まったまま
      outlookSteps: [2027, 2028, 2028].map((year) => ({ year, annualIncome: adult.birthYear })),
    }))
    window.location.hash = '#/plan/income'
    render(<AppRouter />)
    expect(notice()).toContain('本人の')
    const own = screen.getAllByRole('radio', { name: '働いていない' })[0]
    if (own === undefined) throw new Error('働き方の欄が無い')
    fireEvent.click(own)
    expect(screen.getByText('直すまで保存しません')).toBeTruthy()
    expect(notice()).not.toContain('本人の')
  })
})

describe('画面を開いたまま年をまたいだとき（T40）', () => {
  /** 2026 年 12 月に開いて、自分の計画（2027 年から 700 万円）を直し始めたところ。金額はダミー */
  function openIn2026(hash: string): void {
    const { plan } = openPlanSession(localStorage, yearMonth(2026, 12))
    const [first, ...others] = plan.adults
    if (first === undefined) throw new Error('見本の大人がいない')
    const outlookSteps = [{ year: 2027, annualIncome: 7_000_000 }]
    const adults = [{ ...first, annualIncome: 5_000_000, outlookSteps }, ...others]
    savePlanV2({ ...plan, adults }, [], localStorage)
    window.location.hash = hash
    render(<AppRouter />)
  }

  /** 画面が隠れて、`now` に前へ戻ってくる */
  function comeBack(now: Date, event: 'visibilitychange' | 'pageshow' = 'visibilitychange'): void {
    act(() => {
      const state = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
      document.dispatchEvent(new Event('visibilitychange'))
      vi.setSystemTime(now)
      state.mockReturnValue('visible')
      if (event === 'pageshow') window.dispatchEvent(new Event('pageshow'))
      else document.dispatchEvent(new Event('visibilitychange'))
    })
  }

  const notice = () => screen.queryByText(/になったので/)
  const field = (name: RegExp) => {
    const found = screen.getAllByRole<HTMLInputElement>('textbox', { name })[0]
    if (found === undefined) throw new Error('欄が無い')
    return found
  }
  const type = (name: RegExp, value: string) => {
    fireEvent.change(field(name), { target: { value } })
    fireEvent.blur(field(name))
  }
  const newYear = new Date(2027, 0, 2)

  beforeEach(() => {
    localStorage.clear()
    window.location.hash = ''
    vi.setSystemTime(new Date(2026, 11, 31))
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it.each(['visibilitychange', 'pageshow'] as const)(
    '年明けに戻ると（%s）、段が今の年収に移って知らせが出る。年末に直した欄と、いた区分はそのまま',
    (event) => {
      openIn2026('#/plan/living')
      type(/家賃/, '8')
      expect(notice()).toBeNull()
      comeBack(newYear, event)
      expect(notice()?.textContent).toBe(
        '2027年になったので、本人の今の年収を見込みの700万円にしました',
      )
      expect(window.location.hash).toBe('#/plan/living')
      expect(field(/家賃/).value).toBe('8')
      fireEvent.click(screen.getByRole('link', { name: /収入/, current: false }))
      expect(field(/^年収（額面）/).value).toBe('700')
    },
  )

  it('年明けに戻ってから今の年収を直すと、開き直してもその年収のまま', () => {
    openIn2026('#/plan/income')
    comeBack(newYear)
    type(/^年収（額面）/, '750')
    cleanup()
    render(<AppRouter />)
    expect(field(/^年収（額面）/).value).toBe('750')
    expect(notice()).toBeNull()
  })

  it('年が同じなら（月だけ変わっても）何も作り直さない', () => {
    vi.setSystemTime(new Date(2026, 10, 30))
    openIn2026('#/plan/income')
    const getItem = vi.spyOn(Storage.prototype, 'getItem')
    comeBack(new Date(2026, 11, 31))
    expect(getItem).not.toHaveBeenCalled()
    expect(notice()).toBeNull()
    expect(field(/^年収（額面）/).value).toBe('500')
  })

  it('端末の時計が前の年に戻っただけなら作り直さない（起点が前の年に戻ると、直した年収に過ぎた段が勝つ）', () => {
    openIn2026('#/plan/income')
    comeBack(newYear)
    type(/^年収（額面）/, '750')
    const getItem = vi.spyOn(Storage.prototype, 'getItem')
    comeBack(new Date(2026, 11, 31))
    expect(getItem).not.toHaveBeenCalled()
    comeBack(newYear)
    expect(field(/^年収（額面）/).value).toBe('750')
    expect(notice()).toBeNull()
  })

  it('範囲の外の打ちかけがあるあいだは作り直さず、直して次に戻ったときに作り直す', () => {
    openIn2026('#/plan/income')
    type(/^退職の年齢/, '199')
    comeBack(newYear)
    expect(field(/^退職の年齢/).value).toBe('199')
    expect(notice()).toBeNull()

    type(/^退職の年齢/, '64')
    comeBack(newYear)
    expect(notice()).toBeTruthy()
    expect(field(/^退職の年齢/).value).toBe('64')
  })

  it('欄をまたぐ問題で保存を止めている下書きは、消さない', () => {
    openIn2026('#/plan/income')
    const add = screen.getAllByRole('button', { name: '見込みを足す', hidden: true })[0]
    if (add === undefined) throw new Error('見込みを足すが無い')
    fireEvent.click(add)
    const years = screen.getAllByRole<HTMLInputElement>('textbox', {
      name: /^この年から/,
      hidden: true,
    })
    const second = years[1]
    if (second === undefined) throw new Error('2 行目の見込みが無い')
    fireEvent.change(second, { target: { value: '2027' } })
    expect(screen.getByText('直すまで保存しません')).toBeTruthy()
    comeBack(newYear)
    expect(screen.getByText('直すまで保存しません')).toBeTruthy()
    expect(screen.getAllByRole('textbox', { name: /^この年から/, hidden: true })).toHaveLength(2)
    expect(notice()).toBeNull()
  })

  it('端末に書けていない直しがあるあいだは作り直さない', () => {
    openIn2026('#/plan/living')
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('容量超過')
    })
    type(/家賃/, '8')
    setItem.mockRestore()
    comeBack(newYear)
    expect(field(/家賃/).value).toBe('8')
    expect(notice()).toBeNull()
  })

  it('保存が読めなくなっていたら、自分の計画を見本に置き換えない', () => {
    openIn2026('#/plan/income')
    localStorage.setItem(PLAN_STORAGE_V2_KEY, '{壊れた')
    comeBack(newYear)
    expect(screen.queryByText('見本')).toBeNull()
    expect(field(/^年収（額面）/).value).toBe('500')
  })

  it('「見直す」で試している案があるあいだは作り直さず、元に戻してからなら作り直す', () => {
    openIn2026('#/review')
    const adopt = () => screen.getByRole('button', { name: 'この案にする' })
    const more = screen.getAllByRole('button', { name: /副業.*増やす/ })[0]
    if (more === undefined) throw new Error('副業のボタンが無い')
    fireEvent.click(more)
    comeBack(newYear)
    expect(adopt()).toHaveProperty('disabled', false)
    expect(notice()).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '元に戻す' }))
    comeBack(newYear)
    expect(notice()).toBeTruthy()
    // 案も新しい起点の計画から始まる（前の年収の案が残って、上書きできる形にならない）
    expect(adopt()).toHaveProperty('disabled', true)
    fireEvent.click(screen.getAllByRole('button', { name: /副業.*増やす/ })[0] ?? more)
    fireEvent.click(adopt())
    const saved = openPlanSession(localStorage, yearMonth(2027, 1))
    expect(saved.plan.adults[0]).toMatchObject({ annualIncome: 7_000_000, outlookSteps: [] })
  })

  it('見本を見ている人は見本のまま、起点の年だけが新しくなる', () => {
    render(<AppRouter />)
    expect(screen.getByRole('region', { name: '概要' }).textContent).toContain('2029年から')
    comeBack(newYear)
    expect(screen.getByText('見本')).toBeTruthy()
    expect(screen.getByRole('region', { name: '概要' }).textContent).toContain('2030年から')
    expect(notice()).toBeNull()
    expect(localStorage.getItem(PLAN_STORAGE_V2_KEY)).toBeNull()
  })
})
