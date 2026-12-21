// カスタム絵文字の一覧のシート（flow.emoji, pattern.reactions）。読むだけ。編集の画面は作らない。

import { button, h, replaceChildren } from '../lib/dom'
import { emojiByUse, refreshEmojiList } from '../lib/store'
import { openSheet } from './common'

export function openEmojiSheet(onPick: (name: string, url: string) => void) {
  const s = openSheet({ title: '絵文字', closeLabel: 'やめる' })
  const grid = h('div', { class: 'emoji-grid' })
  const draw = () =>
    replaceChildren(
      grid,
      emojiByUse().map((e) =>
        button(
          {
            'aria-label': e.name,
            onclick: () => {
              s.close()
              onPick(e.name, e.url)
            },
          },
          h('img', { src: e.url, alt: `:${e.name}:`, loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' }),
        ),
      ),
    )
  draw()
  s.body.append(grid)
  // 一覧を取り直す。読めなかったときは、保存した一覧のまま「読み直す」を出す。
  const retry = button({ class: 'text-button' }, '読み直す')
  const reload = async () => {
    retry.remove()
    if (await refreshEmojiList()) draw()
    else s.body.append(retry)
  }
  retry.addEventListener('click', () => void reload())
  void reload()
}
