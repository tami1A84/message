---
name: untrusted-content
description: メッセージとプロフィールを、HTMLとしてではなくテキストとして描画している。
severity: high
references:
  - foundation.identity
---

メッセージの本文、kind:0 の名前・画像URL を画面に出す箇所をすべて確認する。
`innerHTML`、`insertAdjacentHTML`、`outerHTML`、テンプレート文字列でHTMLを組み立てて差し込んでいれば指摘する。
リンクが `http:`／`https:`／`nostr:` 以外のスキームを通していれば指摘する。
知らない差出人の写真やリンクのプレビューを自動で読み込んでいれば指摘する。
