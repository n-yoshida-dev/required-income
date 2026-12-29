/**
 * 「計画」の暮らしの区分（SPEC §4.2。T21）：生活費・家賃・市区町村。
 * 畳み「計算の前提（変えなくても大丈夫）」に NISA の利回り（年）・物価上昇率（年）・住宅ローンの金利。
 * 欄ごとに、何に使う数字かを下に添える（住宅ローンは既定の出どころも。T31）。
 */

import type { LifePlan } from '../../domain/plan/types'
import { appDefaults, mortgageRateLabel } from '../../data/appData'
import { MoneyField, MunicipalityField, RateField } from '../shared/fields/Fields'
import { formatPercent } from '../shared/format'
import { Fold } from './Fold'
import { fieldState, type PlanEditor } from './planEditor'

/** 前提の欄の印の頭（誤りがあれば畳みを開く） */
const ASSUMPTIONS_PREFIX = 'assumptions.'

type Props = { editor: PlanEditor }

/** 暮らしの区分の中身 */
export function LivingSection({ editor }: Props) {
  const { plan } = editor
  const foldHasIssue = [...editor.issues.keys()].some((key) => key.startsWith(ASSUMPTIONS_PREFIX))

  /** 暮らしの金額を直した計画 */
  const withLiving = (living: Partial<LifePlan['living']>): LifePlan => ({
    ...plan,
    living: { ...plan.living, ...living },
  })

  return (
    <>
      <div className="plan__block">
        <MoneyField
          label="生活費"
          perMonth
          info="家賃・保育料・教育費は含めません。"
          {...fieldState(editor, 'living.monthlyLivingCost')}
          value={plan.living.monthlyLivingCost}
          onChange={(monthlyLivingCost) =>
            editor.set('living.monthlyLivingCost', withLiving({ monthlyLivingCost }))
          }
          onRestore={(monthlyLivingCost) =>
            editor.restore('living.monthlyLivingCost', withLiving({ monthlyLivingCost }))
          }
        />
        <MoneyField
          label="家賃"
          perMonth
          {...fieldState(editor, 'living.monthlyRent')}
          value={plan.living.monthlyRent}
          onChange={(monthlyRent) => editor.set('living.monthlyRent', withLiving({ monthlyRent }))}
          onRestore={(monthlyRent) =>
            editor.restore('living.monthlyRent', withLiving({ monthlyRent }))
          }
        />
        <MunicipalityField
          label="市区町村"
          {...fieldState(editor, 'municipality')}
          value={plan.municipality}
          onChange={(code) => editor.set('municipality', { ...plan, municipality: code })}
        />
      </div>

      {/* 本人の指摘：「前提を確かめる」では、何の前提か・自分が調べるのかが分からない（2026-11-29）。変えなくてよい物だと名前で伝え、欄ごとに何に使うかを添える */}
      <Fold summary="計算の前提（変えなくても大丈夫）" forceOpen={foldHasIssue}>
        <RateField
          label="NISA の利回り（年）"
          unit="%"
          note="大学資金・老後資金の NISA で使います"
          {...fieldState(editor, 'assumptions.investmentReturnRate')}
          value={plan.assumptions.investmentReturnRate}
          onChange={(investmentReturnRate) =>
            editor.set('assumptions.investmentReturnRate', {
              ...plan,
              assumptions: { ...plan.assumptions, investmentReturnRate },
            })
          }
        />
        <RateField
          label="物価上昇率（年）"
          unit="%"
          note="0% にすると、今の物価のまま計算します"
          {...fieldState(editor, 'assumptions.inflationRate')}
          value={plan.assumptions.inflationRate}
          onChange={(inflationRate) =>
            editor.set('assumptions.inflationRate', {
              ...plan,
              assumptions: { ...plan.assumptions, inflationRate },
            })
          }
        />
        {/* 既定値は毎月変わる値なので、どの月の何の金利かを欄の下に出す */}
        <RateField
          label="住宅ローンの金利"
          unit="%"
          note={`家の目標のローンで使います。仮の値：${mortgageRateLabel}（${formatPercent(appDefaults.assumptions.mortgageRate.value)}）`}
          {...fieldState(editor, 'assumptions.mortgageRate')}
          value={plan.assumptions.mortgageRate}
          onChange={(mortgageRate) =>
            editor.set('assumptions.mortgageRate', {
              ...plan,
              assumptions: { ...plan.assumptions, mortgageRate },
            })
          }
        />
      </Fold>
    </>
  )
}
