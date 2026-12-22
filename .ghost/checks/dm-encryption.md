---
name: dm-encryption
description: メッセージはNIP-17だけで送られ、受け取った包みは確かめてから表示されている。
severity: high
references:
  - flow.send
  - flow.receive
  - flow.signin
---

送る経路をたどる：kind:4 を作っていないか。リアクション（kind:7）とその取り消し（kind:5）を包まずに送っていないか。kind:14 に署名していないか。seal（kind:13）は自分の鍵で署名し、`tags` が空か。
gift wrap（kind:1059）は包みごとに新しい使い捨ての鍵で署名し、`p` は相手だけか。seal と wrap の `created_at` をずらしているか。自分宛ての写しを送っているか。
送るのが送信ボタンと「もう一度送信」からだけか。再送で包み直していないか。送り先が相手の kind:10050 だけで、インデクサーに送っていないか。
受け取る経路をたどる：wrap と seal の署名を確かめ、kind:14 の `pubkey` と seal の `pubkey` の一致を確かめてから表示しているか。
秘密鍵をアプリのコードへ取り出していないか（NIP-44 は `NosskeyManager` 経由か）。平文をログやURLに出していないか。
サインアウトで、その鍵の IndexedDB を消しているか。1つでも欠けていれば指摘する。
