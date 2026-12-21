// 文字の整え方：名前、頭文字、時刻、絵文字だけのメッセージ、リンク。
// DOM に触れないので node のテストからも使える。

import { npubEncode } from 'nostr-tools/nip19'

const segmenter = new Intl.Segmenter('ja', { granularity: 'grapheme' })

/** 改行と制御文字を取り除いて1行にする（foundation.identity）。 */
export function oneLine(s: string, max = 64): string {
  // eslint-disable-next-line no-control-regex
  const cleaned = s.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const parts = [...segmenter.segment(cleaned)].map((x) => x.segment)
  return parts.length > max ? parts.slice(0, max).join('') + '…' : cleaned
}

/** 省略した Nostr ID：npub1q3…8xk2 */
export function shortNpub(pubkey: string): string {
  const npub = npubEncode(pubkey)
  return `${npub.slice(0, 7)}…${npub.slice(-4)}`
}

export function middleEllipsis(s: string, head = 12, tail = 8): string {
  return s.length > head + tail + 1 ? `${s.slice(0, head)}…${s.slice(-tail)}` : s
}

export interface ProfileLike {
  display_name?: string
  name?: string
  nip05?: string
  nip05Verified?: boolean
}

/** 名前の優先順位：display_name → name → 確認済みアドレスの@より前 → 省略した Nostr ID。 */
export function displayName(pubkey: string, p?: ProfileLike | null): string {
  for (const v of [p?.display_name, p?.name]) {
    if (typeof v === 'string') {
      const s = oneLine(v)
      if (s) return s
    }
  }
  if (p?.nip05 && p.nip05Verified) {
    const local = oneLine(p.nip05.split('@')[0] ?? '')
    if (local && local !== '_') return local
  }
  return shortNpub(pubkey)
}

/** 名前の1文字目（書記素）。 */
export function initial(name: string): string {
  const first = segmenter.segment(name)[Symbol.iterator]().next()
  return first.done ? '' : first.value.segment
}

const WEEKDAYS = ['日曜日', '月曜日', '火曜日', '水曜日', '木曜日', '金曜日', '土曜日']
const WEEKDAYS_SHORT = ['日', '月', '火', '水', '木', '金', '土']

const pad2 = (n: number) => String(n).padStart(2, '0')
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()

/** 一覧の時刻：今日は「12:40」、昨日は「昨日」、今週は曜日、それより前は「2026/12/01」。 */
export function listTime(sec: number, now = new Date()): string {
  const d = new Date(sec * 1000)
  const days = Math.round((startOfDay(now) - startOfDay(d)) / 86400000)
  if (days <= 0) return `${d.getHours()}:${pad2(d.getMinutes())}`
  if (days === 1) return '昨日'
  if (days < 7) return WEEKDAYS[d.getDay()]!
  return `${d.getFullYear()}/${pad2(d.getMonth() + 1)}/${pad2(d.getDate())}`
}

/** 会話の日時の区切り：「12月24日(火) 16:23」。年が違えば年も付ける。 */
export function separatorTime(sec: number, now = new Date()): string {
  const d = new Date(sec * 1000)
  const year = d.getFullYear() === now.getFullYear() ? '' : `${d.getFullYear()}年`
  return `${year}${d.getMonth() + 1}月${d.getDate()}日(${WEEKDAYS_SHORT[d.getDay()]}) ${d.getHours()}:${pad2(d.getMinutes())}`
}

/** 絵文字だけで3つ以下なら、吹き出しなしの大きな絵文字で出す（foundation.type）。 */
export function isShortEmojiOnly(text: string): boolean {
  const t = text.trim()
  if (!t) return false
  const parts = [...segmenter.segment(t)].map((x) => x.segment).filter((s) => s.trim() !== '')
  if (parts.length > 3) return false
  return parts.every((s) => /^(\p{Extended_Pictographic}|\p{Regional_Indicator}|[#*0-9]\uFE0F?\u20E3)/u.test(s))
}

export type Piece =
  | { type: 'text'; text: string }
  | { type: 'link'; text: string; href: string }
  | { type: 'emoji'; name: string; url: string }

const LINK_RE = /(https?:\/\/[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]+|nostr:[a-z0-9]+)/gi

/**
 * 本文を、テキスト・リンク・カスタム絵文字に分ける。
 * リンクは http:・https:・nostr: だけ。絵文字は emoji タグにある名前だけ（flow.emoji）。
 */
export function splitBody(text: string, emoji: Map<string, string> | null): Piece[] {
  const out: Piece[] = []
  const pushText = (s: string) => {
    if (!s) return
    if (!emoji || emoji.size === 0) {
      out.push({ type: 'text', text: s })
      return
    }
    let last = 0
    for (const m of s.matchAll(/:([a-zA-Z0-9_-]+):/g)) {
      const url = emoji.get(m[1]!)
      if (!url) continue
      if (m.index! > last) out.push({ type: 'text', text: s.slice(last, m.index) })
      out.push({ type: 'emoji', name: m[1]!, url })
      last = m.index! + m[0].length
    }
    if (last < s.length) out.push({ type: 'text', text: s.slice(last) })
  }
  let last = 0
  for (const m of text.matchAll(LINK_RE)) {
    let raw = m[0]
    // 文末の句読点や閉じ括弧はリンクに含めない
    const trail = raw.match(/[.,;:!?)\]、。」』）]+$/)
    if (trail) raw = raw.slice(0, -trail[0].length)
    const href = safeHref(raw)
    if (!href) continue
    pushText(text.slice(last, m.index))
    out.push({ type: 'link', text: raw, href })
    last = m.index! + raw.length
  }
  pushText(text.slice(last))
  return out
}

export function safeHref(raw: string): string | null {
  if (/^nostr:[a-z0-9]+$/i.test(raw)) return raw
  try {
    const u = new URL(raw)
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null
  } catch {
    return null
  }
}

export function httpsOnly(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  try {
    const u = new URL(raw)
    return u.protocol === 'https:' ? u.href : null
  } catch {
    return null
  }
}

export function relayUrl(raw: string): string | null {
  const s = raw.trim()
  try {
    const u = new URL(s.includes('://') ? s : `wss://${s}`)
    if (u.protocol !== 'wss:') return null
    return u.href.replace(/\/$/, '')
  } catch {
    return null
  }
}
