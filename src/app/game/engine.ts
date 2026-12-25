// Sudoku engine: a seeded daily generator plus a solver that only uses human techniques.
// Plain TypeScript with no Angular in it, so the web worker and the page can share it.
// Any change to generation or solving order changes every day's puzzle, so bump VERSION with it.

/** 81 digits, row by row. 0 is an empty cell. */
export type Grid = number[];
/** 81 candidate masks. Bit 0 is digit 1, bit 8 is digit 9. */
export type Candidates = number[];
export type Placement = [cell: number, digit: number];

export interface Step {
  name: string;
  text: string;
  cells: number[];
  units: number[];
  /** Candidates this step removes. */
  el: Placement[];
  /** The digit this step places, if it places one. */
  put?: Placement;
}

export interface Rating {
  counts: Record<string, number>;
  score: number;
  hard: number;
  chained: number;
}

export interface Puzzle extends Rating {
  date: string;
  puzzle: Grid;
  solution: Grid;
  clues: number;
  tries: number;
}

type Technique = (grid: Grid, cand: Candidates) => Step | undefined;
type Shuffle = (a: number[]) => number[];

export const VERSION = 1;
const ALL = 511;
const bits = (m: number) => { let n = 0; while (m) { m &= m - 1; n++; } return n; };
const COUNT = Array.from({ length: 512 }, (_, m) => bits(m));
export const DIGITS = Array.from({ length: 512 }, (_, m) => [1,2,3,4,5,6,7,8,9].filter(d => m >> (d - 1) & 1));
const rowOf = (c: number) => c / 9 | 0, colOf = (c: number) => c % 9, boxOf = (c: number) => (c / 27 | 0) * 3 + (c % 9 / 3 | 0);

// Units 0-8 are rows, 9-17 columns, 18-26 boxes.
export const UNITS: number[][] = Array.from({ length: 27 }, () => []);
for (let c = 0; c < 81; c++) { UNITS[rowOf(c)].push(c); UNITS[9 + colOf(c)].push(c); UNITS[18 + boxOf(c)].push(c); }
const SEES = Array.from({ length: 81 }, (_, a) => Array.from({ length: 81 }, (_, b) =>
  a !== b && (rowOf(a) === rowOf(b) || colOf(a) === colOf(b) || boxOf(a) === boxOf(b))));
export const PEERS = SEES.map(r => r.flatMap((s, i) => s ? [i] : []));

export const cellName = (c: number) => `r${rowOf(c) + 1}c${colOf(c) + 1}`;
export const unitName = (u: number) => u < 9 ? `row ${u + 1}` : u < 18 ? `column ${u - 8}` : `box ${u - 17}`;
const list = (a: (string | number)[]) => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
const names = (cs: number[]) => list(cs.map(cellName));

// name -> difficulty weight, in the order the solver tries them
const WEIGHT: Record<string, number> = {
  'Naked single': 1, 'Hidden single': 1, 'Locked candidates': 4, 'Naked pair': 5, 'Hidden pair': 7,
  'Naked triple': 8, 'Hidden triple': 11, 'X-wing': 14, 'XY-wing': 16, 'XYZ-wing': 18, 'Swordfish': 20,
  'Turbot fish': 20, 'Naked quad': 20, 'Hidden quad': 24, 'Jellyfish': 28,
  'X-chain': 30, 'XY-chain': 32, 'Alternating chain': 38,
};
const HARD = new Set(['XY-wing', 'XYZ-wing', 'Swordfish', 'Turbot fish', 'Jellyfish', 'X-chain', 'XY-chain', 'Alternating chain']);
const CHAIN = new Set(['X-chain', 'XY-chain', 'Alternating chain']);
const MAX_STRONG = 5; // longest chain allowed: 5 strong links, 9 links in all

export function candidates(grid: Grid): Candidates {
  return grid.map((v, c) => {
    if (v) return 0;
    let m = ALL;
    for (const p of PEERS[c]) if (grid[p]) m &= ~(1 << grid[p] - 1);
    return m;
  });
}

