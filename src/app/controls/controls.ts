import { Component, inject } from '@angular/core';
import { Game } from '../game/game';

@Component({
  selector: 'app-controls',
  templateUrl: './controls.html',
  styleUrl: './controls.css',
})
export class Controls {
  protected readonly game = inject(Game);
}
