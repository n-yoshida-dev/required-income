// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it } from 'vitest'
import {
  enoughUntilYear,
  stepOutlook,
  type StepOutlook,
} from '../../../src/domain/plan/stepReading'
import type { Step } from '../../../src/domain/plan/types'
import { Summary } from '../../../src/features/home/Summary'

/** 段を 1 つ作る（金額はダミー） */
const step = (overrides: Partial<Step> = {}): Step => ({
  fromYear: 2030,
  toYear: 2035,
  peakYear: 2030,
  requiredNet: 7000000,
  requiredGross: 10500000,
  surplusNet: 0,
  expectedGross: 9000000,
  short: true,
  expectedChange: null,
  causes: [
    { goalId: 'g-car', label: '車の積立', monthlyDelta: 68000, change: 'start', monthly: 68000 },
  ],
  byGoal: [],
  ...overrides,
})

/** その先の流れ（金額はダミー） */
const flow: StepOutlook = {
  peak: { fromYear: 2033, toYear: 2036, requiredGross: 11200000 },
  peakIsLast: false,
  expectedFall: null,
  last: {
    fromYear: 2037,
    toYear: 2044,
    requiredGross: 9800000,
    fall: {
      index: 3,
      fromYear: 2037,
      cause: {
        goalId: 'g-car',
        label: '車のローンの返済',
        monthlyDelta: -40000,
        change: 'end',
        monthly: 40000,
      },
      others: 0,
    },
  },
}

const base = { year: 2026, month: 11 } as const

/** 既定の引数で描く（変えたい所だけ渡す） */
const renderSummary = (props: Partial<ComponentProps<typeof Summary>> = {}) =>
  render(
    <Summary
      step={step()}
      stepCount={4}
      currentGross={9000000}
      base={base}
      enoughUntil={2029}
      outlook={flow}
      countedUntil={null}
      adultCount={2}
      allRetired={false}
      defaults={[]}
      {...props}
    />,
  )

/** 概要の枠 */
const region = () => screen.getByRole('region', { name: '概要' })

/** 読み上げにだけ残す字を除いた、見える字 */
const visibleText = (el: Element | null | undefined): string => {
  if (el === null || el === undefined) return ''
  const copy = el.cloneNode(true) as Element
  copy.querySelectorAll('.visually-hidden').forEach((hidden) => hidden.remove())
  return copy.textContent ?? ''
}

/** 箇条書き（外側の li だけ）の字 */
const points = () =>
  [...region().querySelectorAll('.summary__points > li')].map((li) => li.textContent)

