/**
 * 概要の枠（SPEC §4.1 の 1。D42）。「結果」の先頭に、ここだけを「文で読む所」として置き、下の図は図だけで見せる。
 *
 * - 見出しの文：「やりたいことを全部かなえるには、2029年から年収」→ いちばん大きい字の「948万円」に続けて「が必要です」。右に「あと2年2か月」
 *   （前の部分は入りきる幅では 1 行、入りきらないときだけ文節の切れ目で折り返す。T22）
 * - 「年収」の注を 1 回だけ
 * - 箇条書き 3 つ：今の年収との差と「◯年までは今の年収で足ります」／「◯年に変わること」と、その下に字下げした印付きの理由の行／その先の流れ（いちばん高い段と最後の段）
 *
 * 次の段が無い（どの段も今の年収で足りる）ときは「やりたいことを全部かなえても、今の年収 ◯万円で足ります」と注だけ。
 * 階段の終わりより後の目標があるときは言い切らず、「◯年までの計算では、今の年収 ◯万円で足ります。それより先は入っていません」（T43）。
 * 段が 1 つも無い（最初に退職する人がもう退職の年齢）ときは、必要な年収を出す年が無いことだけを出す。
 * 年収・生活費・家賃のどれかが仮の数字のまま（`defaults`）なら「仮の答え」として見せる（T47・D56）：「仮」の印と「仮の数字で計算すると、」で始め、
 * 答えを添える字の色にし、注の代わりに、仮のままの数字を直す所の並びを出す。
 * 言葉は `nextStepText.ts` と `causeText.ts`、流れの判定は `domain/plan/stepReading.ts`（画面のファイルと分けて単体テストする）
 */

import { Fragment } from 'react'
import { Link } from 'react-router'
import { causeGroups, type StepOutlook } from '../../domain/plan/stepReading'
import type { Step, Year, YearMonth, Yen } from '../../domain/plan/types'
import { monthsBetween, startOfYear } from '../../domain/plan/yearMonth'
import { formatDuration, manNumber } from '../shared/format'
import { roundMan } from '../shared/displayMan'
import { NumText } from '../shared/NumText'
import { causeHeading, causePhraseChunks } from './causeText'
import type { DefaultInput } from './defaultInputs'
import {
  enoughLines,
  gapPoint,
  INCOME_NOTE,
  noStepsText,
  outlookText,
  REQUIRED_VERB,
  requiredLead,
  type Sentence,
  TENTATIVE_LEAD,
  TENTATIVE_NOTE,
  unsolvedVerb,
} from './nextStepText'

type Props = {
  step: Step | null
  /** 段の数。0 なら表示できる年がありません */
  stepCount: number
  currentGross: Yen
  /** 計算の起点（今日の年月）。「あと何年何か月」の基準 */
  base: YearMonth
  /** 今の年収で足りる最後の年（次の段の前の年。`enoughUntilYear`）。次の段が最初の段なら null */
  enoughUntil: Year | null
  /** 次の段より先の流れ（`stepOutlook`）。その先に段が無ければ null */
  outlook: StepOutlook | null
  /** 階段の終わりより後の目標があるとき、計算に入っている最後の年（`countedUntilYear`）。無ければ null */
  countedUntil: Year | null
  /** 大人の人数。段が無いときの文に使う */
  adultCount: number
  /** 大人が全員もう退職の年齢を過ぎているか（`everyoneRetired`）。段が無いときの文に使う */
  allRetired: boolean
  /** 仮の数字のままの入力（`defaultInputs`）。1 つでもあれば「仮の答え」として見せる */
  defaults: readonly DefaultInput[]
}

/** 仮の答えの頭：「仮」の印と「仮の数字で計算すると、」 */
function TentativeLead() {
  return (
    <span className="summary__line summary__tentative-lead">
      <span className="tag" aria-hidden="true">
        仮
      </span>
      {TENTATIVE_LEAD}
    </span>
  )
}

