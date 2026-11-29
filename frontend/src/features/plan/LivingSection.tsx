/**
 * 「計画」の暮らしの区分（SPEC §4.2。T21）：生活費・家賃・市区町村。
 * 畳み「計算に使う割合（変えなくても大丈夫）」に NISA で毎年増える割合・物価が毎年上がる割合・住宅ローンの金利。
 * 欄ごとに、何に使う数字かを下に添える（住宅ローンは既定の出どころも。T31）。
 */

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

  return (
    <>
      <div className="plan__block">
        <MoneyField
          label="生活費"
          perMonth
          {...fieldState(editor, 'living.monthlyLivingCost')}
          value={plan.living.monthlyLivingCost}
          onChange={(monthlyLivingCost) =>
            editor.set('living.monthlyLivingCost', {
              ...plan,
              living: { ...plan.living, monthlyLivingCost },
            })
          }
        />
        <MoneyField
          label="家賃"
          perMonth
          {...fieldState(editor, 'living.monthlyRent')}
          value={plan.living.monthlyRent}
          onChange={(monthlyRent) =>
            editor.set('living.monthlyRent', { ...plan, living: { ...plan.living, monthlyRent } })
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
      <Fold summary="計算に使う割合（変えなくても大丈夫）" forceOpen={foldHasIssue}>
        <RateField
          label="NISA で毎年増える割合"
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
          label="物価が毎年上がる割合"
          unit="%"
          note="0% なら、値段は今のままで数えます"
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
          note={`家の目標のローンで使います。既定：${mortgageRateLabel}（${formatPercent(appDefaults.assumptions.mortgageRate.value)}）`}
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
