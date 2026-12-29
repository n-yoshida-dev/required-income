/**
 * 新しい画面の入力欄の部品（SPEC §7「`features/input/fields/` は `shared/` へ移して使う」）。
 *
 * 前の版の部品（`features/input/fields/Fields.tsx`。T13 で消した。タグ `v1-final` にある）は前の版のフォームの型（`PlanForm`）と React Hook Form に結びついていたので、
 * 文字列と数値の仲立ちのやり方（入力中の文字列は部品が持ち、読めた数値だけを外へ渡す）と `parseNumber` を引き継いで、
 * 値と `onChange` を受け取るだけの形に書き直した。
 *
 * - 値は domain と同じ単位（円・小数の割合）で受け取り、見せるときだけ万円や % に直す
 * - 読めない・範囲の外の入力は、外へ渡さずに欄の下に理由を出す（保存の前に止める）。
 *   そのあいだ外へ渡す値は、欄に入ったときの値に戻す。空や読めない字のまま離れたら、欄の字もその値に戻す（T34）
 * - `touched` が false の欄は「既定値のまま」として見分けられるようにする（`is-default`）
 */

import { useId, useState, type ReactNode } from 'react'
import type { Month, YearMonth } from '../../../domain/plan/types'
import {
  describeMunicipality,
  isPrefectureCode,
  municipalityLabel,
  resolveMunicipality,
  searchMunicipalities,
  type Municipality,
} from '../municipality'
import { InfoTip } from '../InfoTip'
import { parseNumber } from './parseNumber'

/** 円 → 万円の割り算の数 */
const YEN_PER_MAN = 10000

/** 割合 → % の掛け算の数 */
const PERCENT = 100

/** 月の選択肢（1〜12） */
const MONTHS: readonly Month[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]

/** どの欄にもある項目 */
type BaseProps = {
  label: string
  /**
   * 読み上げにだけ足す名前の続き（見える字は `label` だけ）。
   * 「本人」の行の欄を「本人の生まれ年」と読ませるときに使う（家族のページの 1 人 1 行。T21）
   */
  labelHidden?: string
  /** 直した欄か。false なら既定値のまま */
  touched: boolean
  /** 欄の外で見つかった問題（年が逆など）。あれば欄の下に出す */
  issue?: string | null
  /** 項目名の横の「i」で出す補足（数え方など。知りたい人だけが開く） */
  info?: string
}

/** ラベル・入力・理由の枠。既定値のままの欄には `is-default` を付ける */
function FieldRow({
  id,
  label,
  labelHidden,
  touched,
  error,
  note,
  info,
  children,
}: {
  id: string
  label: string
  labelHidden?: string
  touched: boolean
  error: string | null
  /** 欄の下に出す短い補足（自治体の名前など） */
  note?: string | null
  info?: string
  children: ReactNode
}) {
  const className = ['field', touched ? 'is-touched' : 'is-default', error ? 'has-error' : null]
    .filter(Boolean)
    .join(' ')
  return (
    <div className={className} data-touched={touched}>
      <span className="field__name">
        <label className="field__label" htmlFor={id}>
          {label}
          {labelHidden === undefined ? null : (
            <span className="visually-hidden">{labelHidden}</span>
          )}
          {touched ? null : <span className="visually-hidden">（仮の値のまま）</span>}
        </label>
        {info === undefined ? null : <InfoTip label={label} text={info} />}
      </span>
      <span className="field__control">{children}</span>
      {error ? (
        <p className="field__error" role="alert">
          {error}
        </p>
      ) : note ? (
        <p className="field__note">{note}</p>
      ) : null}
    </div>
  )
}

/** 数値の欄の決まり（単位の換算と、受け付ける範囲） */
type NumberRule = {
  /** 値 → 見せる数 */
  toDisplay: (value: number) => number
  /** 見せる数 → 値（丸めもここで） */
  fromDisplay: (shown: number) => number
  /** 受け付けない値なら理由を返す */
  check: (value: number) => string | null
  /** 桁区切りを付けるか（年・年齢には付けない） */
  grouping: boolean
  /** スマホのキーボード。小数を入れる欄は decimal */
  inputMode: 'decimal' | 'numeric'
}

/**
 * 既定値のままだった欄に打って、消したときに呼ぶ（渡す値は元の既定値）。受け取った側は、値を戻して直した印も外す（T48）。
 * 渡さない欄では、値だけを `onChange` で戻す（印は残る）
 */
type OnRestore = (value: number) => void

