import { expect, test, type Page } from '@playwright/test'

// 年が明けて開いたとき、見込みの年収を今の年収に移す（T40）の通しテスト。
// 前は「2027 年から 700 万円」と入れた計画を 2027 年に開くと、見込みが消えて前の年収に戻っていた。
// 日付はブラウザの時計を止めて決める（いつ回しても同じ年になるように）。金額はダミーの値。

/** 保存のキー（`src/storage/planStorageV2.ts` の `PLAN_STORAGE_V2_KEY`） */
const STORAGE_KEY = 'life-plan-simulator.plan.v2'

/** 2026 年に保存した計画（保存した年の項目が無い、公開したころの形） */
const stored = {
  app: 'life-plan-simulator',
  version: 2,
  plan: {
    adults: [
      {
        id: 'adult-1',
        birthYear: 1990,
        workStyle: 'employee',
        annualIncome: 5000000,
        raiseRate: 0,
        outlookSteps: [{ year: 2027, annualIncome: 7000000 }],
        sideMonthlyProfit: 0,
        retirementAge: 65,
      },
    ],
    children: [],
    municipality: '99001',
    living: { monthlyLivingCost: 250000, monthlyRent: 80000 },
    goals: [
      {
        id: 'goal-lesson',
        enabled: true,
        kind: 'custom',
        name: '習いごと',
        amountType: 'monthly',
        direction: 'expense',
        amount: 30000,
        from: { year: 2026, month: 1 },
        to: { year: 2060, month: 1 },
      },
    ],
    assumptions: { investmentReturnRate: 0.03, inflationRate: 0, mortgageRate: 0.02 },
  },
  touched: ['adults.adult-1.annualIncome', 'adults.adult-1.outlookSteps'],
}

/** 「計画」の収入で、今の年収の欄を取る */
const incomeField = (page: Page) => page.getByRole('textbox', { name: /^年収（額面）/ })

test('2026 年に「2027 年から 700 万円」と入れた計画を 2027 年に開くと、今の年収が 700 万円になって知らせ、直した年収は開き直しても残る', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(2027, 0, 5, 9))
  await page.goto('./')
  await page.evaluate(
    ([key, value]) => {
      localStorage.setItem(key, value)
    },
    [STORAGE_KEY, JSON.stringify(stored)] as const,
  )
  await page.reload()

  // 開くと知らせが出て、概要は 700 万円を今の年収として数える
  const notice = page.getByText('2027年になったので、今の年収を見込みの700万円にしました')
  await expect(notice).toBeVisible()
  await expect(page.getByRole('region', { name: '概要' })).toContainText('700万円')

  // 閉じるまでは開き直しても出る。閉じたら出ない
  await page.reload()
  await expect(notice).toBeVisible()
  await page.getByRole('button', { name: '閉じる' }).click()
  await expect(notice).toBeHidden()
  await page.reload()
  await expect(page.getByRole('region', { name: '概要' })).toBeVisible()
  await expect(notice).toBeHidden()

  // 今の年収を直すと、開き直してもその値のまま（段にもう一度書き換えられない）
  await page.goto('./#/plan/income')
  await expect(incomeField(page)).toHaveValue('700')
  await incomeField(page).fill('750')
  await incomeField(page).blur()
  await page.reload()
  await expect(incomeField(page)).toHaveValue('750')
  await expect(notice).toBeHidden()
})
