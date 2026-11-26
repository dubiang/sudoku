import test from 'node:test';
import assert from 'node:assert/strict';
import { setupUpdatePrompt } from '../js/update.js';

function fixtures(controller = {}) {
  const registration = new EventTarget();
  registration.waiting = null;
  registration.installing = null;
  const serviceWorker = new EventTarget();
  serviceWorker.controller = controller;
  const notice = { hidden: true };
  const button = new EventTarget();
  button.disabled = false;
  button.textContent = '立即更新';
  return { registration, serviceWorker, notice, button };
}

test('update banner stays hidden until an actual replacement worker is installed', () => {
  const parts = fixtures();
  setupUpdatePrompt({ ...parts, save() {}, reload() {} });
  assert.equal(parts.notice.hidden, true);
  parts.registration.installing = new EventTarget();
  parts.registration.installing.state = 'installing';
  parts.registration.dispatchEvent(new Event('updatefound'));
  assert.equal(parts.notice.hidden, true);
  parts.registration.installing.state = 'installed';
  parts.registration.installing.dispatchEvent(new Event('statechange'));
  assert.equal(parts.notice.hidden, false);
});

test('click saves progress and reloads only after the new worker controls the page', () => {
  const parts = fixtures();
  const events = [], messages = [];
  parts.registration.waiting = { postMessage(message) { messages.push(message); events.push('message'); } };
  setupUpdatePrompt({ ...parts, save() { events.push('save'); }, reload() { events.push('reload'); }, schedule() {} });
  assert.equal(parts.notice.hidden, false);
  parts.button.dispatchEvent(new Event('click'));
  assert.deepEqual(events, ['save', 'message']);
  assert.deepEqual(messages, [{ type: 'SKIP_WAITING' }]);
  parts.serviceWorker.dispatchEvent(new Event('controllerchange'));
  assert.deepEqual(events, ['save', 'message', 'reload']);
});

test('first install and offline reopen do not show a false update banner', () => {
  const parts = fixtures(null);
  parts.registration.waiting = { postMessage() {} };
  setupUpdatePrompt({ ...parts, save() {}, reload() {} });
  assert.equal(parts.notice.hidden, true);
  parts.button.dispatchEvent(new Event('click'));
  assert.equal(parts.button.disabled, false);
});

test('an already activated replacement still offers a safe reload', () => {
  const parts = fixtures();
  const events = [];
  setupUpdatePrompt({ ...parts, save() { events.push('save'); }, reload() { events.push('reload'); } });
  parts.serviceWorker.dispatchEvent(new Event('controllerchange'));
  assert.equal(parts.notice.hidden, false);
  parts.button.dispatchEvent(new Event('click'));
  assert.deepEqual(events, ['save', 'reload']);
});