/**
 * 数値の入力。入力中の文字列（"12." など途中の状態）は部品が持ち、読めて範囲に入った値だけを `onChange` に渡す。
 * 外から値が変わったとき（行を足す・型を替える）は、表示を作り直す
 */
function NumberField({
  label,
  labelHidden,
  touched,
  issue,
  value,
  onChange,
  onRestore,
  unit,
  rule,
  note,
  info,
}: BaseProps & {
  value: number
  onChange: (value: number) => void
  onRestore?: OnRestore
  unit: string
  rule: NumberRule
  /** 欄の下に出す短い補足（既定値の出どころなど） */
  note?: string | null
}) {
  const id = useId()
  const [text, setText] = useState(() => formatForEdit(value, rule))
  const [error, setError] = useState<string | null>(null)
  // 自分が最後に外へ渡した値。これと違う値が来たら、外から変えられたということ
  const [synced, setSynced] = useState(value)
  // 欄に入ったときの値。消している途中（空・読めない字）は、計算と保存をこの値に戻す（T34）
  const [startValue, setStartValue] = useState(value)
  // 欄に入ったとき、既定値のままだったか。消して元の値に戻すとき、直した印も外すかを決める（T48）
  const [startTouched, setStartTouched] = useState(touched)
  if (!Object.is(value, synced)) {
    // 描画の途中で前回の値と比べて作り直す（effect で setState すると描画が二重になる）
    setSynced(value)
    setStartValue(value)
    setText(formatForEdit(value, rule))
    setError(null)
  }

  /**
   * 受け付けない入力のあいだは、外へ渡す値を欄に入ったときの値へ戻す（T34）。
   * 「30」を消して「3」を経て空にしたとき、途中の 3 で計算・保存されたままにしない。
   * 先に `synced` を合わせて、戻した値が「外から変えられた」と見なされて打ちかけが消えないようにする
   */
  const revertToStart = () => {
    // 途中で既定値と同じ数を通ったときは、値が同じでも印だけが付いている
    const restoresDefault = onRestore !== undefined && !startTouched && touched
    if (Object.is(value, startValue) && !restoresDefault) return
    setSynced(startValue)
    if (restoresDefault) onRestore(startValue)
    else onChange(startValue)
  }

  return (
    <FieldRow
      id={id}
      label={label}
      labelHidden={labelHidden}
      touched={touched}
      error={error ?? issue ?? null}
      note={note}
      info={info}
    >
      <input
        id={id}
        type="text"
        inputMode={rule.inputMode}
        className="field__input field__input--number"
        value={text}
        placeholder={touched ? undefined : formatForEdit(value, rule)}
        aria-invalid={error !== null || Boolean(issue)}
        onFocus={() => {
          setStartValue(value)
          setStartTouched(touched)
          // 既定値のままの欄は、押したら中を空にして打ち直せるようにする（既定値は薄い字で残す。打たずに離れたら下の onBlur で戻る）
          // 範囲の外の打ちかけ（"199" など）が残っているときは消さない（直してもらう物を消さない。「次へ」で止めて欄に戻したときも同じ）
          if (!touched && error === null) setText('')
        }}
        onChange={(event) => {
          const next = event.target.value
          setText(next)
          const parsed = parseNumber(next)
          if (parsed === null) {
            setError('数字を入力してください')
            revertToStart()
            return
          }
          const converted = rule.fromDisplay(parsed)
          const problem = rule.check(converted)
          if (problem !== null) {
            setError(problem)
            revertToStart()
            return
          }
          setError(null)
          setSynced(converted)
          onChange(converted)
        }}
        onBlur={() => {
          // 入力を終えたら、読めている値を "1,200" のように整えて見せる
          if (error === null) {
            setText(formatForEdit(value, rule))
            return
          }
          // 空や読めない字のまま離れたら、欄に入ったときの値に戻して見せる（T34）。
          // 範囲の外の数（"199" など）は、直してもらうため残す（計算と保存は、打っているあいだに入ったときの値へ戻してある）
          if (parseNumber(text) === null) {
            setError(null)
            setText(formatForEdit(startValue, rule))
            revertToStart()
          }
        }}
      />
      <span className="field__unit">{unit}</span>
    </FieldRow>
  )
}

/** 値を入力欄の文字列にする */
function formatForEdit(value: number, rule: NumberRule): string {
  if (!Number.isFinite(value)) return ''
  const shown = rule.toDisplay(value)
  // 小数は 4 桁まで（0.015 = 1.5% のような値を丸めすぎない）
  return Number(shown.toFixed(4)).toLocaleString('ja-JP', {
    maximumFractionDigits: 4,
    useGrouping: rule.grouping,
  })
}

