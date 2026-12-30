// アプリの状態と、リレーとの同期。画面はここを読み、change を聞いて描き直す。

import type { Event } from 'nostr-tools/pure'
import * as db from './db'
import { BlockBook, changeBlocks, parsePrivate, takeEvent, emptyBlocks } from './blocks'
import type { Conversation, Message, Profile } from './db'
import {
  KIND_CHAT,
  KIND_DELETION,
  KIND_FILE,
  KIND_REACTION,
  KIND_WRAP,
  cannotOpen,
  isUserCancel,
  makeRumor,
  peerOf,
  unwrap,
  wrapFor,
  type Rumor,
} from './nip17'
import { openOwn, sealOwn, signer } from './keys'
import { otherPubkey, type CannotOpen } from './signer'
import { cacheContactPictures, cacheMyAvatar } from './avatar-cache'
import { selfCopiesToResend } from './self-copy'
import {
  AGGREGATORS,
  DEFAULT_INBOX,
  INDEXER_FALLBACK,
  MAX_INBOX,
  askBlocks,
  cleanProfile,
  fetchContacts,
  fetchEmojiList,
  fetchInbox,
  fetchOwnRelays,
  fetchProfiles,
  pool,
  publish,
  verifyNip05,
} from './relays'

export interface EmojiItem {
  name: string
  url: string
}

type Listener = (peer?: string) => void

const TWO_DAYS = 2 * 24 * 60 * 60
const PROFILE_TTL = 6 * 60 * 60 * 1000

export const state = {
  me: '',
  profiles: new Map<string, Profile>(),
  conversations: new Map<string, Conversation>(),
  contacts: null as Set<string> | null,
  /** 隠す人：@twig のアプリで共通の一覧と、まだこの端末だけにいる人 */
  blocked: new Set<string>(),
  /** まだ共通の一覧に入っていない、この端末だけのブロック */
  blockedHere: new Set<string>(),
  /** null は「まだ分からない」、[] は「設定がない」。 */
  myInbox: null as string[] | null,
  peerInbox: new Map<string, { relays: string[]; at: number }>(),
  emojiList: [] as EmojiItem[],
  emojiUsage: {} as Record<string, number>,
  /** 開いている会話。そこの新着は既読にする。 */
  openPeer: null as string | null,
}

const listeners = new Set<Listener>()
export function onChange(fn: Listener): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
function emit(peer?: string) {
  for (const fn of listeners) fn(peer)
  updateBadge()
}

// ── 起動 ──────────────────────────────────────

export async function start(me: string): Promise<void> {
  state.me = me
  await db.openDb(me)
  const [convs, profiles] = await Promise.all([db.getAll('conversations'), db.getAll('profiles')])
  for (const c of convs) state.conversations.set(c.peer, c)
  for (const p of profiles) state.profiles.set(p.pubkey, p)
  cacheMyAvatar(state.profiles.get(me)?.picture)
  state.blockedHere = new Set(await db.getMeta<string[]>('blocked', []))
  book.start(me)
  mergeBlocked()
  const contacts = await db.getMeta<string[] | null>('contacts', null)
  state.contacts = contacts ? new Set(contacts) : null
  state.myInbox = await db.getMeta<string[] | null>('myInbox', null)
  void syncContactPictures()
  state.emojiList = await db.getMeta<EmojiItem[]>('emojiList', [])
  state.emojiUsage = await db.getMeta<Record<string, number>>('emojiUsage', {})
  // 前回、送信中のままアプリが閉じたメッセージは「送信できませんでした」にする（自動では再送しない）
  for (const m of await db.getAll('messages')) {
    if (m.status !== 'pending') continue
    m.status = 'failed'
    await db.put('messages', m)
    await recomputeConversation(m.peer)
  }
  emit()
  void refreshFromNetwork()
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') reconnect()
  })
  window.addEventListener('pageshow', (e) => {
    if ((e as PageTransitionEvent).persisted) reconnect()
  })
}

