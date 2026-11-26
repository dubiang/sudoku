import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bit } from '../js/sudoku.js';
import { SETTINGS_KEY, applyNumberKey, availableMask, excludedMask, nextRevokeMode, parseSettings, pruneConflictingNotes } from '../js/candidate-controls.js';

const fresh = () => ({ puzzle: Array(81).fill(0), values: Array(81).fill(0), notes: Array(81).fill(0), hints: Array(81).fill(false) });

test('normal upper-row tap fills immediately, without a double-tap window', () => {
  const game = fresh();
  assert.equal(applyNumberKey(game, 40, 5, 'available', false, false), 'selected');
  assert.equal(applyNumberKey(game, 40, 5, 'candidate', false, false), 'filled');
  assert.equal(game.values[40], 5);
  assert.equal(game.notes[40], 0);
});
test('withdraw mode removes only the tapped note and supports a sequence', () => {
  const game = fresh();
  for (const n of [2, 5, 7]) applyNumberKey(game, 40, n, 'available', false, false);
  let mode = nextRevokeMode(false, 'toggle');
  assert.equal(applyNumberKey(game, 40, 2, 'candidate', mode, false), 'withdrawn');
  assert.equal(applyNumberKey(game, 40, 7, 'candidate', mode, false), 'withdrawn');
  assert.equal(game.notes[40], bit(5));
  assert.equal(game.values[40], 0);
  assert.equal(applyNumberKey(game, 40, 3, 'available', mode, false), null);
  mode = nextRevokeMode(mode, 'toggle');
  assert.equal(mode, false);
  assert.equal(applyNumberKey(game, 40, 5, 'candidate', mode, false), 'filled');
  assert.equal(game.values[40], 5);
});
test('changing cells exits withdraw mode; tapping the same cell does not', () => {
  const mode = nextRevokeMode(false, 'toggle');
  assert.equal(nextRevokeMode(mode, 'select', 40, 40), true);
  assert.equal(nextRevokeMode(mode, 'select', 40, 41), false);
  assert.equal(nextRevokeMode(mode, 'reset'), false);
});
test('automatic exclusion is off for a missing or old setting', () => {
  assert.deepEqual(parseSettings(null), { autoExclude: false });
  assert.deepEqual(parseSettings('{}'), { autoExclude: false });
  assert.deepEqual(parseSettings('{broken'), { autoExclude: false });
});
test('row, column and box formal values exclude digits without consulting the solution', () => {
  const game = fresh();
  game.values[36] = 1; // same row as 40
  game.values[4] = 2;  // same column
  game.values[30] = 3; // same 3×3 box
  assert.equal(excludedMask(game.values, 40) & (bit(1) | bit(2) | bit(3)), bit(1) | bit(2) | bit(3));
  assert.equal(availableMask(game.values, game.notes, 40, true) & (bit(1) | bit(2) | bit(3)), 0);
  assert.equal(availableMask(game.values, game.notes, 40, false) & (bit(1) | bit(2) | bit(3)), bit(1) | bit(2) | bit(3));
});
test('one placement prunes conflicting notes elsewhere, preserving unrelated notes', () => {
  const game = fresh();
  game.notes[40] = bit(1) | bit(4);
  game.notes[80] = bit(1);
  game.values[36] = 1;
  pruneConflictingNotes(game.values, game.notes);
  assert.equal(game.notes[40], bit(4));
  assert.equal(game.notes[80], bit(1));
});
test('erasing a formal digit makes it available again without adding a note', () => {
  const game = fresh(); game.values[36] = 1;
  assert.equal(availableMask(game.values, game.notes, 40, true) & bit(1), 0);
  game.values[36] = 0;
  assert.equal(availableMask(game.values, game.notes, 40, true) & bit(1), bit(1));
  assert.equal(game.notes[40], 0);
});
test('undo snapshot restores the entire board and notes removed by exclusion', () => {
  const game = fresh(); game.notes[36] = bit(1); game.notes[40] = bit(1) | bit(4);
  const before = { values: game.values.slice(), notes: game.notes.slice(), hints: game.hints.slice() };
  assert.equal(applyNumberKey(game, 36, 1, 'candidate', false, true), 'filled');
  pruneConflictingNotes(game.values, game.notes);
  assert.equal(game.notes[40], bit(4));
  Object.assign(game, before);
  assert.equal(game.values[36], 0);
  assert.equal(game.notes[36], bit(1));
  assert.equal(game.notes[40], bit(1) | bit(4));
});
test('turning exclusion off restores lower-row choices but not cleared notes', () => {
  const game = fresh(); game.values[36] = 1; game.notes[40] = bit(1) | bit(4);
  pruneConflictingNotes(game.values, game.notes);
  assert.equal(game.notes[40], bit(4));
  assert.equal(availableMask(game.values, game.notes, 40, false) & bit(1), bit(1));
  assert.equal(game.notes[40] & bit(1), 0);
});
test('settings survive JSON reopening and old game saves need no settings field', () => {
  assert.equal(SETTINGS_KEY, 'sudoku-settings-v1');
  assert.deepEqual(parseSettings(JSON.stringify({ autoExclude: true })), { autoExclude: true });
  const oldSave = fresh();
  assert.equal(parseSettings(oldSave.settings).autoExclude, false);
});
test('mobile UI has fixed nine-column keys, readable type and a visible withdraw state', () => {
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(css, /grid-template-columns:\s*repeat\(9,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(css, /font-size:\s*clamp\(22px,\s*7\.5vw,\s*32px\)/);
  assert.match(css, /\.cell-notes[^}]*font-size:\s*min\(3vw,\s*12px\)/);
  assert.match(css, /#revokeButton\[aria-pressed="true"\]/);
  assert.match(html, /id="autoExcludeSwitch"/);
});
