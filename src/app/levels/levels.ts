import { Component, inject } from '@angular/core';
import { Game } from '../game/game';

@Component({
  selector: 'app-levels',
  templateUrl: './levels.html',
  styleUrl: './levels.css',
})
export class Levels {
  protected readonly game = inject(Game);
}