export async function stop(): Promise<void> {
  sub?.close()
  sub = null
  db.closeDb()
}

async function refreshFromNetwork() {
  const me = state.me
  void syncBlocks()
  const [inbox, contacts, emoji] = await Promise.allSettled([fetchInbox(me), fetchContacts(me), fetchEmojiList(me)])
  if (inbox.status === 'fulfilled') {
    state.myInbox = inbox.value.relays
    await db.setMeta('myInbox', state.myInbox)
  }
  if (contacts.status === 'fulfilled' && contacts.value) {
    state.contacts = new Set(contacts.value)
    await db.setMeta('contacts', contacts.value)
  }
  if (emoji.status === 'fulfilled' && emoji.value) {
    state.emojiList = emoji.value
    await db.setMeta('emojiList', emoji.value)
  }
  emit()
  void loadProfiles([me, ...state.conversations.keys()])
  void syncContactPictures()
  subscribe()
  void resendSelfCopies()
}

function reconnect() {
  sub?.close()
  sub = null
  subscribe()
  if (Date.now() - blocksAt > 60_000) void syncBlocks()
}

// ── 受け取る ──────────────────────────────────

let sub: { close: () => void } | null = null
const queue: Event[] = []
let processing = false
let waitingForGesture = false
let persisted = false

function subscribe() {
  if (sub || !state.myInbox?.length) return
  void (async () => {
    const since = Math.max(0, (await db.getMeta<number>('newestWrap', 0)) - TWO_DAYS)
    sub = pool.subscribeMany(
      state.myInbox!,
      { kinds: [KIND_WRAP], '#p': [state.me], since },
      {
        onevent: (e) => enqueue(e),
        oneose: () => {
          if (!persisted) {
            persisted = true
            void navigator.storage?.persist?.()
          }
        },
      },
    )
  })()
}

async function enqueue(e: Event) {
  if (await db.get('wraps', e.id)) return
  if (queue.some((q) => q.id === e.id)) return
  queue.push(e)
  void processQueue()
}

/**
 * 新着をまとめて開く。最初の復号で Face ID を1回求め、SDK のキャッシュ（60秒）の間に続けて開く。
 * Face ID を閉じた、操作が要ると言われたときは、次に画面に触れたときにやり直す。
 */
async function processQueue() {
  if (processing || waitingForGesture) return
  processing = true
  const touched = new Set<string>()
  try {
    // 新しい差出人をより分けられるように、ブロックの一覧を先に開く。Face ID は、包みを開くのと同じ1回
    if (book.locked && blockAsks < 2) {
      try {
        await book.open()
      } catch {
        blockAsks++
        if (blockAsks < 2) return waitForGesture()
      }
    }
    while (queue.length) {
      const wrap = queue[0]!
      let result
      try {
        result = await unwrap(signer, wrap, state.me, (pk) => state.blocked.has(pk))
      } catch (e) {
        if (isUserCancel(e)) {
          return waitForGesture()
        }
        if (cannotOpen(e)) {
          // 開いた印を付けずに残す。もう頼めないなら、次に開いたときに、リレーから取り直して開く
          if ((e as CannotOpen).rest) return void (queue.length = 0)
          queue.shift()
          continue
        }
        result = null
      }
      queue.shift()
      await db.put('wraps', { id: wrap.id, at: wrap.created_at })
      const newest = await db.getMeta<number>('newestWrap', 0)
      if (wrap.created_at > newest) await db.setMeta('newestWrap', wrap.created_at)
      if (!result || result === 'blocked') continue
      const peer = await ingest(result.rumor)
      if (peer) touched.add(peer)
    }
  } finally {
    processing = false
    for (const p of touched) emit(p)
    if (touched.size) void loadProfiles([...touched])
  }
}

function waitForGesture() {
  waitingForGesture = true
  window.addEventListener(
    'pointerup',
    () => {
      waitingForGesture = false
      void processQueue()
    },
    { once: true },
  )
}

