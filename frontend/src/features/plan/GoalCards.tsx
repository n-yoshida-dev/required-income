/**
 * 「計画」の目標カード（SPEC §4.2）。自由入力（T6）・家（T7）・車（T8）・子どもの費用（T9）・大学資金と老後資金（T10）のカード。
 *
 * - 閉じたまま「毎月いくら」が読める。開くと入力とそのカードの帯（`expandGoal` の帯をそのまま並べる。児童手当を回す帯は除く）
 * - 上から、自分で足した目標のカード → 足せる物の行（`addGoals.ts`）→ 子どもの費用のカード（子ごとに付く物で、足した物ではないため下）
 * - 足す：行を押すと、その 1 つだけを聞く画面（`AddGoalForm.tsx`）へ移る。足したカードは閉じて入る（T46・D55）
 * - 欄：先に決める 3〜4 個（一度きりは 5 個）を出し、残りは「詳細入力」の畳みに入れる（足す画面と同じ `GoalInputs`）。「すでに貯めた額」は畳みに入れない（D61）
 * - 消す：2 回押す（1 回目で「本当に削除」に変わる）。誤って押しても消えないように
 * - 家のカードは、開くと借入額の目安（借入額 ÷ 買う年の見込みの世帯年収。SPEC §3.7）も出す
 * - 大学資金・老後資金のカードは、開くと使う月の到達額とその内訳（児童手当・家計からの積立・すでに貯めた額）を出す
 * - 閉じた見出しの 2 行目に重さ（「外すと、必要な年収が 61万円下がる」。オフのカードは「入れると」。基準の「全部かなえるのに必要な年収（家族の合計） 998万円 ピークの 2032〜2034年」は並びの上に 1 回だけ（D63）。SPEC §3.8・§4.2・T11）。
 *   計算は `useGoalImpacts` が後から出す。数字は呼び出し側から受け取るだけ
 */

import type { ReactNode } from 'react'
import { appDefaults, masterTables } from '../../data/appData'
import { FIRST_GRADE } from '../../domain/expense/education'
import { carAlreadyOwned } from '../../domain/plan/bands/car'
import { CRAM_GRADE_RANGE, withoutChildOrder } from '../../domain/plan/bands/childCost'
import {
  homeAlreadyBought,
  homeLoanPrincipal,
  homePurchaseMonth,
  homeUpfrontCost,
} from '../../domain/plan/bands/home'
import {
  changeCarPayment,
  changeCarReplacement,
  changeCustomVariant,
  cramSchoolTemplate,
  customVariantOf,
  changeUniversityCourse,
  UNIVERSITY_COURSES,
  universityCourseTarget,
} from '../../domain/plan/defaults'
import { homeLoanCheck } from '../../domain/plan/homeLoan'
import { noWorkerIn } from '../../domain/plan/stepReading'
import type {
  Band,
  CarGoal,
  CarPayment,
  ChildCostGoal,
  CramSchool,
  CustomGoal,
  CustomVariant,
  Goal,
  GoalImpact,
  HomeGoal,
  LifePlan,
  Notice,
  PeakGross,
  RetirementGoal,
  SchoolType,
  SchoolTypes,
  UniversityCourse,
  UniversityGoal,
} from '../../domain/plan/types'
import { addMonths } from '../../domain/plan/yearMonth'
import { noticeLines } from '../home/noticeText'
import { ConfirmButton } from '../shared/ConfirmButton'
import {
  ChoiceField,
  IntegerField,
  MoneyField,
  TextField,
  YearMonthField,
} from '../shared/fields/Fields'
import { formatEndExclusive, formatMan, formatYearMonth, manNumber } from '../shared/format'
import { goalName } from '../shared/goalNames'
import { addChoices, type AddChoice } from './addGoals'
import { Fold } from './Fold'
import { FUND_DIGITS, fundRows } from './fundRows'
import { cardMonthly, cardShortSaving, goalBands, goalFund, shortSaving } from './goalCard'
import { impactForCard, impactText, peakText, type ComputedImpacts } from './impactText'
import { INPUT_LIMITS } from './inputLimits'
import { purchaseYearNote } from './purchaseYearNote'
import { fieldState, type GoalInputEditor, type PlanEditor } from './planEditor'
import { cramRowIssueKey, hasFieldIssue } from './planIssues'
import { MORE_INPUTS_LABEL } from './sectionWords'
import { touchedKey } from './touched'

/** 自由入力のカードの型の選択肢 */
const VARIANTS: readonly { value: CustomVariant; label: string }[] = [
  { value: 'monthlyExpense', label: '毎月の支出' },
  { value: 'monthlyIncome', label: '毎月の収入' },
  { value: 'onceExpense', label: '一度きり' },
]

/** 毎月の収入の月額の補足。計算はこの額に税金を掛けず、要る手取りからそのまま引く（SPEC §2.1。T44） */
const INCOME_AMOUNT_NOTE = '税金を引いたあとの手取りの額'

/** 家のカードの「借入額」に添える断り（SPEC §3.7。T44） */
const MORTGAGE_DEDUCTION_NOTE = '住宅ローン控除は計算に含めていません'

/** 毎月 ⇄ 一度きりの切り替えで雛形に戻る欄（金額の意味と時期の持ち方が変わる） */
const SHAPE_FIELDS = ['amount', 'from', 'to', 'at', 'saved'] as const

/** カードに出す知らせ（そのカードに関わる物） */
const CARD_NOTICE_KINDS: readonly Notice['kind'][] = [
  'onceGoalPast',
  'onceGoalThisMonth',
  'onceGoalSoon',
  'homeSavingSoon',
  'homeLoanHeavy',
  'carSavingSoon',
  'nisaLimit',
  'allowanceCovers',
  'fundSavingSoon',
  'fundDeadlinePast',
  'beyondRetirement',
]

