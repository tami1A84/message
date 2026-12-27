// 鍵はパスキーが守る（flow.signin）。方式は「連絡先」「ポスト」と同じ Nosskey。
// 秘密鍵をアプリのコードへ取り出さない。暗号化・復号・署名は NosskeyManager に任せる。

import type { NostrKeyInfo } from 'nosskey-sdk'
import { verifyEvent, type Event } from 'nostr-tools/pure'
import type { Signer } from './nip17'
import { Keys, otherPubkey } from './signer'

/**
 * パスキーの場所（rpId）。本番は www.nmessage.xyz（オーナーの決定、2026-12-21）。
 * rpId は登録可能なドメインの nmessage.xyz にする。www あり・なしのどちらでも同じパスキーが使える。
 * ドメインが変わるとパスキーは引き継げない（移るときは秘密鍵の書き出し → 取り込み）。
 */
export const PRODUCTION_RP_ID = 'nmessage.xyz'
/** 実機テストで使った場所。テストで作った鍵を書き出して移るあいだだけ残す。 */
export const LEGACY_TEST_HOST = 'message-eosin-nine.vercel.app'

/**
 * atwig.xyz への引っ越し（オーナーの決定、2026-12-21。連絡先 issue #20）。
 * 4つのアプリ（連絡先・メッセージ・ポスト・リレー）を atwig.xyz のサブドメインにまとめ、パスキーを atwig.xyz の1つにする。
 * message.atwig.xyz で動くときだけ rpId を atwig.xyz にする。今のドメインでの動きは変えない。
 */
export const FAMILY_RP_ID = 'atwig.xyz'
export const FAMILY_HOST = 'message.atwig.xyz'

export function onFamilyDomain(host = location.hostname): boolean {
  return host === FAMILY_HOST
}

export function rpIdFor(host: string): string | null {
  if (host === FAMILY_HOST) return FAMILY_RP_ID
  if (host === PRODUCTION_RP_ID || host.endsWith(`.${PRODUCTION_RP_ID}`)) return PRODUCTION_RP_ID
  if (host === LEGACY_TEST_HOST || host === 'localhost') return host
  return null
}

export function passkeyHostAllowed(host = location.hostname): boolean {
  return rpIdFor(host) !== null
}

const RP_ID = rpIdFor(location.hostname) ?? location.hostname

/** 鍵を使う口。隠した入り口（signer.ts）から入っているときは、拡張機能か署名アプリに頼む。kinds は、このアプリが署名する種類。 */
export const keys = new Keys(
  {
    cacheOptions: { enabled: true, timeoutMs: 60 * 1000 },
    storageOptions: { enabled: true },
    prfOptions: {
      rpId: RP_ID,
      userVerification: 'required',
      residentKey: 'required',
      requireResidentKey: true,
    },
  },
  { name: 'メッセージ', kinds: [13, 10000, 10050] },
)

/**
 * 起動時の確認は getClientCapabilities()。isPrfSupported() は使わない。
 * extension:prf が false と返ったときだけ「使えない」。返さない・取れないときは使える扱い（foundation.family）。
 * 指紋や顔認証のないPC（Linux など）は userVerifyingPlatformAuthenticator が false になる。スマートフォンやセキュリティキーのパスキーは使えるので、見ない。
 * http と IP アドレスの場所では使えない。
 */
export async function passkeysUsable(): Promise<boolean> {
  if (location.protocol !== 'https:' && location.hostname !== 'localhost') return false
  if (/^\d+\.\d+\.\d+\.\d+$/.test(location.hostname)) return false
  const PKC = (globalThis as { PublicKeyCredential?: { getClientCapabilities?: () => Promise<Record<string, boolean>> } })
    .PublicKeyCredential
  if (!PKC) return false
  if (!PKC.getClientCapabilities) return true
  try {
    const caps = await PKC.getClientCapabilities()
    return caps['extension:prf'] !== false
  } catch {
    return true
  }
}

export function currentPubkey(): string | null {
  return otherPubkey() ?? keys.getCurrentKeyInfo()?.pubkey ?? null
}

let busy: Promise<unknown> | null = null

/**
 * 鍵を使う処理を1つずつ行う。WebAuthn は一度に一つしか開けず、パスキーの確認が出ているあいだに次を頼むと
 * 「A request is already pending」で失敗するため（ブロックの一覧や新着を開く確認と、送信が重なったとき）。
 * 前の確認が済んでいれば、鍵は SDK のキャッシュにあるので、もう一度は求めない。
 * 進んでいるものがなければ、呼ばれたその場で始める（Safari は、押した処理の中でしか Face ID を出さないため）。
 * 隠した入り口（signer.ts）から入っているときは、そちらが順番を決める。
 */
async function oneAtATime<T>(task: () => Promise<T>): Promise<T> {
  if (otherPubkey()) return task()
  while (busy) await busy
  const running = task()
  const done = running.then(
    () => {},
    () => {},
  )
  busy = done
  void done.then(() => {
    if (busy === done) busy = null
  })
  return running
}

export const signer: Signer = {
  getPublicKey: () => keys.getPublicKey(),
  nip44Encrypt: (peer, text) => oneAtATime(() => keys.nip44Encrypt(peer, text)),
  nip44Decrypt: (peer, text) => oneAtATime(() => keys.nip44Decrypt(peer, text)),
  signEvent: (e) => oneAtATime(async () => keys.signEvent(e)),
}

