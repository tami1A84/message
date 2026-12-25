// ブロックの一覧（@twig の共通部品、blocks.ts）。公開の部分に名前を出さないこと、ほかの人の項目を消さないこと。
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { BLOCKS_KIND, BlockBook, blockedPeople, changeBlocks, emptyBlocks, needsOpening, parseBlocks, parsePrivate, takeEvent, withOpened, type ListEvent } from '../src/lib/blocks'

const ME = '1'.repeat(64)
const A = 'a'.repeat(64)
const B = 'b'.repeat(64)
const C = 'c'.repeat(64)
const NOW = 1_700_000_000
let n = 0
const list = (tags: string[][], content = '', created_at = NOW, pubkey = ME): ListEvent => ({ id: String(++n).padStart(64, '0'), pubkey, kind: BLOCKS_KIND, created_at, tags, content })

let touch: (() => void) | null = null
beforeEach(() => {
  const saved = new Map<string, string>()
  touch = null
  vi.stubGlobal('localStorage', { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => saved.set(k, v), removeItem: (k: string) => saved.delete(k) })
  vi.stubGlobal('window', { addEventListener: (_: string, fn: () => void) => (touch = fn) })
})
const tap = async () => {
  touch?.()
  touch = null
  await new Promise((r) => setTimeout(r, 5))
}

describe('一覧を変える', () => {
  it('足す人は、暗号化する部分にだけ入れる。知らない項目は残す', () => {
    const d = changeBlocks(list([['p', A], ['t', 'x']]), [['word', 'y']], { add: [A, B] }, NOW)!
    expect(d.tags).toEqual([['p', A], ['t', 'x']])
    expect(JSON.parse(d.plain)).toEqual([['word', 'y'], ['p', B]])
    expect(d.created_at).toBe(NOW + 1)
  })
  it('外すときは、公開の部分と暗号化した部分の両方から外す', () => {
    const d = changeBlocks(list([['p', A], ['p', B]]), [['p', A]], { remove: [A] }, NOW)!
    expect(d.tags).toEqual([['p', B]])
    expect(d.plain).toBe('')
  })
  it('変わるところがなければ書かない。読めない中身は、書き込みの元にしない', () => {
    expect(changeBlocks(null, [['p', A]], { add: [A] }, NOW)).toBeNull()
    expect(changeBlocks(null, [], { remove: [A] }, NOW)).toBeNull()
    expect(() => parsePrivate('{"p":1}')).toThrow()
  })
})

describe('一覧を読む', () => {
  it('新しい版だけを受け取り、開くまでは前に開いた人も隠したままにする', () => {
    let l = withOpened(takeEvent(emptyBlocks(), list([['p', A]], 's1'), ME), 's1', [['p', B]])
    expect([...blockedPeople(l)]).toEqual([A, B])
    expect(takeEvent(l, list([], '', NOW - 1), ME)).toBe(l)
    expect(takeEvent(l, list([], '', NOW + 9, C), ME)).toBe(l)
    l = takeEvent(l, list([], 's2', NOW + 1), ME)
    expect([needsOpening(l), ...blockedPeople(l)]).toEqual([true, B])
  })
  it('壊れた保存は、空から始める', () => {
    for (const text of [null, '[]', '{"open":[1]}']) expect(blockedPeople(parseBlocks(text)).size).toBe(0)
  })
  it('次に触れたときに1回だけ開く。次の起動では開き直さず、自分は隠さない', async () => {
    let opens = 0
    const make = () => new BlockBook('test', async () => (opens++, JSON.stringify([['p', B], ['p', ME]])), () => {})
    const e = list([], 's1')
    const book = make()
    book.start(ME)
    book.take([e])
    expect(opens).toBe(0)
    await tap()
    expect([opens, book.has(B), book.has(ME)]).toEqual([1, true, false])
    const next = make()
    next.start(ME)
    next.take([e])
    next.take([])
    expect([touch, next.has(B)]).toEqual([null, true])
  })
  it('Face ID を閉じたら、一覧がまた変わるまで求めない', async () => {
    let opens = 0
    const book = new BlockBook('test', async () => {
      opens++
      throw Object.assign(new Error('closed'), { name: 'NotAllowedError' })
    }, () => {})
    book.start(ME)
    book.take([list([], 's1')])
    await tap()
    expect([opens, book.locked, touch]).toEqual([1, true, null])
    book.take([list([], 's2', NOW + 1)])
    expect(touch === null).toBe(false)
  })
})
