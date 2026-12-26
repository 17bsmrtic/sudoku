import { computed, Injectable, inject, signal } from '@angular/core';
import { isNickname, Refused, Scores, tidyNickname } from '../leaderboard/scores';
import { COLOR_NAMES, paintCell } from './colors';
import { clock, FIRST_DAY, isPlayable, shiftDay, todayIs } from './dates';
import { apply, Candidates, candidates, cellName, DIGITS, Grid, nextStep, PEERS, Step, unitName, UNITS } from './engine';
import { isLevel, Level, levelName, LEVELS } from './levels';
import { DayPuzzle, PuzzleLoader } from './puzzle-loader';
import { load, save } from './storage';

interface Position {
  values: Grid;
  notes: Candidates;
  /** Which colors each cell has. Bit 0 is color 1, bit 8 is color 9. */
  colors: number[];
}

/** A game being timed by the leaderboard's database. */
interface RankedGame {
  ticket: string;
  startedAt: number;
  name: string;
  placed: boolean;
}

interface SavedGame extends Omit<Position, 'colors'> {
  /** Missing in games saved before cells could be colored. */
  colors?: number[];
  /** Missing in games saved before the leaderboard existed. */
  started?: boolean;
  ranked?: RankedGame | null;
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
  /** The CSS background for the player's colors. */
  paint: string | null;
}

const ONE_TO_NINE = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const bit = (digit: number) => 1 << (digit - 1);
const has = (mask: number, digit: number) => (mask & bit(digit)) !== 0;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const NICKNAME_KEY = 'smrdoku-nickname';
const sameDigits = (a: Position, b: Position) => a.values.join() === b.values.join() && a.notes.join() === b.notes.join();
const LEVEL_KEY = 'smrdoku-level';
const saveKey = (day: string, level: Level) => `smrdoku-${level}-${day}`;
/** Where games were saved when each day had a single puzzle. */
const oldSaveKey = (day: string) => `hard-sudoku-1-${day}`;

const isSolved = (day: string, level: Level) => load<SavedGame>(saveKey(day, level))?.done === true;
const solvedAny = (day: string) => LEVELS.some(level => isSolved(day, level.id)) || load<SavedGame>(oldSaveKey(day))?.done === true;

