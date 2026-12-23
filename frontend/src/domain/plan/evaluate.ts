/**
 * 入口（SPEC §3.9）。計画を 1 つ受け取り、帯・年ごとの要る手取り・段・必要な世帯年収・埋め方の換算・知らせを返す。
 *
 * 順番（SPEC §3.4）：
 *
 * ```
 * 帯 → 年ごとの要る手取り（その年の円）→ 今のお金の価値に割り戻す → 段にまとめる
 *    → 段の値になった年の「その年の円」の要る手取りで額面に直す → 出た額面をその年から割り戻す
 * ```
 *
 * 物価が 0 のあいだは、割り戻しても同じ数字になる。
 * 画面が操作のたびに呼ぶので、税の計算は段ごと・換算ごとにだけ回す（年ごとには回さない）。
 */

import { roundYen } from '../money'
import { carPurchaseMonth } from './bands/car'
import { beyondRetirementNotices } from './beyondRetirement'
import { bandContext, expandPlan, fundPlanOf } from './bands/index'
import { homeLoanNotices, homeSavingSoonNotices } from './homeLoan'
import { fundNotices } from './nisa'
import { lastNeedYear, yearlyNeeds } from './need'
import {
  incomeConversions,
  householdTaxAt,
  requiredHouseholdGross,
  type GrossSolver,
} from './requiredIncome'
import {
  bandAnnualsInYear,
  expectedLowUntil,
  groupSteps,
  isNewStep,
  stepCauses,
  type ExpectedIncome,
  type StepGroup,
} from './steps'
import {
  everyoneRetired,
  expectedLevels,
  householdGross,
  householdTaxInput,
  outlookSwitchYears,
} from './taxBridge'
import type {
  AppDefaults,
  Band,
  BandAnnual,
  Evaluation,
  IncomeConversion,
  LifePlan,
  Notice,
  PlanTables,
  Rate,
  SolveContext,
  Step,
  StepConversions,
  StepGross,
  StepThresholds,
  Year,
  YearNeed,
  Yen,
} from './types'
import { monthsBetween } from './yearMonth'

/**
 * 計画を評価する。
 *
 * @param tables 税・社会保険の表と、子どもの費用・大学資金のカードの制度データ（`MasterTables`）に、NISA の上限を足した物（`data/appData.ts` の `planTables`）
 * @param defaults アプリの既定値（`data/app/defaults.json` の `values`）。段のしきい値・橋渡しの既定値・知らせの月数を読む
 * @throws {RangeError} 計画が契約に反しているとき（年が逆、金額が負など）
 */
