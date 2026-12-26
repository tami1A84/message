// 隅のゴーストに「これ」と頼まれたとき、いま開いている会話がどれかを答える（foundation.desktop）。
// 聞かれたときだけ答える。中身は渡さず、相手の公開鍵だけ。取り次ぐのは public/here.html で、同じブラウザの外へは出ない。
// ゴーストは ghost.atwig.xyz の src/lib/here.ts。答えの形は、そちらと揃える。

import { isDesktop } from './desk'

/** いま開いているもの。kind と id がなければ、一覧などを開いている */
export interface Opened {
  me: string
  kind?: 'person'
  id?: string
}

/** now は、サインインしていなければ null。 */
export function answerHere(now: () => Opened | null) {
  if (!isDesktop() || typeof BroadcastChannel === 'undefined') return
  /** この窓から離れた時刻。ゴーストは、呼ばれる直前にいた窓かどうかを、これで見分ける */
  let left = 0
  window.addEventListener('blur', () => (left = Date.now()))
  const channel = new BroadcastChannel('twig:here')
  channel.addEventListener('message', (e) => {
    const ask: unknown = e.data?.ask
    if (typeof ask !== 'string') return
    const opened = now()
    if (opened) channel.postMessage({ here: { ask, ...opened, focused: document.hasFocus(), left } })
  })
}
