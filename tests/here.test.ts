// 隅のゴーストへの取り次ぎ（public/here.js と src/lib/here.ts）。ゴースト以外には何も渡さない。
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { answerHere, type Opened } from '../src/lib/here'

const GHOST = 'https://ghost.atwig.xyz'
type Heard = (e: object) => void

/** 同じ名前どうしで、自分以外に届く、にせの BroadcastChannel */
function air() {
  const all: { on: Heard[] }[] = []
  return class {
    on: Heard[] = []
    constructor(readonly name: string) {
      all.push(this)
    }
    addEventListener(_: string, f: Heard) {
      this.on.push(f)
    }
    postMessage(data: unknown) {
      for (const c of all) if (c !== this) c.on.forEach((f) => f({ data: structuredClone(data) }))
    }
  }
}

function frame(Channel: unknown) {
  const got: [unknown, string][] = []
  const parent = { postMessage: (data: unknown, to: string) => got.push([data, to]) }
  const on: Heard[] = []
  const window = { parent, addEventListener: (_: string, f: Heard) => on.push(f) }
  new Function('window', 'BroadcastChannel', readFileSync('public/here.js', 'utf8'))(window, Channel)
  return { got, parent, send: (e: object) => on.forEach((f) => f(e)) }
}

function app(Channel: unknown, now: () => Opened | null, desktop = true) {
  const on: Record<string, () => void> = {}
  vi.stubGlobal('BroadcastChannel', Channel)
  vi.stubGlobal('window', { matchMedia: () => ({ matches: desktop }), addEventListener: (k: string, f: () => void) => (on[k] = f) })
  vi.stubGlobal('document', { hasFocus: () => false })
  answerHere(now)
  return on
}
afterEach(() => vi.unstubAllGlobals())

const opened: Opened = { me: 'a'.repeat(64), kind: 'person', id: 'b'.repeat(64) }

describe('隅のゴーストへの取り次ぎ', () => {
  it('ゴーストに聞かれたら、開いている会話の相手と、離れた時刻だけを、ゴースト宛てに返す', () => {
    const Channel = air()
    const on = app(Channel, () => opened)
    const f = frame(Channel)
    expect(f.got).toEqual([[{ ready: true }, GHOST]])
    on.blur!()
    f.send({ origin: GHOST, source: f.parent, data: { ask: 'q1' } })
    expect(f.got[1]).toEqual([{ here: { ask: 'q1', ...opened, focused: false, left: expect.any(Number) } }, GHOST])
    expect((f.got[1]![0] as { here: { left: number } }).here.left).toBeGreaterThan(0)
  })

  it('ほかのサイト、ほかの窓、形の違う問いには応えない。返す先は、いつもゴーストだけ', () => {
    const Channel = air()
    app(Channel, () => opened)
    const f = frame(Channel)
    f.send({ origin: 'https://evil.example', source: f.parent, data: { ask: 'q' } })
    f.send({ origin: GHOST, source: {}, data: { ask: 'q' } })
    f.send({ origin: GHOST, source: f.parent, data: { ask: 1 } })
    f.send({ origin: GHOST, source: f.parent, data: null })
    expect(f.got).toHaveLength(1)
    expect(f.got.every(([, to]) => to === GHOST)).toBe(true)
  })

  it('サインインしていないときと、iPhone では、答えない', () => {
    for (const [now, desktop] of [[() => null, true], [() => opened, false]] as const) {
      const Channel = air()
      app(Channel, now, desktop)
      const f = frame(Channel)
      f.send({ origin: GHOST, source: f.parent, data: { ask: 'q' } })
      expect(f.got).toHaveLength(1)
    }
  })
})
