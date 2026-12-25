import { Component, computed, inject } from '@angular/core';
import { clock } from '../game/dates';
import { Game } from '../game/game';
import { Scores } from './scores';

@Component({
  selector: 'app-leaderboard',
  templateUrl: './leaderboard.html',
  styleUrl: './leaderboard.css',
})
export class Leaderboard {
  protected readonly game = inject(Game);
  protected readonly scores = inject(Scores);

  protected readonly title = computed(() => {
    const day = this.game.day();
    const level = this.game.levelName();
    if (!day || day === this.game.today()) return `Fastest ${level} today`;
    const [y, m, d] = day.split('-').map(Number);
    return `Fastest ${level} on ${new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}`;
  });

  protected readonly rows = computed(() => {
    const mine = this.game.placedAs();
    return (this.scores.list() ?? []).map(score => ({ ...score, time: clock(score.seconds), mine: score.nickname === mine }));
  });

  protected retry(event: Event): void {
    event.preventDefault();
    const input = (event.target as HTMLFormElement).elements.namedItem('nickname') as HTMLInputElement;
    void this.game.submitScore(input.value);
  }
}
