/**
 * 「計画」の目標の区分で足せる物の一覧（T46・D55）。並び・行の名前・足す画面の題とボタンの言葉・雛形を 1 か所にまとめる。
 *
 * 行を押すと、その 1 つだけを聞く画面（`/plan/goals?add=<key>`。`AddGoalForm.tsx`）へ移り、
 * 下のボタンを押すまでは計画に入れない（書きかけは `GoalDraft` に持つ）。
 */

import { appDefaults, masterTables } from '../../data/appData'
import {
  carGoalTemplate,
  customGoalTemplate,
  homeGoalTemplate,
  retirementGoalTemplate,
  universityGoalTemplate,
} from '../../domain/plan/defaults'
import type { Goal, LifePlan } from '../../domain/plan/types'
import { nextId } from '../shared/nextId'
import { touchedKey } from './touched'

/** 計画に入れる前の目標の id。足すときに本物の id に替える（書きかけのあいだに、ほかの目標の id と重ならないように） */
export const DRAFT_GOAL_ID = 'draft'

/** 足す前の書きかけの目標 */
export type GoalDraft = {
  /** どの行から来たか（`AddChoice` の key） */
  key: string
  goal: Goal
  /** 直した欄の印（`goals.draft.<欄>`） */
  touched: readonly string[]
}

/** 足せる物 1 つ */
export type AddChoice = {
  /** URL の `?add=` の値 */
  key: string
  /** 行の名前 */
  name: string
  /** 足す画面の題 */
  title: string
  /** 足す画面のボタン */
  action: string
  /** 雛形（id は `DRAFT_GOAL_ID`） */
  goal: Goal
}

/** この計画に足せる物。大学は子ごとに 1 枚、老後資金は世帯で 1 枚まで（NISA の上限を世帯で数えるため） */
export function addChoices(plan: LifePlan): AddChoice[] {
  const base = plan.baseYearMonth
  const universities = plan.children.flatMap((child, index): AddChoice[] => {
    if (plan.goals.some((goal) => goal.kind === 'university' && goal.childId === child.id)) {
      return []
    }
    return [
      {
        key: `university-${child.id}`,
        // 足したあとのカード・「結果」・「試算」と同じ呼び方
        name: `大学資金（${index + 1}人目）`,
        title: `大学（${index + 1}人目）は、どの進路にしますか？`,
        action: `大学資金（${index + 1}人目）を追加`,
        goal: universityGoalTemplate(
          appDefaults,
          masterTables.universityCost,
          child.id,
          DRAFT_GOAL_ID,
        ),
      },
    ]
  })
  const retirement: AddChoice[] = plan.goals.some((goal) => goal.kind === 'retirement')
    ? []
    : [
        {
          key: 'retirement',
          name: '老後資金',
          title: '老後のお金は、いつまでにいくら貯めますか？',
          action: '老後資金を追加',
          goal: retirementGoalTemplate(appDefaults, plan.adults, DRAFT_GOAL_ID),
        },
      ]
  return [
    {
      key: 'home',
      name: '家',
      title: 'いつ、いくらの家を買いますか？',
      action: 'この家を追加',
      goal: homeGoalTemplate(appDefaults, base, DRAFT_GOAL_ID),
    },
    {
      key: 'car',
      name: '車',
      title: 'いつ、いくらの車を買いますか？',
      action: 'この車を追加',
      goal: carGoalTemplate(appDefaults, base, DRAFT_GOAL_ID),
    },
    ...universities,
    ...retirement,
    {
      // 毎月の支出・毎月の収入・一度きりは、足す画面のいちばん上の「型」で選ぶ
      key: 'other',
      name: 'そのほか',
      title: 'いつ、いくらのお金ですか？',
      action: 'この目標を追加',
      goal: customGoalTemplate(appDefaults, base, DRAFT_GOAL_ID, 'monthlyExpense'),
    },
  ]
}

/** 書きかけの目標を、本物の id を付けて計画の最後に足す。直した欄の印も移す */
export function appendDraft(
  plan: LifePlan,
  touched: readonly string[],
  draft: GoalDraft,
): { plan: LifePlan; touched: string[] } {
  const id = nextId(
    'goal',
    plan.goals.map((goal) => goal.id),
  )
  const from = `${touchedKey('goals', DRAFT_GOAL_ID)}.`
  const to = `${touchedKey('goals', id)}.`
  return {
    plan: { ...plan, goals: [...plan.goals, { ...draft.goal, id }] },
    touched: [
      ...touched,
      ...draft.touched.map((key) => (key.startsWith(from) ? to + key.slice(from.length) : key)),
    ],
  }
}