function isOneToOne(rumor: Rumor): boolean {
  const others = new Set(rumor.tags.filter((t) => t[0] === 'p' && t[1] !== state.me).map((t) => t[1]))
  return others.size <= 1
}

async function ingest(rumor: Rumor): Promise<string | null> {
  if (!isOneToOne(rumor)) return null // グループは後回し
  const peer = peerOf(rumor, state.me)
  if (!peer || state.blocked.has(peer)) return null

  if (rumor.kind === KIND_CHAT || rumor.kind === KIND_FILE) {
    if (await db.get('messages', rumor.id)) return null // 同じ kind:14 を二度出さない
    const msg: Message = {
      id: rumor.id,
      peer,
      from: rumor.pubkey,
      created_at: rumor.created_at,
      kind: rumor.kind,
      content: rumor.kind === KIND_FILE ? '' : rumor.content,
      tags: rumor.tags.filter((t) => t[0] === 'emoji' || t[0] === 'e' || t[0] === 'p'),
      status: rumor.pubkey === state.me ? 'sent' : 'received',
    }
    await db.put('messages', msg)
    await touchConversation(peer, msg)
    return peer
  }

  if (rumor.kind === KIND_REACTION) {
    const target = rumor.tags.find((t) => t[0] === 'e')?.[1]
    if (!target) return null
    const msg = await db.get('messages', target)
    if (!msg || msg.peer !== peer) return null
    const prev = msg.reactions?.[rumor.pubkey]
    if (prev && prev.at > rumor.created_at) return null // あとから送ったものが前を置き換える
    const content = rumor.content.slice(0, 64)
    const emojiTag = rumor.tags.find((t) => t[0] === 'emoji' && `:${t[1]}:` === content)
    msg.reactions = {
      ...msg.reactions,
      [rumor.pubkey]: { id: rumor.id, content, emojiUrl: emojiTag?.[2]?.startsWith('https:') ? emojiTag[2] : undefined, at: rumor.created_at },
    }
    await db.put('messages', msg)
    return peer
  }

  if (rumor.kind === KIND_DELETION) {
    // 取り消せるのはリアクションだけ（メッセージの削除依頼は扱わない）
    const ids = new Set(rumor.tags.filter((t) => t[0] === 'e').map((t) => t[1]))
    for (const m of await db.messagesOf(peer)) {
      const r = m.reactions?.[rumor.pubkey]
      if (r && ids.has(r.id)) {
        delete m.reactions![rumor.pubkey]
        await db.put('messages', m)
      }
    }
    return peer
  }
  return null
}

async function touchConversation(peer: string, msg: Message) {
  const prev = state.conversations.get(peer)
  const fromMe = msg.from === state.me
  const conv: Conversation = prev ?? {
    peer,
    lastAt: 0,
    lastText: '',
    lastFromMe: false,
    readAt: 0,
    replied: false,
    failed: false,
  }
  if (msg.created_at >= conv.lastAt) {
    conv.lastAt = msg.created_at
    conv.lastText = msg.kind === KIND_FILE ? '写真' : msg.content
    conv.lastFromMe = fromMe
  }
  if (fromMe) conv.replied = true
  if (state.openPeer === peer) conv.readAt = Math.max(conv.readAt, conv.lastAt)
  state.conversations.set(peer, conv)
  await db.put('conversations', conv)
}

async function recomputeConversation(peer: string) {
  const msgs = await db.messagesOf(peer)
  const conv = state.conversations.get(peer)
  if (!conv) return
  if (!msgs.length) {
    await db.deleteConversation(peer)
    state.conversations.delete(peer)
    return
  }
  const last = msgs[msgs.length - 1]!
  conv.lastAt = last.created_at
  conv.lastText = last.kind === KIND_FILE ? '写真' : last.content
  conv.lastFromMe = last.from === state.me
  conv.failed = msgs.some((m) => m.status === 'failed')
  await db.put('conversations', conv)
}

// ── 一覧の分け方 ──────────────────────────────

export type Filter = 'messages' | 'unknown' | 'blocked'

