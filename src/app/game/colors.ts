/** The colors players can paint cells with. Color 1 is --paint-1 in styles.css, and so on. */
export const COLOR_NAMES = ['Orange', 'Lime', 'Green', 'Teal', 'Blue', 'Purple', 'Magenta', 'Brown', 'Gray'];

export const colorValue = (color: number) => `var(--paint-${color})`;

/** One color fills the cell. Several share it like slices of a pie. */
export function paintCell(colors: number[]): string | null {
  if (!colors.length) return null;
  if (colors.length === 1) return colorValue(colors[0]);
  const slice = 100 / colors.length;
  const slices = colors.map((color, i) => `${colorValue(color)} ${i * slice}% ${(i + 1) * slice}%`);
  return `conic-gradient(from 20deg, ${slices.join(', ')})`;
}