/** 金額の欄の決まり。値は円の整数、見せるのは万円。負の数は受け付けない */
const MONEY_RULE: NumberRule = {
  toDisplay: (yen) => yen / YEN_PER_MAN,
  fromDisplay: (man) => Math.round(man * YEN_PER_MAN),
  check: (yen) => (yen < 0 ? '0 以上にしてください' : null),
  grouping: true,
  inputMode: 'decimal',
}

/** 金額（円）。万円で入れて見せる */
export function MoneyField(
  props: BaseProps & {
    value: number
    onChange: (yen: number) => void
    onRestore?: OnRestore
    perMonth?: boolean
    /** 欄の下に出す短い補足 */
    note?: string | null
  },
) {
  const { perMonth, ...rest } = props
  return <NumberField {...rest} unit={perMonth ? '万円/月' : '万円'} rule={MONEY_RULE} />
}

/** 割合の欄の決まり。値は小数、見せるのは %。−100% 以下は計算できないので受け付けない */
const RATE_RULE: NumberRule = {
  toDisplay: (rate) => rate * PERCENT,
  fromDisplay: (percent) => percent / PERCENT,
  check: (rate) => (rate <= -1 ? '−100% より大きくしてください' : null),
  grouping: false,
  inputMode: 'decimal',
}

/** 割合（%） */
export function RateField(
  props: BaseProps & {
    value: number
    onChange: (rate: number) => void
    unit?: string
    note?: string | null
  },
) {
  const { unit, ...rest } = props
  return <NumberField {...rest} unit={unit ?? '%'} rule={RATE_RULE} />
}

/** 整数（年・年齢）。範囲の外は受け付けない */
export function IntegerField(
  props: BaseProps & {
    value: number
    onChange: (value: number) => void
    unit: string
    min: number
    max: number
    /** 欄の下に出す短い補足（今年を選んだときの扱いなど） */
    note?: string | null
  },
) {
  const { min, max, ...rest } = props
  const rule: NumberRule = {
    toDisplay: (value) => value,
    fromDisplay: (value) => value,
    check: (value) =>
      !Number.isInteger(value)
        ? '整数で入力してください'
        : value < min || value > max
          ? `${min}〜${max}${rest.unit}にしてください`
          : null,
    grouping: false,
    inputMode: 'numeric',
  }
  return <NumberField {...rest} rule={rule} />
}

/**
 * 年月（年の数字と月の選択）。どちらかを直すと 1 つの年月として渡す。
 * 年の範囲の外は受け付けない
 */
export function YearMonthField({
  label,
  labelHidden,
  monthLabel,
  touched,
  issue,
  value,
  onChange,
  minYear,
  maxYear,
}: BaseProps & {
  value: YearMonth
  onChange: (value: YearMonth) => void
  minYear: number
  maxYear: number
  /** 月の欄の読み上げの名前。無ければ「<label>の月」 */
  monthLabel?: string
}) {
  const id = useId()
  const [yearText, setYearText] = useState(String(value.year))
  const [error, setError] = useState<string | null>(null)
  const [synced, setSynced] = useState(value.year)
  // 年の欄に入ったときの年（数値の欄と同じく、消している途中はこの年に戻す。T34）
  const [startYear, setStartYear] = useState(value.year)
  if (value.year !== synced) {
    setSynced(value.year)
    setStartYear(value.year)
    setYearText(String(value.year))
    setError(null)
  }

  /** 受け付けない年のあいだは、外へ渡す年を欄に入ったときの年へ戻す（数値の欄の `revertToStart` と同じ） */
  const revertToStart = () => {
    if (value.year === startYear) return
    setSynced(startYear)
    onChange({ year: startYear, month: value.month })
  }

  return (
    <FieldRow
      id={id}
      label={label}
      labelHidden={labelHidden}
      touched={touched}
      error={error ?? issue ?? null}
    >
      <input
        id={id}
        type="text"
        inputMode="numeric"
        className="field__input field__input--year"
        value={yearText}
        placeholder={touched ? undefined : String(value.year)}
        aria-invalid={error !== null || Boolean(issue)}
        onFocus={() => {
          setStartYear(value.year)
          // 既定値のままの欄は、押したら中を空にして打ち直せるようにする（数値の欄と同じ）
          if (!touched && error === null) setYearText('')
        }}
        onBlur={() => {
          // 打たずに離れたら（読めている値のままなら）、今の年に戻して見せる
          if (error === null) {
            setYearText(String(value.year))
            return
          }
          // 空や読めない字のまま離れたら、欄に入ったときの年に戻して見せる（T34。範囲の外の数は直してもらうため残す）
          if (parseNumber(yearText) === null) {
            setError(null)
            setYearText(String(startYear))
            revertToStart()
          }
        }}
        onChange={(event) => {
          const next = event.target.value
          setYearText(next)
          const parsed = parseNumber(next)
          if (parsed === null || !Number.isInteger(parsed)) {
            setError('年を整数で入力してください')
            revertToStart()
            return
          }
          if (parsed < minYear || parsed > maxYear) {
            setError(`${minYear}〜${maxYear}年にしてください`)
            revertToStart()
            return
          }
          setError(null)
          setSynced(parsed)
          onChange({ year: parsed, month: value.month })
        }}
      />
      <span className="field__unit">年</span>
      <select
        className="field__input field__input--month"
        aria-label={monthLabel ?? `${label}の月`}
        value={value.month}
        onChange={(event) => {
          const month = MONTHS.find((m) => m === Number(event.target.value))
          if (month === undefined) {
            throw new RangeError(`月の選択肢にない値です: ${event.target.value}`)
          }
          onChange({ year: value.year, month })
        }}
      >
        {MONTHS.map((month) => (
          <option key={month} value={month}>
            {month}
          </option>
        ))}
      </select>
      <span className="field__unit">月</span>
    </FieldRow>
  )
}

