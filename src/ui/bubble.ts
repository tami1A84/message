// 吹き出しの中身。本文はテキストとして描き、リンクとカスタム絵文字は要素を組み立てる（innerHTML は使わない）。

import { h } from '../lib/dom'
import { isShortEmojiOnly, splitBody } from '../lib/format'
import type { Message } from '../lib/db'
import { KIND_FILE } from '../lib/nip17'
import { isUnknownSender, state } from '../lib/store'
import { nameOf } from './common'

/** 受け取った kind:14 の emoji タグにある名前だけを画像にする。知らない差出人は文字のまま。 */
function emojiMapFor(msg: Message): Map<string, string> | null {
  if (msg.from !== state.me && isUnknownSender(msg.peer)) return null
  const map = new Map<string, string>()
  for (const t of msg.tags) {
    if (t[0] === 'emoji' && t[1] && t[2]?.startsWith('https:')) map.set(t[1], t[2])
  }
  return map
}

export function customEmojiImg(name: string, url: string): HTMLElement {
  const img = h('img', {
    class: 'cemoji',
    src: url,
    alt: `:${name}:`,
    loading: 'lazy',
    decoding: 'async',
    referrerpolicy: 'no-referrer',
  })
  // 読めなければ :名前: の文字のまま
  img.addEventListener('error', () => img.replaceWith(document.createTextNode(`:${name}:`)), { once: true })
  return img
}

export function bubbleContent(msg: Message): HTMLElement {
  if (msg.kind === KIND_FILE) return h('div', { class: 'bubble file' }, '写真')
  if (isShortEmojiOnly(msg.content)) return h('div', { class: 'big-emoji' }, msg.content.trim())
  const el = h('div', { class: 'bubble' })
  for (const p of splitBody(msg.content, emojiMapFor(msg))) {
    if (p.type === 'text') el.append(p.text)
    else if (p.type === 'link')
      el.append(h('a', { href: p.href, target: '_blank', rel: 'noopener noreferrer' }, p.text))
    else el.append(customEmojiImg(p.name, p.url))
  }
  return el
}

export function reactionsView(msg: Message): HTMLElement | null {
  const entries = Object.entries(msg.reactions ?? {})
  if (!entries.length) return null
  const wrap = h('div', { class: 'reactions' })
  const unknown = isUnknownSender(msg.peer)
  for (const [who, r] of entries) {
    const mine = who === state.me
    const face =
      r.emojiUrl && (mine || !unknown) && /^:[a-zA-Z0-9_-]+:$/.test(r.content)
        ? customEmojiImg(r.content.slice(1, -1), r.emojiUrl)
        : document.createTextNode(r.content || '♡')
    wrap.append(
      h(
        'span',
        { class: `reaction ${mine ? 'mine-reaction' : ''}`.trim(), 'aria-hidden': 'true' },
        face,
      ),
    )
  }
  return wrap
}

export function reactionsLabel(msg: Message): string {
  return Object.entries(msg.reactions ?? {})
    .map(([who, r]) => `${who === state.me ? 'あなた' : `${nameOf(who)}さん`}が${r.content || '♡'}`)
    .join('、')
}
