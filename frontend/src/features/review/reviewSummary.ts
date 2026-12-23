/**
 * 「試算」の数字（SPEC §4.3「必要な年収がいちばん多い年の額が、いくら変わったかを出す」）。計算はせず、2 つの `Evaluation` を並べるだけ。
 *
 * - 次の段：画面には出さず、足りるか足りないかの見分けにだけ使う（T49）。`Evaluation.nextStep`（今の世帯年収を上回るか、見込みの収入では足りない最初の段。SPEC §0）。今の計画と案で別の段になってよい
 * - いちばん高い段：必要な世帯年収がいちばん大きい段（解けない段はどの段より高い。同じ額なら早い段）
 * - **差（+◯万円／−◯万円）は、今の計画と案で同じ年から始まる段どうしで、どちらも解けているときだけ出す。**
 *   画面に出す万円どうしの引き算（`features/shared/displayMan.ts` の考え方）。
 *   ほかのとき（段の年がずれた・どちらかが「届かない」・足りている⇄段がある、など）は差を出さず、今の計画の値を「前は …」で薄く添える。
 *   別の段どうしの差を出すと、「副業を足したら次の段が上がった」のように読み違えるため
 */

import {
  continuesPrevious,
  countedUntilYear,
  levelEndYear,
  levelPeakGross,
  noWorkerIn,
} from '../../domain/plan/stepReading'
import type { Evaluation, Step, Yen } from '../../domain/plan/types'
import { unsolvedWord } from '../home/nextStepText'
import { roundMan } from '../shared/displayMan'
import { formatYearRange, manNumber } from '../shared/format'

/** 段 1 つの見え方 */
export type StepView =
  /** 段がある。`fromYear` は段の始まりの年、`years` は見せる年、`gross` は見せる値（万円に四捨五入した円）。解けない段は null（「届かない」。働く大人がいない計画なら `noWorker` を付け「出せない」。T43） */
  | { kind: 'step'; fromYear: number; years: string; gross: Yen | null; noWorker?: true }
  /**
   * 次の段が無い（どの段も今の世帯年収以下で、見込みの収入でも足りる）。
   * `until` は、階段の終わりより後の目標が計算に入っていないとき、入っている最後の年（T43。言い切らないため）
   */
  | { kind: 'enough'; until?: number }
  /** 段が 1 つも無い（最初に退職する人がもう退職の年齢） */
  | { kind: 'none' }

/** 今の計画と案の 1 行 */
export type SummaryRow = {
  before: StepView
  after: StepView
  /** 案 − 今の計画（見せる値どうし）。同じ年から始まる段どうしで、どちらも解けているときだけ。ほかは null */
  delta: Yen | null
  /**
   * 差を出せないときに添える今の計画の値（「前は」「2029年から」「948万円」のかけら。かけらの中では折り返さない）。
   * 差を出せるとき・今の計画と同じときは null
   */
  previous: string[] | null
}

/** 次の段の見え方 */
export function nextStepView(evaluation: Evaluation): StepView {
  if (evaluation.steps.length === 0) return { kind: 'none' }
  const step = evaluation.nextStep
  if (step === null) {
    const until = countedUntilYear(evaluation.notices)
    return until === null ? { kind: 'enough' } : { kind: 'enough', until }
  }
  return {
    kind: 'step',
    fromYear: step.fromYear,
    years: `${step.fromYear}年から`,
    gross: shown(step.requiredGross),
    ...workerMark(evaluation, step),
  }
}

/** いちばん高い段の見え方 */
export function highestStepView(evaluation: Evaluation): StepView {
  const { steps } = evaluation
  const step = highestStep(steps)
  if (step === null) return { kind: 'none' }
  const index = steps.indexOf(step)
  return {
    kind: 'step',
    fromYear: step.fromYear,
    years: formatYearRange(step.fromYear, levelEndYear(steps, index)),
    gross: shown(levelPeakGross(steps, index)),
    ...workerMark(evaluation, step),
  }
}

/**
 * 必要な世帯年収がいちばん大きい段（解けない段がいちばん高い。同じなら早い段）。段が無ければ null。
 * 見込みだけが動いて分かれた段は前の段の続きとして読み、高さは続きの段も含めた最大で比べる（「結果」の概要と同じ。T41）
 */
export function highestStep(steps: readonly Step[]): Step | null {
  let highest: Step | null = null
  let top = 0
  for (const [index, step] of steps.entries()) {
    if (continuesPrevious(step)) continue
    // 解けない段はどの段より高い
    const height = levelPeakGross(steps, index) ?? Infinity
    if (highest === null || height > top) {
      highest = step
      top = height
    }
  }
  return highest
}

/** 今の計画と案を 1 行に並べる */
export function compareStepViews(before: StepView, after: StepView): SummaryRow {
  if (
    before.kind === 'step' &&
    after.kind === 'step' &&
    before.fromYear === after.fromYear &&
    before.gross !== null &&
    after.gross !== null
  ) {
    return { before, after, delta: after.gross - before.gross, previous: null }
  }
  return {
    before,
    after,
    delta: null,
    previous: sameView(before, after) ? null : previousOf(before),
  }
}

/** 上の数字に出す答え */
export type ReviewAnswer = {
  /** いちばん高い段（必要な年収がいちばん多い年）の、今の計画からの変わり方 */
  highest: SummaryRow
  /** 案が今の年収で足りるか。足りなければ null。`until` は、後の目標が計算に入っていないとき、入っている最後の年（T43） */
  enough: { until: number | null } | null
}

/** 案の答えを、今の計画と並べる（答えは 1 つ。T49） */
export function reviewSummary(base: Evaluation, draft: Evaluation): ReviewAnswer {
  const next = nextStepView(draft)
  return {
    highest: compareStepViews(highestStepView(base), highestStepView(draft)),
    enough: next.kind === 'enough' ? { until: next.until ?? null } : null,
  }
}

/** 今の計画の値を添えるかけら（「前は」の後に、年と金額、または「足りている」など） */
function previousOf(view: StepView): string[] {
  if (view.kind === 'none') return ['前は', '表示なし']
  if (view.kind === 'enough') return ['前は', '足りている']
  return [
    '前は',
    view.years,
    view.gross === null ? unsolvedWord(view.noWorker === true) : `${manNumber(view.gross)}万円`,
  ]
}

/** 2 つの見え方が同じか（同じなら「前は」を添えない） */
function sameView(a: StepView, b: StepView): boolean {
  if (a.kind !== 'step' || b.kind !== 'step') return a.kind === b.kind
  return a.fromYear === b.fromYear && a.years === b.years && a.gross === b.gross
}

/** 働く大人がいない計画の解けない段に付ける印（ほかの段には何も付けない） */
function workerMark(evaluation: Evaluation, step: Step): { noWorker?: true } {
  return step.requiredGross === null && noWorkerIn(evaluation.notices) ? { noWorker: true } : {}
}

/** 段の必要な世帯年収の見せる値（解けない段は null） */
function shown(gross: Yen | null): Yen | null {
  return gross === null ? null : roundMan(gross)
}
