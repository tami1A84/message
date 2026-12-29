# AGENTS.md

「メッセージ」は、iPhoneのSafari（ホーム画面Webアプリ）向けの、Nostrの暗号化DM（NIP-17）のクライアントです。
画面の組み立ては、iOS 26 の「メッセージ」を手本にしています（一覧 → 会話 → 相手の情報、新規メッセージのシート）。

## デザインとブランド

UI、コピー、鍵・暗号化・送り先のリレーを作る前に、必ず ghost のガイドを読んでください。

```sh
npx @design-intelligence/ghost gather "<これからやること>"
npx @design-intelligence/ghost pull <当てはまるID…>
```

- トークンの出どころは `.ghost/materials/tokens.css` だけです。色・角丸・余白・時間を直接書かないでください。
- 見本は `.ghost/materials/example.screens.html`（ブラウザで開けます）。
- アプリアイコンの元の絵は `.ghost/materials/app-icon-source.jpg` です。描き直さないでください。ホーム画面のアイコンは白い地を残さず、`.ghost/materials/app-icon-square.jpg`・`app-icon-maskable.jpg` から `python3 scripts/build-icons.py` で書き出します。
- 変更したら `npx @design-intelligence/ghost validate` と
  `npx @design-intelligence/ghost review --base "$(git merge-base origin/main HEAD)"` を実行してください。
- 送るのは NIP-17 だけです（kind:4 は使いません）。「既読」「入力中」は作りません。
- 説明文は置きません。エラーのときだけ1文出します。
- ガイドに書かれていない、鍵・署名・暗号化・公開する書き込み・送り先のリレー・新しい画面に関わる判断は、実装する前に人間に確認してください。
- atwig.xyz への引っ越し（オーナーの決定、2026-12-21、連絡先 issue #20）：4つのアプリを contact・message・post・relay の .atwig.xyz にまとめる。`message.atwig.xyz` で動くときだけ、パスキーの rpId を `atwig.xyz`（4つで共通）にし、「連絡先に追加」のリンクを contact.atwig.xyz に向ける（`src/lib/keys.ts` の `rpIdFor`・`onFamilyDomain`）。今のドメインでの動きは変えない。
- 初回の画面とサインインは、@twig の4つのアプリ（連絡先・メッセージ・ポスト・リレー）で同じ形・順・言葉にする（オーナーの依頼、2026-12-22）。決まりは `.ghost/flow.signin.md` の「4つのアプリで共通」。1つを変えるときは、4つを一緒に変える。
- 4つのアプリ（連絡先・メッセージ・ポスト・リレー）で共通にする部品と決まり（鍵とパスキー、人の表し方、時刻、言葉、コピー、リレー、シート、アイコン、トークン）は `.ghost/foundation.family.md` にある。4つに同じ文で置くので、1つを変えるときは4つを一緒に変える（オーナーの依頼、2026-12-22）。共通部品のコピー（同じ名前のファイル）を直すときは、同じ部品を持つアプリのコピーも同じに直す。
- パソコン（マウスとキーボード）での画面は `.ghost/foundation.desktop.md`。9つのアプリで同じ決まり（前半）と、このアプリの分け方（最後の節）がある。左に会話の一覧、右に会話を並べる（`src/main.ts` の `arrange`、`src/lib/desk.ts`）、キーは `src/lib/shortcuts.ts`。スタイルは `src/desktop.css` だけに書き、ぜんぶを `(hover: hover) and (pointer: fine)` の中に入れる。iPhone の画面は変えない（オーナーの依頼、2026-12-26）。
- 隅のゴーストに、いま開いている会話を答える部品（`public/here.html`・`public/here.js`・`src/lib/here.ts`）は、ポストと同じ形。答えの形は ghost.atwig.xyz の `src/lib/here.ts` と揃える。`here.html` と `here.js` は、どのアプリでも同じファイル。
- 検索欄のマイクは `src/lib/dictate.ts`（決まりは `.ghost/platform.safari.md` の「検索のマイク」）。連絡先・ポストは `app/dictate.js`、メッセージ・リレー・カレンダーは `src/lib/dictate.ts` で、中身は同じ。直すときは、5つとも同じに直す（オーナーの依頼、2026-12-29）。
