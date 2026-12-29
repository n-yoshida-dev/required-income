/**
 * 項目名の横に置く「i」のボタン。押すか、マウスを乗せると、その項目の短い補足を行の下に重ねて出す。
 *
 * - 補足は下の物を動かさない（重ねて出す）。知りたい人だけが開けばよい文に使い、入力に欠かせない文は欄の下に出す
 * - スマホは押すと出て、もう一度押すか、ほかの所を押すと閉じる。Escape でも閉じる
 * - `button` でなく `span` にしているのは、見本の「計画」（入力の束 `fieldset` が止まっている）でも読めるようにするため
 * - iPhone の Safari は、ボタンを押してもフォーカスが移らないことがあるので、閉じるのに `onBlur` だけを頼らない
 */

import { useEffect, useId, useRef, useState } from 'react'

type Props = {
  /** どの項目の補足か（読み上げの名前「年収（額面）の説明」に使う） */
  label: string
  /** 補足の文 */
  text: string
}

/** 項目名の横の「i」 */
export function InfoTip({ label, text }: Props) {
  const id = useId()
  const buttonRef = useRef<HTMLSpanElement>(null)
  const [hovered, setHovered] = useState(false)
  const [pinned, setPinned] = useState(false)
  const open = hovered || pinned

  useEffect(() => {
    if (!open) return
    const close = () => {
      setHovered(false)
      setPinned(false)
    }
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && buttonRef.current?.contains(event.target)) return
      close()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close()
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  // 押して出した補足は、もう一度押すと閉じる（マウスを乗せたままでも）
  const toggle = () => {
    if (pinned) setHovered(false)
    setPinned(!pinned)
  }

  return (
    <>
      <span
        ref={buttonRef}
        role="button"
        tabIndex={0}
        className="info"
        aria-label={`${label}の説明`}
        aria-expanded={open}
        aria-describedby={open ? id : undefined}
        // 指で触ったときも pointerenter が出るので、マウスのときだけ「乗せた」とみなす
        onPointerEnter={(event) => {
          if (event.pointerType === 'mouse') setHovered(true)
        }}
        onPointerLeave={() => setHovered(false)}
        onClick={toggle}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' && event.key !== ' ') return
          event.preventDefault()
          toggle()
        }}
        onBlur={() => setPinned(false)}
      >
        <span className="info__mark" aria-hidden="true">
          i
        </span>
      </span>
      {open ? (
        <span id={id} role="tooltip" className="info__text">
          {text}
        </span>
      ) : null}
    </>
  )
}
