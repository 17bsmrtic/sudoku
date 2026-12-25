import { Injectable } from '@angular/core';
import { Grid, search } from './engine';
import { Level } from './levels';

export interface DayPuzzle {
  givens: Grid;
  solution: Grid;
  clues: number;
  /** The ratings of all three of the day's puzzles. */
  ratings: Record<Level, number>;
}

type Year = Record<string, Record<Level, { givens: string; rating: number }>>;

/** Reads puzzles from public/puzzles, which tools/make-puzzles.ts fills. */
@Injectable({ providedIn: 'root' })
export class PuzzleLoader {
  private readonly years = new Map<string, Promise<Year>>();

  async get(day: string, level: Level): Promise<DayPuzzle> {
    const levels = (await this.year(day.slice(0, 4)))[day];
    const givens = [...levels[level].givens].map(Number);
    return {
      givens,
      solution: search(givens, 1).first!,
      clues: givens.filter(digit => digit > 0).length,
      ratings: { medium: levels.medium.rating, hard: levels.hard.rating, dad: levels.dad.rating },
    };
  }

  private year(name: string): Promise<Year> {
    let year = this.years.get(name);
    if (!year) {
      // no-cache still uses the saved copy, but asks first whether it has changed.
      year = fetch(`puzzles/${name}.json`, { cache: 'no-cache' }).then(response => {
        if (!response.ok) throw new Error(`No puzzles for ${name}`);
        return response.json() as Promise<Year>;
      });
      year.catch(() => this.years.delete(name));
      this.years.set(name, year);
    }
    return year;
  }
}
