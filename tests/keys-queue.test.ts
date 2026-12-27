// 鍵の確認（WebAuthn）が重ならないこと。ブラウザは、確認が進んでいるあいだの2つ目を断る。ここでは、それを真似る。
import { beforeEach, expect, it, vi } from 'vitest'

const ME = 'a'.repeat(64)
const answers: ('ok' | 'cancel')[] = []
const asked: string[] = []
let showing = false
let warm = false

async function useKey(text: string): Promise<string> {
  if (warm) return text
  if (showing) {
    asked.push('refused')
    throw new DOMException('A request is already pending.', 'OperationError')
  }
  showing = true
  await new Promise((resolve) => setTimeout(resolve, 5))
  showing = false
  const answer = answers.shift() ?? 'ok'
  asked.push(answer)
  if (answer === 'cancel') throw new DOMException('The operation was not allowed.', 'NotAllowedError')
  warm = true
  return text
}

vi.mock('nosskey-sdk', () => ({
  NosskeyManager: class {
    getCurrentKeyInfo() {
      return { pubkey: ME }
    }
    nip44Encrypt(_peer: string, text: string) {
      return useKey(text)
    }
    nip44Decrypt(_peer: string, text: string) {
      return useKey(text)
    }
    async signEvent(event: object) {
      await useKey('')
      return { ...event, sig: 'signed' }
    }
  },
}))
vi.stubGlobal('location', { hostname: 'message.atwig.xyz' })

const { openOwn, sealOwn, signer } = await import('../src/lib/keys')

/** 送信（nip17.ts の wrapFor と同じ順）。 */
async function send() {
  const content = await signer.nip44Encrypt(ME, 'こんにちは')
  return signer.signEvent({ kind: 13, content, tags: [], created_at: 1 })
}

beforeEach(() => {
  answers.length = 0
  asked.length = 0
  warm = false
})

it('ブロックの一覧を開く確認の途中で送っても、1回の確認で送れる', async () => {
  const opening = openOwn('list')
  expect((await send()).sig).toBe('signed')
  expect(await opening).toBe('list')
  expect(asked).toEqual(['ok'])
})

it('一覧の確認を閉じても、次の確認で送れる（確認は重ならない）', async () => {
  answers.push('cancel', 'ok')
  const opening = openOwn('list').catch((e: DOMException) => e.name)
  expect((await send()).sig).toBe('signed')
  expect(await opening).toBe('NotAllowedError')
  expect(asked).toEqual(['cancel', 'ok'])
})

it('進んでいる確認がなければ、呼ばれたその場で始める', () => {
  void sealOwn('unlock')
  expect(showing).toBe(true)
})
