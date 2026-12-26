// 画面に共通する部品：シート、メニュー、アバター、コピー。
// シートは <dialog> と showModal()、メニューは popover（platform.safari）。alert/confirm/prompt は使わない。

import { button, h, replaceChildren } from '../lib/dom'
import { icon } from '../lib/icons'
import { displayName, initial } from '../lib/format'
import { isDesktop } from '../lib/desk'
import { mayLoadPicture, profileOf, state } from '../lib/store'

export interface Sheet {
  dialog: HTMLDialogElement
  body: HTMLElement
  close: () => void
  closed: Promise<void>
}

export function openSheet(
  opts: { title?: string; label?: string; closeLabel?: 'x' | 'やめる' | null; tall?: boolean } = {},
): Sheet {
  const body = h('div', { class: 'sheet-body' })
  const dialog = h('dialog', { class: `sheet glass${opts.tall ? ' tall' : ''}`, 'aria-label': opts.label ?? opts.title ?? null })
  let resolveClosed!: () => void
  const closed = new Promise<void>((r) => (resolveClosed = r))
  const close = () => dialog.close()
  if (opts.title || opts.closeLabel) {
    const closer =
      opts.closeLabel === 'やめる'
        ? button({ class: 'text-button', onclick: close }, 'やめる')
        : opts.closeLabel === null
          ? h('span')
          : button({ class: 'nav icon-only glass', 'aria-label': '閉じる', onclick: close }, icon('close'))
    dialog.append(h('div', { class: 'sheet-head' }, h('span'), h('span', { class: 'title' }, opts.title ?? ''), closer))
  }
  dialog.append(body)
  dialog.addEventListener('close', () => {
    dialog.remove()
    resolveClosed()
  })
  // シートの外（膜）を押したら閉じる
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) {
      const r = dialog.getBoundingClientRect()
      const { clientX: x, clientY: y } = e
      if (x < r.left || x > r.right || y < r.top || y > r.bottom) close()
    }
  })
  document.body.append(dialog)
  dialog.showModal()
  return { dialog, body, close, closed }
}

/** 確認のシート。ボタンは操作の中身を書く（「○○さんをブロック」）。 */
export function confirmSheet(message: string | null, action: string): Promise<boolean> {
  const s = openSheet({ label: action })
  let ok = false
  if (message) s.body.append(h('p', { class: 'sheet-message' }, message))
  s.body.append(
    h(
      'div',
      { class: 'sheet-actions' },
      button({ class: 'primary', onclick: () => ((ok = true), s.close()) }, action),
      button({ class: 'secondary', onclick: () => s.close() }, 'キャンセル'),
    ),
  )
  return s.closed.then(() => ok)
}

/** エラーのときだけ出す1文のシート。 */
export function errorSheet(message: string) {
  const s = openSheet({ label: message })
  s.body.append(
    h('p', { class: 'sheet-message', role: 'alert' }, message),
    button({ class: 'secondary', onclick: () => s.close() }, 'OK'),
  )
}

export type MenuEntry =
  | { label: string; onSelect: () => void; checked?: boolean; destructive?: boolean }
  | 'separator'
  | HTMLElement

/** popover のメニューを、anchor の近くに開く。 */
export function openMenu(anchor: HTMLElement, entries: MenuEntry[], align: 'start' | 'end' = 'start') {
  const menu = h('div', { popover: 'auto', class: 'menu glass', role: 'menu' })
  const hasChecks = entries.some((e) => typeof e === 'object' && 'checked' in e && e.checked !== undefined)
  for (const e of entries) {
    if (e === 'separator') menu.append(h('div', { class: 'menu-sep', role: 'separator' }))
    else if (e instanceof HTMLElement) menu.append(e)
    else
      menu.append(
        button(
          {
            class: 'menu-item',
            role: hasChecks ? 'menuitemradio' : 'menuitem',
            'aria-checked': hasChecks ? String(!!e.checked) : null,
            onclick: () => {
              menu.hidePopover()
              e.onSelect()
            },
          },
          hasChecks ? h('span', { class: 'check' }, e.checked ? icon('check') : null) : null,
          e.label,
        ),
      )
  }
  menu.addEventListener('toggle', (ev) => {
    if ((ev as ToggleEvent).newState === 'closed') menu.remove()
  })
  document.body.append(menu)
  const r = anchor.getBoundingClientRect()
  const gap = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--gap-sm')) || 8
  menu.style.top = `${r.bottom + gap}px`
  if (align === 'start') menu.style.left = `${r.left}px`
  else menu.style.right = `${document.documentElement.clientWidth - r.right}px`
  menu.showPopover()
  return menu
}

