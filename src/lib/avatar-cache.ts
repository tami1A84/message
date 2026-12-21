// アイコン（プロフィールの写真）を端末にキャッシュする。
// 写真のサーバーは CORS を許していないことが多いので、Service Worker のキャッシュに入れてもらう（public/sw.js）。
// 自分のアイコンと、連絡先（フォローしている人）のアイコンを入れる。連絡先から外れた人の写真は消す。ログアウトしたら消す。

const CONTACT_CACHE = 'message-contact-avatars-v1'

function post(url: string | null) {
  if (!('serviceWorker' in navigator)) return Promise.resolve()
  return navigator.serviceWorker.ready.then((reg) => reg.active?.postMessage({ type: 'my-avatar', url }))
}

let last: string | null = null

export function cacheMyAvatar(url: string | undefined) {
  if (!url || url === last) return
  last = url
  void post(url)
}

export function forgetMyAvatar(): Promise<void> {
  last = null
  // Service Worker がないとき（開発中など）は待たない
  return Promise.race([post(null), new Promise<void>((r) => setTimeout(r, 1000))])
}

// ── 連絡先のアイコン ──

let running: Promise<void> | null = null
let again = false
let latest: string[] = []

/**
 * 連絡先の写真を Cache Storage に入れる（まだ入っていないものだけ取る）。
 * 連絡先の一覧にない写真は消す。sw.js が、ここに入ったものをネットワークより先に出す。
 */
export function cacheContactPictures(urls: string[]): Promise<void> {
  latest = urls
  if (!('caches' in globalThis)) return Promise.resolve()
  if (running) {
    again = true
    return running
  }
  running = (async () => {
    do {
      again = false
      await syncContactPictures(latest)
    } while (again)
  })().finally(() => {
    running = null
  })
  return running
}

async function syncContactPictures(urls: string[]) {
  const c = await caches.open(CONTACT_CACHE)
  const keep = new Set(urls.map((u) => new URL(u).href))
  for (const req of await c.keys()) {
    if (!keep.has(req.url)) await c.delete(req)
  }
  for (const url of keep) {
    if (await c.match(url)) continue
    try {
      // 写真のサーバーは CORS を許していないことが多いので no-cors（中身は読まず、そのまま保存して出す）
      const res = await fetch(url, { mode: 'no-cors', credentials: 'omit', referrerPolicy: 'no-referrer' })
      if (res.type === 'opaque' || res.ok) await c.put(url, res)
    } catch {
      /* 取れなければ次に開いたときにもう一度 */
    }
  }
}

export async function forgetContactPictures(): Promise<void> {
  latest = []
  if (!('caches' in globalThis)) return
  await caches.delete(CONTACT_CACHE)
}
