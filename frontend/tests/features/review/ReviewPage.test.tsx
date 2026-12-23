// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { evaluatePlan, openPlanSession, todayYearMonth } from '../../../src/app/planSession'
import { AppRouter } from '../../../src/app/router'
import type { LifePlan } from '../../../src/domain/plan/types'
import { ReviewPage } from '../../../src/features/review/ReviewPage'
import { PLAN_STORAGE_V2_KEY } from '../../../src/storage/planStorageV2'

// 画面ごと描くテスト（router.test.tsx と同じ扱い）。1 回の操作ごとに見本の大きさの計画を計算し直すので延ばす
vi.setConfig({ testTimeout: 30000 })

/** 保存の中身 */
function stored(): { plan: { goals: { kind: string; enabled: boolean }[] } } {
  const raw = localStorage.getItem(PLAN_STORAGE_V2_KEY)
  if (raw === null) throw new Error('保存が無い')
  return JSON.parse(raw) as { plan: { goals: { kind: string; enabled: boolean }[] } }
}

/** 階段の段の読み上げ名（年と金額）。階段が変わったかを比べる */
function stairLabels(): string[] {
  return within(screen.getByRole('group', { name: 'グラフ' }))
    .getAllByRole('button')
    .map((button) => button.getAttribute('aria-label') ?? '')
}

/** 「試算」の上の答え（「ピークの …は、年収 ◯万円 が必要です」） */
function answer(): string {
  return screen.getByRole('region', { name: '必要な年収' }).textContent
}

/** 「試算」の目標のオン・オフ */
function toggle(name: string): HTMLInputElement {
  return screen.getByRole<HTMLInputElement>('checkbox', { name })
}

/** タブで移る */
function goTo(tab: '結果' | '計画' | '試算') {
  fireEvent.click(screen.getByRole('link', { name: tab }))
}

/**
 * 自分の数字にして、案内をすぐ終える（目標の区分の「目標はあとで追加」）。そのあと「計画」のタブへ戻る。
 * 入力の途中は「結果」が結果を出さないので（W35）、「結果」の階段と比べるテストはこれで始める
 */
function startOwnFinished(): void {
  fireEvent.click(screen.getByRole('button', { name: '自分の数字で試す' }))
  fireEvent.click(screen.getByRole('link', { name: /^4 目標/ }))
  fireEvent.click(screen.getByRole('button', { name: '目標はあとで追加' }))
  goTo('計画')
}

