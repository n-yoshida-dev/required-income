/**
 * 「結果」の概要の枠と図の題の言葉（W19・W20。SPEC §4.1）。切り詰めた単語の札でなく、暮らしの言葉の文にする。
 * 画面では「世帯年収」と書かず「年収」と書き、意味は注（`INCOME_NOTE`）で 1 回だけ言う（D41）。
 *
 * 金額は「画面に出す万円」（`roundMan` でそろえた値）を受け、ここは文に組むだけ（流れの金額は `manNumber` が万円に丸める）。
 * 数字の字にするのは画面（`NumText`）。どの段が高い・下がるかは `domain/plan/stepReading.ts` が決める
 */

import type { StepOutlook } from '../../domain/plan/stepReading'
import type { Year, Yen } from '../../domain/plan/types'
import { manNumber } from '../shared/format'
import { fallReason } from './causeText'

/**
 * 「年収」の注。いちばん上の文の近くに 1 回だけ出す。
 * 2 つの文に分けて返し、画面は文の間だけで折り返す（「金額」だけが次の行に落ちないように）
 */
export const INCOME_NOTE: readonly string[] = [
  '年収は家族の合計で、',
  '税金や社会保険料が引かれる前の金額です',
]

/** 仮の答え（年収・生活費・家賃のどれかが既定値のまま。D56）の、いちばん上の文の頭 */
export const TENTATIVE_LEAD = '仮の数字で計算すると、'

/** 仮の答えの、直す所の並びの上の文 */
export const TENTATIVE_NOTE = '自分の数字を入れると、わが家の結果になります'

/** いちばん上の文の、金額のあと（「…年収 948万円 が必要です」） */
export const REQUIRED_VERB = 'が必要です'

/** 解けない段の、金額の代わりの短い言葉（図の中・内訳・「前は」） */
export const UNREACHABLE_WORD = '届かない'

/** 解けない段で、いちばん上の文の終わりに大きく出す言葉（「…年収をいくら上げても 足りません」）。働く大人がいない計画は「計算できません」 */
export function unsolvedVerb(noWorker: boolean): string {
  return noWorker ? '計算できません' : '足りません'
}

/** 解けない段の、金額の代わりの短い言葉。働く大人がいない計画（知らせ `noWorker`）は、いくら上げても足りないわけではないので「計算不可」（T43） */
export function unsolvedWord(noWorker: boolean): string {
  return noWorker ? '計算不可' : UNREACHABLE_WORD
}

/**
 * いちばん上の文の、金額の前の部分（文節のかたまりの並び。`Sentence` と同じく、画面は入りきる幅では 1 行で出し、
 * 入りきらないときだけかたまりの間で折り返す。T22）。
 * 届く段：「やりたいことを全部かなえるには、」「2029年から年収」。解けない段：「やりたいことを全部かなえるには、」「2029年からは、」「年収をいくら上げても」
 */
export function requiredLead(fromYear: Year, reachable: boolean): string[] {
  return reachable
    ? ['やりたいことを全部かなえるには、', `${fromYear}年から年収`]
    : ['やりたいことを全部かなえるには、', `${fromYear}年からは、`, '年収をいくら上げても']
}

/**
 * 箇条書きの文 1 つ。文節のかたまりの並びで、画面はかたまりの間だけで折り返す（かたまりの中では割らない。
 * 数字と単位「48万円」は同じかたまりに入れる）。入りきる幅では 1 行に詰めて出す（T22）。
 * かたまりの終わりの空白は、次のかたまりとの間の空白（行の頭に来たら消える）。つなぐと文になる
 */
export type Sentence = readonly string[]

/** 文を並べ、最後の文のほかは「。」で結ぶ（画面は文ごとに行を改める） */
function sentences(...parts: Sentence[]): Sentence[] {
  return parts.map((part, index) => {
    if (index === parts.length - 1) return part
    const head = part.slice(0, -1)
    const tail = part.at(-1) ?? ''
    return [...head, `${tail}。`]
  })
}

