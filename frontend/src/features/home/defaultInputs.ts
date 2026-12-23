/**
 * 結果をいちばん動かす入力のうち、仮の数字（既定値）のままの物（T47・D56。SPEC §4.1「仮の答え」）。
 *
 * 年収・生活費・家賃のどれかが仮のままなら、「結果」は結果を「仮の答え」として見せ、ここの並びを直す所として出す。
 * 家族・市区町村・計算の前提・目標の中身は数えない（仮のままでも、答えの大きさをあまり動かさないか、自分で足した物のため）。
 * 仮かどうかは直した欄の印（`touched`）で決める。同じ額を打ち直しても印が付くので、仮の数字がたまたま合っている人も消せる。
 */

import type { LifePlan } from '../../domain/plan/types'
import { touchedKey, isTouched } from '../plan/touched'
import { adultName } from '../shared/adultNames'
import { formatMan } from '../shared/format'

/** 仮の数字のままの入力 1 つ */
export type DefaultInput = {
  key: string
  /** 行の名前（「年収」「パートナーの年収」） */
  label: string
  /** 今入っている仮の数字（「900万円」「月 26万円」） */
  amount: string
  /** 直す所（router の path） */
  to: string
}

/**
 * 仮の数字のままの入力を、直す順（年収 → 生活費 → 家賃）に並べる。見本の世帯（はじめから見本と断っている）は空
 *
 * 働いている大人がみな仮のままなら「年収」の 1 行にまとめる（結果の文の「今の年収」と同じ合計）。片方だけなら、誰の年収かを言う
 */
export function defaultInputs(
  origin: 'sample' | 'saved',
  plan: Pick<LifePlan, 'adults' | 'living'>,
  touched: readonly string[],
): DefaultInput[] {
  if (origin === 'sample') return []
  const workers = plan.adults
    .map((adult, index) => ({ adult, name: adultName(index) }))
    .filter(({ adult }) => adult.workStyle !== 'notWorking')
  const untouched = workers.filter(
    ({ adult }) => !isTouched(touched, touchedKey('adults', adult.id, 'annualIncome')),
  )
  const incomes: DefaultInput[] =
    untouched.length === workers.length && workers.length > 0
      ? [
          {
            key: 'income',
            label: '年収',
            amount: formatMan(untouched.reduce((sum, { adult }) => sum + adult.annualIncome, 0)),
            to: '/plan/income',
          },
        ]
      : untouched.map(({ adult, name }) => ({
          key: adult.id,
          label: `${name}の年収`,
          amount: formatMan(adult.annualIncome),
          to: '/plan/income',
        }))
  const living = (
    [
      ['monthlyLivingCost', '生活費'],
      ['monthlyRent', '家賃'],
    ] as const
  )
    .filter(([field]) => !isTouched(touched, touchedKey('living', field)))
    .map(([field, label]) => ({
      key: field,
      label,
      amount: `月 ${formatMan(plan.living[field], { digits: 1 })}`,
      to: '/plan/living',
    }))
  return [...incomes, ...living]
}
