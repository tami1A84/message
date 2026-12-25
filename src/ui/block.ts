// ブロックする・解除する・ほかのアプリでもブロックする（pattern.details、pattern.conversations）。
// ブロックは @twig のアプリで共通の一覧に入る。届かなかったら、届かなかったと伝える（checks/honest-status）。

import { isUserCancel } from '../lib/nip17'
import { setBlocked, shareBlocked } from '../lib/store'
import { errorSheet } from './common'

async function attempt(job: () => Promise<void>, failed: string) {
  try {
    await job()
  } catch (e) {
    if (!isUserCancel(e)) errorSheet(`${failed}もう一度お試しください。`)
  }
}

const NOT_SHARED = 'ほかのアプリではブロックできませんでした。'

export const block = (peer: string) => attempt(() => setBlocked(peer, true), NOT_SHARED)
export const unblock = (peer: string) => attempt(() => setBlocked(peer, false), 'ブロックを解除できませんでした。')
export const shareBlocks = () => attempt(shareBlocked, NOT_SHARED)