function rememberedLevel(): Level {
  const level = load<string>(LEVEL_KEY);
  return level && isLevel(level) ? level : 'medium';
}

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
  private readonly scores = inject(Scores);

  readonly day = signal('');
  readonly level = signal<Level>(rememberedLevel());
  readonly today = signal(todayIs());
  readonly puzzle = signal<DayPuzzle | null>(null);
  /** The cell the keyboard moves from. It is always part of the selection. */
  readonly selected = signal(40);
  readonly selection = signal<ReadonlySet<number>>(new Set([40]));
  readonly noting = signal(false);
  readonly coloring = signal(false);
  readonly seconds = signal(0);
  readonly done = signal(false);
  readonly message = signal<Message | null>(null);
  /** True while today's puzzle is covered, before the player presses Start. */
  readonly waiting = signal(false);
  readonly starting = signal(false);
  readonly startError = signal('');
  readonly scoreError = signal('');
  readonly nickname = signal(load<string>(NICKNAME_KEY) ?? '');

  private readonly position = signal<Position>({ values: Array(81).fill(0), notes: Array(81).fill(0), colors: Array(81).fill(0) });
  private readonly past = signal<Position[]>([]);
  private readonly future = signal<Position[]>([]);
  private readonly hint = signal<Hint | null>(null);
  private readonly wrong = signal<ReadonlySet<number>>(new Set());
  private readonly ranked = signal<RankedGame | null>(null);
  private hintsUsed = 0;
  /** Counts calls to open(), so a slow load can tell that the player has moved on. */
  private opened = 0;

  readonly levelName = computed(() => levelName(this.level()));
  readonly levels = computed(() => {
    const day = this.day();
    const current = this.level();
    const done = this.done();
    const ratings = this.puzzle()?.ratings;
    return LEVELS.map(({ id, name }) => ({
      id,
      name,
      current: id === current,
      solved: id === current ? done : isSolved(day, id),
      rating: ratings?.[id].toLocaleString() ?? '',
    }));
  });
  readonly locked = computed(() => this.done() || this.waiting());
  /** The player's name on this day's board, or null if they aren't on it. */
  readonly placedAs = computed(() => {
    const ranked = this.ranked();
    return ranked?.placed ? ranked.name : null;
  });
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
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && this.day()) void this.scores.load(this.day(), this.level());
    });
    this.openFromAddress();
  }

  // Choosing a puzzle

  /** The puzzle lives in the address (#2026-12-24-dad), so any of them can be linked to. */
  private openFromAddress(): void {
    const day = location.hash.slice(1, 11);
    const named = location.hash.slice(12);
    const level = isLevel(named) ? named : this.level();
    if (isPlayable(day)) {
      if (day !== this.day() || level !== this.level()) void this.open(day, level);
    } else if (!this.day()) {
      void this.open(todayIs(), level);
    }
  }

  goTo(day: string, level = this.level()): boolean {
    if (!isPlayable(day)) return false;
    if (day !== this.day() || level !== this.level()) {
      history.replaceState(null, '', `${location.pathname}${location.search}#${day}-${level}`);
      void this.open(day, level);
    }
    return true;
  }

  chooseLevel(level: Level): void {
    save(LEVEL_KEY, level);
    this.goTo(this.day(), level);
  }

  previousDay(): void {
    this.goTo(shiftDay(this.day(), -1));
  }

  nextDay(): void {
    this.goTo(shiftDay(this.day(), 1));
  }

  private async open(day: string, level: Level): Promise<void> {
    this.save();
    const opened = ++this.opened;
    this.day.set(day);
    this.level.set(level);
    this.puzzle.set(null);
    this.waiting.set(false);
    this.starting.set(false);
    this.startError.set('');
    this.scoreError.set('');
    this.ranked.set(null);
    this.hint.set(null);
    this.wrong.set(new Set());
    this.past.set([]);
    this.future.set([]);
    this.done.set(false);
    this.message.set(null);
    void this.scores.load(day, level);

    let puzzle: DayPuzzle;
    try {
      puzzle = await this.loader.get(day, level);
    } catch {
      if (this.opened !== opened) return;
      return this.message.set({
        title: "This puzzle didn't load",
        text: 'Check your connection, then try again.',
        action: 'Try again',
        run: () => void this.open(day, level),
      });
    }
    if (this.opened !== opened) return;

    const saved = this.findSaved(day, level, puzzle);
    this.position.set({
      values: saved?.values ?? [...puzzle.givens],
      notes: saved?.notes ?? Array(81).fill(0),
      colors: saved?.colors ?? Array(81).fill(0),
    });
    this.seconds.set(saved?.seconds ?? 0);
    this.hintsUsed = saved?.hints ?? 0;
    this.done.set(saved?.done ?? false);
    this.ranked.set(saved?.ranked ?? null);
    this.waiting.set(day === todayIs() && this.isUntouched(saved, puzzle));
    this.select(puzzle.givens[this.selected()] ? puzzle.givens.indexOf(0) : this.selected());
    this.puzzle.set(puzzle);
    this.message.set(null);
    if (this.done()) this.congratulate();
    if (this.done() && this.ranked()?.placed === false) this.scoreError.set('Send it again when you are ready.');
  }

  /** Progress only counts if it fits the puzzle, in case that puzzle has since been replaced. */
  private findSaved(day: string, level: Level, puzzle: DayPuzzle): SavedGame | null {
    const games = [load<SavedGame>(saveKey(day, level)), load<SavedGame>(oldSaveKey(day))];
    return games.find(game => game && puzzle.givens.every((given, cell) => !given || game.values[cell] === given)) ?? null;
  }

  private isUntouched(saved: SavedGame | null, puzzle: DayPuzzle): boolean {
    if (!saved) return true;
    const blank = saved.values.join() === puzzle.givens.join() && saved.notes.every(n => n === 0);
    return !saved.started && !saved.done && saved.hints === 0 && blank;
  }

  // Starting and ranking

  /** Uncovers today's puzzle. With a nickname, the leaderboard's clock starts too. */
  async start(typed: string): Promise<void> {
    if (!this.waiting() || this.starting()) return;
    const opened = this.opened;
    const name = tidyNickname(typed);
    this.startError.set('');
    let notice: Message | null = null;
    if (name) {
      if (!isNickname(name)) return this.startError.set('Use 2 to 16 letters or numbers.');
      if (this.scores.isTaken(name)) return this.startError.set('Someone already used that nickname on this puzzle.');
      this.remember(name);
      this.starting.set(true);
      try {
        const ticket = await this.scores.start(this.day(), this.level());
        if (this.opened !== opened) return;
        this.ranked.set({ ticket, startedAt: Date.now(), name, placed: false });
      } catch (error) {
        if (this.opened !== opened) return;
        const why = error instanceof Refused ? error.message : "The leaderboard can't be reached.";
        notice = { title: 'Playing unranked', text: `${why} You can still solve the puzzle.` };
      }
      this.starting.set(false);
    }
    this.seconds.set(0);
    this.waiting.set(false);
    this.message.set(notice);
    this.save();
  }

  /** Puts a solved game on the leaderboard. Also used to try again after a problem. */
  async submitScore(typed = this.ranked()?.name ?? ''): Promise<void> {
    const ranked = this.ranked();
    if (!ranked || ranked.placed || !this.done()) return;
    const opened = this.opened;
    const name = tidyNickname(typed);
    if (!isNickname(name)) return this.scoreError.set('Use a nickname of 2 to 16 letters or numbers.');
    this.remember(name);
    try {
      const seconds = await this.scores.finish(ranked.ticket, name, this.position().values);
      if (this.opened !== opened) return;
      this.seconds.set(seconds);
      this.ranked.set({ ...ranked, name, placed: true });
      this.scoreError.set('');
      this.save();
      this.congratulate();
      void this.scores.load(this.day(), this.level());
    } catch (error) {
      if (this.opened !== opened) return;
      this.scoreError.set(error instanceof Refused ? error.message : "The leaderboard can't be reached. Try again in a moment.");
    }
  }

  private remember(name: string): void {
    this.nickname.set(name);
    save(NICKNAME_KEY, name);
  }

  // Playing

  select(cell: number): void {
    this.selected.set(cell);
    this.selection.set(new Set([cell]));
  }

  /** Adds a cell to the selection, as when dragging across the board. */
  selectAlso(cell: number): void {
    this.selected.set(cell);
    if (!this.selection().has(cell)) this.selection.update(cells => new Set([...cells, cell]));
  }

  /** Adds or removes one cell, as with Ctrl and a click. The last cell always stays. */
  toggleSelect(cell: number): void {
    const rest = [...this.selection()].filter(other => other !== cell);
    if (rest.length === this.selection().size) return this.selectAlso(cell);
    if (!rest.length) return;
    this.selected.set(rest[rest.length - 1]);
    this.selection.set(new Set(rest));
  }

  /** Moves the selection, wrapping at the edges, and returns the new cell. */
  move(rows: number, columns: number, extend: boolean): number {
    const from = this.selected();
    const row = (Math.floor(from / 9) + rows + 9) % 9;
    const column = ((from % 9) + columns + 9) % 9;
    const cell = row * 9 + column;
    if (extend) this.selectAlso(cell);
    else this.select(cell);
    return cell;
  }

  toggleNoting(): void {
    this.noting.update(on => !on);
    this.coloring.set(false);
  }

  toggleColoring(): void {
    this.coloring.update(on => !on);
    this.noting.set(false);
  }

  /** Writes a digit or note in every selected cell. Doing it again takes it back out. */
  enter(digit: number, asNote = this.noting()): void {
    if (!this.isPlaying()) return;
    const cells = this.editableCells();
    this.change(({ values, notes }) => {
      if (asNote) {
        const open = cells.filter(cell => !values[cell]);
        const all = open.every(cell => has(notes[cell], digit));
        for (const cell of open) notes[cell] = all ? notes[cell] & ~bit(digit) : notes[cell] | bit(digit);
      } else if (cells.every(cell => values[cell] === digit)) {
        for (const cell of cells) values[cell] = 0;
      } else {
        for (const cell of cells) this.place(values, notes, cell, digit);
      }
    });
  }

  /** Adds a color to every selected cell, or removes it if they all have it. */
  paint(color: number): void {
    if (!this.isPlaying()) return;
    const cells = [...this.selection()];
    this.change(({ colors }) => {
      const all = cells.every(cell => has(colors[cell], color));
      for (const cell of cells) colors[cell] = all ? colors[cell] & ~bit(color) : colors[cell] | bit(color);
    });
  }

  /** Clears the selected cells: digits first, then notes, then colors. While coloring, only colors. */
  erase(): void {
    if (!this.isPlaying()) return;
    const cells = this.editableCells();
    this.change(({ values, notes, colors }) => {
      if (!this.coloring() && cells.some(cell => values[cell])) for (const cell of cells) values[cell] = 0;
      else if (!this.coloring() && cells.some(cell => notes[cell])) for (const cell of cells) notes[cell] = 0;
      else for (const cell of this.selection()) colors[cell] = 0;
    });
  }

  clearColors(): void {
    if (!this.isPlaying()) return;
    this.change(position => (position.colors = Array(81).fill(0)));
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
    return this.puzzle() !== null && !this.locked();
  }

  private editableCells(): number[] {
    const givens = this.puzzle()!.givens;
    return [...this.selection()].filter(cell => givens[cell] === 0);
  }

  /** Fills a cell and rubs the digit out of the notes of every cell that sees it. */
  private place(values: Grid, notes: Candidates, cell: number, digit: number): void {
    values[cell] = digit;
    notes[cell] = 0;
    for (const peer of PEERS[cell]) notes[peer] &= ~bit(digit);
  }

  private change(edit: (next: Position) => void): void {
    const before = this.position();
    const next = { values: [...before.values], notes: [...before.notes], colors: [...before.colors] };
    edit(next);
    if (sameDigits(before, next) && before.colors.join() === next.colors.join()) return;
    this.past.update(list => [...list, before]);
    this.future.set([]);
    this.settle(next);
  }

  private settle(position: Position): void {
    const onlyColors = sameDigits(this.position(), position);
    this.position.set(position);
    if (onlyColors) return this.save(); // Coloring shouldn't put away a hint you are following.
    this.hint.set(null);
    this.wrong.set(new Set());
    this.message.set(null);
    const solution = this.puzzle()!.solution;
    if (position.values.every((v, cell) => v === solution[cell])) {
      this.done.set(true);
      this.save();
      this.congratulate();
      void this.submitScore();
    } else {
      this.save();
    }
  }

  private congratulate(): void {
    let streak = 0;
    for (let day = this.day(); solvedAny(day); day = shiftDay(day, -1)) streak++;
    const help = this.hintsUsed ? plural(this.hintsUsed, 'hint') : 'no hints';
    const run = streak > 1 ? ` That makes ${streak} days in a row.` : '';
    const message: Message = {
      title: `Solved in ${this.time()}`,
      text: `With ${help}.${this.placedAs() ? ` You're on the leaderboard as ${this.placedAs()}.` : ''}${run} New puzzles arrive at midnight.`,
      action: 'Copy result',
    };
    message.run = async () => {
      const result = `smrdoku ${this.levelName()}, ${this.day()}: solved in ${this.time()} with ${help}`;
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
    if (this.ranked()) return this.warnAboutHints();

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

  private warnAboutHints(): void {
    this.message.set({
      title: 'Hints take you off the leaderboard',
      text: 'You can still finish the puzzle, but this time will not be ranked.',
      action: 'Use a hint anyway',
      run: () => {
        this.ranked.set(null);
        this.nextHint();
      },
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
        this.select(hint.put[0]);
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
    if (!puzzle || this.waiting()) {
      const label = puzzle ? 'Hidden until you start' : 'Loading';
      return EDGES.map((classes, index) => ({ index, value: 0, classes, label, marks: [], paint: null }));
    }

    const { values, notes, colors } = this.position();
    const selected = this.selected();
    const selection = this.selection();
    const several = selection.size > 1;
    const coloring = this.coloring();
    const hint = this.hint();
    const wrong = this.wrong();
    const digit = several ? 0 : values[selected];
    const peers = new Set(several || coloring ? [] : PEERS[selected]);
    const hintCells = new Set(hint?.shown ? hint.cells : []);
    const hintUnits = new Set(hint && !hint.shown ? hint.units.flatMap(u => UNITS[u]) : []);
    const cuts: number[] = Array(81).fill(0);
    if (hint?.shown) for (const [cell, d] of hint.el) cuts[cell] |= bit(d);

    return values.map((value, index) => {
      const given = puzzle.givens[index] !== 0;
      const clash = value !== 0 && PEERS[index].some(p => values[p] === value);
      const classes = [EDGES[index]];
      if (value && !given) classes.push('mine');
      const painted = colors[index] !== 0;
      // A solid selection would hide colors, so then it is only an outline.
      const outlined = selection.has(index) && (several || coloring || (painted && !hint));
      if (outlined) classes.push('outlined');
      const urgent = wrong.has(index) || clash ? 'bad' : hintCells.has(index) || hintUnits.has(index) ? 'hint' : '';
      if (urgent) classes.push(urgent);
      else if (!hint) {
        if (index === selected && !outlined) classes.push('sel');
        else if (digit && value === digit && !outlined) classes.push('same');
        else if (peers.has(index)) classes.push('peer');
      }

      const inHint = cuts[index] !== 0 || hintCells.has(index);
      const mask = value ? 0 : notes[index] || (hint && inHint ? hint.candidates[index] : 0);
      const marks = !mask ? [] : ONE_TO_NINE.map((d): Mark => ({
        digit: has(mask, d) ? d : null,
        classes: has(cuts[index], d) ? 'cut' : !hint && d === digit && has(mask, d) ? 'on' : '',
      }));

      const names = COLOR_NAMES.filter((_, i) => has(colors[index], i + 1));
      const paint = urgent ? null : paintCell(DIGITS[colors[index]]);
      if (paint) classes.push('painted');

      const content = value ? `${value}${given ? ', given' : ''}` : mask ? `notes ${DIGITS[mask].join(' ')}` : 'empty';
      const label = `Row ${Math.floor(index / 9) + 1}, column ${(index % 9) + 1}: ${content}${names.length ? `, colored ${names.join(' and ').toLowerCase()}` : ''}`;
      return { index, value, classes: classes.join(' '), label, marks, paint };
    });
  }

  // Clock and saving

  private tick(): void {
    this.today.set(todayIs());
    if (!this.isPlaying()) return;
    const ranked = this.ranked();
    if (ranked) this.seconds.set(Math.max(0, Math.floor((Date.now() - ranked.startedAt) / 1000)));
    else if (document.hidden) return;
    else this.seconds.update(s => s + 1);
    if (this.seconds() % 5 === 0) this.save();
  }

  private save(): void {
    if (!this.puzzle() || this.waiting()) return;
    const game: SavedGame = {
      ...this.position(),
      started: true,
      ranked: this.ranked(),
      seconds: this.seconds(),
      hints: this.hintsUsed,
      done: this.done(),
    };
    save(saveKey(this.day(), this.level()), game);
  }
}
