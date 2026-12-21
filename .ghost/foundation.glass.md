---
for: ガラス素材（backdrop-filter）を使う場所と使い方。ナビゲーションボタン、下部の検索と新規メッセージ、入力欄、メニュー、シート。
materials:
  - .ghost/materials/tokens.css
---

## Usage

ガラスは、内容の上に浮いて操作するものだけに使う。吹き出しや一覧が、下を通り抜けて透けて見える。

ガラスを使う場所は5つだけ：

1. 上部のナビゲーションボタン（編集、フィルター、戻る、×）と、会話の上部の名前のカプセル
2. 一覧の下部（検索のカプセル、新規メッセージの円）
3. 会話の下部（＋の円、入力欄のカプセル）
4. メニュー（`popover`）
5. シート（新規メッセージ）

## Rules

- `background: var(--glass-fill)`、`-webkit-backdrop-filter: var(--glass-filter)`、
  `backdrop-filter: var(--glass-filter)`、`box-shadow: var(--glass-edge), var(--glass-shadow)` の組み合わせ。
  `-webkit-` 付きを必ず併記する。
- ボタンと入力欄は `--radius-control`。メニューとシートは `--radius-surface`。
- `prefers-reduced-transparency` と `prefers-contrast: more` では、トークンの側で `--glass-fallback` に切り替わる。コンポーネントで上書きしない。
- ガラスの上の文字とアイコンは `--label`。

## Never

- 吹き出し、一覧の行、相手の情報の面、画面の背景をガラスにしない。代わりに、不透明な面。
- ガラスの上にガラスを重ねない（入力欄の中の送信ボタンは、ガラスではなく `--bubble-mine` の塗り）。
