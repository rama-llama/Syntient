// Tiny drawings for the "Add a view" list, 40 by 28. c1 = main colour, c2 = quiet.
const ticks = (rows) => rows.map((r, y) => r.map((x) => `<path class="c${y === 2 ? 1 : 2}" d="M${x} ${3 + y * 5}v3.500"/>`).join('')).join('');
const bars = (a, f = () => 2) => a.map((h, i) => `<path class="c${f(i)} w3" d="M${4 + i * 4} 25v-${h}"/>`).join('');
const base = '<path class="c2 thin" d="M3 25.500h34"/>';
export const SKETCH = {
  raster: ticks([[4, 9, 17, 26, 33], [6, 14, 15, 30], [5, 8, 12, 19, 22, 28, 35], [10, 24, 31], [3, 13, 20, 27, 36]]),
  cells: [5, 11, 17, 23].map((y, i) => `<path class="c${i === 1 ? 1 : 2} w3" d="M4 ${y}h9M18 ${y}h6M29 ${y}h7"/>`).join(''),
  response: ticks([[6, 17, 19, 23], [16, 18, 21, 25], [11, 17, 20, 22]]) + '<path class="c1" d="M3 25h11c2 0 2-7 4-7s4 6 8 7h11"/>',
  tuning: '<path class="c1" d="M4 22C12 22 14 5 20 5s8 17 16 17"/><circle class="f1" cx="20" cy="5" r="2.500"/>' + base,
  rate: '<path class="c1" d="M3 20l5-6 4 4 5-9 5 7 4-3 5 6 6-8"/>' + base,
  population: [0, 1, 2, 3, 4].map((y) => [0, 1, 2, 3, 4, 5, 6].map((x) => `<rect class="f${(x * 3 + y * 5) % 4 < 1 || x === 3 ? 1 : 2}" opacity="${0.35 + ((x + y * 2) % 3) * 0.3}" x="${3 + x * 5}" y="${3 + y * 4.6}" width="4.600" height="4.200"/>`).join('')).join(''),
  path: '<path class="c1" d="M20 14c-2-9 12-12 14-5s-8 8-14 5z"/><path class="c2" d="M20 14c-9-6-17 0-14 6s13 1 14-6z"/><circle class="f1" cx="20" cy="14" r="2"/>',
  pair: bars([5, 6, 5, 7, 6, 21, 6, 5, 6], (i) => (i === 5 ? 1 : 2)) + '<path class="c2 thin" d="M20 3v22" stroke-dasharray="2 2"/>',
  links: '<circle class="c2" cx="20" cy="14" r="11"/><path class="c1" d="M11 8q9 6 17 13M31 13q-10 0-19 7"/><circle class="f1" cx="28" cy="21" r="2.200"/><circle class="f1" cx="12" cy="20" r="2.200"/>',
  gaps: bars([2, 5, 12, 20, 17, 12, 7, 4, 2], (i) => (i > 1 && i < 6 ? 1 : 2)) + base,
  rhythm: bars([13, 7, 13, 5, 0, 5, 13, 7, 13], (i) => (i % 2 ? 2 : 1)) + base,
  shape: '<path class="c1" d="M3 11h9c2 0 3 14 5 14s2-20 5-20 3 6 15 6"/>',
  types: [[9, 7], [12, 11], [10, 13], [25, 19], [29, 16], [32, 21], [27, 23], [22, 17]].map(([x, y], i) => `<circle class="f${i < 3 ? 1 : 2}" cx="${x}" cy="${y}" r="2"/>`).join('') + '<path class="c2 thin" d="M17 3v22" stroke-dasharray="2 2"/>',
  score: [5, 13, 21].map((y, i) => `<path class="c2 w4" opacity=".6" d="M13 ${y}h14"/><circle class="f1" cx="${[20, 34, 17][i]}" cy="${y}" r="2.400"/>`).join('') + '<path class="c2" d="M4 5l1.500 1.500 2.500-3M4 21l1.500 1.500 2.500-3M4.500 11.500l3 3M7.500 11.500l-3 3"/>',
  twin: '<path class="c1" d="M8 3v5M15 3v5M18 3v5M23 3v5M31 3v5"/><path class="c2" d="M6 11v5M16 11v5M20 11v5M22 11v5M33 11v5"/><path class="c2 w4" opacity=".5" d="M3 25h9c3 0 3-4 7-4s5 4 8 4h9"/><path class="c1" d="M3 25h9c3 0 3-5 7-5s4 5 8 5h9"/>',
  both: bars([2, 9, 5, 9, 15, 17, 12, 7, 3], () => 1) + '<path class="c2" d="M4 25c8 0 9-17 18-17s8 16 15 17"/>' + base,
  volts: '<path class="c2 thin" d="M3 9h34" stroke-dasharray="2 2"/><path class="c1" d="M3 23c3-6 5-2 7-7s3-3 4-7V3v20c4-2 4-7 7-6s4-6 6-8V3v20c3 0 5-5 9-6"/>',
  brain: '<path class="c2" d="M6 16C4 8 12 3 20 4s15 4 14 12-8 6-11 7-3 2-6 1-10-2-11-8z"/><circle class="f1" cx="26" cy="12" r="3"/><path class="c2 thin" d="M12 8c4 1 3 5 8 4M14 17c3-2 6 0 8-2"/>',
  matrix: [0, 1, 2, 3, 4].map((y) => [0, 1, 2, 3, 4].map((x) => `<rect class="f${Math.floor(x / 2) === Math.floor(y / 2) ? 1 : 2}" opacity="${Math.floor(x / 2) === Math.floor(y / 2) ? 0.9 : 0.35}" x="${8 + x * 5}" y="${2 + y * 5}" width="4.500" height="4.500"/>`).join('')).join(''),
  strongest: [5, 12, 19].map((y, i) => `<path class="c2 thin" d="M4 ${y}h32"/><circle class="f${i ? 2 : 1}" cx="${32 - i * 6}" cy="${y}" r="2.500"/>`).join(''),
  signal: '<path class="c1" d="M3 16c4-12 6-12 9 0s6 9 9-2 6-8 8 2 4 4 8-4"/>' + base,
  ring: '<circle class="c2" cx="20" cy="14" r="11"/><path class="c1" d="M10 9q10 5 20 0M10 19q10-5 20 0M20 3q-2 11 0 22"/>',
  carpet: [4, 9, 14, 19, 24].map((y, i) => `<path class="c${i % 2 ? 2 : 1} w4" d="M3 ${y}h${8 + i * 2}M${15 + i * 2} ${y}h7M${27 + i} ${y}h${9 - i}"/>`).join(''),
  slices: '<circle class="c2" cx="9" cy="14" r="6"/><circle class="c2" cx="21" cy="14" r="5"/><circle class="c2" cx="32" cy="14" r="5"/><circle class="f1" cx="11" cy="13" r="2"/><circle class="f1" cx="21" cy="12" r="1.800"/><circle class="f1" cx="33" cy="15" r="1.800"/>',
  spectro: [5, 11, 17, 23].map((y, i) => `<path class="c${i === 2 ? 1 : 2} w4" opacity="${i === 2 ? 1 : 0.4}" d="M3 ${y}h${i === 2 ? 14 : 34}${i === 2 ? 'M23 17h10' : ''}"/>`).join(''),
  scalp: '<circle class="c2" cx="20" cy="15" r="10.500"/><path class="c2" d="M17.500 5L20 1.500 22.500 5"/><ellipse class="f1" cx="20" cy="21" rx="6" ry="3"/>',
  traces: [5, 13, 21].map((y, i) => `<path class="c${i === 1 ? 1 : 2}" d="M3 ${y}l3-2 3 4 3-5 3 4 3-3 3 4 3-4 3 3 3-3 3 3 3-2"/>`).join(''),
  psd: '<path class="c1" d="M4 4c3 10 6 12 9 12s2-6 4-6 2 9 6 10 9 2 13 3"/>' + base,
};