describe('見直す（T12）', () => {
  beforeEach(() => {
    localStorage.clear()
    window.location.hash = ''
  })
  afterEach(() => {
    cleanup()
  })

  it('自分の数字で試す → 家と車 → 家をオフにすると階段と数字がその場で変わり、離れると元のまま。「この内容を計画に反映」で残る', () => {
    render(<AppRouter />)
    startOwnFinished()
    // 「自分の数字で試す」で家族の区分へ移る。目標カードは目標の区分（T21）
    fireEvent.click(screen.getByRole('link', { name: /^4 目標/ }))
    fireEvent.click(screen.getByRole('button', { name: '家' }))
    fireEvent.click(screen.getByRole('button', { name: 'この家を追加' }))
    fireEvent.click(screen.getByRole('button', { name: '車' }))
    fireEvent.click(screen.getByRole('button', { name: 'この車を追加' }))

    goTo('結果')
    const homeStairsBefore = stairLabels()

    goTo('試算')
    const stairsBefore = stairLabels()
    const answerBefore = answer()
    expect(stairsBefore).toEqual(homeStairsBefore)
    expect(screen.getByRole('button', { name: 'この内容を計画に反映' })).toHaveProperty(
      'disabled',
      true,
    )

    // 家をオフにすると、階段と答えがその場で変わる
    fireEvent.click(toggle('家'))
    expect(stairLabels()).not.toEqual(stairsBefore)
    expect(answer()).not.toBe(answerBefore)
    expect(answer()).toMatch(/万円 下がりました$|前は/)
    // 年収・生活費・家賃を直していないので、「結果」と同じく仮の答え
    expect(screen.getByText('仮').textContent).toBe('仮の数字で計算しています')
    // 今の計画の薄い線が、案の線と別の形で重なる
    const compare = document.querySelector('.stairs__compare')?.getAttribute('d')
    const profile = document.querySelector('.stairs__profile')?.getAttribute('d')
    expect(compare).toBeTruthy()
    expect(compare).not.toBe(profile)
    // まだ保存していない
    expect(stored().plan.goals.find((goal) => goal.kind === 'home')?.enabled).toBe(true)

    // ほかのタブへ移って戻ると、元の計画のまま
    goTo('結果')
    expect(stairLabels()).toEqual(homeStairsBefore)
    goTo('試算')
    expect(toggle('家').checked).toBe(true)
    expect(stairLabels()).toEqual(stairsBefore)
    expect(screen.getByRole('button', { name: '元に戻す' })).toHaveProperty('disabled', true)

    // もう一度オフにして「この内容を計画に反映」
    fireEvent.click(toggle('家'))
    const stairsAdopted = stairLabels()
    fireEvent.click(screen.getByRole('button', { name: 'この内容を計画に反映' }))
    // 押したボタンの言葉が結果に替わり、案が今の計画になったので押せない
    expect(screen.getByRole('button', { name: '計画に反映しました' })).toHaveProperty(
      'disabled',
      true,
    )
    expect(screen.getByText('計画に反映しました', { selector: 'p' })).toBeTruthy()
    expect(stored().plan.goals.find((goal) => goal.kind === 'home')?.enabled).toBe(false)

    // 「結果」の階段が変わっている
    goTo('結果')
    expect(stairLabels()).toEqual(stairsAdopted)
    expect(stairLabels()).not.toEqual(homeStairsBefore)

    // 開き直しても残る
    cleanup()
    window.location.hash = ''
    render(<AppRouter />)
    expect(stairLabels()).toEqual(stairsAdopted)
    goTo('試算')
    expect(toggle('家').checked).toBe(false)
  })

  it('入力の途中は、目標を足していても数字・階段・動かす欄を出さず「続きを入力する」だけ。押すと済んでいない最初の区分へ（D49）', () => {
    render(<AppRouter />)
    fireEvent.click(screen.getByRole('button', { name: '自分の数字で試す' }))
    // 家族だけ済ませて、目標の区分で家を足す（案内はまだ終えていない）
    fireEvent.click(screen.getByRole('button', { name: '次へ：収入' }))
    fireEvent.click(screen.getByRole('link', { name: /^4 目標/ }))
    fireEvent.click(screen.getByRole('button', { name: '家' }))
    fireEvent.click(screen.getByRole('button', { name: 'この家を追加' }))

    goTo('試算')
    expect(screen.getByText('入力の途中です')).toBeTruthy()
    expect(screen.queryByRole('group', { name: 'グラフ' })).toBeNull()
    expect(screen.queryByRole('region', { name: '必要な年収' })).toBeNull()
    expect(screen.queryByRole('checkbox', { name: '家' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'この内容を計画に反映' })).toBeNull()

    fireEvent.click(screen.getByRole('link', { name: '続きを入力する' }))
    expect(window.location.hash).toBe('#/plan/income')
  })

  it('入力を終えて、自分で足した目標がまだ無いときは「目標を追加」だけ。押すと目標の区分へ（T25 と同じ）', () => {
    render(<AppRouter />)
    startOwnFinished()

    goTo('試算')
    expect(screen.getByText('目標がまだありません')).toBeTruthy()
    expect(screen.queryByRole('group', { name: 'グラフ' })).toBeNull()
    expect(screen.queryByRole('checkbox', { name: '子どもの費用（1人目）' })).toBeNull()

    fireEvent.click(screen.getByRole('link', { name: '目標を追加' }))
    expect(window.location.hash).toBe('#/plan/goals')
  })

  it('家を 2 年ずらす・元に戻す。動かした値は今の計画と見分けられる', () => {
    render(<AppRouter />)
    startOwnFinished()
    fireEvent.click(screen.getByRole('link', { name: /^4 目標/ }))
    fireEvent.click(screen.getByRole('button', { name: '家' }))
    fireEvent.click(screen.getByRole('button', { name: 'この家を追加' }))
    goTo('試算')

    const knob = screen.getByRole('group', { name: '家の買う年' })
    const year = () => within(knob).getByRole('status')
    const before = year().textContent
    fireEvent.click(screen.getByRole('button', { name: '家の買う年を遅らせる' }))
    fireEvent.click(screen.getByRole('button', { name: '家の買う年を遅らせる' }))
    expect(year().textContent).toBe(`${Number.parseInt(before ?? '', 10) + 2}年`)
    expect(year().className).toContain('is-changed')

    fireEvent.click(screen.getByRole('button', { name: '元に戻す' }))
    expect(year().textContent).toBe(before)
    expect(year().className).not.toContain('is-changed')
  })

  it('見本のままでも動かして試せる。保存はせず、「この内容を計画に反映」の代わりに「自分の数字で試す」を出す', () => {
    render(<AppRouter />)
    goTo('試算')
    expect(screen.getByText('見本')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'この内容を計画に反映' })).toBeNull()

    const before = stairLabels()
    fireEvent.click(toggle('家'))
    expect(stairLabels()).not.toEqual(before)
    expect(localStorage.getItem(PLAN_STORAGE_V2_KEY)).toBeNull()

    // 自分の数字で試すと「計画」へ移る（見本のカードは持ち込まない）
    fireEvent.click(screen.getByRole('button', { name: '自分の数字で試す' }))
    expect(screen.getByRole('heading', { level: 1, name: '家族の生まれ年' })).toBeTruthy()
    expect(stored().plan.goals.some((goal) => goal.kind === 'home')).toBe(false)
  })

  it('家の価格は頭金より下へ押せない（押すだけで計算できない案を作らない）', () => {
    render(<AppRouter />)
    startOwnFinished()
    fireEvent.click(screen.getByRole('link', { name: /^4 目標/ }))
    fireEvent.click(screen.getByRole('button', { name: '家' }))
    fireEvent.click(screen.getByRole('button', { name: 'この家を追加' }))
    goTo('試算')

    // 雛形の家（4,000万円・頭金 400万円）の価格を 100万円ずつ、頭金まで下げる
    const down = screen.getByRole('button', { name: '家の価格を減らす' })
    for (let i = 0; i < 36; i++) fireEvent.click(down)
    expect(down).toHaveProperty('disabled', true)
    expect(
      within(screen.getByRole('group', { name: '家の価格' })).getByRole('status').textContent,
    ).toBe('400万円')
    expect(screen.getByRole('group', { name: 'グラフ' })).toBeTruthy()
  })

  it('それでも計算できない案になったら（オフにしてあった契約違反のカードをオンにする）、図の場所に理由を出し、「この内容を計画に反映」を止める', () => {
    const session = openPlanSession(localStorage, todayYearMonth(new Date()))
    const plan: LifePlan = {
      ...session.plan,
      goals: session.plan.goals.map((goal) =>
        // オフのカードは帯にしないので確かめられない。頭金が価格を超える家（金額はダミー）
        goal.kind === 'home'
          ? { ...goal, enabled: false, price: 3_000_000, downPayment: 3_900_000 }
          : goal,
      ),
    }
    const result = evaluatePlan(plan)
    if (!result.ok) throw new Error(result.message)
    render(
      <MemoryRouter>
        <ReviewPage
          session={{
            plan,
            origin: 'saved',
            touched: [],
            storageProblem: null,
            guide: null,
            outlookMoves: [],
          }}
          result={result}
          outlookMoved={null}
          onAdopt={() => ({ ok: true, saved: true })}
          onDraftChange={() => undefined}
          onStartOwn={() => undefined}
        />
      </MemoryRouter>,
    )
    expect(screen.getByRole('group', { name: 'グラフ' })).toBeTruthy()

    fireEvent.click(toggle('家'))
    expect(screen.getByRole('alert').textContent).toContain('この内容では計算できません')
    expect(screen.queryByRole('group', { name: 'グラフ' })).toBeNull()
    expect(screen.getByRole('button', { name: 'この内容を計画に反映' })).toHaveProperty(
      'disabled',
      true,
    )
    // 動かす欄と「元に戻す」はそのまま使え、戻すと階段が戻る
    fireEvent.click(screen.getByRole('button', { name: '元に戻す' }))
    expect(screen.getByRole('group', { name: 'グラフ' })).toBeTruthy()
  })
})