/** アバター：写真 → なければ灰色の円に頭文字。知らない人の写真は読み込まない。 */
export function avatar(pubkey: string, size: '' | 'header' | 'detail' | 'small' = ''): HTMLElement {
  const el = h('span', { class: `avatar ${size}`.trim(), 'aria-hidden': 'true' })
  fillAvatar(el, pubkey)
  return el
}

export function fillAvatar(el: HTMLElement, pubkey: string) {
  const p = profileOf(pubkey)
  const name = displayName(pubkey, p)
  const fallback = () => replaceChildren(el, initial(name).toUpperCase())
  if (p?.picture && mayLoadPicture(pubkey)) {
    const img = h('img', {
      src: p.picture,
      alt: '',
      // 自分のアイコンは端末にキャッシュしてあるので、すぐ読む
      loading: pubkey === state.me ? 'eager' : 'lazy',
      decoding: 'async',
      referrerpolicy: 'no-referrer',
    })
    img.addEventListener('error', fallback, { once: true })
    replaceChildren(el, img)
  } else {
    fallback()
  }
}

export function nameOf(pubkey: string): string {
  return displayName(pubkey, profileOf(pubkey))
}

/** コピーしたら、その場に「コピーしました」と短く出す。 */
export async function copyText(text: string, near: HTMLElement) {
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    errorSheet('コピーできませんでした。')
    return
  }
  const label = near.getAttribute('aria-label')
  const live = h('span', { class: 'visually-hidden', role: 'status' }, 'コピーしました')
  document.body.append(live)
  const tip = h('span', { class: 'meta', 'aria-hidden': 'true' }, 'コピーしました')
  near.after(tip)
  setTimeout(() => {
    tip.remove()
    live.remove()
    if (label) near.setAttribute('aria-label', label)
  }, 1500)
}

/** 画面の左端20px以内で始まった横の動きはスワイプにしない（Safari の戻るに譲る）。 */
export const EDGE_GUARD = 20

const HOME_NOTICE_KEY = 'message.home-notice-dismissed'

/**
 * Safari のタブで開いているときだけ、ホーム画面への追加を一度だけ案内する（foundation.family、platform.safari）。
 * 閉じたら、その端末では二度と出さない。
 */
export function homeScreenNotice(): HTMLElement | null {
  if (isDesktop()) return null // Safari の共有メニューの案内なので、パソコンでは出さない
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone === true
  if (standalone || !window.matchMedia('(display-mode: browser)').matches) return null
  try {
    if (localStorage.getItem(HOME_NOTICE_KEY)) return null
  } catch {
    /* 保存できない環境では、案内を出すだけにする */
  }
  const notice = h(
    'aside',
    { class: 'notice home-notice', role: 'note' },
    h('span', {}, 'Safariの共有メニューから「ホーム画面に追加」すると、通知が届き、データが消えにくくなります。'),
    button(
      {
        class: 'text-button',
        onclick: () => {
          try {
            localStorage.setItem(HOME_NOTICE_KEY, '1')
          } catch {
            /* 次に開いたときも案内が出るだけ */
          }
          notice.remove()
        },
      },
      '閉じる',
    ),
  )
  return notice
}
