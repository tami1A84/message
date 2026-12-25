// リレーとの通信（flow.relays, flow.receive）。
// 読み込みは REQ と CLOSE だけ。kind:1059 は相手と自分の受信用のリレーにだけ送り、インデクサーには送らない。

import { SimplePool } from 'nostr-tools/pool'
import type { Event, Filter } from 'nostr-tools'
import { verifyEvent } from 'nostr-tools/pure'
import { isValid as nip05IsValid, queryProfile } from 'nostr-tools/nip05'
import { BLOCKS_KIND } from './blocks'
import { httpsOnly, relayUrl } from './format'
import { ask, type Reached } from './reach'

/**
 * プロフィールや受信用のリレーを探すところ（アグリゲーターリレー）。
 * 1か所だけだと古いイベントが返ることがあるので、まとめて問い合わせ、作者ごとにいちばん新しいものを使う。
 */
export const INDEXER = 'wss://directory.yabu.me'
export const INDEXER_FALLBACK = 'wss://yabu.me'
export const AGGREGATORS = [
  INDEXER,
  INDEXER_FALLBACK,
  'wss://purplepag.es',
  'wss://user.kindpag.es',
  'wss://indexer.coracle.social',
]
/** 自分の受信用のリレーがないときに入れる初期値（オーナーの決定、2026-12-21）。 */
export const DEFAULT_INBOX = 'wss://yabu.me'
export const MAX_INBOX = 3

export const pool = new SimplePool({ enablePing: true, enableReconnect: true })

/** アグリゲーターリレーへまとめて問い合わせる（同じイベントは1つにまとまる）。 */
async function queryIndexer(filter: Filter, maxWait = 4000): Promise<Event[]> {
  return pool.querySync(AGGREGATORS, filter, { maxWait })
}

function newestByAuthor(events: Event[]): Map<string, Event> {
  const out = new Map<string, Event>()
  for (const e of events) {
    const cur = out.get(e.pubkey)
    if (!cur || cur.created_at < e.created_at) out.set(e.pubkey, e)
  }
  return out
}

/** 受信用のリレー（kind:10050）。最新のイベントも返す（知らないタグを残して更新するため）。 */
export async function fetchInbox(pubkey: string): Promise<{ relays: string[]; event: Event | null }> {
  const events = await queryIndexer({ kinds: [10050], authors: [pubkey] })
  const event = newestByAuthor(events).get(pubkey) ?? null
  return { relays: event ? inboxRelays(event) : [], event }
}

export function inboxRelays(event: Event): string[] {
  const out: string[] = []
  for (const t of event.tags) {
    if (t[0] !== 'relay' || !t[1]) continue
    const url = relayUrl(t[1])
    if (url && !out.includes(url)) out.push(url)
  }
  return out.slice(0, MAX_INBOX)
}

export interface RawProfile {
  name?: unknown
  display_name?: unknown
  picture?: unknown
  nip05?: unknown
}

export async function fetchProfiles(pubkeys: string[]): Promise<Map<string, { event: Event; data: RawProfile }>> {
  const out = new Map<string, { event: Event; data: RawProfile }>()
  if (!pubkeys.length) return out
  const events = await queryIndexer({ kinds: [0], authors: pubkeys })
  for (const [pk, event] of newestByAuthor(events)) {
    try {
      const data = JSON.parse(event.content)
      if (data && typeof data === 'object') out.set(pk, { event, data })
    } catch {
      /* 壊れたプロフィールは無視する */
    }
  }
  return out
}

export function cleanProfile(data: RawProfile) {
  const str = (v: unknown) => (typeof v === 'string' && v.length <= 1000 ? v : undefined)
  return {
    name: str(data.name),
    display_name: str(data.display_name),
    picture: httpsOnly(data.picture) ?? undefined,
    nip05: str(data.nip05),
  }
}

/** 連絡先（kind:3）の公開鍵。 */
export async function fetchContacts(pubkey: string): Promise<string[] | null> {
  const events = await queryIndexer({ kinds: [3], authors: [pubkey] })
  const e = newestByAuthor(events).get(pubkey)
  if (!e) return null
  return e.tags.filter((t) => t[0] === 'p' && /^[0-9a-f]{64}$/.test(t[1] ?? '')).map((t) => t[1]!)
}

