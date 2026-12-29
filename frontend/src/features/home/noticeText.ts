/**
 * 知らせ（`Evaluation.notices`。SPEC §3.9）を、画面に出す一文に直す。計算は止めずに見せる物なので短く書く。
 * 何かを勧める形にしない（D31。どの口座・どの枠・どの商品がよいかは言わない）。
 */

import type { BandOwner, Notice } from '../../domain/plan/types'
import { formatMan } from '../shared/format'
import { chooseWorkStart } from './homeStart'

type NisaNotice = Extract<Notice, { kind: 'nisaLimit' }>

/**
 * 入れられる先の一句（「NISA に入れられるのは」）。カードの「貯め方」の選択肢と同じ「NISA」と呼ぶ（正式な枠の名前は SPEC にだけ書く）。
 * 子の NISA は 18 歳を境に上限が変わり、同じカードに両方の知らせが出ることがあるので、18 歳からの分だけ言い分ける
 */
function nisaSubject(notice: NisaNotice): string {
  const name = notice.owner === 'child' && notice.account === 'adult' ? '18歳からの NISA' : 'NISA'
  return `${name} に入れられるのは${notice.holders > 1 ? `${notice.holders}人で` : ''}`
}

/** 上限の一句（「年 60万円」「合計 600万円」） */
function capPhrase(notice: NisaNotice): string {
  return `${notice.limit === 'annual' ? '年' : '合計'} ${formatMan(notice.cap)}`
}

/** 積み立てる額の一句（「2027年の積立は 254万円」「2029年には合計 612万円」） */
function amountPhrase(notice: NisaNotice): string {
  return `${notice.year}年${notice.limit === 'annual' ? 'の積立は' : 'には合計'} ${formatMan(notice.amount)}`
}

/**
 * NISA の上限の一文（T58・D67）。上限と積み立てる額を並べて言う。
 * カードの外（`names` を渡す所）では、変えられる場所を添える。カードの中では下の「貯め方を変える」のボタンが受け持つ
 *
 * @param lifetime 同じカードの生涯の上限の知らせ。あれば年の上限と 1 文にまとめる
 */
function nisaSentence(
  notice: NisaNotice,
  lifetime: NisaNotice | undefined,
  names: ReadonlyMap<BandOwner, string> | undefined,
): string {
  const parts = lifetime === undefined ? [notice] : [notice, lifetime]
  const name = names?.get(notice.goalId)
  const end = parts.at(-1)?.limit === 'lifetime' ? 'になります' : 'です'
  return [
    name === undefined ? '' : `${name}：`,
    nisaSubject(notice),
    `${parts.map(capPhrase).join('、')}までですが、${parts.map(amountPhrase).join('、')}${end}`,
    names === undefined ? '' : '。貯め方は「計画」で変えられます',
  ].join('')
}

/**
 * 知らせを一文ずつにする。同じカード・同じ口座の NISA の年の上限と生涯の上限は、前置きをくり返さず 1 文にまとめる
 *
 * @param names 目標カードの id → 名前（`ownerNames`）。無ければカードの名前を添えない（カードの中に出すとき）
 */
export function noticeLines(
  notices: readonly Notice[],
  names?: ReadonlyMap<BandOwner, string>,
): string[] {
  const lines: string[] = []
  const merged = new Set<Notice>()
  for (const notice of notices) {
    if (merged.has(notice)) continue
    if (notice.kind === 'nisaLimit' && notice.limit === 'annual') {
      const lifetime = notices.find(
        (other): other is NisaNotice =>
          other.kind === 'nisaLimit' &&
          other.limit === 'lifetime' &&
          other.goalId === notice.goalId &&
          other.owner === notice.owner &&
          other.account === notice.account &&
          other.holders === notice.holders &&
          !merged.has(other),
      )
      if (lifetime !== undefined) {
        merged.add(lifetime)
        lines.push(nisaSentence(notice, lifetime, names))
        continue
      }
    }
    lines.push(noticeText(notice, names))
  }
  return lines
}

/**
 * 知らせ 1 つを一文にする
 *
 * @param names 目標カードの id → 名前（`ownerNames`）。カードの名前を添える知らせが使う。無ければ名前を省く
 */
export function noticeText(notice: Notice, names?: ReadonlyMap<BandOwner, string>): string {
  const nameOf = (goalId: string): string => {
    const name = names?.get(goalId)
    return name === undefined ? '' : `${name}：`
  }
  switch (notice.kind) {
    case 'municipalityApproximated':
      return 'お住まいの市区町村の国民健康保険の料率が未登録のため、別の市区町村の料率で概算しています'
    case 'unsolvableStep':
      return `${notice.fromYear}〜${notice.toYear}年は、年収をいくら上げても足りません`
    case 'noWorker':
      return chooseWorkStart(notice.adults).sentence
    case 'beyondRetirement':
      return `${nameOf(notice.goalId)}${notice.lastYear}年までの計算のため、${notice.partly ? 'その後の分は' : 'この目標は'}含まれていません`
    case 'onceGoalPast':
      return `「${notice.name}」の使う時期が過ぎています`
    case 'onceGoalThisMonth':
      return `「${notice.name}」は今月使うため、計算に含めていません`
    case 'onceGoalSoon':
      return `「${notice.name}」まであと${notice.monthsLeft}か月です。すでに貯めた額を入れるか、時期を遅らせると、必要な年収が下がります`
    case 'negativeNeed':
      return `${notice.years.join('・')}年は、収入が支出を上回ります`
    case 'homeSavingSoon':
      return `家を買うまであと${notice.monthsLeft}か月です。すでに貯めた額を入れるか、買う年を遅らせると、必要な年収が下がります`
    case 'carSavingSoon':
      return `車を買うまであと${notice.monthsLeft}か月です。すでに貯めた額を入れるか、買う年を遅らせると、必要な年収が下がります`
    case 'homeLoanHeavy':
      return notice.ratio === null
        ? `家を買うときの見込み年収が 0 円のため、借りられない可能性があります`
        : `借入額が年収の${notice.ratio.toFixed(1)}倍で、目安の${notice.limit}倍を超えています。借りられない可能性があります`
    case 'nisaLimit':
      return nisaSentence(notice, undefined, names)
    case 'allowanceCovers':
      return `${nameOf(notice.goalId)}児童手当${notice.withSaved ? 'とすでに貯めた額' : ''}だけで足ります`
    case 'fundSavingSoon':
      // 大学は使う月が子の年齢で決まるので、時期をずらす話はしない
      return `${nameOf(notice.goalId)}使う時期まであと${notice.monthsLeft}か月です。すでに貯めた額を入れる${notice.fund === 'retirement' ? 'か、使い始める年を遅らせる' : ''}と、必要な年収が下がります`
    case 'fundDeadlinePast':
      return `${nameOf(notice.goalId)}使う時期が過ぎているため、計算に含めていません`
  }
}
