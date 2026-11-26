export const RECORD_SCHEMA_VERSION = 2;
const DB_NAME = 'sudoku-records';
const LEGACY_DB_NAME = 'mama-sudoku-records';
const STORE = 'daily-results';

function readLegacyRecords() {
  return new Promise(resolve => {
    const request = indexedDB.open(LEGACY_DB_NAME);
    // Opening a missing database would create one; abort that upgrade.
    request.onupgradeneeded = () => request.transaction.abort();
    request.onerror = () => resolve([]);
    request.onsuccess = () => {
      const oldDb = request.result;
      if (!oldDb.objectStoreNames.contains(STORE)) { oldDb.close(); resolve([]); return; }
      const read = oldDb.transaction(STORE, 'readonly').objectStore(STORE).getAll();
      read.onsuccess = () => { const rows = read.result; oldDb.close(); resolve(rows); };
      read.onerror = () => { oldDb.close(); resolve([]); };
    };
  });
}

async function migrateLegacyRecords(db) {
  const rows = (await readLegacyRecords()).filter(validRecord);
  if (!rows.length) return;
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite'), store = tx.objectStore(STORE);
    for (const row of rows) {
      const request = store.get(row.date);
      request.onsuccess = () => { if (!request.result) store.add(row); };
    }
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export function validRecord(record) {
  return record && [1, RECORD_SCHEMA_VERSION].includes(record.schemaVersion) && /^\d{4}-\d{2}-\d{2}$/.test(record.date)
    && typeof record.challengeId === 'string' && record.challengeId.length > 0
    && record.difficulty === 'normal' && Number.isFinite(record.startedAt) && Number.isFinite(record.completedAt)
    && record.completedAt >= record.startedAt
    && Number.isInteger(record.durationSeconds) && record.durationSeconds >= 0
    && typeof record.usedHint === 'boolean' && record.official === !record.usedHint
    && (record.schemaVersion === 1 || typeof record.usedAutoExclude === 'boolean');
}

export function ranking(records, scope = 'career', period = '') {
  return records.filter(r => validRecord(r) && r.official && (
    scope === 'career' || scope === 'month' && r.date.startsWith(period) || scope === 'year' && r.date.startsWith(`${period}-`)
  )).sort((a, b) => a.durationSeconds - b.durationSeconds || a.date.localeCompare(b.date)).slice(0, 10);
}

export function recordOutcome(existing, incoming) {
  const prior = existing.filter(r => validRecord(r) && r.official);
  if (!incoming.official) return { first: false, breaks: [], rank: null };
  const scopes = [
    ['月度', prior.filter(r => r.date.slice(0, 7) === incoming.date.slice(0, 7))],
    ['年度', prior.filter(r => r.date.slice(0, 4) === incoming.date.slice(0, 4))],
    ['生涯', prior],
  ];
  const breaks = scopes.flatMap(([label, pool]) => {
    if (!pool.length) return [];
    const previous = Math.min(...pool.map(r => r.durationSeconds));
    return incoming.durationSeconds < previous ? [{ label, previous, current: incoming.durationSeconds }] : [];
  });
  const monthList = [...prior, incoming].filter(r => r.date.slice(0, 7) === incoming.date.slice(0, 7))
    .sort((a, b) => a.durationSeconds - b.durationSeconds || a.date.localeCompare(b.date));
  return { first: prior.length === 0, breaks, rank: monthList.findIndex(r => r.date === incoming.date) + 1 };
}

export function completionNotice(result) {
  if (!result.created) return { message: '今日成绩已记录，不能重复提交。', breaks: [], celebration: false };
  if (result.record.usedHint) return { message: '辅助完成已保存，不进入正式速度排行榜。', breaks: [], celebration: false };
  if (result.outcome.first) return { message: '首个挑战成绩已记录。', breaks: [], celebration: false };
  if (result.outcome.breaks.length) return { message: '刷新纪录：', breaks: result.outcome.breaks, celebration: true };
  return { message: `本月排行榜第 ${result.outcome.rank} 名。`, breaks: [], celebration: false };
}

export class IndexedDbRecordStore {
  async open() {
    if (this.db) return this.db;
    if (this.opening) return this.opening;
    this.opening = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, RECORD_SCHEMA_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'date' });
      };
      request.onsuccess = async () => {
        this.db = request.result;
        this.db.onversionchange = () => this.db.close();
        try { await migrateLegacyRecords(this.db); } catch { /* Old data remains untouched for a later retry. */ }
        resolve(this.db);
      };
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('成绩数据库被其他页面占用'));
    }).catch(error => { this.opening = null; throw error; });
    return this.opening;
  }

  async all() {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const request = tx.objectStore(STORE).getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async get(date) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const request = db.transaction(STORE, 'readonly').objectStore(STORE).get(date);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error);
    });
  }

  async addOnce(record) {
    if (!validRecord(record)) throw new Error('成绩数据无效');
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      const store = tx.objectStore(STORE);
      let result;
      const request = store.getAll();
      request.onsuccess = () => {
        const existing = request.result;
        const duplicate = existing.find(r => r.date === record.date);
        if (duplicate) { result = { created: false, record: duplicate, outcome: null }; return; }
        const outcome = recordOutcome(existing, record);
        store.add(record);
        result = { created: true, record, outcome };
      };
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('成绩保存中断'));
    });
  }
}

// Test double with the same one-record-per-date contract.
export class MemoryRecordStore {
  constructor(initial = []) { this.records = new Map(initial.map(r => [r.date, r])); }
  async all() { return [...this.records.values()]; }
  async get(date) { return this.records.get(date) || null; }
  async addOnce(record) {
    if (!validRecord(record)) throw new Error('成绩数据无效');
    const previous = this.records.get(record.date);
    if (previous) return { created: false, record: previous, outcome: null };
    const outcome = recordOutcome([...this.records.values()], record);
    this.records.set(record.date, record);
    return { created: true, record, outcome };
  }
}
