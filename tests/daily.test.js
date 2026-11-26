import test from 'node:test';
import assert from 'node:assert/strict';
import { dailyPuzzle, elapsedMs, formatDuration, localDateKey, verifyDaily } from '../js/daily.js';
import { MemoryRecordStore, RECORD_SCHEMA_VERSION, completionNotice, ranking, recordOutcome } from '../js/records.js';
import { rate, solve } from '../js/sudoku.js';

const makeRecord = (date, durationSeconds, usedHint = false) => ({
  schemaVersion: RECORD_SCHEMA_VERSION, date, challengeId: `daily-${date}`, difficulty: 'normal',
  startedAt: 1000, completedAt: 1000 + durationSeconds * 1000, durationSeconds,
  usedHint, usedAutoExclude: false, official: !usedHint,
});

test('same local date always gives the same unique normal puzzle', () => {
  const a = dailyPuzzle('2026-11-23'), b = dailyPuzzle('2026-11-23');
  assert.deepEqual(a, b);
  assert.equal(verifyDaily(a), true);
  assert.deepEqual(solve(a.puzzle, 2), [a.solution]);
  assert.equal(rate(a.puzzle), 'normal');
});
test('different dates give different puzzles and IDs under the same grading rule', () => {
  const keys = ['2026-11-23', '2026-11-24', '2026-12-01', '2027-01-01'];
  const games = keys.map(dailyPuzzle);
  assert.equal(new Set(games.map(g => g.puzzle.join(''))).size, keys.length);
  assert.equal(new Set(games.map(g => g.challengeId)).size, keys.length);
  assert.ok(games.every(g => g.difficulty === 'normal' && verifyDaily(g)));
});
test('local date key uses the supplied device date', () => {
  assert.equal(localDateKey(new Date(2026, 0, 2, 23, 59)), '2026-01-02');
});
test('elapsed timer resumes after a closed page and stops at completion', () => {
  const progress = { startedAt: 100_000, completedAt: null };
  assert.equal(elapsedMs(progress, 131_500), 31_500);
  const restored = JSON.parse(JSON.stringify(progress));
  assert.equal(elapsedMs(restored, 171_500), 71_500);
  restored.completedAt = 172_000;
  assert.equal(elapsedMs(restored, 900_000), 72_000);
  assert.equal(formatDuration(72), '01:12');
  assert.equal(formatDuration(3672), '01:01:12');
});
test('a date can be recorded only once, even with a faster retry', async () => {
  const store = new MemoryRecordStore();
  assert.equal((await store.addOnce(makeRecord('2026-11-23', 240))).created, true);
  const again = await store.addOnce(makeRecord('2026-11-23', 100));
  assert.equal(again.created, false);
  assert.equal((await store.all()).length, 1);
  assert.equal((await store.get('2026-11-23')).durationSeconds, 240);
});
test('simultaneous submissions produce a single formal result', async () => {
  const store = new MemoryRecordStore();
  const results = await Promise.all([store.addOnce(makeRecord('2026-11-23', 200)), store.addOnce(makeRecord('2026-11-23', 150))]);
  assert.equal(results.filter(r => r.created).length, 1);
  assert.equal((await store.all()).length, 1);
});
test('hinted completion is saved but excluded from all official rankings', async () => {
  const store = new MemoryRecordStore();
  await store.addOnce(makeRecord('2026-11-23', 90, true));
  assert.equal((await store.all()).length, 1);
  assert.deepEqual(ranking(await store.all(), 'career'), []);
  assert.deepEqual(ranking(await store.all(), 'month', '2026-11'), []);
});
test('daily record distinguishes automatic exclusion without changing leaderboard eligibility', async () => {
  const store = new MemoryRecordStore();
  const assisted = { ...makeRecord('2026-11-23', 120), usedAutoExclude: true };
  await store.addOnce(assisted);
  assert.equal((await store.get(assisted.date)).usedAutoExclude, true);
  assert.equal(ranking(await store.all(), 'career').length, 1);
  const old = { ...makeRecord('2026-11-22', 140), schemaVersion: 1 };
  delete old.usedAutoExclude;
  await store.addOnce(old);
  assert.equal(ranking(await store.all(), 'career').length, 2);
});
test('monthly ranking sorts by speed then earliest date and caps at ten', () => {
  const dates = Array.from({ length: 14 }, (_, i) => `2026-11-${String(i + 1).padStart(2, '0')}`);
  const records = dates.map((date, i) => makeRecord(date, 200 - i * 5));
  records[0].durationSeconds = records[1].durationSeconds;
  const results = ranking(records, 'month', '2026-11');
  assert.equal(results.length, 10);
  assert.ok(results.every(r => r.date.startsWith('2026-11')));
  assert.deepEqual(results.map(r => r.durationSeconds), [...results.map(r => r.durationSeconds)].sort((a, b) => a - b));
  assert.deepEqual(ranking([makeRecord('2026-11-01', 50), makeRecord('2026-11-02', 50)], 'month', '2026-11').map(r => r.date), ['2026-11-01', '2026-11-02']);
});
test('yearly and career rankings filter across month and year boundaries', () => {
  const all = [makeRecord('2025-12-30', 80), makeRecord('2026-01-03', 70), makeRecord('2026-11-23', 60), makeRecord('2027-01-01', 50)];
  assert.deepEqual(ranking(all, 'year', '2026').map(r => r.date), ['2026-11-23', '2026-01-03']);
  assert.deepEqual(ranking(all, 'career').map(r => r.date), ['2027-01-01', '2026-11-23', '2026-01-03', '2025-12-30']);
});
test('only a strictly faster result breaks a record', () => {
  const existing = [makeRecord('2026-11-01', 100)];
  assert.deepEqual(recordOutcome(existing, makeRecord('2026-11-02', 100)).breaks, []);
  assert.deepEqual(recordOutcome(existing, makeRecord('2026-11-02', 101)).breaks, []);
  assert.equal(recordOutcome(existing, makeRecord('2026-11-02', 99)).breaks.length, 3);
});
test('multiple records produce one combined outcome and first result is not a broken record', () => {
  const first = recordOutcome([], makeRecord('2026-11-01', 120));
  assert.equal(first.first, true);
  assert.deepEqual(first.breaks, []);
  assert.deepEqual(completionNotice({ created: true, record: makeRecord('2026-11-01', 120), outcome: first }),
    { message: '首个挑战成绩已记录。', breaks: [], celebration: false });
  const next = recordOutcome([makeRecord('2026-11-01', 120)], makeRecord('2026-11-02', 90));
  assert.equal(next.first, false);
  assert.deepEqual(next.breaks.map(b => b.label), ['月度', '年度', '生涯']);
  const notice = completionNotice({ created: true, record: makeRecord('2026-11-02', 90), outcome: next });
  assert.equal(notice.celebration, true);
  assert.equal(notice.breaks.length, 3); // One notice carries all three records.
});
test('history survives a store reopen and works without network access', async () => {
  const store = new MemoryRecordStore();
  await store.addOnce(makeRecord('2025-12-01', 120));
  await store.addOnce(makeRecord('2026-11-23', 100));
  const reopened = new MemoryRecordStore(JSON.parse(JSON.stringify(await store.all())));
  assert.deepEqual(ranking(await reopened.all(), 'career').map(r => r.date), ['2026-11-23', '2025-12-01']);
});
