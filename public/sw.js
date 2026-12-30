// 骨組み（HTML、CSS、JS、アイコン）をキャッシュする（platform.safari）。
// アイコンや骨組みを変えたら CACHE の番号を上げる。
const CACHE = 'message-shell-v4'
/** 自分のアイコン（プロフィールの写真）だけを入れておくキャッシュ。ログアウトで消す。 */
const AVATAR_CACHE = 'message-my-avatar-v1'
const AVATAR_KEY = '/__my-avatar-url'
/** 連絡先（フォローしている人）の写真。ページが入れ、ここでは先に出すだけ。ログアウトで消す。 */
const CONTACT_CACHE = 'message-contact-avatars-v1'
const SHELL = ['/', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/art-192.png', '/icons/apple-touch-icon.png']

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE && k !== AVATAR_CACHE && k !== CONTACT_CACHE).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  )
})

// ── 自分のアイコン ──
// ページから {type: 'my-avatar', url} を受け取り、その URL の画像だけをキャッシュから先に出す。
// url が null ならキャッシュを消す（ログアウト）。
let myAvatarUrl = null
const ready = caches
  .open(AVATAR_CACHE)
  .then((c) => c.match(AVATAR_KEY))
  .then((r) => (r ? r.text() : ''))
  .then((u) => {
    if (myAvatarUrl === null) myAvatarUrl = u
  })

self.addEventListener('message', (e) => {
  if (e.data?.type !== 'my-avatar') return
  e.waitUntil(setMyAvatar(typeof e.data.url === 'string' ? e.data.url : null))
})

async function setMyAvatar(url) {
  await ready
  if (url && !url.startsWith('https:')) return
  if (!url) {
    myAvatarUrl = ''
    await caches.delete(AVATAR_CACHE)
    return
  }
  if (url === myAvatarUrl) return
  myAvatarUrl = url
  await caches.delete(AVATAR_CACHE)
  const c = await caches.open(AVATAR_CACHE)
  await c.put(AVATAR_KEY, new Response(url))
  await refreshAvatar(c, url)
}

// ── 連絡先のアイコン ──
// ページが CONTACT_CACHE に入れた写真は、ネットワークより先に出す。入っていなければ普通に取りに行く。
async function contactOrFetch(req) {
  const hit = await (await caches.open(CONTACT_CACHE)).match(req.url)
  return hit || fetch(req)
}

function fetchAvatar(url) {
  // 写真のサーバーは CORS を許していないことが多いので no-cors（中身は読まず、そのまま保存して出す）
  return fetch(url, { mode: 'no-cors', credentials: 'omit', referrerPolicy: 'no-referrer' })
}

async function refreshAvatar(c, url) {
  try {
    const res = await fetchAvatar(url)
    if (res.type === 'opaque' || res.ok) await c.put(url, res.clone())
    return res
  } catch {
    return null
  }
}

async function avatarResponse(e, url) {
  const c = await caches.open(AVATAR_CACHE)
  const hit = await c.match(url)
  if (hit) {
    // 保存したものをすぐ出し、裏で新しくしておく
    e.waitUntil(refreshAvatar(c, url))
    return hit
  }
  return (await refreshAvatar(c, url)) ?? fetchAvatar(url)
}

self.addEventListener('fetch', (e) => {
  const req = e.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (myAvatarUrl && req.url === myAvatarUrl) {
    e.respondWith(avatarResponse(e, req.url))
    return
  }
  // 起きた直前で、保存した URL をまだ読み終えていないとき
  if (myAvatarUrl === null && req.destination === 'image' && url.origin !== self.location.origin) {
    e.respondWith(ready.then(() => (req.url === myAvatarUrl ? avatarResponse(e, req.url) : contactOrFetch(req))))
    return
  }
  if (req.destination === 'image' && url.origin !== self.location.origin) {
    e.respondWith(contactOrFetch(req))
    return
  }
  if (url.origin !== self.location.origin) return
  // 隅のゴーストへの取り次ぎ（here.html）は、骨組みの '/' を上書きしないように、触らない
  if (url.pathname === '/here.html' || url.pathname === '/here.js') return
  if (req.mode === 'navigate') {
    // HTML はネットワークを先に。届かなければ保存した骨組み。
    e.respondWith(
      fetch(req)
        .then((res) => {
          // 骨組みとして残すのは、正しく届いたものだけ（エラーの画面を、オフラインのときに出さない）
          if (res.ok && res.type === 'basic') {
            const copy = res.clone()
            void caches.open(CACHE).then((c) => c.put('/', copy))
          }
          return res
        })
        .catch(() => caches.match('/')),
    )
    return
  }
  // 名前にハッシュの付いた JS・CSS とアイコンは、キャッシュを先に。
  e.respondWith(
    caches.match(req).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok && (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/'))) {
            const copy = res.clone()
            void caches.open(CACHE).then((c) => c.put(req, copy))
          }
          return res
        }),
    ),
  )
})
