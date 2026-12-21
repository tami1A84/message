---
name: color-roles
description: 紺（--bubble-mine）と橙（--seal）は、決めた役割にだけ使われている。
severity: medium
references:
  - foundation.color
---

`--bubble-mine` が、自分の吹き出し・送信ボタン・送信中の印以外に使われていれば指摘する。
`--seal` が、未読の点以外に使われている、または文字に使われていれば指摘する。
iOSの青、紫、グラデーション、吹き出しの影や枠線があれば指摘する。未読を色だけで伝えていれば（「未読」の読み上げや太字がない）指摘する。
