// 相手の情報（pattern.details）。

import { decode, npubEncode } from 'nostr-tools/nip19'
import { button, h, replaceChildren } from '../lib/dom'
import { icon } from '../lib/icons'
import { middleEllipsis } from '../lib/format'
import { onFamilyDomain } from '../lib/keys'
import { loadProfiles, onChange, profileOf, setMuted, state } from '../lib/store'
import { block, unblock } from './block'
import { avatar, confirmSheet, copyText, nameOf } from './common'
import { back, go, type Route } from './router'

export function detailsScreen(root: HTMLElement, route: Route) {
  if (route.name !== 'details') return
  let peer: string
  try {
    const d = decode(route.npub)
    if (d.type !== 'npub') throw new Error()
    peer = d.data
  } catch {
    go('#/')
    return
  }
  document.body.className = 'grouped'
  void loadProfiles([peer])
  const npub = npubEncode(peer)
  const page = h('main', { class: 'grouped-page' })

  function draw() {
    const p = profileOf(peer)
    const name = nameOf(peer)
    const inContacts = state.contacts?.has(peer) ?? false
    const blocked = state.blocked.has(peer)
    const conv = state.conversations.get(peer)

    const copyButton = button({ class: 'round', 'aria-label': 'Nostr IDをコピー', title: 'Nostr IDをコピー' }, icon('copy'))
    copyButton.addEventListener('click', () => void copyText(npub, copyButton))
    const actions = h(
      'div',
      { class: 'hero-actions' },
      // このアプリから kind:3 は書かない。「連絡先」の追加のリンクを開く。
      inContacts
        ? null
        : h(
            'a',
            {
              class: 'round',
              'aria-label': '連絡先に追加',
              title: '連絡先に追加',
              href: `${onFamilyDomain() ? 'https://contact.atwig.xyz' : 'https://www.ncontacts.xyz'}/#/add/${npub}`,
              target: '_blank',
              rel: 'noopener noreferrer',
            },
            icon('userPlus'),
          ),
      copyButton,
    )

    const mute = h('input', { type: 'checkbox', switch: true, 'aria-label': '通知を非表示' }) as HTMLInputElement
    mute.checked = !!conv?.muted
    mute.disabled = !conv
    mute.addEventListener('change', () => void setMuted(peer, mute.checked))

    const blockLabel = blocked ? 'ブロックを解除' : `${name}さんをブロック`
    const blockButton = button(
      {
        class: 'item destructive',
        onclick: async () => {
          if (blocked) return unblock(peer)
          if (await confirmSheet(null, blockLabel)) await block(peer)
        },
      },
      blockLabel,
    )

    replaceChildren(
      page,
      h(
        'section',
        { class: 'hero' },
        avatar(peer, 'detail'),
        h('h1', { class: 'name' }, name),
        p?.nip05 && p.nip05Verified ? h('span', { class: 'sub' }, p.nip05.replace(/^_@/, '')) : null,
        actions,
      ),
      h(
        'section',
        { class: 'surface' },
        h('div', { class: 'item' }, h('span', { class: 'grow' }, 'Nostr ID'), h('span', { class: 'value' }, middleEllipsis(npub))),
      ),
      h('section', { class: 'surface' }, h('label', { class: 'item' }, h('span', { class: 'grow' }, '通知を非表示'), mute)),
      h('section', { class: 'surface' }, blockButton),
    )
  }

  const off = onChange(() => draw())
  replaceChildren(
    root,
    h(
      'header',
      { class: 'top' },
      button({ class: 'nav icon-only glass', 'aria-label': '戻る', onclick: () => back(`#/c/${route.npub}`) }, icon('back')),
      h('span'),
      h('span'),
    ),
    page,
  )
  draw()
  window.scrollTo(0, 0)
  return () => off()
}
