import { Component, computed, inject, linkedSignal } from '@angular/core';
import { rate, solveHuman } from '../game/engine';
import { Game } from '../game/game';

const TECHNIQUES = [
  { name: 'Locked candidates', about: 'A digit in a box is stuck on one line, so it leaves the rest of that line. It works the other way round too.' },
  { name: 'Naked pair', about: 'Two cells share the same two digits, so no other cell in the unit can have them. Triples and quads extend this.' },
  { name: 'Hidden pair', about: 'Two digits fit in only two cells of a unit, so nothing else can go there. Triples and quads extend this.' },
  { name: 'X-wing', about: 'A digit has the same two spots in two lines, forming a rectangle. It leaves the rest of the crossing lines.' },
  { name: 'Swordfish', about: 'An X-wing across three lines. A jellyfish uses four.' },
  { name: 'XY-wing', about: 'A two-digit pivot sees two two-digit cells that share a digit. One of those must hold it.' },
  { name: 'XYZ-wing', about: 'An XY-wing whose pivot also carries the shared digit.' },
  { name: 'Turbot fish', about: 'Two strong links on one digit joined by a weak one. One far end must be true.' },
  { name: 'X-chain', about: 'A longer turbot fish that still follows a single digit.' },
  { name: 'XY-chain', about: 'A run of two-digit cells, each handing a digit to the next. One end must hold the shared digit.' },
  { name: 'Alternating chain', about: 'If this is false, that is true, and so on, moving freely between cells and digits.' },
];

/** Bigger versions of a technique are counted with the one that explains them. */
const FAMILY: Record<string, string> = { 'Naked triple': 'Naked pair', 'Naked quad': 'Naked pair', 'Hidden triple': 'Hidden pair', 'Hidden quad': 'Hidden pair', 'Jellyfish': 'Swordfish' };

@Component({
  selector: 'app-techniques',
  templateUrl: './techniques.html',
  styleUrl: './techniques.css',
})
export class Techniques {
  private readonly game = inject(Game);

  /** Counts are a spoiler, so they hide again whenever the puzzle changes. */
  protected readonly revealed = linkedSignal({ source: this.game.puzzle, computation: () => false });

  /** Solving takes a moment, so it waits until someone asks. */
  private readonly counts = computed((): Record<string, number> => {
    const puzzle = this.game.puzzle();
    const solved = puzzle && this.revealed() ? solveHuman(puzzle.givens) : null;
    return solved ? rate(solved.steps).counts : {};
  });

  protected readonly rows = computed(() => {
    const uses = new Map<string, number>();
    for (const [name, count] of Object.entries(this.counts())) {
      const family = FAMILY[name] ?? name;
      uses.set(family, (uses.get(family) ?? 0) + count);
    }
    const show = this.revealed() && this.game.puzzle() !== null;
    return TECHNIQUES.map(technique => {
      const n = uses.get(technique.name) ?? 0;
      return { ...technique, uses: !show ? '' : n === 0 ? 'not today' : n === 1 ? '1 time' : `${n} times` };
    });
  });

  protected toggle(): void {
    this.revealed.update(on => !on);
  }
}
