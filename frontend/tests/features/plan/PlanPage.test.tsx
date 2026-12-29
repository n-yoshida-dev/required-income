// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { evaluatePlan, openPlanSession, todayYearMonth } from '../../../src/app/planSession'
import { AppRouter } from '../../../src/app/router'
import { appDefaults, masterTables, planTables } from '../../../src/data/appData'
import { universityCourseTarget } from '../../../src/domain/plan/defaults'
import { goalImpacts } from '../../../src/domain/plan/impact'
import { impactText } from '../../../src/features/plan/impactText'
import { manNumber } from '../../../src/features/shared/format'
import { PLAN_STORAGE_V2_KEY } from '../../../src/storage/planStorageV2'

// 画面ごと描くテストは、最初の 1 件が jsdom・React・ルーターの初回と見本の世帯の evaluate の初回をまとめて背負う。
// 全体を並列で回すと既定の 5 秒を超えることがある（手元で 6.5 秒）ので、このファイルだけ延ばす（前の版の goalSeek.test.ts と同じ扱い。タグ `v1-final` にある）
vi.setConfig({ testTimeout: 30000 })

/**
 * 「計画」の画面のテスト（TODO の T6 の完了条件：直すとその場で保存され、「結果」の階段が変わる）。
 * 画面の入口（`AppRouter`）ごと描き、見本 → 自分の数字で試す → 直す → ながめる → 開き直す、を通す。
 */

/** 保存の中身を読む */
function stored(): {
  plan: { living: { monthlyLivingCost: number }; goals: unknown[] }
  touched: string[]
} {
  const raw = localStorage.getItem(PLAN_STORAGE_V2_KEY)
  if (raw === null) throw new Error('保存が無い')
  return JSON.parse(raw) as ReturnType<typeof stored>
}

/** ラベルの書き出しで入力欄を探す（既定値のままの欄は「（仮の値のまま）」が読み上げに付く） */
function field(label: string): HTMLInputElement {
  return screen.getByLabelText<HTMLInputElement>(new RegExp(`^${label}(（仮の値のまま）)?$`))
}

/** 保存した子 */
function storedChildren(): unknown[] {
  return (stored().plan as unknown as { children: unknown[] }).children
}

/** 保存したカードの種類の並び */
function goalKinds(): string[] {
  return (stored().plan.goals as { kind: string }[]).map((goal) => goal.kind)
}

/** 開いているカード（足したカードは開いた状態で入る）。1 枚だけのはず */
function openCard(): HTMLElement {
  const cards = document.querySelectorAll<HTMLElement>('details[open]')
  if (cards.length !== 1 || cards[0] === undefined) {
    throw new Error(`開いているカードが 1 枚ではない: ${cards.length}`)
  }
  return cards[0]
}

/**
 * 目標を足し、足したカードを開く（T46：行を押す → 1 つだけ聞く画面 → 下のボタン。足したカードは閉じて入る）。
 * `variant` は「そのほか」の型
 */
function addGoal(row: string, action: string, variant?: string): void {
  fireEvent.click(screen.getByRole('button', { name: row }))
  if (variant !== undefined) fireEvent.click(screen.getByRole('radio', { name: variant }))
  fireEvent.click(screen.getByRole('button', { name: action }))
  const list = screen.getByRole('region', { name: '目標' })
  const summaries = list.querySelectorAll('.card__summary')
  const last = summaries[summaries.length - 1]
  if (last === undefined) throw new Error('足したカードが無い')
  fireEvent.click(last)
}

/** その入力欄の行が「直した欄」か */
function isTouchedRow(input: HTMLElement): boolean {
  return input.closest('[data-touched]')?.getAttribute('data-touched') === 'true'
}

/** 子を 1 人足して 2 人にする（自分の計画は子 1 人で始まる。D64）。済んだら家族の区分にいる */
function addSecondChild(): void {
  showSection('家族')
  fireEvent.click(within(familyPage()).getByRole('button', { name: '子どもを追加' }))
}

/** 区分の帯から区分へ移る（T21。帯の字は「1 家族」「4 目標」。済んだ区分には読み上げの「済み」が付く） */
function showSection(label: '家族' | '収入' | '暮らし' | '目標'): void {
  const nav = screen.getByRole('navigation', { name: '計画の区分' })
  fireEvent.click(within(nav).getByRole('link', { name: new RegExp(`^\\d ${label}`) }))
}

/**
 * 自分の数字にして、案内をすぐ終える（目標の区分の「目標はあとで追加」）。そのあと「計画」のタブで家族の区分に戻る。
 * 入力の途中は「結果」が結果を出さないので（W35）、「結果」の結果を見るテストはこれで始める
 */
function startOwnFinished(): void {
  fireEvent.click(screen.getByRole('button', { name: '自分の数字で試す' }))
  showSection('目標')
  fireEvent.click(screen.getByRole('button', { name: '目標はあとで追加' }))
  fireEvent.click(screen.getByRole('link', { name: '計画' }))
}

/** 家族の区分のページ（題で探す） */
function familyPage(): HTMLElement {
  return screen.getByRole('region', { name: '家族構成' })
}