function* combos<T>(items: T[], k: number, from = 0, picked: T[] = []): Generator<T[]> {
  if (picked.length === k) { yield picked; return; }
  for (let i = from; i <= items.length - (k - picked.length); i++) yield* combos(items, k, i + 1, [...picked, items[i]]);
}

const drop = (cand: Candidates, cells: number[], mask: number): Placement[] => cells.flatMap(c => DIGITS[cand[c] & mask].map((d): Placement => [c, d]));
const where = (cand: Candidates, u: number, d: number) => UNITS[u].filter(c => cand[c] >> (d - 1) & 1);

const single: Technique = (grid, cand) => {
  for (let c = 0; c < 81; c++) if (!grid[c] && COUNT[cand[c]] === 1) {
    const d = DIGITS[cand[c]][0];
    return { name: 'Naked single', put: [c, d], el: [], cells: [c], units: [], text: `${d} is the only digit left for ${cellName(c)}.` };
  }
  return undefined;
};
const hiddenSingle: Technique = (grid, cand) => {
  for (const u of [...UNITS.keys()].slice(18).concat([...UNITS.keys()].slice(0, 18))) for (let d = 1; d < 10; d++) {
    const w = where(cand, u, d);
    if (w.length === 1) return { name: 'Hidden single', put: [w[0], d], el: [], cells: w, units: [u], text: `In ${unitName(u)}, ${d} fits only in ${cellName(w[0])}.` };
  }
  return undefined;
};
const locked: Technique = (grid, cand) => {
  for (let u = 0; u < 27; u++) for (let d = 1; d < 10; d++) {
    const w = where(cand, u, d);
    if (w.length < 2 || w.length > 3) continue;
    const others = u >= 18 ? [rowOf(w[0]), 9 + colOf(w[0])] : [18 + boxOf(w[0])];
    for (const o of others) if (w.every(c => UNITS[o].includes(c))) {
      const el = drop(cand, UNITS[o].filter(c => !w.includes(c)), 1 << d - 1);
      if (el.length) return { name: 'Locked candidates', el, cells: w, units: [u, o], text: `In ${unitName(u)}, every ${d} also sits in ${unitName(o)}. One of them must be ${d}, so ${d} can go from the rest of ${unitName(o)}.` };
    }
  }
  return undefined;
};
const SIZE: Record<number, string> = { 2: 'pair', 3: 'triple', 4: 'quad' };
const naked = (k: number): Technique => (grid, cand) => {
  for (let u = 0; u < 27; u++) {
    const open = UNITS[u].filter(c => cand[c]);
    if (open.length <= k) continue;
    for (const set of combos(open.filter(c => COUNT[cand[c]] <= k), k)) {
      const m = set.reduce((a, c) => a | cand[c], 0);
      if (COUNT[m] !== k) continue;
      const el = drop(cand, open.filter(c => !set.includes(c)), m);
      if (el.length) return { name: 'Naked ' + SIZE[k], el, cells: set, units: [u], text: `In ${unitName(u)}, ${names(set)} hold only ${list(DIGITS[m])} between them. Those digits are used up there, so they leave the other cells of ${unitName(u)}.` };
    }
  }
  return undefined;
};
const hidden = (k: number): Technique => (grid, cand) => {
  for (let u = 0; u < 27; u++) {
    const spots: Record<number, number[]> = {}; const ds: number[] = [];
    for (let d = 1; d < 10; d++) { const w = where(cand, u, d); if (w.length > 0 && w.length <= k) { ds.push(d); spots[d] = w; } }
    for (const set of combos(ds, k)) {
      const cells = [...new Set(set.flatMap(d => spots[d]))].sort((a, b) => a - b);
      if (cells.length !== k) continue;
      const m = set.reduce((a, d) => a | 1 << d - 1, 0);
      const el = drop(cand, cells, ALL & ~m);
      if (el.length) return { name: 'Hidden ' + SIZE[k], el, cells, units: [u], text: `In ${unitName(u)}, ${list(set)} fit only in ${names(cells)}. Those cells are spoken for, so every other digit leaves them.` };
    }
  }
  return undefined;
};
const FISH: Record<number, string> = { 2: 'X-wing', 3: 'Swordfish', 4: 'Jellyfish' };
const fish = (k: number): Technique => (grid, cand) => {
  for (let d = 1; d < 10; d++) for (const base of [0, 9]) {
    const cross = 9 - base, lines: [number, number[]][] = [];
    for (let i = 0; i < 9; i++) { const w = where(cand, base + i, d); if (w.length >= 2 && w.length <= k) lines.push([base + i, w]); }
    for (const set of combos(lines, k)) {
      const cells = set.flatMap(l => l[1]);
      const covers = [...new Set(cells.map(c => base ? rowOf(c) : colOf(c)))].sort();
      if (covers.length !== k) continue;
      const el = drop(cand, covers.flatMap(i => UNITS[cross + i]).filter(c => !cells.includes(c)), 1 << d - 1);
      if (el.length) return { name: FISH[k], el, cells, units: set.map(l => l[0]), text: `In ${list(set.map(l => unitName(l[0])))}, ${d} fits only within ${list(covers.map(i => unitName(cross + i)))}. Those lines take all their ${d}s from there, so ${d} leaves the rest of them.` };
    }
  }
  return undefined;
};
const wing = (xyz: boolean): Technique => (grid, cand) => {
  for (let p = 0; p < 81; p++) {
    if (COUNT[cand[p]] !== (xyz ? 3 : 2)) continue;
    const arms = PEERS[p].filter(c => COUNT[cand[c]] === 2 && (xyz ? (cand[c] & ~cand[p]) === 0 : COUNT[cand[c] & cand[p]] === 1));
    for (const [a, b] of combos(arms, 2)) {
      const z = cand[a] & cand[b];
      if (COUNT[z] !== 1) continue;
      if (xyz ? (cand[a] | cand[b]) !== cand[p] : (z & cand[p]) || ((cand[a] | cand[b]) & cand[p]) !== cand[p]) continue;
      const el = drop(cand, PEERS[a].filter(c => c !== p && SEES[c][b] && (!xyz || SEES[c][p])), z);
      const d = DIGITS[z][0];
      if (el.length) return { name: xyz ? 'XYZ-wing' : 'XY-wing', el, cells: [p, a, b], units: [], text: `Whatever goes in the pivot ${cellName(p)}, one of ${xyz ? names([p, a, b]) : names([a, b])} must be ${d}. So ${d} leaves every cell that sees ${xyz ? 'all three' : 'both'}.` };
    }
  }
  return undefined;
};

