// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { evaluatePlan, openPlanSession, type PlanSession } from '../../../src/app/planSession'
import type { Adult, Goal, LifePlan } from '../../../src/domain/plan/types'
import { yearMonth } from '../../../src/domain/plan/yearMonth'
import { HomePage } from '../../../src/features/home/HomePage'
import { ReviewPage } from '../../../src/features/review/ReviewPage'
import { adult, makePlan, monthly } from '../../domain/plan/planFixtures'

vi.setConfig({ testTimeout: 30000 })

/**
 * 計算が途中の年で終わるとき・計算できないときに、わけを知らせる（T43）。計画から「結果」の画面の文まで通して確かめる。
 * 金額はすべてダミー。起点は 2031 年 1 月
 */
const car = (purchaseYear: number): Goal => ({
  id: 'car',
  enabled: true,
  kind: 'car',
  purchaseYear,
  price: 2000000,
  payment: { type: 'loan', years: 5 },
  monthlyUpkeep: 10000,
  replaceEveryYears: null,
  saved: 0,
})

const lesson = monthly('習いごと', 10000, [2031, 1], [2034, 1])

const sessionOf = (plan: LifePlan): PlanSession => ({
  ...openPlanSession(localStorage, yearMonth(2031, 1)),
  origin: 'saved',
  guide: null,
  plan,
  // 仮の数字のままだと「仮の答え」になるので（T47）、どれも直したことにする
  touched: [
    ...plan.adults.map((one) => `adults.${one.id}.annualIncome`),
    'living.monthlyLivingCost',
    'living.monthlyRent',
  ],
})

const show = (adults: Adult[], goals: Goal[]) => {
  const plan = makePlan({ adults, goals })
  render(
    <MemoryRouter>
      <HomePage
        session={sessionOf(plan)}
        result={evaluatePlan(plan)}
        outlookMoved={null}
        onStartOwn={() => {}}
      />
    </MemoryRouter>,
  )
}

const headline = () =>
  screen.getByRole('region', { name: '概要' }).querySelector('.summary__headline')?.textContent
const notices = () =>
  [...document.querySelectorAll('.home__notices li')].map((item) => item.textContent)

describe('「結果」：計算が途中の年で終わるわけ（T43）', () => {
  afterEach(() => {
    cleanup()
  })

  it('早期退職の人が退職の後に買う車：「全部かなえても足ります」と言わず、車が入っていないことを知らせる', () => {
    show([adult({ birthYear: 1990, annualIncome: 6000000, retirementAge: 50 })], [car(2045)])
    expect(headline()).toBe(
      '2039年までの計算では、今の年収 600万円で足ります。それより先は含まれていません',
    )
    expect(notices()).toEqual(['車：2039年までの計算のため、この目標は含まれていません'])
  })

  it('退職より前に買う車なら、今までどおり「やりたいことを全部かなえても、足ります」で知らせも無い', () => {
    show([adult({ birthYear: 1990, annualIncome: 6000000, retirementAge: 50 })], [car(2035)])
    expect(headline()).toBe('やりたいことを全部かなえても、今の年収 600万円で足ります')
    expect(notices()).toEqual([])
  })

  it('片方だけが退職の年齢を過ぎている世帯に「大人がみな」と言わない', () => {
    const retired = adult({ birthYear: 1965, retirementAge: 60 })
    show([retired, adult({ id: 'adult-2' })], [lesson])
    expect(headline()).toBe('退職年齢を過ぎた人がいるため、必要な年収は計算できません')
    cleanup()
    show([retired, { ...retired, id: 'adult-2' }], [lesson])
    expect(headline()).toBe('全員が退職年齢を過ぎているため、必要な年収は計算できません')
    cleanup()
    // 大人が 1 人の世帯にも「大人がみな」と言わない
    show([retired], [lesson])
    expect(headline()).toBe('退職年齢を過ぎているため、必要な年収は計算できません')
  })

  it('大人が全員「働いていない」なら「届かない」と言わず、働き方を選ぶ入口だけを出す。「試算」も同じ', () => {
    const idle = adult({ workStyle: 'notWorking', annualIncome: 0 })
    show([idle], [lesson])
    const sentence = '働き方が「働いていない」のため、必要な年収を計算できません'
    expect(screen.getByText(sentence)).toBeTruthy()
    expect(screen.getByRole('link', { name: '働き方を選ぶ' }).getAttribute('href')).toBe(
      '/plan/income',
    )
    expect(document.body.textContent).not.toMatch(/届か|届き/)
    cleanup()

    const plan = makePlan({ adults: [idle], goals: [lesson] })
    render(
      <MemoryRouter>
        <ReviewPage
          session={sessionOf(plan)}
          result={evaluatePlan(plan)}
          outlookMoved={null}
          onDraftChange={() => {}}
          onAdopt={() => ({ ok: true, saved: true })}
          onStartOwn={() => {}}
        />
      </MemoryRouter>,
    )
    expect(screen.getByText(sentence)).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/届か|届き/)
  })

  it('「試算」：副業だけで足りている計画で目標の金額を増やすと、「届かない」でなく「計算不可」。下の知らせと揃う', () => {
    const plan = makePlan({
      adults: [adult({ workStyle: 'notWorking', annualIncome: 0, sideMonthlyProfit: 600000 })],
      goals: [lesson],
    })
    render(
      <MemoryRouter>
        <ReviewPage
          session={sessionOf(plan)}
          result={evaluatePlan(plan)}
          outlookMoved={null}
          onDraftChange={() => {}}
          onAdopt={() => ({ ok: true, saved: true })}
          onStartOwn={() => {}}
        />
      </MemoryRouter>,
    )
    expect(screen.getByRole('region', { name: '必要な年収' }).textContent).toMatch(/で足ります$/)
    const more = screen.getByRole('button', { name: '習いごとの月額を増やす' })
    for (let i = 0; i < 100 && screen.queryAllByText('計算できません').length === 0; i++) {
      fireEvent.click(more)
    }
    expect(screen.getAllByText('計算できません')).toHaveLength(1)
    expect(
      screen.getByText('働き方が「働いていない」のため、必要な年収を計算できません'),
    ).toBeTruthy()
    // 段を押した内訳と、段の読み上げも同じ言葉
    const stairs = screen.getByRole('group', { name: 'グラフ' })
    const unsolved = within(stairs).getAllByRole('button', { name: /計算不可$/ })[0]
    if (unsolved === undefined) throw new Error('解けない段が無い')
    fireEvent.click(unsolved)
    expect(screen.getAllByText('計算不可')).toHaveLength(1)
    expect(document.body.innerHTML).not.toMatch(/届か|届き/)
  })
})