describe('計画（T6）', () => {
  beforeEach(() => {
    localStorage.clear()
    window.location.hash = ''
  })
  afterEach(() => {
    cleanup()
  })

  it('見本のままでは入力が止まっていて、「自分の数字で試す」だけを押せる', () => {
    window.location.hash = '#/plan/living'
    render(<AppRouter />)
    // 見本のままは入力の束（fieldset）ごと止める（jsdom では disabled の属性でなく :disabled で見る）
    expect(field('生活費').matches(':disabled')).toBe(true)
    expect(screen.getByRole('button', { name: '自分の数字で試す' })).toBeTruthy()
    expect(localStorage.getItem(PLAN_STORAGE_V2_KEY)).toBeNull()
  })

  it('ながめる → 自分の数字で試す → 生活費を直す → カードを追加 → ながめるが変わり、開き直しても残る', () => {
    render(<AppRouter />)
    startOwnFinished()

    // 見本のカードは持ち込まず、すぐ保存される。家族と暮らしは既定値のまま。
    // 子は 1 人で始まり、子どもの費用のカードだけがその子に付く（T9・D64）
    expect(screen.queryByText('見本')).toBeNull()
    expect(goalKinds()).toEqual(['childCost'])
    expect(stored().touched).toEqual([])
    showSection('暮らし')
    const living = field('生活費')
    expect(living.matches(':disabled')).toBe(false)
    expect(isTouchedRow(living)).toBe(false)

    fireEvent.change(living, { target: { value: '31' } })
    expect(stored().plan.living.monthlyLivingCost).toBe(310000)
    expect(stored().touched).toEqual(['living.monthlyLivingCost'])
    expect(isTouchedRow(field('生活費'))).toBe(true)
    expect(isTouchedRow(field('家賃'))).toBe(false)

    showSection('目標')
    addGoal('そのほか', 'この目標を追加')
    expect(goalKinds()).toEqual(['childCost', 'custom'])
    const amount = field('月額')
    fireEvent.change(amount, { target: { value: '25' } })
    expect(stored().touched).toContain('goals.goal-1.amount')
    // 閉じたままでも読める見出しに、毎月いくらが出る
    const summary = document.querySelector('details[open] summary')
    expect(summary?.textContent).toContain('月 25万円')

    fireEvent.click(screen.getByRole('link', { name: '結果' }))
    const expected = evaluatePlan(openPlanSession(localStorage, todayYearMonth(new Date())).plan)
    if (!expected.ok) throw new Error(expected.message)
    const next = expected.evaluation.nextStep
    if (next?.requiredGross == null) throw new Error('直した計画に次の段が無い')
    expect(screen.getByRole('region', { name: '概要' }).textContent).toContain(
      manNumber(next.requiredGross),
    )

    // 開き直しても、直した計画と印が残る
    cleanup()
    window.location.hash = '#/plan/living'
    render(<AppRouter />)
    expect(screen.queryByText('見本')).toBeNull()
    expect(field('生活費').value).toBe('31')
    expect(isTouchedRow(field('生活費'))).toBe(true)
    expect(isTouchedRow(field('家賃'))).toBe(false)
  })

  it('読めない・負の金額は、欄に理由を出して保存しない', () => {
    render(<AppRouter />)
    fireEvent.click(screen.getByRole('button', { name: '自分の数字で試す' }))
    const before = localStorage.getItem(PLAN_STORAGE_V2_KEY)

    showSection('暮らし')
    fireEvent.change(field('生活費'), { target: { value: '-5' } })
    expect(screen.getByRole('alert').textContent).toContain('0 以上')
    fireEvent.change(field('生活費'), { target: { value: 'あ' } })
    expect(screen.getByRole('alert').textContent).toContain('数字を入力して')
    expect(localStorage.getItem(PLAN_STORAGE_V2_KEY)).toBe(before)
  })

  it('毎月のカードの終わりを始まりより前にすると、保存を止めて理由を出す。直すと保存する', () => {
    render(<AppRouter />)
    fireEvent.click(screen.getByRole('button', { name: '自分の数字で試す' }))
    showSection('目標')
    addGoal('そのほか', 'この目標を追加')
    const before = localStorage.getItem(PLAN_STORAGE_V2_KEY)
    const from = Number(field('から').value)

    fireEvent.change(field('まで'), { target: { value: String(from - 1) } })
    expect(screen.getByRole('status').textContent).toContain('修正するまで保存されません')
    expect(localStorage.getItem(PLAN_STORAGE_V2_KEY)).toBe(before)

    fireEvent.change(field('まで'), { target: { value: String(from + 2) } })
    expect(screen.queryByRole('status')).toBeNull()
    expect(stored().touched).toContain('goals.goal-1.to')
  })

  it('カードの型を一度きりに替え、オフにし、2 回押して消す', () => {
    render(<AppRouter />)
    fireEvent.click(screen.getByRole('button', { name: '自分の数字で試す' }))
    showSection('目標')
    addGoal('そのほか', 'この目標を追加')

    fireEvent.click(screen.getByRole('radio', { name: '一度きり' }))
    expect(field('使う時期')).toBeTruthy()
    expect(stored().touched).toContain('goals.goal-1.variant')

    // 足したカードは子どもの費用のカード（子ごとに付く。T9）の後ろに入り、開いている
    const card = openCard()
    fireEvent.click(within(card).getByRole('checkbox', { name: '計算に含める' }))
    expect((stored().plan.goals[1] as { enabled: boolean }).enabled).toBe(false)

    const remove = within(card).getByRole('button', { name: '削除' })
    fireEvent.click(remove)
    expect(stored().plan.goals).toHaveLength(2)
    fireEvent.click(within(card).getByRole('button', { name: '本当に削除' }))
    expect(goalKinds()).toEqual(['childCost'])
    expect(stored().touched.some((key) => key.startsWith('goals.goal-1'))).toBe(false)
  })

  it('型を毎月 ⇄ 一度きりで替えると、雛形に戻った金額・時期の印も外れる', () => {
    render(<AppRouter />)
    fireEvent.click(screen.getByRole('button', { name: '自分の数字で試す' }))
    showSection('目標')
    addGoal('そのほか', 'この目標を追加')
    fireEvent.change(field('月額'), { target: { value: '3' } })
    fireEvent.change(field('から'), { target: { value: String(Number(field('から').value) + 1) } })
    expect(stored().touched).toEqual(
      expect.arrayContaining(['goals.goal-1.amount', 'goals.goal-1.from']),
    )

    fireEvent.click(screen.getByRole('radio', { name: '一度きり' }))
    expect(stored().touched).toContain('goals.goal-1.variant')
    for (const field of ['amount', 'from', 'to', 'at', 'saved']) {
      expect(stored().touched).not.toContain(`goals.goal-1.${field}`)
    }
    expect(isTouchedRow(within(openCard()).getByLabelText(/^金額/))).toBe(false)

    // 支出 ⇄ 収入（同じ毎月）は金額と期間が残るので、印も残す
    fireEvent.click(screen.getByRole('radio', { name: '毎月の支出' }))
    fireEvent.change(field('月額'), { target: { value: '3' } })
    fireEvent.click(screen.getByRole('radio', { name: '毎月の収入' }))
    expect(stored().touched).toContain('goals.goal-1.amount')
  })

  it('子とパートナーの「外す」は 1 回で外れる（確かめない。D64）。外すとその行の印も外れる', () => {
    render(<AppRouter />)
    fireEvent.click(screen.getByRole('button', { name: '自分の数字で試す' }))
    addSecondChild()
    const family = familyPage()
    fireEvent.change(field('1人目の子どもの生まれ年'), { target: { value: '2011' } })
    const childKey = stored().touched.find((key) => key.startsWith('children.'))
    expect(childKey).toBeTruthy()

    fireEvent.click(within(family).getByRole('button', { name: '1人目の子どもを外す' }))
    expect(storedChildren()).toHaveLength(1)
    expect(within(family).queryByRole('button', { name: '2人目の子どもを外す' })).toBeNull()
    expect(stored().touched).not.toContain(childKey)

    fireEvent.click(within(family).getByRole('button', { name: '子どもを追加' }))
    expect(within(family).getByRole('button', { name: '2人目の子どもを外す' })).toBeTruthy()

    fireEvent.click(within(family).getByRole('button', { name: 'パートナーを外す' }))
    expect(within(family).getByRole('button', { name: 'パートナーを追加' })).toBeTruthy()
    // 本人には「外す」が無い。パートナーを足すと、その行の右に「外す」が戻る
    expect(within(family).queryByRole('button', { name: '本人を外す' })).toBeNull()
    fireEvent.click(within(family).getByRole('button', { name: 'パートナーを追加' }))
    expect(field('パートナーの生まれ年')).toBeTruthy()
    expect(within(family).getByRole('button', { name: 'パートナーを外す' })).toBeTruthy()
  })

  it('家族は 1 人 1 行：見える字は「本人」「パートナー」「1人目」で、読み上げは「本人の生まれ年」など（T21）', () => {
    render(<AppRouter />)
    fireEvent.click(screen.getByRole('button', { name: '自分の数字で試す' }))
    const family = familyPage()
    expect(field('本人の生まれ年')).toBeTruthy()
    expect(field('パートナーの生まれ年')).toBeTruthy()
    expect(screen.getByRole('combobox', { name: '1人目の子どもの生まれ月' })).toBeTruthy()
    // 「外す」は、その人の欄と同じ行（同じ .plan__person）にある
    const partnerRow = field('パートナーの生まれ年').closest('.plan__person')
    expect(partnerRow?.querySelector('button')?.getAttribute('aria-label')).toBe('パートナーを外す')
    // 画面のどこにも「もう 1 人」を出さない
    expect(document.body.textContent).not.toContain('もう 1 人')
    expect(within(family).queryByRole('heading', { name: '本人' })).toBeNull()
  })

  it('2 回押しの確かめは、10 秒置いてから押しても効き、15 秒で元に戻る（T57）', () => {
    vi.useFakeTimers()
    try {
      render(<AppRouter />)
      fireEvent.click(screen.getByRole('button', { name: '自分の数字で試す' }))
      showSection('目標')
      fireEvent.click(screen.getByRole('button', { name: '入力を消して見本に戻す' }))
      act(() => {
        vi.advanceTimersByTime(10000)
      })
      expect(screen.getByRole('button', { name: '本当に消して戻す' })).toBeTruthy()
      act(() => {
        vi.advanceTimersByTime(5000)
      })
      expect(screen.getByRole('button', { name: '入力を消して見本に戻す' })).toBeTruthy()
    } finally {
      vi.useRealTimers()
    }
  })

  it('2 回押しの確かめは、1 回目から 10 秒置いて押すと実際に消える（T57）', () => {
    vi.useFakeTimers()
    try {
      render(<AppRouter />)
      fireEvent.click(screen.getByRole('button', { name: '自分の数字で試す' }))
      showSection('目標')
      fireEvent.click(screen.getByRole('button', { name: '入力を消して見本に戻す' }))
      act(() => {
        vi.advanceTimersByTime(10000)
      })
      fireEvent.click(screen.getByRole('button', { name: '本当に消して戻す' }))
      expect(localStorage.getItem(PLAN_STORAGE_V2_KEY)).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('年収の「i」は、見本のままでも開き、もう一度押すと閉じる（D64）', () => {
    window.location.hash = '#/plan/income'
    render(<AppRouter />)
    const info = screen.getAllByRole('button', { name: '年収（額面）の説明' })[0] as HTMLElement
    fireEvent.pointerEnter(info, { pointerType: 'mouse' })
    fireEvent.click(info)
    expect(screen.getByRole('tooltip')).toBeTruthy()
    fireEvent.click(info)
    expect(screen.queryByRole('tooltip')).toBeNull()
  })

  it('壊れた保存があるときは、「計画」にも知らせを出し、「自分の数字で試す」は 2 回押しで前の保存を消す', () => {
    localStorage.setItem(PLAN_STORAGE_V2_KEY, '{壊れた')
    window.location.hash = '#/plan'
    render(<AppRouter />)
    expect(screen.getByRole('alert').textContent).toContain('見本を表示しています')

    fireEvent.click(screen.getByRole('button', { name: '自分の数字で試す' }))
    expect(localStorage.getItem(PLAN_STORAGE_V2_KEY)).toBe('{壊れた')
    fireEvent.click(screen.getByRole('button', { name: '前の保存データを消して始める' }))
    expect(goalKinds()).toEqual(['childCost'])
    expect(screen.queryByText('見本')).toBeNull()
  })

  it('入力を消して見本に戻す（T23）：見本のあいだは出ず、自分の計画では目標のページの下で 2 回押しで保存を消して「結果」の見本に戻り、開き直しても見本のまま', () => {
    window.location.hash = '#/plan/goals'
    render(<AppRouter />)
    expect(screen.queryByRole('button', { name: '入力を消して見本に戻す' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '自分の数字で試す' }))
    showSection('暮らし')
    fireEvent.change(field('生活費'), { target: { value: '31' } })
    expect(localStorage.getItem(PLAN_STORAGE_V2_KEY)).not.toBeNull()
    // 目標のページのいちばん下にだけ出す
    expect(screen.queryByRole('button', { name: '入力を消して見本に戻す' })).toBeNull()
    showSection('目標')

    // 1 回目は確かめの言葉に変わるだけで、何も消さない
    fireEvent.click(screen.getByRole('button', { name: '入力を消して見本に戻す' }))
    expect(localStorage.getItem(PLAN_STORAGE_V2_KEY)).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '本当に消して戻す' }))

    expect(localStorage.getItem(PLAN_STORAGE_V2_KEY)).toBeNull()
    expect(window.location.hash).toBe('#/')
    expect(screen.getByText('見本')).toBeTruthy()
    expect(screen.getByRole('button', { name: '自分の数字で試す' })).toBeTruthy()

    cleanup()
    window.location.hash = '#/plan/living'
    render(<AppRouter />)
    expect(screen.getByText('見本')).toBeTruthy()
    expect(field('生活費').matches(':disabled')).toBe(true)
  })

  it('見本の世帯に戻そうとして保存を消せなければ、自分の計画のまま「計画」に留まって知らせる（T23）', () => {
    const removeItem = vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('保存を禁じた設定')
    })
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      render(<AppRouter />)
      fireEvent.click(screen.getByRole('button', { name: '自分の数字で試す' }))
      const before = localStorage.getItem(PLAN_STORAGE_V2_KEY)

      showSection('目標')
      fireEvent.click(screen.getByRole('button', { name: '入力を消して見本に戻す' }))
      fireEvent.click(screen.getByRole('button', { name: '本当に消して戻す' }))

      expect(screen.getByRole('alert').textContent).toContain('見本に戻していません')
      expect(window.location.hash).toBe('#/plan/goals')
      expect(screen.queryByText('見本')).toBeNull()
      expect(localStorage.getItem(PLAN_STORAGE_V2_KEY)).toBe(before)
      expect(consoleError).toHaveBeenCalled()
    } finally {
      removeItem.mockRestore()
      consoleError.mockRestore()
    }
  })

  /** 保存した市区町村のコード */
  const storedMunicipality = () =>
    (stored().plan as unknown as { municipality: string }).municipality

  it('市区町村は、見本の架空のコードを見せずに空の欄で始まり、触っただけでは保存が変わらない', () => {
    render(<AppRouter />)
    fireEvent.click(screen.getByRole('button', { name: '自分の数字で試す' }))
    const before = localStorage.getItem(PLAN_STORAGE_V2_KEY)

    showSection('暮らし')
    expect(field('市区町村').value).toBe('')
    expect(screen.queryByText('一覧に無いコード')).toBeNull()
    expect(screen.getByText('税金の計算に使います。空のままでも計算できます')).toBeTruthy()

    fireEvent.focus(field('市区町村'))
    fireEvent.blur(field('市区町村'))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(localStorage.getItem(PLAN_STORAGE_V2_KEY)).toBe(before)
  })

  it('市区町村は、名前が 1 件にだけ合えばコードで保存し、欄には名前を出す', () => {
    render(<AppRouter />)
    fireEvent.click(screen.getByRole('button', { name: '自分の数字で試す' }))
    const before = localStorage.getItem(PLAN_STORAGE_V2_KEY)

    showSection('暮らし')
    // 同じ名前が複数ある：打っている途中は理由を出さず、離れたときに出す。保存はしない
    fireEvent.change(field('市区町村'), { target: { value: '府中市' } })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(field('市区町村').getAttribute('aria-invalid')).toBe('true')
    fireEvent.blur(field('市区町村'))
    expect(screen.getByRole('alert').textContent).toContain('候補から選んで')
    expect(localStorage.getItem(PLAN_STORAGE_V2_KEY)).toBe(before)

    fireEvent.change(field('市区町村'), { target: { value: '横浜市' } })
    expect(storedMunicipality()).toBe('14100')
    fireEvent.blur(field('市区町村'))
    expect(field('市区町村').value).toBe('神奈川県 横浜市')

    // 消して空のまま離れたら、決まっていた市に戻る
    fireEvent.change(field('市区町村'), { target: { value: '' } })
    fireEvent.blur(field('市区町村'))
    expect(field('市区町村').value).toBe('神奈川県 横浜市')
    expect(storedMunicipality()).toBe('14100')

    // 一覧に無いコードも、自分で打った物は通す
    fireEvent.change(field('市区町村'), { target: { value: '99002' } })
    expect(storedMunicipality()).toBe('99002')
    fireEvent.blur(field('市区町村'))
    expect(field('市区町村').value).toBe('99002')
  })

  it('市区町村は、名前の一部を打つと候補が出て、押すか矢印と Enter で選べる', () => {
    // jsdom には scrollIntoView が無い
    Element.prototype.scrollIntoView = () => {}
    render(<AppRouter />)
    fireEvent.click(screen.getByRole('button', { name: '自分の数字で試す' }))
    showSection('暮らし')

    fireEvent.change(field('市区町村'), { target: { value: '横浜' } })
    fireEvent.click(screen.getByRole('option', { name: '神奈川県 横浜市' }))
    expect(storedMunicipality()).toBe('14100')
    expect(field('市区町村').value).toBe('神奈川県 横浜市')
    expect(screen.queryByRole('listbox')).toBeNull()

    fireEvent.change(field('市区町村'), { target: { value: '府中' } })
    // 日本語の変換を決める Enter では選ばない
    fireEvent.keyDown(field('市区町村'), { key: 'ArrowDown' })
    fireEvent.keyDown(field('市区町村'), { key: 'Enter', isComposing: true })
    expect(storedMunicipality()).toBe('14100')
    fireEvent.keyDown(field('市区町村'), { key: 'Enter' })
    expect(storedMunicipality()).toBe('13206')
    expect(field('市区町村').value).toBe('東京都 府中市')

    // Escape で候補を閉じる
    fireEvent.change(field('市区町村'), { target: { value: '府中' } })
    fireEvent.keyDown(field('市区町村'), { key: 'Escape' })
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('ながめるの目標の一覧から来たら、そのカードが開いている', () => {
    render(<AppRouter />)
    const goals = screen.getByRole('list', { name: '目標' })
    const first = within(goals).getAllByRole('link')[0]
    if (first === undefined) throw new Error('見本に目標が無い')
    fireEvent.click(first)
    const card = document.querySelector('details[open]')
    expect(card).not.toBeNull()
  })
})

