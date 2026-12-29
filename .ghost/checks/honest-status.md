---
name: honest-status
description: Nostrで確かめられない状態を見せていない。
severity: medium
references:
  - flow.send
  - foundation.voice
---

「既読」「入力中」「届きました」の表示や、それを送る処理があれば指摘する。
「送信済み」が、リレーの `OK true` を受け取る前に出ていれば指摘する。
削除の文言が「この端末から」を言わずに、相手からも消えるように見せていれば指摘する。
押しても何も起きないボタン（ビデオ、電話、使えないマイク）があれば指摘する。検索欄のマイクは、iPhone で聞き取りがあるときだけ出す（`platform.safari`）。
