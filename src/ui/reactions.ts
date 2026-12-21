// リアクション（pattern.reactions）。吹き出しを浮かせ、上にリアクションの列、下にメニュー。

import { button, h } from '../lib/dom'
import { icon } from '../lib/icons'
import type { Message } from '../lib/db'
import { deleteMessage, emojiByUse, isUnknownSender, react, state } from '../lib/store'
import { confirmSheet, copyText, errorSheet } from './common'
import { bubbleContent, customEmojiImg } from './bubble'
import { openEmojiSheet } from './emoji'

const DEFAULTS = ['♡', '👍', '👎', '😂', '‼', '❓']

export function openReactions(msgEl: HTMLElement, m: Message) {
  const mine = m.from === state.me
  const current = m.reactions?.[state.me]?.content
  const rect = msgEl.getBoundingClientRect()
  const layer = h('div', { class: 'react-layer', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'リアクション' })
  const close = () => {
    layer.remove()
    document.removeEventListener('keydown', onKey)
  }
  const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close()
  document.addEventListener('keydown', onKey)
  layer.addEventListener('click', (e) => e.target === layer && close())

  const choose = async (content: string, url?: string) => {
    close()
    try {
      await react(m.id, content, url)
    } catch {
      errorSheet('リアクションを送信できませんでした。')
    }
  }

  // ハート → よく使う順のカスタム絵文字で6つまで。一覧がなければ既定の6つ。
  const custom = isUnknownSender(m.peer) ? [] : emojiByUse()
  const row = h('div', { class: 'react-row glass', role: 'toolbar', 'aria-label': 'リアクション' })
  const items: { content: string; url?: string; label: string }[] = custom.length
    ? [{ content: '♡', label: 'ハート' }, ...custom.slice(0, 5).map((e) => ({ content: `:${e.name}:`, url: e.url, label: e.name }))]
    : DEFAULTS.map((d) => ({ content: d, label: d }))
  for (const it of items) {
    row.append(
      button(
        {
          class: current === it.content ? 'on' : '',
          'aria-label': it.label,
          'aria-pressed': String(current === it.content),
          onclick: () => void choose(it.content, it.url),
        },
        it.url ? customEmojiImg(it.content.slice(1, -1), it.url) : it.content,
      ),
    )
  }
  if (custom.length) {
    row.append(
      button(
        {
          'aria-label': 'すべての絵文字',
          onclick: () => {
            close()
            openEmojiSheet((name, url) => void choose(`:${name}:`, url))
          },
        },
        icon('plus'),
      ),
    )
  }

  const floating = h('div', { class: `msg ${mine ? 'mine' : 'theirs'} tail` }, bubbleContent(m))
  const menu = h(
    'div',
    { class: 'react-menu glass', role: 'menu' },
    m.content
      ? button(
          {
            class: 'menu-item',
            role: 'menuitem',
            onclick: async (e: Event) => {
              await copyText(m.content, e.currentTarget as HTMLElement)
              setTimeout(close, 600)
            },
          },
          'コピー',
        )
      : null,
    button(
      {
        class: 'menu-item',
        role: 'menuitem',
        onclick: async () => {
          close()
          if (await confirmSheet('この端末から削除します。相手の端末からは消えません。', 'この端末から削除'))
            await deleteMessage(m.id)
        },
      },
      'この端末から削除',
    ),
  )
  const stack = h('div', { class: 'react-stack' }, row, floating, menu)
  stack.style.setProperty('--align', mine ? 'end' : 'start')
  layer.append(stack)
  document.body.append(layer)

  // 吹き出しの位置に合わせ、画面からはみ出さないように置く
  const top = rect.top - row.offsetHeight - parseFloat(getComputedStyle(stack).rowGap || '0')
  const maxTop = window.innerHeight - stack.offsetHeight - 16
  stack.style.top = `${Math.max(16, Math.min(top, maxTop))}px`
  row.querySelector('button')?.focus()
}