describe('4 つの区分と案内（T21）', () => {
  beforeEach(() => {
    localStorage.clear()
    window.location.hash = ''
  })
  afterEach(() => {
    cleanup()
  })

  /** 保存の案内の進み具合（無ければ undefined） */
  const storedGuide = (): unknown =>
    (JSON.parse(localStorage.getItem(PLAN_STORAGE_V2_KEY) ?? '{}') as { guide?: unknown }).guide

  /** 区分の帯の字（「1 家族済み」のように、読み上げの「済み」も入る） */
  const navTexts = () =>
    within(screen.getByRole('navigation', { name: '計画の区分' }))
      .getAllByRole('link')
      .map((link) => link.textContent)

  it('自分の数字で試す → 家族 → 次へ ×3 → 目標を追加 → 必要な年収を見る で「結果」に着き、案内が外れる', () => {
    render(<AppRouter />)
    fireEvent.click(screen.getByRole('button', { name: '自分の数字で試す' }))
    expect(window.location.hash).toBe('#/plan/family')
    expect(storedGuide()).toEqual({ done: [] })
    const title = screen.getByRole('heading', { level: 1 })
    expect(title.textContent).toBe('家族構成')
    // 題へフォーカスが移る（読み上げが新しい題を読む）
    expect(document.activeElement).toBe(title)
    // 仮の値の注は出さない（D64）
    expect(screen.queryByText(/薄い数字は仮の値/)).toBeNull()
    expect(
      screen.getByText('入力した数字はこのブラウザに保存されます。外へは送りません。'),
    ).toBeTruthy()
    // 家族には「戻る」が無い。今いる区分は aria-current="step"
    expect(screen.queryByRole('button', { name: '戻る' })).toBeNull()
    expect(
      within(screen.getByRole('navigation', { name: '計画の区分' }))
        .getByRole('link', { name: /^1 家族/ })
        .getAttribute('aria-current'),
    ).toBe('step')

    fireEvent.click(screen.getByRole('button', { name: '次へ：収入' }))
    expect(window.location.hash).toBe('#/plan/income')
    expect(storedGuide()).toEqual({ done: ['family'] })
    expect(navTexts()).toEqual(['1 家族✓済み', '2 収入', '3 暮らし', '4 目標'])
    // 年収の補足は、項目名の横の「i」を押すと出る。もう一度押すと消える（D64）
    const info = screen.getAllByRole('button', { name: '年収（額面）の説明' })[0] as HTMLElement
    expect(screen.queryByText(/税金や社会保険料が引かれる前の金額です/)).toBeNull()
    fireEvent.click(info)
    expect(screen.getByText(/税金や社会保険料が引かれる前の金額です/)).toBeTruthy()
    fireEvent.click(info)
    expect(screen.queryByText(/税金や社会保険料が引かれる前の金額です/)).toBeNull()
    // 保存の注は家族だけに出す
    expect(screen.queryByText(/このブラウザに保存されます/)).toBeNull()
    // 収入の小見出しは「本人」「パートナー」。ここには「外す」を置かない
    expect(screen.getByRole('heading', { name: '本人' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'パートナー' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /を外す$/ })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '次へ：暮らし' }))
    expect(window.location.hash).toBe('#/plan/living')
    fireEvent.click(screen.getByRole('button', { name: '戻る' }))
    expect(window.location.hash).toBe('#/plan/income')
    fireEvent.click(screen.getByRole('button', { name: '次へ：暮らし' }))
    fireEvent.click(screen.getByRole('button', { name: '次へ：目標' }))
    expect(window.location.hash).toBe('#/plan/goals')
    expect(storedGuide()).toEqual({ done: ['family', 'income', 'living'] })
    expect(screen.getByText('金額や時期は、あとから何度でも直せます。')).toBeTruthy()

    // 自分で足した目標が無いあいだは線の「目標はあとで追加」。足すと「必要な年収を見る」
    expect(screen.getByRole('button', { name: '目標はあとで追加' })).toBeTruthy()
    addGoal('家', 'この家を追加')
    expect(screen.queryByRole('button', { name: '目標はあとで追加' })).toBeNull()
    // 足したあとも案内は続いている（欄を直して保存しても guide は残る）
    expect(storedGuide()).toEqual({ done: ['family', 'income', 'living'] })
    fireEvent.click(screen.getByRole('button', { name: '必要な年収を見る' }))

    expect(window.location.hash).toBe('#/')
    expect(storedGuide()).toBeUndefined()
    expect(screen.getByRole('region', { name: '概要' })).toBeTruthy()

    // 案内を終えたあとは、済みの印も案内の注も出さない
    fireEvent.click(screen.getByRole('link', { name: '計画' }))
    expect(window.location.hash).toBe('#/plan/family')
    expect(navTexts()).toEqual(['1 家族', '2 収入', '3 暮らし', '4 目標'])
    expect(
      screen.queryByText('入力した数字はこのブラウザに保存されます。外へは送りません。'),
    ).toBeNull()
  })

  it('案内を終えたあとに欄を直しに来たら、どの区分もボタンは「必要な年収を見る」だけで、結果へ戻る（D59）', () => {
    render(<AppRouter />)
    fireEvent.click(screen.getByRole('button', { name: '自分の数字で試す' }))
    showSection('目標')
    addGoal('家', 'この家を追加')
    fireEvent.click(screen.getByRole('button', { name: '必要な年収を見る' }))

    for (const label of ['家族', '収入', '暮らし', '目標'] as const) {
      fireEvent.click(screen.getByRole('link', { name: '計画' }))
      showSection(label)
      expect(screen.queryByRole('button', { name: /^次へ/ })).toBeNull()
      expect(screen.queryByRole('button', { name: '戻る' })).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: '必要な年収を見る' }))
      expect(window.location.hash).toBe('#/')
    }

    // 目標を 1 つ聞く画面の「戻る」（足さずに並びへ）は残る
    fireEvent.click(screen.getByRole('link', { name: '計画' }))
    showSection('目標')
    fireEvent.click(screen.getByRole('button', { name: '車' }))
    fireEvent.click(screen.getByRole('button', { name: '戻る' }))
    expect(window.location.hash).toBe('#/plan/goals')

    // 誤りがあれば結果へ移らず、その欄へ
    showSection('家族')
    const birth = field('本人の生まれ年')
    fireEvent.change(birth, { target: { value: 'あ' } })
    fireEvent.click(screen.getByRole('button', { name: '必要な年収を見る' }))
    expect(window.location.hash).toBe('#/plan/family')
    expect(document.activeElement).toBe(birth)
  })

  it('途中で閉じて開き直すと、「計画」は済んでいない最初の区分から始まる', () => {
    render(<AppRouter />)
    fireEvent.click(screen.getByRole('button', { name: '自分の数字で試す' }))
    fireEvent.click(screen.getByRole('button', { name: '次へ：収入' }))
    fireEvent.click(screen.getByRole('button', { name: '次へ：暮らし' }))

    cleanup()
    window.location.hash = ''
    render(<AppRouter />)
    fireEvent.click(screen.getByRole('link', { name: '計画' }))
    expect(window.location.hash).toBe('#/plan/living')
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('毎月の支出')
  })

  it('知らない区分名は家族へ。前の版のリンク（/plan?goal=）は目標の区分のそのカードへ', () => {
    window.location.hash = '#/plan/assumptions'
    render(<AppRouter />)
    expect(window.location.hash).toBe('#/plan/family')
    cleanup()

    const goalId = openPlanSession(localStorage, todayYearMonth(new Date())).plan.goals[0]?.id
    if (goalId === undefined) throw new Error('見本に目標が無い')
    window.location.hash = `#/plan?goal=${goalId}`
    render(<AppRouter />)
    expect(window.location.hash).toBe(`#/plan/goals?goal=${goalId}`)
    expect(document.querySelector('details[open]')).not.toBeNull()
  })

  it('誤りのある欄があると「次へ」で進まず、その欄へフォーカスを移す。畳みの中なら畳みを開く', () => {
    render(<AppRouter />)
    fireEvent.click(screen.getByRole('button', { name: '自分の数字で試す' }))

    // 家族：読めない生まれ年
    const birth = field('本人の生まれ年')
    fireEvent.change(birth, { target: { value: 'あ' } })
    fireEvent.click(screen.getByRole('button', { name: '次へ：収入' }))
    expect(window.location.hash).toBe('#/plan/family')
    expect(document.activeElement).toBe(birth)
    expect(storedGuide()).toEqual({ done: [] })
    fireEvent.change(birth, { target: { value: '1985' } })
    fireEvent.click(screen.getByRole('button', { name: '次へ：収入' }))
    expect(window.location.hash).toBe('#/plan/income')

    // 収入：畳みの中の欄をまたぐ問題（見込みに同じ年が 2 つ）。畳みは開いて、その行の欄へ
    const folds = document.querySelectorAll<HTMLDetailsElement>('details.fold')
    const selfFold = folds[0]
    if (selfFold === undefined) throw new Error('収入の畳みが無い')
    expect(selfFold.open).toBe(false)
    fireEvent.click(selfFold.querySelector('summary') as Element)
    fireEvent.click(within(selfFold).getByRole('button', { name: '年収が変わる予定を追加' }))
    fireEvent.click(within(selfFold).getByRole('button', { name: '年収が変わる予定を追加' }))
    const years = within(selfFold).getAllByLabelText<HTMLInputElement>(/^変わる年/)
    const [first, second] = years
    if (first === undefined || second === undefined) throw new Error('見込みの行が 2 つ無い')
    fireEvent.change(second, { target: { value: first.value } })
    expect(screen.getByRole('status').textContent).toContain('修正するまで保存されません')
    // 畳みを閉じても、「次へ」で開いてその欄へ
    selfFold.open = false
    fireEvent.click(screen.getByRole('button', { name: '次へ：暮らし' }))
    expect(window.location.hash).toBe('#/plan/income')
    expect(selfFold.open).toBe(true)
    expect(document.activeElement).toBe(first)
  })

  it('ほかの区分に欄をまたぐ問題があるときは進まず、上の知らせへ送る', () => {
    render(<AppRouter />)
    fireEvent.click(screen.getByRole('button', { name: '自分の数字で試す' }))
    showSection('目標')
    addGoal('そのほか', 'この目標を追加')
    fireEvent.change(field('まで'), { target: { value: String(Number(field('から').value) - 1) } })
    showSection('家族')
    fireEvent.click(screen.getByRole('button', { name: '次へ：収入' }))
    expect(window.location.hash).toBe('#/plan/family')
    expect(document.activeElement?.className).toBe('plan__alerts')
  })

  it('見本の世帯のあいだも 4 つの区分を行き来でき、畳みは開ける。最後のボタンは「結果」へ移るだけ', () => {
    window.location.hash = '#/plan/income'
    render(<AppRouter />)
    const fold = document.querySelector<HTMLDetailsElement>('details.fold')
    if (fold === null) throw new Error('畳みが無い')
    fireEvent.click(fold.querySelector('summary') as Element)
    expect(fold.open).toBe(true)
    // 畳みの中の欄も、見本のあいだは打てない（畳みの中は昇給率（年）など。副業は畳みの外。T31）
    expect(
      within(fold)
        .getByLabelText(/^昇給率（年）/)
        .matches(':disabled'),
    ).toBe(true)
    // 副業の欄は畳みの外に出ている
    const side = screen.getAllByLabelText(/^副業の所得/)[0]
    if (side === undefined) throw new Error('副業の欄が無い')
    expect(fold.contains(side)).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: '次へ：暮らし' }))
    expect(window.location.hash).toBe('#/plan/living')
    fireEvent.click(screen.getByRole('button', { name: '次へ：目標' }))
    // 見本には家などの目標があるので「必要な年収を見る」
    fireEvent.click(screen.getByRole('button', { name: '必要な年収を見る' }))
    expect(window.location.hash).toBe('#/')
    expect(localStorage.getItem(PLAN_STORAGE_V2_KEY)).toBeNull()
  })
})

