---
for: 文字を含む画面すべて。大きさ、太さ、書体、Dynamic Type、吹き出しの本文。
materials:
  - .ghost/materials/tokens.css
---

## Usage

書体はシステムフォントだけ（日本語はヒラギノ）。Webフォントは読み込まない。
大きさはiPhoneの文字サイズ（Dynamic Type）に従う。ルートに `font: -apple-system-body`、ほかは `rem`。

見本のiOS 26の「メッセージ」と同じく、タイトルは上部の中央に小さく置く（大きなタイトルは使わない）。
階層は、大きさの前に太さと色で作る。

## Rules

- 文字のスタイルは `tokens.css` の `--text-*` だけ。
- `html { font-size: 17px; font: -apple-system-body; }`（前者はSafari以外のフォールバック）。
- フォントサイズを `px` で書かない（境界線とアイコンは除く）。
- 入力欄の文字は16px相当以上（Safariの自動拡大を防ぐ）。
- 吹き出しの本文は `--text-body`。改行は残す（`white-space: pre-wrap`）。長いURLは `overflow-wrap: anywhere`。
- 日本語は `line-break: strict`。
- 絵文字だけで3つ以下のメッセージは、吹き出しを付けず `--text-emoji` で出す。
- 一覧の行：未読は名前を `--text-headline`（太字）、既読は400。プレビューは `--text-preview` で2行まで、`--label-secondary`。
- npub、鍵、リレーURLは `--text-mono` で、途中を省略する。

## Never

- 大きなタイトルを左上に置かない。代わりに、中央の `--text-title`。
- Webフォントや装飾的な書体を足さない。