export function isUnknownSender(peer: string): boolean {
  const c = state.conversations.get(peer)
  if (c?.replied) return false
  return state.contacts !== null && !state.contacts.has(peer)
}

export function isUnread(c: Conversation): boolean {
  return !c.lastFromMe && c.lastAt > c.readAt
}

export function conversationsFor(filter: Filter): Conversation[] {
  return [...state.conversations.values()]
    .filter((c) => {
      if (state.blocked.has(c.peer)) return filter === 'blocked'
      if (filter === 'blocked') return false
      return isUnknownSender(c.peer) === (filter === 'unknown')
    })
    .sort((a, b) => b.lastAt - a.lastAt)
}

function updateBadge() {
  const nav = navigator as Navigator & { setAppBadge?: (n: number) => Promise<void>; clearAppBadge?: () => Promise<void> }
  if (!nav.setAppBadge) return
  const n = conversationsFor('messages').filter((c) => isUnread(c) && !c.muted).length
  void (n ? nav.setAppBadge(n) : nav.clearAppBadge?.())?.catch(() => {})
}

// ── プロフィール ──────────────────────────────

export function profileOf(pubkey: string): Profile | undefined {
  return state.profiles.get(pubkey)
}

/** 写真を自動で読み込んでよいか。連絡先にいない人の写真は読み込まない。 */
export function mayLoadPicture(pubkey: string): boolean {
  return pubkey === state.me || (state.contacts?.has(pubkey) ?? false)
}

/**
 * 差出人が決めた場所（確認済みアドレスのサーバー、カスタム絵文字の画像）へ、つなぎに行ってよいか。
 * 自分、連絡先の人、返事をした人だけ。知らない人や、連絡先をまだ読めていないときは、つながない（読むだけで、こちらの IP アドレスが伝わるため）。
 */
export function mayReach(pubkey: string): boolean {
  return mayLoadPicture(pubkey) || !!state.conversations.get(pubkey)?.replied
}

export async function loadProfiles(pubkeys: string[], force = false) {
  const need = [...new Set(pubkeys)].filter((pk) => {
    const p = state.profiles.get(pk)
    return force || !p || Date.now() - p.fetchedAt > PROFILE_TTL
  })
  if (!need.length) return
  let fetched
  try {
    fetched = await fetchProfiles(need)
  } catch {
    return
  }
  for (const pk of need) {
    const got = fetched.get(pk)
    const prev = state.profiles.get(pk)
    const clean = got ? cleanProfile(got.data) : {}
    const p: Profile = {
      pubkey: pk,
      ...(prev && (!got || prev.created_at >= got.event.created_at) ? prev : clean),
      created_at: got?.event.created_at ?? prev?.created_at ?? 0,
      fetchedAt: Date.now(),
    }
    if (p.nip05 && (!prev || prev.nip05 !== p.nip05 || !prev.nip05Verified)) {
      p.nip05Verified = mayReach(pk) && (await verifyNip05(pk, p.nip05))
    } else if (prev?.nip05 === p.nip05) {
      p.nip05Verified = prev?.nip05Verified
    }
    state.profiles.set(pk, p)
    await db.put('profiles', p)
    if (pk === state.me) cacheMyAvatar(p.picture)
  }
  emit()
  void syncContactPictures()
}

/** 連絡先の写真を端末に入れる（新着の写真や、連絡先の増減に合わせて）。 */
function syncContactPictures(): Promise<void> {
  const urls = new Set<string>()
  for (const pk of state.contacts ?? []) {
    const picture = state.profiles.get(pk)?.picture
    if (picture) urls.add(picture)
  }
  return cacheContactPictures([...urls]).catch(() => {})
}

// ── 受信用のリレー ────────────────────────────

