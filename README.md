# smrdoku

Three sudokus a day, Medium, Hard and Dad, each with its own leaderboard. Always solvable by logic. Angular 22.

## Run it

Needs Node 22.22.3 or later, 24.15 or later, or 26.

    npm install
    npm start

Then open http://localhost:4200. It uses the real leaderboard.

## Publish it

Push to `main`. GitHub Actions builds the site and publishes it to https://bensmrtic.com.

## Puzzles

They are made ahead of time and kept in `public/puzzles`, one file per year, through the end of 2029.
To add more, or to refill days you have deleted from those files:

    node tools/make-puzzles.ts 2030-01-01 2030-12-31

That also rewrites `supabase/puzzles.sql`. Run it in Supabase's SQL Editor before you push, because the
leaderboard checks solves against its own copy. Difficulty ranges are in `src/app/game/levels.ts`.

## Where things are

- `src/app/game/engine.ts`: solves puzzles the way a person would, and rates them.
- `src/app/game/game.ts`: the state and rules of the game, as signals.
- `src/app/game/puzzle-loader.ts`: loads the day's puzzles.
- `src/app/header`, `levels`, `board`, `controls`, `techniques`: the parts of the page.
- `src/app/leaderboard`: the leaderboard and its connection to Supabase.
- `supabase/leaderboard.sql`: the database's tables and rules. Run it before `puzzles.sql` in a new project.
- `src/styles.css`: colours, for light and dark, and shared button styles.

Progress is kept in the browser's localStorage. A puzzle can be linked to, such as `#2026-12-24-dad`.