/** 自分の関係リスト（kind:10002）。ブロックの一覧の置き場所。読めなければ null。 */
export async function fetchOwnRelays(pubkey: string): Promise<{ read: string[]; write: string[] } | null> {
  const { events, reached } = await ask(AGGREGATORS, { kinds: [10002], authors: [pubkey] }, 4000)
  if (!reached) return null
  const e = newestByAuthor(events.filter((x) => x.kind === 10002 && x.pubkey === pubkey && verifyEvent(x))).get(pubkey)
  const read: string[] = []
  const write: string[] = []
  for (const t of e?.tags ?? []) {
    const url = t[0] === 'r' ? relayUrl(t[1]) : null
    if (!url) continue
    if (t[2] !== 'write' && !read.includes(url)) read.push(url)
    if (t[2] !== 'read' && !write.includes(url)) write.push(url)
  }
  return { read: read.slice(0, 10), write: write.slice(0, 10) }
}

/** ブロックの一覧（kind:10000）を、返事をしたリレーの数と一緒に読む。 */
export async function askBlocks(pubkey: string, relays: string[]): Promise<Reached> {
  const got = await ask(relays, { kinds: [BLOCKS_KIND], authors: [pubkey] }, 5000)
  return { ...got, events: got.events.filter((e) => e.kind === BLOCKS_KIND && e.pubkey === pubkey && verifyEvent(e)) }
}

/** カスタム絵文字の一覧（NIP-30）：kind:10030 の emoji タグ → a タグのセットの emoji タグ。同じ名前は先のもの。 */
export async function fetchEmojiList(pubkey: string): Promise<{ name: string; url: string }[] | null> {
  const lists = await queryIndexer({ kinds: [10030], authors: [pubkey] })
  const list = newestByAuthor(lists).get(pubkey)
  if (!list) return []
  const out: { name: string; url: string }[] = []
  const seen = new Set<string>()
  const add = (tags: string[][]) => {
    for (const t of tags) {
      if (t[0] !== 'emoji' || !t[1] || !/^[a-zA-Z0-9_-]+$/.test(t[1]) || seen.has(t[1])) continue
      const url = httpsOnly(t[2])
      if (!url) continue
      seen.add(t[1])
      out.push({ name: t[1], url })
    }
  }
  add(list.tags)
  const refs = list.tags.filter((t) => t[0] === 'a' && t[1]?.startsWith('30030:')).map((t) => t[1]!)
  if (refs.length) {
    const authors = [...new Set(refs.map((r) => r.split(':')[1]!).filter((a) => /^[0-9a-f]{64}$/.test(a)))]
    const dtags = refs.map((r) => r.split(':').slice(2).join(':'))
    const sets = await queryIndexer({ kinds: [30030], authors, '#d': dtags })
    for (const ref of refs) {
      const [, author, ...d] = ref.split(':')
      const set = sets
        .filter((e) => e.pubkey === author && e.tags.find((t) => t[0] === 'd')?.[1] === d.join(':'))
        .sort((a, b) => b.created_at - a.created_at)[0]
      if (set) add(set.tags)
    }
  }
  return out
}

export async function verifyNip05(pubkey: string, nip05: string): Promise<boolean> {
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(nip05) && !/^[^@\s]+\.[^@\s]+$/.test(nip05)) return false
  try {
    return await nip05IsValid(pubkey, (nip05.includes('@') ? nip05 : `_@${nip05}`) as `${string}@${string}`)
  } catch {
    return false
  }
}

export async function lookupNip05(address: string): Promise<string | null> {
  try {
    return (await queryProfile(address))?.pubkey ?? null
  } catch {
    return null
  }
}

/**
 * 送る。1つのリレーでも OK true が返れば true。timeoutMs のあいだ返らなければ false。
 */
export async function publish(relays: string[], event: Event, timeoutMs = 15000): Promise<boolean> {
  if (!relays.length) return false
  const ps = pool.publish(relays, event, { maxWait: timeoutMs })
  const timeout = new Promise<false>((r) => setTimeout(() => r(false), timeoutMs))
  const anyOk = Promise.any(ps).then(() => true as const, () => false as const)
  return Promise.race([anyOk, timeout])
}
