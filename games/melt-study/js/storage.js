// 記録の保存・書き出し・読み込み（localStorage キー: meltstudy）
const KEY = 'meltstudy';
export const VERSION = 1;

function blank() {
  return {
    version: VERSION,
    settings: { bgmOn: true, bgmTrack: 'musicbox', seOn: true },
    tutorialSeen: false,
    active: null,
    history: [],
    streak: { current: 0, best: 0, lastSuccessDate: null },
    titles: []
  };
}

let data = null;

function safeGet() {
  try { return localStorage.getItem(KEY); } catch { return null; }
}
function safeSet(v) {
  try { localStorage.setItem(KEY, v); return true; } catch { return false; }
}

export function isValid(d) {
  return d && typeof d === 'object' && d.version === VERSION &&
    d.settings && typeof d.settings === 'object' &&
    Array.isArray(d.history) && d.streak && typeof d.streak === 'object' &&
    Array.isArray(d.titles) &&
    d.history.every(h => h && typeof h.date === 'string' && typeof h.minutes === 'number' && (h.result === 'success' || h.result === 'fail'));
}

export function load() {
  const raw = safeGet();
  let d = null;
  if (raw) { try { d = JSON.parse(raw); } catch { d = null; } }
  data = isValid(d) ? Object.assign(blank(), d, { settings: Object.assign(blank().settings, d.settings) }) : blank();
  return data;
}

export function get() { return data || load(); }

export function save() { safeSet(JSON.stringify(get())); }

export function exportFile() {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  const copy = Object.assign({}, get(), { active: null });
  const blob = new Blob([JSON.stringify(copy, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `meltstudy-記録-${ymd}.json`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

// 読み込み前のチェックだけ行い、問題なければ中身を返す
export async function readImport(file) {
  const text = await file.text();
  let d;
  try { d = JSON.parse(text); } catch { return { ok: false, reason: ['ファイルが', '読み取れませんでした。'] }; }
  if (!isValid(d)) return { ok: false, reason: ['MELT STUDY の', '記録ファイルではないか、', '形が違います。'] };
  return { ok: true, data: d };
}

export function applyImport(d) {
  data = Object.assign(blank(), d, { active: null, settings: Object.assign(blank().settings, d.settings) });
  save();
}
