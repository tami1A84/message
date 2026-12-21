import { describe, expect, it } from 'vitest'
import type { Event } from 'nostr-tools/pure'
import type { Message } from '../src/lib/db'
import { selfCopiesToResend } from '../src/lib/self-copy'

const ME = 'a'.repeat(64)
const PEER = 'b'.repeat(64)
const wrap = { id: 'w' } as unknown as Event

function msg(over: Partial<Message>): Message {
  return { id: 'm', peer: PEER, from: ME, created_at: 1, kind: 14, content: 'あ', tags: [], status: 'sent', ...over }
}

describe('自分宛ての写しの送り直し', () => {
  it('届いていない写しと、以前の版で送った写しを送り直す', () => {
    const notSent = msg({ id: '1', wraps: { peer: wrap, self: wrap }, selfSent: false })
    const legacy = msg({ id: '2', wraps: { peer: wrap, self: wrap } })
    expect(selfCopiesToResend([notSent, legacy], ME).map((m) => m.id)).toEqual(['1', '2'])
  })

  it('届いた写し、相手から届いたメッセージ、ほかの端末から届いた自分のメッセージ（包みなし）、相手に届かなかったメッセージは送らない', () => {
    const sent = msg({ id: '1', wraps: { peer: wrap, self: wrap }, selfSent: true })
    const received = msg({ id: '2', from: PEER, status: 'received' })
    const fromOtherDevice = msg({ id: '3' })
    const failed = msg({ id: '4', status: 'failed', wraps: { peer: wrap, self: wrap } })
    expect(selfCopiesToResend([sent, received, fromOtherDevice, failed], ME)).toEqual([])
  })
})