/** 相手の受信用のリレー。null は「設定していない」。 */
export async function peerInbox(peer: string, fresh = false): Promise<string[] | null> {
  const cached = state.peerInbox.get(peer)
  if (cached && !fresh && Date.now() - cached.at < 5 * 60 * 1000) return cached.relays.length ? cached.relays : null
  try {
    const { relays } = await fetchInbox(peer)
    state.peerInbox.set(peer, { relays, at: Date.now() })
    return relays.length ? relays : null
  } catch {
    return cached?.relays.length ? cached.relays : null
  }
}

export function peerInboxKnown(peer: string): 'yes' | 'no' | 'unknown' {
  const c = state.peerInbox.get(peer)
  if (!c) return 'unknown'
  return c.relays.length ? 'yes' : 'no'
}

/**
 * 自分の受信用のリレーを設定する（押したときだけ）。
 * 直前に最新の kind:10050 を取り直し、知らないタグを残す。
 */
export async function saveInbox(relays: string[]): Promise<boolean> {
  const list = [...new Set(relays)].slice(0, MAX_INBOX)
  if (!list.length) return false
  const { event: latest } = await fetchInbox(state.me)
  const others = (latest?.tags ?? []).filter((t) => t[0] !== 'relay')
  const signed = (await signer.signEvent({
    kind: 10050,
    content: '',
    tags: [...others, ...list.map((r) => ['relay', r])],
    created_at: Math.max(Math.floor(Date.now() / 1000), (latest?.created_at ?? 0) + 1),
  })) as Event
  const ok = await publish([...new Set([...AGGREGATORS, ...list])], signed)
  if (ok) {
    state.myInbox = list
    await db.setMeta('myInbox', list)
    reconnect()
    emit()
  }
  return ok
}

export async function inboxPromptShown(): Promise<boolean> {
  return db.getMeta('inboxPromptShown', false)
}
export const markInboxPromptShown = () => db.setMeta('inboxPromptShown', true)
export const defaultInbox = DEFAULT_INBOX

// ── 送る ──────────────────────────────────────

export class SendBlocked extends Error {}

function emojiTagsFor(text: string): string[][] {
  const tags: string[][] = []
  const seen = new Set<string>()
  for (const m of text.matchAll(/:([a-zA-Z0-9_-]+):/g)) {
    const item = state.emojiList.find((e) => e.name === m[1])
    if (item && !seen.has(item.name)) {
      seen.add(item.name)
      tags.push(['emoji', item.name, item.url])
    }
  }
  return tags
}

/** 送信ボタンを押したときだけ呼ぶ。押した瞬間に自分の吹き出しを出す。 */
export async function sendText(peer: string, text: string): Promise<Message> {
  const tags = [['p', peer], ...emojiTagsFor(text)]
  const rumor = makeRumor(state.me, KIND_CHAT, text, tags)
  const msg: Message = {
    id: rumor.id,
    peer,
    from: state.me,
    created_at: rumor.created_at,
    kind: KIND_CHAT,
    content: text,
    tags,
    status: 'pending',
  }
  await db.put('messages', msg)
  await touchConversation(peer, msg)
  countEmoji(text)
  emit(peer)
  void deliver(msg, rumor)
  return msg
}

async function deliver(msg: Message, rumor?: Rumor) {
  try {
    const peerRelays = await peerInbox(msg.peer, true)
    if (!peerRelays) throw new SendBlocked('no inbox')
    if (!msg.wraps) {
      const r = rumor ?? makeRumor(state.me, msg.kind, msg.content, msg.tags, msg.created_at)
      if (r.id !== msg.id) throw new Error('rumor mismatch')
      // 相手宛てと自分宛て。SDK のキャッシュで Face ID は1回。
      msg.wraps = { peer: await wrapFor(signer, r, msg.peer), self: await wrapFor(signer, r, state.me) }
      await db.put('messages', msg)
    }
    // 自分の受信用のリレーがまだ分からないとき（開いた直後など）は、取りにいってから送る。
    // 写しが届かないと、ほかの端末やホーム画面のアプリに、送ったメッセージが出ない（issue #20）
    const own = await ownInbox()
    const [ok, selfOk] = await Promise.all([
      publish(peerRelays, msg.wraps.peer),
      own.length ? publish(own, msg.wraps.self) : Promise.resolve(false),
    ])
    msg.status = ok ? 'sent' : 'failed'
    msg.selfSent = selfOk
  } catch {
    msg.status = 'failed'
  }
  await db.put('messages', msg)
  await recomputeConversation(msg.peer)
  emit(msg.peer)
}