/** 自分宛てに暗号化したもの（ブロックの一覧）を開く。ほかのアプリの古い書き方（NIP-04）も読む。 */
export async function openOwn(payload: string): Promise<string> {
  const me = currentPubkey()
  if (!me) throw new Error('no key')
  return oneAtATime(() => (payload.includes('?iv=') ? keys.nip04Decrypt(me, payload) : keys.nip44Decrypt(me, payload)))
}

/** 自分だけが開ける形に暗号化する。 */
export async function sealOwn(text: string): Promise<string> {
  const me = currentPubkey()
  if (!me) throw new Error('no key')
  return oneAtATime(() => keys.nip44Encrypt(me, text))
}

/** 「パスキーで始める」：新しいパスキーと、その PRF から直接作る Nostr の鍵。 */
export async function startWithNewPasskey(): Promise<string> {
  const credentialId = await keys.createPasskey({
    rp: { name: 'メッセージ', id: RP_ID },
    user: { name: 'メッセージ', displayName: 'メッセージ' },
  })
  const info = await keys.createNostrKey(credentialId)
  keys.setCurrentKeyInfo(info)
  return info.pubkey
}

export type LoginResult =
  | { status: 'restored'; pubkey: string }
  | { status: 'ambiguous'; candidates: NostrKeyInfo[] }
  | { status: 'unknown'; credentialId: string }

/** すでにあるパスキーでサインインする。保存済みの鍵の情報が無ければ unknown を返す。 */
export async function loginWithExistingPasskey(): Promise<LoginResult> {
  const r = await keys.loginWithPasskey()
  if (r.status === 'restored') {
    keys.setCurrentKeyInfo(r.keyInfo)
    return { status: 'restored', pubkey: r.keyInfo.pubkey }
  }
  if (r.status === 'ambiguous') return { status: 'ambiguous', candidates: r.candidates }
  return { status: 'unknown', credentialId: r.credentialId }
}

/**
 * バックアップのファイルの鍵で入る（連絡先などで取り込んだ鍵を、同じパスキーで使うとき）。
 * 入る前に、そのパスキーでこの鍵を開けることを確かめる（その場で署名するだけで、どこにも送らない）。
 * 同じパスキーにつながった別の鍵（「このパスキーの鍵で始める」で作ったもの）は、この端末の一覧から外す。
 * 外さないと、次の「パスキーでサインイン」でその別の鍵に自動で入ってしまうため。
 */
export async function signInWithBackup(info: NostrKeyInfo): Promise<string> {
  const check = await keys.signEventWithKeyInfo(
    { kind: 20000, content: '', tags: [], created_at: Math.floor(Date.now() / 1000) },
    info,
  )
  if (check.pubkey !== info.pubkey || !verifyEvent(check as Event)) throw new Error('backup does not match passkey')
  for (const other of keys.findKeyInfosByCredentialId(info.credentialId)) {
    if (other.pubkey !== info.pubkey) keys.removeKeyInfo(other.pubkey, other.credentialId)
  }
  keys.setCurrentKeyInfo(info)
  return info.pubkey
}

export function useKeyInfo(info: NostrKeyInfo): string {
  keys.setCurrentKeyInfo(info)
  return info.pubkey
}

/** unknown のとき、ユーザーが選んだ場合だけ、このパスキーから直接モードの鍵を作る。 */
export async function deriveFromPasskey(credentialId: string): Promise<string> {
  const bytes = new Uint8Array(credentialId.match(/../g)!.map((b) => parseInt(b, 16)))
  const info = await keys.createNostrKey(bytes)
  keys.setCurrentKeyInfo(info)
  return info.pubkey
}

/**
 * 既存の秘密鍵の取り込み（wrap モード）。まだ current にはしない。
 * バックアップのファイルを保存してから finishImport() で完了にする。
 */
export async function importSecretKey(seckey: Uint8Array): Promise<NostrKeyInfo> {
  try {
    const credentialId = await keys.createPasskey({
      rp: { name: 'メッセージ', id: RP_ID },
      user: { name: 'メッセージ', displayName: 'メッセージ' },
    })
    return await keys.importNostrKey(seckey, credentialId)
  } finally {
    seckey.fill(0)
  }
}

export function finishImport(info: NostrKeyInfo): string {
  keys.setCurrentKeyInfo(info)
  return info.pubkey
}

export function isKeyInfo(v: unknown): v is NostrKeyInfo {
  if (!v || typeof v !== 'object') return false
  const o = v as Record<string, unknown>
  return typeof o.credentialId === 'string' && typeof o.pubkey === 'string' && typeof o.salt === 'string'
}

export function backupCurrent(): NostrKeyInfo | null {
  return keys.backupKeyInfo()
}

/** 秘密鍵の書き出し（「鍵とリレー」の確認のシートのあと）。表示するためだけに使う。 */
export async function exportSecretHex(): Promise<string> {
  const info = keys.getCurrentKeyInfo()
  if (!info) throw new Error('no key')
  return keys.exportNostrKey(info)
}

/** サインアウト：clearCurrentKeyInfo()。clearStoredKeyInfo() は使わない。 */
export function signOut() {
  keys.clearCurrentKeyInfo()
}
