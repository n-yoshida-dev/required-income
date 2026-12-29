/**
 * 「計画」の収入の区分（SPEC §4.2。T21）：大人ごとに 働き方・年収（自営業は所得）・副業の所得。
 * 畳み「詳細入力」に 昇給率（年）・見込み（「この年からこの年収」）・退職の年齢（T31）。
 *
 * 大人の小見出しは「本人」「パートナー」。ここには「外す」を置かない（外すのは家族の区分だけ）。
 * 働いていない大人には、年収・上がり方・見込みの欄を出さない（入れても使われないため。値は残す）。
 */

import type { Adult, LifePlan, OutlookStep, WorkStyle } from '../../domain/plan/types'
import { adultName } from '../shared/adultNames'
import { ChoiceField, IntegerField, MoneyField, RateField } from '../shared/fields/Fields'
import { Fold } from './Fold'
import { INPUT_LIMITS } from './inputLimits'
import { fieldState, type PlanEditor } from './planEditor'
import { MORE_INPUTS_LABEL } from './sectionWords'
import { touchedKey } from './touched'

/** 働き方の選択肢 */
const WORK_STYLES: readonly { value: WorkStyle; label: string }[] = [
  { value: 'employee', label: '会社員' },
  { value: 'selfEmployed', label: '自営業' },
  { value: 'notWorking', label: '働いていない' },
]

/** 項目名の横の「i」で出す補足（SPEC §2 の値の意味） */
const INCOME_INFO = {
  employee: '税金や社会保険料が引かれる前の金額です。賞与も含めます。',
  selfEmployed: '売上から経費を引いた、税金や社会保険料が引かれる前の金額です。',
  side: '副業の売上から経費を引いた、1か月あたりの金額です。',
} as const

/** 畳みの中に置く大人の項目（誤りがあれば畳みを開く） */
const FOLDED_KEYS: readonly (keyof Adult)[] = ['raiseRate', 'outlookSteps', 'retirementAge']

type Props = { editor: PlanEditor }

/** 収入の区分の中身 */
export function IncomeSection({ editor }: Props) {
  const { plan } = editor

  /** 大人 1 人を差し替えた計画 */
  const withAdult = (next: Adult): LifePlan => ({
    ...plan,
    adults: plan.adults.map((adult) => (adult.id === next.id ? next : adult)),
  })

  return (
    <>
      {plan.adults.map((adult, index) => (
        <AdultIncome
          key={adult.id}
          title={adultName(index)}
          adult={adult}
          editor={editor}
          onChange={(key, next) => editor.set(touchedKey('adults', adult.id, key), withAdult(next))}
          onRestore={(key, next) =>
            editor.restore(touchedKey('adults', adult.id, key), withAdult(next))
          }
        />
      ))}
    </>
  )
}

