import { describe, expect, it, vi } from 'vitest'

vi.mock('nosskey-sdk', () => ({ NosskeyManager: class {} }))
vi.stubGlobal('location', { hostname: 'www.nmessage.xyz' })

const { rpIdFor } = await import('../src/lib/keys')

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