/** 仮の数字のままの入力の並び。押すと「計画」のその区分へ */
function DefaultRows({ defaults }: { defaults: readonly DefaultInput[] }) {
  return (
    <div className="summary__defaults">
      <p className="summary__note">{TENTATIVE_NOTE}</p>
      <ul aria-label="仮の数字のままの項目">
        {defaults.map((input) => (
          <li key={input.key}>
            <Link className="summary__default" to={input.to}>
              <span className="summary__default-name">{input.label}</span>
              <span className="summary__default-amount">
                <NumText text={input.amount} />
              </span>
              <span className="summary__default-go" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** 「年収」の注（小さい字）。文ごとのかたまりにして、かたまりの間だけで折り返す */
function IncomeNote() {
  return (
    <p className="summary__note">
      {INCOME_NOTE.map((sentence) => (
        <span key={sentence} className="summary__note-phrase">
          {sentence}
        </span>
      ))}
    </p>
  )
}

/**
 * 文節のかたまりを 1 つの流れの字として描き、かたまりの間にだけ折り返してよい所（`<wbr>`）を置く（T22）。
 * 包む側の CSS（`word-break: keep-all`）が、空白と `<wbr>` のほかでは折り返さないので、入りきる幅では 1 行で出て、
 * 入りきらない幅ではかたまりの間（文節の切れ目）で折り返す。「48万円」のように数字と単位は同じかたまりにあるので割れない。
 * `<wbr>` は字を持たないので、読み上げとテストの字は文のまま。
 * `plain` のときは数字も本文の字のまま出す（見出しの文の前の部分。年を数字の字にしない）
 */
function Phrases({ chunks, plain = false }: { chunks: Sentence; plain?: boolean }) {
  return chunks.map((chunk, at) => (
    <Fragment key={at}>
      {at === 0 ? null : <wbr />}
      {plain ? chunk : <NumText text={chunk} />}
    </Fragment>
  ))
}

/** 箇条書きの文を描く。文ごとに行を改め、文の中は文節のかたまりの間だけで折り返す（`Phrases`） */
function Said({ sentences }: { sentences: readonly Sentence[] }) {
  return sentences.map((sentence, index) => (
    <span key={index} className="summary__said">
      <Phrases chunks={sentence} />
    </span>
  ))
}

/** これより長い（4 桁以上の金額・「届かない」）ときは、字を 1 段小さくして幅に収める */
const LONG_AMOUNT_LENGTH = 4

/** 概要の枠 */
export function Summary({
  step,
  stepCount,
  currentGross,
  base,
  enoughUntil,
  outlook,
  countedUntil,
  adultCount,
  allRetired,
  defaults,
}: Props) {
  const tentative = defaults.length > 0
  if (stepCount === 0) {
    return (
      <section className="summary" aria-label="概要">
        <p className="summary__headline">{noStepsText(adultCount, allRetired)}</p>
      </section>
    )
  }

  if (step === null) {
    const [first, second, third] = enoughLines(roundMan(currentGross), countedUntil)
    return (
      <section className={tentative ? 'summary is-tentative' : 'summary'} aria-label="概要">
        <p className="summary__headline">
          {tentative ? <TentativeLead /> : null}
          {/* 仮の答えでは「全部かなえても」と言い切らない。「◯年までの計算では」は範囲の断りなので残す */}
          {tentative && countedUntil === null ? null : (
            <span className="summary__line">{first}</span>
          )}
          <span className="summary__line summary__enough-amount">
            <NumText text={second} />
          </span>
          {third === undefined ? null : <span className="summary__line">{third}</span>}
        </p>
        {tentative ? <DefaultRows defaults={defaults} /> : <IncomeNote />}
      </section>
    )
  }

  const monthsLeft = monthsBetween(base, startOfYear(step.fromYear))
  // 今年から始まる段は、文の「2026年から」と同じことを言うので、右の「あと◯年◯か月」は出さない（PR #99 の見た目の点検）
  const when = monthsLeft > 0 ? `あと${formatDuration(monthsLeft)}` : null
  const reachable = step.requiredGross !== null
  const amount = step.requiredGross === null ? unsolvedVerb(false) : manNumber(step.requiredGross)
  const long = amount.replace(/,/g, '').length >= LONG_AMOUNT_LENGTH
  const causes = causeGroups(step.causes).flatMap((group) => group.causes)
  // 見込み年収が今より下がって届かない段は、見込みと比べる（今の年収と比べると足りているように読めるため。T36）
  const fallingShort = step.short && step.expectedGross < currentGross
  const gap = gapPoint(
    roundMan(currentGross),
    step.requiredGross === null ? null : roundMan(step.requiredGross),
    enoughUntil,
    fallingShort ? roundMan(step.expectedGross) : null,
  )
  const flow = outlookText(outlook)
  const lead = requiredLead(step.fromYear, reachable)
  const frame = ['summary', long ? 'is-long' : '', tentative ? 'is-tentative' : '']
    .filter(Boolean)
    .join(' ')

  return (
    <section className={frame} aria-label="概要">
      {/* 見出しの文：前の部分 → 大きい金額 → 「が必要です」で 1 つの文として読む（W19）。
          前の部分は入りきる幅では 1 行、入りきらないときだけ文節の切れ目で折り返す（T22） */}
      <p className="summary__sentence">
        {tentative ? <TentativeLead /> : null}
        <span className="summary__lead">
          {/* 仮の答えでは、頭の「やりたいことを全部かなえるには、」を「仮の数字で計算すると、」に替える */}
          <Phrases chunks={tentative ? lead.slice(1) : lead} plain />
        </span>
        <span className="summary__main">
          {/* 金額と「が必要です」は同じ行に続けて読む。入りきらないときだけ「が必要です」が次の行に落ちる */}
          <span className="summary__claim">
            {step.requiredGross === null ? (
              <span className="summary__amount">{amount}</span>
            ) : (
              <span className="summary__amount num">
                {amount}
                <span className="summary__unit">万円</span>
              </span>
            )}
            {reachable ? <span className="summary__verb">{REQUIRED_VERB}</span> : null}
          </span>
          {when === null ? null : (
            <>
              {/* 文の後ろに置く（文の邪魔をしない）。読み上げでは文と切る */}
              <span className="visually-hidden">。</span>
              <span className="summary__left">{when}</span>
            </>
          )}
        </span>
      </p>
      {/* 直す所を先に置く。箇条書き（今の年収との差・見込み年収が下がる年）は、仮の答えでも読めるように残す */}
      {tentative ? <DefaultRows defaults={defaults} /> : <IncomeNote />}
      <ul className="summary__points">
        <li>
          <Said sentences={gap} />
        </li>
        {causes.length === 0 ? null : (
          <li>
            <p className="summary__cause-head">{causeHeading(step.fromYear)}</p>
            <ul className="summary__causes">
              {causes.map((cause) => (
                <li key={`${cause.goalId}:${cause.label}`}>
                  {/* 行の印（::marker）を残すため、li は list-item のままにし、言い回しと月額の左右の並びは中の span で組む（T22） */}
                  <span className="summary__cause">
                    <span className="summary__cause-name">
                      <Phrases chunks={causePhraseChunks(cause)} plain />
                    </span>
                    <span className="summary__cause-amt">
                      月<span className="num">{manNumber(cause.monthly, { digits: 1 })}</span>
                      万円
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </li>
        )}
        {flow === null ? null : (
          <li>
            <Said sentences={flow} />
          </li>
        )}
      </ul>
    </section>
  )
}
