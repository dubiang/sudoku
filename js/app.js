import { dailyPuzzle, elapsedMs, formatDuration, localDateKey, verifyDaily } from './daily.js';
import { IndexedDbRecordStore, RECORD_SCHEMA_VERSION, completionNotice, ranking } from './records.js';

const $ = id => document.getElementById(id);
const names = { easy: '简单', normal: '普通', hard: '困难', expert: '专家' };
const storageKey = 'sudoku-free-v2';
const dailyStorageKey = 'sudoku-daily-v3';
const legacyFreeKey = 'mama-sudoku-v1';
const legacyDailyKey = 'mama-sudoku-daily-v2';
const records = new IndexedDbRecordStore();
const boardEl = $('board'), statusEl = $('status');
let state = null, selected = -1, history = [], errors = new Set(), busy = false, worker = null, requestId = 0;
let freeState = null, freeHistory = [], dailyHistory = {}, mode = 'free', view = 'game', dailyProgress = loadDailyProgress(), recording = false;
let rankScope = 'month', rankPeriod = localDateKey().slice(0, 7);
let dialogAction = null;

function save() {
  if (!state) return;
  try {
    if (mode === 'daily') {
      dailyProgress[state.date] = state;
      localStorage.setItem(dailyStorageKey, JSON.stringify(dailyProgress));
    } else localStorage.setItem(storageKey, JSON.stringify(state));
  } catch { status('无法保存进度，请检查 Safari 储存空间。'); }
}
function loadDailyProgress() {
  try {
    const saved = JSON.parse(localStorage.getItem(dailyStorageKey) || localStorage.getItem(legacyDailyKey));
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) return saved;
    // Older daily saves, if present, are copied rather than removed.
    for (const key of ['mama-sudoku-daily-v1', 'mama-sudoku-daily']) {
      const old = JSON.parse(localStorage.getItem(key));
      if (old && /^\d{4}-\d{2}-\d{2}$/.test(old.date) && Array.isArray(old.values) && old.values.length === 81) return { [old.date]: old };
      if (old && typeof old === 'object' && !Array.isArray(old)) return old;
    }
  } catch { /* A damaged old save cannot affect free play. */ }
  return {};
}
function restore() {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey) || localStorage.getItem(legacyFreeKey));
    if (!data || !names[data.difficulty] || !Array.isArray(data.puzzle) || !Array.isArray(data.solution) || !Array.isArray(data.values) || !Array.isArray(data.notes)) return false;
    if ([data.puzzle, data.solution, data.values, data.notes].some(a => a.length !== 81)) return false;
    if (!data.puzzle.every((n, i) => Number.isInteger(n) && n >= 0 && n <= 9 && (!n || n === data.solution[i]))) return false;
    if (!data.values.every((n, i) => Number.isInteger(n) && n >= 0 && n <= 9 && (!data.puzzle[i] || n === data.puzzle[i]))) return false;
    if (!data.notes.every(n => Number.isInteger(n) && n >= 0 && n <= 511)) return false;
    state = { ...data, hints: Array.isArray(data.hints) && data.hints.length === 81 ? data.hints : Array(81).fill(false), elapsed: Number.isFinite(data.elapsed) ? Math.max(0, data.elapsed) : 0, lastTick: Date.now() };
    freeState = state;
    $('difficulty').value = state.difficulty;
    save();
    return true;
  } catch { return false; }
}
function status(message) { statusEl.textContent = message; }
function pushUndo() {
  history.push({ values: state.values.slice(), notes: state.notes.slice(), hints: state.hints.slice(), completed: state.completed });
  if (history.length > 100) history.shift();
}
function mutate(action) { pushUndo(); action(); errors.clear(); save(); render(); if (mode === 'daily') finishDaily(); }
function selectedMutable() { return state && selected >= 0 && !state.puzzle[selected] && !state.completed; }
function selectedEditable() { return selectedMutable() && !state.values[selected]; }

