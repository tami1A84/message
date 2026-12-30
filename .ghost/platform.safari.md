---
for: HTMLのhead、マニフェスト、アプリアイコン、ビューポート、スクロール、キーボード、ストレージ、オフライン、通知とバッジ、共有、URL。
materials:
  - .ghost/materials/app-icon-source.jpg
---

## Usage

前提は **iOS 18以降のSafariで、ホーム画面に追加したWebアプリ**（見本はiOS 26）。タブで開いても動くが、基準はホーム画面から起動した状態。
ネイティブらしさは、OSの仕組みにそのまま乗ることで作る：文書のスクロール、システムフォント、OSのキーボード、バッジ、Web Push、共有シート。

## Rules

### head とマニフェスト

- ビューポートは `width=device-width, initial-scale=1, viewport-fit=cover`。拡大を禁止しない（Obligation）。
- `theme-color` はライトとダークで2つ（値は `--bg-plain`）。
- `manifest.webmanifest`：`"display": "standalone"`、`"lang": "ja"`、`"name"`・`"short_name"` は「メッセージ」、`id` と `start_url` は `/#/`。
  あわせて `<meta name="apple-mobile-web-app-title" content="メッセージ">`。

### アプリアイコン

- 元の絵は `.ghost/materials/app-icon-source.jpg`（1024×1024、粘土の吹き出し）。描き直さず、色も変えない。アプリの中の画面で見せる絵（`art-*.png`）は、元の絵を縮めるだけ。
- ホーム画面とタブのアイコンは、白い地を残さず、粘土の色を端まで（オーナーの依頼、2026-12-23）。元の絵の粘土の地を端まで延ばした
  `.ghost/materials/app-icon-square.jpg` と、引きにして被写体を安全な円に収めた `app-icon-maskable.jpg` から書き出す。被写体は描き直さない。
- `scripts/build-icons.py` で書き出す：`apple-touch-icon` 180px、192px・512px（`any`）、512px の maskable。
- 角丸は付けない（OSが付ける）。地は透過にしない。
- 起動画面は `--bg-plain` の無地。

### 画面とスクロール

- 高さは `100dvh` と `env(safe-area-inset-*)`。`100vh` は使わない。
- スクロールするのは文書（`body`）。ステータスバーのタップで先頭へ、慣性スクロールをそのまま使う。
- 会話を開いたら `scrollTo(0, document.scrollingElement.scrollHeight)` を描画の直後に1回（アニメーションなし）。古いメッセージを上に足すときは、見ている吹き出しの位置を保つ（`overflow-anchor` に頼らず、足す前後の高さの差を戻す）。
- キーボード：`visualViewport` の `resize` と `scroll` に合わせて、会話の下部（＋と入力欄）をキーボードのすぐ上に置く。最後の吹き出しも一緒に上げる。
- 入力欄にフォーカスしたとき、Safariが画面ごと押し上げた分（`visualViewport.offsetTop`）を打ち消す。上部のガラスが画面外へ出ないこと。
- 押せる要素は `-webkit-tap-highlight-color: transparent` と `touch-action: manipulation`。
- 一覧のスクロール位置は、会話から戻ったら元に戻す。

### データ

- 復号したメッセージ、会話の一覧、既読の位置、プロフィール、ブロックは IndexedDB に、鍵（公開鍵）ごとに保存する（保存の範囲は `flow.receive`）。
- 起動したら、まず保存した一覧を出し（500ms以内）、それからリレーに新着を取りに行く。
- 初回の同期のあとで `navigator.storage.persist()`。
- Safariのタブで開いている（`navigator.standalone !== true`）ときは、一覧の最下部に一度だけ「Safariの共有メニューから「ホーム画面に追加」すると、通知が届き、データが消えにくくなります。」を出す（閉じたら二度と出さない。`foundation.family`）。
- Service Worker で骨組み（HTML、CSS、JS、アイコン）をキャッシュする。アイコンや骨組みを変えたらキャッシュ名を上げる。
- リレーのWebSocketは `visibilitychange` と `pageshow` で張り直す。

### 通知とバッジ（ホーム画面のWebアプリだけ）

- `navigator.setAppBadge(未読の会話の数)`。0なら `clearAppBadge()`。知らない差出人とブロック中は数えない。
- Web Pushの許可は、ユーザーが「通知を受け取る」を押したときに求める。起動時には求めない。
  Web Push は後回し（オーナーの決定、2026-12-21）。作るときも、通知の本文にメッセージの中身を入れない（「新しいメッセージ」だけ）。

### URL と共有

- 会話は `#/c/<npub>` で直接開ける。ほかのアプリ（連絡先など）からの「メッセージ」のリンクはこれを使う。
  鍵がなければ、サインインのあとでその会話を開く。
- コピーは `navigator.clipboard.writeText()`。コピーしたら、その場に「コピーしました」と短く出す。
- シートは `<dialog>` と `showModal()`、メニューは `popover`。

### 検索のマイク（オーナーの依頼、2026-12-29）

- 検索欄の右端にマイクを置く。iPhone だけ。パソコンと、聞き取り（`SpeechRecognition`）のない iPhone には出さない。検索のほかの入力欄には置かず、iOSのキーボードのマイクに任せる。
- 押すと iPhone の聞き取りで、話した言葉を欄に入れ、打ったときと同じに絞り込む。2秒とだえたら終わる。もう一度押しても終わる。入れるだけで、確定や送信はしない。
- 聞いているあいだは、マイクの円を `--tint` で塗り、欄の薄い字を「聞いています」にする。何も聞こえなければ「聞き取れません」、許可がなければ「使えません」と出し、前の言葉に戻す。
- iOS 27 には、2回目から黙る不具合がある（WebKit 326069・321436・331739）。黙ったあとは、マイクを押すと欄を開き、キーボードのマイクで話せるようにする。アプリを開き直すと、また聞き取りから試す。
- 声は、iPhone の中で聞き取れないとき、Apple に送られることがある。@twig には届かない。
- 部品は `src/lib/dictate.ts`。検索のある5つのアプリ（連絡先・メッセージ・ポスト・カレンダー・リレー）で同じ中身にする。
- ページのヘッダー（CSP）は `vercel.json`。スクリプトは自分のものだけ、つなぐ先は `wss:` と `https:`、写真は `https:`。読み込むものやつなぐ先を増やすときは、ここも直す。`here.html` を枠に入れられるのは、ゴーストだけ。

## Never

- `alert()`・`confirm()`・`prompt()` を使わない。代わりに、`<dialog>` のシート。
- `user-scalable=no` や `maximum-scale` で入力時の拡大を防がない。代わりに、入力欄の文字を16px相当以上に。
- Chrome向けのインストールボタン（`beforeinstallprompt`）を前提にしない。代わりに、共有メニューの「ホーム画面に追加」。
- 会話の中を内側の `overflow: auto` の箱でスクロールさせない。
