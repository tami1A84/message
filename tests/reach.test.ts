import { beforeEach, describe, expect, it } from 'vitest'
import { mayReach, state } from '../src/lib/store'

const ME = 'a'.repeat(64)
const FRIEND = 'b'.repeat(64)
const STRANGER = 'c'.repeat(64)
const conversation = (peer: string, replied: boolean) => ({ peer, lastAt: 1, lastText: '', lastFromMe: false, readAt: 0, replied, failed: false })

beforeEach(() => {
  state.me = ME
  state.contacts = new Set([FRIEND])
  state.conversations.clear()
})

describe('差出人が決めた場所（確認済みアドレス、カスタム絵文字の画像）へつなぐか', () => {
  it('自分、連絡先の人、返事をした人だけ', () => {
    state.conversations.set(STRANGER, conversation(STRANGER, false))
    expect([mayReach(ME), mayReach(FRIEND), mayReach(STRANGER)]).toEqual([true, true, false])
    state.conversations.set(STRANGER, conversation(STRANGER, true))
    expect(mayReach(STRANGER)).toBe(true)
  })

  it('連絡先をまだ読めていないときは、知らない人としてあつかう', () => {
    state.contacts = null
    state.conversations.set(FRIEND, conversation(FRIEND, false))
    expect(mayReach(FRIEND)).toBe(false)
  })
})
