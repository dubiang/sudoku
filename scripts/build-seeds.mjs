import { solve, rate } from '../js/sudoku.js';
import { writeFileSync } from 'node:fs';

const random = Math.random;
function shuffled(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function fullGrid() {
  const first = shuffled([1,2,3,4,5,6,7,8,9]);
  const board = [...first, ...Array(72).fill(0)];
  // Solver's deterministic branch order is varied by relabeling afterwards.
  return solve(board)[0];
}
const found = new Map();
for (let attempt = 1; attempt <= 3000 && found.size < 4; attempt++) {
  const solution = fullGrid(), puzzle = solution.slice();
  for (const i of shuffled(Array.from({ length: 81 }, (_, k) => k))) {
    const old = puzzle[i]; puzzle[i] = 0;
    if (solve(puzzle, 2).length !== 1) puzzle[i] = old;
    else {
      const label = rate(puzzle);
      if (label && !found.has(label) && (label !== 'easy' || puzzle.filter(Boolean).length <= 40)) {
        found.set(label, { puzzle: puzzle.join(''), solution: solution.join('') });
        console.log('found', label, 'attempt', attempt, 'clues', puzzle.filter(Boolean).length);
      }
    }
  }
  if (attempt % 100 === 0) console.log('attempt', attempt, [...found.keys()]);
}
if (found.size !== 4) throw new Error(`Only found ${[...found.keys()]}`);
writeFileSync(new URL('../js/seeds.js', import.meta.url), `export const seeds = ${JSON.stringify(Object.fromEntries(found), null, 2)};\n`);
