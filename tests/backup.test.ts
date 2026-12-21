import { describe, expect, it, vi } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'

// パスキーの代わり：signEventWithKeyInfo は、このパスキーが開ける鍵（right）で署名する
const right = generateSecretKey()
const wrong = generateSecretKey()
const RIGHT = getPublicKey(right)
const WRONG = getPublicKey(wrong)
const CRED = 'ab'.repeat(16)
const registry = [{ credentialId: CRED, pubkey: WRONG, salt: '6e6f7374722d70776b' }]
let current: unknown = null

vi.mock('nosskey-sdk', () => ({
  NosskeyManager: class {
    findKeyInfosByCredentialId(id: string) {
      return registry.filter((r) => r.credentialId === id)
    }
    removeKeyInfo(pubkey: string, id: string) {
      const i = registry.findIndex((r) => r.pubkey === pubkey && r.credentialId === id)
      if (i >= 0) registry.splice(i, 1)
    }
    setCurrentKeyInfo(info: unknown) {
      current = info
    }
    async signEventWithKeyInfo(e: { kind: number; content: string; tags: string[][]; created_at: number }) {
      return finalizeEvent(e, right)
    }
  },
}))
vi.stubGlobal('location', { hostname: 'message.atwig.xyz' })

const { signInWithBackup } = await import('../src/lib/keys')

describe('バックアップのファイルで入る', () => {
  it('パスキーで開けた鍵がファイルと同じなら入り、同じパスキーの別の鍵を一覧から外す', async () => {
    const info = { credentialId: CRED, pubkey: RIGHT, salt: '6e6f7374722d70776b2d77726170' }
    expect(await signInWithBackup(info)).toBe(RIGHT)
    expect(current).toEqual(info)
    expect(registry.some((r) => r.pubkey === WRONG)).toBe(false)
  })

  it('パスキーで開けた鍵がファイルと違えば入らない', async () => {
    current = null
    const info = { credentialId: CRED, pubkey: WRONG, salt: '6e6f7374722d70776b2d77726170' }
    await expect(signInWithBackup(info)).rejects.toThrow()
    expect(current).toBeNull()
  })
})