export function evaluate(plan: LifePlan, tables: PlanTables, defaults: AppDefaults): Evaluation {
  const {
    real,
    bands,
    years,
    realNeedOf,
    thresholds,
    groups,
    contextOf,
    nominalNeedOf,
    expected,
    expectedTaxOf,
  } = prepareSteps(plan, tables, defaults)
  const baseYear = plan.baseYearMonth.year
  const currentLevels = expectedLevels(plan, baseYear)
  // 大学資金・老後資金のカードの知らせ（NISA の上限など）に使う。帯と同じ材料で積立の答えを出し直す
  const fundContext = bandContext(plan, defaults, tables)
  const annualsOf = (year: Year): BandAnnual[] =>
    bandAnnualsInYear(bands, plan.baseYearMonth, year).map((entry) => ({
      ...entry,
      annual: real(entry.annual, year),
    }))

  const lastYear = years[years.length - 1]?.year ?? baseYear

  const grossIn = (year: Year): Yen => householdGross(expectedLevels(plan, year))
  /** 見込み年収が動いて始まった段か（T41）。手取りだけが動いた段（年収は前の年と同じ向きに動いていない）は入れない */
  const expectedChangeOf = (
    group: StepGroup,
    before: Yen | null | undefined,
    after: Yen | null,
  ): Step['expectedChange'] => {
    if (group.expectedMove === null || before === undefined) return null
    const grossMove = grossIn(group.fromYear) - grossIn(group.fromYear - 1)
    // 要る手取りも変わった段は、見込みだけの動きではない。要る手取りがほぼ同じでも、2 人の世帯では稼ぎの分かれ方で
    // 必要な年収が大きく変わることがあり、それも前の段の続きとは読まない
    const sameRequired = !group.needChanged && isSameRequired(before, after, thresholds)
    if (group.expectedMove === 'recover') {
      return grossMove > 0 ? { kind: 'recover', sameRequired } : null
    }
    if (grossMove >= 0) return null
    return {
      kind: 'fall',
      sameRequired,
      gross: real(grossIn(group.fromYear), group.fromYear),
      untilYear: expectedLowUntil(group.fromYear, lastYear, expected, thresholds),
    }
  }

  let approximated = false
  const steps: Step[] = []
  const conversions: StepConversions[] = []
  groups.forEach((group, index) => {
    const ctx = contextOf(group.peakYear)
    const nominalNeed = nominalNeedOf.get(group.peakYear) ?? 0
    const expectedTax = expectedTaxOf.get(group.peakYear) ?? householdTaxAt(ctx, ctx.expected)
    const required = requiredHouseholdGross(ctx, nominalNeed)
    // 見込みの収入での加入で決める。必要な年収の答えは「本業が 0 円でも足りる」ことがあり、その仮の計算では
    // 会社員だけの世帯も国保に入った形になるため、そちらは見ない（T44）
    approximated ||= isApproximated(expectedTax)

    // 1 つの段の中の数字（要る手取り・必要な世帯年収・見込みの世帯年収・見込みの手取り・換算）は、すべて段の値になった年の値にする
    // （2026-11-17 の呼び出し側の設計の決定。年をまたぐと、昇給のある計画で「見込みとの差」と換算の有無が食い違う）
    const previous = groups[index - 1]
    const requiredGross = required === null ? null : real(required.gross, group.peakYear)
    const step: Step = {
      fromYear: group.fromYear,
      toYear: group.toYear,
      peakYear: group.peakYear,
      requiredNet: group.requiredNet,
      requiredGross,
      surplusNet:
        required === null ? 0 : real(required.taxYear.netIncome - nominalNeed, group.peakYear),
      expectedGross: real(householdGross(ctx.expected), group.peakYear),
      expectedChange: expectedChangeOf(group, steps[index - 1]?.requiredGross, requiredGross),
      // 段の中のどの年も足りる・足りないが同じ（`groupSteps`）。解けない段は足りないとみなす
      short: group.short || required === null,
      causes:
        previous === undefined
          ? []
          : stepCauses(
              annualsOf(previous.peakYear),
              annualsOf(group.peakYear),
              defaults.steps.maxCauses.value,
              // 次の年に無い帯は、この段の年の途中で終わる（「終わる」の組に入れる。W18）。
              // 最後の年の次は帯を切ってあり、どの帯も無いので渡さない（減った帯を「終わる」と取り違えない）
              group.peakYear < lastYear ? annualsOf(group.peakYear + 1) : null,
            ),
      byGoal: realNeedOf.get(group.peakYear)?.byGoal ?? [],
    }
    steps.push(step)

    // 換算は、見込みの収入では足りない段だけ（図の足りない色と同じ `short` で決め、食い違いを起こさない）。
    // 足りない段は見込みの手取りが要る手取りに届いていないので、不足の手取りは必ず正になる
    if (step.short) {
      const set = incomeConversions(ctx, nominalNeed, required)
      const deflate = (entry: IncomeConversion | null): IncomeConversion | null =>
        entry === null ? null : deflateConversion(entry, (amount) => real(amount, group.peakYear))
      conversions.push({
        fromYear: group.fromYear,
        shortfallNet: real(nominalNeed - expectedTax.netIncome, group.peakYear),
        mainJob: deflate(set.mainJob),
        sideJob: deflate(set.sideJob),
        otherAdult: deflate(set.otherAdult),
      })
    }
  })

  const currentGross = householdGross(currentLevels)
  // 次の段：必要な世帯年収が今の世帯年収を上回る段か、見込みの収入では足りない段（`short`。手取りで比べる）の、最初の段（T36）。
  // 見込みが途中の年で下がって届かなくなる段も、今の年収で足りるからといって「足ります」に隠さない。
  // 今の年収との比べは額面のまま（概要の文「今の年収 ◯万円より ◯万円多い」が額面どうしの差を言うので、手取りで選ぶと
  // 「ほぼ同じ金額です」と言う次の段が出る。今と見込みが同じ計画では、等級の段差の不足は `short` が拾う）
  const nextStep =
    steps.find(
      (step) => step.short || step.requiredGross === null || step.requiredGross > currentGross,
    ) ?? null

  return {
    bands,
    years,
    steps,
    currentGross,
    nextStep,
    conversions,
    notices: [
      ...collectNotices(plan, defaults, bands, steps, years, approximated),
      ...fundNotices(
        plan,
        (goal) =>
          goal.kind === 'university' || goal.kind === 'retirement'
            ? fundPlanOf(goal, fundContext)
            : null,
        tables.nisa,
        defaults.notices.onceSoonMonths.value,
      ),
    ],
  }
}

/** 必要な世帯年収が前の段とほぼ同じか（段のしきい値の中。どちらも解けないときも同じとみなす） */
function isSameRequired(
  before: Yen | null,
  after: Yen | null,
  thresholds: StepThresholds,
): boolean {
  if (before === null || after === null) return before === after
  return !isNewStep(before, after, thresholds)
}