/** 自分の受信用のリレー。まだ分からないときは取りにいく。 */
async function ownInbox(): Promise<string[]> {
  if (state.myInbox?.length) return state.myInbox
  try {
    const { relays } = await fetchInbox(state.me)
    if (relays.length) {
      state.myInbox = relays
      await db.setMeta('myInbox', relays)
    }
    return relays
  } catch {
    return []
  }
}

/** 届いていない自分宛ての写しを、自分の受信用のリレーへ送り直す。届いたものは、次からは送らない。 */
async function resendSelfCopies() {
  const own = state.myInbox ?? []
  if (!own.length) return
  for (const msg of selfCopiesToResend(await db.getAll('messages'), state.me)) {
    // 届かなければ、リレーにつながらないとみて、次に開いたときにまた送る
    if (!(await publish(own, msg.wraps!.self))) return
    msg.selfSent = true
    await db.put('messages', msg)
  }
}

/** 「もう一度送信」。包みがあれば包み直さずにそのまま送る。自動では再送しない。 */
export async function resend(id: string) {
  const msg = await db.get('messages', id)
  if (!msg || msg.status !== 'failed') return
  msg.status = 'pending'
  await db.put('messages', msg)
  emit(msg.peer)
  await deliver(msg)
}

/** リアクション（kind:7）。メッセージと同じく包んで、相手と自分へ。 */
export async function react(messageId: string, content: string, emojiUrl?: string) {
  const msg = await db.get('messages', messageId)
  if (!msg) return
  const prev = msg.reactions?.[state.me]
  if (prev && prev.content === content) return unreact(msg)
  const tags = [
    ['e', msg.id],
    ['p', msg.peer],
    ['k', String(msg.kind)],
  ]
  const name = content.match(/^:([a-zA-Z0-9_-]+):$/)?.[1]
  if (name && emojiUrl) tags.push(['emoji', name, emojiUrl])
  const rumor = makeRumor(state.me, KIND_REACTION, content, tags)
  msg.reactions = { ...msg.reactions, [state.me]: { id: rumor.id, content, emojiUrl, at: rumor.created_at } }
  await db.put('messages', msg)
  countEmoji(content)
  emit(msg.peer)
  await sendEphemeral(msg.peer, rumor)
}

async function unreact(msg: Message) {
  const prev = msg.reactions?.[state.me]
  if (!prev) return
  delete msg.reactions![state.me]
  await db.put('messages', msg)
  emit(msg.peer)
  const rumor = makeRumor(state.me, KIND_DELETION, '', [
    ['e', prev.id],
    ['k', String(KIND_REACTION)],
    ['p', msg.peer],
  ])
  await sendEphemeral(msg.peer, rumor)
}

async function sendEphemeral(peer: string, rumor: Rumor) {
  const relays = await peerInbox(peer)
  if (!relays) return
  const [toPeer, toSelf] = [await wrapFor(signer, rumor, peer), await wrapFor(signer, rumor, state.me)]
  await Promise.all([publish(relays, toPeer), state.myInbox?.length ? publish(state.myInbox, toSelf) : null])
}

function countEmoji(text: string) {
  let changed = false
  for (const m of text.matchAll(/:([a-zA-Z0-9_-]+):/g)) {
    if (!state.emojiList.some((e) => e.name === m[1])) continue
    state.emojiUsage[m[1]!] = (state.emojiUsage[m[1]!] ?? 0) + 1
    changed = true
  }
  if (changed) void db.setMeta('emojiUsage', state.emojiUsage)
}

