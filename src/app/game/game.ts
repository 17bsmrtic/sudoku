import { computed, Injectable, inject, signal } from '@angular/core';
import { clock, FIRST_DAY, isPlayable, shiftDay, todayIs } from './dates';
import { apply, Candidates, candidates, cellName, DIGITS, Grid, nextStep, PEERS, Puzzle, Step, unitName, UNITS, VERSION } from './engine';
import { PuzzleLoader } from './puzzle-loader';
import { load, save } from './storage';

interface Position {
  values: Grid;
  notes: Candidates;
}

interface SavedGame extends Position {
  seconds: number;
  hints: number;
  done: boolean;
}

interface Hint extends Step {
  candidates: Candidates;
  /** False while only the technique is named, true once the cells are shown. */
  shown: boolean;
}

export interface Message {
  title: string;
  text: string;
  action?: string;
  run?: () => void;
}

export interface Mark {
  digit: number | null;
  classes: string;
}

export interface CellView {
  index: number;
  value: number;
  classes: string;
  label: string;
  marks: Mark[];
}

const ONE_TO_NINE = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const bit = (digit: number) => 1 << (digit - 1);
const has = (mask: number, digit: number) => (mask & bit(digit)) !== 0;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const saveKey = (day: string) => `hard-sudoku-${VERSION}-${day}`;

/** Thicker lines around the boxes, none doubled at the outside edge. */
const EDGES = Array.from({ length: 81 }, (_, cell) => {
  const row = Math.floor(cell / 9);
  const column = cell % 9;
  const right = column === 8 ? 're' : column % 3 === 2 ? 'r' : '';
  const bottom = row === 8 ? 'be' : row % 3 === 2 ? 'b' : '';
  return `${right} ${bottom}`.trim();
});

/** All the state and rules of the game. The components only show it and call its methods. */
@Injectable({ providedIn: 'root' })
export class Game {
  private readonly loader = inject(PuzzleLoader);

  readonly day = signal('');
  readonly today = signal(todayIs());
  readonly puzzle = signal<Puzzle | null>(null);
  readonly selected = signal(40);
  readonly noting = signal(false);
  readonly seconds = signal(0);
  readonly done = signal(false);
  readonly message = signal<Message | null>(null);

  private readonly position = signal<Position>({ values: Array(81).fill(0), notes: Array(81).fill(0) });
  private readonly past = signal<Position[]>([]);
  private readonly future = signal<Position[]>([]);
  private readonly hint = signal<Hint | null>(null);
  private readonly wrong = signal<ReadonlySet<number>>(new Set());
  private hintsUsed = 0;

  readonly canUndo = computed(() => !this.done() && this.past().length > 0);
  readonly canRedo = computed(() => !this.done() && this.future().length > 0);
  readonly hasPrevious = computed(() => this.day() > FIRST_DAY);
  readonly hasNext = computed(() => this.day() < this.today());
  readonly time = computed(() => clock(this.seconds()));
  readonly emptyCells = computed(() => this.position().values.filter(v => v === 0).length);
  readonly hintLabel = computed(() => {
    const hint = this.hint();
    return !hint ? 'Hint' : hint.shown ? 'Apply hint' : 'Show me';
  });
  readonly digits = computed(() =>
    ONE_TO_NINE.map(digit => ({ digit, left: Math.max(0, 9 - this.position().values.filter(v => v === digit).length) })),
  );
  readonly cells = computed(() => this.viewCells());

  constructor() {
    setInterval(() => this.tick(), 1000);
    addEventListener('pagehide', () => this.save());
    addEventListener('hashchange', () => this.openFromAddress());
    this.openFromAddress();
  }

  // Choosing a day

  /** The day lives in the address (#2026-12-24), so any puzzle can be linked to. */
  private openFromAddress(): void {
    const day = location.hash.slice(1);
    if (isPlayable(day)) {
      if (day !== this.day()) void this.open(day);
    } else if (!this.day()) {
      void this.open(todayIs());
    }
  }

  goTo(day: string): boolean {
    if (!isPlayable(day)) return false;
    if (day !== this.day()) {
      history.replaceState(null, '', `${location.pathname}${location.search}#${day}`);
      void this.open(day);
    }
    return true;
  }

  previousDay(): void {
    this.goTo(shiftDay(this.day(), -1));
  }

  nextDay(): void {
    this.goTo(shiftDay(this.day(), 1));
  }

  private async open(day: string): Promise<void> {
    this.save();
    this.day.set(day);
    this.puzzle.set(null);
    this.hint.set(null);
    this.wrong.set(new Set());
    this.past.set([]);
    this.future.set([]);
    this.message.set({ title: 'Making the puzzle', text: 'Throwing out the easy ones. This takes a moment the first time.' });

    const puzzle = await this.loader.get(day);
    if (this.day() !== day) return; // The player has already moved to another day.

    const saved = load<SavedGame>(saveKey(day));
    this.position.set({ values: saved?.values ?? [...puzzle.puzzle], notes: saved?.notes ?? Array(81).fill(0) });
    this.seconds.set(saved?.seconds ?? 0);
    this.hintsUsed = saved?.hints ?? 0;
    this.done.set(saved?.done ?? false);
    if (puzzle.puzzle[this.selected()]) this.selected.set(puzzle.puzzle.indexOf(0));
    this.puzzle.set(puzzle);
    this.message.set(null);
    if (this.done()) this.congratulate();
  }