function renderBoard() {
  boardEl.replaceChildren();
  if (!state) return;
  const fragment = document.createDocumentFragment();
  for (let i = 0; i < 81; i++) {
    const r = Math.floor(i / 9), c = i % 9, value = state.values[i];
    const cell = document.createElement('button');
    cell.type = 'button'; cell.className = 'cell'; cell.dataset.index = String(i);
    cell.setAttribute('role', 'gridcell');
    cell.setAttribute('aria-label', `第 ${r + 1} 行第 ${c + 1} 列，${value ? `${value}${state.puzzle[i] ? '，题目数字' : '，已填写'}` : `空格${state.notes[i] ? '，候选数字 ' + Array.from({length: 9}, (_, k) => k + 1).filter(n => state.notes[i] & (1 << (n - 1))).join('、') : ''}`}`);
    if (c === 2 || c === 5) cell.classList.add('box-right');
    if (r === 2 || r === 5) cell.classList.add('box-bottom');
    if (state.puzzle[i]) cell.classList.add('given');
    if (state.hints[i]) cell.classList.add('hinted');
    if (selected === i) cell.classList.add('selected');
    else if (selected >= 0 && (r === Math.floor(selected / 9) || c === selected % 9 || (Math.floor(r / 3) === Math.floor(selected / 27) && Math.floor(c / 3) === Math.floor((selected % 9) / 3)))) cell.classList.add('related');
    if (selected >= 0 && value && value === state.values[selected] && selected !== i) cell.classList.add('same-number');
    if (errors.has(i)) cell.classList.add('error');
    if (value) cell.textContent = String(value);
    else if (state.notes[i]) {
      const notes = document.createElement('span'); notes.className = 'cell-notes';
      for (let n = 1; n <= 9; n++) {
        const spot = document.createElement('span'); spot.textContent = state.notes[i] & (1 << (n - 1)) ? String(n) : '';
        notes.append(spot);
      }
      cell.append(notes);
    }
    fragment.append(cell);
  }
  boardEl.append(fragment);
}
function renderKeys() {
  const top = $('candidateKeys'), bottom = $('availableKeys'); top.replaceChildren(); bottom.replaceChildren();
  const active = selectedEditable(), mask = active ? state.notes[selected] : 0;
  for (let n = 1; n <= 9; n++) {
    const bit = 1 << (n - 1);
    for (const [row, show, action] of [[top, active && !!(mask & bit), 'confirm'], [bottom, !state?.completed && (selected < 0 || active) && !(mask & bit), 'candidate']]) {
      const key = document.createElement('button'); key.type = 'button'; key.className = 'number-key'; key.dataset.number = String(n); key.dataset.action = action;
      key.textContent = show ? String(n) : '';
      key.disabled = !show || !active;
      key.setAttribute('aria-label', show ? (action === 'confirm' ? `正式填入 ${n}` : `加入候选 ${n}`) : `${n} 空位`);
      row.append(key);
    }
  }
}
function render() {
  $('homeLinks').hidden = mode !== 'free' || view !== 'game';
  $('dailyBanner').hidden = mode !== 'daily' || view !== 'game';
  document.querySelector('.game').hidden = view !== 'game';
  $('leaderboardPage').hidden = view !== 'ranking';
  $('difficultyWrap').hidden = mode === 'daily';
  $('newGame').hidden = mode === 'daily';
  if (mode === 'daily' && state) $('dailyDate').textContent = state.date;
  renderBoard(); renderKeys();
  $('undoButton').disabled = !state || state.completed || !history.length;
  $('eraseButton').disabled = !selectedMutable() || (!state.values[selected] && !state.notes[selected]);
  $('hintButton').disabled = !state || state.completed || recording || state.values.every(Boolean);
  $('checkButton').disabled = !state || state.completed || recording;
  $('newGame').disabled = busy;
  updateTimer();
}
function updateTimer() {
  if (!state) return;
  if (mode === 'daily') { $('timer').textContent = formatDuration(elapsedMs(state) / 1000); return; }
  const total = Math.floor(state.elapsed / 1000), m = Math.floor(total / 60), s = total % 60;
  $('timer').textContent = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
function showDialog(title, body, confirm = '知道了', action = null, cancel = false) {
  $('dialogTitle').textContent = title; $('dialogBody').innerHTML = body;
  $('dialogConfirm').textContent = confirm; $('dialogCancel').hidden = !cancel;
  dialogAction = action;
  $('dialog').showModal();
}
function saveDailyState(challenge) {
  dailyProgress[challenge.date] = challenge;
  try { localStorage.setItem(dailyStorageKey, JSON.stringify(dailyProgress)); }
  catch { status('每日挑战进度无法保存，请检查 Safari 储存空间。'); }
}
async function updateDailySummary() {
  const date = localDateKey(), progress = dailyProgress[date];
  try {
    const record = await records.get(date);
    $('dailySummary').textContent = record ? `今日已完成 · ${formatDuration(record.durationSeconds)}${record.usedHint ? ' · 辅助完成' : ''}`
      : progress?.startedAt ? `进行中 · ${formatDuration(elapsedMs(progress) / 1000)}` : '今日普通难度 · 尚未开始';
  } catch { $('dailySummary').textContent = progress?.startedAt ? '今日挑战进行中 · 成绩存储不可用' : '今日普通难度 · 成绩存储不可用'; }
}
async function enterDaily() {
  if (mode === 'free') { freeState = state; freeHistory = history; }
  if (worker) { worker.terminate(); worker = null; ++requestId; busy = false; }
  const date = localDateKey(), game = dailyPuzzle(date);
  if (!verifyDaily(game)) { status('今日题目校验失败，请稍后重试。'); return; }
  const saved = dailyProgress[date];
  const hadCompletedTiming = Number.isFinite(saved?.startedAt) && Number.isFinite(saved?.completedAt);
  const samePuzzle = saved && (saved.challengeId === game.challengeId || Array.isArray(saved.puzzle) && saved.puzzle.join('') === game.puzzle.join(''));
  const validSave = samePuzzle && Array.isArray(saved.values) && saved.values.length === 81
    && Array.isArray(saved.notes) && saved.notes.length === 81 && Array.isArray(saved.hints) && saved.hints.length === 81;
  state = validSave ? { ...saved, puzzle: game.puzzle, solution: game.solution, difficulty: game.difficulty, date, challengeId: game.challengeId,
    usedHint: !!saved.usedHint || saved.hints.some(Boolean) }
    : { ...game, values: game.puzzle.slice(), notes: Array(81).fill(0), hints: Array(81).fill(false), startedAt: Date.now(), completedAt: null, usedHint: false, completed: false };
  if (!state.startedAt) state.startedAt = Date.now() - (Number.isFinite(state.elapsed) ? Math.max(0, state.elapsed) : 0);
  mode = 'daily'; view = 'game'; history = dailyHistory[date] || []; selected = -1; errors.clear();
  try {
    const previous = await records.get(date);
    if (previous) { state.completed = true; state.completedAt = previous.completedAt; state.values = state.solution.slice(); state.usedHint = previous.usedHint; history = []; delete state.recordPending; }
    else {
      if (state.completed && hadCompletedTiming && !state.recordPending && state.values.every((n, i) => n === state.solution[i])) {
        state.recordPending = makeDailyRecord(state);
      }
      if (state.recordPending) await commitDailyRecord(state, false);
    }
  } catch { /* Progress stays playable; saving a result will report the error. */ }
  saveDailyState(state); render();
  status(state.completed ? '今日挑战已完成，可以查看成绩。' : '每日一站开始，计时已启动。');
  updateDailySummary();
}
function backToFree() {
  if (mode === 'daily') { dailyHistory[state.date] = history; saveDailyState(state); }
  state = freeState; history = freeHistory; mode = 'free'; view = 'game'; selected = -1; errors.clear();
  if (state) state.lastTick = Date.now();
  render(); status(state?.completed ? '自由模式题目已完成。' : '已返回自由模式。'); updateDailySummary();
  if (!state) generate('easy');
}
function makeDailyRecord(challenge) {
  return {
    schemaVersion: RECORD_SCHEMA_VERSION, date: challenge.date, challengeId: challenge.challengeId,
    difficulty: challenge.difficulty, startedAt: challenge.startedAt, completedAt: challenge.completedAt,
    durationSeconds: Math.floor(elapsedMs(challenge) / 1000), usedHint: !!challenge.usedHint,
    official: !challenge.usedHint,
  };
}
async function recoverPendingRecords() {
  for (const challenge of Object.values(dailyProgress)) {
    if (challenge?.recordPending) await commitDailyRecord(challenge, false);
  }
  updateDailySummary();
}
async function commitDailyRecord(challenge, announce = true) {
  const record = challenge.recordPending;
  if (!record) return;
  try {
    const result = await records.addOnce(record);
    delete challenge.recordPending; saveDailyState(challenge);
    if (announce && mode === 'daily' && state === challenge) {
      const shown = result.record, notice = completionNotice(result);
      const time = formatDuration(shown.durationSeconds);
      let body = `<p>本次用时 ${time}。</p><p>${notice.message}</p>`;
      if (notice.breaks.length) body += `<ul>${notice.breaks.map(item => `<li>${item.label}：${formatDuration(item.previous)} → ${formatDuration(item.current)}</li>`).join('')}</ul>`;
      showDialog('恭喜完成', body, '关闭');
      $('dialog').classList.toggle('record-celebration', notice.celebration);
      status('今日挑战已完成，成绩已保存。');
    }
    updateDailySummary();
  } catch {
    if (announce && mode === 'daily') status('挑战已完成，但成绩暂未写入。重新打开每日一站会重试保存。');
  }
}
function finishDaily() {
  if (mode !== 'daily' || !state || state.completed || recording || state.values.some((n, i) => n !== state.solution[i])) return;
  recording = true;
  const challenge = state, now = Date.now();
  challenge.completedAt = now; challenge.completed = true;
  challenge.recordPending = makeDailyRecord(challenge);
  saveDailyState(challenge); render();
  commitDailyRecord(challenge).finally(() => { recording = false; render(); });
}
function changePeriod(offset) {
  if (rankScope === 'month') {
    const [year, month] = rankPeriod.split('-').map(Number);
    const date = new Date(year, month - 1 + offset, 1);
    rankPeriod = localDateKey(date).slice(0, 7);
  } else rankPeriod = String(Number(rankPeriod) + offset);
  renderRanking();
}
async function renderRanking() {
  const today = localDateKey();
  if (rankScope === 'month' && rankPeriod.length !== 7) rankPeriod = today.slice(0, 7);
  if (rankScope === 'year' && rankPeriod.length !== 4) rankPeriod = today.slice(0, 4);
  $('periodControls').hidden = rankScope === 'career';
  $('periodLabel').textContent = rankScope === 'month' ? `${rankPeriod.slice(0, 4)} 年 ${Number(rankPeriod.slice(5))} 月` : `${rankPeriod} 年`;
  document.querySelectorAll('.rank-tabs button').forEach(button => button.setAttribute('aria-selected', String(button.dataset.scope === rankScope)));
  const list = $('rankingList'); list.replaceChildren();
  try {
    const results = ranking(await records.all(), rankScope, rankPeriod);
    $('rankingEmpty').hidden = results.length > 0;
    results.forEach((record, index) => {
      const item = document.createElement('li');
      const number = document.createElement('span'); number.className = `rank-number${index < 3 ? ' medal' : ''}`;
      number.textContent = index < 3 ? ['🥇', '🥈', '🥉'][index] : String(index + 1);
      const date = document.createElement('span'); date.className = 'rank-date'; date.textContent = record.date;
      const time = document.createElement('strong'); time.className = 'rank-time'; time.textContent = formatDuration(record.durationSeconds);
      item.append(number, date, time); list.append(item);
    });
  } catch { $('rankingEmpty').hidden = false; $('rankingEmpty').textContent = '暂时无法读取本地成绩，请检查 Safari 储存空间。'; }
}
function generate(difficulty) {
  if (mode !== 'free') return;
  busy = true; render(); status(`正在生成${names[difficulty]}题目…`);
  if (worker) worker.terminate();
  worker = new Worker(new URL('./generator-worker.js', import.meta.url), { type: 'module' });
  const id = ++requestId;
  const timer = setTimeout(() => { if (id === requestId) { worker.terminate(); busy = false; render(); status('生成用时过长，请再试一次。'); } }, 12000);
  worker.onmessage = event => {
    if (event.data.id !== id) return;
    clearTimeout(timer); worker.terminate(); worker = null; busy = false;
    if (event.data.error) { render(); status(`生成失败：${event.data.error}。请再试一次。`); return; }
    const { puzzle, solution } = event.data.game;
    state = { difficulty, puzzle, solution, values: puzzle.slice(), notes: Array(81).fill(0), hints: Array(81).fill(false), elapsed: 0, lastTick: Date.now(), completed: false };
    freeState = state;
    selected = -1; history = []; errors.clear(); $('difficulty').value = difficulty;
    save(); render(); status(`${names[difficulty]}题目已准备好，点一个空格开始。`);
  };
  worker.onerror = () => { clearTimeout(timer); worker?.terminate(); worker = null; busy = false; render(); status('生成失败，请再试一次。'); };
  worker.postMessage({ id, difficulty });
}

boardEl.addEventListener('click', event => {
  const cell = event.target.closest('.cell'); if (!cell || !state) return;
  selected = Number(cell.dataset.index); render();
});
document.querySelector('.number-panel').addEventListener('click', event => {
  const key = event.target.closest('.number-key'); if (!key || !selectedEditable()) return;
  const n = Number(key.dataset.number), bit = 1 << (n - 1);
  if (key.dataset.action === 'candidate' && !(state.notes[selected] & bit)) {
    const from = key.getBoundingClientRect();
    mutate(() => { state.notes[selected] |= bit; });
    const to = $('candidateKeys').children[n - 1].getBoundingClientRect();
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const flying = document.createElement('span');
      flying.className = 'flying-number'; flying.textContent = String(n);
      flying.style.cssText = `left:${from.left}px;top:${from.top}px;width:${from.width}px;height:${from.height}px`;
      document.body.append(flying);
      flying.animate([{ transform: 'translate(0,0)', opacity: 1 }, { transform: `translate(${to.left - from.left}px,${to.top - from.top}px)`, opacity: .4 }], { duration: 220, easing: 'ease-out' }).finished.finally(() => flying.remove());
    }
    status(`${n} 已加入候选数字。`);
  } else if (key.dataset.action === 'confirm' && (state.notes[selected] & bit)) {
    mutate(() => { state.values[selected] = n; state.notes[selected] = 0; state.hints[selected] = false; });
    status(`已填入 ${n}。`);
  }
});
$('undoButton').addEventListener('click', () => {
  if (!history.length || !state || state.completed) return;
  Object.assign(state, history.pop()); errors.clear(); save(); render(); status('已撤销上一步。');
});
$('eraseButton').addEventListener('click', () => {
  if (!selectedMutable()) return;
  mutate(() => { state.values[selected] = 0; state.notes[selected] = 0; state.hints[selected] = false; });
  status('已清除这个格子。');
});
$('hintButton').addEventListener('click', () => {
  if (!state || state.completed) return;
  const i = selectedEditable() && !state.values[selected] ? selected : state.values.findIndex(n => !n);
  if (i < 0) return;
  selected = i;
  if (mode === 'daily') state.usedHint = true;
  mutate(() => { state.values[i] = state.solution[i]; state.notes[i] = 0; state.hints[i] = true; });
  status('已提示一个答案，可以撤销。');
});
$('checkButton').addEventListener('click', () => {
  if (!state) return;
  errors = new Set(state.values.flatMap((n, i) => n && n !== state.solution[i] ? [i] : []));
  render();
  if (errors.size) { status(`有 ${errors.size} 个数字不正确，已标出对应格子。`); return; }
  if (state.values.some(n => !n)) { status('目前填写正确，继续加油！'); return; }
  if (mode === 'daily') { finishDaily(); return; }
  state.completed = true; save(); render(); status('恭喜，全部正确！');
  showDialog('恭喜完成！', `<p>这道${names[state.difficulty]}数独全部正确。用时 ${$('timer').textContent}。</p>`, '再来一局', () => generate(state.difficulty), true);
});
$('newGame').addEventListener('click', () => {
  const difficulty = $('difficulty').value;
  if (!state || state.completed) { generate(difficulty); return; }
  showDialog('开始新游戏？', '<p>当前进度会被新题目替换。</p>', '开始新游戏', () => generate(difficulty), true);
});
$('difficulty').addEventListener('change', () => status(`已选择${names[$('difficulty').value]}，点“新游戏”开始。`));
$('dailyEntry').addEventListener('click', enterDaily);
$('backFromDaily').addEventListener('click', backToFree);
$('leaderboardEntry').addEventListener('click', () => { view = 'ranking'; render(); renderRanking(); });
$('backFromRanking').addEventListener('click', () => { view = 'game'; render(); });
document.querySelectorAll('.rank-tabs button').forEach(button => button.addEventListener('click', () => {
  rankScope = button.dataset.scope;
  rankPeriod = rankScope === 'month' ? localDateKey().slice(0, 7) : localDateKey().slice(0, 4);
  renderRanking();
}));
$('previousPeriod').addEventListener('click', () => changePeriod(-1));
$('nextPeriod').addEventListener('click', () => changePeriod(1));
$('helpButton').addEventListener('click', () => showDialog('怎么玩', '<p>先点棋盘中的空格，再点下排数字，把它加入候选；点上排数字，就会正式填入。候选数字不会算作答案。</p><p>“清除”可清空格子，“撤销”可返回上一步。“提示”只填写一个格子。</p><p>每日一站按设备本地日期生成固定普通难度题目，开始后持续计时。使用提示的成绩会保存，但不进入正式排行榜。手机本地时间可被修改，因此排行榜仅供个人娱乐。</p><p>在 iPhone Safari 中，点分享按钮，再选“添加到主屏幕”。首次打开并加载完成后，即可离线使用。</p>'));
$('dialogConfirm').addEventListener('click', () => { $('dialog').close(); const action = dialogAction; dialogAction = null; action?.(); });
$('dialogCancel').addEventListener('click', () => { $('dialog').close(); dialogAction = null; });
$('dialog').addEventListener('click', event => { if (event.target === $('dialog')) $('dialog').close(); });
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') $('dialog').close();
  if (!selectedEditable() || $('dialog').open) return;
  if (/^[1-9]$/.test(event.key)) {
    const n = Number(event.key), bit = 1 << (n - 1);
    mutate(() => { if (state.notes[selected] & bit) { state.values[selected] = n; state.notes[selected] = 0; } else state.notes[selected] |= bit; });
  } else if (event.key === 'Backspace' || event.key === 'Delete') $('eraseButton').click();
});
setInterval(() => {
  if (!state || state.completed) return;
  if (mode === 'daily') { updateTimer(); return; }
  const now = Date.now(); state.elapsed += Math.max(0, Math.min(now - state.lastTick, 2000)); state.lastTick = now;
  updateTimer(); if (Math.floor(state.elapsed / 1000) % 10 === 0) save();
}, 1000);
setInterval(() => { if (mode === 'free') updateDailySummary(); }, 10000);
document.addEventListener('visibilitychange', () => { if (!state) return; if (mode === 'free') state.lastTick = Date.now(); save(); updateTimer(); });
if (restore()) { render(); status(state.completed ? '这道题已经完成。点“新游戏”再来一局。' : '已恢复上次的游戏。'); }
else generate('easy');
updateDailySummary();
recoverPendingRecords();
if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