/** 文をつないだ字（テストと読み上げの確かめ用） */
export function sentenceText(said: readonly Sentence[]): string {
  return said.map((sentence) => sentence.join('')).join('')
}

/**
 * 概要の 1 つ目の箇条書きの前半（「今の年収 900万円では 48万円足りません」）。
 * 差が 0 以下（四捨五入で同じ万円）なら「ほぼ同じです」、解けない段（`required` が null）は今の年収だけを言う
 *
 * @param current 今の年収（画面に出す万円にそろえた円）
 * @param required 次の段の必要な年収（同じくそろえた円）。解けない段は null
 * @param expected その段の見込み年収（同じくそろえた円）。見込みが今より下がって届かない段だけ渡し、
 *   「見込み年収 300万円では 170万円足りません」と見込みと比べる。ほかは null（今の年収と比べる）
 */
export function gapText(current: Yen, required: Yen | null, expected: Yen | null = null): Sentence {
  const now = manNumber(current)
  if (required === null) return ['今の年収は ', `${now}万円です`]
  // 見込み年収が今より下がって届かない段（T36）は、その年の見込みと比べる（今の年収と比べると「ほぼ同じ」「足ります」に見えるため）
  const [word, base] = expected === null ? ['今の年収 ', current] : ['見込み年収 ', expected]
  const shown = manNumber(base)
  const gap = required - base
  if (gap <= 0) return [word, `${shown}万円と`, 'ほぼ同じです']
  return [word, `${shown}万円では `, `${manNumber(gap)}万円`, '足りません']
}

/** 概要の 1 つ目の箇条書きの後半（「2028年までは今の年収で足ります」）。次の段の前の年 */
export function enoughUntilText(year: Year): Sentence {
  return [`${year}年までは`, '今の年収で', '足ります']
}

/**
 * 概要の 1 つ目の箇条書き（「今の年収 900万円では 48万円足りません。」「2028年までは今の年収で足ります」）。
 * 次の段が最初の段（`enoughUntil` が null）なら後半を出さない
 */
export function gapPoint(
  current: Yen,
  required: Yen | null,
  enoughUntil: Year | null,
  expected: Yen | null = null,
): Sentence[] {
  const gap = gapText(current, required, expected)
  return enoughUntil === null ? sentences(gap) : sentences(gap, enoughUntilText(enoughUntil))
}

/** 流れの中の段の金額（「998万円」） */
function amountOf(gross: Yen): string {
  return `${manNumber(gross)}万円`
}

/** 最後の段の文（「2035年からは、」「車のローンの返済が」「終わって 」「938万円に下がります」） */
function lastSentence(last: NonNullable<StepOutlook['last']>): Sentence {
  const from = `${last.fromYear}年からは`
  if (last.requiredGross === null) return [`${from}、`, '年収を', 'いくら上げても', '足りません']
  const amount = amountOf(last.requiredGross)
  if (last.fall === null) return [`${from} `, `${amount}です`]
  const reason = fallReason(last.fall)
  if (reason === null) return [`${from} `, `${amount}に`, '下がります']
  const [subject, verb] = reason
  return [`${from}、`, subject, `${verb} `, `${amount}に`, '下がります']
}

/** 見込み年収が下がっている年（「2036年から 」「2036年から2038年まで 」「2036年だけ 」） */
function fallYears({ fromYear, toYear }: NonNullable<StepOutlook['expectedFall']>): string[] {
  if (toYear === null) return [`${fromYear}年から `]
  if (toYear === fromYear) return [`${fromYear}年だけ `]
  return [`${fromYear}年から`, `${toYear}年まで `]
}

