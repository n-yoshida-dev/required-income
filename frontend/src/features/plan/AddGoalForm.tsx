/**
 * 目標を 1 つだけ聞く画面の中身（T46・D55）。先に決める欄だけを出し、残りは「詳しく入力」にしまう（`GoalInputs`）。
 * 直した値は書きかけ（`GoalDraft`）に入れるだけで、計画には触らない。
 */

import { appDefaults, masterTables } from '../../data/appData'
import type { LifePlan } from '../../domain/plan/types'
import { DRAFT_GOAL_ID, type GoalDraft } from './addGoals'
import { goalBands } from './goalCard'
import { GoalInputs } from './GoalCards'
import type { GoalInputEditor } from './planEditor'
import { hasFieldIssue, planIssues } from './planIssues'
import { withTouched } from './touched'

type Props = {
  plan: LifePlan
  draft: GoalDraft
  onChange: (draft: GoalDraft) => void
}

/** 目標を 1 つだけ聞く欄 */
export function AddGoalForm({ plan, draft, onChange }: Props) {
  const { goal, touched } = draft
  const draftPlan = { ...plan, goals: [...plan.goals, goal] }
  const editor: GoalInputEditor = {
    plan: draftPlan,
    touched,
    issues: planIssues(draftPlan),
    set: (key, next, reset = []) => {
      const edited = next.goals.find((other) => other.id === DRAFT_GOAL_ID)
      if (edited === undefined) throw new Error('書きかけの目標がありません')
      onChange({
        ...draft,
        goal: edited,
        touched: withTouched(
          touched.filter((other) => !reset.includes(other)),
          key,
        ),
      })
    },
  }
  const bands = goalBands(draftPlan, goal, appDefaults, masterTables)

  return (
    <div className="plan__section">
      <GoalInputs goal={goal} editor={editor} />
      {/* 計算できない組み合わせは、足す前にここで止める（欄の下に理由が出ていれば重ねない） */}
      {bands.ok || hasFieldIssue(editor.issues, goal.id) ? null : (
        <p className="field__error" role="alert">
          {bands.message}
        </p>
      )}
    </div>
  )
}
