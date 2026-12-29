/**
 * 画面の切り替え（SPEC §1・§4）。HashRouter で 3 つの画面を持ち、下に 3 つのタブを置く。
 *
 * - `/#/` ながめる（開いたら最初に出る）／`/#/plan/<区分>` 計画（家族・収入・暮らし・目標。T21）／`/#/review` 見直す
 * - `/#/plan` は「再開する区分」（案内の途中なら済んでいない最初の区分、それ以外は家族）へ置き換える。知らない区分名は家族へ
 * - HashRouter にするのは、vite の `base` が `'./'` で GitHub Pages に置くため（パスのルーターだと再読み込みで 404 になる）
 * - 計画はここで持つ。開いたときに保存から読んで計算し、「計画」で直すたびに確かめて・計算して・保存する（SPEC §4.2）。
 *   「結果」は最後に計算できた計画を出す。案内の進み具合（`guide`）も計画と一緒に持ち、保存する（SPEC §5）
 * - 開いたまま年をまたいだら、画面が前に戻ったときに保存から作り直す（SPEC §5「年が明けたときの見込み」。T40）
 */

import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  HashRouter,
  Navigate,
  NavLink,
  Route,
  Routes,
  useParams,
  useSearchParams,
} from 'react-router'
import { peakGross } from '../domain/plan/impact'
import type { LifePlan } from '../domain/plan/types'
import { HomePage } from '../features/home/HomePage'
import type { GoalDraft } from '../features/plan/addGoals'
import {
  isPlanSection,
  markDone,
  resumeSection,
  type Guide,
  type PlanSectionId,
} from '../features/plan/guide'
import { PlanPage } from '../features/plan/PlanPage'
import { planIssues } from '../features/plan/planIssues'
import { ReviewPage } from '../features/review/ReviewPage'
import { countedUntilYear } from '../domain/plan/stepReading'
import { defaultInputs } from '../features/home/defaultInputs'
import type { PeakContext } from '../features/plan/GoalCards'
import { highestStepView } from '../features/review/reviewSummary'
import { OutlookMovedNotice } from '../features/shared/OutlookMovedNotice'
import {
  browserStorage,
  type AdoptResult,
  commitPlan,
  confirmOutlookMoves,
  openAndEvaluate,
  remainingMoves,
  reopenInNewYear,
  returnToSample,
  saveGuide,
  startOwnPlan,
  todayYearMonth,
  type EvaluationResult,
  type PlanSession,
} from './planSession'

/** 下のタブ。並びは SPEC §4 の 3 画面の順。絵は線だけ（色は字と同じ。DESIGN.md「下のタブ」） */
const TABS = [
  { to: '/', label: '結果', icon: <path d="M3 19h5v-5h5V9h5V4h3" /> },
  { to: '/plan', label: '計画', icon: <path d="M4 5h16v5H4zM4 14h16v5H4z" /> },
  {
    to: '/review',
    label: '試算',
    icon: (
      <>
        <path d="M4 8h3m5 0h8M4 16h9m5 0h2" />
        <circle cx="9.5" cy="8" r="2.5" />
        <circle cx="15.5" cy="16" r="2.5" />
      </>
    ),
  },
] as const

/** 画面が持つ計画の状態 */
type AppState = {
  /** 最後に計算できた計画（「結果」が出す。保存した物と同じ） */
  session: PlanSession
  result: EvaluationResult
  /** 「計画」に出している入力（問題があれば session より新しい） */
  draft: { plan: LifePlan; touched: string[] }
  /** 入力を計算できなかった理由（保存していない） */
  commitError: string | null
  /** 最後に保存しようとして端末に書けなかった */
  saveFailed: boolean
  /** 年が明けた知らせを閉じようとして端末に書けなかった（知らせを残し、その中で言う。T40） */
  closeFailed: boolean
}

/** 開いた計画から、画面の状態を作る（入力の途中・失敗の無い、開いたばかりの形） */
function openedState({ session, result }: Pick<AppState, 'session' | 'result'>): AppState {
  return {
    session,
    result,
    draft: { plan: session.plan, touched: session.touched },
    commitError: null,
    saveFailed: false,
    closeFailed: false,
  }
}

