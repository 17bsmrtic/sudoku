// Makes the daily puzzles and writes them to public/puzzles, one file per year.
//
//   node tools/make-puzzles.ts 2030-01-01 2030-12-31
//
// Days that already have a puzzle are left alone, so it is safe to stop and run again.
// It also writes supabase/puzzles.sql, which the leaderboard needs: run that in Supabase's SQL Editor.
//
// Dad puzzles are rare, so they come from a pool of originals in tools/dad-originals.json. Each day takes
// the next original and relabels, turns and shuffles it until it looks like a different puzzle.
// Add a number of minutes at the end to look for more originals first. More originals means fewer repeats:
//
//   node tools/make-puzzles.ts 2030-01-01 2030-12-31 60
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { rate, search, solveHuman, type Grid } from '../src/app/game/engine.ts';
import { LEVELS, type Level } from '../src/app/game/levels.ts';

const FOLDER = 'public/puzzles';
const ORIGINALS_FILE = 'tools/dad-originals.json';
const SQL_FILE = 'supabase/puzzles.sql';
/** The leaderboard began on this day, so earlier puzzles never need to be in the database. */
const FIRST_RANKED = '2026-12-24';

interface Entry {
  givens: string;
  rating: number;
}
type Year = Record<string, Partial<Record<Level, Entry>>>;

const pick = (n: number) => Math.floor(Math.random() * n);
const shuffle = (a: number[]) => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = pick(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

/** Removes clues in half-turn symmetric pairs while there is still only one solution. */
function dig(grid: Grid): Grid {
  for (const c of shuffle([...Array(41).keys()])) {
    const a = grid[c], b = grid[80 - c];
    if (!a && !b) continue;
    grid[c] = grid[80 - c] = 0;
    if (search(grid, 2).found !== 1) {
      grid[c] = a;
      grid[80 - c] = b;
    }
  }
  return grid;
}

/** The rating, or 0 if the puzzle would need guessing. Every puzzle needs at least two advanced steps. */
function rating(grid: Grid): number {
  const solved = solveHuman(grid);
  if (!solved) return 0;
  const { score, hard } = rate(solved.steps);
  return hard >= 2 ? score : 0;
}

/** Puts a few clues back and digs again, which gives a related puzzle with the same solution. */
function vary(grid: Grid, solution: Grid): Grid {
  const next = [...grid];
  for (let k = 1 + pick(3); k > 0; k--) {
    const c = pick(41);
    next[c] = solution[c];
    next[80 - c] = solution[80 - c];
  }
  return dig(next);
}

/** Keeps varying a puzzle, taking every change that makes it harder, until it reaches the range. */
function climb(min: number, max: number, start: number, patience: number): { grid: Grid; solution: Grid } {
  for (;;) {
    const solution = search(Array(81).fill(0), 1, shuffle).first!;
    let grid = dig([...solution]);
    let score = rating(grid);
    if (score < start || score > max) continue;
    for (let stuck = 0; score < min && stuck < patience; stuck++) {
      const next = vary(grid, solution);
      const nextScore = rating(next);
      if (nextScore > score && nextScore <= max) {
        grid = next;
        score = nextScore;
        stuck = 0;
      }
    }
    if (score >= min) return { grid, solution };
  }
}

/** Relabels the digits and swaps rows and columns in ways that keep the rules and the symmetry. */
function disguise(grid: Grid): Grid {
  const digits = [0, ...shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9])];
  const lines = () => {
    const top = shuffle([0, 1, 2]);
    const middle = pick(2) ? [3, 4, 5] : [5, 4, 3];
    const order = [...top, ...middle, ...top.map(i => 8 - i).reverse()];
    return pick(2) ? order : order.reverse();
  };
  const rows = lines(), columns = lines(), turn = pick(2) === 1;
  return grid.map((_, c) => {
    const row = rows[Math.floor(c / 9)], column = columns[c % 9];
    return digits[grid[turn ? column * 9 + row : row * 9 + column]];
  });
}

const entry = (grid: Grid): Entry => ({ givens: grid.join(''), rating: rating(grid) });
const fits = (e: Entry, min: number, max: number) => e.rating >= min && e.rating <= max;
const cluesApart = (a: Grid, b: Grid) => a.filter((v, c) => (v === 0) !== (b[c] === 0)).length;

/** A rating shifts a little when a puzzle is disguised. A true Dad stays high on average. */
function isTrueDad(grid: Grid, min: number): boolean {
  const ratings = Array.from({ length: 11 }, () => rating(disguise(grid))).sort((a, b) => a - b);
  return ratings[5] >= min * 0.95;
}

