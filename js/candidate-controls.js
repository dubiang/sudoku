import { FULL, bit, peers } from './sudoku.js';

export const SETTINGS_KEY = 'sudoku-settings-v1';

export function parseSettings(raw) {
  try {
    const saved = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return { autoExclude: saved?.autoExclude === true };
  } catch { return { autoExclude: false }; }
}

export function excludedMask(values, index) {
  let mask = 0;
  for (const peer of peers[index]) if (values[peer]) mask |= bit(values[peer]);
  return mask;
}

export function availableMask(values, notes, index, autoExclude) {
  return FULL & ~notes[index] & ~(autoExclude ? excludedMask(values, index) : 0);
}

export function pruneConflictingNotes(values, notes) {
  for (let i = 0; i < 81; i++) {
    notes[i] = values[i] ? 0 : notes[i] & ~excludedMask(values, i);
  }
}

// Returns the action name so the UI can update its message and animation.
export function applyNumberKey(game, index, number, row, revokeMode, autoExclude) {
  if (index < 0 || index >= 81 || game.puzzle[index] || game.values[index] || !Number.isInteger(number) || number < 1 || number > 9) return null;
  const digit = bit(number);
  if (row === 'available') {
    if (revokeMode || !(availableMask(game.values, game.notes, index, autoExclude) & digit)) return null;
    game.notes[index] |= digit;
    return 'selected';
  }
  if (row !== 'candidate' || !(game.notes[index] & digit)) return null;
  if (revokeMode) {
    game.notes[index] &= ~digit;
    return 'withdrawn';
  }
  game.values[index] = number;
  game.notes[index] = 0;
  game.hints[index] = false;
  return 'filled';
}

export function nextRevokeMode(current, event, previousIndex = -1, nextIndex = -1) {
  if (event === 'toggle') return !current;
  if (event === 'select') return previousIndex === nextIndex ? current : false;
  return false;
}
