/**
 * 段の読み方（W18。SPEC §4.1）。「結果」が図の意味を字で出すための判定を、画面の外に置く。
 *
 * - 今の年収で足りる最後の年（次の段の前の年）
 * - 段の理由を、始まる・終わる・増える・減るの組に分ける
 * - 前の段より下がる段と、下がった理由（要る手取りを下げる向きの理由のうち、いちばん大きい物）
 * - 階段の終わりより後の目標があるときの最後の年と、働く大人がいない計画か（T43。知らせから読む）
 * - 次の段より先の流れ：いちばん高い段と、最後に落ち着く段（D42。概要の 3 つ目の箇条書き）と、見込み年収の下がり（T41）
 *
 * 言葉（「始まる」など）は画面が持つ。ここは組と順番だけを決める。
 */

import type { CauseChange, Notice, Step, StepCause, Year } from './types'

/** 組を並べる順。始まる・終わるを先に（W18 の直し方）、増える・減るは後 */
export const CAUSE_CHANGE_ORDER: readonly CauseChange[] = ['start', 'end', 'more', 'less']

/** 同じ変わり方の理由の組 */
export type CauseGroup = { change: CauseChange; causes: StepCause[] }

/** 前の段より下がる段 1 つ */
export type FallingStep = {
  /** `steps` の中の位置 */
  index: number
  fromYear: Year
  /** 下げる向きの理由のうち、いちばん大きい物。理由が無ければ null（上限で切れたなど） */
  cause: StepCause | null
  /** `cause` のほかに下げる向きの理由がいくつあるか */
  others: number
}

/**
 * 今の世帯年収で足りる最後の年。次の段の前の年で、その前に段が 1 つ以上あるときだけ（次の段が最初の段なら null）。
 * 次の段は「今の世帯年収を上回るか、見込みの収入では足りない最初の段」（T36）なので、その前の段はどれも今の年収で足りている
 */
export function enoughUntilYear(
  steps: readonly Pick<Step, 'fromYear'>[],
  next: Pick<Step, 'fromYear'> | null,
): Year | null {
  if (next === null) return null
  const before = steps.some((step) => step.fromYear < next.fromYear)
  return before ? next.fromYear - 1 : null
}

/**
 * 階段の終わりより後に始まる・使う目標があるとき、計算に入っている最後の年。無ければ null（T43）。
 * これがあるあいだは「やりたいことを全部かなえても足ります」と言い切らない
 */
export function countedUntilYear(notices: readonly Notice[]): Year | null {
  for (const notice of notices) {
    if (notice.kind === 'beyondRetirement') return notice.lastYear
  }
  return null
}

/** 大人が全員「働いていない」ので必要な年収を計算できない計画か（T43）。解けない段を「届かない」と言わないために使う */
export function noWorkerIn(notices: readonly Notice[]): boolean {
  return notices.some((notice) => notice.kind === 'noWorker')
}

/**
 * 理由の帯が収入の帯（児童手当・就学支援金など）か。`monthlyDelta` は要る手取りを押し上げる向きが正なので、
 * 始まる・増えるのに負（要る手取りが下がる）か、終わる・減るのに正（上がる）なら収入の帯（W19。画面が「受け取り」と言うため）
 */
export function causeIsIncome(cause: Pick<StepCause, 'change' | 'monthlyDelta'>): boolean {
  const grows = cause.change === 'start' || cause.change === 'more'
  return grows ? cause.monthlyDelta < 0 : cause.monthlyDelta > 0
}

/** 理由を変わり方の組に分ける。組は `CAUSE_CHANGE_ORDER` の順、組の中は元の順（差の大きい順）。空の組は返さない */
export function causeGroups(causes: readonly StepCause[]): CauseGroup[] {
  return CAUSE_CHANGE_ORDER.map((change) => ({
    change,
    causes: causes.filter((cause) => cause.change === change),
  })).filter((group) => group.causes.length > 0)
}

/**
 * 前の段より下がる段。必要な世帯年収で比べ、解けない段（null）はいちばん高いとみなす（図で枠の上端まで伸ばすのと同じ）。
 * 下がった理由は、要る手取りを下げる向き（`monthlyDelta` が負）の理由のうち、いちばん大きい物
 */
export function fallingSteps(
  steps: readonly Pick<Step, 'fromYear' | 'requiredGross' | 'causes'>[],
): FallingStep[] {
  const height = (gross: number | null): number => gross ?? Number.POSITIVE_INFINITY
  const falls: FallingStep[] = []
  steps.forEach((step, index) => {
    const previous = steps[index - 1]
    if (previous === undefined) return
    if (!(height(step.requiredGross) < height(previous.requiredGross))) return
    const lowering = step.causes
      .filter((cause) => cause.monthlyDelta < 0)
      .sort((a, b) => a.monthlyDelta - b.monthlyDelta)
    falls.push({
      index,
      fromYear: step.fromYear,
      cause: lowering[0] ?? null,
      others: Math.max(0, lowering.length - 1),
    })
  })
  return falls
}

/** 流れを読むのに要る段の項目 */
type OutlookStep = Pick<Step, 'fromYear' | 'toYear' | 'requiredGross' | 'expectedChange' | 'causes'>

/** 流れの中の段 1 つ */
export type OutlookPoint = {
  fromYear: Year
  toYear: Year
  /** 必要な世帯年収。解けない段は null */
  requiredGross: number | null
}