describe('目標を 1 つずつ聞く画面（T46・D55）', () => {
  beforeEach(() => {
    localStorage.clear()
    window.location.hash = ''
  })
  afterEach(() => {
    cleanup()
  })

  const button = (name: string) => screen.getByRole('button', { name })
  const title = () => screen.getByRole('heading', { level: 1 })
  /** 目標の区分を、自分の計画で開く */
  const openGoals = () => {
    render(<AppRouter />)
    fireEvent.click(button('自分の数字で試す'))
    showSection('目標')
  }

  it('行を押すと、その 1 つだけを聞く。足すまでは保存せず、足すと並びに戻って、直した欄の印も付く', () => {
    openGoals()
    expect(title().textContent).toBe('やりたいこと')
    fireEvent.click(button('家'))
    expect(title().textContent).toBe('いつ、いくらの家を買いますか？')
    expect(document.activeElement).toBe(title())
    // 先に決める 4 つは畳みの外、残りは畳みの中（貯めた額は、畳みの中だと気づかれなかった。D61）
    for (const name of ['買う年', '価格', '頭金', 'すでに貯めた額']) {
      expect(field(name).closest('details')).toBeNull()
    }
    for (const name of ['ローンの年数', '毎月の維持費']) {
      expect(field(name).closest('details')?.open).toBe(false)
    }
    // ほかの目標・最後のボタンは出さない
    expect(screen.queryByText('子どもの費用（1人目）')).toBeNull()
    expect(screen.queryByRole('button', { name: '目標はあとで追加' })).toBeNull()

    fireEvent.change(field('価格'), { target: { value: '5000' } })
    expect(goalKinds()).not.toContain('home')

    fireEvent.click(button('この家を追加'))
    expect(window.location.hash).toBe('#/plan/goals')
    expect(title().textContent).toBe('やりたいこと')
    expect(stored().plan.goals.at(-1)).toMatchObject({
      id: 'goal-1',
      kind: 'home',
      price: 50000000,
    })
    expect(stored().touched).toEqual(['goals.goal-1.price'])
    expect(button('必要な年収を見る')).toBeTruthy()
    // 足したカードは閉じて入る。続けて足せる
    expect(document.querySelector('details[open]')).toBeNull()
    expect(screen.getByRole('heading', { name: '目標を追加' })).toBeTruthy()
  })

  it.each([
    ['家', undefined],
    ['車', undefined],
    ['大学資金（1人目）', undefined],
    ['老後資金', undefined],
    ['そのほか', '一度きり'],
  ])('%s：すでに貯めた額を、畳みを開かずに入れられる（D61）', (name, variant) => {
    openGoals()
    fireEvent.click(button(name))
    if (variant !== undefined) fireEvent.click(screen.getByRole('radio', { name: variant }))
    expect(field('すでに貯めた額').closest('details')).toBeNull()
  })

  it('家のすでに貯めた額には、頭金と諸費用を合わせた今の額を添える（D61）', () => {
    openGoals()
    fireEvent.click(button('家'))
    fireEvent.change(field('価格'), { target: { value: '5000' } })
    fireEvent.change(field('頭金'), { target: { value: '300' } })
    // 諸費用は価格の 6%（300 万円）
    expect(screen.getByText(/^頭金と諸費用を合わせた600万円のうち/)).toBeTruthy()
    // 端数を丸めない（丸めて減った額をそのまま入れると、足りない扱いになる）
    fireEvent.change(field('価格'), { target: { value: '4999' } })
    expect(screen.getByText(/^頭金と諸費用を合わせた599\.94万円のうち/)).toBeTruthy()
  })

  it('「戻る」とほかのタブでは計画に入らない。書きかけは、もう一度開くと残っている', () => {
    openGoals()
    const before = localStorage.getItem(PLAN_STORAGE_V2_KEY)
    fireEvent.click(button('車'))
    fireEvent.change(field('価格'), { target: { value: '150' } })
    fireEvent.click(button('戻る'))
    expect(title().textContent).toBe('やりたいこと')
    // 別の種類を書きかけても、先の書きかけは消えない
    fireEvent.click(button('家'))
    fireEvent.change(field('価格'), { target: { value: '5000' } })
    fireEvent.click(button('戻る'))

    fireEvent.click(screen.getByRole('link', { name: '結果' }))
    fireEvent.click(screen.getByRole('link', { name: '計画' }))
    showSection('目標')
    expect(localStorage.getItem(PLAN_STORAGE_V2_KEY)).toBe(before)
    fireEvent.click(button('車'))
    expect(field('価格').value).toBe('150')
    fireEvent.click(button('戻る'))
    fireEvent.click(button('家'))
    expect(field('価格').value).toBe('5,000')
    fireEvent.click(button('戻る'))
    fireEvent.click(button('車'))

    // 足したあとの 2 台目は、雛形から始まる
    fireEvent.click(button('この車を追加'))
    fireEvent.click(button('車'))
    expect(field('価格').value).not.toBe('150')
  })

  it('誤りがあるあいだは足さず、その欄へフォーカスを移す。畳みの中なら開く', () => {
    openGoals()
    fireEvent.click(button('家'))
    // 頭金が価格より多い（欄をまたぐ問題）
    fireEvent.change(field('頭金'), { target: { value: '9000' } })
    fireEvent.click(button('この家を追加'))
    expect(goalKinds()).not.toContain('home')
    expect(document.activeElement).toBe(field('頭金'))
    fireEvent.change(field('頭金'), { target: { value: '500' } })

    // 読めない数（畳みの中）
    fireEvent.change(field('ローンの年数'), { target: { value: 'あ' } })
    fireEvent.click(button('この家を追加'))
    expect(goalKinds()).not.toContain('home')
    expect(field('ローンの年数').closest('details')?.open).toBe(true)
    expect(document.activeElement).toBe(field('ローンの年数'))

    fireEvent.change(field('ローンの年数'), { target: { value: '30' } })
    fireEvent.click(button('この家を追加'))
    expect(stored().plan.goals.at(-1)).toMatchObject({ kind: 'home', loanYears: 30 })
  })

  it('知らない種類・もう足した老後資金・見本の世帯では、聞く画面を出さず並びを出す', () => {
    window.location.hash = '#/plan/goals?add=home'
    render(<AppRouter />)
    // 見本の世帯：行は押せない
    expect(button('家').matches(':disabled')).toBe(true)
    expect(screen.queryByRole('button', { name: 'この家を追加' })).toBeNull()
    cleanup()

    window.location.hash = ''
    openGoals()
    fireEvent.click(button('老後資金'))
    fireEvent.click(button('老後資金を追加'))
    for (const add of ['retirement', 'boat']) {
      cleanup()
      window.location.hash = `#/plan/goals?add=${add}`
      render(<AppRouter />)
      expect(title().textContent).toBe('やりたいこと')
    }
  })
})

