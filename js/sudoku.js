export const FULL = 0x1ff;
export const bit = n => 1 << (n - 1);
export const digits = mask => { const out = []; for (let n = 1; n <= 9; n++) if (mask & bit(n)) out.push(n); return out; };
export const peers = Array.from({ length: 81 }, (_, i) => {
  const r = Math.floor(i / 9), c = i % 9, found = new Set();
  for (let k = 0; k < 9; k++) { found.add(r * 9 + k); found.add(k * 9 + c); }
  for (let dr = 0; dr < 3; dr++) for (let dc = 0; dc < 3; dc++) found.add((Math.floor(r / 3) * 3 + dr) * 9 + Math.floor(c / 3) * 3 + dc);
  found.delete(i);
  return [...found];
});
export const units = [];
for (let r = 0; r < 9; r++) units.push(Array.from({ length: 9 }, (_, c) => r * 9 + c));
for (let c = 0; c < 9; c++) units.push(Array.from({ length: 9 }, (_, r) => r * 9 + c));
for (let br = 0; br < 3; br++) for (let bc = 0; bc < 3; bc++) units.push(Array.from({ length: 9 }, (_, k) => (br * 3 + Math.floor(k / 3)) * 9 + bc * 3 + k % 3));

export function candidates(board, i) {
  if (board[i]) return 0;
  let used = 0;
  for (const p of peers[i]) if (board[p]) used |= bit(board[p]);
  return FULL & ~used;
}

export function valid(board) {
  if (!Array.isArray(board) || board.length !== 81 || board.some(n => !Number.isInteger(n) || n < 0 || n > 9)) return false;
  return units.every(unit => {
    let seen = 0;
    for (const i of unit) { if (!board[i]) continue; const b = bit(board[i]); if (seen & b) return false; seen |= b; }
    return true;
  });
}

export function solve(board, limit = 1) {
  if (!valid(board)) return [];
  const results = [], work = board.slice();
  function search() {
    if (results.length >= limit) return;
    let best = -1, bestMask = 0, bestCount = 10;
    for (let i = 0; i < 81; i++) if (!work[i]) {
      const mask = candidates(work, i), count = digits(mask).length;
      if (!count) return;
      if (count < bestCount) { best = i; bestMask = mask; bestCount = count; if (count === 1) break; }
    }
    if (best < 0) { results.push(work.slice()); return; }
    for (const n of digits(bestMask)) { work[best] = n; search(); work[best] = 0; if (results.length >= limit) return; }
  }
  search();
  return results;
}

// A deliberately bounded technique ladder. "Expert" means the three listed
// logic families cannot finish the puzzle; it does not claim a human rating.
export function rate(board) {
  if (!valid(board)) return null;
  const work = board.slice(), excluded = Array(81).fill(0);
  let highest = 0, steps = 0;
  while (steps++ < 200) {
    if (work.every(Boolean)) return ['easy', 'normal', 'hard'][highest];
    const masks = work.map((n, i) => n ? 0 : candidates(work, i) & ~excluded[i]);
    if (masks.some((m, i) => !work[i] && !m)) return null;
    let move = null;
    for (let i = 0; i < 81; i++) if (!work[i] && digits(masks[i]).length === 1) { move = [i, digits(masks[i])[0], 0]; break; }
    if (!move) for (const unit of units) {
      for (let n = 1; n <= 9; n++) {
        if (unit.some(i => work[i] === n)) continue;
        const places = unit.filter(i => !work[i] && (masks[i] & bit(n)));
        if (places.length === 1) { move = [places[0], n, 1]; break; }
      }
      if (move) break;
    }
    if (move) { work[move[0]] = move[1]; highest = Math.max(highest, move[2]); continue; }
    let changed = false;
    // Locked candidates: within a box, a digit confined to one row/column.
    for (const box of units.slice(18)) for (let n = 1; n <= 9; n++) {
      const places = box.filter(i => !work[i] && (masks[i] & bit(n)));
      if (places.length < 2) continue;
      for (const divisor of [9, 1]) {
        const key = i => divisor === 9 ? Math.floor(i / 9) : i % 9;
        if (places.every(i => key(i) === key(places[0]))) {
          const line = units[divisor === 9 ? key(places[0]) : 9 + key(places[0])];
          for (const i of line) if (!box.includes(i) && !work[i] && (masks[i] & bit(n))) { excluded[i] |= bit(n); changed = true; }
        }
      }
    }
    // Naked pairs: exactly two equal two-digit masks in one unit.
    for (const unit of units) {
      const pairs = new Map();
      for (const i of unit) if (!work[i] && digits(masks[i]).length === 2) pairs.set(masks[i], [...(pairs.get(masks[i]) || []), i]);
      for (const [mask, cells] of pairs) if (cells.length === 2) for (const i of unit) {
        if (!cells.includes(i) && !work[i] && (masks[i] & mask)) { excluded[i] |= mask; changed = true; }
      }
    }
    if (changed) { highest = 2; continue; }
    return 'expert';
  }
  return null;
}

export function transform(puzzle, solution, random = Math.random) {
  const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const digitsMap = [0, ...shuffle([1,2,3,4,5,6,7,8,9])];
  const axis = () => { const bands = shuffle([0,1,2]); return bands.flatMap(b => shuffle([0,1,2]).map(k => b * 3 + k)); };
  const rows = axis(), cols = axis(), transpose = random() < .5;
  const change = source => Array.from({ length: 81 }, (_, i) => {
    const r = Math.floor(i / 9), c = i % 9;
    return digitsMap[source[transpose ? cols[c] * 9 + rows[r] : rows[r] * 9 + cols[c]]];
  });
  return { puzzle: change(puzzle), solution: change(solution) };
}
