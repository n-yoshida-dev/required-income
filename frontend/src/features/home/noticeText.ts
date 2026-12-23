/**
 * 知らせ（`Evaluation.notices`。SPEC §3.9）を、画面に出す一文に直す。計算は止めずに見せる物なので短く書く。
 * 何かを勧める形にしない（D31。どの口座・どの枠・どの商品がよいかは言わない）。
 */

import type { BandOwner, Notice } from '../../domain/plan/types'
import { formatMan } from '../shared/format'
import { chooseWorkStart } from './homeStart'

type NisaNotice = Extract<Notice, { kind: 'nisaLimit' }>

/**
 * NISA の呼び方。カードの「置き場」の選択肢と同じ「NISA」から始め、誰の名義かを括弧で添える
 * （子の名義は未成年者のつみたて投資枠と 18 歳からの枠のどちらも「NISA（子の名義）」。正式な名前は SPEC にだけ書く）
 */
function nisaName(notice: NisaNotice): string {
  if (notice.owner === 'child') return 'NISA（子の名義）'
  return notice.holders > 1 ? `NISA（${notice.holders}人分）` : 'NISA'
}

/** 年の上限を超える一句（「2027年の積立 2,498万円が、年の上限 720万円」） */
function annualPhrase(notice: NisaNotice): string {
  return `${notice.year}年の積立 ${formatMan(notice.amount)}が、年の上限 ${formatMan(notice.cap)}`
}

/** 生涯の上限を超える一句（「2028年に元本が 5,412万円になり、生涯の上限 3,600万円」） */
function lifetimePhrase(notice: NisaNotice): string {
  return `${notice.year}年に元本が ${formatMan(notice.amount)}になり、生涯の上限 ${formatMan(notice.cap)}`
}

/**
 * 知らせを一文ずつにする。同じカード・同じ名義の NISA の年の上限と生涯の上限は、前置きをくり返さず 1 文にまとめる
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
          nisaName(other) === nisaName(notice) &&
          !merged.has(other),
      )
      if (lifetime !== undefined) {
        merged.add(lifetime)
        const name = names?.get(notice.goalId)
        lines.push(
          `${name === undefined ? '' : `${name}：`}${nisaName(notice)}：${annualPhrase(notice)}を、${lifetimePhrase(lifetime)}を超えます`,
        )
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
      return `${nameOf(notice.goalId)}${nisaName(notice)}：${notice.limit === 'annual' ? annualPhrase(notice) : lifetimePhrase(notice)}を超えます`
    case 'allowanceCovers':
      return `${nameOf(notice.goalId)}児童手当${notice.withSaved ? 'とすでに貯めた額' : ''}だけで足ります`
    case 'fundSavingSoon':
      // 大学は使う月が子の年齢で決まるので、時期をずらす話はしない
      return `${nameOf(notice.goalId)}使う時期まであと${notice.monthsLeft}か月です。すでに貯めた額を入れる${notice.fund === 'retirement' ? 'か、使い始める年を遅らせる' : ''}と、必要な年収が下がります`
    case 'fundDeadlinePast':
      return `${nameOf(notice.goalId)}使う時期が過ぎているため、計算に含めていません`
  }
}
