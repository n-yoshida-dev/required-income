// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Month } from '../../../src/domain/plan/types'
import {
  IntegerField,
  MoneyField,
  YearMonthField,
} from '../../../src/features/shared/fields/Fields'

// 既定値のままの欄を押すと中が空になり、打った数字だけが入る（本人の指摘：押して打つと、元の数字に足されていた）

afterEach(cleanup)

/** 生まれ年の欄（整数）を描き、入力欄と onChange を返す */
function renderYear(touched: boolean) {
  const onChange = vi.fn()
  render(
    <IntegerField
      label="生まれ年"
      touched={touched}
      value={1980}
      onChange={onChange}
      unit="年"
      min={1900}
      max={2100}
    />,
  )
  return { input: screen.getByRole<HTMLInputElement>('textbox'), onChange }
}

describe('既定値のままの数値の欄', () => {
  it('押すと中が空になり、既定値は薄い字（placeholder）で残る', () => {
    const { input } = renderYear(false)
    expect(input.value).toBe('1980')
    fireEvent.focus(input)
    expect(input.value).toBe('')
    expect(input.placeholder).toBe('1980')
  })

  it('押してから 1 字ずつ打つと、打った数字だけが入る（画面と同じく、親が値と直した印を持つ）', () => {
    /** 計画のページと同じく、打った値を受け取って直した印を付ける親 */
    function Holder() {
      const [state, setState] = useState({ value: 1980, touched: false })
      return (
        <IntegerField
          label="生まれ年"
          touched={state.touched}
          value={state.value}
          onChange={(value) => setState({ value, touched: true })}
          unit="年"
          min={1900}
          max={2100}
        />
      )
    }
    render(<Holder />)
    const input = screen.getByRole<HTMLInputElement>('textbox')
    fireEvent.focus(input)
    for (const typed of ['1', '19', '196', '1968']) {
      fireEvent.change(input, { target: { value: typed } })
    }
    expect(input.value).toBe('1968')
    fireEvent.blur(input)
    expect(input.value).toBe('1968')
  })

  it('打たずに離れると、既定値に戻り、値は変わらない', () => {
    const { input, onChange } = renderYear(false)
    fireEvent.focus(input)
    fireEvent.blur(input)
    expect(input.value).toBe('1980')
    expect(onChange).not.toHaveBeenCalled()
  })

  it('金額の欄も同じ（万円の見せ方のまま薄い字で残る）', () => {
    const onChange = vi.fn()
    render(<MoneyField label="手取り" touched={false} value={12_000_000} onChange={onChange} />)
    const input = screen.getByRole<HTMLInputElement>('textbox')
    fireEvent.focus(input)
    expect(input.value).toBe('')
    expect(input.placeholder).toBe('1,200')
  })
})

describe('読めない打ちかけが残った欄', () => {
  it('押し直しても打ちかけは消えない（直してもらう物を残す）', () => {
    const { input, onChange } = renderYear(false)
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: '199' } })
    fireEvent.blur(input)
    expect(input.value).toBe('199')
    fireEvent.focus(input)
    expect(input.value).toBe('199')
    expect(onChange).not.toHaveBeenCalled()
  })

  it('年月の年も同じ', () => {
    render(
      <YearMonthField
        label="生まれ年"
        touched={false}
        value={{ year: 2041, month: 4 }}
        onChange={vi.fn()}
        minYear={1900}
        maxYear={2100}
      />,
    )
    const input = screen.getByRole<HTMLInputElement>('textbox')
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: '20' } })
    fireEvent.blur(input)
    fireEvent.focus(input)
    expect(input.value).toBe('20')
  })
})

