import test from 'node:test';
import assert from 'node:assert/strict';
import { rate, solve } from '../js/sudoku.js';

const messages = [];
globalThis.self = { postMessage: message => messages.push(message) };
await import('../js/generator-worker.js');

test('worker generates valid games for all four difficulties', () => {
  for (const difficulty of ['easy', 'normal', 'hard', 'expert']) {
    messages.length = 0;
    self.onmessage({ data: { id: difficulty, difficulty } });
    const result = messages[0];
    assert.equal(result.id, difficulty);
    assert.equal(result.error, undefined);
    assert.deepEqual(solve(result.game.puzzle, 2), [result.game.solution]);
    assert.equal(rate(result.game.puzzle), difficulty);
  }
});
