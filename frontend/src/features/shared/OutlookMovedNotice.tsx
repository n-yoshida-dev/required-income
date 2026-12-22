/**
 * 年が明けて、見込みの年収を今の年収に移したことの知らせ（SPEC §5「年が明けたときの見込み」。T40）。
 *
 * どのタブを開いても目に入るよう、3 つの画面とも、保存を開けなかった知らせ（`StartOwn.tsx`）と同じ所に出す。
 * 「閉じる」を押すまで出し続ける（見ないまま消えないように。閉じると移した結果を保存し、次からは出ない）。
 * 閉じるときに端末に書けなければ、知らせを残し、同じ所で書けなかったことを言う
 */

import type { LifePlan, OutlookMove } from '../../domain/plan/types'
import { outlookMovedText } from './outlookMovedText'
import { SAVE_FAILED_LEAD } from './saveFailedText'

/** 知らせと「閉じる」。移した物が無ければ何も出さない */
export function OutlookMovedNotice({
  plan,
  moves,
  closeFailed,
  onClose,
}: {
  plan: Pick<LifePlan, 'adults' | 'baseYearMonth'>
  moves: readonly OutlookMove[]
  /** 閉じようとして、端末に書けなかった */
  closeFailed: boolean
  onClose: () => void
}) {
  const text = outlookMovedText(plan, moves)
  if (text === null) return null
  return (
    <div className="moved">
      <div className="moved__text">
        <p role="status">{text}</p>
        {closeFailed ? <p role="alert">{SAVE_FAILED_LEAD}。次に開いたときも知らせます</p> : null}
      </div>
      <button type="button" className="moved__close" onClick={onClose}>
        閉じる
      </button>
    </div>
  )
}
