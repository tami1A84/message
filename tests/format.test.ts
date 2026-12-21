import { describe, expect, it } from 'vitest'
import { displayName, initial, isShortEmojiOnly, listTime, oneLine, safeHref, splitBody } from '../src/lib/format'

const PK = '7e7e9c42a91bfef19fa929e5fda1b72e0ebc1a4c1141673e2794234d86addf4e'

describe('format', () => {
  it('names people in the guide order', () => {
    expect(displayName(PK, { display_name: ' みどり ', name: 'midori' })).toBe('みどり')
    expect(displayName(PK, { name: 'midori' })).toBe('midori')
    expect(displayName(PK, { nip05: 'mi@example.com', nip05Verified: true })).toBe('mi')
    expect(displayName(PK, { nip05: 'mi@example.com', nip05Verified: false })).toMatch(/^npub1..…....$/)
  })

  it('removes line breaks and control characters from names', () => {
    expect(oneLine('a\nb\u0007c\u202Ed')).toBe('a b c d')
  })

  it('takes the first grapheme as the initial', () => {
    expect(initial('👩‍👩‍👧さん')).toBe('👩‍👩‍👧')
    expect(initial('みどり')).toBe('み')
  })

  it('formats list times', () => {
    const now = new Date(2026, 11, 21, 15, 0)
    expect(listTime(new Date(2026, 11, 21, 12, 40).getTime() / 1000, now)).toBe('12:40')
    expect(listTime(new Date(2026, 11, 20, 9, 0).getTime() / 1000, now)).toBe('昨日')
    expect(listTime(new Date(2026, 11, 19, 9, 0).getTime() / 1000, now)).toBe('土曜日')
    expect(listTime(new Date(2026, 11, 1, 9, 0).getTime() / 1000, now)).toBe('2026/12/01')
  })

  it('detects short emoji-only messages', () => {
    expect(isShortEmojiOnly('👍')).toBe(true)
    expect(isShortEmojiOnly('🇯🇵👍❤️')).toBe(true)
    expect(isShortEmojiOnly('👍👍👍👍')).toBe(false)
    expect(isShortEmojiOnly('了解👍')).toBe(false)
    expect(isShortEmojiOnly('123')).toBe(false)
  })

  it('links only http, https and nostr', () => {
    expect(safeHref('javascript:alert(1)')).toBeNull()
    expect(safeHref('https://example.com/a')).toBe('https://example.com/a')
    const parts = splitBody('地図 https://example.com/map。javascript:x', null)
    expect(parts).toEqual([
      { type: 'text', text: '地図 ' },
      { type: 'link', text: 'https://example.com/map', href: 'https://example.com/map' },
      { type: 'text', text: '。javascript:x' },
    ])
  })

  it('turns only tagged custom emoji into images', () => {
    const parts = splitBody(':neko: と :inu:', new Map([['neko', 'https://e.example/neko.png']]))
    expect(parts).toEqual([
      { type: 'emoji', name: 'neko', url: 'https://e.example/neko.png' },
      { type: 'text', text: ' と :inu:' },
    ])
  })
})
