// Keeps the current game running until the user chooses to reload.
export function setupUpdatePrompt({ registration, serviceWorker, notice, button, save, reload, schedule = setTimeout }) {
  const hadController = !!serviceWorker.controller;
  let refreshRequested = false;
  let ready = false;

  function showReady() {
    if (!hadController || refreshRequested) return;
    ready = true;
    notice.hidden = false;
  }

  if (registration.waiting) showReady();
  registration.addEventListener('updatefound', () => {
    const installing = registration.installing;
    if (!installing) return;
    installing.addEventListener('statechange', () => {
      if (installing.state === 'installed' && serviceWorker.controller) showReady();
    });
  });
  serviceWorker.addEventListener('controllerchange', () => {
    if (refreshRequested) reload();
    else if (hadController) showReady();
  });
  button.addEventListener('click', () => {
    if (!ready || refreshRequested) return;
    save();
    refreshRequested = true;
    button.disabled = true;
    button.textContent = '正在更新…';
    const waiting = registration.waiting;
    if (waiting) {
      waiting.postMessage({ type: 'SKIP_WAITING' });
      schedule(() => {
        if (refreshRequested) {
          refreshRequested = false;
          button.disabled = false;
          button.textContent = '立即更新';
        }
      }, 10000);
    } else reload(); // Another tab may already have activated the new worker.
  });
  return { showReady };
}
