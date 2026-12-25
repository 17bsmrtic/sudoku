import { Injectable, signal } from '@angular/core';
import { Level } from '../game/levels';

// Both values are meant to be public. The key can only call the three functions in
// supabase/leaderboard.sql, which check every score. Never put a secret key (sb_secret_) here.
const URL_BASE = 'https://zvjsnujgobanjbaozqge.supabase.co/rest/v1/rpc';
const PUBLISHABLE_KEY = 'sb_publishable_nzv0mWH6sLp71HBAJ8o1ww_kBVx5DNP';

export interface Score {
  place: number;
  nickname: string;
  seconds: number;
}

/** A refusal from the database, with a message written for players. */
export class Refused extends Error {}

export const isNickname = (name: string) => /^[\p{L}\p{N}][\p{L}\p{N} _.-]{1,15}$/u.test(name);
export const tidyNickname = (name: string) => name.trim().replace(/\s+/g, ' ');

/** Talks to the leaderboard database and holds the times for the puzzle on screen. */
@Injectable({ providedIn: 'root' })
export class Scores {
  /** null while loading. */
  readonly list = signal<Score[] | null>(null);
  readonly failed = signal(false);
  private shown = '';

  async load(day: string, level: Level): Promise<void> {
    const wanted = `${day} ${level}`;
    if (wanted !== this.shown) this.list.set(null);
    this.shown = wanted;
    this.failed.set(false);
    try {
      const list = await this.call<Score[]>('leaderboard', { puzzle_day: day, puzzle_level: level });
      if (this.shown === wanted) this.list.set(list);
    } catch {
      if (this.shown === wanted) this.failed.set(true);
    }
  }

  /** Starts the database's clock and returns the ticket for this game. */
  start(day: string, level: Level): Promise<string> {
    return this.call<string>('start_game', { puzzle_day: day, puzzle_level: level });
  }

  /** Hands in a finished grid and returns the official time in seconds. */
  finish(ticket: string, player: string, grid: number[]): Promise<number> {
    return this.call<number>('finish_game', { ticket, player, grid: grid.join('') });
  }

  isTaken(name: string): boolean {
    return (this.list() ?? []).some(score => score.nickname.toLowerCase() === name.toLowerCase());
  }

  private async call<T>(name: string, body: object): Promise<T> {
    const response = await fetch(`${URL_BASE}/${name}`, {
      method: 'POST',
      headers: { apikey: PUBLISHABLE_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    const answer = await response.json();
    if (response.ok) return answer as T;
    // P0001 marks the messages written in leaderboard.sql.
    if (answer.code === 'P0001') throw new Refused(answer.message);
    throw new Error(`Leaderboard error ${response.status}`);
  }
}