/**
 * 段ごとの必要な世帯年収だけを出す（SPEC §3.8 の目標の重さが使う）。`evaluate` の `steps[].requiredGross` と同じ値になる：
 * 帯 → 年ごとの要る手取り → 段 → 段の値になった年の額面、までを `evaluate` と同じ `prepareSteps` で通し、
 * 換算・理由・知らせは出さない（換算の探索は段ごとに 3 回あり、必要な世帯年収だけなら 1 回で済む）。
 *
 * @param solve 段 1 つを解く関数。既定は `evaluate` と同じ `requiredHouseholdGross`。
 *   重さの計算は、換算の入力が同じ段の答えを使い回す関数を渡す（`impact.ts`）
 * @throws {RangeError} 計画が契約に反しているとき（`evaluate` と同じ）
 */
export function stepRequiredGross(
  plan: LifePlan,
  tables: PlanTables,
  defaults: AppDefaults,
  solve: GrossSolver = requiredHouseholdGross,
): StepGross[] {
  const { real, groups, contextOf, nominalNeedOf } = prepareSteps(plan, tables, defaults)
  return groups.map((group) => {
    const required = solve(contextOf(group.peakYear), nominalNeedOf.get(group.peakYear) ?? 0)
    return {
      fromYear: group.fromYear,
      toYear: group.toYear,
      peakYear: group.peakYear,
      requiredGross: required === null ? null : real(required.gross, group.peakYear),
    }
  })
}

/**
 * 段にまとめて、段ごとに額面を解く前までの材料（`evaluate` と `stepRequiredGross` が同じ道筋を通るために 1 つにした）。
 * 帯・年ごとの要る手取り（その年の円と、今のお金の価値）・段のまとまり・段の値の年の解く材料を返す
 */
function prepareSteps(plan: LifePlan, tables: PlanTables, defaults: AppDefaults) {
  const inflationRate = plan.assumptions.inflationRate
  if (!Number.isFinite(inflationRate) || inflationRate <= -1) {
    throw new RangeError(`物価の上がり方が正しくありません: ${inflationRate}`)
  }
  const baseYear = plan.baseYearMonth.year
  const real = (amount: Yen, year: Year): Yen => toTodayValue(amount, inflationRate, baseYear, year)

  const bands = expandPlan(plan, defaults, tables)
  const nominalYears = yearlyNeeds(bands, plan.baseYearMonth, lastNeedYear(plan))
  const years = nominalYears.map((entry) => deflateYearNeed(entry, real))
  const nominalNeedOf = new Map(nominalYears.map((entry) => [entry.year, entry.requiredNet]))
  const realNeedOf = new Map(years.map((entry) => [entry.year, entry]))

  const contextOf = (year: Year): SolveContext => ({
    plan,
    year,
    expected: expectedLevels(plan, year),
    taxInput: householdTaxInput(plan, year, defaults.taxBridge),
    settings: defaults.taxBridge,
    sideMonthlyStep: defaults.search.sideMonthlyStep.value,
    tables,
  })

  // 年ごとの見込みの手取り（その年の円）。見込みの収入が途中の年で下がる計画で、足りない年を段の中に隠さないため、
  // 足りる年と足りない年の入れ替わりでも段を分ける（T36）。比べるのは手取りどうし（等級の段差で額面と手取りの順が逆になるため）
  const expectedTaxOf = new Map(
    nominalYears.map((entry) => {
      const ctx = contextOf(entry.year)
      return [entry.year, householdTaxAt(ctx, ctx.expected)]
    }),
  )
  const expectedNetOf = (year: Year): Yen => expectedTaxOf.get(year)?.netIncome ?? 0
  const isShort = (year: Year): boolean => expectedNetOf(year) < (nominalNeedOf.get(year) ?? 0)

  const thresholds: StepThresholds = {
    changeRatio: defaults.steps.changeRatio.value,
    changeYen: defaults.steps.changeYen.value,
    maxCauses: defaults.steps.maxCauses.value,
  }
  // 足りない年が続くあいだに、見込みの段の切り替わりで見込みが下がった年と、そのあと上がった年でも分ける（T41）
  const expected: ExpectedIncome = { netOf: expectedNetOf, switchYears: outlookSwitchYears(plan) }
  const groups = groupSteps(years, thresholds, isShort, expected)

  return {
    real,
    bands,
    years,
    realNeedOf,
    thresholds,
    groups,
    contextOf,
    nominalNeedOf,
    expected,
    expectedTaxOf,
  }
}

/**
 * その年の円を、起点の年の価値（今のお金の価値）に割り戻す。円に四捨五入する。
 * 物価が 0 なら金額をそのまま返す
 */
export function toTodayValue(amount: Yen, inflationRate: Rate, baseYear: Year, year: Year): Yen {
  if (inflationRate === 0 || year === baseYear) {
    return amount
  }
  return roundYen(amount / Math.pow(1 + inflationRate, year - baseYear))
}

