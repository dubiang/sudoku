import test from 'node:test';
import assert from 'node:assert/strict';
import { seeds } from '../js/seeds.js';
import { candidates, rate, solve, transform, units, valid } from '../js/sudoku.js';

for (const difficulty of ['easy', 'normal', 'hard', 'expert']) {
  test(`${difficulty} seed has one solution and its claimed logic grade`, () => {
    const puzzle = [...seeds[difficulty].puzzle].map(Number);
    const answer = [...seeds[difficulty].solution].map(Number);
    assert.equal(valid(puzzle), true);
    assert.equal(valid(answer), true);
    assert.equal(solve(puzzle, 2).length, 1);
    assert.deepEqual(solve(puzzle)[0], answer);
    assert.equal(rate(puzzle), difficulty);
    for (const unit of units) assert.deepEqual(unit.map(i => answer[i]).sort(), [1,2,3,4,5,6,7,8,9]);
  });

  test(`${difficulty} transformed puzzles preserve uniqueness and grade`, () => {
    const source = [...seeds[difficulty].puzzle].map(Number), solution = [...seeds[difficulty].solution].map(Number);
    for (let i = 0; i < 12; i++) {
      const game = transform(source, solution);
      assert.deepEqual(solve(game.puzzle, 2), [game.solution]);
      assert.equal(rate(game.puzzle), difficulty);
    }
  });
}

test('solver rejects invalid grids and respects the solution limit', () => {
  const bad = Array(81).fill(0); bad[0] = bad[1] = 1;
  assert.equal(valid(bad), false);
  assert.deepEqual(solve(bad, 2), []);
  assert.equal(solve(Array(81).fill(0), 2).length, 2);
  assert.equal(candidates(bad, 0), 0);
});
