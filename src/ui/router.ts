// 画面の切り替え（foundation.composition, foundation.motion）。
// #/ 一覧、#/c/<npub> 会話、#/c/<npub>/info 相手の情報、#/settings 鍵とリレー。
// 進むときは右から、戻るときは逆向き。Safari のスワイプで戻ったとき（popstate）は View Transition を重ねない。

import { deskMode } from '../lib/desk'

export type Route =
  | { name: 'list' }
  | { name: 'thread'; npub: string }
  | { name: 'details'; npub: string }
  | { name: 'settings' }

export type Screen = (root: HTMLElement, route: Route) => (() => void) | void

export function parse(hash = location.hash): Route {
  const path = hash.replace(/^#/, '') || '/'
  let m = path.match(/^\/c\/(npub1[02-9ac-hj-np-z]+)\/info$/)
  if (m) return { name: 'details', npub: m[1]! }
  m = path.match(/^\/c\/(npub1[02-9ac-hj-np-z]+)$/)
  if (m) return { name: 'thread', npub: m[1]! }
  if (path === '/settings') return { name: 'settings' }
  return { name: 'list' }
}

const depth = (): number => (history.state as { depth?: number } | null)?.depth ?? 0

let render: (route: Route) => void = () => {}
let uiBack = false

type VT = { startViewTransition?: (cb: () => void) => { finished: Promise<void> } }

function withTransition(dir: 'forward' | 'back' | null, fn: () => void) {
  const doc = document as Document & VT
  // パソコンで並べているあいだは、右だけが替わるので、画面を押し出す動きは付けない（foundation.desktop）
  if (!dir || !doc.startViewTransition || deskMode() !== 'one') {
    fn()
    return
  }
  document.documentElement.dataset.nav = dir
  const t = doc.startViewTransition(fn)
  void t.finished.finally(() => delete document.documentElement.dataset.nav)
}

export function initRouter(fn: (route: Route) => void) {
  render = fn
  window.addEventListener('popstate', () => {
    const dir = uiBack ? 'back' : null
    uiBack = false
    withTransition(dir, () => render(parse()))
  })
  history.replaceState({ depth: 0 }, '', location.hash || '#/')
  render(parse())
}

/** 新しい画面へ進む（右から押し出す）。 */
export function go(hash: string, before?: () => void) {
  if (location.hash === hash) return
  withTransition('forward', () => {
    before?.()
    history.pushState({ depth: depth() + 1 }, '', hash)
    render(parse())
  })
}

/**
 * 会話を開く。パソコンで並べて見ているあいだに別の会話へ移るときは、置き換える
 * （一つずつ履歴に残すと、戻るのに何度も押すことになるため）。
 */
export function openThread(npub: string, before?: () => void) {
  const hash = `#/c/${npub}`
  if (deskMode() === 'one') go(hash, before)
  else if (parse().name === 'list') go(hash)
  else if (location.hash !== hash) replace(hash)
}

/** 戻るボタン。履歴がなければ一覧へ置き換える。 */
export function back(fallback = '#/') {
  if (depth() > 0) {
    uiBack = true
    history.back()
  } else {
    withTransition('back', () => {
      history.replaceState({ depth: 0 }, '', fallback)
      render(parse())
    })
  }
}

/** 遷移なしで置き換える（サインインのあとなど）。 */
export function replace(hash: string) {
  history.replaceState({ depth: depth() }, '', hash)
  render(parse())
}
