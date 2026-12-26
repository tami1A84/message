// 1人との会話（pattern.thread）。

import { decode } from 'nostr-tools/nip19'
import { button, h, replaceChildren } from '../lib/dom'
import { icon } from '../lib/icons'
import { separatorTime } from '../lib/format'
import type { Message } from '../lib/db'
import {
  deleteMessage,
  getDraft,
  isUnknownSender,
  loadProfiles,
  markRead,
  messagesOf,
  onChange,
  peerInbox,
  peerInboxKnown,
  resend,
  sendText,
  setDraft,
  state,
} from '../lib/store'
import { avatar, confirmSheet, nameOf, openSheet } from './common'
import { block } from './block'
import { bubbleContent, reactionsLabel, reactionsView } from './bubble'
import { openReactions } from './reactions'
import { openEmojiSheet } from './emoji'
import { isDesktop, tip } from '../lib/desk'
import { back, go, type Route } from './router'

const GROUP_GAP = 5 * 60 // 同じ人が5分以内に続けて送った吹き出しは1つのまとまり
const SEPARATOR_GAP = 60 * 60 // 1時間以上あいたら日時の区切り
const PAGE = 120

export function threadScreen(root: HTMLElement, route: Route) {
  if (route.name !== 'thread') return
  let peer: string
  try {
    const d = decode(route.npub)
    if (d.type !== 'npub') throw new Error()
    peer = d.data
  } catch {
    go('#/')
    return
  }
  document.body.className = ''
  state.openPeer = peer
  void loadProfiles([peer])

  const headerAvatar = avatar(peer, 'header')
  headerAvatar.style.viewTransitionName = 'peer-avatar'
  const capsuleName = h('span', { class: 'name' }, nameOf(peer))
  const capsule = button(
    { class: 'capsule glass', onclick: () => go(`#/c/${route.npub}/info`) },
    capsuleName,
    icon('chev'),
  )
  const header = h(
    'header',
    { class: 'top' },
    button({ class: 'nav icon-only glass back', 'aria-label': '戻る', onclick: () => back() }, icon('back')),
    h('div', { class: 'peer' }, headerAvatar, capsule),
    h('span'),
  )
  // 遷移が終わったら名前を外す（同時に2つの要素へ付けない）
  setTimeout(() => (headerAvatar.style.viewTransitionName = ''), 1000)

  const thread = h('main', { class: 'thread' })
  const bottom = h('div', { class: 'bottom' })
  const jump = h(
    'div',
    { class: 'jump', hidden: true },
    button({ class: 'circle glass', 'aria-label': '最新のメッセージへ', onclick: () => scrollToEnd(true) }, icon('down')),
  )

  // ── 入力欄 ──
  const textarea = h('textarea', {
    rows: 1,
    placeholder: 'メッセージ',
    'aria-label': 'メッセージ',
    autocapitalize: 'sentences',
  })
  const sendButton = button({ class: 'send', 'aria-label': '送信', title: tip('送信', 'Ctrl+Enter') }, icon('up'))
  const composer = h('div', { class: 'composer glass' }, textarea)
  const plusButton = button(
    {
      class: 'circle glass',
      'aria-label': 'カスタム絵文字',
      title: 'カスタム絵文字',
      onclick: () =>
        openEmojiSheet((name) => {
          insertAtCursor(`:${name}:`)
        }),
    },
    icon('plus'),
  )

  function insertAtCursor(text: string) {
    const { selectionStart: s, selectionEnd: e, value } = textarea
    textarea.value = value.slice(0, s) + text + value.slice(e)
    textarea.selectionStart = textarea.selectionEnd = s + text.length
    textarea.focus()
    onInput()
  }

  let draftTimer = 0
  function onInput() {
    autosize()
    const has = textarea.value.trim().length > 0
    if (has && !composer.contains(sendButton)) composer.append(sendButton)
    if (!has) sendButton.remove()
    clearTimeout(draftTimer)
    draftTimer = window.setTimeout(() => void setDraft(peer, textarea.value), 400)
  }

  function autosize() {
    textarea.style.height = 'auto'
    textarea.style.height = `${textarea.scrollHeight}px`
  }

  textarea.addEventListener('input', onInput)
  sendButton.addEventListener('click', () => void send())
  // パソコンでは Ctrl+Enter でも送る。Enter は改行のまま（foundation.desktop）
  textarea.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey) || e.isComposing || !isDesktop()) return
    e.preventDefault()
    void send()
  })
  // 送るのは送信ボタンだけ。ボタンを押してもキーボードを閉じない。
  sendButton.addEventListener('pointerdown', (e) => e.preventDefault())

  async function send() {
    const text = textarea.value
    if (!text.trim()) return
    const doc = document as Document & { startViewTransition?: (cb: () => Promise<void>) => unknown }
    const run = async () => {
      composer.style.viewTransitionName = ''
      textarea.value = ''
      onInput()
      void setDraft(peer, '')
      const msg = await sendText(peer, text)
      sendingId = msg.id
      await draw()
      scrollToEnd(false)
    }
    if (doc.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      composer.style.viewTransitionName = 'sending'
      doc.startViewTransition(run)
    } else {
      await run()
    }
    textarea.focus()
  }

  // 入力欄を作り直すとフォーカスが外れるので、中身が変わるときだけ組み直す
  let bottomKey = ''
  function drawBottom() {
    const key = `${state.blocked.has(peer)}|${peerInboxKnown(peer)}|${state.emojiList.length > 0}`
    if (key === bottomKey) return
    bottomKey = key
    if (state.blocked.has(peer)) return replaceChildren(bottom)
    if (peerInboxKnown(peer) === 'no') {
      replaceChildren(bottom, h('p', { class: 'composer-note' }, 'この相手はまだ受け取りの設定をしていません'))
      return
    }
    replaceChildren(bottom, state.emojiList.length ? plusButton : null, composer)
  }

  // ── 吹き出し ──
  let shown = PAGE
  let knownIds = new Set<string>()
  let firstDraw = true
  let sendingId: string | null = null

  async function draw() {
    const all = await messagesOf(peer)
    const msgs = all.slice(-shown)
    const nearEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - window.innerHeight
    const arrivedIds = firstDraw ? new Set<string>() : new Set(msgs.filter((m) => !knownIds.has(m.id)).map((m) => m.id))
    knownIds = new Set(all.map((m) => m.id))

    const nodes: Node[] = []
    if (msgs.length === all.length) nodes.push(h('p', { class: 'meta' }, 'Nostr\n暗号化済み'))
    const lastMine = [...msgs].reverse().find((m) => m.from === state.me)
    msgs.forEach((m, i) => {
      const prev = msgs[i - 1]
      const next = msgs[i + 1]
      const sep = !prev || m.created_at - prev.created_at >= SEPARATOR_GAP
      if (sep) nodes.push(h('p', { class: 'meta' }, separatorTime(m.created_at)))
      const first = sep || prev!.from !== m.from || m.created_at - prev!.created_at > GROUP_GAP
      const nextBreaks =
        !next || next.from !== m.from || next.created_at - m.created_at > GROUP_GAP || next.created_at - m.created_at >= SEPARATOR_GAP
      nodes.push(messageView(m, first, nextBreaks, arrivedIds.has(m.id) && m.from !== state.me))
      if (m === lastMine && m === msgs[msgs.length - 1]) {
        if (m.status === 'sent') nodes.push(h('p', { class: 'status' }, '送信済み'))
      }
      if (m.status === 'failed') nodes.push(h('p', { class: 'status error' }, '送信できませんでした'))
    })
    if (lastMine && lastMine !== msgs[msgs.length - 1] && lastMine.status === 'sent') {
      // 「送信済み」は自分の最後の吹き出しの下にだけ
      const idx = nodes.findIndex((n) => (n as HTMLElement).dataset?.id === lastMine.id)
      if (idx >= 0) nodes.splice(idx + 1, 0, h('p', { class: 'status' }, '送信済み'))
    }
    if (isUnknownSender(peer) && !state.blocked.has(peer) && msgs.length) {
      nodes.push(
        h(
          'div',
          { class: 'notice' },
          h('span', {}, '連絡先にない差出人です'),
          button({ class: 'text-button', onclick: () => void blockPeer() }, `${nameOf(peer)}さんをブロック`),
        ),
      )
    }
    replaceChildren(thread, nodes)
    sendingId = null
    capsuleName.textContent = nameOf(peer)
    drawBottom()

    if (firstDraw) {
      firstDraw = false
      // 開いたら、アニメーションなしで最後のメッセージの位置から始める
      requestAnimationFrame(() => scrollToEnd(false))
    } else if (arrivedIds.size) {
      if (nearEnd) requestAnimationFrame(() => scrollToEnd(true))
      else jump.hidden = false
    }
    void markRead(peer)
  }

  function messageView(m: Message, first: boolean, tail: boolean, arrived: boolean): HTMLElement {
    const mine = m.from === state.me
    const content = bubbleContent(m)
    if (sendingId === m.id) content.style.viewTransitionName = 'sending'
    const classes = ['msg', mine ? 'mine' : 'theirs']
    if (first) classes.push('first')
    if (tail && content.classList.contains('bubble')) classes.push('tail')
    if (m.status === 'pending') classes.push('pending')
    if (arrived) classes.push('arrived')
    const reactions = reactionsView(m)
    if (reactions) classes.push('reacted')
    const el = h('div', { class: classes.join(' '), 'data-id': m.id }, content)
    if (reactions) {
      el.append(reactions, h('span', { class: 'visually-hidden' }, reactionsLabel(m)))
    }
    if (m.status === 'failed') {
      el.append(
        button(
          { class: 'failed-button', 'aria-label': '送信できませんでした', onclick: () => failedSheet(m) },
          h('span', { class: 'failed-mark', 'aria-hidden': 'true' }, '!'),
        ),
      )
    }
    attachPress(el, content, m)
    return el
  }

  function failedSheet(m: Message) {
    const s = openSheet({ label: '送信できませんでした' })
    s.body.append(
      h(
        'div',
        { class: 'sheet-actions' },
        button({ class: 'primary', onclick: () => (s.close(), void resend(m.id)) }, 'もう一度送信'),
        button({ class: 'secondary', onclick: () => (s.close(), void deleteMessage(m.id)) }, '削除'),
      ),
    )
  }

  /** 長押し、またはリンク以外の場所のタップで、リアクションの列とメニュー。 */
  function attachPress(el: HTMLElement, content: HTMLElement, m: Message) {
    let timer = 0
    let opened = false
    content.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).closest('a')) return
      opened = false
      timer = window.setTimeout(() => {
        opened = true
        openReactions(el, m)
      }, 450)
    })
    const cancel = () => clearTimeout(timer)
    content.addEventListener('pointerup', cancel)
    content.addEventListener('pointercancel', cancel)
    content.addEventListener('pointermove', (e) => {
      if (Math.abs(e.movementX) + Math.abs(e.movementY) > 6) cancel()
    })
    content.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('a') || opened) return
      // マウスで文字を選んだだけのときは、開かない
      if (isDesktop() && getSelection()?.isCollapsed === false) return
      openReactions(el, m)
    })
    content.addEventListener('contextmenu', (e) => {
      if (!isDesktop()) e.preventDefault()
    })
  }

  async function blockPeer() {
    if (await confirmSheet(null, `${nameOf(peer)}さんをブロック`)) {
      void block(peer)
      back()
    }
  }

  function scrollToEnd(smooth: boolean) {
    jump.hidden = true
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: smooth ? 'smooth' : 'instant' })
  }

  // 古いメッセージは、先頭までスクロールしたら端末から足す。見ている位置を動かさない。
  let loadingOlder = false
  async function onScroll() {
    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) jump.hidden = true
    if (loadingOlder || window.scrollY > 80) return
    const total = (await messagesOf(peer)).length
    if (shown >= total) return
    loadingOlder = true
    const before = document.documentElement.scrollHeight
    shown += PAGE
    await draw()
    window.scrollTo(0, window.scrollY + document.documentElement.scrollHeight - before)
    loadingOlder = false
  }
  window.addEventListener('scroll', onScroll, { passive: true })

  // 入力欄の高さ（最後の吹き出しが隠れないように）
  const ro = new ResizeObserver(() => {
    document.documentElement.style.setProperty('--composer-h', `${bottom.offsetHeight}px`)
  })
  ro.observe(bottom)

  const off = onChange((p) => {
    if (!p || p === peer) void draw()
  })

  replaceChildren(root, header, thread, jump, bottom)
  void getDraft(peer).then((d) => {
    if (d && !textarea.value) {
      textarea.value = d
      onInput()
    }
  })
  void draw()
  void peerInbox(peer).then(() => drawBottom())

  return () => {
    off()
    ro.disconnect()
    window.removeEventListener('scroll', onScroll)
    clearTimeout(draftTimer)
    void setDraft(peer, textarea.value)
    state.openPeer = null
    document.documentElement.style.removeProperty('--composer-h')
  }
}