describe('Summary（概要の枠）', () => {
  afterEach(() => {
    cleanup()
  })

  it('見出しの文：「やりたいことを全部かなえるには、2030年から年収 1,050万円 が必要です」と、あと何年何か月', () => {
    renderSummary()
    expect(visibleText(region().querySelector('.summary__sentence'))).toBe(
      'やりたいことを全部かなえるには、2030年から年収1,050万円が必要ですあと3年2か月',
    )
  })

  it('見出しの文の前の部分と箇条書きの文は、決めた位置で改行せず、文節のかたまりの間にだけ折り返せる所を置く（T22）', () => {
    renderSummary()
    const sentence = region().querySelector('.summary__sentence')
    // 前の部分は 1 つの流れ（行ごとの箱に分けない）。かたまりの間に <wbr> が 1 つ
    expect(sentence?.querySelectorAll('.summary__lead')).toHaveLength(1)
    expect(sentence?.querySelectorAll('.summary__line')).toHaveLength(0)
    expect(sentence?.querySelector('.summary__lead')?.querySelectorAll('wbr')).toHaveLength(1)
    // 金額と「が必要です」は同じ行の組に入れる
    expect(sentence?.querySelector('.summary__claim')?.textContent).toBe('1,050万円が必要です')
    // 1 つ目の箇条書きの 1 つ目の文：「今の年収 」「900万円では 」「150万円」「足りません。」の間に 3 つ
    const firstSaid = region().querySelector('.summary__said')
    expect(firstSaid?.querySelectorAll('wbr')).toHaveLength(3)
  })

  it('「2030年に変わること」の下の理由の行は、外の箇条書きの中の入れ子の箇条書き（T22）', () => {
    renderSummary()
    const nested = region().querySelector('.summary__points > li > ul.summary__causes')
    expect(nested).not.toBeNull()
    expect(nested?.querySelectorAll(':scope > li')).toHaveLength(1)
  })

  it('「年収」の注を 1 回だけ出す。「世帯年収」の字は出さない', () => {
    renderSummary()
    expect(region().querySelectorAll('.summary__note')).toHaveLength(1)
    expect(region().querySelector('.summary__note')?.textContent).toBe(
      '年収は家族の合計で、税金や社会保険料が引かれる前の金額です',
    )
    expect(region().textContent).not.toContain('世帯年収')
  })

  it('見込み年収が今より下がって届かない段は、1 つ目の箇条書きで見込みと比べる（T36）', () => {
    renderSummary({
      step: step({ requiredGross: 4570000, expectedGross: 3000000, short: true, causes: [] }),
      currentGross: 6000000,
      outlook: null,
    })
    expect(visibleText(region().querySelector('.summary__sentence'))).toBe(
      'やりたいことを全部かなえるには、2030年から年収457万円が必要ですあと3年2か月',
    )
    expect(points()).toEqual([
      '見込み年収 300万円では 157万円足りません。2029年までは今の年収で足ります',
    ])
  })

  it('箇条書き 3 つ：今の年収との差と足りる年／その年に変わること／その先の流れ', () => {
    renderSummary()
    expect(points()).toEqual([
      '今の年収 900万円では 150万円足りません。2029年までは今の年収で足ります',
      '2030年に変わること車の積立が始まる月6.8万円',
      'ピークは 2033年からの 1,120万円。2037年からは、車のローンの返済が終わって 980万円に下がります',
    ])
  })

  it('次の段が最初の段なら「足ります」を言わない。理由が無ければ 2 つ目、流れが無ければ 3 つ目を出さない', () => {
    renderSummary({ step: step({ causes: [] }), enoughUntil: null, outlook: null })
    expect(points()).toEqual(['今の年収 900万円では 150万円足りません'])
  })

  it('理由は「2030年に変わること」の下に、名前と動きの 1 つの言い回しと月額。記号は付けない', () => {
    renderSummary({
      step: step({
        causes: [
          {
            goalId: 'g-home',
            label: '返済',
            monthlyDelta: 150000,
            change: 'start',
            monthly: 150000,
          },
          { goalId: 'living', label: '家賃', monthlyDelta: -90000, change: 'end', monthly: 90000 },
          {
            goalId: 'g-child',
            label: '学校（1人目）',
            monthlyDelta: -20000,
            change: 'end',
            monthly: 30000,
          },
          {
            goalId: 'g-child',
            label: '児童手当（2人目）',
            monthlyDelta: 10000,
            change: 'end',
            monthly: 10000,
          },
        ],
      }),
    })
    expect(region().querySelector('.summary__cause-head')?.textContent).toBe('2030年に変わること')
    const rows = [...region().querySelectorAll('.summary__causes li')].map((row) => row.textContent)
    // 終わる帯は終わる前の月額（差ではない）。収入の帯は「受け取り」
    expect(rows).toEqual([
      '返済が始まる月15万円',
      '家賃が終わる月9万円',
      '学校（1人目）の費用が終わる月3万円',
      '児童手当（2人目）の受け取りが終わる月1万円',
    ])
    expect(region().querySelector('.summary__causes')?.textContent).not.toMatch(/[+−↓]/)
  })

  it('3 桁の金額は大きい字、4 桁の金額と「届かない」は 1 段小さい字（幅に収める）', () => {
    const { rerender } = renderSummary({ step: step({ requiredGross: 9980000 }) })
    expect(region().classList.contains('is-long')).toBe(false)
    rerender(
      <Summary
        step={step()}
        stepCount={4}
        currentGross={9000000}
        base={base}
        enoughUntil={2029}
        outlook={flow}
        countedUntil={null}
        adultCount={2}
        allRetired={false}
        defaults={[]}
      />,
    )
    expect(region().classList.contains('is-long')).toBe(true)
    rerender(
      <Summary
        step={step({ requiredGross: null })}
        stepCount={4}
        currentGross={9000000}
        base={base}
        enoughUntil={2029}
        outlook={flow}
        countedUntil={null}
        adultCount={2}
        allRetired={false}
        defaults={[]}
      />,
    )
    expect(region().classList.contains('is-long')).toBe(true)
  })

  it('起点の年に始まる段は、文の「2026年から」と重なるので「あと◯年◯か月」も「今から」も出さない', () => {
    renderSummary({ step: step({ fromYear: 2026 }), enoughUntil: null })
    expect(visibleText(region().querySelector('.summary__sentence'))).toBe(
      'やりたいことを全部かなえるには、2026年から年収1,050万円が必要です',
    )
    expect(region().querySelector('.summary__left')).toBeNull()
    expect(region().textContent).not.toContain('今から')
  })

  it('解けない段が起点の年に始まるときは、「届かない」の下に 1 語だけ浮く行を出さない', () => {
    renderSummary({ step: step({ fromYear: 2026, requiredGross: null }), enoughUntil: null })
    expect(visibleText(region().querySelector('.summary__sentence'))).toBe(
      'やりたいことを全部かなえるには、2026年からは、年収をいくら上げても足りません',
    )
    expect(region().querySelector('.summary__verb')).toBeNull()
  })

  it('解けない段は「…年収をいくら上げても 届かない」。1 つ目の箇条書きは今の年収だけと足りる年', () => {
    renderSummary({ step: step({ requiredGross: null }) })
    expect(visibleText(region().querySelector('.summary__sentence'))).toBe(
      'やりたいことを全部かなえるには、2030年からは、年収をいくら上げても足りませんあと3年2か月',
    )
    expect(points()[0]).toBe('今の年収は 900万円です。2029年までは今の年収で足ります')
  })

  it('次の段が無ければ「やりたいことを全部かなえても、今の年収 900万円で足ります」と注だけ', () => {
    renderSummary({ step: null, enoughUntil: null, outlook: null })
    expect(region().querySelector('.summary__headline')?.textContent).toBe(
      'やりたいことを全部かなえても、今の年収 900万円で足ります',
    )
    expect(region().querySelectorAll('.summary__note')).toHaveLength(1)
    expect(region().querySelector('.summary__points')).toBeNull()
  })

  it('階段の終わりより後の目標があれば「全部かなえても足ります」と言い切らず、どの年までの話かを言う（T43）', () => {
    renderSummary({ step: null, enoughUntil: null, outlook: null, countedUntil: 2039 })
    expect(region().querySelector('.summary__headline')?.textContent).toBe(
      '2039年までの計算では、今の年収 900万円で足ります。それより先は含まれていません',
    )
    expect(region().textContent).not.toContain('全部')
  })

  it('段が 1 つも無ければ「足ります」とは出さず、必要な年収を出す年が無いことだけを文で出す', () => {
    const none = { step: null, stepCount: 0, currentGross: 0, enoughUntil: null, outlook: null }
    renderSummary({ ...none, allRetired: true })
    expect(region().textContent).toBe('全員が退職年齢を過ぎているため、必要な年収は計算できません')
    cleanup()
    // 片方だけが過ぎている世帯に「大人がみな」と言わない（T43）
    renderSummary({ ...none, allRetired: false })
    expect(region().textContent).toBe('退職年齢を過ぎた人がいるため、必要な年収は計算できません')
  })
})

