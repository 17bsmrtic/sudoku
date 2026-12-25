-- smrdoku leaderboard: the tables and rules. Run this in Supabase's SQL Editor, then puzzles.sql.
-- Safe to run again: it keeps any scores you already have.

create schema if not exists smrdoku;

-- The starting digits of each day's puzzle, used to check that a solve is real.
create table if not exists smrdoku.puzzles (
  day date not null,
  level text not null check (level in ('medium', 'hard', 'dad')),
  givens text not null check (givens ~ '^[0-9]{81}$'),
  primary key (day, level)
);

-- One row each time a player starts a puzzle. It becomes a score when they finish.
create table if not exists smrdoku.games (
  id uuid primary key default gen_random_uuid(),
  day date not null,
  level text not null check (level in ('medium', 'hard', 'dad')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  nickname text,
  seconds integer
);

-- Moves a database from when each day had one puzzle. December 24's was a Medium and December 25's a Dad.
do $$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'smrdoku' and table_name = 'games' and column_name = 'level') then
    alter table smrdoku.games drop constraint if exists games_day_fkey;
    alter table smrdoku.games add column level text check (level in ('medium', 'hard', 'dad'));
    update smrdoku.games set level = case when day <= '2026-12-24' then 'medium' else 'dad' end;
    alter table smrdoku.games alter column level set not null;

    -- The old table had room for one puzzle a day. puzzles.sql fills the new one.
    drop table smrdoku.puzzles;
    create table smrdoku.puzzles (
      day date not null,
      level text not null check (level in ('medium', 'hard', 'dad')),
      givens text not null check (givens ~ '^[0-9]{81}$'),
      primary key (day, level)
    );
    alter table smrdoku.puzzles enable row level security;

    drop index if exists smrdoku.games_board, smrdoku.games_one_name_a_day;
    drop function if exists public.start_game(date);
    drop function if exists public.leaderboard(date);
  end if;
end $$;

create index if not exists games_board on smrdoku.games (day, level, seconds) where seconds is not null;
create unique index if not exists games_one_name_a_puzzle on smrdoku.games (day, level, lower(nickname)) where seconds is not null;

-- Visitors never touch the tables. They can only call the three functions below.
alter table smrdoku.puzzles enable row level security;
alter table smrdoku.games enable row level security;
revoke all on schema smrdoku from public, anon, authenticated;

-- Starts the clock and returns a ticket for this game.
-- Only today's puzzles count, where "today" is any date it currently is somewhere on Earth.
create or replace function public.start_game(puzzle_day date, puzzle_level text default 'dad') returns uuid
language plpgsql security definer set search_path = '' as $$
declare ticket uuid;
begin
  if puzzle_day not between (now() at time zone 'UTC' - interval '12 hours')::date
                        and (now() at time zone 'UTC' + interval '14 hours')::date then
    raise exception 'Only today''s puzzles can be ranked.';
  end if;
  if not exists (select 1 from smrdoku.puzzles p where p.day = puzzle_day and p.level = puzzle_level) then
    raise exception 'That puzzle is not on the leaderboard.';
  end if;
  delete from smrdoku.games where seconds is null and started_at < now() - interval '2 days';
  insert into smrdoku.games (day, level) values (puzzle_day, puzzle_level) returning id into ticket;
  return ticket;
end $$;

-- Checks the finished grid, stops the clock and records the score. Returns the seconds taken.
create or replace function public.finish_game(ticket uuid, player text, grid text) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  game smrdoku.games;
  start_digits text;
  taken integer;
  name text := regexp_replace(trim(coalesce(player, '')), '\s+', ' ', 'g');
begin
  if name !~ '^[[:alnum:]][[:alnum:] _.-]{1,15}$' then
    raise exception 'Use a nickname of 2 to 16 letters or numbers.';
  end if;

  select * into game from smrdoku.games where id = ticket for update;
  if not found then raise exception 'That game was not found.'; end if;
  if game.seconds is not null then raise exception 'That game is already on the board.'; end if;

  if grid is null or grid !~ '^[1-9]{81}$' then raise exception 'That grid is not finished.'; end if;
  select p.givens into start_digits from smrdoku.puzzles p where p.day = game.day and p.level = game.level;
  if start_digits is null or exists (
    select 1 from generate_series(1, 81) i
    where substr(start_digits, i, 1) <> '0' and substr(start_digits, i, 1) <> substr(grid, i, 1)
  ) then raise exception 'That grid is for a different puzzle.'; end if;

  -- Every row, column and box needs nine different digits. The puzzle has one solution, so this proves it.
  if exists (
    select 1
    from generate_series(0, 80) c
    cross join lateral (values ('row', c / 9), ('column', c % 9), ('box', c / 27 * 3 + c % 9 / 3)) as unit (kind, n)
    group by kind, n
    having count(distinct substr(grid, c + 1, 1)) <> 9
  ) then raise exception 'That grid is not solved.'; end if;

  -- Real time since the start, so pausing or changing the page's timer does nothing.
  taken := floor(extract(epoch from clock_timestamp() - game.started_at));
  if taken < 90 then raise exception 'That was too fast to be ranked.'; end if;
  if taken > 86400 then raise exception 'Ranked games have to be finished within a day.'; end if;

  update smrdoku.games set finished_at = clock_timestamp(), nickname = name, seconds = taken where id = ticket;
  return taken;
exception when unique_violation then
  raise exception 'Someone already used that nickname on this puzzle. Try another.';
end $$;

-- The 20 fastest times for one puzzle.
create or replace function public.leaderboard(puzzle_day date, puzzle_level text default 'dad') returns table (place bigint, nickname text, seconds integer)
language sql stable security definer set search_path = '' as $$
  select rank() over (order by g.seconds), g.nickname, g.seconds
  from smrdoku.games g
  where g.day = puzzle_day and g.level = puzzle_level and g.seconds is not null
  order by g.seconds, g.finished_at
  limit 20
$$;

revoke all on function public.start_game(date, text), public.finish_game(uuid, text, text), public.leaderboard(date, text) from public;
grant execute on function public.start_game(date, text), public.finish_game(uuid, text, text), public.leaderboard(date, text) to anon, authenticated;

-- Tells Supabase's API about the changed functions straight away.
notify pgrst, 'reload schema';