/** アプリの入口。保存を読み、計算して、画面を切り替える */
export function AppRouter() {
  const [storage] = useState(browserStorage)
  const [state, setState] = useState<AppState>(() =>
    openedState(openAndEvaluate(storage, todayYearMonth(new Date()))),
  )
  /** 「計画」で、足すボタンを押す前の書きかけの目標（種類ごとに 1 つ。タブを行き来しても残す。計画が変わったら捨てる。T46） */
  const [goalDrafts, setGoalDrafts] = useState<readonly GoalDraft[]>([])
  /** 「試算」に、まだ今の計画にしていない案があるか（案は「試算」の画面が持つ） */
  const reviewing = useRef(false)

  /**
   * 開いたまま年をまたいだとき（年末に開いたスマホのタブが年明けに戻ってくるなど）：画面が前に戻ったところで、
   * 開くときと同じ手順で保存から作り直す（T40）。起点が前の年のままだと、直した今の年収が、次に開いたとき過ぎた見込みに置き換わるため。
   * 保存していない入力があるあいだは作り直さず、次に戻ったときにもう一度見る（入力を黙って消さない）
   */
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== 'visible') return
      const unsaved =
        state.draft.plan !== state.session.plan ||
        state.saveFailed ||
        reviewing.current ||
        // 範囲の外の数などの打ちかけは、欄の部品だけが持っている
        document.querySelector('[aria-invalid="true"]') !== null
      if (unsaved) return
      const reopened = reopenInNewYear(state.session, storage, todayYearMonth(new Date()))
      if (reopened !== null) setState(openedState(reopened))
    }
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('pageshow', refresh)
    return () => {
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('pageshow', refresh)
    }
  }, [state, storage])

  /**
   * 直した計画を受け取る。欄をまたぐ問題があれば入力だけを持ち、保存も計算もしない。
   * 無ければ計算し、計算できたら保存する（`commitPlan`）
   */
  const edit = (plan: LifePlan, touched: string[], base: PlanSession = state.session) => {
    setGoalDrafts([])
    const draft = { plan, touched }
    const outlookMoves = remainingMoves(base.outlookMoves, base.plan, plan)
    if (planIssues(plan).size > 0) {
      setState((current) => ({
        ...current,
        session: { ...current.session, outlookMoves },
        draft,
        commitError: null,
      }))
      return
    }
    const committed = commitPlan(plan, touched, storage, base.guide)
    if (!committed.ok) {
      setState((current) => ({
        ...current,
        session: { ...current.session, outlookMoves },
        draft,
        commitError: committed.message,
      }))
      return
    }
    setState({
      session: {
        ...base,
        plan,
        touched,
        origin: 'saved',
        storageProblem: null,
        outlookMoves,
      },
      result: { ok: true, evaluation: committed.evaluation },
      draft,
      commitError: null,
      saveFailed: !committed.saved,
      closeFailed: false,
    })
  }

  /**
   * 「試算」の案を今の計画にする（SPEC §4.3「この内容を計画に反映」）。「計画」で直したときと同じく、確かめて・計算して・保存する。
   * 欄をまたぐ問題がある・計算できない案は今の計画にせず、理由を返す（「試算」が出す）
   */
  const adopt = (plan: LifePlan, touched: string[]): AdoptResult => {
    const [issue] = planIssues(plan).values()
    if (issue !== undefined) return { ok: false, message: issue }
    const committed = commitPlan(plan, touched, storage, state.session.guide)
    if (!committed.ok) return committed
    setGoalDrafts([])
    setState((current) => ({
      session: {
        ...current.session,
        plan,
        touched,
        origin: 'saved',
        storageProblem: null,
        outlookMoves: remainingMoves(current.session.outlookMoves, current.session.plan, plan),
      },
      result: { ok: true, evaluation: committed.evaluation },
      draft: { plan, touched },
      commitError: null,
      saveFailed: !committed.saved,
      closeFailed: false,
    }))
    return { ok: true, saved: committed.saved }
  }

  /** 見本の世帯から自分の計画を始め、すぐ保存する（保存できたら「見本」の印が消える） */
  const startOwn = () => {
    const own = startOwnPlan(state.session)
    edit(own.plan, own.touched, own)
  }

  /**
   * 自分の計画の保存を消して、はじめて開いたときと同じ見本の世帯に戻す（SPEC §4.2「入力を消して見本に戻す」）。
   * 保存を消せなかったら何も変えずに false を返す（「計画」が知らせる）
   */
  const backToSample = (): boolean => {
    const returned = returnToSample(storage, todayYearMonth(new Date()))
    if (!returned.ok) return false
    setGoalDrafts([])
    setState(openedState(returned))
    return true
  }

  /**
   * 案内の進み具合を変えて保存する（T21）。計画と印は最後に保存した物のまま書き直す。
   * 案内のあいだでなければ何もしない。端末に書けなければ、ほかの保存と同じく知らせる
   */
  const changeGuide = (next: (guide: Guide) => Guide | null) => {
    const guide = state.session.guide
    if (guide === null) return
    const changed = next(guide)
    const saved = saveGuide(state.session, changed, storage)
    setState((current) => ({
      ...current,
      session: { ...current.session, guide: changed },
      saveFailed: !saved,
    }))
  }

  /** 年が明けて移した見込みの知らせを閉じ、移した結果を保存する（T40）。端末に書けなければ知らせを残し、その中で言う */
  const closeOutlookMoved = () => {
    if (!confirmOutlookMoves(state.session, storage)) {
      setState((current) => ({ ...current, closeFailed: true }))
      return
    }
    setState((current) => ({
      ...current,
      session: { ...current.session, outlookMoves: [] },
      saveFailed: false,
      closeFailed: false,
    }))
  }
  /** 上の知らせ（3 つの画面とも、上の知らせの所に出す） */
  const outlookMoved = (
    <OutlookMovedNotice
      plan={state.session.plan}
      moves={state.session.outlookMoves}
      closeFailed={state.closeFailed}
      onClose={closeOutlookMoved}
    />
  )

  const issues = planIssues(state.draft.plan)
  // 年が替わって作り直したら、選んだ段や案を前の年の計画から持ち越さない
  const baseYear = state.session.plan.baseYearMonth.year

  // いちばん高い段の年は「試算」と同じ読み方で出す
  const evaluation = state.result.ok ? state.result.evaluation : null
  const highest = evaluation === null ? null : highestStepView(evaluation)
  const peakContext: PeakContext = {
    years: highest?.kind === 'step' ? highest.years : null,
    countsAll:
      evaluation !== null &&
      countedUntilYear(evaluation.notices) === null &&
      state.session.plan.goals.every((goal) => goal.enabled),
    tentative:
      defaultInputs(state.session.origin, state.session.plan, state.session.touched).length > 0,
  }

  /** 計画の 1 つの区分のページ。知らない区分名は家族へ置き換える */
  const planPage = (section: PlanSectionId): ReactNode => (
    <PlanPage
      section={section}
      guide={state.session.guide}
      plan={state.draft.plan}
      evaluatedPlan={state.session.plan}
      peak={state.result.ok ? peakGross(state.result.evaluation.steps) : null}
      peakContext={peakContext}
      touched={state.draft.touched}
      issues={issues}
      origin={state.session.origin}
      storageProblem={state.session.storageProblem}
      outlookMoved={outlookMoved}
      notices={state.result.ok ? state.result.evaluation.notices : []}
      commitError={state.commitError}
      saveFailed={state.saveFailed}
      goalDrafts={goalDrafts}
      onGoalDraft={(draft) =>
        setGoalDrafts((current) => [...current.filter((other) => other.key !== draft.key), draft])
      }
      onEdit={(plan, touched) => edit(plan, touched)}
      onStartOwn={startOwn}
      onBackToSample={backToSample}
      onAdvance={(done) => changeGuide((guide) => markDone(guide, done))}
      onFinish={() => changeGuide(() => null)}
    />
  )

  return (
    <HashRouter>
      <div className="app">
        <main className="app__main">
          <Routes>
            <Route
              path="/"
              element={
                <HomePage
                  key={baseYear}
                  session={state.session}
                  result={state.result}
                  outlookMoved={outlookMoved}
                  onStartOwn={startOwn}
                />
              }
            />
            <Route path="/plan" element={<PlanResume guide={state.session.guide} />} />
            <Route path="/plan/:section" element={<PlanSectionRoute render={planPage} />} />
            <Route
              path="/review"
              element={
                <ReviewPage
                  key={baseYear}
                  session={state.session}
                  result={state.result}
                  outlookMoved={outlookMoved}
                  onAdopt={adopt}
                  onDraftChange={(changed) => {
                    reviewing.current = changed
                  }}
                  onStartOwn={startOwn}
                />
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
        <nav className="tabs" aria-label="画面">
          {/* 「計画」は /plan/... のどこにいても「今いる」にする（end は「結果」だけ） */}
          {TABS.map((tab) => (
            <NavLink key={tab.to} to={tab.to} end={tab.to === '/'} className="tabs__link">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                {tab.icon}
              </svg>
              {tab.label}
            </NavLink>
          ))}
        </nav>
      </div>
    </HashRouter>
  )
}

/**
 * `/#/plan` を開いたとき、再開する区分へ置き換える（ブラウザの戻るで `/#/plan` に戻らないよう replace）。
 * 前の版のリンク（`/plan?goal=<id>`）は目標の区分へ、`?goal` を付けたまま送る
 */
function PlanResume({ guide }: { guide: Guide | null }) {
  const [searchParams] = useSearchParams()
  const search = searchParams.toString()
  const section = searchParams.has('goal') ? 'goals' : resumeSection(guide)
  return (
    <Navigate
      to={{ pathname: `/plan/${section}`, search: search === '' ? '' : `?${search}` }}
      replace
    />
  )
}

/** `/#/plan/<区分>` の区分の名前を読み、知っている名前ならそのページを描く。知らない名前は家族へ置き換える */
function PlanSectionRoute({ render }: { render: (section: PlanSectionId) => ReactNode }) {
  const { section } = useParams()
  if (section === undefined || !isPlanSection(section)) {
    return <Navigate to="/plan/family" replace />
  }
  return render(section)
}
