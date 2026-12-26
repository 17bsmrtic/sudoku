import { Component, inject } from '@angular/core';
import { Fire } from '../fire/fire';
import { Game } from '../game/game';

@Component({
  selector: 'app-levels',
  imports: [Fire],
  templateUrl: './levels.html',
  styleUrl: './levels.css',
})
export class Levels {
  protected readonly game = inject(Game);
}
