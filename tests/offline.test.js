import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const root = new URL('../', import.meta.url);
const origin = 'https://example.test';
const base = `${origin}/sudoku/`;

test('service worker precaches the update code and serves it with network unavailable', async () => {
  const handlers = new Map(), stored = new Map(), deleted = [];
  let skipWaiting = 0, claimed = 0;
  const cache = {
    async addAll(paths) {
      for (const request of paths) {
        const path = request.path;
        assert.equal(request.cache, 'reload');
        const diskPath = path === './' ? 'index.html' : path.slice(2);
        assert.equal(existsSync(new URL(diskPath, root)), true, `${path} must exist`);
        stored.set(new URL(path, base).href, { path, body: readFileSync(new URL(diskPath, root)) });
      }
    },
  };
  const caches = {
    async open() { return cache; },
    async keys() { return ['sudoku-v10', 'unrelated-cache']; },
    async delete(key) { deleted.push(key); return true; },
    async match(request) { return stored.get(request.url); },
  };
  const self = {
    location: { origin }, clients: { claim: async () => { claimed++; } }, skipWaiting: async () => { skipWaiting++; },
    addEventListener(name, handler) { handlers.set(name, handler); },
  };
  runInNewContext(readFileSync(new URL('../sw.js', import.meta.url), 'utf8'), {
    self, caches, URL, Request: class { constructor(path, options) { this.path = path; this.cache = options.cache; } },
    fetch: async () => { throw new Error('network unavailable'); },
  });
  let installation;
  handlers.get('install')({ waitUntil(promise) { installation = promise; } });
  await installation;
  assert.equal(skipWaiting, 1); // One-time bridge for already installed old pages.
  assert.ok(stored.has(`${base}js/candidate-controls.js`));
  assert.ok(stored.has(`${base}js/update.js`));
  assert.ok(stored.has(`${base}js/app.js`));
  assert.ok(stored.has(`${base}styles.css`));
  let activation;
  handlers.get('activate')({ waitUntil(promise) { activation = promise; } });
  await activation;
  assert.deepEqual(deleted, ['sudoku-v10']);
  assert.equal(claimed, 1);
  let served;
  handlers.get('fetch')({ request: { method: 'GET', url: `${base}js/candidate-controls.js` }, respondWith(promise) { served = promise; } });
  const response = await served;
  assert.match(response.body.toString(), /pruneConflictingNotes/);
});

test('fresh installation waits for activation and later update responds to button message', async () => {
  const handlers = new Map();
  let skipWaiting = 0;
  const self = {
    location: { origin }, clients: { claim: async () => {} }, skipWaiting: async () => { skipWaiting++; },
    addEventListener(name, handler) { handlers.set(name, handler); },
  };
  const caches = { async keys() { return []; }, async open() { return { async addAll() {} }; } };
  runInNewContext(readFileSync(new URL('../sw.js', import.meta.url), 'utf8'), { self, caches, URL, Request: class {}, fetch: async () => {} });
  let installation;
  handlers.get('install')({ waitUntil(promise) { installation = promise; } });
  await installation;
  assert.equal(skipWaiting, 0);
  handlers.get('message')({ data: { type: 'SKIP_WAITING' } });
  assert.equal(skipWaiting, 1);
});
