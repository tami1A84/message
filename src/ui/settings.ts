// 「鍵とリレー」（pattern.settings）。ここだけは Nostr の用語を使ってよい。

import { nsecEncode, npubEncode } from 'nostr-tools/nip19'
import { button, h, replaceChildren, saveFile } from '../lib/dom'
import { icon } from '../lib/icons'
import { middleEllipsis, relayUrl, shortNpub } from '../lib/format'
import { backupCurrent, exportSecretHex, signOut } from '../lib/keys'
import { forgetContactPictures, forgetMyAvatar } from '../lib/avatar-cache'
import { MAX_INBOX } from '../lib/relays'
import { loadProfiles, onChange, saveInbox, state, wipe } from '../lib/store'
import { avatar, confirmSheet, copyText, errorSheet, nameOf, openSheet } from './common'
import { back } from './router'

export function settingsScreen(root: HTMLElement) {
  document.body.className = 'grouped'
  void loadProfiles([state.me])
  const npub = npubEncode(state.me)
  const page = h('main', { class: 'grouped-page' })
  let editing: string[] | null = null
  let saving = false
  let saveError = ''

  function draw() {
    const relays = editing ?? state.myInbox ?? []
    const changed = editing !== null && editing.join() !== (state.myInbox ?? []).join()

    const copyButton = button({ class: 'item action', 'aria-label': 'Nostr IDをコピー' }, icon('copy'), 'Nostr IDをコピー')
    copyButton.addEventListener('click', () => void copyText(npub, copyButton))

    const relayRows = relays.map((r) =>
      h(
        'div',
        { class: 'item' },
        h('span', { class: 'grow mono' }, middleEllipsis(r, 28, 8)),
        button(
          {
            class: 'text-button',
            'aria-label': `${r} を削除`,
            onclick: () => {
              editing = relays.filter((x) => x !== r)
              draw()
            },
          },
          '削除',
        ),
      ),
    )
    let addRow: HTMLElement | null = null
    if (relays.length < MAX_INBOX) {
      const input = h('input', {
        type: 'url',
        inputmode: 'url',
        placeholder: 'wss://',
        autocapitalize: 'off',
        autocorrect: 'off',
        spellcheck: 'false',
        enterkeyhint: 'done',
        'aria-label': 'リレーを追加',
      })
      const add = () => {
        const url = relayUrl(input.value)
        if (!url) {
          saveError = 'wss:// で始まるアドレスを入れてください。'
          return draw()
        }
        saveError = ''
        if (!relays.includes(url)) editing = [...relays, url]
        draw()
      }
      input.addEventListener('keydown', (e) => e.key === 'Enter' && add())
      addRow = h('div', { class: 'item' }, input, button({ class: 'text-button', onclick: add }, '追加'))
    }
    const saveButton = changed
      ? button(
          {
            class: 'primary',
            disabled: saving || relays.length === 0,
            onclick: async () => {
              saving = true
              saveError = ''
              draw()
              try {
                const ok = await saveInbox(relays)
                if (ok) editing = null
                else saveError = '保存できませんでした。もう一度お試しください。'
              } catch {
                saveError = '保存できませんでした。もう一度お試しください。'
              }
              saving = false
              draw()
            },
          },
          '保存',
        )
      : null

    replaceChildren(
      page,
      h(
        'section',
        { class: 'surface' },
        h('div', { class: 'item' }, avatar(state.me, 'small'), h('span', { class: 'grow' }, nameOf(state.me))),
        h('div', { class: 'item' }, h('span', { class: 'grow' }, 'Nostr ID'), h('span', { class: 'value' }, middleEllipsis(npub))),
        copyButton,
      ),
      h('h2', { class: 'surface-title' }, '受信用のリレー'),
      h('section', { class: 'surface' }, relayRows, addRow),
      saveError ? h('p', { class: 'sheet-error', role: 'alert' }, saveError) : null,
      saveButton,
      // 隠した入り口から入っているときは、この端末に鍵がない
      backupCurrent()
        ? h(
            'section',
            { class: 'surface' },
            button({ class: 'item action', onclick: saveBackup }, 'バックアップを保存'),
            button({ class: 'item action', onclick: () => void exportKey() }, '秘密鍵を書き出す'),
          )
        : null,
      h('section', { class: 'surface' }, button({ class: 'item destructive', onclick: () => void logout() }, 'サインアウト')),
    )
  }

  /** 鍵のバックアップのファイル（ほかのアプリと同じ形）。中の鍵は、パスキーがないと開けない。 */
  function saveBackup() {
    const info = backupCurrent()
    if (!info) return errorSheet('保存できませんでした。もう一度お試しください。')
    const name = `message-backup-${shortNpub(info.pubkey).replace('…', '-')}.json`
    try {
      saveFile(new File([JSON.stringify(info, null, 2)], name, { type: 'application/json' }))
    } catch {
      errorSheet('保存できませんでした。もう一度お試しください。')
    }
  }

  async function exportKey() {
    if (!(await confirmSheet('秘密鍵を知っている人は、あなたとしてメッセージを読み書きできます。', '秘密鍵を書き出す')))
      return
    let nsec: string
    try {
      const hex = await exportSecretHex()
      nsec = nsecEncode(new Uint8Array(hex.match(/../g)!.map((b) => parseInt(b, 16))))
    } catch {
      errorSheet('書き出せませんでした。もう一度お試しください。')
      return
    }
    const s = openSheet({ title: '秘密鍵', closeLabel: 'x' })
    const copy = button({ class: 'secondary' }, 'コピー')
    copy.addEventListener('click', () => void copyText(nsec, copy))
    s.body.append(h('p', { class: 'mono', style: 'white-space:normal;overflow-wrap:anywhere;margin:0' }, nsec), copy)
    void s.closed.then(() => (nsec = ''))
  }

  async function logout() {
    if (!(await confirmSheet('この端末に保存したメッセージも消えます。', 'サインアウト'))) return
    const me = state.me
    signOut()
    await wipe(me)
    await forgetMyAvatar()
    await forgetContactPictures()
    location.replace(`${location.pathname}#/`)
    location.reload()
  }

  const off = onChange(() => draw())
  replaceChildren(
    root,
    h(
      'header',
      { class: 'top' },
      button({ class: 'nav icon-only glass', 'aria-label': '戻る', onclick: () => back() }, icon('back')),
      h('h1', { class: 'title', style: 'margin:0' }, '鍵とリレー'),
      h('span'),
    ),
    page,
  )
  draw()
  window.scrollTo(0, 0)
  return () => off()
}
