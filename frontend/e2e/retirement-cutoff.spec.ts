import { expect, test, type Page } from '@playwright/test'

// 計算が途中の年で終わるとき・計算できないときに、わけを知らせる（T43）の通しテスト。
// 前は、退職より後に買う車が黙って抜けて「やりたいことを全部かなえても足ります」と、
// 働いていない大人だけの世帯で「年収をいくら上げても足りません」と出ていた。
// 必要な年収の金額はテストに書かず、言葉だけを見る（制度の数値が変わっても落ちないように）。

/** 保存のキー（`src/storage/planStorageV2.ts` の `PLAN_STORAGE_V2_KEY`） */
const STORAGE_KEY = 'life-plan-simulator.plan.v2'

/** 年は開いた日から数える（いつ回しても同じ形になるように） */
const thisYear = new Date().getFullYear()

/** 大人 1 人と車 1 台の計画を保存してから開く。金額はダミーの値 */
async function openPlan(page: Page, adult: { workStyle: string; annualIncome: number }) {
  const stored = {
    app: 'life-plan-simulator',
    version: 2,
    plan: {
      adults: [
        {
          id: 'adult-1',
          birthYear: thisYear - 40,
          raiseRate: 0,
          outlookSteps: [],
          sideMonthlyProfit: 0,
          retirementAge: 50,
          ...adult,
        },
      ],
      children: [],
      municipality: '99001',
      living: { monthlyLivingCost: 200000, monthlyRent: 0 },
      goals: [
        {
          id: 'goal-car',
          enabled: true,
          kind: 'car',
          purchaseYear: thisYear + 15,
          price: 2000000,
          payment: { type: 'loan', years: 5 },
          monthlyUpkeep: 10000,
          replaceEveryYears: null,
          saved: 0,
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
}

test('退職より後に買う車があると、どの年までの計算かと、車が入っていないことが出る', async ({
  page,
}) => {
  await openPlan(page, { workStyle: 'employee', annualIncome: 8000000 })
  const lastYear = thisYear + 9
  const summary = page.getByRole('region', { name: '概要' })
  await expect(summary).toContainText(`${lastYear}年までの計算では`)
  await expect(summary).toContainText('それより先は含まれていません')
  await expect(summary).not.toContainText('全部かなえても')
  await expect(
    page.getByText(`車：${lastYear}年までの計算のため、この目標は含まれていません`),
  ).toBeVisible()
})

test('大人が全員「働いていない」なら「届かない」と言わず、働き方を選ぶ所へ案内する', async ({
  page,
}) => {
  await openPlan(page, { workStyle: 'notWorking', annualIncome: 0 })
  await expect(page.getByText('働き方が「働いていない」のため')).toBeVisible()
  await expect(page.getByText('届かない')).toHaveCount(0)
  await page.getByRole('link', { name: '働き方を選ぶ' }).click()
  await expect(page).toHaveURL(/#\/plan\/income$/)
})
