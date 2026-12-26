import { Injectable, signal } from '@angular/core';
import { save } from './game/storage';

export type Theme = 'dark' | 'light';

/** Dark unless the player has chosen light. index.html applies a saved choice before the page is drawn. */
@Injectable({ providedIn: 'root' })
export class ThemeChoice {
  readonly theme = signal<Theme>(document.documentElement.dataset['theme'] === 'light' ? 'light' : 'dark');

  toggle(): void {
    const theme = this.theme() === 'dark' ? 'light' : 'dark';
    this.theme.set(theme);
    document.documentElement.dataset['theme'] = theme;
    save('smrdoku-theme', theme);
  }
}
