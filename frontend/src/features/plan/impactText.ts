/**
 * 目標カードの見出しに出す重さの言葉と、並びの上に出す基準（SPEC §4.2「外すと、必要な年収が ◯万円下がる」・§3.8）。
 * 計算はせず、domain の `GoalImpact` を言葉にするだけ。
 *
 * - 基準は並びの上に 1 回だけ：「全部かなえるのに必要な年収（家族の合計） 998万円」（「結果」の段の金額と同じ四捨五入した万円）
 * - カードは、何が変わるかと向きを言葉で：「外すと、必要な年収が 61万円下がる」「外しても、必要な年収は変わらない」。
 *   オフのカードは「入れると、必要な年収が 225万円上がる」「入れても、必要な年収は変わらない」。
 *   「必要な年収が」を省くと、すぐ上の月額や物の値段が下がる話に読まれる（D62）
 * - 差は、画面に出ている万円どうしの引き算で出す（基準と同じ四捨五入をした値どうしの差。`displayMan.ts` の考え方）。見せる値で差が 0 なら「変わらない」
 * - 今か入れ替えた後のどちらかが解けない・段が無いときは、カードには何も出さない
 *   （「届く」「届かない」は「結果」の「見込みで届く・届かない」と取り違えられるため使わない）
 * - どれも勧めない（D31）。色を付けない
 */

import type { Goal, GoalId, GoalImpact, LifePlan, PeakGross } from '../../domain/plan/types'
import { roundMan } from '../shared/displayMan'
import { manNumber } from '../shared/format'

/** カードの 2 行目に出す重さの部品（「外すと、必要な年収が」＋「61万円」＋「下がる」） */
export type ImpactText = {
  /** 「外すと、必要な年収が」「外しても、必要な年収は」など。金額が続くときは、間を 1 字空けて出す */
  lead: string
  /** 差の金額（「61万円」。向きは tail が言う）。変わらないときは null */
  amount: string | null
  /** 「下がる」「上がる」「変わらない」 */
  tail: string
}

/** 頭の言葉。`then` は変わるとき、`still` は変わらないとき */
const LEADS = {
  remove: { then: '外すと、必要な年収が', still: '外しても、必要な年収は' },
  add: { then: '入れると、必要な年収が', still: '入れても、必要な年収は' },
} as const

/** 重さをカードの言葉にする。どちらかが解けない・段が無いときは null（出さない） */
export function impactText(impact: GoalImpact): ImpactText | null {
  const { current, toggled } = impact
  if (current.kind !== 'solved' || toggled.kind !== 'solved') return null
  const change = roundMan(toggled.gross) - roundMan(current.gross)
  const leads = LEADS[impact.action]
  if (change === 0) return { lead: leads.still, amount: null, tail: '変わらない' }
  return {
    lead: leads.then,
    amount: `${manNumber(Math.abs(change))}万円`,
    tail: change < 0 ? '下がる' : '上がる',
  }
}

/**
 * 並びの上に出す基準の金額（「998万円」）。解けなければ「結果」の段と同じ「届かない」。段が無ければ null（出さない）
 */
export function peakText(peak: PeakGross): { amount: string; solved: boolean } | null {
  if (peak.kind === 'noSteps') return null
  if (peak.kind === 'unsolvable') return { amount: '届かない', solved: false }
  return { amount: `${manNumber(roundMan(peak.gross))}万円`, solved: true }
}

/** 重さと、それを計算した元の計画（`useGoalImpacts` が返す） */
export type ComputedImpacts = {
  /** 計算の元にした計画。まだ 1 度も出ていなければ null */
  source: LifePlan | null
  impacts: ReadonlyMap<GoalId, GoalImpact>
}

/**
 * 画面のカードに出してよい重さ。計算の元にした計画の同じ id のカードと、中身（種類・オン・オフ・金額・時期など）がそっくり同じときだけ返す。
 * 直している途中（保存が止まっている・計算が追いついていない）のカードや、消したカードの id を後から足した別のカードが使い回したときに、
 * 前のカードの重さを出さないため
 */
export function impactForCard(computed: ComputedImpacts, goal: Goal): GoalImpact | null {
  const impact = computed.impacts.get(goal.id)
  if (impact === undefined || computed.source === null) return null
  const sourceGoal = computed.source.goals.find((entry) => entry.id === goal.id)
  if (sourceGoal === undefined || JSON.stringify(sourceGoal) !== JSON.stringify(goal)) return null
  return impact
}