/**
 * 段の並びから、判定（`stepOutlook`・`enoughUntilYear`）を通して画面の文まで確かめる（PR #100 の受け入れレビューの指摘）。
 * 判定の結果だけでなく、概要の箇条書きに出る文までを 1 本で見る
 */
describe('Summary（段の並びから概要の文まで通す。金額はダミー）', () => {
  afterEach(() => {
    cleanup()
  })

  /** 段の並びを作る（終わりの年は次の段の前の年。最後は 2044 年まで） */
  const stepsOf = (rows: [number, number | null, Step['causes']?][]): Step[] =>
    rows.map(([fromYear, requiredGross, causes = []], index) =>
      step({
        fromYear,
        toYear: (rows[index + 1]?.[0] ?? 2045) - 1,
        peakYear: fromYear,
        requiredGross,
        causes,
      }),
    )

  /** 画面（`HomePage`）と同じ手順で、次の段から判定して概要の枠を描く */
  const renderFlow = (steps: Step[], nextFromYear: number) => {
    const next = steps.find((s) => s.fromYear === nextFromYear) ?? null
    render(
      <Summary
        step={next}
        stepCount={steps.length}
        currentGross={9000000}
        base={base}
        enoughUntil={enoughUntilYear(steps, next)}
        outlook={stepOutlook(steps, next)}
        countedUntil={null}
        adultCount={2}
        allRetired={false}
        defaults={[]}
      />,
    )
  }

  it('最後の段がいちばん高い段と同じ高さ：早い段を「いちばん高い」と言い、最後の段は「◯年からは ◯万円です」', () => {
    renderFlow(
      stepsOf([
        [2026, 8520000],
        [2029, 9310000],
        [2032, 9870000],
        [2035, 9140000],
        [2038, 9870000],
      ]),
      2029,
    )
    expect(points()[0]).toBe(
      '今の年収 900万円では 31万円足りません。2028年までは今の年収で足ります',
    )
    expect(points().at(-1)).toBe('ピークは 2032年からの 987万円。2038年からは 987万円です')
  })

  it('届かない段が 2 つ：早いほうを「いちばん高い」とし、どちらも「年収をいくら上げても足りません」', () => {
    renderFlow(
      stepsOf([
        [2026, 8520000],
        [2029, 9310000],
        [2032, null],
        [2036, null],
      ]),
      2029,
    )
    expect(points().at(-1)).toBe(
      '2032年からは、年収をいくら上げても足りません。2036年からは、年収をいくら上げても足りません',
    )
  })

  it('次の段が届かない段で、最後の段も届かない：見出しは「届かない」、流れは最後の段だけ', () => {
    renderFlow(
      stepsOf([
        [2026, 8520000],
        [2029, null],
        [2033, 9640000],
        [2037, null],
      ]),
      2029,
    )
    expect(visibleText(region().querySelector('.summary__sentence'))).toBe(
      'やりたいことを全部かなえるには、2029年からは、年収をいくら上げても足りませんあと2年2か月',
    )
    expect(points()[0]).toBe('今の年収は 900万円です。2028年までは今の年収で足ります')
    expect(points().at(-1)).toBe('2037年からは、年収をいくら上げても足りません')
  })

  describe('仮の答え（T47・D56）', () => {
    const defaults = [
      { key: 'income', label: '年収', amount: '900万円', to: '/plan/income' },
      { key: 'monthlyRent', label: '家賃', amount: '月 8.5万円', to: '/plan/living' },
    ]
    const renderTentative = (props: Partial<ComponentProps<typeof Summary>> = {}) =>
      render(
        <MemoryRouter>
          <Summary
            step={step()}
            stepCount={4}
            currentGross={9000000}
            base={base}
            enoughUntil={2029}
            outlook={flow}
            countedUntil={null}
            adultCount={2}
            allRetired={false}
            defaults={defaults}
            {...props}
          />
        </MemoryRouter>,
      )

    it('必要な年収があるとき：「仮の数字で計算すると、」で始め、注の代わりに直す所を並べる。箇条書きは残す', () => {
      renderTentative()
      expect(region().querySelector('.tag')?.textContent).toBe('仮')
      expect(region().querySelector('.summary__sentence')?.textContent).toContain(
        '仮の数字で計算すると、2030年から年収1,050万円が必要です',
      )
      expect(region().textContent).not.toContain('やりたいことを全部')
      expect(region().textContent).not.toContain('年収：家族の年収の合計')
      expect(points()[0]).toContain('今の年収 900万円では 150万円足りません')
      const links = screen.getAllByRole('link')
      expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
        ['年収900万円', '/plan/income'],
        ['家賃月 8.5万円', '/plan/living'],
      ])
    })

    it('足りるとき：言い切らない。計算が途中の年までなら、その断りは残す', () => {
      renderTentative({ step: null })
      expect(region().querySelector('.summary__headline')?.textContent).toBe(
        '仮仮の数字で計算すると、今の年収 900万円で足ります',
      )
      cleanup()
      renderTentative({ step: null, countedUntil: 2039 })
      expect(region().querySelector('.summary__headline')?.textContent).toBe(
        '仮仮の数字で計算すると、2039年までの計算では、今の年収 900万円で足ります。それより先は含まれていません',
      )
    })
  })
})