/** 大人 1 人の収入の欄 */
function AdultIncome({
  title,
  adult,
  editor,
  onChange,
  onRestore,
}: {
  title: string
  adult: Adult
  editor: PlanEditor
  /** 項目 1 つを直した大人を渡す */
  onChange: (key: keyof Adult, next: Adult) => void
  /** 項目 1 つを既定値に戻した大人を渡す（直した印も外れる） */
  onRestore: (key: keyof Adult, next: Adult) => void
}) {
  const state = (key: keyof Adult) => fieldState(editor, touchedKey('adults', adult.id, key))
  const working = adult.workStyle !== 'notWorking'
  const foldHasIssue = FOLDED_KEYS.some((key) =>
    editor.issues.has(touchedKey('adults', adult.id, key)),
  )

  return (
    <div className="plan__block plan__block--person">
      <h2 className="plan__subhead">{title}</h2>
      <ChoiceField
        label="働き方"
        touched={state('workStyle').touched}
        value={adult.workStyle}
        options={WORK_STYLES}
        onChange={(workStyle) => onChange('workStyle', { ...adult, workStyle })}
      />
      {working ? (
        <MoneyField
          label={adult.workStyle === 'selfEmployed' ? '所得（年）' : '年収（額面）'}
          info={
            adult.workStyle === 'selfEmployed' ? INCOME_INFO.selfEmployed : INCOME_INFO.employee
          }
          {...state('annualIncome')}
          value={adult.annualIncome}
          onChange={(annualIncome) => onChange('annualIncome', { ...adult, annualIncome })}
          onRestore={(annualIncome) => onRestore('annualIncome', { ...adult, annualIncome })}
        />
      ) : null}
      {/* 副業はたたまずに出す（本人の指摘：隠すほどの欄ではない。2026-11-29） */}
      <MoneyField
        label="副業の所得"
        perMonth
        info={INCOME_INFO.side}
        {...state('sideMonthlyProfit')}
        value={adult.sideMonthlyProfit}
        onChange={(sideMonthlyProfit) =>
          onChange('sideMonthlyProfit', { ...adult, sideMonthlyProfit })
        }
      />
      <Fold summary={MORE_INPUTS_LABEL} forceOpen={foldHasIssue}>
        {working ? (
          <RateField
            label="昇給率（年）"
            {...state('raiseRate')}
            unit="%"
            value={adult.raiseRate}
            onChange={(raiseRate) => onChange('raiseRate', { ...adult, raiseRate })}
          />
        ) : null}
        <IntegerField
          label="退職年齢"
          {...state('retirementAge')}
          unit="歳"
          value={adult.retirementAge}
          min={INPUT_LIMITS.retirementAge.min}
          max={INPUT_LIMITS.retirementAge.max}
          onChange={(retirementAge) => onChange('retirementAge', { ...adult, retirementAge })}
        />
        {/* 行が増えるのは畳みの最後だけにする（足しても、上の欄が動かない） */}
        {working ? (
          <OutlookSteps
            adult={adult}
            editor={editor}
            onChange={(outlookSteps) => onChange('outlookSteps', { ...adult, outlookSteps })}
          />
        ) : null}
      </Fold>
    </div>
  )
}

/**
 * 見込みの「この年からこの年収」の行。足す・外す。
 * 行の印は全体で 1 つ（`adults.<id>.outlookSteps`）。問題（同じ年が 2 つ）も全体に出す
 */
function OutlookSteps({
  adult,
  editor,
  onChange,
}: {
  adult: Adult
  editor: PlanEditor
  onChange: (steps: OutlookStep[]) => void
}) {
  const base = editor.plan.baseYearMonth
  const { touched, issue } = fieldState(editor, touchedKey('adults', adult.id, 'outlookSteps'))
  const replace = (index: number, step: OutlookStep) =>
    onChange(adult.outlookSteps.map((other, i) => (i === index ? step : other)))
  const last = adult.outlookSteps[adult.outlookSteps.length - 1]

  return (
    <div className="plan__outlook">
      {adult.outlookSteps.map((step, index) => (
        // 今年以前の年を入れた段は計算に使われない（今の年収は年収の欄が持つ）。消さずに薄く出す
        <div
          key={index}
          className={step.year <= base.year ? 'plan__change is-past' : 'plan__change'}
          role="group"
          aria-label={`年収が変わる予定の ${index + 1} つ目`}
        >
          <IntegerField
            label="変わる年"
            touched={touched}
            unit="年"
            value={step.year}
            min={base.year - INPUT_LIMITS.planYear.yearsBefore}
            max={base.year + INPUT_LIMITS.planYear.yearsAfter}
            onChange={(year) => replace(index, { ...step, year })}
          />
          <MoneyField
            label="変更後の年収"
            touched={touched}
            value={step.annualIncome}
            onChange={(annualIncome) => replace(index, { ...step, annualIncome })}
          />
          {step.year <= base.year ? <span className="plan__past">計算に使わない</span> : null}
          <button
            type="button"
            className="plan__remove"
            aria-label={`${step.year}年からの見込みを外す`}
            onClick={() => onChange(adult.outlookSteps.filter((_, i) => i !== index))}
          >
            外す
          </button>
        </div>
      ))}
      {issue === null ? null : (
        <p className="field__error" role="alert">
          {issue}
        </p>
      )}
      <button
        type="button"
        className="plan__add"
        onClick={() =>
          onChange([
            ...adult.outlookSteps,
            // 最後の段の翌年（無い・過ぎていれば来年）から、今の年収のまま。本人が年と年収を直す
            {
              year: Math.max(last?.year ?? base.year, base.year) + 1,
              annualIncome: last?.annualIncome ?? adult.annualIncome,
            },
          ])
        }
      >
        年収が変わる予定を追加
      </button>
    </div>
  )
}