/** 文字列（カードの名前） */
export function TextField({
  label,
  touched,
  issue,
  value,
  onChange,
}: BaseProps & { value: string; onChange: (value: string) => void }) {
  const id = useId()
  return (
    <FieldRow id={id} label={label} touched={touched} error={issue ?? null}>
      <input
        id={id}
        type="text"
        className="field__input field__input--text"
        value={value}
        aria-invalid={Boolean(issue)}
        onChange={(event) => onChange(event.target.value)}
      />
    </FieldRow>
  )
}

/**
 * 選択肢を横に並べたボタン（ラジオ）。働き方・カードの型など、2〜3 個から 1 つ選ぶ物に使う。
 * 押す回数を減らすため、`<select>` を開かずに 1 回で選べる形にする。
 *
 * - `value` が null なら、どれも選んでいない（大学資金の進路を持たない前の保存。D37）
 * - `stacked` は選択肢を縦に並べる（選択肢に額を添えて、額の桁を揃えたいとき。大学資金の進路）
 */
export function ChoiceField<T extends string>({
  label,
  touched,
  value,
  options,
  onChange,
  stacked = false,
  className: extraClass,
}: Omit<BaseProps, 'issue'> & {
  value: T | null
  options: readonly { value: T; label: ReactNode }[]
  onChange: (value: T) => void
  stacked?: boolean
  /** 外から欄を探すときの目印 */
  className?: string
}) {
  const name = useId()
  const labelId = `${name}-label`
  const className = [
    'choice',
    stacked ? 'choice--stacked' : null,
    touched ? 'is-touched' : 'is-default',
    extraClass ?? null,
  ]
    .filter((part) => part !== null)
    .join(' ')
  // fieldset と legend は grid に並ばない（legend が枠の上に出る）ので、radiogroup の div で同じ意味を持たせる
  return (
    <div role="radiogroup" aria-labelledby={labelId} className={className} data-touched={touched}>
      <span id={labelId} className="field__label">
        {label}
        {value === null ? (
          <span className="visually-hidden">（選んでいない）</span>
        ) : touched ? null : (
          <span className="visually-hidden">（仮の値のまま）</span>
        )}
      </span>
      <span className="choice__options">
        {options.map((option) => (
          <label key={option.value} className="choice__option">
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={option.value === value}
              onChange={() => onChange(option.value)}
            />
            <span className="choice__text">{option.label}</span>
          </label>
        ))}
      </span>
    </div>
  )
}

/** 市区町村の欄に出す字。一覧に無いコードは、自分で打った物だけそのまま出す（見本の架空のコードは出さず、空の欄にする） */
function municipalityText(code: string, touched: boolean): string {
  return describeMunicipality(code) ?? (touched ? code : '')
}

/** 市区町村の欄の下の補足 */
function municipalityNote(code: string, touched: boolean): string {
  if (describeMunicipality(code) !== null) return '税金と社会保険の計算に使います'
  return touched ? '一覧に無いコード' : '税金の計算に使います。空のままでも計算できます'
}

