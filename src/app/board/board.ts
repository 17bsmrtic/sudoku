import { Component, inject } from '@angular/core';
import { Game } from '../game/game';

@Component({
  selector: 'app-board',
  templateUrl: './board.html',
  styleUrl: './board.css',
})
export class Board {
  protected readonly game = inject(Game);

  /** Where the pointer was last seen during a drag, or null when not dragging. */
  private last: { x: number; y: number } | null = null;

  protected start(event: Event): void {
    event.preventDefault();
    const input = (event.target as HTMLFormElement).elements.namedItem('nickname') as HTMLInputElement;
    void this.game.start(input.value);
  }

  /** Mouse and touch are handled by the drag below. This is for Enter, Space and screen readers. */
  protected pressKey(event: MouseEvent, cell: number): void {
    if (event.detail === 0) this.game.select(cell);
  }

  protected startDrag(event: PointerEvent): void {
    if (event.button !== 0) return;
    const cell = this.cellAt(event, event.clientX, event.clientY, 0.5);
    if (cell === null) return;
    if (event.ctrlKey || event.metaKey || event.shiftKey) this.game.toggleSelect(cell);
    else this.game.select(cell);
    this.last = { x: event.clientX, y: event.clientY };
  }

  protected drag(event: PointerEvent): void {
    if (!this.last) return;
    if (!(event.buttons & 1)) {
      this.last = null;
      return;
    }
    // A quick drag can jump over cells between events, so walk the line in small steps.
    const { x, y } = this.last;
    const dx = event.clientX - x;
    const dy = event.clientY - y;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 6));
    for (let i = 1; i <= steps; i++) {
      // Only the middle of a cell counts, which allows diagonals and forgives shaky taps.
      const cell = this.cellAt(event, x + (dx * i) / steps, y + (dy * i) / steps, 0.38);
      if (cell !== null && cell !== this.game.selected()) this.game.selectAlso(cell);
    }
    this.last = { x: event.clientX, y: event.clientY };
  }

  /** The cell at a point, if the point is within reach (a share of the cell's width) of its center. */
  private cellAt(event: PointerEvent, x: number, y: number, reach: number): number | null {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const column = ((x - box.left) / box.width) * 9;
    const row = ((y - box.top) / box.height) * 9;
    if (column < 0 || column >= 9 || row < 0 || row >= 9) return null;
    const off = Math.max(Math.abs((column % 1) - 0.5), Math.abs((row % 1) - 0.5));
    return off <= reach ? Math.floor(row) * 9 + Math.floor(column) : null;
  }
}
