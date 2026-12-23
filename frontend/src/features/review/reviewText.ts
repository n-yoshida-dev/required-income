/**
 * 「試算」の上の数字を読む文（T49。SPEC §4.3）。「次の段」「いちばん高い段」という図の言葉を使わず、答え 1 つを文で言う：
 * 「ピークの 2032〜2034年は、」「年収 999万円 が必要です」「40万円 下がりました」。
 * どの段がいちばん高いか・差を出すかは `reviewSummary.ts` が決め、ここは文に組むだけ
 */

import type { Yen } from '../../domain/plan/types'
import { unsolvedVerb } from '../home/nextStepText'
import { manNumber } from '../shared/format'
import type { ReviewAnswer } from './reviewSummary'

/** 画面に出す 4 つの部分 */
export type AnswerText = {
  /** 1 行目 */
  lead: string
  /** 大きい字の前の言葉（「年収」）。金額を出せないときは null */
  before: string | null
  /** 大きい字（金額の数字か「足りません」「計算できません」） */
  value: string
  /** 大きい字の後の言葉（「が必要です」「で足ります」）。金額を出せないときは null */
  after: string | null
}

/** 答えの文。段が 1 つも無ければ null */
export function answerText({ highest, enough }: ReviewAnswer): AnswerText | null {
  const view = highest.after
  if (view.kind !== 'step') return null
  if (view.gross === null) {
    const noWorker = view.noWorker === true
    return {
      lead: noWorker ? '必要な年収は、' : `${view.years}は、年収をいくら上げても`,
      before: null,
      value: unsolvedVerb(noWorker),
      after: null,
    }
  }
  return {
    lead: leadText(view.years, enough),
    before: '年収',
    value: manNumber(view.gross),
    after: enough === null ? 'が必要です' : 'で足ります',
  }
}

/** 1 行目。足りるときは「でも、」で受け、階段の終わりより後の目標があれば、どの年までの話かを先に言う（T43） */
function leadText(years: string, enough: ReviewAnswer['enough']): string {
  if (enough === null) return `ピークの ${years}は、`
  if (enough.until !== null) return `${enough.until}年までの計算では、`
  return `ピークの ${years}でも、`
}

/** 今の計画からの変わり方（「40万円 下がりました」）。差が 0 なら null */
export function changeText(delta: Yen): string | null {
  if (delta === 0) return null
  return `${manNumber(Math.abs(delta))}万円 ${delta < 0 ? '下がりました' : '上がりました'}`
}
