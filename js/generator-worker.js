import { seeds } from './seeds.js';
import { solve, rate, transform } from './sudoku.js';

function shuffled(items) {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function carve(solution, difficulty, deadline) {
  const targetClues = { easy: 40, normal: 35, hard: 35, expert: 32 }[difficulty];
  for (let round = 0; round < 3 && Date.now() < deadline; round++) {
    const puzzle = solution.slice();
    for (const i of shuffled(Array.from({ length: 81 }, (_, k) => k))) {
      if (Date.now() >= deadline) return null;
      const old = puzzle[i]; puzzle[i] = 0;
      if (solve(puzzle, 2).length !== 1) { puzzle[i] = old; continue; }
      if (puzzle.filter(Boolean).length <= targetClues && rate(puzzle) === difficulty) return puzzle;
    }
  }
  return null;
}

self.onmessage = event => {
  const { id, difficulty } = event.data;
  try {
    const seed = seeds[difficulty];
    if (!seed) throw new Error('未知难度');
    const source = seed.puzzle.split('').map(Number), answer = seed.solution.split('').map(Number);
    // First carve a fresh puzzle from a randomized complete grid. A verified
    // transformed seed is the fast fallback on slow iPhones.
    for (let attempt = 0; attempt < 4; attempt++) {
      const game = transform(source, answer);
      if (attempt === 0) game.puzzle = carve(game.solution, difficulty, Date.now() + 1800) || game.puzzle;
      const solutions = solve(game.puzzle, 2);
      if (solutions.length === 1 && solutions[0].every((n, i) => n === game.solution[i]) && rate(game.puzzle) === difficulty) {
        self.postMessage({ id, game });
        return;
      }
    }
    throw new Error('题目校验未通过');
  } catch (error) {
    self.postMessage({ id, error: error.message || '生成失败' });
  }
};