// Alternating inference chains. A node is one candidate, numbered cell * 9 + digit - 1.
// If the start is false the end must be true, so one of the two ends always holds.
function links(cand: Candidates) {
  const strong: Record<number, number[]> = {}, weak: Record<number, number[]> = {};
  const nodes: number[] = [];
  for (let c = 0; c < 81; c++) for (const d of DIGITS[cand[c]]) {
    const n = c * 9 + d - 1, b = 1 << d - 1;
    nodes.push(n);
    weak[n] = DIGITS[cand[c] & ~b].map(e => c * 9 + e - 1).concat(PEERS[c].filter(p => cand[p] & b).map(p => p * 9 + d - 1));
    const s = new Set<number>();
    if (COUNT[cand[c]] === 2) s.add(c * 9 + DIGITS[cand[c] & ~b][0] - 1);
    for (const u of [rowOf(c), 9 + colOf(c), 18 + boxOf(c)]) { const w = where(cand, u, d); if (w.length === 2) s.add((w[0] === c ? w[1] : w[0]) * 9 + d - 1); }
    strong[n] = [...s];
  }
  return { nodes, strong, weak };
}
type ChainKind = 'x' | 'xy' | 'any';
function chains(cand: Candidates, kind: ChainKind, maxStrong: number) {
  const { nodes, strong, weak } = links(cand);
  let best: { path: number[]; el: number[] } | null = null, limit = maxStrong;
  for (const start of nodes) {
    if (!strong[start].length) continue;
    const okStrong = (a: number, b: number) => kind === 'x' ? a % 9 === b % 9 : kind === 'xy' ? (a / 9 | 0) === (b / 9 | 0) : true;
    const okWeak = (a: number, b: number) => kind === 'x' ? a % 9 === b % 9 : kind === 'xy' ? a % 9 === b % 9 : true;
    const onFrom = new Map<number, number>(), offFrom = new Map([[start, -1]]);
    let off = [start];
    for (let depth = 1; depth <= limit && off.length; depth++) {
      const on: number[] = [];
      for (const a of off) for (const b of strong[a]) if (!onFrom.has(b) && okStrong(a, b)) { onFrom.set(b, a); on.push(b); }
      for (const end of on) {
        if (depth < 2) continue;
        const ws = new Set(weak[start]);
        const el = weak[end].filter(n => ws.has(n) && n !== start && n !== end);
        if (!el.length) continue;
        const path = [end];
        for (let n = end, isOn = true; ;) { n = (isOn ? onFrom : offFrom).get(n)!; if (n === -1) break; path.unshift(n); isOn = !isOn; }
        if (new Set(path).size !== path.length && start !== end) continue;
        best = { path, el }; limit = depth - 1;
        break;
      }
      if (best && depth > limit) break;
      off = [];
      for (const a of on) for (const b of weak[a]) if (!offFrom.has(b) && okWeak(a, b)) { offFrom.set(b, a); off.push(b); }
    }
    if (limit < 2) break;
  }
  return best;
}
const chain = (kind: ChainKind, label: string, maxStrong: number): Technique => (grid, cand) => {
  const r = chains(cand, kind, maxStrong);
  if (!r) return undefined;
  const nm = (n: number) => `${n % 9 + 1} in ${cellName(n / 9 | 0)}`;
  const a = r.path[0], z = r.path[r.path.length - 1];
  const el = r.el.map((n): Placement => [n / 9 | 0, n % 9 + 1]);
  const steps = r.path.map((n, i) => `${nm(n)} ${i % 2 ? 'true' : 'false'}`).join(' → ');
  return { name: label, el, cells: [...new Set(r.path.map(n => n / 9 | 0))], units: [],
    text: `Follow the chain: ${steps}. ${a === z ? `Assuming it false makes it true, so it is true.` : `So at least one end is true, and whatever conflicts with both ends goes.`}` };
};

