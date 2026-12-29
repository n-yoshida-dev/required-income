/**
 * 段の内訳（SPEC §4.1 の 2）。押した段の下に、白い面で出す（選んだ段の白い柱とつながる。DESIGN.md）。
 *
 * 上から：目標ごとの年額（大きい順。収入の帯は負）→ 1年間の支出（要る手取り）→ ＋ 税金・社会保険料 → 必要な年収
 * → 見込み年収と足りない額 → 埋め方の換算（見込みで届かない段だけ。T17）。
 * 数字は `evaluate` の結果をそのまま出す。税・社会保険は「必要な年収 − 要る手取り − 残る手取り」の引き算だけ。
 * 残る手取り（税でない余り）は、1 万円以上あるときだけ別の行にする（T44）。
 */

import type { PersonId } from '../../domain/types'
import type { BandOwner, Step, StepConversions } from '../../domain/plan/types'
import { formatYearRange, manNumber } from '../shared/format'
import { conversionRows } from './conversionRows'
import { BREAKDOWN_WORDS, unsolvedWord } from './nextStepText'
import { apportionMan, roundMan } from '../shared/displayMan'

type Props = {
  step: Step
  /** その段の埋め方の換算。見込みで届いている段は null */
  conversions: StepConversions | null
  /** 帯の持ち主の id → 名前 */
  names: ReadonlyMap<BandOwner, string>
  /** 先頭の大人（本人）の id。換算の行の呼び方（本人・パートナー）を決める（T35）。大人がいなければ null */
  selfId: PersonId | null
  /** 働く大人がいない計画か（「試算」の案だけ。解けない段を「出せない」と言う。T43） */
  noWorker?: boolean
}

/** 必要な年収のそばに置く断り書き（SPEC §3.6・§3.7） */
const GROSS_NOTE = '収入が多い人の年収を上げた場合'
/** 残る手取りを行に出す最小の額（円） */
const SURPLUS_ROW_MIN = 10000

/** 段の内訳 */
export function StepBreakdown({ step, conversions, names, selfId, noWorker = false }: Props) {
  const sorted = [...step.byGoal].sort((a, b) => b.annual - a.annual)
  // 画面の万円どうしで足し引きが合うように、見せる値にそろえる（displayMan.ts の決まり）
  const shownRows = apportionMan(
    sorted.map((row) => row.annual),
    step.requiredNet,
  )
  const rows = sorted.map((row, index) => ({ goalId: row.goalId, yen: shownRows[index] ?? 0 }))
  const net = roundMan(step.requiredNet)
  const gross = step.requiredGross === null ? null : roundMan(step.requiredGross)
  // 1 万円未満の残りは、年収を 1 万円刻みで探すために出る端数なので、行にしない
  const surplus = step.surplusNet < SURPLUS_ROW_MIN ? 0 : roundMan(step.surplusNet)
  const expected = roundMan(step.expectedGross)
  // 足りるかは段が持つ（見込みの手取りと要る手取りで比べた結果。T36）。図の足りない色と同じ物を使う
  const short = step.short
  const lack = gross === null ? 0 : gross - expected
  const fills = short ? conversionRows(conversions, selfId) : []

  return (
    <section
      className="breakdown"
      aria-label={`${formatYearRange(step.fromYear, step.toYear)}の内訳`}
    >
      {/* 1 年だけの段は「2031年」（「2031〜2031年」と出さない） */}
      <p className="breakdown__years">
        <span className="num">{step.fromYear}</span>
        {step.fromYear === step.toYear ? null : (
          <>
            〜<span className="num">{step.toYear}</span>
          </>
        )}
        年
      </p>

      <ul className="breakdown__rows">
        {rows.map((row) => (
          <li key={row.goalId}>
            <span className="breakdown__name">{names.get(row.goalId) ?? row.goalId}</span>
            <Man yen={row.yen} />
          </li>
        ))}
      </ul>

      <ul className="breakdown__bridge">
        <li className="breakdown__net">
          <span>{BREAKDOWN_WORDS.net}</span>
          <Man yen={net} />
        </li>
        {gross === null ? null : (
          <li>
            <span>{BREAKDOWN_WORDS.tax}</span>
            <Man yen={gross - net - surplus} />
          </li>
        )}
        {gross === null || surplus === 0 ? null : (
          <li>
            <span>{BREAKDOWN_WORDS.surplus}</span>
            <Man yen={surplus} />
          </li>
        )}
        <li className="breakdown__gross">
          <span>
            {BREAKDOWN_WORDS.gross}
            <span className="breakdown__note">{GROSS_NOTE}</span>
          </span>
          {gross === null ? <span>{unsolvedWord(noWorker)}</span> : <Man yen={gross} />}
        </li>
      </ul>

      <p className="breakdown__expect">
        <span>
          {BREAKDOWN_WORDS.expected}
          <span className="breakdown__expect-amt">
            <span className="num">{manNumber(expected)}</span>万円
          </span>
        </span>
        {!short || lack <= 0 ? null : (
          <span className="breakdown__lack">
            <span className="num">{manNumber(lack)}</span>
            {BREAKDOWN_WORDS.lack}
          </span>
        )}
      </p>

      {fills.length === 0 ? null : (
        <ul className="fills" aria-label="足りない分の補い方">
          {fills.map((fill) => (
            <li key={fill.key} className="fills__row">
              <span className="fills__name">{fill.name}</span>
              <span className="fills__amt">
                {fill.per} <span className="num">{fill.amount}</span>万円
              </span>
              {fill.range === null ? null : <span className="fills__range">{fill.range}</span>}
              {fill.note === null ? null : <span className="fills__note">{fill.note}</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** 金額（数字だけを数字の字にして、「万円」を小さく添える） */
function Man({ yen }: { yen: number }) {
  return (
    <span className="breakdown__amt">
      <span className="num">{manNumber(yen)}</span>万円
    </span>
  )
}