/** 大学資金の児童手当の選択肢 */
const ALLOWANCE_CHOICES: readonly { value: 'allocate' | 'keep'; label: string }[] = [
  { value: 'allocate', label: '使う' },
  { value: 'keep', label: '使わない' },
]

/** 大学資金の進路の名前（D37） */
const UNIVERSITY_COURSE_NAMES: Readonly<Record<UniversityCourse, string>> = {
  privateScience: '私立理系',
  privateHumanities: '私立文系',
  nationalPublic: '国立',
}

/**
 * 大学資金の進路の選択肢。名前の横に、選ぶと入る目標額（4 年ぶん）を添える（説明の文で読ませず、額で読ませる）。
 * 額は `university-cost.json` から組み立てる（`universityCourseTarget`）
 */
const UNIVERSITY_COURSE_OPTIONS: readonly { value: UniversityCourse; label: ReactNode }[] =
  UNIVERSITY_COURSES.map((course) => ({
    value: course,
    label: (
      <>
        <span className="choice__name">{UNIVERSITY_COURSE_NAMES[course]}</span>
        <span className="choice__amount">
          <span className="num">
            {manNumber(universityCourseTarget(appDefaults, masterTables.universityCost, course))}
          </span>
          <span className="field__unit">万円</span>
        </span>
      </>
    ),
  }))

/** 大学資金の置き場の選択肢 */
const UNIVERSITY_VEHICLES: readonly { value: UniversityGoal['vehicle']; label: string }[] = [
  { value: 'childNisa', label: 'NISA' },
  { value: 'deposit', label: '預金' },
]

/** 「貯め方」の欄の目印（知らせのボタンから開くときに探す） */
const VEHICLE_CLASS = 'card__vehicle'

/** 老後資金の置き場の選択肢 */
const RETIREMENT_VEHICLES: readonly { value: RetirementGoal['vehicle']; label: string }[] = [
  { value: 'nisa', label: 'NISA' },
  { value: 'deposit', label: '預金' },
]

/** 子どもの費用のカードの進路（小・中・高） */
const SCHOOL_STAGES: readonly { key: keyof SchoolTypes; label: string }[] = [
  { key: 'elementary', label: '小学校' },
  { key: 'juniorHigh', label: '中学校' },
  { key: 'highSchool', label: '高校' },
]

/** 公立・私立の選択肢 */
const SCHOOL_TYPE_OPTIONS: readonly { value: SchoolType; label: string }[] = [
  { value: 'public', label: '公立' },
  { value: 'private', label: '私立' },
]

/** 塾の学年の選択肢（小 1 = 1 〜 高 3 = 12）。値は select に載せるため文字列 */
const GRADE_OPTIONS: readonly { value: string; label: string }[] = Array.from(
  { length: CRAM_GRADE_RANGE.max - CRAM_GRADE_RANGE.min + 1 },
  (_, i) => {
    const grade = CRAM_GRADE_RANGE.min + i
    return { value: String(grade), label: gradeLabel(grade) }
  },
)

/** 学年の数（小 1 = 1、中 1 = 7、高 1 = 10）を「中2」のような呼び方にする */
function gradeLabel(grade: number): string {
  if (grade >= FIRST_GRADE.highSchool) return `高${grade - FIRST_GRADE.highSchool + 1}`
  if (grade >= FIRST_GRADE.juniorHigh) return `中${grade - FIRST_GRADE.juniorHigh + 1}`
  return `小${grade - FIRST_GRADE.elementary + 1}`
}

/** 習い事の選択肢。平均は統計の平均（null） */
const LESSON_CHOICES: readonly { value: 'average' | 'amount'; label: string }[] = [
  { value: 'average', label: '平均' },
  { value: 'amount', label: '金額を入力' },
]

/** 保育園の選択肢。通わないなら null */
const CHILDCARE_CHOICES: readonly { value: 'none' | 'attend'; label: string }[] = [
  { value: 'none', label: '通わない' },
  { value: 'attend', label: '通う' },
]

/** 車の払い方の選択肢 */
const CAR_PAYMENTS: readonly { value: CarPayment['type']; label: string }[] = [
  { value: 'cash', label: '現金' },
  { value: 'loan', label: 'ローン' },
]

/** 車の買い替えの選択肢 */
const CAR_REPLACEMENTS: readonly { value: 'replace' | 'keep'; label: string }[] = [
  { value: 'replace', label: '買い替える' },
  { value: 'keep', label: '買い替えない' },
]

/** 並びの上の「必要な年収」に添えること。どれも `peak` と同じ計算の結果から作る */
export type PeakContext = {
  /** その段が続く年（「2032〜2034年」）。段が無ければ null */
  years: string | null
  /** 目標が全部この額に入っているか。計算から外した目標や、階段の終わりより後の目標があれば false */
  countsAll: boolean
  /** 年収・生活費・家賃のどれかが仮の数字のままか（`defaultInputs`） */
  tentative: boolean
}

type Props = {
  editor: PlanEditor
  /** 開いているカードの id */
  openIds: ReadonlySet<string>
  /** カードを開く・閉じる */
  onToggle: (goalId: string, open: boolean) => void
  /** 計算の知らせ（カードに関わる物だけをそのカードに出す） */
  notices: readonly Notice[]
  /** カードの重さと、その元にした計画（`useGoalImpacts`） */
  impacts: ComputedImpacts
  /** 最後に計算できた計画のいちばん高い段（並びの上に基準として 1 回だけ出す）。計算できていなければ null */
  peak: PeakGross | null
  /** その段の年と、額の断り */
  peakContext: PeakContext
  /** 足せる物の行を押した（その 1 つだけを聞く画面へ移る） */
  onAdd: (choice: AddChoice) => void
}

