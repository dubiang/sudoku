import { seeds } from './seeds.js';
import { rate, solve, transform } from './sudoku.js';

export const DAILY_DIFFICULTY = 'normal';
export const DAILY_VERSION = 1;

export function localDateKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function hash(text) {
  let value = 2166136261;
  for (const char of text) { value ^= char.charCodeAt(0); value = Math.imul(value, 16777619); }
  return value >>> 0;
}

function seededRandom(seed) {
  let value = seed >>> 0;
  return () => {
    value += 0x6d2b79f5;
    let x = value;
    x = Math.imul(x ^ x >>> 15, x | 1);
    x ^= x + Math.imul(x ^ x >>> 7, x | 61);
    return ((x ^ x >>> 14) >>> 0) / 4294967296;
  };
}

export function dailyPuzzle(dateKey) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) throw new Error('日期格式无效');
  const base = seeds[DAILY_DIFFICULTY];
  const puzzle = [...base.puzzle].map(Number), solution = [...base.solution].map(Number);
  const transformed = transform(puzzle, solution, seededRandom(hash(`mama-daily-v${DAILY_VERSION}:${dateKey}`)));
  // A compact stable ID binds persisted progress and score to this exact puzzle.
  return { ...transformed, difficulty: DAILY_DIFFICULTY, date: dateKey,
    challengeId: `daily-v${DAILY_VERSION}-${dateKey}-${hash(transformed.puzzle.join('')).toString(16).padStart(8, '0')}` };
}

export function verifyDaily(game) {
  return rate(game.puzzle) === DAILY_DIFFICULTY && solve(game.puzzle, 2).length === 1;
}

export function elapsedMs(state, now = Date.now()) {
  if (!state?.startedAt) return 0;
  return Math.max(0, (state.completedAt || now) - state.startedAt);
}

export function formatDuration(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  const pad = n => String(n).padStart(2, '0');
  const hours = Math.floor(total / 3600), minutes = Math.floor(total / 60) % 60;
  return hours ? `${pad(hours)}:${pad(minutes)}:${pad(total % 60)}` : `${pad(minutes)}:${pad(total % 60)}`;
}
