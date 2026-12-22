// 起動：保存した会話をすぐ出し（500ms以内）、それからリレーに新着を取りに行く（platform.safari）。

import './app.css'
import { button, h } from './lib/dom'
import { followKeyboard } from './lib/keyboard'
import { currentPubkey } from './lib/keys'
import { defaultInbox, inboxPromptShown, markInboxPromptShown, onChange, saveInbox, start, state } from './lib/store'
import { openSheet } from './ui/common'
import { detailsScreen } from './ui/details'
import { listScreen } from './ui/list'
import { initRouter, replace, type Route } from './ui/router'
import { settingsScreen } from './ui/settings'
import { signinScreen } from './ui/signin'
import { threadScreen } from './ui/thread'

const app = document.getElementById('app')!
let cleanup: (() => void) | void

function render(route: Route) {
  cleanup?.()
  if (route.name === 'thread') cleanup = threadScreen(app, route)
  else if (route.name === 'details') cleanup = detailsScreen(app, route)
  else if (route.name === 'settings') cleanup = settingsScreen()
  else cleanup = listScreen()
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

async function signedIn(pubkey: string) {
  await start(pubkey)
  initRouter(render)
  const off = onChange(() => {
    if (state.myInbox !== null) {
      off()
      void maybeAskInbox()
    }
  })
}

async function boot() {
  followKeyboard()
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

void boot()