  // Playing

  select(cell: number): void {
    this.selected.set(cell);
  }

  /** Moves the selection, wrapping at the edges, and returns the new cell. */
  move(rows: number, columns: number): number {
    const cell = this.selected();
    const row = (Math.floor(cell / 9) + rows + 9) % 9;
    const column = ((cell % 9) + columns + 9) % 9;
    this.selected.set(row * 9 + column);
    return this.selected();
  }

  toggleNoting(): void {
    this.noting.update(on => !on);
  }

  enter(digit: number, asNote = this.noting()): void {
    const cell = this.selected();
    if (!this.canEdit(cell)) return;
    this.change(({ values, notes }) => {
      if (asNote) {
        if (!values[cell]) notes[cell] ^= bit(digit);
      } else if (values[cell] === digit) {
        values[cell] = 0;
      } else {
        this.place(values, notes, cell, digit);
      }
    });
  }

  erase(): void {
    const cell = this.selected();
    if (!this.canEdit(cell)) return;
    this.change(({ values, notes }) => {
      if (values[cell]) values[cell] = 0;
      else notes[cell] = 0;
    });
  }

  fillNotes(): void {
    if (!this.isPlaying()) return;
    this.change(position => (position.notes = candidates(position.values)));
  }

  undo(): void {
    if (!this.isPlaying() || !this.canUndo()) return;
    const back = this.past().at(-1)!;
    this.past.update(list => list.slice(0, -1));
    this.future.update(list => [...list, this.position()]);
    this.settle(back);
  }

  redo(): void {
    if (!this.isPlaying() || !this.canRedo()) return;
    const forward = this.future().at(-1)!;
    this.future.update(list => list.slice(0, -1));
    this.past.update(list => [...list, this.position()]);
    this.settle(forward);
  }

  private isPlaying(): boolean {
    return this.puzzle() !== null && !this.done();
  }

  private canEdit(cell: number): boolean {
    return this.isPlaying() && this.puzzle()!.puzzle[cell] === 0;
  }

  /** Fills a cell and rubs the digit out of the notes of every cell that sees it. */
  private place(values: Grid, notes: Candidates, cell: number, digit: number): void {
    values[cell] = digit;
    notes[cell] = 0;
    for (const peer of PEERS[cell]) notes[peer] &= ~bit(digit);
  }

  private change(edit: (next: Position) => void): void {
    const before = this.position();
    const next = { values: [...before.values], notes: [...before.notes] };
    edit(next);
    if (next.values.join() === before.values.join() && next.notes.join() === before.notes.join()) return;
    this.past.update(list => [...list, before]);
    this.future.set([]);
    this.settle(next);
  }

  private settle(position: Position): void {
    this.position.set(position);
    this.hint.set(null);
    this.wrong.set(new Set());
    this.message.set(null);
    const solution = this.puzzle()!.solution;
    if (position.values.every((v, cell) => v === solution[cell])) {
      this.done.set(true);
      this.save();
      this.congratulate();
    } else {
      this.save();
    }
  }

  private congratulate(): void {
    let streak = 0;
    for (let day = this.day(); load<SavedGame>(saveKey(day))?.done; day = shiftDay(day, -1)) streak++;
    const help = this.hintsUsed ? plural(this.hintsUsed, 'hint') : 'no hints';
    const run = streak > 1 ? ` That makes ${streak} days in a row.` : '';
    const message: Message = {
      title: `Solved in ${this.time()}`,
      text: `With ${help}.${run} The next puzzle arrives at midnight.`,
      action: 'Copy result',
    };
    message.run = async () => {
      const result = `The hard sudoku, ${this.day()}: solved in ${this.time()} with ${help}`;
      try {
        await navigator.clipboard.writeText(result);
        this.message.set({ ...message, action: 'Copied' });
      } catch {
        this.message.set({ ...message, text: result });
      }
    };
    this.message.set(message);
  }

  // Checking and hints

  /** Cells with a wrong digit, or with notes that leave out the right one. */
  private mistakes(): number[] {
    const { values, notes } = this.position();
    return this.puzzle()!.solution.flatMap((right, cell) => {
      const bad = values[cell] ? values[cell] !== right : notes[cell] !== 0 && !has(notes[cell], right);
      return bad ? [cell] : [];
    });
  }

  check(): void {
    if (!this.isPlaying()) return;
    const mistakes = this.mistakes();
    this.hint.set(null);
    this.wrong.set(new Set(mistakes));
    this.message.set(
      mistakes.length
        ? { title: `${plural(mistakes.length, 'cell')} to look at`, text: 'The pink cells hold a wrong digit, or notes that leave out the right one.' }
        : { title: 'All good so far', text: 'Nothing on the board contradicts the solution.' },
    );
  }

