// NIP-17 の包み方と開き方を、端末の鍵の代わりのローカルの鍵で確かめる（checks/dm-encryption）。
import { describe, expect, it } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey, verifyEvent } from 'nostr-tools/pure'
import { v2 as nip44 } from 'nostr-tools/nip44'
import { KIND_CHAT, KIND_SEAL, KIND_WRAP, makeRumor, peerOf, unwrap, wrapFor, type Signer } from '../src/lib/nip17'

function localSigner(sk: Uint8Array): Signer & { pubkey: string } {
  const pubkey = getPublicKey(sk)
  return {
    pubkey,
    getPublicKey: async () => pubkey,
    nip44Encrypt: async (peer, text) => nip44.encrypt(text, nip44.utils.getConversationKey(sk, peer)),
    nip44Decrypt: async (peer, text) => nip44.decrypt(text, nip44.utils.getConversationKey(sk, peer)),
    signEvent: async (e) => finalizeEvent(e, sk),
  }
}

const alice = localSigner(generateSecretKey())
const bob = localSigner(generateSecretKey())
const mallory = localSigner(generateSecretKey())

describe('NIP-17', () => {
  it('wraps a kind:14 for the recipient and the recipient can open it', async () => {
    const rumor = makeRumor(alice.pubkey, KIND_CHAT, 'こんにちは', [['p', bob.pubkey]])
    const wrap = await wrapFor(alice, rumor, bob.pubkey)

    expect(wrap.kind).toBe(KIND_WRAP)
    expect(verifyEvent(wrap)).toBe(true)
    expect(wrap.pubkey).not.toBe(alice.pubkey) // 使い捨ての鍵
    expect(wrap.tags).toEqual([['p', bob.pubkey]]) // p は相手だけ
    expect(wrap.created_at).toBeLessThanOrEqual(Math.floor(Date.now() / 1000))
    expect(wrap.created_at).toBeGreaterThan(Math.floor(Date.now() / 1000) - 2 * 86400 - 5)

    const opened = await unwrap(bob, wrap, bob.pubkey)
    expect(opened && opened !== 'blocked' && opened.rumor).toEqual(rumor)
    expect(opened && opened !== 'blocked' && 'sig' in opened.rumor).toBe(false)
  })

  it('signs the seal with the sender key and leaves its tags empty', async () => {
    const rumor = makeRumor(alice.pubkey, KIND_CHAT, 'x', [['p', bob.pubkey]])
    const wrap = await wrapFor(alice, rumor, bob.pubkey)
    const seal = JSON.parse(await bob.nip44Decrypt(wrap.pubkey, wrap.content))
    expect(seal.kind).toBe(KIND_SEAL)
    expect(seal.pubkey).toBe(alice.pubkey)
    expect(seal.tags).toEqual([])
    expect(verifyEvent(seal)).toBe(true)
  })

  it('uses a new throwaway key for every wrap', async () => {
    const rumor = makeRumor(alice.pubkey, KIND_CHAT, 'x', [['p', bob.pubkey]])
    const a = await wrapFor(alice, rumor, bob.pubkey)
    const b = await wrapFor(alice, rumor, alice.pubkey)
    expect(a.pubkey).not.toBe(b.pubkey)
    expect(peerOf((await unwrap(alice, b, alice.pubkey) as { rumor: typeof rumor }).rumor, alice.pubkey)).toBe(bob.pubkey)
  })

  it('drops a rumor whose author is not the seal signer', async () => {
    // mallory が alice を名乗る rumor を、自分の seal で包む
    const forged = makeRumor(alice.pubkey, KIND_CHAT, '偽物', [['p', bob.pubkey]])
    const wrap = await wrapFor(mallory, forged, bob.pubkey)
    expect(await unwrap(bob, wrap, bob.pubkey)).toBeNull()
  })

  it('drops a wrap whose signature does not verify', async () => {
    const rumor = makeRumor(alice.pubkey, KIND_CHAT, 'x', [['p', bob.pubkey]])
    const wrap = await wrapFor(alice, rumor, bob.pubkey)
    expect(await unwrap(bob, { ...wrap, content: wrap.content.slice(0, -4) + 'AAAA' }, bob.pubkey)).toBeNull()
  })

  it('drops a wrap that is not addressed to me', async () => {
    const rumor = makeRumor(alice.pubkey, KIND_CHAT, 'x', [['p', bob.pubkey]])
    const wrap = await wrapFor(alice, rumor, bob.pubkey)
    expect(await unwrap(mallory, wrap, mallory.pubkey)).toBeNull()
  })

  it('reports a blocked sender without opening the rumor', async () => {
    const rumor = makeRumor(alice.pubkey, KIND_CHAT, 'x', [['p', bob.pubkey]])
    const wrap = await wrapFor(alice, rumor, bob.pubkey)
    let opened = 0
    const counting: Signer = { ...bob, nip44Decrypt: async (p, t) => (opened++, bob.nip44Decrypt(p, t)) }
    expect(await unwrap(counting, wrap, bob.pubkey, (pk) => pk === alice.pubkey)).toBe('blocked')
    expect(opened).toBe(1) // wrap だけ開き、seal の中は開かない
  })

  it('drops a rumor whose id does not match its contents', async () => {
    const rumor = { ...makeRumor(alice.pubkey, KIND_CHAT, 'x', [['p', bob.pubkey]]), content: 'changed' }
    const wrap = await wrapFor(alice, rumor, bob.pubkey)
    expect(await unwrap(bob, wrap, bob.pubkey)).toBeNull()
  })
})
