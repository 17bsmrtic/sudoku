// Days are local dates written as YYYY-MM-DD, which also sort correctly as text.
export const FIRST_DAY = '2026-01-01';

const pad = (n: number) => String(n).padStart(2, '0');
const format = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export const todayIs = () => format(new Date());

export function shiftDay(day: string, by: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return format(new Date(y, m - 1, d + by));
}

export const isPlayable = (day: string) =>
  /^\d{4}-\d\d-\d\d$/.test(day) && shiftDay(day, 0) === day && day >= FIRST_DAY && day <= todayIs();

export function clock(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const start = seconds >= 3600 ? `${Math.floor(minutes / 60)}:${pad(minutes % 60)}` : `${minutes}`;
  return `${start}:${pad(seconds % 60)}`;
}