/**
 * 概要の 3 つ目の箇条書き（その先の流れ。D42）。いちばん高い段と、最後に落ち着く段を文で言う：
 * 「ピークは 2032年からの 998万円。」「2035年からは、車のローンの返済が終わって 938万円に下がります」。
 * 次の段がいちばん高いなら前半を言わず、いちばん高い段が最後の段なら「◯年まで続きます」で結ぶ。
 * 足りないまま見込み年収が下がる計画では、最後に「見込み年収は、2036年から 300万円に下がります」を添える（T41）。
 * あとで戻るなら「2036年から2038年まで」、1 年だけなら「2036年だけ」と、ずっと下がったままに読めないようにする。
 * 流れが無い（`stepOutlook` が null）ときは null（箇条書きを出さない）
 */
export function outlookText(outlook: StepOutlook | null): Sentence[] | null {
  if (outlook === null) return null
  const { peak, peakIsLast, last, expectedFall } = outlook
  const parts: Sentence[] = []
  if (peak !== null) {
    if (peak.requiredGross === null) {
      parts.push([`${peak.fromYear}年からは、`, '年収を', 'いくら上げても', '足りません'])
    } else {
      const from = `${peak.fromYear}年からの `
      const amount = amountOf(peak.requiredGross)
      parts.push(
        peakIsLast
          ? ['ピークは ', from, `${amount}で、`, `${peak.toYear}年まで`, '続きます']
          : ['ピークは ', from, amount],
      )
    }
  }
  if (last !== null) parts.push(lastSentence(last))
  if (expectedFall !== null) {
    parts.push([
      '見込み年収は、',
      ...fallYears(expectedFall),
      `${amountOf(expectedFall.expectedGross)}に`,
      '下がります',
    ])
  }
  return parts.length === 0 ? null : sentences(...parts)
}

/**
 * 次の段が無い（どの段も今の年収で足りる）ときの文。2 行目の金額は大きい字にする。
 * 階段の終わりより後の目標があるとき（T43）は「全部かなえても足ります」と言い切らず、どの年までの話かと、その先は入っていないことを言う
 *
 * @param countedUntil 計算に入っている最後の年（`countedUntilYear`）。後の目標が無ければ null
 */
export function enoughLines(
  current: Yen,
  countedUntil: Year | null = null,
): [string, string] | [string, string, string] {
  const enough = `今の年収 ${manNumber(current)}万円で足ります`
  return countedUntil === null
    ? ['やりたいことを全部かなえても、', enough]
    : [`${countedUntil}年までの計算では、`, `${enough}。`, 'それより先は含まれていません']
}

/**
 * 段が 1 つも無い（最初に退職する人がもう退職の年齢）ときの文。
 * 「大人がみな」は、大人が 2 人以上で、全員が退職の年齢を過ぎているときだけ言う（片方がまだ働いている世帯・大人が 1 人の世帯に言わない。T43）
 */
export function noStepsText(adults: number, everyoneRetired: boolean): string {
  const who =
    adults === 1
      ? '退職年齢を過ぎているため'
      : everyoneRetired
        ? '全員が退職年齢を過ぎているため'
        : '退職年齢を過ぎた人がいるため'
  return `${who}、必要な年収は計算できません`
}

/**
 * 段の内訳（足し算）の行の言葉。初めての人が読んで分かる言い方にする：手取り → 1 年にかかるお金、
 * 税・社会保険 → 稼ぐときに引かれる物、必要な世帯年収 → 必要な年収、見込み → 見込み年収（図の中の札は短いまま）
 */
export const BREAKDOWN_WORDS = {
  net: '1年間の支出',
  tax: '＋ 税金・社会保険料',
  /** 必要な年収を稼いでも使い切らない手取り（もう 1 人の収入だけで足りる段など。T44） */
  surplus: '＋ 残るお金',
  gross: '必要な年収',
  expected: '見込み年収',
  /** 見込み年収で届かない額のあと（「48万円足りない」） */
  lack: '万円足りない',
} as const

/** 階段の図の題（「必要な年収の推移（2044年まで）」）。◯ は最後の段の終わりの年 */
export function stairsTitle(lastYear: Year): string {
  return `必要な年収の推移（${lastYear}年まで）`
}
