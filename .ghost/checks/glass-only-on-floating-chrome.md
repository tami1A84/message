---
name: glass-only-on-floating-chrome
description: backdrop-filterは、浮いて操作する要素にだけ使われている。
severity: high
references:
  - foundation.glass
---

変更されたCSSとマークアップで `backdrop-filter` か `--glass-filter` を使っている箇所をすべて確認する。
対象が、上部のナビゲーションボタン・名前のカプセル、一覧の下部（検索・新規メッセージ）、会話の下部（＋・入力欄）、メニュー、シートのどれでもなければ指摘する。
吹き出し、一覧の行、相手の情報の面、画面の背景に使っている場合、ガラスの中にガラスを重ねている場合、`-webkit-backdrop-filter` がない場合も指摘する。
