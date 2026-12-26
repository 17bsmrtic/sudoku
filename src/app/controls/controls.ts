import { Component, inject } from '@angular/core';
import { COLOR_NAMES, colorValue } from '../game/colors';
import { Game } from '../game/game';

@Component({
  selector: 'app-controls',
  templateUrl: './controls.html',
  styleUrl: './controls.css',
})
export class Controls {
  protected readonly game = inject(Game);
  protected readonly colorNames = COLOR_NAMES;
  protected readonly colorValue = colorValue;
}
