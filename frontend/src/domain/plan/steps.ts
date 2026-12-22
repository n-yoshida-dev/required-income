/**
 * 段へのまとめと段の理由（SPEC §3.5）。
 *
 * 1. 年を前から見て、要る手取りが今の段の基準（段の最初の年の値）から、割合と金額の **両方** のしきい値を超えて変わったら新しい段。
 *    見込みの収入で足りる年と足りない年が入れ替わる年でも新しい段（T36）。
 *    足りない年が続くあいだは、見込みの段が切り替わる年に、見込みの手取りが同じしきい値を超えて下がるか、下がったあとに上がれば新しい段（T41）
 * 2. 段の値は、その段の中でいちばん大きい年の要る手取り（同じなら早い年）
 * 3. 段の理由は、前の段と比べて始まった・終わった帯。段の値になった年どうしで帯ごとの年額を比べ、月額の差の大きい順に上限まで。
 *    帯ごとに、始まる・終わる・増える・減るのどれかを添える（W18）
 *
 * ここに渡す金額は、すでに今のお金の価値に割り戻した物（SPEC §3.4 の順番。割り戻しは `evaluate` がする）。
 */

import { roundYen } from '../money'
import { annualsInYear } from './need'
import type {
  Band,
  BandAnnual,
  BandOwner,
  CauseChange,
  StepCause,
  StepThresholds,
  Year,
  YearMonth,
  YearNeed,
  Yen,
} from './types'

/** 段のまとまり（年の範囲と、値になった年） */
export type StepGroup = {
  fromYear: Year
  toYear: Year
  peakYear: Year
  requiredNet: Yen
  /** 段の年が、見込みの収入では足りない年か（段の中のどの年も同じ。`isShort` を渡さなければ false） */
  short: boolean
  /** 見込みの段の切り替わりで、見込みの手取りが下がって始まった足りない段（`fall`）か、下がったあとに上がって始まった段（`recover`）か。ほかは null（T41） */
  expectedMove: 'fall' | 'recover' | null
  /** 始まりの年の要る手取りが、前の段の基準からしきい値を超えて変わっていたか。最初の段は false */
  needChanged: boolean
}

/** 見込みの収入（T41）。段の分かれ方と、見込みが下がっている年を決めるのに使う */
export type ExpectedIncome = {
  /** その年の見込みの手取り（**その年の円**。割り戻すと、物価だけで毎年下がって見える） */
  netOf: (year: Year) => Yen
  /** 働いている大人の見込みの段（`outlookSteps`）が切り替わる年 */
  switchYears: ReadonlySet<Year>
}

/**
 * 基準の値から見て、新しい段を始めるほど変わったか。
 * 差の絶対値が「基準の絶対値 × 割合」を超え、かつ「金額」を超えたとき true（ちょうどは同じ段）
 */
export function isNewStep(baseline: Yen, value: Yen, thresholds: StepThresholds): boolean {
  const diff = Math.abs(value - baseline)
  return diff > Math.abs(baseline) * thresholds.changeRatio && diff > thresholds.changeYen
}

/** 比べる相手から、段のしきい値を超えて下がったか（T41） */
function hasFallen(baseline: Yen, value: Yen, thresholds: StepThresholds): boolean {
  return value < baseline && isNewStep(baseline, value, thresholds)
}

/** 比べる相手から、段のしきい値を超えて上がったか（T41） */
function hasRisen(baseline: Yen, value: Yen, thresholds: StepThresholds): boolean {
  return value > baseline && isNewStep(baseline, value, thresholds)
}

/**
 * `fromYear` に下がった見込みが、下がったままの最後の年（T41）。段の分かれ方でなく見込みそのもので決める
 * （足りる段の途中で戻ると、段は分かれないため）。切り替わりの年に、下がった年の額からも前の年からも、
 * しきい値を超えて上がる最初の年の前の年。`lastYear` まで上がらなければ null
 */
export function expectedLowUntil(
  fromYear: Year,
  lastYear: Year,
  expected: ExpectedIncome,
  thresholds: StepThresholds,
): Year | null {
  const low = expected.netOf(fromYear)
  for (let year = fromYear + 1; year <= lastYear; year++) {
    if (!expected.switchYears.has(year)) continue
    const net = expected.netOf(year)
    if (hasRisen(low, net, thresholds) && hasRisen(expected.netOf(year - 1), net, thresholds)) {
      return year - 1
    }
  }
  return null
}

/**
 * 年ごとの要る手取りを段にまとめる。年が空なら空。年は連続して並んでいること。
 *
 * @param isShort その年が見込みの収入では足りない年か（T36）。足りる年と足りない年が入れ替わる年でも新しい段を始める
 *   （要る手取りが同じでも、見込みの収入が途中の年で下がって届かなくなる計画で、不足を段の中に隠さないため）。
 *   渡さなければ、要る手取りの変わり方だけで分ける
 * @param expected 見込みの収入。足りない年が続くあいだ、見込みの段が切り替わる年だけを見て、次のときに分ける（T41）：
 *   見込みの手取りが段の値の年より下がった（前の年よりも低い）／いちど下がったあとで、前の年より上がった。どちらもしきい値を超えたとき。
 *   切り替わりの年だけを見るのは、昇給・物価・税や保険の段差で分けないため。渡さなければ、見込みの動きでは分けない
 */
