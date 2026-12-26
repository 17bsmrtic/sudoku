import { Component, inject } from '@angular/core';
import { Board } from './board/board';
import { Controls } from './controls/controls';
import { Game } from './game/game';
import { Header } from './header/header';
import { Leaderboard } from './leaderboard/leaderboard';
import { Levels } from './levels/levels';
import { Techniques } from './techniques/techniques';

const ARROWS: Record<string, [rows: number, columns: number]> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};

@Component({
  selector: 'app-root',
  imports: [Header, Board, Controls, Leaderboard, Levels, Techniques],
  templateUrl: './app.html',
  styleUrl: './app.css',
  host: { '(document:keydown)': 'onKey($event)' },
})
export class App {
  private readonly game = inject(Game);

  protected onKey(event: KeyboardEvent): void {
    // The date and nickname boxes need their own keys.
    if (!this.game.puzzle() || event.target instanceof HTMLInputElement) return;
    if (this.runKey(event)) event.preventDefault();
  }

  /** Returns true when the key did something. */
  private runKey(event: KeyboardEvent): boolean {
    const key = event.key.toLowerCase();
    if (event.ctrlKey || event.metaKey) {
      if (key === 'y' || (key === 'z' && event.shiftKey)) this.game.redo();
      else if (key === 'z') this.game.undo();
      else return false;
      return true;
    }
    if (event.altKey) return false;

    const arrow = ARROWS[event.key];
    if (arrow) {
      const cell = this.game.move(...arrow, event.shiftKey);
      document.getElementById(`cell-${cell}`)?.focus();
      return true;
    }
    // event.code, because Shift turns the 1 key into "!".
    const digit = /^(?:Digit|Numpad)([1-9])$/.exec(event.code)?.[1];
    if (digit && this.game.coloring()) this.game.paint(Number(digit));
    else if (digit) this.game.enter(Number(digit), this.game.noting() !== event.shiftKey);
    else if (key === 'backspace' || key === 'delete' || key === '0') this.game.erase();
    else if (key === 'n') this.game.toggleNoting();
    else if (key === 'c') this.game.toggleColoring();
    else if (key === 'h') this.game.nextHint();
    else if (key === 'escape') this.game.select(this.game.selected());
    else return false;
    return true;
  }
}