describe('消している途中の数字（T34）', () => {
  /** 計画のページと同じく、打った値を受け取って持つ親。最後に受け取った値を外から見られるようにする */
  function renderHeldMoney(initial: number, touched: boolean) {
    const received: number[] = []
    function Holder() {
      const [state, setState] = useState({ value: initial, touched })
      return (
        <MoneyField
          label="生活費"
          perMonth
          touched={state.touched}
          value={state.value}
          onChange={(value) => {
            received.push(value)
            setState({ value, touched: true })
          }}
        />
      )
    }
    render(<Holder />)
    return { input: screen.getByRole<HTMLInputElement>('textbox'), received }
  }

  it('「30」を消して空にすると、途中の 3 ではなく 30 に戻して渡し、離れると欄も 30 に戻る', () => {
    const { input, received } = renderHeldMoney(300_000, true)
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: '3' } })
    expect(received.at(-1)).toBe(30_000)
    fireEvent.change(input, { target: { value: '' } })
    // 空のあいだも、計算と保存は欄に入ったときの 30 万円で続く（打ちかけの空は消さない）
    expect(received.at(-1)).toBe(300_000)
    expect(input.value).toBe('')
    expect(input.getAttribute('aria-invalid')).toBe('true')
    fireEvent.blur(input)
    expect(input.value).toBe('30')
    expect(input.getAttribute('aria-invalid')).toBe('false')
    expect(received.at(-1)).toBe(300_000)
  })

  it('読めない字のまま離れても、欄に入ったときの値に戻る', () => {
    const { input, received } = renderHeldMoney(300_000, true)
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: '2' } })
    fireEvent.change(input, { target: { value: '2あ' } })
    fireEvent.blur(input)
    expect(input.value).toBe('30')
    expect(received.at(-1)).toBe(300_000)
  })

  it('見本の値のままの欄を押して、打ってから消して離れると、見本の値に戻る', () => {
    const { input, received } = renderHeldMoney(300_000, false)
    fireEvent.focus(input)
    expect(input.value).toBe('')
    fireEvent.change(input, { target: { value: '5' } })
    fireEvent.change(input, { target: { value: '' } })
    fireEvent.blur(input)
    expect(input.value).toBe('30')
    expect(received.at(-1)).toBe(300_000)
  })

  describe('既定値のままの欄に打って消したとき（T48）', () => {
    /** 直した印も持つ親。`onRestore` で印を外す */
    function renderMarked(touched: boolean) {
      const seen = { value: 300_000, touched }
      function Holder() {
        const [state, setState] = useState({ value: 300_000, touched })
        const take = (value: number, mark: boolean) => {
          Object.assign(seen, { value, touched: mark })
          setState({ value, touched: mark })
        }
        return (
          <MoneyField
            label="生活費"
            {...state}
            onChange={(value) => take(value, true)}
            onRestore={(value) => take(value, false)}
          />
        )
      }
      render(<Holder />)
      return { input: screen.getByRole<HTMLInputElement>('textbox'), seen }
    }
    const type = (input: HTMLInputElement, ...texts: string[]) => {
      fireEvent.focus(input)
      for (const value of texts) fireEvent.change(input, { target: { value } })
      fireEvent.blur(input)
    }

    it('値が戻り、直した印も外れる。途中で既定値と同じ数を通っても同じ', () => {
      const { input, seen } = renderMarked(false)
      type(input, '5', '')
      expect(seen).toEqual({ value: 300_000, touched: false })
      type(input, '3', '30', '')
      expect(seen).toEqual({ value: 300_000, touched: false })
      expect(input.value).toBe('30')
    })

    it('同じ額を打って離れたら、直した印は付いたまま', () => {
      const { input, seen } = renderMarked(false)
      type(input, '3', '30')
      expect(seen).toEqual({ value: 300_000, touched: true })
      // もう自分の数字なので、あとで消して離れても印は外れない
      type(input, '3', '')
      expect(seen).toEqual({ value: 300_000, touched: true })
    })
  })

  it('範囲の外の数は欄に残して直してもらうが、計算と保存は欄に入ったときの値に戻す', () => {
    const received: number[] = []
    function Holder() {
      const [value, setValue] = useState(40)
      return (
        <IntegerField
          label="年齢"
          touched
          value={value}
          onChange={(next) => {
            received.push(next)
            setValue(next)
          }}
          unit="歳"
          min={0}
          max={120}
        />
      )
    }
    render(<Holder />)
    const input = screen.getByRole<HTMLInputElement>('textbox')
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: '15' } })
    fireEvent.change(input, { target: { value: '150' } })
    expect(received).toEqual([15, 40])
    fireEvent.blur(input)
    expect(input.value).toBe('150')
    expect(input.getAttribute('aria-invalid')).toBe('true')
  })

  it('年月の年も、消して空のまま離れると、欄に入ったときの年に戻る（月はそのまま）', () => {
    const received: { year: number; month: number }[] = []
    function Holder() {
      const [value, setValue] = useState<{ year: number; month: Month }>({ year: 2041, month: 4 })
      return (
        <YearMonthField
          label="買う年"
          touched
          value={value}
          onChange={(next) => {
            received.push(next)
            setValue(next)
          }}
          minYear={1900}
          maxYear={2100}
        />
      )
    }
    render(<Holder />)
    const input = screen.getByRole<HTMLInputElement>('textbox')
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: '2045' } })
    fireEvent.change(input, { target: { value: '204' } })
    expect(received.at(-1)).toEqual({ year: 2041, month: 4 })
    fireEvent.change(input, { target: { value: '' } })
    fireEvent.blur(input)
    expect(input.value).toBe('2041')
    expect(received.at(-1)).toEqual({ year: 2041, month: 4 })
  })
})

describe('自分で直した数値の欄', () => {
  it('押しても中は消えない（1 字だけ直せる）', () => {
    const { input } = renderYear(true)
    fireEvent.focus(input)
    expect(input.value).toBe('1980')
    expect(input.placeholder).toBe('')
  })
})

describe('年月の欄の年', () => {
  /** 年月の欄を描き、年の入力欄と onChange を返す */
  function renderYearMonth(touched: boolean) {
    const onChange = vi.fn()
    render(
      <YearMonthField
        label="生まれ年"
        touched={touched}
        value={{ year: 2041, month: 4 }}
        onChange={onChange}
        minYear={1900}
        maxYear={2100}
      />,
    )
    return { input: screen.getByRole<HTMLInputElement>('textbox'), onChange }
  }

  it('既定値のままなら、押すと空になり、打った年だけが入る（月はそのまま）', () => {
    const { input, onChange } = renderYearMonth(false)
    fireEvent.focus(input)
    expect(input.value).toBe('')
    expect(input.placeholder).toBe('2041')
    fireEvent.change(input, { target: { value: '2047' } })
    expect(onChange).toHaveBeenLastCalledWith({ year: 2047, month: 4 })
  })

  it('既定値のままで打たずに離れると、元の年に戻る', () => {
    const { input, onChange } = renderYearMonth(false)
    fireEvent.focus(input)
    fireEvent.blur(input)
    expect(input.value).toBe('2041')
    expect(onChange).not.toHaveBeenCalled()
  })

  it('直した欄は、押しても消えない', () => {
    const { input } = renderYearMonth(true)
    fireEvent.focus(input)
    expect(input.value).toBe('2041')
  })
})
