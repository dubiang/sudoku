import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const root = new URL('../', import.meta.url);
const origin = 'https://example.test';
const base = `${origin}/sudoku/`;

test('service worker precaches new controls and serves them with network unavailable', async () => {
  const handlers = new Map(), stored = new Map();
  const cache = {
    async addAll(paths) {
      for (const path of paths) {
        const diskPath = path === './' ? 'index.html' : path.slice(2);
        assert.equal(existsSync(new URL(diskPath, root)), true, `${path} must exist`);
        stored.set(new URL(path, base).href, { path, body: readFileSync(new URL(diskPath, root)) });
      }
    },
  };
  const caches = {
    async open() { return cache; },
    async keys() { return ['sudoku-v10']; },
    async delete() { return true; },
    async match(request) { return stored.get(request.url); },
  };
  const self = {
    location: { origin }, clients: { claim: async () => {} }, skipWaiting: async () => {},
    addEventListener(name, handler) { handlers.set(name, handler); },
  };
  runInNewContext(readFileSync(new URL('../sw.js', import.meta.url), 'utf8'), {
    self, caches, URL, fetch: async () => { throw new Error('network unavailable'); },
  });
  let installation;
  handlers.get('install')({ waitUntil(promise) { installation = promise; } });
  await installation;
  assert.ok(stored.has(`${base}js/candidate-controls.js`));
  assert.ok(stored.has(`${base}js/app.js`));
  assert.ok(stored.has(`${base}styles.css`));
  let served;
  handlers.get('fetch')({ request: { method: 'GET', url: `${base}js/candidate-controls.js` }, respondWith(promise) { served = promise; } });
  const response = await served;
  assert.match(response.body.toString(), /pruneConflictingNotes/);
});
