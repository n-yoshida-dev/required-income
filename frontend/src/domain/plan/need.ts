/**
 * 年ごとの要る手取り（SPEC §3.3）。
 *
 * 要る手取り(年) ＝ Σ（saving・payment の帯の月額 × その年に重なる月数）
 *              − Σ（income の帯の月額 × その年に重なる月数）
 *
 * - 暦年（1〜12 月）で数える。税の計算と同じ切り方
 * - 起点の年は残りの月しか無いので、12 か月ぶんに直す。支払いと収入は × 12 ÷ 残りの月数、
 *   積立は起点の月から 12 か月のあいだに実際に貯める額（T39。`annualsInYear`）
 * - 最後の年は、働く大人のうち最初に退職する人の退職の年の前年（`lastNeedYear`）
 * - `earmarked`（児童手当をこども NISA に回す分）は数えない
 */

import { roundYen, sumYen } from '../money'
import { assertBand } from './bands/band'
import type { Band, LifePlan, Year, YearMonth, YearNeed, Yen } from './types'
import {
  addMonths,
  assertYearMonth,
  compareYearMonth,
  overlapMonths,
  startOfYear,
} from './yearMonth'

/**
 * 要る手取りを数える最後の年。働く大人（`notWorking` でない人）のうち、最初に退職する人の退職の年（生まれ年 ＋ 退職の年齢）の前年。
 * 1 人が退職したあとの年は、残った 1 人だけで必要な世帯年収を解くことになり（年金を入れていない）実際より大きく出るので、
 * 階段はそこで切り、その先は老後資金のカードが受け持つ（2026-11-17 の呼び出し側の設計の決定）。
 * 働く大人がいなければ、大人全員のうち最初に退職の年齢になる人の前年で数える。
 * 大人が 1〜2 人でない、年が整数でないときは契約違反として投げる。
 */
export function lastNeedYear(plan: Pick<LifePlan, 'adults'>): Year {
  const { adults } = plan
  if (adults.length < 1 || adults.length > 2) {
    throw new RangeError(`大人は 1〜2 人で指定してください: ${adults.length} 人`)
  }
  for (const adult of adults) {
    if (!Number.isInteger(adult.birthYear)) {
      throw new RangeError(`生まれ年は整数で指定してください: ${adult.birthYear}`)
    }
    if (!Number.isInteger(adult.retirementAge) || adult.retirementAge < 0) {
      throw new RangeError(`退職の年齢は 0 以上の整数で指定してください: ${adult.retirementAge}`)
    }
  }
  const working = adults.filter((adult) => adult.workStyle !== 'notWorking')
  const pool = working.length > 0 ? working : adults
  return Math.min(...pool.map((adult) => adult.birthYear + adult.retirementAge)) - 1
}

/** 帯のまとまり 1 つの年額。`band` はまとまりの中で最初に出た帯 */
export type GroupedAnnual = { band: Band; annual: Yen }

/**
 * ある年の年額を、`keyOf` が同じ帯ごとにまとめて出す（収入は負。`earmarked` は数えない）。
 * 年ごとの要る手取り（目標ごと）と段の理由（帯の名前ごと）が、どちらもここで数える。
 *
 * 起点の年は残りの月しか無いので、12 か月ぶんに直す（T39）：
 *
 * - 支払いと収入：残りの月の額 × 12 ÷ 残りの月数。保育料が終わって学校が始まるように、続きが別の帯で始まるので引き延ばす
 * - 積立：起点の月から 12 か月のあいだに実際に貯める額。使う月が来れば終わるので、引き延ばすと使う額の何倍にもなる
 *   （12 月に「翌年 1 月に 50 万円」を足すと 600 万円になっていた）
 *
 * 丸めはまとまりごとに 1 回。1 か月も重ならない帯は出さない。並びは帯が最初に出た順
 */
export function annualsInYear(
  bands: readonly Band[],
  base: YearMonth,
  year: Year,
  keyOf: (band: Band) => string,
): GroupedAnnual[] {
  const isBaseYear = year === base.year
  const windowFrom = isBaseYear ? base : startOfYear(year)
  const windowTo = startOfYear(year + 1)
  const windowMonths = isBaseYear ? 13 - base.month : 12
  const baseYearSavings = isBaseYear ? savingsFromBaseYear(bands, base) : null

  const groups = new Map<string, { band: Band; flow: number; saving: number }>()
  for (const band of bands) {
    if (band.kind === 'earmarked') continue
    const savedFromBase = band.kind === 'saving' && baseYearSavings !== null
    if (savedFromBase && !baseYearSavings.has(band)) continue
    const months = savedFromBase
      ? overlapMonths(band.from, band.to, base, addMonths(base, 12))
      : overlapMonths(band.from, band.to, windowFrom, windowTo)
    if (months === 0) continue
    const key = keyOf(band)
    const group = groups.get(key) ?? { band, flow: 0, saving: 0 }
    if (savedFromBase) group.saving += band.monthly * months
    else group.flow += (band.kind === 'income' ? -1 : 1) * band.monthly * months
    groups.set(key, group)
  }
  return [...groups.values()].map(({ band, flow, saving }) => ({
    band,
    annual: roundYen((flow * 12) / windowMonths) + saving,
  }))
}

/**
 * 起点の年に数える積立の帯。起点の年に掛かっている帯と、その帯が終わった月から同じカードで続けて始まる帯
 * （車の積立 → 次の車の積立）。続きを入れないと、年明けに買う車で 12 か月のうち後ろの月だけが抜ける。
 * 続きでない、来年から始まる積立は入れない（起点の年にはまだ始まっていない）
 */
function savingsFromBaseYear(bands: readonly Band[], base: YearMonth): ReadonlySet<Band> {
  const savings = bands.filter((band) => band.kind === 'saving')
  const nextYear = startOfYear(base.year + 1)
  const counted = new Set(
    savings.filter((band) => overlapMonths(band.from, band.to, base, nextYear) > 0),
  )
  // Set は回しているあいだに足した物も回るので、続きの続きもたどる
  for (const band of counted) {
    for (const next of savings) {
      if (next.goalId === band.goalId && compareYearMonth(next.from, band.to) === 0) {
        counted.add(next)
      }
    }
  }
  return counted
}

/**
 * 帯の束から、起点の年から `lastYear` までの年ごとの要る手取りと目標ごとの内訳を出す。
 * `lastYear` が起点の年より前なら空の配列（数える年が無い）。
 *
 * 丸めは目標ごと・年ごとに 1 回（起点の年の 12 か月換算のあと）。合計は丸めた内訳の和なので、内訳と必ず一致する。
 */
export function yearlyNeeds(bands: readonly Band[], base: YearMonth, lastYear: Year): YearNeed[] {
  assertYearMonth(base, '起点')
  if (!Number.isInteger(lastYear)) {
    throw new RangeError(`最後の年は整数で指定してください: ${lastYear}`)
  }
  bands.forEach(assertBand)

  const years: YearNeed[] = []
  for (let year = base.year; year <= lastYear; year++) {
    const byGoal = annualsInYear(bands, base, year, (band) => band.goalId).map(
      ({ band, annual }) => ({ goalId: band.goalId, annual }),
    )
    years.push({ year, requiredNet: sumYen(byGoal.map((g) => g.annual)), byGoal })
  }
  return years
}
