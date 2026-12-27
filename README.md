# メッセージ

iPhone の Safari（ホーム画面の Web アプリ）向けの、Nostr の暗号化 DM（NIP-17）のクライアントです。
画面・コピー・挙動は `.ghost/` のブランドガイドに従います（AGENTS.md を参照）。

## 場所

- 本番：https://www.nmessage.xyz （パスキーの rpId は `nmessage.xyz`）
- パスキーを作れるのは `nmessage.xyz` とそのサブドメイン、`localhost`。PR のプレビューでは作れません。

## 動かす

```sh
npm install
npm run dev      # http://localhost:5173 （パスキーは localhost で作れます）
npm test         # NIP-17 の包み方・開き方と、文字の整え方のテスト
npm run build    # dist/ に書き出し
```

## 構成

- `src/lib/nip17.ts` — kind:14 → seal（kind:13）→ gift wrap（kind:1059）。開くときは署名と差出人の一致を確かめる。
- `src/lib/keys.ts` — Nosskey（パスキー）。自分の鍵の暗号化・復号・署名はすべて `NosskeyManager` を通す。
- `src/lib/signer.ts` — 隠した入り口（Nostr Login と NIP-07 の拡張機能）。署名・暗号化・復号を、そちらに頼む。
- `src/lib/store.ts` — 状態、受信の購読、送信・再送、リアクション、受信用のリレー（kind:10050）。
- `src/lib/db.ts` — 鍵ごとの IndexedDB。ログアウトで消す。
- `src/ui/` — 一覧、会話、相手の情報、鍵とリレー、新規メッセージ、初回の画面。
- `src/app.css` — スタイル。トークンは `.ghost/materials/tokens.css` だけから読む。
- `public/icons/` — `.ghost/materials/app-icon-square.jpg`・`app-icon-maskable.jpg` から `python3 scripts/build-icons.py` で書き出したアイコン（`art-*.png` はアプリの中で見せる元の絵）。
