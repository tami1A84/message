// 新規メッセージのシート（pattern.compose）。宛先は1人だけ。

import { decode, npubEncode } from 'nostr-tools/nip19'
import { button, h, replaceChildren } from '../lib/dom'
import { icon } from '../lib/icons'
import { loadProfiles, onChange, peerInbox, profileOf, sendText, state } from '../lib/store'
import { lookupNip05 } from '../lib/relays'
import { avatar, nameOf, openSheet } from './common'
import { isDesktop, tip } from '../lib/desk'
import { openThread } from './router'

const MAX_SUGGESTIONS = 30

function parseRecipient(raw: string): string | null {
  const s = raw.trim().replace(/^nostr:/, '')
  if (/^(npub1|nprofile1)/.test(s)) {
    try {
      const d = decode(s)
      if (d.type === 'npub') return d.data
      if (d.type === 'nprofile') return d.data.pubkey
    } catch {
      return null
    }
  }
  return null
}

const looksLikeAddress = (s: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s.trim())

export function openCompose() {
  const s = openSheet({ title: '新規メッセージ', closeLabel: 'x', tall: true })
  let to: string | null = null
  let error = ''
  // 連絡先は端末に保存してあるものを使う（開いている間に増えたら、一覧も描き直す）
  const contacts = () => [...(state.contacts ?? [])]
  void loadProfiles(contacts().slice(0, 500))

  const input = h('input', {
    type: 'text',
    autocapitalize: 'off',
    autocorrect: 'off',
    spellcheck: 'false',
    enterkeyhint: 'next',
    'aria-label': '宛先',
    id: 'compose-to',
  })
  const field = h('div', { class: 'to-field glass' })
  const suggestions = h('ul', { class: 'suggestions', role: 'listbox', 'aria-label': '候補' })
  const errorLine = h('p', { class: 'sheet-error', role: 'alert' })
  const bottom = h('div', { class: 'compose-bottom' })

  const textarea = h('textarea', { rows: 1, placeholder: 'メッセージ', 'aria-label': 'メッセージ', autocapitalize: 'sentences' })
  const sendButton = button({ class: 'send', 'aria-label': '送信', title: tip('送信', 'Ctrl+Enter') }, icon('up'))
  sendButton.addEventListener('pointerdown', (e) => e.preventDefault())
  const composer = h('div', { class: 'composer glass' }, textarea)
  textarea.addEventListener('input', () => {
    textarea.style.height = 'auto'
    textarea.style.height = `${textarea.scrollHeight}px`
    drawSend()
  })

  textarea.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey) || e.isComposing || !isDesktop()) return
    e.preventDefault()
    if (composer.contains(sendButton)) sendButton.click()
  })

  function drawSend() {
    const ok = !!to && textarea.value.trim().length > 0
    if (ok && !composer.contains(sendButton)) composer.append(sendButton)
    if (!ok) sendButton.remove()
  }

  async function choose(pubkey: string) {
    to = pubkey
    error = ''
    input.value = ''
    void loadProfiles([pubkey])
    draw()
    const relays = await peerInbox(pubkey, true)
    if (to !== pubkey) return
    if (!relays) replaceChildren(bottom, h('p', { class: 'composer-note' }, 'この相手はまだ受け取りの設定をしていません'))
    else {
      replaceChildren(bottom, composer)
      textarea.focus()
    }
    drawSend()
  }

  async function resolveTyped() {
    const v = input.value.trim()
    if (!v) return
    const pk = parseRecipient(v)
    if (pk) return choose(pk)
    if (looksLikeAddress(v)) {
      const found = await lookupNip05(v)
      if (found) return choose(found)
      error = '見つかりませんでした'
      draw()
    }
  }

  input.addEventListener('input', () => {
    error = ''
    const pk = parseRecipient(input.value)
    if (pk) return void choose(pk)
    drawSuggestions()
    errorLine.textContent = ''
  })
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      void resolveTyped()
    } else if (e.key === 'Backspace' && !input.value && to) {
      to = null
      draw()
    }
  })

  function suggestionRow(pk: string) {
    const p = profileOf(pk)
    return h(
      'li',
      { role: 'option' },
      button(
        { class: 'suggestion', onclick: () => void choose(pk) },
        avatar(pk),
        h(
          'span',
          { style: 'display:grid;min-width:0' },
          h('span', {}, nameOf(pk)),
          p?.nip05 && p.nip05Verified ? h('span', { class: 'sub' }, p.nip05.replace(/^_@/, '')) : null,
        ),
      ),
    )
  }

  function drawSuggestions() {
    if (to) return replaceChildren(suggestions)
    const q = input.value.trim().toLowerCase()
    const list = contacts()
      .filter((pk) => {
        if (!q) return true
        const p = profileOf(pk)
        return [p?.display_name, p?.name, p?.nip05, npubEncode(pk)].some((v) => v?.toLowerCase().includes(q))
      })
      .slice(0, MAX_SUGGESTIONS)
    replaceChildren(suggestions, list.map(suggestionRow))
  }

  function openContactList() {
    const cs = openSheet({ title: '連絡先', closeLabel: 'x', tall: true })
    const ul = h('ul', { class: 'suggestions' })
    replaceChildren(
      ul,
      contacts().map((pk) => {
        const li = suggestionRow(pk)
        li.querySelector('button')!.addEventListener('click', () => cs.close())
        return li
      }),
    )
    cs.body.append(ul)
  }

  function draw() {
    const add = button({ class: 'add', 'aria-label': '連絡先から選ぶ', onclick: openContactList }, icon('plus'))
    replaceChildren(
      field,
      h('label', { for: 'compose-to' }, '宛先:'),
      to ? button({ class: 'to-chip', onclick: () => ((to = null), draw(), input.focus()) }, nameOf(to)) : null,
      to ? null : input,
      add,
    )
    errorLine.textContent = error
    if (!to) replaceChildren(bottom)
    drawSuggestions()
  }

  sendButton.addEventListener('click', async () => {
    const peer = to
    const text = textarea.value
    if (!peer || !text.trim()) return
    await sendText(peer, text)
    s.close()
    openThread(npubEncode(peer))
  })

  s.body.append(field, errorLine, suggestions, bottom)
  draw()
  const off = onChange(() => drawSuggestions())
  void s.closed.then(off)
  // 開いたら宛先の欄にフォーカス（キーボードを出す）
  input.focus()
}
