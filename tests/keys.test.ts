import { describe, expect, it, vi } from 'vitest'

vi.mock('nosskey-sdk', () => ({ NosskeyManager: class {} }))
vi.stubGlobal('location', { hostname: 'www.nmessage.xyz' })

const { passkeysUsable, rpIdFor } = await import('../src/lib/keys')

describe('passkey rpId', () => {
  it('uses nmessage.xyz for the production domain, with and without www', () => {
    expect(rpIdFor('www.nmessage.xyz')).toBe('nmessage.xyz')
    expect(rpIdFor('nmessage.xyz')).toBe('nmessage.xyz')
  })
  it('keeps localhost and the test domain', () => {
    expect(rpIdFor('localhost')).toBe('localhost')
    expect(rpIdFor('message-eosin-nine.vercel.app')).toBe('message-eosin-nine.vercel.app')
  })
  it('uses the shared atwig.xyz only on message.atwig.xyz', () => {
    expect(rpIdFor('message.atwig.xyz')).toBe('atwig.xyz')
    expect(rpIdFor('contact.atwig.xyz')).toBeNull()
    expect(rpIdFor('www.atwig.xyz')).toBeNull()
    expect(rpIdFor('atwig.xyz')).toBeNull()
  })
  it('refuses other places, including look-alikes and previews', () => {
    expect(rpIdFor('evilnmessage.xyz')).toBeNull()
    expect(rpIdFor('nmessage.xyz.evil.com')).toBeNull()
    expect(rpIdFor('message-git-feat-app-ns-projects-53b55d25.vercel.app')).toBeNull()
  })
})

describe('パスキーが使えるかの確認', () => {
  const withCaps = async (caps: Record<string, boolean> | null) => {
    vi.stubGlobal('location', { protocol: 'https:', hostname: 'message.atwig.xyz' })
    vi.stubGlobal('PublicKeyCredential', caps ? { getClientCapabilities: async () => caps } : {})
    try {
      return await passkeysUsable()
    } finally {
      vi.unstubAllGlobals()
      vi.stubGlobal('location', { hostname: 'www.nmessage.xyz' })
    }
  }

  it('指紋や顔認証のないPC（Linux の Chromium など）でも使える', async () => {
    expect(await withCaps({ 'extension:prf': true, userVerifyingPlatformAuthenticator: false, hybridTransport: true })).toBe(true)
  })
  it('一覧に PRF がないとき、一覧が取れないときも、止めない', async () => {
    expect(await withCaps({ userVerifyingPlatformAuthenticator: false })).toBe(true)
    expect(await withCaps(null)).toBe(true)
  })
  it('PRF が使えないと分かるときだけ止める', async () => {
    expect(await withCaps({ 'extension:prf': false, userVerifyingPlatformAuthenticator: true })).toBe(false)
  })
})