/**
 * 住んでいる市区町村。値は全国地方公共団体コードで持ち、画面には名前だけを出す。
 * 名前の一部を打つと下に候補が出て、選ぶか、名前が 1 件にだけ合えば決まる（決まったときだけ外へ渡す）。
 * 決まらない字のまま離れたら、候補から選ぶよう出す。空のまま離れたら、前の値に戻す。
 *
 * 候補は `<datalist>` を使わず自分で出す。ブラウザごとに出方が違い、選ぶと欄にコードが入って読めなかったため
 */
export function MunicipalityField({
  label,
  touched,
  issue,
  value,
  onChange,
}: BaseProps & { value: string; onChange: (code: string) => void }) {
  const id = useId()
  const listId = `${id}-list`
  // 打っている途中の文字は部品が持ち、コードに直せたときだけ外へ渡す（「横浜」をそのまま保存しない）
  const [text, setText] = useState(() => municipalityText(value, touched))
  // 打った字がまだ 1 件に決まっていないか。理由の行は、打っている途中には出さず、離れたときに出す
  const [unresolved, setUnresolved] = useState(false)
  const [showError, setShowError] = useState(false)
  const [suggestions, setSuggestions] = useState<readonly Municipality[]>([])
  const [activeIndex, setActiveIndex] = useState(-1)
  const [synced, setSynced] = useState(value)
  if (value !== synced) {
    setSynced(value)
    setText(municipalityText(value, touched))
    setUnresolved(false)
    setShowError(false)
    setSuggestions([])
  }

  const suggest = (next: readonly Municipality[]) => {
    setSuggestions(next)
    setActiveIndex(-1)
  }

  const choose = (item: Municipality) => {
    setText(municipalityLabel(item))
    setUnresolved(false)
    setShowError(false)
    suggest([])
    setSynced(item.code)
    onChange(item.code)
  }

  const open = suggestions.length > 0
  const error = showError ? '候補から選んでください（例：横浜市）' : null
  return (
    <FieldRow
      id={id}
      label={label}
      touched={touched}
      error={error ?? issue ?? null}
      note={municipalityNote(value, touched)}
    >
      <input
        id={id}
        type="text"
        role="combobox"
        autoComplete="off"
        className="field__input field__input--municipality"
        placeholder="例：横浜市"
        value={text}
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined}
        aria-invalid={unresolved || Boolean(issue)}
        // 決まった名前が入っているときに押したら、そのまま打ち直せるように全部を選んでおく。
        // 決まらない字が残っているときは、すぐ選べるように候補を出す（「次へ」で止めて欄に戻したときも）
        onFocus={(event) => {
          if (unresolved) suggest(searchMunicipalities(text))
          else event.target.select()
        }}
        onChange={(event) => {
          const next = event.target.value
          setText(next)
          setShowError(false)
          const code = resolveMunicipality(next)
          // 「東京都」のような都道府県だけの字は、続けて市区町村を選べるよう候補を出したままにする
          suggest(code === null || isPrefectureCode(code) ? searchMunicipalities(next) : [])
          setUnresolved(code === null && next.trim() !== '')
          if (code === null) return
          setSynced(code)
          onChange(code)
        }}
        onKeyDown={(event) => {
          // 日本語の変換を決める Enter や矢印では、候補を動かさない
          if (!open || event.nativeEvent.isComposing) return
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            const last = suggestions.length - 1
            const index =
              event.key === 'ArrowDown'
                ? Math.min(activeIndex + 1, last)
                : Math.max(activeIndex - 1, 0)
            setActiveIndex(index)
            document.getElementById(`${listId}-${index}`)?.scrollIntoView({ block: 'nearest' })
          } else if (event.key === 'Enter') {
            const item = suggestions[activeIndex]
            if (item === undefined) return
            event.preventDefault()
            choose(item)
          } else if (event.key === 'Escape') {
            suggest([])
          }
        }}
        onBlur={() => {
          suggest([])
          if (unresolved) {
            setShowError(true)
            return
          }
          setText(municipalityText(value, touched))
        }}
      />
      {open ? (
        <ul className="field__suggestions" id={listId} role="listbox" aria-label={`${label}の候補`}>
          {suggestions.map((item, index) => (
            <li
              key={item.code}
              id={`${listId}-${index}`}
              className="field__suggestion"
              role="option"
              aria-selected={index === activeIndex}
              // 押したときに欄からフォーカスが外れると、選ぶ前に候補が閉じる
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(item)}
            >
              {municipalityLabel(item)}
            </li>
          ))}
        </ul>
      ) : null}
    </FieldRow>
  )
}