describe('仮の答え（T47・D56）', () => {
  beforeEach(() => {
    localStorage.clear()
    window.location.hash = ''
  })
  afterEach(() => {
    cleanup()
  })

  it('年収・生活費・家賃を直すたびに並びが減り、全部直すと（同じ額の打ち直しでも）ふつうの答えに戻る', () => {
    render(<AppRouter />)
    // 見本の世帯は、はじめから見本と断っているので「仮」にしない
    expect(screen.queryByRole('list', { name: '仮の数字のままの項目' })).toBeNull()
    startOwnFinished()
    showSection('目標')
    addGoal('車', 'この車を追加')

    const rows = () => {
      fireEvent.click(screen.getByRole('link', { name: '結果' }))
      const list = screen.queryByRole('list', { name: '仮の数字のままの項目' })
      return list === null
        ? []
        : within(list)
            .getAllByRole('link')
            .map((link) => link.querySelector('.summary__default-name')?.textContent)
    }
    expect(rows()).toEqual(['年収', '生活費', '家賃'])
    expect(document.querySelector('.home__stairs')?.classList.contains('is-tentative')).toBe(true)

    // 打ってから消した欄は仮の数字に戻るので、並びから消えない（T48）
    for (const [link, label] of [
      [/^年収/, /^年収（額面）/],
      [/^生活費/, /^生活費/],
      [/^家賃/, /^家賃/],
    ] as const) {
      fireEvent.click(screen.getByRole('link', { name: link }))
      const input = screen.getAllByLabelText<HTMLInputElement>(label)[0]
      if (input === undefined) throw new Error('欄が無い')
      fireEvent.focus(input)
      fireEvent.change(input, { target: { value: '3' } })
      fireEvent.change(input, { target: { value: '' } })
      fireEvent.blur(input)
      expect(rows()).toEqual(['年収', '生活費', '家賃'])
    }

    // 行を押すと、その区分へ。仮の数字と同じ額を打ち直しても、自分の数字にしたことになる
    fireEvent.click(screen.getByRole('link', { name: /^生活費/ }))
    expect(window.location.hash).toBe('#/plan/living')
    for (const name of ['生活費', '家賃']) {
      const input = field(name)
      const same = input.value
      fireEvent.focus(input)
      fireEvent.change(input, { target: { value: same } })
      fireEvent.blur(input)
    }
    expect(rows()).toEqual(['年収'])

    fireEvent.click(screen.getByRole('link', { name: /^年収/ }))
    expect(window.location.hash).toBe('#/plan/income')
    const [self, partner] = screen.getAllByLabelText(/^年収（額面）/)
    if (self === undefined || partner === undefined) throw new Error('年収の欄が 2 つ無い')
    fireEvent.change(self, { target: { value: '600' } })
    expect(rows()).toEqual(['パートナーの年収'])
    fireEvent.click(screen.getByRole('link', { name: '計画' }))
    showSection('収入')
    fireEvent.change(screen.getAllByLabelText(/^年収（額面）/)[1] as HTMLElement, {
      target: { value: '400' },
    })
    expect(rows()).toEqual([])
    expect(document.querySelector('.home__stairs')?.classList.contains('is-tentative')).toBe(false)
    expect(screen.getByRole('region', { name: '概要' }).textContent).toContain('やりたいことを全部')
  })
})

describe('家のカード（T7）', () => {
  beforeEach(() => {
    localStorage.clear()
    window.location.hash = ''
  })
  afterEach(() => {
    cleanup()
  })

  /** 保存した家のカード */
  const storedHome = () =>
    (stored().plan.goals as { kind: string; downPayment: number }[]).find((g) => g.kind === 'home')

  it('自分の数字で試す → 家を追加 → 頭金を変える → 毎月いくらと「結果」が変わり、開き直しても残る', () => {
    render(<AppRouter />)
    startOwnFinished()
    showSection('目標')
    addGoal('家', 'この家を追加')
    expect(storedHome()).toBeDefined()

    // 開いた状態で入り、借入額の目安が出る
    const card = document.querySelector('details[open]')
    if (card === null) throw new Error('家のカードが開いていない')
    expect(card.textContent).toContain('借入額')
    expect(card.textContent).toContain('返済')
    const summary = () => card.querySelector('summary')?.textContent ?? ''
    const before = summary()

    // 頭金を 2 倍にすると、借入額が減って返済（＝閉じた見出しの毎月いくら）が下がる
    const down = field('頭金')
    fireEvent.change(down, { target: { value: '800' } })
    expect(storedHome()?.downPayment).toBe(8000000)
    expect(stored().touched).toContain('goals.goal-1.downPayment')
    expect(summary()).not.toBe(before)

    // 頭金が価格を超えると、欄の下に理由を出して保存しない
    fireEvent.change(field('頭金'), { target: { value: '99999' } })
    expect(screen.getByText('価格以下にしてください')).toBeTruthy()
    expect(storedHome()?.downPayment).toBe(8000000)
    fireEvent.change(field('頭金'), { target: { value: '800' } })

    fireEvent.click(screen.getByRole('link', { name: '結果' }))
    const expected = evaluatePlan(openPlanSession(localStorage, todayYearMonth(new Date())).plan)
    if (!expected.ok) throw new Error(expected.message)
    expect(expected.evaluation.bands.some((b) => b.label === '返済')).toBe(true)
    const goals = screen.getByRole('list', { name: '目標' })
    expect(within(goals).getByText('家')).toBeTruthy()

    cleanup()
    window.location.hash = '#/plan/goals'
    render(<AppRouter />)
    expect(storedHome()?.downPayment).toBe(8000000)
    expect(screen.getByText('家', { selector: '.card__name' })).toBeTruthy()
  })
})

describe('車のカード（T8）', () => {
  beforeEach(() => {
    localStorage.clear()
    window.location.hash = ''
  })
  afterEach(() => {
    cleanup()
  })

  /** 保存した車のカード */
  const storedCar = () =>
    (
      stored().plan.goals as {
        kind: string
        payment: { type: string; years?: number }
        replaceEveryYears: number | null
      }[]
    ).find((g) => g.kind === 'car')

  it('自分の数字で試す → 車を追加 → 現金からローンに替える → 帯が積立から返済に変わり、「結果」が変わり、開き直しても残る', () => {
    render(<AppRouter />)
    startOwnFinished()
    fireEvent.click(screen.getByRole('link', { name: '結果' }))
    const before = evaluatePlan(openPlanSession(localStorage, todayYearMonth(new Date())).plan)
    if (!before.ok) throw new Error(before.message)
    fireEvent.click(screen.getByRole('link', { name: '計画' }))
    showSection('目標')

    addGoal('車', 'この車を追加')
    expect(storedCar()?.payment).toEqual({ type: 'cash' })
    const card = document.querySelector('details[open]')
    if (!(card instanceof HTMLElement)) throw new Error('車のカードが開いていない')
    // 帯の名前の一覧（「次の車の積立」が「車の積立」を含むので、文字列ではなく名前の配列で比べる）
    const bands = () =>
      within(within(card).getByRole('list', { name: '車の内訳' }))
        .getAllByRole('listitem')
        .map((item) => item.firstElementChild?.textContent ?? '')
    expect(bands()).toContain('車の積立')
    expect(bands()).not.toContain('車のローンの返済')
    // 現金のときはすでに貯めた額を聞き、ローンの年数は聞かない
    expect(within(card).queryByLabelText(/^すでに貯めた額/)).not.toBeNull()
    expect(within(card).queryByLabelText(/^ローンの年数/)).toBeNull()

    fireEvent.click(within(card).getByRole('radio', { name: 'ローン' }))
    expect(storedCar()?.payment).toEqual({ type: 'loan', years: 5 })
    expect(stored().touched).toContain('goals.goal-1.payment')
    expect(bands()).toContain('車のローンの返済')
    expect(bands()).not.toContain('車の積立')
    expect(within(card).queryByLabelText(/^すでに貯めた額/)).toBeNull()
    fireEvent.change(within(card).getByLabelText(/^ローンの年数/), { target: { value: '4' } })
    expect(storedCar()?.payment).toEqual({ type: 'loan', years: 4 })

    // 買い替えないにすると、次の車の積立が消える
    expect(bands()).toContain('次の車の積立')
    fireEvent.click(within(card).getByRole('radio', { name: '買い替えない' }))
    expect(storedCar()?.replaceEveryYears).toBeNull()
    expect(bands()).not.toContain('次の車の積立')

    // 「結果」の階段が変わる（車の内訳が要る手取りに入る）
    fireEvent.click(screen.getByRole('link', { name: '結果' }))
    const after = evaluatePlan(openPlanSession(localStorage, todayYearMonth(new Date())).plan)
    if (!after.ok) throw new Error(after.message)
    expect(after.evaluation.steps).not.toEqual(before.evaluation.steps)
    expect(after.evaluation.bands.some((b) => b.label === '車のローンの返済')).toBe(true)
    const goals = screen.getByRole('list', { name: '目標' })
    expect(within(goals).getByText('車')).toBeTruthy()

    cleanup()
    window.location.hash = '#/plan/goals'
    render(<AppRouter />)
    expect(storedCar()?.payment).toEqual({ type: 'loan', years: 4 })
    expect(screen.getByText('車', { selector: '.card__name' })).toBeTruthy()
  })

  it('買う年に今年を選ぶと、欄の下に扱いが出て、車の積立が残る（もう持っている扱いにしない。T37）', () => {
    const today = todayYearMonth(new Date())
    const thisYear = today.year
    render(<AppRouter />)
    startOwnFinished()
    showSection('目標')
    addGoal('車', 'この車を追加')
    const card = openCard()
    // 今月が 12 月なら、計算は来年 1 月に買う扱いなので、補足もそれに合わせる
    const note =
      today.month === 12
        ? '今月が12月なので、来年1月に買うとして計算します。もう買ったなら去年を選んでください。'
        : '今年は12月に買うとして計算します。もう買ったなら去年を選んでください。'
    const bands = () =>
      within(within(card).getByRole('list', { name: '車の内訳' }))
        .getAllByRole('listitem')
        .map((item) => item.firstElementChild?.textContent ?? '')

    fireEvent.change(within(card).getByLabelText(/^買う年/), {
      target: { value: String(thisYear) },
    })
    expect(within(card).getByText(note)).toBeTruthy()
    expect(bands()).toContain('車の積立')

    fireEvent.change(within(card).getByLabelText(/^買う年/), {
      target: { value: String(thisYear + 1) },
    })
    expect(within(card).queryByText(note)).toBeNull()
  })
})