export function groupSteps(
  years: readonly YearNeed[],
  thresholds: StepThresholds,
  isShort: (year: Year) => boolean = () => false,
  expected: ExpectedIncome = { netOf: () => 0, switchYears: new Set() },
): StepGroup[] {
  assertThresholds(thresholds)
  years.forEach((entry, index) => {
    const previous = years[index - 1]
    if (previous !== undefined && entry.year !== previous.year + 1) {
      throw new RangeError(`年が続いていません: ${previous.year} の次が ${entry.year}`)
    }
  })

  const groups: StepGroup[] = []
  let current: StepGroup | null = null
  let baseline = 0
  // 見込みがいちどでも下がったか（足りる年に下がったときも覚えておき、足りなくなったあとに戻る年で分ける）
  let fallen = false
  for (const entry of years) {
    const short = isShort(entry.year)
    const needChanged: boolean =
      current !== null && isNewStep(baseline, entry.requiredNet, thresholds)
    let move: StepGroup['expectedMove'] = null
    if (current !== null && expected.switchYears.has(entry.year)) {
      const net = expected.netOf(entry.year)
      const lastNet = expected.netOf(entry.year - 1)
      if (net < lastNet && hasFallen(expected.netOf(current.peakYear), net, thresholds)) {
        move = 'fall'
        fallen = true
      } else if (fallen && hasRisen(lastNet, net, thresholds)) {
        move = 'recover'
      }
    }
    if (current === null || needChanged || short !== current.short || (short && move !== null)) {
      current = {
        fromYear: entry.year,
        toYear: entry.year,
        peakYear: entry.year,
        requiredNet: entry.requiredNet,
        short,
        // 下がっても足りる段は、不足が増えないので印を付けない
        expectedMove: move === 'fall' && !short ? null : move,
        needChanged,
      }
      baseline = entry.requiredNet
      groups.push(current)
      continue
    }
    current.toYear = entry.year
    // 段の値は最大の年。同じなら早い年のまま
    if (entry.requiredNet > current.requiredNet) {
      current.requiredNet = entry.requiredNet
      current.peakYear = entry.year
    }
  }
  return groups
}

/**
 * 帯ごとの、ある年の年額（入れた金額どおり。要る手取りと同じ `annualsInYear` で数える）。
 * `earmarked` は数えず、収入は負。同じ目標・同じ名前の帯は足す
 */
export function bandAnnualsInYear(
  bands: readonly Band[],
  base: YearMonth,
  year: Year,
): BandAnnual[] {
  return annualsInYear(bands, base, year, (band) => `${band.goalId}\u0000${band.label}`).map(
    ({ band, annual }) => ({ goalId: band.goalId, label: band.label, annual }),
  )
}

/**
 * 段の理由：前の段の帯の年額と、この段の帯の年額を比べ、月額の差が 0 でない帯を、差の絶対値の大きい順に上限まで。
 * 同じ大きさなら、この段 → 前の段の順に帯が出た順。
 *
 * どう変わったか（`change`。W18）：前の段の年に無い帯は始まる、この段の年に無い帯は終わる。
 * どちらの年にもある帯は、`following`（この段の年の次の年の年額）に無く、額が減っていれば、この段の年の途中で終わる（終わる）。
 * それ以外は額の大きさで増える・減る。`following` を渡さなければ、年の途中で終わる帯も減るになる
 */
export function stepCauses(
  previous: readonly BandAnnual[],
  current: readonly BandAnnual[],
  maxCauses: number,
  following: readonly BandAnnual[] | null = null,
): StepCause[] {
  const key = (entry: BandAnnual): string => `${entry.goalId}\u0000${entry.label}`
  const before = new Map(previous.map((entry) => [key(entry), entry.annual]))
  const now = new Map(current.map((entry) => [key(entry), entry.annual]))
  const next = following === null ? null : new Set(following.map(key))
  const owners = new Map<string, { goalId: BandOwner; label: string }>()
  for (const entry of [...current, ...previous]) {
    if (!owners.has(key(entry)))
      owners.set(key(entry), { goalId: entry.goalId, label: entry.label })
  }
  return [...owners.entries()]
    .map(([id, { goalId, label }]): StepCause => {
      const was = before.get(id)
      const is = now.get(id)
      const monthlyDelta = roundYen(((is ?? 0) - (was ?? 0)) / 12)
      const change = changeOf(was, is, next === null ? true : next.has(id))
      const monthly =
        change === 'start'
          ? roundYen(Math.abs(is ?? 0) / 12)
          : change === 'end'
            ? roundYen(Math.abs(was ?? 0) / 12)
            : Math.abs(monthlyDelta)
      return { goalId, label, monthlyDelta, change, monthly }
    })
    .filter((cause) => cause.monthlyDelta !== 0)
    .sort((a, b) => Math.abs(b.monthlyDelta) - Math.abs(a.monthlyDelta))
    .slice(0, maxCauses)
}

/**
 * 帯 1 本の変わり方。`was`・`is` は前の段の年・この段の年の年額（無ければ undefined）、
 * `continues` はこの段の年の次の年にもあるか
 */
function changeOf(
  was: number | undefined,
  is: number | undefined,
  continues: boolean,
): CauseChange {
  if (was === undefined) return 'start'
  if (is === undefined) return 'end'
  const shrinks = Math.abs(is) < Math.abs(was)
  if (shrinks && !continues) return 'end'
  return shrinks ? 'less' : 'more'
}

/** しきい値が契約どおりかを確かめる */
function assertThresholds(thresholds: StepThresholds): void {
  if (!Number.isFinite(thresholds.changeRatio) || thresholds.changeRatio < 0) {
    throw new RangeError(`段の割合のしきい値は 0 以上で指定してください: ${thresholds.changeRatio}`)
  }
  if (!Number.isFinite(thresholds.changeYen) || thresholds.changeYen < 0) {
    throw new RangeError(`段の金額のしきい値は 0 以上で指定してください: ${thresholds.changeYen}`)
  }
  if (!Number.isInteger(thresholds.maxCauses) || thresholds.maxCauses < 0) {
    throw new RangeError(`段の理由の数は 0 以上の整数で指定してください: ${thresholds.maxCauses}`)
  }
}
