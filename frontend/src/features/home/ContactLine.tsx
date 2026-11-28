/**
 * 「ながめる」のいちばん下に置く、不具合や気づいたことの知らせ先（T29）。
 * 行き先は公開の側のリポジトリの Issues（`data/app/links.json`）。押すと別のタブで開く（入れた数字は送らない）。
 */

import links from '../../data/app/links.json'

/** 知らせ先の 1 行。目立たせず、添える字（ink-soft の小さい字）で置く */
export function ContactLine() {
  return (
    <p className="home__contact">
      おかしな動きや気づいたことは、
      <a href={links.issuesUrl} target="_blank" rel="noopener noreferrer">
        GitHub で知らせてください
      </a>
    </p>
  )
}