describe('子どもの費用のカード（T9）', () => {
  beforeEach(() => {
    localStorage.clear()
    window.location.hash = ''
  })
  afterEach(() => {
    cleanup()
  })

  /** 保存した子どもの費用のカード */
  const storedChildCosts = () =>
    (
      stored().plan.goals as {
        kind: string
        childId: string
        schools: { highSchool: string }
        cramSchools: unknown[]
      }[]
    ).filter((g) => g.kind === 'childCost')

  /** 名前でカードを探して開く */
  const openByName = (name: string): HTMLElement => {
    const summary = screen.getByText(name).closest('summary')
    const card = summary?.closest('details')
    if (summary === null || summary === undefined || !(card instanceof HTMLElement)) {
      throw new Error(`カードが無い: ${name}`)
    }
    if (!card.hasAttribute('open')) fireEvent.click(summary)
    return card
  }

  /** カードの帯の「名前 月額」の一覧 */
  const bandTexts = (card: HTMLElement, name: string) =>
    within(within(card).getByRole('list', { name: `${name}の内訳` }))
      .getAllByRole('listitem')
      .map((item) => item.textContent ?? '')

  it('自分の数字で試す → 子の数だけカードがある → 高校を私立にすると帯と「結果」が変わる → 子どもを足すとカードが増え、外すと消える → 開き直しても残る', () => {
    render(<AppRouter />)
    fireEvent.click(screen.getByRole('button', { name: '自分の数字で試す' }))
    expect(storedChildCosts().map((g) => g.childId)).toEqual(['child-1'])
    addSecondChild()
    expect(storedChildCosts().map((g) => g.childId)).toEqual(['child-1', 'child-2'])
    showSection('目標')
    const before = evaluatePlan(openPlanSession(localStorage, todayYearMonth(new Date())).plan)
    if (!before.ok) throw new Error(before.message)

    const name = '子どもの費用（2人目）'
    const card = openByName(name)
    // 消すボタンは無い（子を外すと消える）。オン・オフはある
    expect(within(card).queryByRole('button', { name: '削除' })).toBeNull()
    expect(within(card).getByRole('checkbox', { name: '計算に含める' })).toBeTruthy()
    const publicBands = bandTexts(card, name)
    // カードの中の帯の名前には「（2人目）」を付けない（カードの名前に出ている）
    expect(publicBands.some((text) => text.startsWith('学校月'))).toBe(true)
    expect(publicBands.some((text) => text.includes('人目'))).toBe(false)

    fireEvent.click(
      within(within(card).getByRole('radiogroup', { name: /^高校/ })).getByRole('radio', {
        name: '私立',
      }),
    )
    const [, second] = storedChildCosts()
    expect(second?.schools.highSchool).toBe('private')
    expect(stored().touched).toContain('goals.childcost-child-2.highSchool')
    expect(bandTexts(card, name)).not.toEqual(publicBands)

    // 塾の行を足して、学年を逆にすると保存を止める
    fireEvent.click(within(card).getByRole('button', { name: '塾を追加' }))
    expect(storedChildCosts()[1]?.cramSchools).toHaveLength(1)
    const from = within(card).getByLabelText('塾の 1 行目の始まりの学年')
    const to = within(card).getByLabelText('塾の 1 行目の終わりの学年')
    fireEvent.change(from, { target: { value: '12' } })
    fireEvent.change(to, { target: { value: '7' } })
    // 理由は、その行の学年の下に 1 つだけ（帯の所に同じ誤りを重ねない）
    const row = within(card).getByRole('group', { name: '塾の 1 行目' })
    expect(within(row).getByText('始まりの学年以降にしてください')).toBeTruthy()
    expect(screen.getAllByText('始まりの学年以降にしてください')).toHaveLength(1)
    expect(within(card).queryAllByRole('alert')).toHaveLength(1)
    fireEvent.change(to, { target: { value: '12' } })
    expect(screen.queryByText('始まりの学年以降にしてください')).toBeNull()
    expect(bandTexts(card, name).some((text) => text.startsWith('塾月'))).toBe(true)

    fireEvent.click(screen.getByRole('link', { name: '結果' }))
    const after = evaluatePlan(openPlanSession(localStorage, todayYearMonth(new Date())).plan)
    if (!after.ok) throw new Error(after.message)
    expect(after.evaluation.years).not.toEqual(before.evaluation.years)
    // 入力の途中なので、「結果」は「続きを入力する」だけ（目標の一覧は出さない。T25）
    expect(screen.getByRole('link', { name: '続きを入力する' })).toBeTruthy()
    expect(screen.queryByRole('list', { name: '目標' })).toBeNull()
    fireEvent.click(screen.getByRole('link', { name: '計画' }))

    // 案内の途中（どの区分も済んでいない）なので、「計画」のタブは家族から開く
    const family = familyPage()
    fireEvent.click(within(family).getByRole('button', { name: '子どもを追加' }))
    expect(storedChildCosts().map((g) => g.childId)).toEqual(['child-1', 'child-2', 'child-3'])
    showSection('目標')
    expect(screen.getByText('子どもの費用（3人目）')).toBeTruthy()

    showSection('家族')
    fireEvent.click(within(familyPage()).getByRole('button', { name: '1人目の子どもを外す' }))
    expect(storedChildCosts().map((g) => g.childId)).toEqual(['child-2', 'child-3'])
    // 外した子のカードの印は残らない。残った子のカードの印は残る
    expect(stored().touched.some((key) => key.startsWith('goals.childcost-child-1'))).toBe(false)
    expect(stored().touched).toContain('goals.childcost-child-2.highSchool')

    cleanup()
    window.location.hash = '#/plan/goals'
    render(<AppRouter />)
    expect(storedChildCosts().map((g) => g.childId)).toEqual(['child-2', 'child-3'])
    expect(storedChildCosts()[0]?.schools.highSchool).toBe('private')
    expect(screen.getByText('子どもの費用（1人目）')).toBeTruthy()
    expect(screen.getByText('子どもの費用（2人目）')).toBeTruthy()
  })
})

