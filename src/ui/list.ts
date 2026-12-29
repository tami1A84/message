// 会話の一覧（pattern.conversations）。起動したらここ。

import { npubEncode } from 'nostr-tools/nip19'
import { button, h, replaceChildren } from '../lib/dom'
import { icon } from '../lib/icons'
import { listTime, oneLine } from '../lib/format'
import {
  conversationsFor,
  deleteConversations,
  isUnread,
  onChange,
  search,
  state,
  type Filter,
} from '../lib/store'
import type { Conversation } from '../lib/db'
import { EDGE_GUARD, avatar, confirmSheet, homeScreenNotice, nameOf, openMenu } from './common'
import { shareBlocks } from './block'
import { deskMode, tip } from '../lib/desk'
import { canDictate, dictate } from '../lib/dictate'
import { go, openThread, parse, replace } from './router'
import { openCompose } from './compose'

const FILTER_TITLES: Record<Filter, string> = {
  messages: 'メッセージ',
  unknown: '知らない差出人',
  blocked: 'ブロック中',
}

const DELETE_NOTE = 'この端末から削除します。相手の端末からは消えません。'

let filter: Filter = 'messages'
let savedScroll = 0

/** 右に開いている会話か（パソコンで並べているときだけ）。 */
function isOpen(npub: string): boolean {
  if (deskMode() === 'one') return false
  const r = parse()
  return (r.name === 'thread' || r.name === 'details') && r.npub === npub
}

/** 右の会話が替わったら、その行に印を付け直す。 */
export function markOpenRow(root: HTMLElement) {
  for (const a of root.querySelectorAll<HTMLElement>('a.row-inner')) {
    if (isOpen(a.getAttribute('href')!.slice('#/c/'.length))) a.setAttribute('aria-current', 'true')
    else a.removeAttribute('aria-current')
  }
}

/** 開いている会話を消したら、右を空に戻す。 */
function closeDeleted(peers: string[]) {
  if (peers.some((peer) => isOpen(npubEncode(peer)))) replace('#/')
}

