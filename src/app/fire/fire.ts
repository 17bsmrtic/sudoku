import { afterNextRender, Component, DestroyRef, ElementRef, inject, signal } from '@angular/core';
import { lightFire } from './flames';

/** Sets the button it is inside on fire. Browsers without WebGL get simpler flames made with CSS. */
@Component({
  selector: 'app-fire',
  templateUrl: './fire.html',
  styleUrl: './fire.css',
  host: { 'aria-hidden': 'true' },
})
export class Fire {
  protected readonly simple = signal(false);
  /** One entry for each simple flame. fire.css places and times them. */
  protected readonly flames = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

  constructor() {
    const host: HTMLElement = inject(ElementRef).nativeElement;
    const destroyed = inject(DestroyRef);
    afterNextRender(() => {
      const putOut = lightFire(host, () => this.simple.set(true));
      if (putOut) destroyed.onDestroy(putOut);
      else this.simple.set(true);
    });
  }
}