describe('目標の重さ（T11）', () => {
  beforeEach(() => {
    localStorage.clear()
    window.location.hash = ''
  })
  afterEach(() => {
    cleanup()
  })

  /** 空いている 2 行目（重さが出る前の高さを取っておく空白 1 字） */
  const BLANK = ' '

  /** カードの重さの文字。まだ出ていない・出さないカードは空白 1 字 */
  const weightIn = (card: Element): string => card.querySelector('.card__impact')?.textContent ?? ''

  /** カードの見出しの重さの文字（名前 → 文字）。まだ出ていないカードは無い */
  const weights = (): Map<string, string> =>
    new Map(
      [...document.querySelectorAll<HTMLElement>('details.card')].flatMap((card) => {
        const name = card.querySelector('.card__name')?.textContent ?? ''
        const weight = weightIn(card)
        return weight === BLANK ? [] : [[name, weight] as const]
      }),
    )

  /** 名前でカードを探す */
  const cardNamed = (name: string): HTMLElement => {
    const card = screen.getByText(name, { selector: '.card__name' }).closest('details')
    if (!(card instanceof HTMLElement)) throw new Error(`カードが無い: ${name}`)
    return card
  }

  /** 「結果」の階段の段の金額（押す所の読み上げ名「2032〜2034年 998万円」から、画面の万円を読む）のいちばん大きい物 */
  const highestStepOnScreen = (): number => {
    const amounts = screen
      .getAllByRole('button')
      .map((button) => /年 ([\d,]+)万円$/.exec(button.getAttribute('aria-label') ?? '')?.[1])
      .filter((text): text is string => text !== undefined)
      .map((text) => Number(text.replace(/,/g, '')))
    if (amounts.length === 0) throw new Error('階段の段が無い')
    return Math.max(...amounts)
  }

  it('見本のまま（入力が止まっている）でも、全部のカードの見出しに重さが出て、外して計算し直した差と同じ言葉になる', async () => {
    window.location.hash = '#/plan/goals'
    render(<AppRouter />)
    const plan = openPlanSession(localStorage, todayYearMonth(new Date())).plan
    await waitFor(() => expect(weights().size).toBe(plan.goals.length), { timeout: 20000 })

    // 画面の並びは、足した目標が先、子どもの費用が後（T46）
    const isChildCost = (goalId: string) =>
      plan.goals.find((goal) => goal.id === goalId)?.kind === 'childCost'
    const expected = goalImpacts(plan, planTables, appDefaults)
      .toSorted((a, b) => Number(isChildCost(a.goalId)) - Number(isChildCost(b.goalId)))
      .map((impact) => {
        const text = impactText(impact)
        return text === null
          ? null
          : `${text.lead}${text.amount === null ? '' : ` ${text.amount}`}${text.tail}`
      })
    expect([...weights().values()]).toEqual(expected)
    // 外すと上がるカード（大学資金は扶養に効く）と、いちばん高い段に関わらないカードがある
    expect([...weights().values()].some((text) => text.endsWith('上がる'))).toBe(true)
    expect([...weights().values()].some((text) => text.includes('変わらない'))).toBe(true)

    // 基準は並びの上に 1 回だけ。どの並びの中にも入れない（1 つの並びの額に読まれるため。D63）
    expect(document.querySelectorAll('.plan__peak')).toHaveLength(1)
    expect(document.querySelector('.plan__section .plan__peak')).toBeNull()
    // 「結果」のいちばん高い段と同じ数字
    const peak = document.querySelector('.plan__peak')?.textContent ?? ''
    fireEvent.click(screen.getByRole('link', { name: '結果' }))
    expect(peak).toMatch(/ピークの \d{4}(〜\d{4})?年$/)
    expect(peak).toContain(
      `全部かなえるのに必要な年収（家族の合計）${manNumber(highestStepOnScreen() * 10000)}万円`,
    )
  })

  it('目標が子どもの費用だけでも、必要な年収は「子どもの費用」の並びの外に出る（D63）', () => {
    render(<AppRouter />)
    startOwnFinished()
    showSection('目標')
    expect(screen.getByRole('heading', { name: '子どもの費用' })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: '目標' })).toBeNull()
    const peak = document.querySelector('.plan__peak')
    expect(peak?.textContent).toMatch(
      /^仮の数字で計算しています今の暮らしに必要な年収（家族の合計）[\d,]+万円ピークの /,
    )
    expect(peak?.closest('.plan__section')).toBeNull()
    // 年収・生活費・家賃が仮の数字のままなので「仮」の印が付く（D56）
    expect(peak?.classList.contains('is-tentative')).toBe(true)
  })

  it('階段の終わりより後の目標があるあいだも「全部かなえるのに」と言わない（D63）', async () => {
    render(<AppRouter />)
    startOwnFinished()
    showSection('目標')
    addGoal('家', 'この家を追加')
    const label = () => document.querySelector('.plan__peak-label')?.textContent ?? ''
    expect(label()).toContain('全部かなえるのに')
    const year = within(openCard()).getByLabelText(/^買う年/)
    fireEvent.change(year, { target: { value: '2075' } })
    fireEvent.blur(year)
    await waitFor(() => expect(label()).not.toContain('全部'), { timeout: 20000 })
    expect(label()).toContain('必要な年収（家族の合計）')
  })

  it('計算から外した目標があるあいだは「全部かなえるのに」と言わない（D63）', async () => {
    render(<AppRouter />)
    startOwnFinished()
    showSection('目標')
    const label = () => document.querySelector('.plan__peak-label')?.textContent ?? ''
    // 自分で足した目標が無いあいだは、今の暮らしに必要な年収（D64）
    expect(label()).toContain('今の暮らしに')
    addGoal('家', 'この家を追加')
    expect(label()).toContain('全部かなえるのに')
    fireEvent.click(within(openCard()).getByRole('checkbox', { name: '計算に含める' }))
    await waitFor(() => expect(label()).not.toContain('全部'), { timeout: 20000 })
    expect(label()).toContain('必要な年収（家族の合計）')
  })

  it('自分の数字で試す → 家を追加 → 見出しに重さが出る → オフにすると「結果」のいちばん高い段が、出ていた数字のぶんだけ下がる → 開き直しても同じ', async () => {
    render(<AppRouter />)
    startOwnFinished()
    showSection('目標')
    addGoal('家', 'この家を追加')
    const card = openCard()
    await waitFor(() => expect(weightIn(card)).toMatch(/^外すと、必要な年収が [\d,]+万円下がる$/), {
      timeout: 20000,
    })
    const shown = Number(/([\d,]+)万円/.exec(weightIn(card))?.[1]?.replace(/,/g, ''))

    fireEvent.click(screen.getByRole('link', { name: '結果' }))
    const withHome = highestStepOnScreen()
    fireEvent.click(screen.getByRole('link', { name: '計画' }))
    showSection('目標')

    const homeCard = cardNamed('家')
    if (!homeCard.hasAttribute('open'))
      fireEvent.click(homeCard.querySelector('summary') as Element)
    fireEvent.click(within(homeCard).getByRole('checkbox', { name: '計算に含める' }))
    // オフにしたカードは「入れると」で、同じ数字の逆向きが出る
    await waitFor(
      () =>
        expect(weightIn(homeCard)).toBe(
          `入れると、必要な年収が ${manNumber(shown * 10000)}万円上がる`,
        ),
      { timeout: 20000 },
    )

    fireEvent.click(screen.getByRole('link', { name: '結果' }))
    expect(highestStepOnScreen()).toBe(withHome - shown)

    cleanup()
    render(<AppRouter />)
    expect(highestStepOnScreen()).toBe(withHome - shown)
  })

  it('保存が止まっているあいだは、直したカードと、消したカードの id を使い回した別のカードに前の重さを出さない', async () => {
    render(<AppRouter />)
    fireEvent.click(screen.getByRole('button', { name: '自分の数字で試す' }))
    showSection('目標')
    addGoal('家', 'この家を追加')
    await waitFor(() => expect(weightIn(cardNamed('家'))).toMatch(/下がる$/), { timeout: 20000 })

    // ほかのカードに欄をまたぐ問題を作って保存を止める（毎月のカードの終わりを始まりより前にする）
    addGoal('そのほか', 'この目標を追加')
    const from = Number(field('から').value)
    fireEvent.change(field('まで'), { target: { value: String(from - 1) } })
    expect(screen.getByRole('status').textContent).toContain('修正するまで保存されません')

    // 直した家のカードには、直す前の重さを出さない
    fireEvent.change(within(cardNamed('家')).getByLabelText(/^価格/), { target: { value: '5000' } })
    expect(weightIn(cardNamed('家'))).toBe(BLANK)

    // 家（goal-1）を消して車を足すと、車も goal-1 になる。車に家の重さを出さない
    const homeCard = cardNamed('家')
    fireEvent.click(within(homeCard).getByRole('button', { name: '削除' }))
    fireEvent.click(within(homeCard).getByRole('button', { name: '本当に削除' }))
    addGoal('車', 'この車を追加')
    expect(weightIn(cardNamed('車'))).toBe(BLANK)

    // 問題を直すと保存され、車の重さが出る
    fireEvent.change(field('まで'), { target: { value: String(from + 2) } })
    expect(screen.queryByRole('status')).toBeNull()
    await waitFor(() => expect(weightIn(cardNamed('車'))).toMatch(/^外す/), { timeout: 20000 })
  })
})

