// The three puzzles of each day. Ratings are the totals from rate() in engine.ts.
export const LEVELS = [
  { id: 'medium', name: 'Medium', min: 200, max: 400 },
  { id: 'hard', name: 'Hard', min: 400, max: 800 },
  { id: 'dad', name: 'Dad', min: 1000, max: 1500 },
] as const;

export type Level = (typeof LEVELS)[number]['id'];

export const isLevel = (text: string): text is Level => LEVELS.some(level => level.id === text);
export const levelName = (id: Level): string => LEVELS.find(level => level.id === id)!.name;
