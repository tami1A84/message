// IndexedDB：鍵（公開鍵）ごとに1つのデータベース（platform.safari, flow.receive）。
// 復号したメッセージ、会話、プロフィール、ブロック、書きかけ、送れなかった包みを保存する。
// ログアウトしたら、その鍵のデータベースを消す。

import type { Event } from 'nostr-tools/pure'

export type MessageStatus = 'pending' | 'sent' | 'failed' | 'received'

export interface Reaction {
  /** リアクションの kind:7（rumor）の id。取り消しの kind:5 が指す。 */
  id: string
  content: string
  emojiUrl?: string
  at: number
}

export interface Message {
  id: string // kind:14 の id
  peer: string
  from: string
  created_at: number
  kind: number // 14 か 15
  content: string
  tags: string[][]
  status: MessageStatus
  /** 送ったときの包み。再送は包み直さず、これをそのまま送る。 */
  wraps?: { peer: Event; self: Event }
  /** 自分宛ての写しが、自分の受信用のリレーに届いたか。届いていなければ、あとで送り直す（self-copy.ts）。 */
  selfSent?: boolean
  /** 差出人の公開鍵 → リアクション。1人につき1つ。 */
  reactions?: Record<string, Reaction>
}

export interface Conversation {
  peer: string
  lastAt: number
  lastText: string
  lastFromMe: boolean
  readAt: number
  /** 返信したら通常の一覧へ（知らない差出人から外す）。 */
  replied: boolean
  failed: boolean
  draft?: string
  muted?: boolean
}

export interface Profile {
  pubkey: string
  name?: string
  display_name?: string
  picture?: string
  nip05?: string
  nip05Verified?: boolean
  created_at: number
  fetchedAt: number
}

type Stores = {
  messages: Message
  conversations: Conversation
  profiles: Profile
  wraps: { id: string; at: number }
  meta: { key: string; value: unknown }
}

const KEYS: Record<keyof Stores, string> = {
  messages: 'id',
  conversations: 'peer',
  profiles: 'pubkey',
  wraps: 'id',
  meta: 'key',
}

const dbName = (pubkey: string) => `message-${pubkey}`

let db: IDBDatabase | null = null

export async function openDb(pubkey: string): Promise<void> {
  db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(dbName(pubkey), 1)
    req.onupgradeneeded = () => {
      const d = req.result
      for (const [name, keyPath] of Object.entries(KEYS)) {
        const s = d.createObjectStore(name, { keyPath })
        if (name === 'messages') s.createIndex('peer', 'peer')
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export function closeDb() {
  db?.close()
  db = null
}

export async function deleteDb(pubkey: string): Promise<void> {
  closeDb()
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(dbName(pubkey))
    req.onsuccess = req.onerror = req.onblocked = () => resolve()
  })
}

function tx<S extends keyof Stores>(store: S, mode: IDBTransactionMode) {
  if (!db) throw new Error('db is not open')
  return db.transaction(store, mode).objectStore(store)
}

function wrapReq<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export const getAll = <S extends keyof Stores>(s: S) => wrapReq(tx(s, 'readonly').getAll()) as Promise<Stores[S][]>
export const get = <S extends keyof Stores>(s: S, key: string) =>
  wrapReq(tx(s, 'readonly').get(key)) as Promise<Stores[S] | undefined>
export const put = <S extends keyof Stores>(s: S, value: Stores[S]) => wrapReq(tx(s, 'readwrite').put(value))
export const del = <S extends keyof Stores>(s: S, key: string) => wrapReq(tx(s, 'readwrite').delete(key))

export async function messagesOf(peer: string): Promise<Message[]> {
  const idx = tx('messages', 'readonly').index('peer')
  const all = (await wrapReq(idx.getAll(peer))) as Message[]
  return all.sort((a, b) => a.created_at - b.created_at || a.id.localeCompare(b.id))
}

export async function deleteConversation(peer: string): Promise<void> {
  const msgs = await messagesOf(peer)
  await Promise.all(msgs.map((m) => del('messages', m.id)))
  await del('conversations', peer)
}

export async function getMeta<T>(key: string, fallback: T): Promise<T> {
  const row = await get('meta', key)
  return row ? (row.value as T) : fallback
}

export const setMeta = (key: string, value: unknown) => put('meta', { key, value })
