// 自分のアイコン（プロフィールの写真）を端末にキャッシュする。
// 写真のサーバーは CORS を許していないことが多いので、Service Worker のキャッシュに入れてもらう（public/sw.js）。
// 他の人の写真はキャッシュしない。ログアウトしたら消す。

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
