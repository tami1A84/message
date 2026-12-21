---
for: 人を表示するとき。アバター、名前、確認済みアドレス、Nostr IDの出し方。
materials:
  - .ghost/materials/tokens.css
---

## Usage

人は、写真 → 名前 → 確認済みアドレス → Nostr ID の順に見分ける。16進数の公開鍵は「鍵とリレー」の画面以外で出さない。

プロフィール（kind:0）もメッセージの本文も、他人が書いたデータ。長すぎる名前、制御文字、HTML、壊れた画像URLが来る前提で扱う。
知らない人の写真は、勝手に読み込むと相手に「開いた」ことが伝わりうる。

## Rules

- 名前の優先順位：`display_name` → `name` → 確認済みアドレスの@より前 → 省略したNostr ID（`npub1q3…8xk2`）。
- 名前は1行、末尾を省略する。改行と制御文字は取り除く。
- アバターは円。`object-fit: cover`、`loading="lazy"`、`decoding="async"`、`referrerpolicy="no-referrer"`。
- 写真がない・読めないときは、`--avatar-fallback-bg` の円に名前の1文字目（`Intl.Segmenter` の書記素）を `--avatar-fallback-fg` で載せる。
- 連絡先（kind:3）にいない人の会話では、写真を自動で読み込まない。頭文字の円を出す。
- 確認済みアドレス（NIP-05）は、検証できたときだけ相手の情報に出す。
- 本文はテキストとして描画する。`innerHTML` に入れない（Obligation）。リンクは `http:`・`https:`・`nostr:` だけ。

## Never

- 一覧や会話の上部に、Nostr IDを名前の代わりに大きく出さない。代わりに、省略したIDを `--text-mono` で控えめに。
- 写真がないときに、人のシルエットを出さない。代わりに、灰色の円と頭文字。