/** よく使う順のカスタム絵文字（選んだ回数。端末だけに保存）。 */
export function emojiByUse(): EmojiItem[] {
  return state.emojiList
    .map((e, i) => ({ e, i }))
    .sort((a, b) => (state.emojiUsage[b.e.name] ?? 0) - (state.emojiUsage[a.e.name] ?? 0) || a.i - b.i)
    .map((x) => x.e)
}

export async function refreshEmojiList(): Promise<boolean> {
  try {
    const list = await fetchEmojiList(state.me)
    if (!list) return false
    state.emojiList = list
    await db.setMeta('emojiList', list)
    emit()
    return true
  } catch {
    return false
  }
}

// ── ブロック（@twig のアプリで共通。flow.receive） ────────────

const book = new BlockBook('message', openOwn, () => {
  mergeBlocked()
  emit()
}, false)
/** 一覧を開く Face ID を閉じた回数。2回で、次に開くまで求めない */
let blockAsks = 0
let blocksAt = 0

function mergeBlocked() {
  state.blocked = new Set([...book.people, ...state.blockedHere])
}

const uniq = (xs: string[]) => [...new Set(xs)]
interface OwnRelays {
  read: string[]
  write: string[]
}
/** 自分の関係リスト。読めなければ前回のもの。どちらもなければ null */
async function ownRelays(): Promise<OwnRelays | null> {
  const got = await fetchOwnRelays(state.me)
  if (!got) return db.getMeta<OwnRelays | null>('myRelays', null)
  await db.setMeta('myRelays', got)
  return got
}
const blockReads = (r: OwnRelays) => uniq([...r.write, ...r.read, INDEXER_FALLBACK])
const blockWrites = (r: OwnRelays) => uniq([...r.write, INDEXER_FALLBACK])

/** 共通の一覧を読む。読めなければ前回のまま。 */
async function syncBlocks() {
  const { me } = state
  blocksAt = Date.now()
  try {
    const relays = await ownRelays()
    if (!relays) return
    const { events } = await askBlocks(me, blockReads(relays))
    if (state.me !== me) return
    if (events.some((e) => e.content !== book.list.sealed)) blockAsks = 0
    book.take(events)
    await dropShared()
    if (book.locked) void processQueue()
  } catch {
    /* 前回の一覧で続ける */
  }
}

/** もう共通の一覧にいる人は、この端末だけのブロックから外す（ほかのアプリで解除できるように）。 */
async function dropShared() {
  const left = [...state.blockedHere].filter((p) => !book.has(p))
  if (left.length === state.blockedHere.size) return
  state.blockedHere = new Set(left)
  await db.setMeta('blocked', left)
  mergeBlocked()
}

/**
 * 共通の一覧を変える。直前に最新を読み直し、差分だけを当てる。
 * 読めなかったとき、手元より古い版しか返らなかったとき、暗号化された部分を開けなかったときは書かない。
 */
async function writeBlocks(change: { add?: string[]; remove?: string[] }): Promise<void> {
  const { me } = state
  // 押した処理の中で Face ID を開いておく（リレーを待ったあとでは、Safari が出さないことがある）
  const key = otherPubkey() ? Promise.resolve('') : sealOwn('unlock')
  key.catch(() => {})
  const relays = await ownRelays()
  if (!relays) throw new Error('no relays')
  const { events, reached, asked } = await askBlocks(me, blockReads(relays))
  await key
  if (state.me !== me) throw new Error('signed out')
  const newest = events.reduce<Event | null>((a, e) => (!a || takeEvent(takeEvent(emptyBlocks(), a, me), e, me).id === e.id ? e : a), null)
  if (!reached || (!newest && (book.list.id !== '' || reached * 2 <= asked))) throw new Error('not read')
  if (newest && newest.id !== book.list.id && takeEvent(book.list, newest, me) === book.list) throw new Error('older list')
  const priv = newest?.content.trim() ? parsePrivate(await openOwn(newest.content)) : []
  const draft = changeBlocks(newest, priv, change, Math.floor(Date.now() / 1000))
  if (!draft) {
    if (newest) book.wrote(newest, priv.length ? JSON.stringify(priv) : '')
    return
  }
  const { plain, ...template } = draft
  const signed = (await signer.signEvent({ ...template, content: plain ? await sealOwn(plain) : '' })) as Event
  if (signed.pubkey !== me || !(await publish(blockWrites(relays), signed))) throw new Error('not delivered')
  book.wrote(signed, plain)
}