/** Finds hard puzzles for a while. Each find is also varied, as its neighbours are often hard too. */
function findOriginals(minutes: number, min: number, max: number): void {
  const pool: string[] = existsSync(ORIGINALS_FILE) ? JSON.parse(readFileSync(ORIGINALS_FILE, 'utf8')) : [];
  const end = Date.now() + minutes * 60_000;
  while (Date.now() < end) {
    const { grid, solution } = climb(min, max, 120, 90);
    const family: Grid[] = [];
    const consider = (g: Grid) => {
      if (family.length < 6 && family.every(f => cluesApart(f, g) >= 10) && isTrueDad(g, min)) family.push(g);
    };
    consider(grid);
    for (let i = 0, current = grid; i < 150; i++) {
      const next = vary(current, solution);
      const score = rating(next);
      if (score < min * 0.9 || score > max) continue;
      current = next;
      if (score >= min) consider(next);
    }
    pool.push(...family.map(g => g.join('')));
    writeFileSync(ORIGINALS_FILE, JSON.stringify(pool, null, 1) + '\n');
    console.log(`Dad originals: ${pool.length}`);
  }
}

/** Hands out originals in turn, reshuffled once all are used, each in a new disguise. */
function dadMaker(min: number, max: number): () => Entry {
  const pool: string[] = JSON.parse(readFileSync(ORIGINALS_FILE, 'utf8'));
  let queue: number[] = [];
  return () => {
    for (;;) {
      if (!queue.length) queue = shuffle([...pool.keys()]);
      const grid = [...pool[queue.pop()!]].map(Number);
      for (let tries = 0; tries < 40; tries++) {
        const made = entry(disguise(grid));
        if (fits(made, min, max)) return made;
      }
    }
  };
}

// Reading and writing the year files

const yearFile = (day: string) => `${FOLDER}/${day.slice(0, 4)}.json`;
const years = new Map<string, Year>();
function year(day: string): Year {
  const file = yearFile(day);
  if (!years.has(file)) years.set(file, existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {});
  return years.get(file)!;
}
function put(day: string, level: Level, e: Entry): void {
  const all = year(day);
  (all[day] ??= {})[level] = e;
  const lines = Object.keys(all).sort().map(d => {
    const levels = LEVELS.filter(l => all[d][l.id]).map(l => [l.id, all[d][l.id]]);
    return `  ${JSON.stringify(d)}: ${JSON.stringify(Object.fromEntries(levels))}`;
  });
  writeFileSync(yearFile(day), `{\n${lines.join(',\n')}\n}\n`);
}

function writeSql(): void {
  const rows: string[] = [];
  for (const name of readdirSync(FOLDER).filter(f => f.endsWith('.json')).sort()) {
    const all: Year = JSON.parse(readFileSync(`${FOLDER}/${name}`, 'utf8'));
    for (const day of Object.keys(all).sort()) {
      if (day < FIRST_RANKED) continue;
      for (const { id } of LEVELS) if (all[day][id]) rows.push(`${day} ${id} ${all[day][id]!.givens}`);
    }
  }
  writeFileSync(SQL_FILE, `-- Made by tools/make-puzzles.ts. Run leaderboard.sql first, then this. Safe to run again.
insert into smrdoku.puzzles (day, level, givens)
select found[1]::date, found[2], found[3]
from regexp_matches($puzzles$
${rows.join('\n')}
$puzzles$, '(\\d{4}-\\d\\d-\\d\\d) ([a-z]+) ([0-9]{81})', 'g') as found
on conflict (day, level) do update set givens = excluded.givens;

select level, count(*) as puzzles, max(day) as last_day from smrdoku.puzzles group by level order by level;
`);
  console.log(`${SQL_FILE}: ${rows.length} puzzles`);
}

// Making what is missing

const [from, to, minutes = '0'] = process.argv.slice(2);
const isDay = (text?: string) => /^\d{4}-\d\d-\d\d$/.test(text ?? '');
if (!isDay(from) || !isDay(to)) {
  console.log('Give a first and last day, such as: node tools/make-puzzles.ts 2030-01-01 2030-12-31');
  process.exit(1);
}
mkdirSync(FOLDER, { recursive: true });
const days: string[] = [];
for (let t = Date.parse(from); t <= Date.parse(to); t += 86_400_000) days.push(new Date(t).toISOString().slice(0, 10));

for (const { id, name, min, max } of LEVELS) {
  const missing = days.filter(day => !year(day)[day]?.[id]);
  if (id === 'dad' && Number(minutes)) findOriginals(Number(minutes), min, max);
  const make = id === 'dad' && missing.length ? dadMaker(min, max) : () => entry(climb(min, max, id === 'hard' ? 150 : min, 25).grid);
  missing.forEach((day, i) => {
    put(day, id, make());
    if ((i + 1) % 50 === 0 || i + 1 === missing.length) console.log(`${name}: ${i + 1} of ${missing.length}`);
  });
}
writeSql();
