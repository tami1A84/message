// 起動：保存した会話をすぐ出し（500ms以内）、それからリレーに新着を取りに行く（platform.safari）。

import { decode } from 'nostr-tools/nip19'
import './app.css'
import './desktop.css'
import { deskMode, onDeskChange } from './lib/desk'
import { button, h, replaceChildren } from './lib/dom'
import { followKeyboard } from './lib/keyboard'
import { answerHere, type Opened } from './lib/here'
import { currentPubkey } from './lib/keys'
import { watchOtherTabs } from './lib/other-tab'
import { defaultInbox, inboxPromptShown, markInboxPromptShown, onChange, saveInbox, start, state } from './lib/store'
import { startShortcuts } from './lib/shortcuts'
import { openSheet } from './ui/common'
import { detailsScreen } from './ui/details'
import { listScreen, markOpenRow } from './ui/list'
import { initRouter, parse, replace, type Route } from './ui/router'
import { settingsScreen } from './ui/settings'
import { followSigner } from './ui/other-signin'
import { signinScreen } from './ui/signin'
import { threadScreen } from './ui/thread'

const app = document.getElementById('app')!
let cleanup: (() => void) | void

// パソコンでは、左に会話の一覧、右に会話を並べる（foundation.desktop）。一覧は出したまま、右だけを替える
const listPane = h('div', { class: 'pane pane--list' })
const mainPane = h('div', { class: 'pane pane--main' })
let listCleanup: (() => void) | undefined
let desk = false

function arrange(next: boolean) {
  if (next === desk) return
  desk = next
  listCleanup?.()
  listCleanup = undefined
  if (desk) {
    document.documentElement.dataset.desk = 'two'
    replaceChildren(app, listPane, mainPane)
    listCleanup = listScreen(listPane)
  } else {
    delete document.documentElement.dataset.desk
    replaceChildren(app)
  }
}

function render(route: Route) {
  cleanup?.()
  cleanup = undefined
  arrange(deskMode() !== 'one')
  const root = desk ? mainPane : app
  if (desk) {
    mainPane.dataset.screen = route.name
    markOpenRow(listPane)
  }
  if (route.name === 'thread') cleanup = threadScreen(root, route)
  else if (route.name === 'details') cleanup = detailsScreen(root, route)
  else if (route.name === 'settings') cleanup = settingsScreen(root)
  else if (desk) {
    document.body.className = ''
    replaceChildren(root, h('p', { class: 'pane-empty' }, '会話が選択されていません'))
  } else cleanup = listScreen(root)
}

function startDesk() {
  onDeskChange(() => {
    if (desk !== (deskMode() !== 'one')) render(parse())
  })
  const list = () => (desk ? listPane : app)
  startShortcuts({
    list: () => (list().querySelector('.list') ? { area: list(), rows: '.row-inner' } : null),
    opens: () => desk && !listPane.querySelector('.selecting'),
    back: () => (desk ? mainPane : app).querySelector<HTMLElement>('.top [aria-label="戻る"]'),
    search: () => list().querySelector<HTMLElement>('.search input'),
    create: () => list().querySelector<HTMLElement>('[aria-label="新規メッセージ"]'),
    covers: 'dialog[open], [popover], .react-layer',
  })
}

/** 自分の受信用のリレーがないとき、サインインのあと一度だけ出す。押したときにだけ送る。 */
async function maybeAskInbox() {
  if (!state.myInbox || state.myInbox.length || (await inboxPromptShown())) return
  await markInboxPromptShown()
  const s = openSheet({ title: '受信用のリレーを設定', closeLabel: 'x' })
  const error = h('p', { class: 'sheet-error', role: 'alert' })
  const set = button({ class: 'primary' }, '受信用のリレーを設定')
  set.addEventListener('click', async () => {
    set.disabled = true
    error.textContent = ''
    try {
      if (await saveInbox([defaultInbox])) return s.close()
    } catch {
      /* 下で1文を出す */
    }
    error.textContent = '設定できませんでした。もう一度お試しください。'
    set.disabled = false
  })
  s.body.append(
    h('div', { class: 'item' }, h('span', { class: 'mono' }, defaultInbox)),
    error,
    set,
    button({ class: 'secondary', onclick: () => s.close() }, 'あとで'),
  )
}

/** 隅のゴーストに答える、いま開いている会話。相手の情報を開いているときも、その相手。 */
function opened(): Opened | null {
  const me = currentPubkey()
  if (!me) return null
  const route = parse()
  if (route.name !== 'thread' && route.name !== 'details') return { me }
  try {
    const d = decode(route.npub)
    return d.type === 'npub' ? { me, kind: 'person', id: d.data } : { me }
  } catch {
    return { me }
  }
}

async function signedIn(pubkey: string) {
  await start(pubkey)
  initRouter(render)
  startDesk()
  const off = onChange(() => {
    if (state.myInbox !== null) {
      off()
      void maybeAskInbox()
    }
  })
}

async function boot() {
  followKeyboard()
  followSigner()
  watchOtherTabs(currentPubkey)
  const me = currentPubkey()
  if (me) return signedIn(me)
  // 鍵がなければ、サインインのあとでリンクの会話を開く
  const wanted = location.hash
  signinScreen(async (pubkey) => {
    await signedIn(pubkey)
    replace(wanted.startsWith('#/c/') ? wanted : `#/`)
  })
}

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  void navigator.serviceWorker.register('/sw.js')
}

answerHere(opened)
void boot()