// 続けて押しても、前の書き込みが届いてから次を書く（同時に書くと、片方が消えるため）
let writing: Promise<unknown> = Promise.resolve()
function inTurn(job: () => Promise<void>): Promise<void> {
  const run = writing.then(job)
  writing = run.catch(() => {})
  return run
}

/**
 * ブロックする・解除する。この端末ではすぐ隠し、共通の一覧に入れる。入れられなければ、この端末だけのブロックとして残る。
 * まだ共通の一覧にいない、この端末だけのブロックも一緒に入れる。
 */
export async function setBlocked(peer: string, blocked: boolean): Promise<void> {
  if (blocked) {
    state.blockedHere.add(peer)
    await db.setMeta('blocked', [...state.blockedHere])
    mergeBlocked()
    emit(peer)
    return shareBlocked()
  }
  const others = [...state.blockedHere].filter((p) => p !== peer)
  if (book.has(peer) || book.locked) await inTurn(() => writeBlocks({ add: others, remove: [peer] }))
  state.blockedHere.delete(peer)
  await db.setMeta('blocked', [...state.blockedHere])
  await dropShared()
  mergeBlocked()
  emit(peer)
}

/** この端末だけのブロックを、共通の一覧に入れる（押したときだけ）。 */
export async function shareBlocked(): Promise<void> {
  if (!state.blockedHere.size) return
  await inTurn(() => writeBlocks({ add: [...state.blockedHere] }))
  await dropShared()
  emit()
}

// ── この端末の中だけの操作 ────────────────────

export const messagesOf = db.messagesOf

export async function markRead(peer: string) {
  const c = state.conversations.get(peer)
  if (!c || c.readAt >= c.lastAt) return
  c.readAt = c.lastAt
  await db.put('conversations', c)
  emit(peer)
}

export async function deleteMessage(id: string) {
  const msg = await db.get('messages', id)
  if (!msg) return
  await db.del('messages', id)
  await recomputeConversation(msg.peer)
  emit(msg.peer)
}

export async function deleteConversations(peers: string[]) {
  for (const p of peers) {
    await db.deleteConversation(p)
    state.conversations.delete(p)
  }
  emit()
}

export async function setMuted(peer: string, muted: boolean) {
  const c = state.conversations.get(peer)
  if (!c) return
  c.muted = muted
  await db.put('conversations', c)
  emit(peer)
}

export async function setDraft(peer: string, draft: string) {
  const c = state.conversations.get(peer)
  if (c) {
    if ((c.draft ?? '') === draft) return
    c.draft = draft
    await db.put('conversations', c)
  } else {
    await db.setMeta(`draft:${peer}`, draft)
  }
}

export async function getDraft(peer: string): Promise<string> {
  return state.conversations.get(peer)?.draft ?? (await db.getMeta(`draft:${peer}`, ''))
}

/** 検索：保存したメッセージの本文と相手の名前を、この端末の中で探す。 */
export async function search(query: string): Promise<Set<string>> {
  const q = query.trim().toLowerCase()
  const hits = new Set<string>()
  if (!q) return hits
  for (const p of state.conversations.keys()) {
    const prof = state.profiles.get(p)
    if ([prof?.display_name, prof?.name, prof?.nip05].some((v) => v?.toLowerCase().includes(q))) hits.add(p)
  }
  for (const m of await db.getAll('messages')) {
    if (m.content.toLowerCase().includes(q)) hits.add(m.peer)
  }
  return hits
}

export async function wipe(me: string) {
  await stop()
  book.forget(me)
  state.blockedHere = new Set()
  mergeBlocked()
  await db.deleteDb(me)
}
