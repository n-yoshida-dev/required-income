import { expect, test } from '@playwright/test'

// 見込みの収入が途中の年で下がって届かなくなる計画（T36）の通しテスト。
// 前は要る手取りが変わらないと 1 つの段にまとまり、「今の年収で足ります」と出ていた。
// 金額はテストに書かず、言葉の形と、足りない色の面があることだけを見る（制度の数値が変わっても落ちないように）。

/** 保存のキー（`src/storage/planStorageV2.ts` の `PLAN_STORAGE_V2_KEY`） */
const STORAGE_KEY = 'life-plan-simulator.plan.v2'

test('見込み年収が 3 年後に下がって届かなくなる計画で、その年から足りないと図と言葉に出る', async ({
  page,
}) => {
  // 年は開いた日から数える（いつ回しても同じ形になるように）。金額はダミーの値
  const thisYear = new Date().getFullYear()
  const dropYear = thisYear + 3
  const stored = {
    app: 'life-plan-simulator',
    version: 2,
    plan: {
      adults: [
        {
          id: 'adult-1',
          birthYear: thisYear - 35,
          workStyle: 'employee',
          annualIncome: 6000000,
          raiseRate: 0,
          outlookSteps: [{ year: dropYear, annualIncome: 3000000 }],
          sideMonthlyProfit: 0,
          retirementAge: 65,
        },
      ],
      children: [],
      municipality: '99001',
      living: { monthlyLivingCost: 250000, monthlyRent: 0 },
      goals: [
        {
          id: 'goal-lesson',
          enabled: true,
          kind: 'custom',
          name: '習いごと',
          amountType: 'monthly',
          direction: 'expense',
          amount: 50000,
          from: { year: thisYear, month: 1 },
          to: { year: thisYear + 50, month: 12 },
        },
      ],
      assumptions: { investmentReturnRate: 0.03, inflationRate: 0, mortgageRate: 0.02 },
    },
    touched: [],
  }

  await page.goto('./')
  await page.evaluate(
    ([key, value]) => {
      localStorage.setItem(key, value)
    },
    [STORAGE_KEY, JSON.stringify(stored)] as const,
  )
  await page.reload()

  const summary = page.getByRole('region', { name: '概要' })
  // 「足ります」の見出しでなく、下がる年からの必要な年収を言い、見込み年収と比べる
  await expect(summary).toContainText(`${dropYear}年から年収`)
  await expect(summary).toContainText('が必要です')
  await expect(summary).toContainText('見込み年収')
  await expect(summary).not.toContainText('今の年収 600万円で足ります')

  // 図に足りない色の面がある。下がる年の段を押すと、内訳に「足りない」と埋め方が出る
  const stairs = page.getByRole('group', { name: 'グラフ' })
  await expect(stairs.locator('.stairs__gap').first()).toBeAttached()
  const dropStep = stairs.getByRole('button', { name: new RegExp(`^${dropYear}`) })
  await dropStep.click()
  const breakdown = page.locator('.breakdown')
  await expect(breakdown).toContainText('足りない')
  await expect(breakdown.getByRole('list', { name: '足りない分の補い方' })).toBeVisible()
})

test('はじめから足りない世帯の見込み年収が 5 年後にさらに下がると、その年から不足が増えて出る（T41）', async ({
  page,
}) => {
  const thisYear = new Date().getFullYear()
  const dropYear = thisYear + 5
  const stored = {
    app: 'life-plan-simulator',
    version: 2,
    plan: {
      adults: [
        {
          id: 'adult-1',
          birthYear: thisYear - 45,
          workStyle: 'employee',
          annualIncome: 4800000,
          raiseRate: 0,
          outlookSteps: [{ year: dropYear, annualIncome: 3000000 }],
          sideMonthlyProfit: 0,
          retirementAge: 65,
        },
      ],
      children: [],
      municipality: '99001',
      living: { monthlyLivingCost: 270000, monthlyRent: 0 },
      goals: [
        {
          id: 'goal-lesson',
          enabled: true,
          kind: 'custom',
          name: '習いごと',
          amountType: 'monthly',
          direction: 'expense',
          amount: 50000,
          from: { year: thisYear, month: 1 },
          to: { year: thisYear + 50, month: 12 },
        },
      ],
      assumptions: { investmentReturnRate: 0.03, inflationRate: 0, mortgageRate: 0.02 },
    },
    touched: [],
  }

  await page.goto('./')
  await page.evaluate(
    ([key, value]) => {
      localStorage.setItem(key, value)
    },
    [STORAGE_KEY, JSON.stringify(stored)] as const,
  )
  await page.reload()

  // 次の段は今年からのまま。見込みが下がる年を、その先の流れで言う
  const summary = page.getByRole('region', { name: '概要' })
  await expect(summary).toContainText(`${thisYear}年から年収`)
  await expect(summary).toContainText(`見込み年収は、${dropYear}年から 300万円に下がります`)

  // 図は、下がる前と後のどちらも足りない色。下がる年の段を押すと、下がった見込みと比べた不足が出る
  const stairs = page.getByRole('group', { name: 'グラフ' })
  await expect(stairs.locator('.stairs__gap')).toHaveCount(2)
  await stairs.getByRole('button', { name: new RegExp(`^${dropYear}`) }).click()
  const breakdown = page.locator('.breakdown')
  await expect(breakdown).toContainText('見込み年収300万円')
  await expect(breakdown).toContainText('足りない')
  await expect(breakdown.getByRole('list', { name: '足りない分の補い方' })).toBeVisible()
})