/** 目標カードのかたまり */
export function GoalCards({
  editor,
  openIds,
  onToggle,
  notices,
  impacts,
  peak,
  peakContext,
  onAdd,
}: Props) {
  // 働く大人がいない計画は、働き方を選ぶと出るので「届かない」と言わない（T43）
  const peakLabel = peak === null || noWorkerIn(notices) ? null : peakText(peak)
  const { plan } = editor

  const own = plan.goals.filter((goal) => goal.kind !== 'childCost')
  const childCosts = plan.goals.filter((goal) => goal.kind === 'childCost')

  /** カードの並び 1 つ */
  const cards = (id: string, heading: string, goals: readonly Goal[]) => (
    <section className="plan__section" aria-labelledby={id}>
      <h2 id={id}>{heading}</h2>
      <ul className="cards">
        {goals.map((goal) => (
          <li key={goal.id} id={`goal-${goal.id}`}>
            <GoalCard
              goal={goal}
              editor={editor}
              open={openIds.has(goal.id)}
              onToggle={(open) => onToggle(goal.id, open)}
              impact={impactForCard(impacts, goal)}
              notices={notices.filter(
                (notice) =>
                  CARD_NOTICE_KINDS.includes(notice.kind) &&
                  'goalId' in notice &&
                  notice.goalId === goal.id,
              )}
            />
          </li>
        ))}
      </ul>
    </section>
  )

  return (
    <>
      {/* カードの重さ（「外すと、必要な年収が ◯万円下がる」）の基準。どの並びの上にもあり、1 つの並びの額には読めない（D63）。
          「結果」と同じ計算の結果から同時に出るので、後から出て下を動かすことはない */}
      {peakLabel === null || plan.goals.length === 0 ? null : (
        <div className={peakContext.tentative ? 'plan__peak is-tentative' : 'plan__peak'}>
          {/* 入っていない目標があるあいだは「全部」と言わない。仮の数字のままなら「結果」「試算」と同じ「仮」の印（D56） */}
          <p className="plan__peak-label">
            {peakContext.tentative ? (
              <span className="tag">
                仮<span className="visually-hidden">の数字で計算しています</span>
              </span>
            ) : null}
            <span>
              {!peakContext.countsAll ? '' : own.length === 0 ? '今の暮らしに' : '全部かなえるのに'}
              必要な年収（家族の合計）
            </span>
          </p>
          <p className="plan__peak-line">
            <span className={peakLabel.solved ? 'plan__peak-value num' : 'plan__peak-value'}>
              {peakLabel.amount}
            </span>
            {peakContext.years === null ? null : (
              <span>
                {peakLabel.solved ? 'ピークの ' : ''}
                <span className="num">{peakContext.years}</span>
              </span>
            )}
          </p>
        </div>
      )}
      {own.length === 0 ? null : cards('plan-goals', '目標', own)}
      <section className="plan__section" aria-labelledby="plan-add">
        {/* 足した目標の並びと同じ名前（家・車）が並ぶので、1 つも無いあいだも「足す物」だと見出しで言う */}
        <h2 id="plan-add">目標を追加</h2>
        <ul>
          {addChoices(plan).map((choice) => (
            <li key={choice.key}>
              <button type="button" className="plan__choice" onClick={() => onAdd(choice)}>
                <span>{choice.name}</span>
                <span className="plan__choice-go" aria-hidden="true">
                  ›
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>
      {childCosts.length === 0 ? null : cards('plan-child-costs', '子どもの費用', childCosts)}
    </>
  )
}

/** カード 1 枚。閉じた見出しに名前と毎月いくら、その下に重さ。開くと入力と帯 */
function GoalCard({
  goal,
  editor,
  open,
  onToggle,
  impact,
  notices,
}: {
  goal: Goal
  editor: PlanEditor
  open: boolean
  onToggle: (open: boolean) => void
  impact: GoalImpact | null
  notices: readonly Notice[]
}) {
  const { plan } = editor
  const bands = goalBands(plan, goal, appDefaults, masterTables)
  const base = plan.baseYearMonth
  const soonMonths = appDefaults.notices.onceSoonMonths.value
  const monthly = bands.ok ? cardMonthly(bands.bands, base) : null
  // 貯める期間が短い積立は、毎月払う額に読めないように、残りの月数と合計で出す（T59）
  const short = bands.ok ? cardShortSaving(goal, bands.bands, base, soonMonths) : null
  const nisaNotices = notices.filter((notice) => notice.kind === 'nisaLimit')
  const otherNotices = notices.filter((notice) => notice.kind !== 'nisaLimit')
  const name = goalName(goal, plan)
  // 重さは、計算の元にしたカードと中身が同じときだけ渡ってくる（`impactForCard`）
  const weight = impact === null ? null : impactText(impact)

  return (
    <details
      className={goal.enabled ? 'card' : 'card is-off'}
      open={open}
      onToggle={(event) => {
        // 開閉の状態を親と揃える（親から開いたとき＝カードを足したときも同じ値なら何もしない）
        if (event.currentTarget.open !== open) onToggle(event.currentTarget.open)
      }}
    >
      <summary className="card__summary">
        <span className="card__name">{name === '' ? '（名前なし）' : name}</span>
        <span className="card__monthly num">
          {short !== null
            ? `あと${short.months}か月で ${formatMan(short.total, { digits: 1 })}`
            : monthly === null
              ? '—'
              : `${monthly.income ? '収入 ' : ''}月 ${formatMan(monthly.monthly, { digits: 1 })}`}
        </span>
        {/* 2 行目はいつも置く。重さは後から出るので、出る前も空の 1 行で高さを取っておく（下の物を動かさない） */}
        <span className="card__sub">
          {goal.enabled ? null : <span className="card__off">オフ</span>}
          <span className="card__impact">
            {weight === null ? (
              ' '
            ) : (
              <>
                {weight.lead}
                {weight.amount === null ? null : (
                  <>
                    {' '}
                    <span className="card__impact-value num">{weight.amount}</span>
                  </>
                )}
                {weight.tail}
              </>
            )}
          </span>
        </span>
      </summary>

      <div className="card__body">
        <GoalInputs goal={goal} editor={editor} />

        {/* 上の欄（入れる物）と、下の並び（計算した物）の境目 */}
        <h3 className="card__result">計算の結果</h3>
        {bands.ok ? (
          <ul className="card__bands" aria-label={`${name}の内訳`}>
            {/* 児童手当を回す分（earmarked）は必要な年収に入らないので、帯の並びに入れず、下の到達額の中に置く */}
            {bands.bands
              .filter((band) => band.kind !== 'earmarked')
              .map((band, index) => {
                const saving = shortSaving(goal, band, base, soonMonths)
                return (
                  <li key={`${band.label}-${index}`}>
                    {/* 子ごとのカードの中では、帯の名前の「（◯人目）」を省く（カードの名前に出ている） */}
                    <span>
                      {goal.kind === 'childCost' || goal.kind === 'university'
                        ? withoutChildOrder(band.label)
                        : band.label}
                    </span>
                    <span className="num">
                      {saving === null
                        ? `${band.kind === 'income' ? '収入 ' : ''}月 ${formatMan(band.monthly, { digits: 1 })}`
                        : formatMan(saving.total, { digits: 1 })}
                    </span>
                    <span className="card__period">
                      {saving === null
                        ? `${formatYearMonth(band.from)}〜${formatEndExclusive(band.to)}`
                        : `${formatEndExclusive(band.to)}まで`}
                    </span>
                  </li>
                )
              })}
          </ul>
        ) : hasFieldIssue(editor.issues, goal.id) ? null : (
          // 欄の下に理由が出ている（学年が逆など）ときは、同じ誤りを帯の所に重ねて出さない
          <p className="field__error" role="alert">
            {bands.message}
          </p>
        )}

        {goal.kind === 'home' && bands.ok ? <HomeLoanFacts goal={goal} plan={plan} /> : null}
        {(goal.kind === 'university' || goal.kind === 'retirement') && bands.ok ? (
          <FundFacts goal={goal} plan={plan} bands={bands.bands} />
        ) : null}

        {otherNotices.length === 0 ? null : (
          <ul className="card__notices">
            {noticeLines(otherNotices).map((line, index) => (
              <li key={index}>{line}</li>
            ))}
          </ul>
        )}
        {/* NISA の上限の知らせは、変える欄を開くボタンをすぐ下に置くので、ほかの知らせの後にまとめる（T58） */}
        {nisaNotices.length === 0 ? null : (
          <div className="card__nisa">
            <ul className="card__notices">
              {noticeLines(nisaNotices).map((line, index) => (
                <li key={index}>{line}</li>
              ))}
            </ul>
            <button
              type="button"
              className="card__change"
              onClick={(event) => openVehicle(event.currentTarget)}
            >
              貯め方を変える
            </button>
          </div>
        )}

        <CardActions goal={goal} editor={editor} />
      </div>
    </details>
  )
}

/**
 * 押したボタンと同じカードの「貯め方」の欄を開いて、選んである所へフォーカスを移す。
 * 畳みの開閉は `Fold` が `toggle` で受ける（「次へ」が誤りの欄を開くときと同じ）
 */
function openVehicle(button: HTMLElement): void {
  const choice = button.closest('.card')?.querySelector<HTMLElement>(`.${VEHICLE_CLASS} :checked`)
  if (choice === null || choice === undefined) return
  const fold = choice.closest('details')
  if (fold !== null) fold.open = true
  choice.focus({ preventScroll: true })
  if (typeof choice.scrollIntoView === 'function') choice.scrollIntoView({ block: 'center' })
}

/** 種類ごとの欄。カードの中と、足す前に 1 つだけ聞く画面（`AddGoalForm.tsx`）で同じ物を使う */
export function GoalInputs({ goal, editor }: { goal: Goal; editor: GoalInputEditor }) {
  switch (goal.kind) {
    case 'custom':
      return <CustomGoalInputs goal={goal} editor={editor} />
    case 'home':
      return <HomeGoalInputs goal={goal} editor={editor} />
    case 'car':
      return <CarGoalInputs goal={goal} editor={editor} />
    case 'childCost':
      return <ChildCostGoalInputs goal={goal} editor={editor} />
    case 'university':
      return <UniversityGoalInputs goal={goal} editor={editor} />
    case 'retirement':
      return <RetirementGoalInputs goal={goal} editor={editor} />
  }
}

/** 先に決める欄に続けて置く、残りの欄の畳み。欄をまたぐ問題が出る欄は入れないので、自分からは開かない */
function MoreInputs({ children }: { children: ReactNode }) {
  return (
    <Fold summary={MORE_INPUTS_LABEL} forceOpen={false}>
      {children}
    </Fold>
  )
}

/** カードを差し替えた計画 */
function withGoal(plan: LifePlan, next: Goal): LifePlan {
  return { ...plan, goals: plan.goals.map((other) => (other.id === next.id ? next : other)) }
}

/** 自由入力のカードの入力（型・名前・金額・期間か使う月・すでに貯めた額） */
function CustomGoalInputs({ goal, editor }: { goal: CustomGoal; editor: GoalInputEditor }) {
  const { plan } = editor
  const base = plan.baseYearMonth
  const key = (field: string) => touchedKey('goals', goal.id, field)
  const state = (field: string) => fieldState(editor, key(field))
  const set = (field: string, next: CustomGoal) => editor.set(key(field), withGoal(plan, next))
  const years = {
    minYear: base.year - INPUT_LIMITS.planYear.yearsBefore,
    maxYear: base.year + INPUT_LIMITS.planYear.yearsAfter,
  }

  return (
    <div className="card__inputs">
      <ChoiceField
        label="種類"
        touched={state('variant').touched}
        value={customVariantOf(goal)}
        options={VARIANTS}
        onChange={(variant) => {
          const next = changeCustomVariant(goal, variant, appDefaults, plan.baseYearMonth)
          // 毎月 ⇄ 一度きりでは金額と時期が雛形に戻るので、その欄の印も外す（既定値のままに戻った欄として見せる）
          const reset =
            next.amountType === goal.amountType ? [] : SHAPE_FIELDS.map((field) => key(field))
          editor.set(key('variant'), withGoal(plan, next), reset)
        }}
      />
      <TextField
        label="名前"
        {...state('name')}
        value={goal.name}
        onChange={(name) => set('name', { ...goal, name })}
      />
      {goal.amountType === 'monthly' ? (
        <>
          <MoneyField
            label="月額"
            perMonth
            {...state('amount')}
            note={goal.direction === 'income' ? INCOME_AMOUNT_NOTE : null}
            value={goal.amount}
            onChange={(amount) => set('amount', { ...goal, amount })}
          />
          <YearMonthField
            label="から"
            {...state('from')}
            {...years}
            value={goal.from}
            onChange={(from) => set('from', { ...goal, from })}
          />
          {/* 帯は「この月の前まで」で持つが、画面では最後に掛かる月を入れてもらう */}
          <YearMonthField
            label="まで"
            {...state('to')}
            {...years}
            value={addMonths(goal.to, -1)}
            onChange={(last) => set('to', { ...goal, to: addMonths(last, 1) })}
          />
        </>
      ) : (
        <>
          <MoneyField
            label="金額"
            {...state('amount')}
            value={goal.amount}
            onChange={(amount) => set('amount', { ...goal, amount })}
          />
          <YearMonthField
            label="使う時期"
            {...state('at')}
            {...years}
            value={goal.at}
            onChange={(at) => set('at', { ...goal, at })}
          />
          <MoneyField
            label="すでに貯めた額"
            {...state('saved')}
            value={goal.saved}
            onChange={(saved) => set('saved', { ...goal, saved })}
          />
        </>
      )}
    </div>
  )
}

/** 家のカードの入力（買う年・価格・頭金・ローンの年数・毎月の維持費・すでに貯めた額。SPEC §2.1） */
function HomeGoalInputs({ goal, editor }: { goal: HomeGoal; editor: GoalInputEditor }) {
  const { plan } = editor
  const base = plan.baseYearMonth
  const key = (field: string) => touchedKey('goals', goal.id, field)
  const state = (field: string) => fieldState(editor, key(field))
  const set = (field: string, next: HomeGoal) => editor.set(key(field), withGoal(plan, next))
  // 端数を丸めない（丸めて減った額をそのまま入れると、足りない扱いになる）。下の「頭金＋諸費用」と同じ桁
  const upfront = formatMan(homeUpfrontCost(goal, appDefaults.home.closingCostRate.value), {
    digits: 4,
  })

  return (
    <div className="card__inputs">
      {/* 買う月は、先の年は 1 月、今年と過去の年は 12 月とみなす（SPEC §2.1）。月は聞かない */}
      <IntegerField
        label="買う年"
        unit="年"
        min={base.year - INPUT_LIMITS.planYear.yearsBefore}
        max={base.year + INPUT_LIMITS.planYear.yearsAfter}
        {...state('purchaseYear')}
        note={purchaseYearNote(goal.purchaseYear, base)}
        value={goal.purchaseYear}
        onChange={(purchaseYear) => set('purchaseYear', { ...goal, purchaseYear })}
      />
      <MoneyField
        label="価格"
        {...state('price')}
        value={goal.price}
        onChange={(price) => set('price', { ...goal, price })}
      />
      <MoneyField
        label="頭金"
        {...state('downPayment')}
        value={goal.downPayment}
        onChange={(downPayment) => set('downPayment', { ...goal, downPayment })}
      />
      {/* もう買った家は頭金を払い終えていて、計算に使わない（T44） */}
      {homeAlreadyBought(goal, base) ? null : (
        <MoneyField
          label="すでに貯めた額"
          {...state('saved')}
          note={`頭金と諸費用を合わせた${upfront}のうち、もう用意できている額です。`}
          value={goal.saved}
          onChange={(saved) => set('saved', { ...goal, saved })}
        />
      )}
      <MoreInputs>
        <IntegerField
          label="ローンの年数"
          unit="年"
          min={INPUT_LIMITS.loanYears.min}
          max={INPUT_LIMITS.loanYears.max}
          {...state('loanYears')}
          value={goal.loanYears}
          onChange={(loanYears) => set('loanYears', { ...goal, loanYears })}
        />
        <MoneyField
          label="毎月の維持費"
          perMonth
          {...state('monthlyUpkeep')}
          value={goal.monthlyUpkeep}
          onChange={(monthlyUpkeep) => set('monthlyUpkeep', { ...goal, monthlyUpkeep })}
        />
      </MoreInputs>
    </div>
  )
}

/**
 * 車のカードの入力（買う年・価格・払い方（ローンなら年数）・毎月の維持費・買い替え（するなら周期）・すでに貯めた額。SPEC §2.1）。
 * ローンの年数は払い方がローンのときだけ、周期は買い替えるときだけ、すでに貯めた額はこれから現金で買うときだけ出す（ほかのときは計算に使わない。T44）
 */
function CarGoalInputs({ goal, editor }: { goal: CarGoal; editor: GoalInputEditor }) {
  const { plan } = editor
  const base = plan.baseYearMonth
  const key = (field: string) => touchedKey('goals', goal.id, field)
  const state = (field: string) => fieldState(editor, key(field))
  const set = (field: string, next: CarGoal) => editor.set(key(field), withGoal(plan, next))
  const { payment, replaceEveryYears } = goal

  return (
    <div className="card__inputs">
      {/* 買う月は、先の年は 1 月、今年と過去の年は 12 月とみなす（SPEC §2.1）。月は聞かない */}
      <IntegerField
        label="買う年"
        unit="年"
        min={base.year - INPUT_LIMITS.planYear.yearsBefore}
        max={base.year + INPUT_LIMITS.planYear.yearsAfter}
        {...state('purchaseYear')}
        note={purchaseYearNote(goal.purchaseYear, base)}
        value={goal.purchaseYear}
        onChange={(purchaseYear) => set('purchaseYear', { ...goal, purchaseYear })}
      />
      <MoneyField
        label="価格"
        {...state('price')}
        value={goal.price}
        onChange={(price) => set('price', { ...goal, price })}
      />
      {payment.type === 'cash' && !carAlreadyOwned(goal, base) ? (
        <MoneyField
          label="すでに貯めた額"
          {...state('saved')}
          value={goal.saved}
          onChange={(saved) => set('saved', { ...goal, saved })}
        />
      ) : null}
      <MoreInputs>
        <ChoiceField
          label="払い方"
          touched={state('payment').touched}
          value={payment.type}
          options={CAR_PAYMENTS}
          onChange={(type) =>
            // 現金に戻すとローンの年数は使わなくなるので、その欄の印も外す
            editor.set(
              key('payment'),
              withGoal(plan, changeCarPayment(goal, type, appDefaults)),
              type === 'cash' ? [key('loanYears')] : [],
            )
          }
        />
        {payment.type === 'loan' ? (
          <IntegerField
            label="ローンの年数"
            unit="年"
            min={INPUT_LIMITS.carLoanYears.min}
            max={INPUT_LIMITS.carLoanYears.max}
            {...state('loanYears')}
            value={payment.years}
            onChange={(years) => set('loanYears', { ...goal, payment: { type: 'loan', years } })}
          />
        ) : null}
        <MoneyField
          label="毎月の維持費"
          perMonth
          {...state('monthlyUpkeep')}
          value={goal.monthlyUpkeep}
          onChange={(monthlyUpkeep) => set('monthlyUpkeep', { ...goal, monthlyUpkeep })}
        />
        <ChoiceField
          label="買い替え"
          touched={state('replace').touched}
          value={replaceEveryYears === null ? 'keep' : 'replace'}
          options={CAR_REPLACEMENTS}
          onChange={(choice) =>
            editor.set(
              key('replace'),
              withGoal(plan, changeCarReplacement(goal, choice === 'replace', appDefaults)),
              choice === 'keep' ? [key('replaceEveryYears')] : [],
            )
          }
        />
        {replaceEveryYears === null ? null : (
          <IntegerField
            label="何年ごと"
            unit="年"
            min={INPUT_LIMITS.carReplaceEveryYears.min}
            max={INPUT_LIMITS.carReplaceEveryYears.max}
            {...state('replaceEveryYears')}
            value={replaceEveryYears}
            onChange={(years) => set('replaceEveryYears', { ...goal, replaceEveryYears: years })}
          />
        )}
      </MoreInputs>
    </div>
  )
}

/**
 * 子どもの費用のカードの入力（進路 3 つ・塾の行・習い事・保育。SPEC §2.1）。
 * 習い事は「平均」（統計の平均。null）か金額、保育は「通わない」（null）か保育料の月額（自治体に払う額。無償化の後の給食費は目安で足す）。
 * 金額を選んだときだけ金額の欄を出す。
 * 塾の行は足す・外す（外すのは 1 回押し。見込みの行と同じ）。印は行全体で 1 つ（`cramSchools`）
 */
function ChildCostGoalInputs({ goal, editor }: { goal: ChildCostGoal; editor: GoalInputEditor }) {
  const { plan } = editor
  const key = (field: string) => touchedKey('goals', goal.id, field)
  const state = (field: string) => fieldState(editor, key(field))
  const set = (field: string, next: ChildCostGoal) => editor.set(key(field), withGoal(plan, next))
  const cram = state('cramSchools')
  const setCram = (cramSchools: CramSchool[]) => set('cramSchools', { ...goal, cramSchools })

  return (
    <div className="card__inputs">
      {SCHOOL_STAGES.map((stage) => (
        <ChoiceField
          key={stage.key}
          label={stage.label}
          touched={state(stage.key).touched}
          value={goal.schools[stage.key]}
          options={SCHOOL_TYPE_OPTIONS}
          onChange={(type) =>
            set(stage.key, { ...goal, schools: { ...goal.schools, [stage.key]: type } })
          }
        />
      ))}

      <div className="card__rows" role="group" aria-label="塾">
        <span className="field__label">塾</span>
        {goal.cramSchools.map((row, index) => {
          const rowIssue = editor.issues.get(cramRowIssueKey(goal.id, index)) ?? null
          return (
            <div
              key={index}
              className="card__cram"
              role="group"
              aria-label={`塾の ${index + 1} 行目`}
            >
              {/* 「[高1] から [高3] まで」と日本語の順に 1 行で読ませる */}
              <div className={cram.touched ? 'card__grades is-touched' : 'card__grades is-default'}>
                <GradeSelect
                  label={`塾の ${index + 1} 行目の始まりの学年`}
                  value={row.fromGrade}
                  invalid={rowIssue !== null}
                  onChange={(fromGrade) =>
                    setCram(
                      goal.cramSchools.map((other, i) =>
                        i === index ? { ...other, fromGrade } : other,
                      ),
                    )
                  }
                />
                <span>から</span>
                <GradeSelect
                  label={`塾の ${index + 1} 行目の終わりの学年`}
                  value={row.toGrade}
                  invalid={rowIssue !== null}
                  onChange={(toGrade) =>
                    setCram(
                      goal.cramSchools.map((other, i) =>
                        i === index ? { ...other, toGrade } : other,
                      ),
                    )
                  }
                />
                <span>まで</span>
              </div>
              {rowIssue === null ? null : (
                <p className="field__error" role="alert">
                  {rowIssue}
                </p>
              )}
              <div className="plan__row">
                <MoneyField
                  label="月額"
                  perMonth
                  touched={cram.touched}
                  value={row.monthly}
                  onChange={(monthly) =>
                    setCram(
                      goal.cramSchools.map((other, i) =>
                        i === index ? { ...other, monthly } : other,
                      ),
                    )
                  }
                />
                <button
                  type="button"
                  className="plan__remove"
                  aria-label={`塾の ${index + 1} 行目を外す`}
                  onClick={() => setCram(goal.cramSchools.filter((_, i) => i !== index))}
                >
                  外す
                </button>
              </div>
            </div>
          )
        })}
        <button
          type="button"
          className="plan__add"
          onClick={() => setCram([...goal.cramSchools, cramSchoolTemplate(appDefaults)])}
        >
          塾を追加
        </button>
      </div>

      <ChoiceField
        label="習い事"
        touched={state('lessonsMonthly').touched}
        value={goal.lessonsMonthly === null ? 'average' : 'amount'}
        options={LESSON_CHOICES}
        onChange={(choice) =>
          set('lessonsMonthly', { ...goal, lessonsMonthly: choice === 'average' ? null : 0 })
        }
      />
      {goal.lessonsMonthly === null ? null : (
        <MoneyField
          label="習い事の月額"
          perMonth
          {...state('lessonsMonthly')}
          value={goal.lessonsMonthly}
          onChange={(lessonsMonthly) => set('lessonsMonthly', { ...goal, lessonsMonthly })}
        />
      )}

      <ChoiceField
        label="保育園"
        touched={state('childcareMonthly').touched}
        value={goal.childcareMonthly === null ? 'none' : 'attend'}
        options={CHILDCARE_CHOICES}
        onChange={(choice) =>
          set('childcareMonthly', { ...goal, childcareMonthly: choice === 'none' ? null : 0 })
        }
      />
      {goal.childcareMonthly === null ? null : (
        <MoneyField
          label="保育料"
          perMonth
          {...state('childcareMonthly')}
          value={goal.childcareMonthly}
          onChange={(childcareMonthly) => set('childcareMonthly', { ...goal, childcareMonthly })}
        />
      )}
    </div>
  )
}

/**
 * 塾の学年を選ぶ欄（小1〜高3。選択肢が 4 個以上なので select）。名前は読み上げにだけ渡し、画面では「から」「まで」を後ろに添える
 */
function GradeSelect({
  label,
  value,
  invalid,
  onChange,
}: {
  label: string
  value: number
  invalid: boolean
  onChange: (grade: number) => void
}) {
  return (
    <select
      className="field__input field__input--select"
      aria-label={label}
      aria-invalid={invalid}
      value={String(value)}
      onChange={(event) => {
        const found = GRADE_OPTIONS.find((option) => option.value === event.target.value)
        if (found === undefined) {
          throw new RangeError(`学年の選択肢にない値です: ${event.target.value}`)
        }
        onChange(Number(found.value))
      }}
    >
      {GRADE_OPTIONS.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  )
}

/**
 * 家のカードの数字：頭金＋諸費用、借入額、借入額が買う年の見込みの世帯年収の何倍か（SPEC §3.7）。
 * 目安の倍率を超えたら印を付ける。もう買った・借りないときは倍率を出さない
 */
function HomeLoanFacts({ goal, plan }: { goal: HomeGoal; plan: LifePlan }) {
  const limit = appDefaults.home.loanToIncomeLimit.value
  const check = homeLoanCheck(plan, goal, limit)
  const upfront = homeUpfrontCost(goal, appDefaults.home.closingCostRate.value)
  return (
    <dl className="card__facts">
      <div>
        <dt>頭金＋諸費用</dt>
        <dd className="num">{formatMan(upfront, { digits: 4 })}</dd>
      </div>
      <div>
        <dt>借入額</dt>
        <dd className="num">
          {formatMan(Math.max(0, homeLoanPrincipal(goal)))}
          {homeLoanPrincipal(goal) > 0 ? (
            <span className="card__limit">{MORTGAGE_DEDUCTION_NOTE}</span>
          ) : null}
        </dd>
      </div>
      {check === null ? null : (
        <div className={check.over ? 'is-over' : undefined}>
          {/* 見込み年収を見た年（買う月の年。12 月に今年の家を入れると翌年。T37） */}
          <dt>借入額は{homePurchaseMonth(goal, plan.baseYearMonth).year}年の年収の</dt>
          <dd className="num">
            {check.ratio === null ? '—' : `${check.ratio.toFixed(1)}倍`}
            <span className="card__limit">目安 {limit}倍まで</span>
          </dd>
        </div>
      )}
    </dl>
  )
}

/**
 * 大学資金のカードの入力（進路・目標額・児童手当を回すか・置き場・すでに貯めた額。SPEC §2.1）。
 * 子はカードを足すときに決まる（カードの名前に子の順が出る）ので、ここでは選ばせない
 */
function UniversityGoalInputs({ goal, editor }: { goal: UniversityGoal; editor: GoalInputEditor }) {
  const { plan } = editor
  const key = (field: string) => touchedKey('goals', goal.id, field)
  const state = (field: string) => fieldState(editor, key(field))
  const set = (field: string, next: UniversityGoal) => editor.set(key(field), withGoal(plan, next))

  return (
    <div className="card__inputs">
      {/* 進路（D37）。選ぶと目標額がその進路の額に替わり、目標額の印は外れる（進路の額＝既定値のまま）。
          進路を持たない前の保存は、どれも選んでいない形で出し、目標額はそのまま */}
      <ChoiceField
        label="進路"
        touched={state('course').touched}
        value={goal.course ?? null}
        options={UNIVERSITY_COURSE_OPTIONS}
        stacked
        onChange={(course) =>
          editor.set(
            key('course'),
            withGoal(
              plan,
              changeUniversityCourse(goal, course, appDefaults, masterTables.universityCost),
            ),
            [key('targetAmount')],
          )
        }
      />
      <MoneyField
        label="目標額"
        {...state('targetAmount')}
        value={goal.targetAmount}
        onChange={(targetAmount) => set('targetAmount', { ...goal, targetAmount })}
      />
      <MoneyField
        label="すでに貯めた額"
        {...state('saved')}
        value={goal.saved}
        onChange={(saved) => set('saved', { ...goal, saved })}
      />
      <MoreInputs>
        <ChoiceField
          label="児童手当を大学資金に"
          touched={state('allocateChildAllowance').touched}
          value={goal.allocateChildAllowance ? 'allocate' : 'keep'}
          options={ALLOWANCE_CHOICES}
          onChange={(choice) =>
            set('allocateChildAllowance', {
              ...goal,
              allocateChildAllowance: choice === 'allocate',
            })
          }
        />
        <ChoiceField
          label="貯め方"
          className={VEHICLE_CLASS}
          touched={state('vehicle').touched}
          value={goal.vehicle}
          options={UNIVERSITY_VEHICLES}
          onChange={(vehicle) => set('vehicle', { ...goal, vehicle })}
        />
      </MoreInputs>
    </div>
  )
}

/** 老後資金のカードの入力（目標額・いつまでに・置き場・すでに貯めた額。SPEC §2.1） */
function RetirementGoalInputs({ goal, editor }: { goal: RetirementGoal; editor: GoalInputEditor }) {
  const { plan } = editor
  const base = plan.baseYearMonth
  const key = (field: string) => touchedKey('goals', goal.id, field)
  const state = (field: string) => fieldState(editor, key(field))
  const set = (field: string, next: RetirementGoal) => editor.set(key(field), withGoal(plan, next))

  return (
    <div className="card__inputs">
      {/* この年の 1 月の前まで（前の年の 12 月まで）積み立てる */}
      <IntegerField
        label="使い始める年"
        unit="年"
        min={base.year - INPUT_LIMITS.planYear.yearsBefore}
        max={base.year + INPUT_LIMITS.planYear.yearsAfter}
        {...state('byYear')}
        value={goal.byYear}
        onChange={(byYear) => set('byYear', { ...goal, byYear })}
      />
      <MoneyField
        label="目標額"
        {...state('targetAmount')}
        value={goal.targetAmount}
        onChange={(targetAmount) => set('targetAmount', { ...goal, targetAmount })}
      />
      <MoneyField
        label="すでに貯めた額"
        {...state('saved')}
        value={goal.saved}
        onChange={(saved) => set('saved', { ...goal, saved })}
      />
      <MoreInputs>
        <ChoiceField
          label="貯め方"
          className={VEHICLE_CLASS}
          touched={state('vehicle').touched}
          value={goal.vehicle}
          options={RETIREMENT_VEHICLES}
          onChange={(vehicle) => set('vehicle', { ...goal, vehicle })}
        />
      </MoreInputs>
    </div>
  )
}

/**
 * 大学資金・老後資金のカードの到達額（使う月の時点）。足し算として読む：児童手当 ＋ 家計からの積立 ＋ すでに貯めた額 → 線 → 到達額。
 * 児童手当を回す帯（earmarked）は必要な年収に入らないので、上の帯の並びに入れず、ここの「児童手当」の行の下に添える。
 * 数字は domain の `fundPlanOf` の答えを、画面の数字どうしの足し算が合うように見せる桁へ配るだけ（`fundRows`。ここでは計算しない）
 */
function FundFacts({
  goal,
  plan,
  bands,
}: {
  goal: UniversityGoal | RetirementGoal
  plan: LifePlan
  bands: readonly Band[]
}) {
  const fund = goalFund(plan, goal, appDefaults, masterTables)
  if (fund === null) return null
  const earmarked = bands.filter((band) => band.kind === 'earmarked')
  const allocate = goal.kind === 'university' && goal.allocateChildAllowance
  // 画面に出ている数字どうしで足し算が合うように配る（`fundRows`）。小数 1 桁にそろえる
  const { rows, total } = fundRows(fund.reached, allocate, goal.saved)
  const man = (yen: number) => formatMan(yen, { digits: FUND_DIGITS, fixed: true })
  return (
    <dl
      className="card__facts card__reach"
      aria-label={`${formatEndExclusive(fund.useMonth)}の到達額`}
    >
      {rows.map((row) => (
        <div key={row.key}>
          <dt>{row.label}</dt>
          <dd className="num">
            {/* すでに貯めた額は、今の額から使う月の額へ増えることを並びで見せる */}
            {row.fromYen === null ? null : (
              <span className="card__from">{formatMan(row.fromYen, { digits: 1 })} → </span>
            )}
            {man(row.yen)}
            {row.key === 'allowance'
              ? earmarked.map((band, index) => (
                  <span key={index} className="card__limit">
                    月 {formatMan(band.monthly, { digits: 1 })} {formatYearMonth(band.from)}〜
                    {formatEndExclusive(band.to)}
                  </span>
                ))
              : null}
          </dd>
        </div>
      ))}
      <div className="card__total">
        <dt>{formatEndExclusive(fund.useMonth)}に</dt>
        <dd className="num">{man(total)}</dd>
      </div>
    </dl>
  )
}

/** オン・オフと消す */
function CardActions({ goal, editor }: { goal: Goal; editor: PlanEditor }) {
  const { plan } = editor
  const enabledKey = touchedKey('goals', goal.id, 'enabled')

  return (
    <div className="card__actions">
      <label className="card__toggle">
        <input
          type="checkbox"
          checked={goal.enabled}
          onChange={(event) =>
            editor.set(enabledKey, {
              ...plan,
              goals: plan.goals.map((other) =>
                other.id === goal.id ? { ...other, enabled: event.target.checked } : other,
              ),
            })
          }
        />
        <span>計算に含める</span>
      </label>
      {/* 子どもの費用のカードは子ごとに付く物なので消せない（子を外すと消える。SPEC §2.1） */}
      {goal.kind === 'childCost' ? null : (
        <ConfirmButton
          className="plan__remove"
          label="削除"
          confirmLabel="本当に削除"
          onConfirm={() =>
            editor.remove(touchedKey('goals', goal.id), {
              ...plan,
              goals: plan.goals.filter((other) => other.id !== goal.id),
            })
          }
        />
      )}
    </div>
  )
}
