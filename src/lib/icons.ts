// 線のアイコン1セット（Lucide の形にならい、線は 1.75px）。SF Symbols は使わない。
// 太さと大きさは CSS の svg.i（--icon）で決める。

const SVG = 'http://www.w3.org/2000/svg'

const PATHS: Record<string, string[]> = {
  filter: ['M4 7h16', 'M7 12h10', 'M10 17h4'],
  search: ['M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14', 'm20 20-3.5-3.5'],
  mic: ['M12 4a3 3 0 0 0-3 3v4.5a3 3 0 0 0 6 0V7a3 3 0 0 0-3-3Z', 'M6 11.5a6 6 0 0 0 12 0', 'M12 17.5v3'],
  compose: ['M12 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6', 'M17.5 3.5a2.1 2.1 0 0 1 3 3L12 15l-4 1 1-4z'],
  back: ['m15 18-6-6 6-6'],
  up: ['M12 19V5', 'M5 12l7-7 7 7'],
  down: ['M12 5v14', 'M19 12l-7 7-7-7'],
  chev: ['m9 18 6-6-6-6'],
  close: ['M18 6 6 18', 'm6 6 12 12'],
  plus: ['M12 5v14', 'M5 12h14'],
  check: ['M20 6 9 17l-5-5'],
  copy: ['M8 8h12v12H8z', 'M4 16V4h12'],
  userPlus: ['M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2', 'M9 3a4 4 0 1 0 0 8a4 4 0 1 0 0-8', 'M19 8v6', 'M22 11h-6'],
  key: ['M15.5 7.5a3.5 3.5 0 1 0 0 .01', 'M12.5 10.5 3 20v1h3l1-1v-2h2l1-1v-2h2l1.5-1.5'],
  trash: ['M3 6h18', 'M8 6V4h8v2', 'M19 6l-1 14H6L5 6'],
}

export function icon(name: keyof typeof PATHS | string, label?: string): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg')
  svg.setAttribute('class', 'i')
  svg.setAttribute('viewBox', '0 0 24 24')
  if (label) {
    svg.setAttribute('role', 'img')
    svg.setAttribute('aria-label', label)
  } else {
    svg.setAttribute('aria-hidden', 'true')
  }
  for (const d of PATHS[name] ?? []) {
    const p = document.createElementNS(SVG, 'path')
    p.setAttribute('d', d)
    svg.append(p)
  }
  return svg
}