export function listScreen(root: HTMLElement) {
  const desk = deskMode() !== 'one'
  if (!desk) document.body.className = ''
  let selecting = false
  const selected = new Set<string>()
  let hits: Set<string> | null = null
  let query = ''

  const list = h('ul', { class: 'list', role: 'list' })
  const title = h('h1', { class: 'title', style: 'margin:0' }, FILTER_TITLES[filter])

  const editButton = button({ class: 'nav glass' }, '編集')
  editButton.addEventListener('click', () => {
    if (selecting) return setSelecting(false)
    openMenu(editButton, [meEntry(), 'separator', { label: 'メッセージを選択', onSelect: () => setSelecting(true) }])
  })

  const filterButton = button({ class: 'nav icon-only glass', 'aria-label': 'フィルター', title: 'フィルター' }, icon('filter'))
  filterButton.addEventListener('click', () =>
    openMenu(
      filterButton,
      [
        { label: 'メッセージ', checked: filter === 'messages', onSelect: () => setFilter('messages') },
        { label: '知らない差出人', checked: filter === 'unknown', onSelect: () => setFilter('unknown') },
        'separator',
        { label: 'ブロック中', checked: filter === 'blocked', onSelect: () => setFilter('blocked') },
      ],
      'end',
    ),
  )

  const searchInput = h('input', {
    type: 'search',
    enterkeyhint: 'search',
    autocapitalize: 'off',
    autocorrect: 'off',
    placeholder: '検索',
    'aria-label': '検索',
  })
  searchInput.addEventListener('input', async () => {
    query = searchInput.value
    hits = query.trim() ? await search(query) : null
    if (query === searchInput.value) draw()
  })
  const mic = canDictate() ? button({ class: 'mic' }, icon('mic')) : null
  if (mic) dictate(searchInput, mic, 'list')
  const searchBox = h('label', { class: 'search glass', title: tip('検索', '/') }, icon('search'), searchInput, mic)
  const composeButton = button(
    { class: 'circle glass', 'aria-label': '新規メッセージ', title: tip('新規メッセージ', 'N'), onclick: () => openCompose() },
    icon('compose'),
  )
  const deleteButton = button({ class: 'nav glass', disabled: true }, '削除')
  deleteButton.addEventListener('click', async () => {
    if (!selected.size) return
    if (await confirmSheet(DELETE_NOTE, `${selected.size}件の会話を削除`)) {
      const peers = [...selected]
      await deleteConversations(peers)
      closeDeleted(peers)
      setSelecting(false)
    }
  })
  // 前からこの端末だけにあるブロックを、共通の一覧に入れる（押したときだけ）
  const share = button({ class: 'text-button' }, 'ほかのアプリでもブロック')
  const shareRow = h('p', { class: 'share-blocks', hidden: true }, share)
  share.addEventListener('click', async () => {
    share.disabled = true
    await shareBlocks()
    share.disabled = false
  })
  const bottom = h('div', { class: 'bottom' })

  function meEntry(): HTMLElement {
    return button(
      {
        class: 'menu-me',
        onclick: (e: Event) => {
          ;(e.currentTarget as HTMLElement).closest<HTMLElement>('[popover]')?.hidePopover()
          go('#/settings')
        },
      },
      avatar(state.me, 'small'),
      h('span', { class: 'name' }, nameOf(state.me)),
    )
  }

  function setFilter(f: Filter) {
    filter = f
    title.textContent = FILTER_TITLES[f]
    draw()
  }

  function setSelecting(on: boolean) {
    selecting = on
    selected.clear()
    editButton.textContent = on ? '完了' : '編集'
    list.classList.toggle('selecting', on)
    draw()
  }

  // 検索欄を作り直すとフォーカスが外れるので、選択の切り替えのときだけ組み直す
  let bottomMode: boolean | null = null
  function drawBottom() {
    deleteButton.disabled = selected.size === 0
    if (bottomMode === selecting) return
    bottomMode = selecting
    replaceChildren(bottom, selecting ? [h('span', { style: 'flex:1' }), deleteButton] : [searchBox, composeButton])
  }

  function draw() {
    const convs = conversationsFor(filter).filter((c) => !hits || hits.has(c.peer))
    replaceChildren(list, convs.map(row))
    shareRow.hidden = filter !== 'blocked' || selecting || !state.blockedHere.size
    drawBottom()
  }

  function row(c: Conversation): HTMLElement {
    const unread = isUnread(c) && !state.blocked.has(c.peer)
    const name = nameOf(c.peer)
    const npub = npubEncode(c.peer)
    const av = avatar(c.peer)
    const lead = selecting
      ? h('span', { class: `select-circle ${selected.has(c.peer) ? 'on' : ''}`, 'aria-hidden': 'true' },
          selected.has(c.peer) ? icon('check') : null)
      : unread
        ? h('span', { class: 'dot', role: 'img', 'aria-label': '未読' })
        : h('span')
    const time = c.failed
      ? h('span', { class: 'failed-mark', role: 'img', 'aria-label': '送信できませんでした' }, '!')
      : h('span', {}, listTime(c.lastAt))
    const inner = h(
      selecting ? 'button' : 'a',
      {
        class: 'row-inner tap',
        href: selecting ? null : `#/c/${npub}`,
        type: selecting ? 'button' : null,
        role: selecting ? 'checkbox' : null,
        'aria-current': !selecting && isOpen(npub) ? 'true' : null,
        'aria-checked': selecting ? String(selected.has(c.peer)) : null,
      },
      lead,
      av,
      h(
        'div',
        { class: 'row-body' },
        h('div', { class: 'row-head' }, h('span', { class: 'row-name' }, name), h('span', { class: 'row-time' }, time, icon('chev'))),
        h('div', { class: 'row-preview' }, oneLine(c.lastText, 200)),
      ),
    )
    const li = h('li', { class: `row ${unread ? 'unread' : ''}`.trim() }, inner)

    if (selecting) {
      inner.addEventListener('click', () => {
        if (selected.has(c.peer)) selected.delete(c.peer)
        else selected.add(c.peer)
        draw()
      })
      return li
    }

    inner.addEventListener('click', (e) => {
      e.preventDefault()
      if (li.dataset.dragged) return
      if (li.classList.contains('swiped')) return closeSwipe(li)
      savedScroll = window.scrollY
      openThread(npub, () => {
        av.style.viewTransitionName = 'peer-avatar'
      })
    })
    attachSwipe(li, inner, async () => {
      if (await confirmSheet(DELETE_NOTE, `${name}さんとの会話を削除`)) await deleteConversations([c.peer])
      else closeSwipe(li)
    })
    return li
  }

  const off = onChange(() => draw())
  replaceChildren(
    root,
    h('header', { class: 'top' }, editButton, title, filterButton),
    h('main', {}, list, shareRow, homeScreenNotice()),
    bottom,
  )
  draw()
  if (!desk) requestAnimationFrame(() => window.scrollTo(0, savedScroll))
  return () => off()
}

function closeSwipe(li: HTMLElement) {
  li.classList.remove('swiped')
  li.querySelector<HTMLElement>('.row-inner')!.style.transform = ''
  li.querySelector('.row-action')?.remove()
}

/** 左スワイプで「削除」（この端末から）。長押しやスワイプでしかできない操作にはしない（選択でも消せる）。 */
function attachSwipe(li: HTMLElement, inner: HTMLElement, onDelete: () => void) {
  let x0 = 0
  let y0 = 0
  let dx = 0
  let tracking = false
  let horizontal: boolean | null = null
  const action = button({ class: 'row-action', onclick: onDelete }, '削除')

  inner.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' || e.clientX < EDGE_GUARD) return
    x0 = e.clientX
    y0 = e.clientY
    dx = 0
    tracking = true
    horizontal = null
  })
  inner.addEventListener('pointermove', (e) => {
    if (!tracking) return
    const mx = e.clientX - x0
    const my = e.clientY - y0
    if (horizontal === null && Math.hypot(mx, my) > 8) horizontal = Math.abs(mx) > Math.abs(my)
    if (!horizontal) return
    dx = Math.min(0, mx)
    if (!li.contains(action)) li.prepend(action)
    inner.style.transition = 'none'
    inner.style.transform = `translateX(${Math.max(dx, -action.offsetWidth * 1.5)}px)`
  })
  const end = () => {
    if (!tracking) return
    tracking = false
    inner.style.transition = ''
    if (horizontal) {
      li.dataset.dragged = '1'
      setTimeout(() => delete li.dataset.dragged, 400)
    }
    if (horizontal && dx < -action.offsetWidth / 2) {
      li.classList.add('swiped')
      inner.style.transform = `translateX(${-action.offsetWidth}px)`
    } else if (horizontal) {
      closeSwipe(li)
    }
  }
  inner.addEventListener('pointerup', end)
  inner.addEventListener('pointercancel', end)
  inner.style.touchAction = 'pan-y'
}
