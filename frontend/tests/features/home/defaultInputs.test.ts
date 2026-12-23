import { describe, expect, it } from 'vitest'
import { defaultInputs } from '../../../src/features/home/defaultInputs'
import { adult, makePlan } from '../../domain/plan/planFixtures'

// 仮の数字のままの入力（T47・D56。SPEC §4.1「仮の答え」）。金額はすべてダミー
describe('仮の数字のままの入力', () => {
  const plan = {
    ...makePlan({
      adults: [
        adult({ id: 'a1', workStyle: 'employee', annualIncome: 5000000 }),
        adult({ id: 'a2', workStyle: 'employee', annualIncome: 3000000 }),
      ],
    }),
    living: { monthlyLivingCost: 200000, monthlyRent: 85000 },
  }
  const labels = (touched: string[]) =>
    defaultInputs('saved', plan, touched).map((input) => `${input.label} ${input.amount}`)

  it('何も直していなければ、年収（家族の合計）・生活費・家賃の 3 つ', () => {
    expect(defaultInputs('saved', plan, [])).toEqual([
      { key: 'income', label: '年収', amount: '800万円', to: '/plan/income' },
      { key: 'monthlyLivingCost', label: '生活費', amount: '月 20万円', to: '/plan/living' },
      { key: 'monthlyRent', label: '家賃', amount: '月 8.5万円', to: '/plan/living' },
    ])
  })

  it('直した物から消える。片方の年収だけ直したら、残りは誰の年収かを言う', () => {
    expect(labels(['adults.a1.annualIncome', 'living.monthlyRent'])).toEqual([
      'パートナーの年収 300万円',
      '生活費 月 20万円',
    ])
    expect(
      labels([
        'adults.a1.annualIncome',
        'adults.a2.annualIncome',
        'living.monthlyLivingCost',
        'living.monthlyRent',
      ]),
    ).toEqual([])
  })

  it('働いていない大人の年収は聞かない。ほかの欄（市区町村など）は数えない', () => {
    const single = {
      ...plan,
      adults: plan.adults.map((one, index) =>
        index === 1 ? { ...one, workStyle: 'notWorking' as const } : one,
      ),
    }
    const touched = ['adults.a1.annualIncome', 'living.monthlyLivingCost', 'living.monthlyRent']
    expect(defaultInputs('saved', single, touched)).toEqual([])
    expect(defaultInputs('saved', single, touched.slice(1)).map((input) => input.label)).toEqual([
      '年収',
    ])
  })

  it('見本の世帯では出さない', () => {
    expect(defaultInputs('sample', plan, [])).toEqual([])
  })
})
