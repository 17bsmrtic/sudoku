import { Injectable } from '@angular/core';
import { generate, isCurrent, Puzzle, VERSION } from './engine';
import { load, save } from './storage';

/** Gets the puzzle for a date: from this browser if it was made before, otherwise from the worker. */
@Injectable({ providedIn: 'root' })
export class PuzzleLoader {
  private worker?: Worker;

  async get(date: string): Promise<Puzzle> {
    const key = `hard-sudoku-${VERSION}-puzzle-${date}`;
    const known = load<Puzzle>(key);
    if (known && isCurrent(known)) return known;
    const puzzle = await this.make(date);
    save(key, puzzle);
    return puzzle;
  }

  private make(date: string): Promise<Puzzle> {
    this.worker?.terminate();
    return new Promise(resolve => {
      const onPage = () => setTimeout(() => resolve(generate(date)), 50);
      try {
        const worker = new Worker(new URL('./puzzle.worker', import.meta.url), { type: 'module' });
        this.worker = worker;
        worker.onmessage = (event: MessageEvent<Puzzle>) => resolve(event.data);
        worker.onerror = () => onPage();
        worker.postMessage(date);
      } catch {
        onPage();
      }
    });
  }
}
