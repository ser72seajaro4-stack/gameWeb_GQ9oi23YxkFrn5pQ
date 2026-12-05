// 集中中の時間管理・離脱判定（10秒）・画面を消さない・長押し中断
import { get, save } from './storage.js';

export const LEAVE_LIMIT_MS = 10000;
export const HOLD_MS = 3000;

// テスト用：?speed=60 で時間を60倍速にする（公開時の通常利用では使わない）
const SPEED = Math.max(1, Number(new URLSearchParams(location.search).get('speed')) || 1);

let cb = null;
let tickTimer = null;
let wakeLock = null;
let running = false;

export function wakeLockSupported() { return 'wakeLock' in navigator; }

async function lockScreen() {
  if (!wakeLockSupported()) return;
  try {
    wakeLock = await navigator.wakeLock.request('screen');
    wakeLock.addEventListener('release', () => { wakeLock = null; });
  } catch { wakeLock = null; }
}
function unlockScreen() { try { wakeLock && wakeLock.release(); } catch {} wakeLock = null; }

export function elapsedMs(active, now = Date.now()) { return (now - active.startedAt) * SPEED; }
export function progressOf(active, now = Date.now()) { return Math.min(1, elapsedMs(active, now) / (active.minutes * 60000)); }

// アプリを閉じた・再読み込みした場合：前回の「集中中の記録」が残っていれば失敗
export function staleSession() {
  const a = get().active;
  return a ? a : null;
}

export function start(active, callbacks) {
  cb = callbacks;
  const d = get();
  d.active = active;
  save();
  running = true;
  lockScreen();
  tick();
}

function finish(kind) {
  if (!running) return;
  running = false;
  clearTimeout(tickTimer);
  unlockScreen();
  const a = get().active;
  get().active = null;
  save();
  if (kind === 'success') cb.onSuccess(a); else cb.onFail(a, kind);
}

export function abort() { finish('hold'); }

function tick() {
  clearTimeout(tickTimer);
  if (!running) return;
  const a = get().active;
  const p = progressOf(a);
  cb.onTick(p);
  if (p >= 1 && document.visibilityState === 'visible') { finish('success'); return; }
  tickTimer = setTimeout(tick, 250);
}

function onVisibility() {
  if (!running) return;
  const a = get().active;
  if (document.visibilityState === 'hidden') {
    a.hiddenAt = Date.now();
    save();
  } else {
    const away = a.hiddenAt ? Date.now() - a.hiddenAt : 0;
    a.hiddenAt = null;
    save();
    if (away > LEAVE_LIMIT_MS) { finish('left'); return; }
    lockScreen();
    tick();
  }
}
document.addEventListener('visibilitychange', onVisibility);
window.addEventListener('pagehide', () => {
  if (!running) return;
  const a = get().active;
  if (a && !a.hiddenAt) { a.hiddenAt = Date.now(); save(); }
});

export function isRunning() { return running; }

// 長押し：押している間、輪が少しずつ満ちる（数字は出さない）
export function setupHold(el, ring, onDone) {
  let t0 = 0, raf = 0;
  const circ = 2 * Math.PI * 34;
  ring.style.strokeDasharray = `${circ}`;
  const draw = () => {
    const k = Math.min(1, (performance.now() - t0) / HOLD_MS);
    ring.style.strokeDashoffset = `${circ * (1 - k)}`;
    if (k >= 1) { end(false); onDone(); return; }
    raf = requestAnimationFrame(draw);
  };
  const begin = e => {
    if (!running) return;
    const r = el.getBoundingClientRect();
    const wrap = ring.closest('.hold-ring');
    wrap.style.left = `${e.clientX - r.left}px`;
    wrap.style.top = `${e.clientY - r.top}px`;
    wrap.classList.add('on');
    t0 = performance.now();
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(draw);
  };
  const end = () => {
    cancelAnimationFrame(raf);
    ring.closest('.hold-ring').classList.remove('on');
    ring.style.strokeDashoffset = `${circ}`;
  };
  el.addEventListener('pointerdown', begin);
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => el.addEventListener(ev, end));
  el.addEventListener('contextmenu', e => e.preventDefault());
}