/** 次の段より先の流れ（D42。概要の 3 つ目の箇条書き） */
export type StepOutlook = {
  /** いちばん高い段（解けない段はいちばん高いとみなし、同じ高さなら早い段）。次の段がいちばん高いなら null */
  peak: OutlookPoint | null
  /** いちばん高い段が最後の段か（「◯年まで続きます」と言うため） */
  peakIsLast: boolean
  /** 最後の段（最後に落ち着く段）。次の段かいちばん高い段と同じなら null */
  last: (OutlookPoint & { fall: FallingStep | null }) | null
  /**
   * 見込み年収が下がって始まった段のうち、下がった額がいちばん低い物（同じなら早い段。T41）。無ければ null。
   * `toYear` は下がったままの最後の年。階段の終わりまで上がらなければ null
   */
  expectedFall: { fromYear: Year; toYear: Year | null; expectedGross: number } | null
}

/** 見込みだけが動いて分かれた段か（必要な年収は前の段とほぼ同じなので、前の段の続きとして読む。T41） */
export function continuesPrevious(step: Pick<Step, 'expectedChange'> | undefined): boolean {
  return step?.expectedChange?.sameRequired === true
}

/** `index` の段の必要な年収が続く最後の年。見込みだけが動いた続きの段も含める（T41） */
export function levelEndYear(
  steps: readonly Pick<Step, 'toYear' | 'expectedChange'>[],
  index: number,
): Year {
  let end = index
  while (continuesPrevious(steps[end + 1])) end++
  const step = steps[end]
  if (step === undefined) throw new RangeError(`段の位置が範囲の外: ${index}`)
  return step.toYear
}

/**
 * `index` の段の必要な年収が続くあいだの、いちばん高い額（解けない段があれば null）。見込みだけが動いた続きの段も含める（T41）。
 * 続きの段は前の段より少しだけ高いことがあり、飛ばすだけだと「計画」のいちばん高い段（`peakGross`。SPEC §3.8）と額が食い違うため
 */
export function levelPeakGross(
  steps: readonly Pick<Step, 'requiredGross' | 'expectedChange'>[],
  index: number,
): number | null {
  let peak = steps[index]?.requiredGross ?? null
  for (let at = index + 1; continuesPrevious(steps[at]); at++) {
    const gross = steps[at]?.requiredGross ?? null
    peak = peak === null || gross === null ? null : Math.max(peak, gross)
  }
  return peak
}

/**
 * 次の段より先の流れ。いちばん高い段と、最後に落ち着く段を出す。
 * 次の段が無い・次の段が最後の段（その先に段が無い）ときは null（箇条書きを出さない）。
 * 最後の段が前の段より下がるなら、その下がり方（`fallingSteps` の 1 つ）を添える。
 *
 * 見込みだけが動いて分かれた段（下がった段と戻った段。`expectedChange.sameRequired`。T41）は必要な年収が前の段とほぼ同じなので、前の段の続きとして読み、
 * いちばん高い段・最後の段にしない（「2036年からは 496万円です」と、変わっていない額を言わないため）。いちばん高い段の額は、続きの段も含めた最大にする。
 * 見込みの下がりは `expectedFall` で別に返す
 */
export function stepOutlook(
  steps: readonly OutlookStep[],
  next: Pick<Step, 'fromYear'> | null,
): StepOutlook | null {
  if (next === null) return null
  const nextIndex = steps.findIndex((step) => step.fromYear === next.fromYear)
  const endIndex = steps.length - 1
  if (nextIndex < 0 || nextIndex >= endIndex) return null
  let lastIndex = endIndex
  while (lastIndex > nextIndex && continuesPrevious(steps[lastIndex])) lastIndex--

  const height = (index: number): number => levelPeakGross(steps, index) ?? Number.POSITIVE_INFINITY
  // 次の段より前の段は、どれも今の年収で足りるので、次の段から先だけを見る
  // （見込みが下がって足りなくなる次の段（T36）では、前の段のほうが高いことがあるが、流れは次の段から先の話として言う）
  let peakIndex = nextIndex
  for (let index = nextIndex + 1; index <= lastIndex; index++) {
    if (continuesPrevious(steps[index])) continue
    if (height(index) > height(peakIndex)) peakIndex = index
  }

  const point = (index: number): OutlookPoint => {
    const step = steps[index]
    if (step === undefined) throw new RangeError(`段の位置が範囲の外: ${index}`)
    return {
      fromYear: step.fromYear,
      toYear: levelEndYear(steps, index),
      requiredGross: step.requiredGross,
    }
  }
  const lastFall = fallingSteps(steps).find((fall) => fall.index === lastIndex) ?? null

  const peakIsLast = peakIndex === lastIndex
  return {
    peak:
      peakIndex === nextIndex
        ? null
        : { ...point(peakIndex), requiredGross: levelPeakGross(steps, peakIndex) },
    peakIsLast,
    last: peakIsLast ? null : { ...point(lastIndex), fall: lastFall },
    expectedFall: deepestExpectedFall(steps.slice(nextIndex + 1)),
  }
}

/** 見込み年収が下がって始まった段のうち、下がった額がいちばん低い物（同じなら早い段）。無ければ null（T41） */
function deepestExpectedFall(steps: readonly OutlookStep[]): StepOutlook['expectedFall'] {
  let deepest: StepOutlook['expectedFall'] = null
  for (const { fromYear, expectedChange } of steps) {
    if (expectedChange?.kind !== 'fall') continue
    const { gross, untilYear } = expectedChange
    if (deepest === null || gross < deepest.expectedGross) {
      deepest = { fromYear, toYear: untilYear, expectedGross: gross }
    }
  }
  return deepest
}