describe('大学資金・老後資金のカード（T10）', () => {
  beforeEach(() => {
    localStorage.clear()
    window.location.hash = ''
  })
  afterEach(() => {
    cleanup()
  })

  /** 保存した大学資金のカード */
  const storedUniversity = () =>
    (
      stored().plan.goals as {
        kind: string
        childId: string
        targetAmount: number
        allocateChildAllowance: boolean
      }[]
    ).filter((g) => g.kind === 'university')

  /** 保存を開いて計算した帯のうち、名前の合う物 */
  const bandsNamed = (label: string) => {
    const result = evaluatePlan(openPlanSession(localStorage, todayYearMonth(new Date())).plan)
    if (!result.ok) throw new Error(result.message)
    return result.evaluation.bands.filter((band) => band.label === label)
  }

  it('NISA の上限の知らせの「貯め方を変える」を押すと、閉じていた「貯め方」が開いて、選んである所へ移る。預金にすると知らせが消える（T58）', () => {
    render(<AppRouter />)
    startOwnFinished()
    showSection('目標')
    addGoal('大学資金（1人目）', '大学資金（1人目）を追加')
    const card = openCard()
    fireEvent.change(within(card).getByLabelText(/^目標額/), { target: { value: '9000' } })
    expect(within(card).getAllByText(/^NISA に入れられるのは年 60万円/)).toHaveLength(1)
    const nisa = within(card).getByRole('radio', { name: 'NISA', hidden: true })
    const fold = nisa.closest('details')
    expect(fold?.open).toBe(false)

    fireEvent.click(within(card).getByRole('button', { name: '貯め方を変える' }))
    expect(fold?.open).toBe(true)
    expect(document.activeElement).toBe(nisa)

    fireEvent.click(within(card).getByRole('radio', { name: '預金', hidden: true }))
    expect(within(card).queryByRole('button', { name: '貯め方を変える' })).toBeNull()
    expect(within(card).queryByText(/NISA に入れられるのは/)).toBeNull()
  })

  it('自分の数字で試す → 大学資金を追加 → 目標額を変えると月額と到達額が変わる → 児童手当を回さないと子どもの費用に児童手当が出て月額が増える → 「結果」が変わり、開き直しても残る', () => {
    render(<AppRouter />)
    startOwnFinished()
    addSecondChild()
    // 児童手当の額が途中で変わらない年にする（帯が 1 本になる）
    fireEvent.change(field('2人目の子どもの生まれ年'), { target: { value: '2012' } })
    const before = evaluatePlan(openPlanSession(localStorage, todayYearMonth(new Date())).plan)
    if (!before.ok) throw new Error(before.message)
    showSection('目標')
    // 回す前は、子どもの費用のカードが児童手当を収入の帯で出している
    expect(bandsNamed('児童手当（2人目）').map((band) => band.kind)).toEqual(['income'])

    addGoal('大学資金（2人目）', '大学資金（2人目）を追加')
    expect(storedUniversity().map((g) => g.childId)).toEqual(['child-2'])
    // 足したら、ボタンはその子の分が消える（子ごとに 1 枚）
    expect(screen.queryByRole('button', { name: '大学資金（2人目）' })).toBeNull()
    expect(screen.getByRole('button', { name: '大学資金（1人目）' })).toBeTruthy()

    const card = openCard()
    const summary = () => card.querySelector('summary')?.textContent ?? ''
    // 到達額の足し算（児童手当 ＋ 家計からの積立 → 使う月の到達額）
    const reach = () => within(card).getByLabelText(/の到達額$/).textContent ?? ''
    // 回すので、児童手当は子どもの費用の収入から外れ、大学資金のカードの earmarked になる（同じ月に両方は出ない）
    expect(bandsNamed('児童手当（2人目）').map((band) => band.kind)).toEqual(['earmarked'])
    expect(card.textContent).toContain('児童手当')
    const summaryBefore = summary()
    const reachBefore = reach()

    fireEvent.change(field('目標額'), { target: { value: '600' } })
    expect(storedUniversity()[0]?.targetAmount).toBe(6000000)
    expect(stored().touched).toContain('goals.goal-1.targetAmount')
    expect(summary()).not.toBe(summaryBefore)
    expect(reach()).not.toBe(reachBefore)
    const allocated = bandsNamed('大学資金の積立（2人目）')[0]?.monthly ?? 0

    fireEvent.click(
      within(within(card).getByRole('radiogroup', { name: /^児童手当/ })).getByRole('radio', {
        name: '使わない',
      }),
    )
    expect(storedUniversity()[0]?.allocateChildAllowance).toBe(false)
    expect(bandsNamed('児童手当（2人目）').map((band) => band.kind)).toEqual(['income'])
    expect(bandsNamed('大学資金の積立（2人目）')[0]?.monthly ?? 0).toBeGreaterThan(allocated)

    fireEvent.click(screen.getByRole('link', { name: '結果' }))
    const after = evaluatePlan(openPlanSession(localStorage, todayYearMonth(new Date())).plan)
    if (!after.ok) throw new Error(after.message)
    expect(after.evaluation.years).not.toEqual(before.evaluation.years)
    const goals = screen.getByRole('list', { name: '目標' })
    expect(within(goals).getByText('大学資金（2人目）')).toBeTruthy()

    cleanup()
    window.location.hash = '#/plan/goals'
    render(<AppRouter />)
    expect(storedUniversity()).toEqual([
      expect.objectContaining({
        childId: 'child-2',
        targetAmount: 6000000,
        allocateChildAllowance: false,
      }),
    ])
    expect(screen.getByText('大学資金（2人目）')).toBeTruthy()

    // 子を外すと、その子の大学資金のカードも消える
    showSection('家族')
    const family = familyPage()
    fireEvent.click(within(family).getByRole('button', { name: '2人目の子どもを外す' }))
    expect(storedUniversity()).toEqual([])
    expect(stored().touched.some((key) => key.startsWith('goals.goal-1'))).toBe(false)
  })

  /** 進路の選択肢（名前のあとに額が続く） */
  const courseRadio = (card: HTMLElement, name: string) =>
    within(within(card).getByRole('radiogroup', { name: /^進路/ })).getByRole<HTMLInputElement>(
      'radio',
      { name: new RegExp(`^${name}`) },
    )
  /** その進路の 4 年ぶん（表から出した額。数値を直書きしない） */
  const courseTarget = (course: 'privateScience' | 'privateHumanities' | 'nationalPublic') =>
    universityCourseTarget(appDefaults, masterTables.universityCost, course)

  it('大学資金を足すと私立理系で入る → 私立文系・国立を選ぶと目標額と月の積立が替わり、保存される（D37）', () => {
    render(<AppRouter />)
    fireEvent.click(screen.getByRole('button', { name: '自分の数字で試す' }))
    addSecondChild()
    showSection('目標')
    addGoal('大学資金（2人目）', '大学資金（2人目）を追加')
    const card = openCard()

    // 足した直後は私立理系。選択肢に額が添えてある
    expect(courseRadio(card, '私立理系').checked).toBe(true)
    expect(courseRadio(card, '私立理系').closest('label')?.textContent).toContain(
      `${manNumber(courseTarget('privateScience'))}万円`,
    )
    expect(field('目標額').value).toBe(manNumber(courseTarget('privateScience')))
    expect(storedUniversity()[0]).toEqual(
      expect.objectContaining({
        course: 'privateScience',
        targetAmount: courseTarget('privateScience'),
      }),
    )
    const scienceMonthly = bandsNamed('大学資金の積立（2人目）')[0]?.monthly ?? NaN

    fireEvent.click(courseRadio(card, '私立文系'))
    expect(field('目標額').value).toBe(manNumber(courseTarget('privateHumanities')))
    expect(storedUniversity()[0]).toEqual(
      expect.objectContaining({
        course: 'privateHumanities',
        targetAmount: courseTarget('privateHumanities'),
      }),
    )
    expect(stored().touched).toContain('goals.goal-1.course')
    const humanitiesMonthly = bandsNamed('大学資金の積立（2人目）')[0]?.monthly ?? NaN
    expect(humanitiesMonthly).toBeLessThan(scienceMonthly)

    // 目標額を手で直すと、その欄に印が付く。進路を選び直すと進路の額で上書きされ、目標額の印は外れる
    fireEvent.change(field('目標額'), { target: { value: '500' } })
    expect(stored().touched).toContain('goals.goal-1.targetAmount')
    expect(isTouchedRow(field('目標額'))).toBe(true)
    fireEvent.click(courseRadio(card, '国立'))
    expect(field('目標額').value).toBe(manNumber(courseTarget('nationalPublic')))
    expect(storedUniversity()[0]).toEqual(
      expect.objectContaining({
        course: 'nationalPublic',
        targetAmount: courseTarget('nationalPublic'),
      }),
    )
    expect(stored().touched).not.toContain('goals.goal-1.targetAmount')
    expect(isTouchedRow(field('目標額'))).toBe(false)
    expect(bandsNamed('大学資金の積立（2人目）')[0]?.monthly ?? NaN).toBeLessThan(humanitiesMonthly)
  })

  it('進路を持たない前の保存の大学資金のカードは、どれも選ばずに開き、目標額はそのまま。選んだときに初めて替わる', () => {
    render(<AppRouter />)
    fireEvent.click(screen.getByRole('button', { name: '自分の数字で試す' }))
    addSecondChild()
    showSection('目標')
    addGoal('大学資金（2人目）', '大学資金（2人目）を追加')
    // 保存を T10 のころの形（進路なし・目標額 418 万円）に書き換えて、開き直す
    const raw = JSON.parse(localStorage.getItem(PLAN_STORAGE_V2_KEY) ?? '{}') as {
      plan: { goals: { kind: string; course?: string; targetAmount: number }[] }
    }
    raw.plan.goals = raw.plan.goals.map((goal) => {
      if (goal.kind !== 'university') return goal
      const { course: _course, ...old } = goal
      return { ...old, targetAmount: 4180000 }
    })
    localStorage.setItem(PLAN_STORAGE_V2_KEY, JSON.stringify(raw))
    cleanup()
    window.location.hash = '#/plan/goals'
    render(<AppRouter />)
    const summary = screen.getByText('大学資金（2人目）').closest('summary')
    if (summary === null) throw new Error('大学資金のカードが無い')
    fireEvent.click(summary)
    const card = openCard()

    expect(field('目標額').value).toBe('418')
    for (const name of ['私立理系', '私立文系', '国立']) {
      expect(courseRadio(card, name).checked).toBe(false)
    }
    // 読み上げは「既定値のまま」でなく「選んでいない」
    expect(within(card).getByRole('radiogroup', { name: '進路（選んでいない）' })).toBeTruthy()
    // 開いただけでは保存の額は変わらない
    expect(storedUniversity()[0]).toEqual(expect.objectContaining({ targetAmount: 4180000 }))
    expect(storedUniversity()[0]).not.toHaveProperty('course')

    fireEvent.click(courseRadio(card, '私立文系'))
    expect(storedUniversity()[0]).toEqual(
      expect.objectContaining({
        course: 'privateHumanities',
        targetAmount: courseTarget('privateHumanities'),
      }),
    )
  })

  it('老後資金を足すと、期限は年上の大人の退職の年で入り、足すボタンは消える', () => {
    render(<AppRouter />)
    fireEvent.click(screen.getByRole('button', { name: '自分の数字で試す' }))
    showSection('目標')
    addGoal('老後資金', '老後資金を追加')
    expect(screen.queryByRole('button', { name: '老後資金' })).toBeNull()
    const card = openCard()
    expect(card.textContent).toContain('老後資金の積立')
    expect(card.textContent).toContain('家計からの積立')
    expect(bandsNamed('老後資金の積立')).toHaveLength(1)
  })
})

describe('総点検で見つかった小さい直し（T44）', () => {
  beforeEach(() => {
    localStorage.clear()
    window.location.hash = ''
  })
  afterEach(() => {
    cleanup()
  })

  /** 保存した老後資金のカードの期限 */
  const storedByYear = () =>
    (stored().plan.goals as { kind: string; byYear?: number }[]).find(
      (goal) => goal.kind === 'retirement',
    )?.byYear

  /** 収入の区分で、本人（年上の大人）の退職の年齢を直す */
  const setRetirementAge = (age: number) => {
    showSection('収入')
    const [input] = screen.getAllByLabelText(/^退職年齢/)
    if (input === undefined) throw new Error('退職の年齢の欄が無い')
    fireEvent.change(input, { target: { value: String(age) } })
  }

  it('退職の年齢・生まれ年を直すと、直していない老後資金の期限が付いてくる。直した期限は動かさない', () => {
    render(<AppRouter />)
    fireEvent.click(screen.getByRole('button', { name: '自分の数字で試す' }))
    showSection('目標')
    addGoal('老後資金', '老後資金を追加')
    const first = storedByYear()
    if (first === undefined) throw new Error('老後資金のカードが無い')

    setRetirementAge(60)
    expect(storedByYear()).toBe(first - 5)
    // 付いてきただけの欄は、既定値のまま
    expect(stored().touched.some((key) => key.endsWith('.byYear'))).toBe(false)

    showSection('家族')
    const birth = field('本人の生まれ年')
    fireEvent.change(birth, { target: { value: String(Number(birth.value) - 1) } })
    expect(storedByYear()).toBe(first - 6)

    showSection('目標')
    fireEvent.change(field('使い始める年'), { target: { value: String(first + 1) } })
    setRetirementAge(63)
    expect(storedByYear()).toBe(first + 1)
  })

  it('毎月の収入のカードだけ、月額が手取りだと分かる補足を出す', () => {
    render(<AppRouter />)
    startOwnFinished()
    showSection('目標')
    const note = '税金を引いたあとの手取りの額'
    addGoal('そのほか', 'この目標を追加', '毎月の収入')
    expect(within(openCard()).getByText(note)).toBeTruthy()
    fireEvent.click(within(openCard()).getByRole('radio', { name: '毎月の支出' }))
    expect(within(openCard()).queryByText(note)).toBeNull()
  })

  it.each(['車', '家'])(
    '%s：買う年が去年なら、計算に使わない「すでに貯めた額」を出さない',
    (name) => {
      const thisYear = todayYearMonth(new Date()).year
      render(<AppRouter />)
      startOwnFinished()
      showSection('目標')
      addGoal(name, `この${name}を追加`)
      const card = openCard()
      const saved = () => within(card).queryByLabelText(/^すでに貯めた額/)
      const setYear = (year: number) =>
        fireEvent.change(within(card).getByLabelText(/^買う年/), {
          target: { value: String(year) },
        })
      expect(saved()).not.toBeNull()
      setYear(thisYear - 1)
      expect(saved()).toBeNull()
      setYear(thisYear)
      expect(saved()).not.toBeNull()
    },
  )

  it('家のカードに、住宅ローン控除を入れていないことを出す（借りないなら出さない）', () => {
    render(<AppRouter />)
    startOwnFinished()
    showSection('目標')
    addGoal('家', 'この家を追加')
    const card = openCard()
    const note = '住宅ローン控除は計算に含めていません'
    expect(within(card).getByText(note)).toBeTruthy()
    const price = within(card).getByLabelText<HTMLInputElement>(/^価格/).value
    fireEvent.change(within(card).getByLabelText(/^頭金/), { target: { value: price } })
    expect(within(card).queryByText(note)).toBeNull()
  })
})
