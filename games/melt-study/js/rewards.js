// 連続記録・カレンダーのスタンプ・称号
import { get, save } from './storage.js';

// 1日の区切りは午前4時
export const DAY_START_HOUR = 4;

export function dayKey(ts) {
  const d = new Date(ts - DAY_START_HOUR * 3600 * 1000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function prevKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  const dt = new Date(y, m - 1, d - 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

// 氷8個の長さの範囲（分）。8個目の [5, 10] がいちばん小さい氷
// 記録の range（何番目か）が変わらないよう、新しい氷は末尾に足す。並び順は製氷皿に置くときにランダムになる
export const ICE_RANGES = [[10, 15], [15, 25], [25, 60], [60, 90], [90, 120], [120, 150], [150, 180], [5, 10]];

export const TITLES = [
  { id: 'streak3', group: '連続記録', name: '三日氷', cond: '3日連続', test: s => s.best >= 3 },
  { id: 'streak7', group: '連続記録', name: '一週の氷室', cond: '7日連続', test: s => s.best >= 7 },
  { id: 'streak14', group: '連続記録', name: '二週の霜柱', cond: '14日連続', test: s => s.best >= 14 },
  { id: 'streak30', group: '連続記録', name: '永久凍土', cond: '30日連続', test: s => s.best >= 30 },
  { id: 'streak60', group: '連続記録', name: '根雪', cond: '60日連続', test: s => s.best >= 60 },
  { id: 'streak100', group: '連続記録', name: '万年雪', cond: '100日連続', test: s => s.best >= 100 },
  { id: 'streak365', group: '連続記録', name: '氷河期', cond: '365日連続', test: s => s.best >= 365 },
  { id: 'total1', group: '累計時間', name: 'ひとかけら', cond: '累計1時間', test: s => s.total >= 60 },
  { id: 'total5', group: '累計時間', name: 'ロックアイス', cond: '累計5時間', test: s => s.total >= 300 },
  { id: 'total10', group: '累計時間', name: '小さな氷山', cond: '累計10時間', test: s => s.total >= 600 },
  { id: 'total25', group: '累計時間', name: '流氷', cond: '累計25時間', test: s => s.total >= 1500 },
  { id: 'total50', group: '累計時間', name: '氷河', cond: '累計50時間', test: s => s.total >= 3000 },
  { id: 'total100', group: '累計時間', name: '南極大陸', cond: '累計100時間', test: s => s.total >= 6000 },
  { id: 'total200', group: '累計時間', name: '氷の惑星', cond: '累計200時間', test: s => s.total >= 12000 },
  { id: 'count1', group: '成功回数', name: 'はじめての一杯', cond: '1回', test: s => s.count >= 1 },
  { id: 'count10', group: '成功回数', name: '製氷皿いっぱい', cond: '10回', test: s => s.count >= 10 },
  { id: 'count25', group: '成功回数', name: 'アイスペール', cond: '25回', test: s => s.count >= 25 },
  { id: 'count50', group: '成功回数', name: '製氷職人', cond: '50回', test: s => s.count >= 50 },
  { id: 'count100', group: '成功回数', name: '氷の匠', cond: '100回', test: s => s.count >= 100 },
  { id: 'biggest', group: '特別', name: '大氷塊', cond: 'いちばん大きい氷を/溶かしきる', test: s => s.ranges.has(6) },
  { id: 'allkinds', group: '特別', name: '全種制覇', cond: '8種類の大きさを/すべて/溶かしきる', test: s => s.ranges.size >= 8 }
];

function stats() {
  const d = get();
  const ok = d.history.filter(h => h.result === 'success');
  return {
    best: d.streak.best,
    total: ok.reduce((a, h) => a + h.minutes, 0),
    count: ok.length,
    ranges: new Set(ok.map(h => h.range).filter(r => typeof r === 'number'))
  };
}

// 成功が1回もない日が挟まったら連続記録を0にする（起動時・ホーム表示時に呼ぶ）
export function refreshStreak(now = Date.now()) {
  const d = get();
  const today = dayKey(now);
  const last = d.streak.lastSuccessDate;
  if (d.streak.current > 0 && last && last !== today && last !== prevKey(today)) {
    d.streak.current = 0;
    save();
  }
  return d.streak;
}

export function recordSuccess(session) {
  const d = get();
  const key = dayKey(session.startedAt);
  d.history.push({ date: key, minutes: session.minutes, result: 'success', range: session.range, startedAt: session.startedAt });
  const s = d.streak;
  if (s.current === 0 || !s.lastSuccessDate) s.current = 1;
  else if (s.lastSuccessDate === key) { /* 同じ日はそのまま */ }
  else if (s.lastSuccessDate === prevKey(key)) s.current += 1;
  else s.current = 1;
  s.lastSuccessDate = key;
  s.best = Math.max(s.best, s.current);
  const st = stats();
  const newTitles = TITLES.filter(t => !d.titles.includes(t.id) && t.test(st));
  newTitles.forEach(t => d.titles.push(t.id));
  save();
  return { day: key, level: stampLevel(key), newTitles, streak: s.current };
}

export function recordFail(session) {
  const d = get();
  const before = d.streak.current;
  d.history.push({ date: dayKey(session.startedAt), minutes: session.minutes, result: 'fail', range: session.range, startedAt: session.startedAt });
  d.streak.current = 0;
  save();
  return { before };
}

// その日の合計（成功のみ）でスタンプが3段階：60分未満=1、60〜180分=2、180分以上=3。失敗だけの日は -1
export function stampLevel(key) {
  const rows = get().history.filter(h => h.date === key);
  const total = rows.filter(h => h.result === 'success').reduce((a, h) => a + h.minutes, 0);
  if (total > 0) return total >= 180 ? 3 : total >= 60 ? 2 : 1;
  return rows.some(h => h.result === 'fail') ? -1 : 0;
}

export function todayKey() { return dayKey(Date.now()); }