/** 年ごとの要る手取りを割り戻す。内訳を目標ごとに割り戻し、合計は割り戻した内訳の和にする（内訳と合計が合う） */
function deflateYearNeed(entry: YearNeed, real: (amount: Yen, year: Year) => Yen): YearNeed {
  const byGoal = entry.byGoal.map((goal) => ({ ...goal, annual: real(goal.annual, entry.year) }))
  return {
    year: entry.year,
    requiredNet: byGoal.reduce((total, goal) => total + goal.annual, 0),
    byGoal,
  }
}

/** 換算 1 つを割り戻す。差は割り戻した後の差にする */
function deflateConversion(entry: IncomeConversion, real: (amount: Yen) => Yen): IncomeConversion {
  const current = real(entry.current)
  const required = real(entry.required)
  return { personId: entry.personId, current, required, increase: required - current }
}

/** 国保の料率を別の自治体で概算したか */
function isApproximated(taxYear: ReturnType<typeof householdTaxAt>): boolean {
  return taxYear.nationalHealthInsurance?.approximated ?? false
}

/**
 * 大人が全員「働いていない」ために、必要な年収を計算できないか（T43）。
 * 副業の所得だけで足りている（解けない段が無い）なら false。段が無いときは、全員が退職の年齢を過ぎていれば false
 */
function cannotSolveWithoutWorker(plan: LifePlan, steps: readonly Step[]): boolean {
  if (plan.adults.some((adult) => adult.workStyle !== 'notWorking')) return false
  return steps.length === 0
    ? !everyoneRetired(plan)
    : steps.some((step) => step.requiredGross === null)
}

/** 知らせを集める（SPEC §3.9。大学資金・老後資金のカードの知らせは `nisa.ts` の `fundNotices`） */
function collectNotices(
  plan: LifePlan,
  defaults: AppDefaults,
  bands: readonly Band[],
  steps: readonly Step[],
  years: readonly YearNeed[],
  approximated: boolean,
): Notice[] {
  const notices: Notice[] = []
  if (approximated) {
    notices.push({ kind: 'municipalityApproximated', municipality: plan.municipality })
  }
  if (cannotSolveWithoutWorker(plan, steps)) {
    // 働き方を選んでいないだけなので「届きません」と言わない。階段の終わりも働き方で変わるので、後の目標の知らせも出さない（T43）
    notices.push({ kind: 'noWorker', adults: plan.adults.length })
  } else {
    for (const step of steps) {
      if (step.requiredGross === null) {
        notices.push({ kind: 'unsolvableStep', fromYear: step.fromYear, toYear: step.toYear })
      }
    }
    // 段が無い（最初に退職する人がもう退職の年齢）ときは、計算に入る年が無いので「◯年までの計算」と言わない
    if (steps.length > 0) {
      notices.push(...beyondRetirementNotices(plan, bands, lastNeedYear(plan)))
    }
  }

  const soonMonths = defaults.notices.onceSoonMonths.value
  for (const goal of plan.goals) {
    if (!goal.enabled || goal.kind !== 'custom' || goal.amountType !== 'once') continue
    const monthsLeft = monthsBetween(plan.baseYearMonth, goal.at)
    if (monthsLeft < 0) {
      notices.push({ kind: 'onceGoalPast', goalId: goal.id, name: goal.name })
    } else if (monthsLeft === 0) {
      notices.push({ kind: 'onceGoalThisMonth', goalId: goal.id, name: goal.name })
    } else if (monthsLeft < soonMonths && goal.amount > goal.saved) {
      notices.push({ kind: 'onceGoalSoon', goalId: goal.id, name: goal.name, monthsLeft })
    }
  }

  notices.push(
    ...homeSavingSoonNotices(plan, defaults.home.closingCostRate.value, soonMonths),
    ...homeLoanNotices(plan, defaults.home.loanToIncomeLimit.value),
  )

  // 車を現金で買う月まで 12 か月を切り、代金が貯まり切っていない（家の homeSavingSoon と同じ考え方）。
  // ローンで買う車ともう持っている車は、買う前の積立が無いので見ない
  for (const goal of plan.goals) {
    if (!goal.enabled || goal.kind !== 'car' || goal.payment.type !== 'cash') continue
    const monthsLeft = monthsBetween(plan.baseYearMonth, carPurchaseMonth(goal, plan.baseYearMonth))
    if (monthsLeft > 0 && monthsLeft < soonMonths && goal.price > goal.saved) {
      notices.push({ kind: 'carSavingSoon', goalId: goal.id, monthsLeft })
    }
  }

  const negativeYears = years.filter((entry) => entry.requiredNet < 0).map((entry) => entry.year)
  if (negativeYears.length > 0) {
    notices.push({ kind: 'negativeNeed', years: negativeYears })
  }
  return notices
}
