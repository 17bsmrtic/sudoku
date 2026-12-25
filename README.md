# The hard sudoku

One very difficult sudoku a day, made in the browser and always solvable by logic. Angular 22, no server.

## Run it

Needs Node 22.22.3 or later, 24.15 or later, or 26.

    npm install
    npm start

Then open http://localhost:4200.

## Build it

    npm run build

The site lands in `dist/hard-sudoku/browser`. Its paths are relative, so it works on any static host, including a GitHub Pages project page.

## Where things are

- `src/app/game/engine.ts`: makes and solves puzzles. Difficulty is set by `MIN_SCORE`, `MIN_HARD`, `MIN_CHAINS` and `MAX_CHAINS`. If you change them, or anything else that affects generation, raise `VERSION`: every day's puzzle changes, and saved games start again.
  To choose one day's puzzle yourself, add it to `PICKED` in the same file and update that day in Supabase.
- `src/app/game/game.ts`: the state and rules of the game, as signals.
- `src/app/game/puzzle.worker.ts`: runs the generator off the main thread.
- `src/app/header`, `board`, `controls`, `techniques`: the parts of the page.
- `src/app/leaderboard`: the leaderboard and its connection to Supabase.
- `supabase/leaderboard.sql`: the database's tables, rules and puzzles through 2029. Run it in Supabase's SQL Editor to set up or update the database.
- `src/styles.css`: colours, for light and dark, and shared button styles.

Progress is kept in the browser's localStorage. A day can be linked to with its date, such as `#2026-12-24`.
# sudokuProj