  /** Each press goes further: name the technique, show where it is, then apply it. */
  nextHint(): void {
    if (!this.isPlaying()) return;
    const hint = this.hint();
    if (hint?.shown) return this.applyHint(hint);
    if (hint) return this.showHint(hint);
    if (this.mistakes().length) return this.check();

    const found = this.findHint();
    if (!found) return;
    this.hintsUsed++;
    this.save();
    this.hint.set(found);
    const place = found.units.length ? ` Look at ${found.units.map(unitName).join(' and ')}.` : '';
    this.message.set({
      title: found.name,
      text: (found.put ? 'A digit can be placed.' : 'Some candidates can go.') + place,
      action: 'Show me',
      run: () => this.nextHint(),
    });
  }

  /** Replays the solver from the player's board, skipping anything their notes already show. */
  private findHint(): Hint | null {
    const { values, notes } = this.position();
    const grid = [...values];
    const cand = candidates(grid);
    for (;;) {
      const step = nextStep(grid, cand);
      if (!step) return null;
      if (step.put || step.el.some(([cell, digit]) => !notes[cell] || has(notes[cell], digit))) {
        return { ...step, candidates: [...cand], shown: false };
      }
      apply(grid, cand, step);
    }
  }

  private showHint(hint: Hint): void {
    this.hint.set({ ...hint, shown: true });
    const cuts = new Map<number, number[]>();
    for (const [cell, digit] of hint.el) cuts.set(cell, [...(cuts.get(cell) ?? []), digit]);
    const removals = [...cuts].map(([cell, digits]) => `${digits.join(', ')} from ${cellName(cell)}`).join('; ');
    this.message.set({
      title: hint.name,
      text: hint.text + (removals ? ` Remove ${removals}.` : ''),
      action: hint.put ? 'Place it' : 'Update my notes',
      run: () => this.nextHint(),
    });
  }

  private applyHint(hint: Hint): void {
    this.change(({ values, notes }) => {
      if (hint.put) {
        this.place(values, notes, ...hint.put);
        this.selected.set(hint.put[0]);
      }
      for (const [cell, digit] of hint.el) {
        if (!notes[cell]) notes[cell] = hint.candidates[cell];
        notes[cell] &= ~bit(digit);
      }
    });
  }

  // What the board shows

  private viewCells(): CellView[] {
    const puzzle = this.puzzle();
    if (!puzzle) return EDGES.map((classes, index) => ({ index, value: 0, classes, label: 'Loading', marks: [] }));

    const { values, notes } = this.position();
    const selected = this.selected();
    const hint = this.hint();
    const wrong = this.wrong();
    const digit = values[selected];
    const peers = new Set(PEERS[selected]);
    const hintCells = new Set(hint?.shown ? hint.cells : []);
    const hintUnits = new Set(hint && !hint.shown ? hint.units.flatMap(u => UNITS[u]) : []);
    const cuts: number[] = Array(81).fill(0);
    if (hint?.shown) for (const [cell, d] of hint.el) cuts[cell] |= bit(d);

    return values.map((value, index) => {
      const given = puzzle.puzzle[index] !== 0;
      const clash = value !== 0 && PEERS[index].some(p => values[p] === value);
      const classes = [EDGES[index]];
      if (value && !given) classes.push('mine');
      if (wrong.has(index) || clash) classes.push('bad');
      else if (hintCells.has(index) || hintUnits.has(index)) classes.push('hint');
      else if (!hint) {
        if (index === selected) classes.push('sel');
        else if (digit && value === digit) classes.push('same');
        else if (peers.has(index)) classes.push('peer');
      }

      const inHint = cuts[index] !== 0 || hintCells.has(index);
      const mask = value ? 0 : notes[index] || (hint && inHint ? hint.candidates[index] : 0);
      const marks = !mask ? [] : ONE_TO_NINE.map((d): Mark => ({
        digit: has(mask, d) ? d : null,
        classes: has(cuts[index], d) ? 'cut' : !hint && d === digit && has(mask, d) ? 'on' : '',
      }));

      const content = value ? `${value}${given ? ', given' : ''}` : mask ? `notes ${DIGITS[mask].join(' ')}` : 'empty';
      const label = `Row ${Math.floor(index / 9) + 1}, column ${(index % 9) + 1}: ${content}`;
      return { index, value, classes: classes.join(' '), label, marks };
    });
  }

  // Clock and saving

  private tick(): void {
    this.today.set(todayIs());
    if (!this.isPlaying() || document.hidden) return;
    this.seconds.update(s => s + 1);
    if (this.seconds() % 5 === 0) this.save();
  }

  private save(): void {
    if (!this.puzzle()) return;
    const game: SavedGame = { ...this.position(), seconds: this.seconds(), hints: this.hintsUsed, done: this.done() };
    save(saveKey(this.day()), game);
  }
}
