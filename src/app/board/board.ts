import { Component, inject } from '@angular/core';
import { Game } from '../game/game';

@Component({
  selector: 'app-board',
  templateUrl: './board.html',
  styleUrl: './board.css',
})
export class Board {
  protected readonly game = inject(Game);

  protected start(event: Event): void {
    event.preventDefault();
    const input = (event.target as HTMLFormElement).elements.namedItem('nickname') as HTMLInputElement;
    void this.game.start(input.value);
  }
}
