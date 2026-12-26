import { Component, computed, inject } from '@angular/core';
import { FIRST_DAY } from '../game/dates';
import { Game } from '../game/game';
import { ThemeChoice } from '../theme';

@Component({
  selector: 'app-header',
  templateUrl: './header.html',
  styleUrl: './header.css',
})
export class Header {
  protected readonly game = inject(Game);
  protected readonly look = inject(ThemeChoice);
  protected readonly firstDay = FIRST_DAY;

  protected readonly pencilText = computed(() => {
    if (!this.game.puzzle()) return 'Sharpening';
    const left = this.game.emptyCells();
    return left ? `${left} to go` : this.game.done() ? 'Finished' : 'Not quite';
  });

  /** The pencil wears down as the grid fills. 70px is its eraser, ferrule and tip. */
  protected readonly pencilWidth = computed(() => {
    const puzzle = this.game.puzzle();
    return puzzle ? `calc((100% - 70px) * ${this.game.emptyCells() / (81 - puzzle.clues)})` : null;
  });

  protected pickDay(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (!this.game.goTo(input.value)) input.value = this.game.day();
  }
}