const TECHNIQUES = [single, hiddenSingle, locked, naked(2), hidden(2), naked(3), hidden(3), fish(2), wing(false), wing(true),
  fish(3), chain('x', 'Turbot fish', 2), naked(4), hidden(4), fish(4),
  chain('x', 'X-chain', MAX_STRONG), chain('xy', 'XY-chain', MAX_STRONG), chain('any', 'Alternating chain', MAX_STRONG)];

export function nextStep(grid: Grid, cand: Candidates): Step | null {
  for (const t of TECHNIQUES) { const s = t(grid, cand); if (s) return s; }
  return null;
}
export function apply(grid: Grid, cand: Candidates, s: Step): void {
  if (s.put) {
    const [c, d] = s.put;
    grid[c] = d; cand[c] = 0;
    for (const p of PEERS[c]) cand[p] &= ~(1 << d - 1);
  }
  for (const [c, d] of s.el) cand[c] &= ~(1 << d - 1);
}
// Solve with human techniques only. Returns null if they run out.
export function solveHuman(puzzle: Grid): { grid: Grid; steps: Step[] } | null {
  const grid = puzzle.slice(), cand = candidates(grid), steps: Step[] = [];
  while (grid.includes(0)) { const s = nextStep(grid, cand); if (!s) return null; apply(grid, cand, s); steps.push(s); }
  return { grid, steps };
}

// Brute force, used only to build full grids and prove there is one solution.
export function search(puzzle: Grid, max: number, shuffle?: Shuffle): { found: number; first: Grid | null } {
  const g = puzzle.slice(), R = Array(9).fill(ALL), C = Array(9).fill(ALL), B = Array(9).fill(ALL), open: number[] = [];
  for (let c = 0; c < 81; c++) if (g[c]) { const b = 1 << g[c] - 1; R[rowOf(c)] &= ~b; C[colOf(c)] &= ~b; B[boxOf(c)] &= ~b; } else open.push(c);
  let found = 0, first: Grid | null = null;
  (function go(n: number): boolean {
    if (!n) { found++; first ||= g.slice(); return found >= max; }
    let at = 0, low = 10, mask = 0;
    for (let i = 0; i < n; i++) { const c = open[i], m = R[rowOf(c)] & C[colOf(c)] & B[boxOf(c)], k = COUNT[m]; if (k < low) { low = k; at = i; mask = m; if (k < 2) break; } }
    if (!low) return false;
    const c = open[at]; open[at] = open[n - 1]; open[n - 1] = c;
    const r = rowOf(c), k = colOf(c), x = boxOf(c);
    let stop = false;
    for (const d of shuffle ? shuffle(DIGITS[mask].slice()) : DIGITS[mask]) {
      const b = 1 << d - 1;
      g[c] = d; R[r] ^= b; C[k] ^= b; B[x] ^= b;
      stop = go(n - 1);
      R[r] ^= b; C[k] ^= b; B[x] ^= b;
      if (stop) break;
    }
    g[c] = 0; open[n - 1] = open[at]; open[at] = c;
    return stop;
  })(open.length);
  return { found, first };
}

function rng(text: string) { // FNV-1a hash into mulberry32: integer only, so every browser agrees
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return (n: number) => { h = h + 0x6D2B79F5 | 0; let t = Math.imul(h ^ h >>> 15, 1 | h); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) % n; };
}

function rate(steps: Step[]): Rating {
  const counts: Record<string, number> = {};
  for (const s of steps) counts[s.name] = (counts[s.name] || 0) + 1;
  const score = steps.reduce((a, s) => a + WEIGHT[s.name], 0);
  const hard = steps.filter(s => HARD.has(s.name)).length, chained = steps.filter(s => CHAIN.has(s.name)).length;
  return { counts, score, hard, chained };
}

const MIN_SCORE = 260, MIN_HARD = 4, MIN_CHAINS = 2, MAX_CHAINS = 8;
/**
 * Hand-picked puzzles that replace the generated one on special days.
 * The leaderboard checks solves against its own copy, so change the same day in Supabase too:
 *   update smrdoku.puzzles set givens = '...' where day = '...';
 */
const PICKED: Record<string, string> = {
  '2026-12-25': '007600000030001000506020004309800506020000030708003401200090603000300050000007800',
};

function picked(date: string): Puzzle | null {
  if (!PICKED[date]) return null;
  const puzzle = [...PICKED[date]].map(Number);
  const solved = solveHuman(puzzle);
  if (!solved) return null;
  return { date, puzzle, solution: solved.grid, clues: puzzle.filter(Boolean).length, tries: 0, ...rate(solved.steps) };
}

/** False if a saved puzzle was made before its day was picked, changed or un-picked. */
export function isCurrent(saved: Puzzle): boolean {
  const special = PICKED[saved.date];
  return special ? saved.puzzle.join('') === special : saved.tries > 0;
}

/** Makes the puzzle for a date such as 2026-12-24. The same date always gives the same puzzle. */
export function generate(date: string): Puzzle {
  const special = picked(date);
  if (special) return special;
  const rand = rng(`hard-sudoku-${VERSION}-${date}`);
  const shuffle: Shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = rand(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  for (let tries = 1; ; tries++) {
    const solution = search(Array(81).fill(0), 1, shuffle).first!;
    const puzzle = solution.slice();
    for (const c of shuffle([...Array(41).keys()])) { // remove clues in half-turn symmetric pairs
      const a = puzzle[c], b = puzzle[80 - c];
      puzzle[c] = puzzle[80 - c] = 0;
      if (search(puzzle, 2).found !== 1) { puzzle[c] = a; puzzle[80 - c] = b; }
    }
    const solved = solveHuman(puzzle);
    if (!solved) continue;
    const r = rate(solved.steps);
    if (r.hard >= MIN_HARD && r.chained >= MIN_CHAINS && r.chained <= MAX_CHAINS && r.score >= MIN_SCORE)
      return { date, puzzle, solution, clues: puzzle.filter(Boolean).length, tries, ...r };
  }
}
