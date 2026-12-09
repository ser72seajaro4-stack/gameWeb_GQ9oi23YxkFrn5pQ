/* ベジリンク script.js  © 2026 ibuki_Sunsea */
'use strict';
const $ = s => document.querySelector(s);
const DPR = Math.min(2, window.devicePixelRatio || 1);
const KEY = 'vegelink_save_v1';
const fmt = n => Math.round(n).toLocaleString();
// 所持Ve：上限 999,999,999,999,999（これ以上はJavaScriptで数字がずれる）。10万以上は K・M・B・T（小数2けた、切り捨て）で表示
// 所持Veは かならず 0 以上。増やす・減らすは addVe / spendVe を通す
const VE_MAX = 999999999999999, clampVe = v => { v = Math.floor(Number(v)); return !(v > 0) ? 0 : Math.min(VE_MAX, v); };
const addVe = n => { save.ve = clampVe(save.ve + n); }, spendVe = n => { if (!(n >= 0) || save.ve < n) return false; save.ve = clampVe(save.ve - n); return true; };
const fmtVe = n => { n = clampVe(n); if (n < 100000) return n.toLocaleString(); const u = [[1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'K']].find(x => n >= x[0]); return (Math.floor(n / u[0] * 100) / 100).toFixed(2) + u[1]; };
const rnd = n => Math.floor(Math.random() * n);
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ========== データ ========== */
const REG = Object.fromEntries(VEGE_REGIONS.map(r => [r.id, r]));
const V = Object.fromEntries(VEGE_DATA.map(v => [v.id, v]));
const isRel = v => REG[v.region].released;
const REL = () => VEGE_DATA.filter(isRel);
const RAR = ['N', 'R', 'SR', 'SSR', 'UR'];
const RI = {
  N: { w: 50, base: 60, need: 10, pw: 1 }, R: { w: 30, base: 75, need: 12, pw: 1.15 }, SR: { w: 15, base: 90, need: 14, pw: 1.3 },
  SSR: { w: 4, base: 110, need: 16, pw: 1.5 }, UR: { w: 1, base: 130, need: 18, pw: 1.75 }
};
const SEASON = { spring: '春', summer: '夏', autumn: '秋', winter: '冬', all: '通年' };
const seasonText = v => v.season.map(s => SEASON[s]).join('・');
const nowSeason = () => { const m = new Date().getMonth() + 1; return m >= 3 && m <= 5 ? 'spring' : m <= 8 && m >= 6 ? 'summer' : m >= 9 && m <= 11 ? 'autumn' : 'winter'; };
const NUT = [
  { k: 'vc', name: 'ビタミンC', unit: 'mg', col: '#f6b21a' },
  { k: 'car', name: 'カロテン', unit: 'μg', col: '#ff8c42' },
  { k: 'fib', name: '食物繊維', unit: 'g', col: '#8a6a3a' },
  { k: 'k', name: 'カリウム', unit: 'mg', col: '#6a8fd6' },
  { k: 'fe', name: '鉄', unit: 'mg', col: '#c0504a' },
  { k: 'ca', name: 'カルシウム', unit: 'mg', col: '#8fb0c0' },
];
/* バーの基準：全175種の上位5%点（ハーブなど飛びぬけた値でほかのバーが短くなりすぎないように。超えた分は100%で止める） */
const NUTMAX = {}; NUT.forEach(n => { const a = VEGE_DATA.filter(v => v.nut).map(v => v.nut[n.k]).sort((x, y) => x - y); NUTMAX[n.k] = Math.max(1, a[Math.floor((a.length - 1) * .95)] || 1); });
const isVC = v => v.nut && v.nut.vc >= 30;
const isCar = v => v.nut && v.nut.car >= 1500;

/* ========== セーブ ========== */
const DEF = { ve: 2000, level: 1, exp: 0, my: null, inv: {}, best: 0, totalCleared: 0, mTier: 1, mDone: [0, 0, 0, 0, 0, 0, 0, 0, 0], quizTier: 0,
  plays: 0, bgm: true, se: true, name: '', scores: [], newsSeen: 0, newsRead: [], qSeen: [], wh: {}, comment: '' }; // wh＝倉庫のアイテム（2026-12-09）
let mem = null;
// 旧データ（owned＝SL1〜6）を新しい形（inv＝{sl:0〜10, stock:在庫}）に。旧SLの分は在庫に戻す
function migrate(s) { if (s.owned && !s.inv) { s.inv = {}; for (const k in s.owned) s.inv[k] = { sl: 0, stock: Math.max(0, s.owned[k] - 1) }; } delete s.owned; }
function load() { try { const s = JSON.parse(localStorage.getItem(KEY)); if (s) { migrate(s); return Object.assign(JSON.parse(JSON.stringify(DEF)), s); } } catch (e) { } return mem || JSON.parse(JSON.stringify(DEF)); }
let save = load(); save.ve = clampVe(save.ve); // 前のバージョンでマイナスや上限超えになったセーブも直す
function persist() { mem = save; try { localStorage.setItem(KEY, JSON.stringify(save)); } catch (e) { } }
const expNeed = l => 40 + l * 20;
const skillPower = id => RI[V[id].rarity].pw;
/* プレイでもらえるVe（2026-12-09 変更）
   プレイ中：つないで消す＝コンボ数（1＋(コンボ−1)）／ボム＝10／スキル「金」＝100＋レア度の分（N10・R15・SR20・SSR40・UR50）＋10×SL
   終わったとき：プレイ中のVe＋スコア÷10,000（かごで1.5倍、自己ベスト更新で＋300）。オンラインはサーバーが同じ式で計算（1回で手に入るVeに上限なし） */
const GOLD_RAR = { N: 10, R: 15, SR: 20, SSR: 40, UR: 50 }, VE_PER_SCORE = 10000;
/* 持っている野菜：行がある＝手元に1体（図鑑登録）。stock＝被った在庫。SL0〜10（得点の倍率は ownMul） */
const inv = id => save.inv[id];
const owns = id => !!save.inv[id];
const slOf = id => (save.inv[id] || {}).sl || 0;
const stockOf = id => (save.inv[id] || {}).stock || 0;
// 消したときの得点の倍率：持っていない野菜 ×1.0 ≪ 持っている野菜（×1.5＋レア度＋SL×0.1）＜ マイ野菜（さらに＋0.3）
const RAR_BONUS = { N: 0, R: .1, SR: .2, SSR: .3, UR: .5 }, MY_BONUS = .3;
const ownMul = (id, sl) => owns(id) || sl !== undefined ? 1.5 + RAR_BONUS[V[id].rarity] + .1 * (sl !== undefined ? sl : slOf(id)) : 1;
const scoreMul = id => ownMul(id) + (owns(id) && id === save.my ? MY_BONUS : 0);
const SL_MAX = 10;
function giveLocal(id, n = 1) { if (owns(id)) { inv(id).stock = Math.min(9999, inv(id).stock + n); return false; } save.inv[id] = { sl: 0, stock: n - 1 }; return true; }

/* ========== オンライン（Supabase）==========
 * ハブの config.js の設定で Supabase につなぐ。匿名ログインでプレイヤーを作り、Veコイン・在庫・SL・ガチャ・直売所・フレンド・ランキングはサーバーで処理。
 * つながらないときはオフラインモード（端末だけで遊べる。オフラインのデータはサーバーへ送らない） */
const NET = { on: false, sb: null, play: null, code: '', pcode: '', title: null, titles: [], mail: 0, mailVe: 0, friendReq: 0, msg: '接続中…', ready: null };
const cfgOK = () => { const c = window.PORTAL_CONFIG || {}; return !!(c.supabaseUrl && c.supabaseAnonKey && !c.supabaseUrl.includes('YOUR-') && !c.supabaseAnonKey.includes('YOUR_')); };
const loadJS = src => new Promise((res, rej) => { const sc = document.createElement('script'); sc.src = src; sc.onload = res; sc.onerror = rej; document.head.appendChild(sc); });
async function rpc(fn, args = {}) { const { data, error } = await NET.sb.rpc(fn, args); if (error) throw error; return data; }
function applyState(st) {
  if (!st) return;
  Object.assign(save, { ve: clampVe(st.ve), level: st.level, exp: st.exp, my: st.my, best: st.best, inv: st.inv || {}, wh: st.items || {} }); if (st.name) save.name = st.name;
  if (st.comment !== undefined) save.comment = st.comment || '';
  Object.assign(NET, { code: st.code, pcode: st.pcode || '', title: st.title || null, titles: st.titles || [], mail: st.mail, mailVe: st.mailVe, friendReq: st.friendReq }); persist(); badges();
}
async function netInit() {
  if (!cfgOK()) { NET.msg = 'オフライン（サーバー未設定）'; return; }
  try {
    if (!window.supabase) await loadJS('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2/dist/umd/supabase.js');
    const c = window.PORTAL_CONFIG;
    NET.sb = window.supabase.createClient(c.supabaseUrl, c.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'vegelink_auth' } });
    const { data } = await NET.sb.auth.getSession();
    if (!data.session) { const r = await NET.sb.auth.signInAnonymously(); if (r.error) throw r.error; }
    const st = await rpc('vl_login'); NET.on = true; NET.msg = 'オンライン'; applyState(st);
  } catch (e) { console.warn('vegelink online', e); NET.on = false; NET.msg = 'オフライン（サーバーにつながりません）'; }
  if (cur !== 'sGame' && cur !== 'sTitle' && RENDER[cur]) { if (cur === 'sHome' && !save.my) show('sStarter'); else RENDER[cur](); }
}
let toastT = 0;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2400); }
function badges() { const b = $('#dotFriend'), m = $('#mbNum'); if (b) b.classList.toggle('hidden', !(NET.friendReq > 0)); if (m) { m.textContent = NET.mail > 99 ? '99+' : NET.mail || ''; m.classList.toggle('hidden', !(NET.mail > 0)); } }
const ERRMSG = { gift_not_found: 'そのギフトコードは見つかりません', gift_expired: 'そのギフトコードは期限が切れています', gift_used: 'そのギフトコードはもう使いました', gift_sold_out: 'そのギフトコードは受け取れる人数に達しました', bad_comment: 'ひとことは30文字までです', ve: 'Veコインが足りません', sold: '売り切れました', self: '自分の出品は買えません', not_friend: 'フレンドの出品だけ買えます', full: '上限に達しています', their_full: '相手のフレンドがいっぱいです',
  not_found: '見つかりません', already: 'もうフレンドです', pending: '申請中です', price: '値段は1〜99,999Veです', count: '1〜5個えらんでください', no_stock: '在庫がありません（最後の1体は使えません）', max: 'SLは最大です', empty: '出る野菜がありません', rejected: '記録できませんでした' };
const errMsg = r => { if (r && r.reason && ERRMSG[r.reason]) return ERRMSG[r.reason]; const m = String((r && (r.message || r.details)) || ''); const k = m && Object.keys(ERRMSG).find(k => k.length > 3 && m.includes(k)); return k ? ERRMSG[k] : '通信エラー。もう一度ためしてください'; };
// 報酬（ミッション・クイズ）。オンラインはサーバーで足す
async function gainReward(kind, n, localAmt) {
  if (NET.on) { try { const r = await rpc('vl_reward', { p_kind: kind, p_n: n }); applyState(r.state); return r.amount; } catch (e) { return 0; } }
  addVe(localAmt); persist(); return localAmt;
}

/* ========== サウンド（効果音とBGMをプログラムで作る） ========== */
const AU = { ctx: null, se: null, bgm: null, noise: null };
// 音量（2026-12-09 夜）：設定のスライダー。0〜1（0〜100%）。BGMは元の大きさ .55 にかける
const volOf = k => { const v = +save[k]; return isFinite(v) ? Math.max(0, Math.min(1, v)) : 1; };
function applyVol() { if (!AU.ctx) return; const t = AU.ctx.currentTime; AU.se.gain.setTargetAtTime(volOf('seVol'), t, .03); AU.bgm.gain.setTargetAtTime(.55 * volOf('bgmVol'), t, .03); }
function ac() {
  if (!AU.ctx) {
    try {
      AU.ctx = new (window.AudioContext || window.webkitAudioContext)();
      AU.se = AU.ctx.createGain(); AU.se.gain.value = volOf('seVol'); AU.se.connect(AU.ctx.destination);
      AU.bgm = AU.ctx.createGain(); AU.bgm.gain.value = .55 * volOf('bgmVol'); AU.bgm.connect(AU.ctx.destination);
      const b = AU.ctx.createBuffer(1, AU.ctx.sampleRate * .2, AU.ctx.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; AU.noise = b;
    } catch (e) { AU.ctx = null; }
  }
  if (AU.ctx && AU.ctx.state === 'suspended') AU.ctx.resume();
  return AU.ctx;
}
function se(f = 600, d = .07, type = 'sine', v = .07) {
  if (!save.se) return; const c = ac(); if (!c) return;
  try {
    const o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(v, c.currentTime); g.gain.exponentialRampToValueAtTime(.0001, c.currentTime + d);
    o.connect(g); g.connect(AU.se); o.start(); o.stop(c.currentTime + d + .02);
  } catch (e) { }
}
const mf = n => 440 * Math.pow(2, (n - 69) / 12);
const NN = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
function P(str) { // "E4:1 G4:.5 -:1" → [[midi,beats],...]
  return str.trim().split(/\s+/).map(t => { const [n, b] = t.split(':'); if (n === '-') return [null, +b];
    const m = n.match(/^([A-G])(#?)(\d)$/); return [12 * (+m[3] + 1) + NN[m[1]] + (m[2] ? 1 : 0), +b]; });
}
const SONGS = {
  home: { bpm: 96, v: [
    { w: 'triangle', g: .07, n: P('E4:1 G4:.5 A4:.5 G4:1 E4:1 D4:1 E4:.5 D4:.5 C4:2 E4:1 G4:.5 A4:.5 C5:1 A4:1 G4:3 -:1 A4:1 C5:.5 A4:.5 G4:1 E4:1 F4:1 E4:.5 D4:.5 C4:1 D4:1 E4:1 G4:1 D4:1 E4:.5 D4:.5 C4:3 -:1') },
    { w: 'sine', g: .09, n: P('C3:2 G2:2 G2:2 G2:2 F2:2 F2:2 G2:2 G2:2 F2:2 F2:2 C3:2 C3:2 G2:2 G2:2 C3:2 C3:2') },
  ] },
  game: { bpm: 132, drums: true, v: [
    { w: 'square', g: .035, n: P('C5:.5 G4:.5 E4:.5 G4:.5 A4:.5 G4:.5 E4:1 F4:.5 A4:.5 C5:.5 A4:.5 G4:2 E4:.5 G4:.5 C5:.5 E5:.5 D5:.5 C5:.5 A4:1 G4:.5 A4:.5 B4:.5 D5:.5 C5:2') },
    { w: 'triangle', g: .1, n: P('C3:.5 C4:.5 C3:.5 C4:.5 F2:.5 F3:.5 F2:.5 F3:.5 A2:.5 A3:.5 A2:.5 A3:.5 G2:.5 G3:.5 G2:.5 G3:.5') },
  ] },
  // クイズ：考えごとの曲。はずむ短い音（st＝音の長さの割合）でドラムなし
  quiz: { bpm: 112, v: [
    { w: 'sine', g: .09, st: .45, n: P('E5:.5 C5:.5 G4:.5 C5:.5 D5:.5 B4:.5 G4:1 C5:.5 E5:.5 G5:.5 E5:.5 D5:2 E5:.5 C5:.5 G4:.5 C5:.5 F5:.5 E5:.5 D5:.5 C5:.5 B4:.5 G4:.5 A4:.5 B4:.5 C5:2') },
    { w: 'triangle', g: .09, st: .6, n: P('C3:.5 -:.5 G2:.5 -:.5 C3:.5 -:.5 G2:.5 -:.5 F2:.5 -:.5 C3:.5 -:.5 G2:.5 -:.5 D3:.5 -:.5 C3:.5 -:.5 G2:.5 -:.5 F2:.5 -:.5 A2:.5 -:.5 G2:.5 -:.5 G2:.5 -:.5 C3:1 -:1') },
  ] },
  fever: { bpm: 168, drums: true, tr: 2, v: [
    { w: 'square', g: .035, n: P('C5:.5 G4:.5 E4:.5 G4:.5 A4:.5 G4:.5 E4:1 F4:.5 A4:.5 C5:.5 A4:.5 G4:2 E4:.5 G4:.5 C5:.5 E5:.5 D5:.5 C5:.5 A4:1 G4:.5 A4:.5 B4:.5 D5:.5 C5:2') },
    { w: 'triangle', g: .1, n: P('C3:.5 C4:.5 C3:.5 C4:.5 F2:.5 F3:.5 F2:.5 F3:.5 A2:.5 A3:.5 A2:.5 A3:.5 G2:.5 G3:.5 G2:.5 G3:.5') },
  ] },
  gachalist: { bpm: 120, v: [
    { w: 'sine', g: 0.09, st: 0.55, n: P('C5:.5 F5:.5 A5:.5 F5:.5 G5:1 E5:1 F5:.5 G5:.5 A5:.5 C6:.5 A5:2 G5:.5 A5:.5 G5:.5 F5:.5 E5:1 C5:1 D5:.5 E5:.5 F5:.5 G5:.5 E5:2 C5:.5 F5:.5 A5:.5 F5:.5 G5:1 E5:1 F5:.5 G5:.5 A5:.5 C6:.5 D6:2 C6:.5 A5:.5 G5:.5 E5:.5 F5:1 A5:1 G5:.5 E5:.5 C5:.5 E5:.5 F5:2') },
    { w: 'triangle', g: 0.1, st: 0.6, n: P('F2:1 C3:1 F2:1 C3:1 F2:1 C3:1 F2:1 C3:1 C3:1 G3:1 C3:1 G3:1 C3:1 G3:1 C3:1 G3:1 F2:1 C3:1 F2:1 C3:1 A#2:1 F3:1 A#2:1 F3:1 C3:1 G3:1 C3:1 G3:1 F2:1 C3:1 F2:1 C3:1') },
    { w: 'triangle', g: 0.035, st: 0.35, n: P('-:.5 A4:.5 -:.5 A4:.5 -:.5 A4:.5 -:.5 A4:.5 -:.5 A4:.5 -:.5 A4:.5 -:.5 A4:.5 -:.5 A4:.5 -:.5 G4:.5 -:.5 G4:.5 -:.5 G4:.5 -:.5 G4:.5 -:.5 G4:.5 -:.5 G4:.5 -:.5 G4:.5 -:.5 G4:.5 -:.5 A4:.5 -:.5 A4:.5 -:.5 A4:.5 -:.5 A4:.5 -:.5 F4:.5 -:.5 F4:.5 -:.5 F4:.5 -:.5 F4:.5 -:.5 G4:.5 -:.5 G4:.5 -:.5 G4:.5 -:.5 G4:.5 -:.5 A4:.5 -:.5 A4:.5 -:.5 A4:.5 -:.5 A4:.5') },
  ] },
  gacha: { bpm: 150, drums: true, v: [
    { w: 'square', g: 0.03, st: 0.55, n: P('A4:.25 C5:.25 E5:.25 A5:.25 A4:.25 C5:.25 E5:.25 A5:.25 A4:.25 C5:.25 E5:.25 A5:.25 A4:.25 C5:.25 E5:.25 A5:.25 F4:.25 A4:.25 C5:.25 F5:.25 F4:.25 A4:.25 C5:.25 F5:.25 F4:.25 A4:.25 C5:.25 F5:.25 F4:.25 A4:.25 C5:.25 F5:.25 G4:.25 B4:.25 D5:.25 G5:.25 G4:.25 B4:.25 D5:.25 G5:.25 G4:.25 B4:.25 D5:.25 G5:.25 G4:.25 B4:.25 D5:.25 G5:.25 E4:.25 G#4:.25 B4:.25 E5:.25 E4:.25 G#4:.25 B4:.25 E5:.25 E4:.25 G#4:.25 B4:.25 E5:.25 E4:.25 G#4:.25 B4:.25 E5:.25') },
    { w: 'triangle', g: 0.11, st: 0.7, n: P('A2:.5 A2:.5 A2:.5 A2:.5 A2:.5 A2:.5 A2:.5 A2:.5 F2:.5 F2:.5 F2:.5 F2:.5 F2:.5 F2:.5 F2:.5 F2:.5 G2:.5 G2:.5 G2:.5 G2:.5 G2:.5 G2:.5 G2:.5 G2:.5 E2:.5 E2:.5 E2:.5 E2:.5 E2:.5 E2:.5 E2:.5 E2:.5') },
    { w: 'sine', g: 0.05, n: P('E5:4 F5:4 G5:4 G#5:4') },
  ] },
};
const BG = { want: null, name: null, timer: null, voices: [], dt: 0, drumT: 0 };
function bgm(name) {
  BG.want = name;
  if (!save.bgm) { stopBgm(); return; }
  if (BG.name === name) return;
  const c = ac(); if (!c) return;
  stopBgm(); BG.name = name;
  const s = SONGS[name], sec = 60 / s.bpm, t0 = c.currentTime + .08;
  BG.voices = s.v.map(v => ({ ...v, i: 0, t: t0 })); BG.drumT = t0; BG.drumI = 0; BG.sec = sec; BG.tr = s.tr || 0; BG.drums = s.drums;
  BG.timer = setInterval(tickBgm, 50); tickBgm();
}
// BGMは曲ごとの出口（BG.out）を通す。止めるときは出口ごと切るので、先に予約した音も残らず「ぴたり」と止まる
function bgmOut() { const c = AU.ctx; if (!BG.out) { BG.out = c.createGain(); BG.out.connect(AU.bgm); } return BG.out; }
function stopBgm() {
  clearInterval(BG.timer); BG.timer = null; BG.name = null;
  const c = AU.ctx; if (c && BG.out) { const o = BG.out, t = c.currentTime; try { o.gain.cancelScheduledValues(t); o.gain.setValueAtTime(o.gain.value, t); o.gain.linearRampToValueAtTime(0, t + .015); } catch (e) { } setTimeout(() => { try { o.disconnect(); } catch (e) { } }, 100); }
  BG.out = null;
}
function tickBgm() {
  const c = AU.ctx; if (!c) return; const ahead = c.currentTime + .25;
  for (const v of BG.voices) {
    while (v.t < ahead) {
      const [n, b] = v.n[v.i]; const d = b * BG.sec;
      if (n !== null) note(mf(n + BG.tr), v.t, d * (v.st || .9), v.w, v.g);
      v.t += d; v.i = (v.i + 1) % v.n.length;
    }
  }
  if (BG.drums) while (BG.drumT < ahead) {
    hat(BG.drumT, .025); if (BG.drumI % 2 === 0) kick(BG.drumT); BG.drumI++;
    BG.drumT += BG.sec / 2;
  }
}
function note(f, t, d, w, g) {
  const c = AU.ctx, o = c.createOscillator(), e = c.createGain(); o.type = w; o.frequency.value = f;
  e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(g, t + .012); e.gain.setValueAtTime(g * .75, t + Math.max(.02, d - .05)); e.gain.linearRampToValueAtTime(0, t + d);
  o.connect(e); e.connect(bgmOut()); o.start(t); o.stop(t + d + .02);
}
function hat(t, g) { const c = AU.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), e = c.createGain(); s.buffer = AU.noise; f.type = 'highpass'; f.frequency.value = 7000;
  e.gain.setValueAtTime(g, t); e.gain.exponentialRampToValueAtTime(.0001, t + .05); s.connect(f); f.connect(e); e.connect(bgmOut()); s.start(t); s.stop(t + .06); }
function kick(t) { const c = AU.ctx, o = c.createOscillator(), e = c.createGain(); o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(45, t + .12);
  e.gain.setValueAtTime(.14, t); e.gain.exponentialRampToValueAtTime(.0001, t + .15); o.connect(e); e.connect(bgmOut()); o.start(t); o.stop(t + .16); }
function jingle() { if (!save.bgm) return; const c = ac(); if (!c) return; stopBgm(); const t = c.currentTime + .05;
  [[72, 0], [76, .12], [79, .24], [84, .36]].forEach(([n, d]) => note(mf(n), t + d, .3, 'triangle', .09)); note(mf(88), t + .5, .6, 'triangle', .09); }

/* ========== 野菜キャラの描画（まるいゆるキャラ） ========== */
function shade(hex, k) { // k<0 暗く k>0 明るく
  const n = parseInt(hex.slice(1), 16); let r = n >> 16, g = n >> 8 & 255, b = n & 255;
  const f = x => Math.max(0, Math.min(255, Math.round(k < 0 ? x * (1 + k) : x + (255 - x) * k)));
  return '#' + [f(r), f(g), f(b)].map(x => x.toString(16).padStart(2, '0')).join('');
}
// 2色をまぜる（t＝bの割合）。どちらも #rrggbb
const mix = (a, b, t) => { const p = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)); const A = p(a), B = p(b); return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join(''); };
const lum = hex => { const n = parseInt(hex.slice(1), 16); return ((n >> 16) * .3 + (n >> 8 & 255) * .59 + (n & 255) * .11) / 255; };
const SHAPES = {
  round: { hw: .95, top: -.9, bot: .98, face: .08, p: g => g.ellipse(0, .04, 1, .94, 0, 0, 7) },
  small: { hw: .72, top: -.62, bot: .9, face: .2, p: g => g.ellipse(0, .15, .78, .76, 0, 0, 7) },
  wide: { hw: 1, top: -.66, bot: .94, face: .16, p: g => g.ellipse(0, .14, 1.08, .8, 0, 0, 7) },
  tall: { hw: .74, top: -1, bot: 1.04, face: .1, p: g => g.ellipse(0, .02, .8, 1.02, 0, 0, 7) },
  slice: { hw: .95, top: -.86, bot: .92, face: .05, p: g => g.ellipse(0, .03, 1, .9, 0, 0, 7) },
  long: { hw: .55, top: -1.02, bot: 1.02, face: -.05, p: g => cap(g, .6, 1.02) },
  stick: { hw: .38, top: -1.08, bot: 1.08, face: -.12, p: g => cap(g, .42, 1.08) },
  cone: { hw: .9, top: -.75, bot: 1.12, face: -.18, p: g => path(g, 'M-.95,-.5Q0,-1.05,.95,-.5Q.85,.45,0,1.12Q-.85,.45,-.95,-.5Z') },
  conup: { hw: .9, top: -1.1, bot: .78, face: .25, p: g => path(g, 'M0,-1.12Q.85,-.45,.95,.5Q0,1.05,-.95,.5Q-.85,-.45,0,-1.12Z') },
  taper: { hw: .55, top: -.92, bot: 1.15, face: -.15, p: g => path(g, 'M-.55,-.88Q0,-1,.55,-.88Q.5,.3,0,1.15Q-.5,.3,-.55,-.88Z') },
  knob: { hw: .95, top: -.7, bot: .8, face: .12, p: g => { g.ellipse(-.4, .15, .62, .55, -.4, 0, 7); g.moveTo(.98, .05); g.ellipse(.4, .05, .58, .5, .3, 0, 7); g.moveTo(.32, -.38); g.ellipse(-.05, -.38, .37, .36, 0, 0, 7); g.moveTo(.9, -.45); g.ellipse(.62, -.45, .28, .26, 0, 0, 7); } },
  flower: { hw: .5, top: -1.05, bot: 1.05, face: 0, p: g => { for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; g.moveTo(Math.cos(a) * .55 + Math.cos(a) * .45, Math.sin(a) * .55 + Math.sin(a) * .45); g.ellipse(Math.cos(a) * .58, Math.sin(a) * .58, .46, .15, a, 0, 7); } g.moveTo(.55, 0); g.arc(0, 0, .55, 0, 7); } },
  paddle: { hw: .78, top: -1.08, bot: 1.08, face: .05, p: g => g.ellipse(0, 0, .82, 1.08, 0, 0, 7) },
  turnip: { hw: .9, top: -.85, bot: 1.05, face: 0, p: g => path(g, 'M0,-.85Q.95,-.85,.95,0Q.9,.7,0,1.05Q-.9,.7,-.95,0Q-.95,-.85,0,-.85Z') },
  berry: { hw: .82, top: -.8, bot: 1.05, face: -.05, p: g => path(g, 'M0,1.05Q-.95,.35,-.9,-.35Q-.8,-.85,0,-.78Q.8,-.85,.9,-.35Q.95,.35,0,1.05Z') },
  coil: { hw: .6, top: -.96, bot: 1.05, face: -.28, p: g => { g.arc(0, -.3, .66, 0, 7); g.moveTo(.16, .2); g.lineTo(.16, 1.0); g.arc(0, 1.0, .16, 0, Math.PI); g.lineTo(-.16, .2); g.closePath(); } },
  mushroom: { hw: .34, top: -1.0, bot: 1.0, face: .48, under: 'stem', p: g => path(g, 'M-1.02,-.02Q-1.02,-1,0,-1.02Q1.02,-1,1.02,-.02Q.5,.12,0,.1Q-.5,.12,-1.02,-.02Z') },
  cluster: { hw: .45, top: -.95, bot: 1.0, face: .45, under: 'stems', p: null },
  ruffle: { hw: .8, top: -.8, bot: .9, face: .2, p: g => { for (const [x, y, rx, ry, r] of [[-.55, -.3, .5, .32, -.5], [.55, -.3, .5, .32, .5], [0, -.55, .55, .32, 0], [-.6, .3, .45, .3, -.3], [.6, .3, .45, .3, .3], [0, .2, .72, .62, 0]]) { g.moveTo(x + rx, y); g.ellipse(x, y, rx, ry, r, 0, 7); } } },
  ear: { hw: .85, top: -.9, bot: .9, face: 0, p: g => path(g, 'M-.9,-.2Q-1,-.95,0,-.9Q.95,-.95,.95,-.1Q.9,.6,.3,.9Q-.1,.6,-.45,.85Q-.95,.6,-.9,-.2Z') },
  trumpet: { hw: .6, top: -.85, bot: 1.05, face: -.4, p: g => path(g, 'M-1,-.7Q0,-.95,1,-.7Q.62,-.2,.26,.3L.22,.98Q0,1.08,-.22,.98L-.26,.3Q-.62,-.2,-1,-.7Z') },
  bean: { hw: .9, top: -.7, bot: .72, face: .05, p: g => path(g, 'M-.95,-.05Q-1,-.72,-.25,-.72Q.15,-.5,.5,-.7Q1.05,-.68,.97,.08Q.88,.74,0,.72Q-.9,.72,-.95,-.05Z') },
  chick: { hw: .9, top: -.95, bot: .95, face: .12, p: g => path(g, 'M-.2,-.92Q.95,-.95,.95,.1Q.9,.95,0,.95Q-.95,.92,-.95,0Q-.9,-.5,-.55,-.75L-.75,-1.05Z') },
  disk: { hw: 1, top: -.6, bot: .66, face: .03, p: g => g.ellipse(0, .03, 1.06, .62, 0, 0, 7) },
  peanut: { hw: .55, top: -1.0, bot: 1.04, face: -.42, p: g => { g.ellipse(0, -.45, .56, .55, 0, 0, 7); g.moveTo(.62, .45); g.ellipse(0, .45, .62, .6, 0, 0, 7); } },
  drop: { hw: .9, top: -1.15, bot: .95, face: .22, p: g => path(g, 'M0,-1.15Q.3,-.7,.95,-.1Q1,.9,0,.95Q-1,.9,-.95,-.1Q-.3,-.7,0,-1.15Z') },
  leaf: { hw: .88, top: -1.1, bot: 1, face: .12, p: g => path(g, 'M0,-1.12Q1.08,-.7,.92,.25Q.72,.98,0,1Q-.72,.98,-.92,.25Q-1.08,-.7,0,-1.12Z') },
  arrow: { hw: .9, top: -1.15, bot: 1, face: .18, p: g => path(g, 'M0,-1.18L.5,-.42Q1.08,-.3,.82,.38Q.56,.98,0,1Q-.56,.98,-.82,.38Q-1.08,-.3,-.5,-.42Z') },
  bell: { hw: .9, top: -.82, bot: 1.02, face: .12, p: g => path(g, 'M-.9,-.55Q-.95,-.88,-.45,-.86Q0,-.68,.45,-.86Q.95,-.88,.9,-.55Q1,.6,.55,.95Q0,1.1,-.55,.95Q-1,.6,-.9,-.55Z') },
  lumpy: { hw: .95, top: -.76, bot: .8, face: .08, p: g => { g.ellipse(-.36, .06, .68, .66, -.3, 0, 7); g.moveTo(1.06, .12); g.ellipse(.36, .12, .7, .64, .25, 0, 7); g.moveTo(.6, -.16); g.ellipse(0, -.16, .6, .6, 0, 0, 7); } },
  pod: { hw: 1, top: -.55, bot: .6, face: 0, p: g => path(g, 'M-1.08,.12Q-.92,-.58,0,-.52Q.92,-.6,1.08,-.06Q.92,.58,0,.52Q-.96,.62,-1.08,.12Z') },
  spindle: { hw: 1, top: -.76, bot: .78, face: 0, p: g => path(g, 'M-1.12,0Q-.62,-.82,.1,-.76Q.92,-.7,1.12,0Q.92,.78,0,.78Q-.62,.82,-1.12,0Z') },
  stringbean: { hw: 1, top: -.45, bot: .5, face: -.02, p: g => path(g, 'M-1.15,.18Q-.55,-.52,.05,-.34Q.65,-.18,1.15,-.48Q1.22,.05,1,.18Q.55,.4,0,.34Q-.55,.28,-1.05,.58Q-1.22,.42,-1.15,.18Z') },
  cloud: { hw: .95, top: -.88, bot: .78, face: .08, p: g => { for (const [x, y, r] of [[0, -.36, .55], [-.52, -.14, .48], [.52, -.14, .48], [-.34, .26, .5], [.34, .26, .5], [0, .12, .58]]) { g.moveTo(x + r, y); g.arc(x, y, r, 0, 7); } } },
  spoon: { hw: .9, top: -.95, bot: 1, face: .38, p: g => path(g, 'M-.42,-.92Q0,-1.02,.42,-.92Q.5,-.2,.95,.3Q1,1,0,1Q-1,1,-.95,.3Q-.5,-.2,-.42,-.92Z') },
  bundle: { hw: .75, top: -1.12, bot: 1.06, face: .22, p: g => { for (const x of [-.56, -.28, 0, .28, .56]) { const h = 1.08 - Math.abs(x) * .3; g.moveTo(x + .17, -h); g.arc(x, -h + .17, .17, 0, Math.PI, true); g.lineTo(x - .17, 1.06 - .17); g.arc(x, 1.06 - .17, .17, Math.PI, 0, true); g.closePath(); } } },
  chili: { hw: .6, top: -.88, bot: 1.15, face: -.12, p: g => path(g, 'M-.58,-.84Q.55,-.98,.62,-.6Q.76,.4,.12,1.15Q-.22,.92,-.56,.3Q-.78,-.3,-.58,-.84Z') },
  pear: { hw: .9, top: -1, bot: 1, face: .32, p: g => path(g, 'M0,-1Q.56,-.96,.56,-.45Q1,-.1,.95,.45Q.8,1,0,1Q-.8,1,-.95,.45Q-1,-.1,-.56,-.45Q-.56,-.96,0,-1Z') },
  diamond: { hw: .9, top: -1.1, bot: 1, face: .22, p: g => path(g, 'M0,-1.12Q.3,-.6,1,.1Q.42,1,0,1Q-.42,1,-1,.1Q-.3,-.6,0,-1.12Z') },
};
function cap(g, w, h) { g.moveTo(w, -h + w); g.arc(0, -h + w, w, 0, Math.PI, true); g.lineTo(-w, h - w); g.arc(0, h - w, w, Math.PI, 0, true); g.closePath(); }
function path(g, d) { // 簡易SVGパス（M L Q Z のみ・単位はR）
  const t = d.match(/[MLQZ]|-?\d*\.?\d+/g); let i = 0; const n = () => +t[i++];
  while (i < t.length) { const c = t[i++]; if (c === 'M') g.moveTo(n(), n()); else if (c === 'L') g.lineTo(n(), n()); else if (c === 'Q') g.quadraticCurveTo(n(), n(), n(), n()); else if (c === 'Z') g.closePath(); }
}
function drawVeg(g, id, x, y, R) {
  const v = V[id], L = v.look, S = SHAPES[L.shape] || SHAPES.round, body = L.body, light = L.light || shade(body, .5), dark = shade(body, -.32);
  g.save(); g.translate(x, y); g.scale(R, R); g.lineCap = 'round'; g.lineJoin = 'round';
  const OUT = 'rgba(70,40,18,.55)', LW = .06; // 2026-12-09 夜：ふちを少しはっきり（シールのような見やすさ）
  const E = (ex, ey, rx, ry, rot, fill, st = true) => { g.beginPath(); g.ellipse(ex, ey, rx, ry, rot || 0, 0, 7); g.fillStyle = fill; g.fill(); if (st) { g.strokeStyle = OUT; g.lineWidth = LW; g.stroke(); } };
  // 模様の線は「彫り」：暗い線は溝（下に光の縁＋太く濃い線）、明るい線は盛り上がり（下に影）にして立体的に見せる
  let GROOVE = false;
  const deepStroke = (col, w) => {
    if (!GROOVE || typeof col !== 'string' || !col.startsWith('#')) { g.strokeStyle = col; g.lineWidth = w; g.stroke(); return; }
    const darkLine = lum(col) < lum(body);
    const sc = Math.hypot(g.getTransform().a, g.getTransform().b); // 影のずれは画面の画素で指定するので、拡大率をかける
    g.save(); g.shadowColor = darkLine ? 'rgba(255,255,255,.6)' : 'rgba(40,25,10,.4)'; g.shadowOffsetX = .03 * sc; g.shadowOffsetY = .036 * sc; g.shadowBlur = 0;
    // 溝の色は体の色を少し暗くした色（真っ黒にはしない）
    g.strokeStyle = darkLine ? mix(shade(body, -.26), col, .35) : col; g.lineWidth = w * (darkLine ? 1.5 : 1.2); g.stroke(); g.restore();
  };
  const ln = (pts, col, w) => { g.beginPath(); g.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]); deepStroke(col, w); };
  const qc = (x1, y1, cx, cy, x2, y2, col, w) => { g.beginPath(); g.moveTo(x1, y1); g.quadraticCurveTo(cx, cy, x2, y2); deepStroke(col, w); };
  const capN = L.count || 4, capR = L.capsize || .28;
  const capPos = () => Array.from({ length: capN }, (_, i) => { const t = capN === 1 ? .5 : i / (capN - 1); return [(-.62 + t * 1.24), -.55 + Math.abs(t - .5) * .5]; });
  const bodyPath = () => { g.beginPath(); if (S.p) S.p(g); else for (const [cx, cy] of capPos()) { g.moveTo(cx + capR * 1.3, cy); g.ellipse(cx, cy, capR * 1.3, capR, 0, 0, 7); } };
  const LEAF = '#4caf50', LEAF2 = '#3a9440';
  if (L.small) g.scale(.84, .84);
  if (L.slim) g.scale(.82, 1);
  if (L.bend) g.rotate(.28);
  // きのこの柄
  if (S.under === 'stem') { const w = L.fatstem ? .48 : L.tallstem ? .3 : .34, top = L.tallstem ? -.3 : -.05; g.beginPath(); g.roundRect(-w, top, w * 2, 1.02 - top, w * .8); g.fillStyle = L.stem || '#f4ead4'; g.fill(); g.strokeStyle = OUT; g.lineWidth = LW; g.stroke(); }
  if (S.under === 'stems') { for (const [cx, cy] of capPos()) { g.beginPath(); g.moveTo(cx, cy); g.quadraticCurveTo(cx * .5, .3, cx * .25, 1.0); g.strokeStyle = OUT; g.lineWidth = capR * .62 + LW; g.stroke(); g.strokeStyle = L.stem || body; g.lineWidth = capR * .62; g.stroke(); } g.beginPath(); g.roundRect(-.5, .55, 1, .48, .2); g.fillStyle = L.stem || body; g.fill(); g.strokeStyle = OUT; g.lineWidth = LW; g.stroke(); }
  // ---- うしろ ----
  switch (L.back) {
    case 'frill': for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; E(Math.cos(a) * .92, Math.sin(a) * .86 + .06, .32, .26, a, L.frillCol || (id === 'cauliflower' ? '#5fa84a' : '#6fb44a')); } break;
    case 'jagged': for (let i = 0; i < 14; i++) { const a = i / 14 * Math.PI * 2; g.beginPath(); g.moveTo(Math.cos(a - .2) * .8, Math.sin(a - .2) * .8); g.lineTo(Math.cos(a) * 1.22, Math.sin(a) * 1.18); g.lineTo(Math.cos(a + .2) * .8, Math.sin(a + .2) * .8); g.fillStyle = L.frillCol ? (i % 2 ? shade(L.frillCol, -.15) : L.frillCol) : i % 2 ? LEAF2 : '#5cbf55'; g.fill(); } break;
    case 'husk': E(-.62, .1, .3, .95, -.3, '#7cbf4a'); E(.62, .1, .3, .95, .3, '#7cbf4a'); E(0, -1.0, .06, .2, 0, '#c8a860', false); break;
    case 'lantern': g.beginPath(); path(g, 'M0,-1.2Q.9,-1,1.12,0Q1.05,.9,0,1.1Q-1.05,.9,-1.12,0Q-.9,-1,0,-1.2Z'); g.fillStyle = '#e8dcae'; g.fill(); g.strokeStyle = '#b8a870'; g.lineWidth = LW; g.stroke(); for (const xx of [-.55, 0, .55]) qc(0, -1.18, xx * 1.6, 0, 0, 1.08, '#cbb880', .035); break;
  }
  // ---- 頭の飾り ----
  g.save(); g.translate(0, S.top + .9);
  switch (L.top) {
    case 'leaves': E(-.28, -1.02, .16, .36, -.45, LEAF); E(.28, -1.02, .16, .36, .45, LEAF); E(0, -1.12, .17, .4, 0, '#5cbf60'); break;
    case 'leafred': for (const [xx, r] of [[-.3, -.45], [.3, .45], [0, 0]]) { E(xx, -1.08, .17, .4, r, '#3f8a3a'); qc(xx * .3, -.82, xx * .8, -1.05, xx * 1.1, -1.4, '#c0305a', .05); } break;
    case 'leafbig': { const c = L.shape === 'stick' ? '#4caf50' : shade(body, -.12); E(-.38, -.86, .26, .42, -.6, lum(body) > .75 ? '#7cc65a' : c); E(.38, -.86, .26, .42, .6, lum(body) > .75 ? '#7cc65a' : c); E(0, -1.02, .26, .46, 0, lum(body) > .75 ? '#8fd46a' : shade(c, .12)); break; }
    case 'leafthin': for (let i = -2; i <= 2; i++) E(i * .18, -1.0, .07, .42, i * .28, i % 2 ? LEAF2 : '#5cbf60'); break;
    case 'feather': for (let i = -3; i <= 3; i++) { const a = i * .28; qc(0, -.82, Math.sin(a) * .5, -1.2, Math.sin(a) * .85, -1.45 + Math.abs(i) * .1, i % 2 ? '#3f9a3f' : '#6cc04a', .06); } break;
    case 'sprout': for (let i = -2; i <= 2; i++) { ln([i * .12, -.8, i * .3, -1.25], '#8cc65a', .07); E(i * .3 + (i < 0 ? -.1 : .1), -1.28, .15, .1, i * .4, '#5fbf3a'); } break;
    case 'stalks': for (let i = -2; i <= 2; i++) E(i * .16, -1.0, .09, .38, i * .1, i % 2 ? '#3f9a3f' : '#5cbf55'); break;
    case 'fan': for (let i = -2; i <= 2; i++) E(i * .12, -1.12, .12, .5, i * .32, i % 2 ? '#2f6f5a' : '#3f8a70'); break;
    case 'hearts': for (const s of [-1, 1]) { g.save(); g.translate(s * .32, -1.1); g.rotate(s * .35); g.beginPath(); g.moveTo(0, .22); g.bezierCurveTo(-.4, -.05, -.22, -.38, 0, -.18); g.bezierCurveTo(.22, -.38, .4, -.05, 0, .22); g.fillStyle = '#4caf50'; g.fill(); g.strokeStyle = OUT; g.lineWidth = LW; g.stroke(); g.restore(); ln([s * .3, -.88, s * .08, -.82], '#6a9a3a', .05); } break;
    case 'tipup': g.beginPath(); path(g, 'M-.42,-.62Q0,-1.5,.42,-.62Z'); g.fillStyle = L.tip || shade(body, -.15); g.fill(); g.strokeStyle = OUT; g.lineWidth = LW; g.stroke(); break;
    case 'tendril': qc(.1, -.82, .4, -1.1, .2, -1.25, '#6cbf4a', .05); qc(.2, -1.25, -.05, -1.35, .12, -1.45, '#6cbf4a', .05); E(-.25, -1.0, .14, .22, -.5, LEAF); break;
    case 'flower': for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; E(Math.cos(a) * .12, -1.02 + Math.sin(a) * .12, .1, .1, 0, '#ffd23f', false); } E(0, -1.02, .06, .06, 0, '#f0a020', false); ln([0, -.86, 0, -.95], '#4c8f3a', .06); break;
    case 'trifoil': ln([0, -.78, 0, -1.0], '#5a9a3a', .06); for (const a of [-.9, 0, .9]) E(Math.sin(a) * .3, -1.12 - Math.cos(a) * .2, .2, .16, a, '#5cbf55'); break;
    case 'pinkflower': case 'purpleflower': case 'yellowflowers': { const c = L.top === 'pinkflower' ? '#f08ab8' : L.top === 'purpleflower' ? '#9a6ad0' : '#ffd23f'; ln([0, -.82, 0, -1.0], '#5a9a3a', .06); for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; E(Math.cos(a) * .2, -1.12 + Math.sin(a) * .14, .1, .1, 0, c, false); } E(0, -1.12, .08, .08, 0, shade(c, -.2), false); break; }
    case 'flowerwhite': for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; E(Math.cos(a) * .16, -1.08 + Math.sin(a) * .16, .13, .13, 0, '#ffffff'); } E(0, -1.08, .06, .06, 0, '#f0d060', false); break;
    case 'tstem': ln([0, -.85, 0, -1.15], '#8a7a4a', .1); ln([-.22, -1.15, .22, -1.15], '#8a7a4a', .1); break;
    case 'bud': E(0, -.95, .2, .24, 0, '#7ac04a'); E(0, -1.0, .1, .14, 0, '#b8e890', false); break;
    case 'capsule': E(0, -1.1, .3, .42, 0, '#9a7a4a'); for (let i = 0; i < 6; i++) E(((i % 2) - .5) * .24, -1.32 + i * .09, .07, .04, 0, '#6a4a2a', false); break;
    case 'serileaf': for (let i = -2; i <= 2; i++) { ln([i * .1, -.8, i * .28, -1.15], '#5a9a3a', .05); E(i * .3, -1.2, .15, .12, i * .3, '#4caf50'); } break;
    case 'fan5': ln([0, -.6, 0, -.9], '#6a8a3a', .06); for (let i = 0; i < 5; i++) { const a = -Math.PI / 2 + (i - 2) * .55; E(Math.cos(a) * .38, -.9 + Math.sin(a) * .38, .26, .1, a, '#9ad860'); } break;
    case 'cilantro': for (let i = -2; i <= 2; i++) { ln([i * .1, -.6, i * .3, -1.05], '#4a9a40', .045); for (const d of [-.08, .08]) E(i * .3 + d, -1.12, .1, .1, 0, '#4caf50'); } break;
    case 'pompom': ln([.1, -.8, .3, -1.15], '#2a8a4a', .07); E(.3, -1.25, .2, .2, 0, '#c89ae8'); break;
    case 'beanhead': E(0, -.98, .26, .2, 0, '#f6e070'); ln([0, -1.15, -.12, -1.32], '#a8d070', .05); break;
    case 'stem': ln([0, -.85, .06, -1.15], id === 'pumpkin' ? '#8a6a3a' : '#5a8a32', id === 'pumpkin' ? .2 : .14); break;
  }
  g.restore();
  // ---- 下 ----
  g.save(); g.translate(0, S.bot - .9);
  if (L.bottom === 'tail') { g.beginPath(); g.moveTo(-.2, .78); g.quadraticCurveTo(0, 1.3, .05, 1.4); g.quadraticCurveTo(.08, 1.08, .2, .78); g.fillStyle = L.bottomCol || body; g.fill(); g.strokeStyle = OUT; g.lineWidth = LW; g.stroke(); }
  if (L.bottom === 'rootpink') E(0, .92, .2, .16, 0, '#e8507a');
  if (L.bottom === 'roots') for (let i = -2; i <= 2; i++) ln([i * .08, .88, i * .16, 1.15], '#d9c7a0', .045);
  if (L.bottom === 'stalk') { g.beginPath(); g.roundRect(-.1, .7, .2, .5, .08); g.fillStyle = L.stalkCol || '#e8f4d0'; g.fill(); g.strokeStyle = OUT; g.lineWidth = LW; g.stroke(); }
  if (L.bottom === 'trunk') { g.beginPath(); g.roundRect(-.26, .55, .52, .58, .14); g.fillStyle = '#8cc46a'; g.fill(); g.strokeStyle = OUT; g.lineWidth = LW; g.stroke(); }
  if (L.bottom === 'pinkbud') { E(-.55, .72, .14, .1, -.4, '#f08aa8'); E(.62, .62, .13, .09, .4, '#f08aa8'); }
  g.restore();
  // ---- からだ ----
  if (L.backpurple) { bodyPath(); g.lineWidth = .16; g.strokeStyle = '#8a2a8a'; g.stroke(); }
  if (L.edge) { bodyPath(); g.setLineDash(L.edge === 'frilly' ? [.1, .06] : L.edge === 'lobed' ? [.22, .14] : [.08, .08]); g.lineWidth = L.edge === 'serrate' ? .14 : .22; g.strokeStyle = shade(body, -.08); g.stroke(); g.setLineDash([]); }
  // 体の色：左上の明るい色 → 本来の色 → 右下の影の3段グラデーション（色の差がはっきり出るように）
  const grd = g.createRadialGradient(-.32, -.38, .06, -.05, -.05, 1.18); grd.addColorStop(0, light); grd.addColorStop(.55, body); grd.addColorStop(1, shade(body, L.gloss ? -.34 : -.22));
  // ふちは先に太くかいてから中をぬる：重なった形（いもなど）の内側に線が出ず、外側だけきれいなふちになる（2026-12-09 夜）
  bodyPath(); g.strokeStyle = OUT; g.lineWidth = LW * 2; g.stroke(); g.fillStyle = grd; g.fill();
  // ---- もよう（体の中だけ） ----
  g.save(); bodyPath(); g.clip();
  if (L.band) { g.fillStyle = L.band; g.fillRect(-1.2, -1.3, 2.4, .95); }
  if (L.cap2) { g.fillStyle = L.cap2; g.fillRect(-1.2, -1.3, 2.4, .95); }
  if (L.tintTop) { const gr = g.createLinearGradient(0, -1.2, 0, -.1); gr.addColorStop(0, L.tintTop); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(-1.3, -1.3, 2.6, 1.2); }
  if (L.tintBottom) { const gr = g.createLinearGradient(0, 1.1, 0, .2); gr.addColorStop(0, L.tintBottom); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(-1.3, .1, 2.6, 1.2); }
  const P = L.pattern, rib = (xs, col, w) => xs.forEach(xx => qc(xx * .7, -.9, xx * 1.5, 0, xx * .7, .95, col, w));
  GROOVE = true;
  switch (P) {
    case 'veins': ln([0, .95, 0, -.8], light, .06); for (const s of [-1, 1]) { ln([0, .35, s * .5, -.05], light, .04); ln([0, -.1, s * .4, -.5], light, .04); } break;
    case 'whiteveins': { const vc = L.veinCol || '#fff'; ln([0, .9, 0, -.8], vc, .1); for (const s of [-1, 1]) { ln([0, .3, s * .7, -.1], vc, .07); ln([0, -.2, s * .55, -.6], vc, .07); } break; }
    case 'hlines': for (const yy of [-.45, -.05, .35, .7]) ln([-.3, yy, -.05, yy + .04], dark, .04); break;
    case 'vlines': for (const xx of [-.55, -.2, .2, .55]) qc(xx * .8, -1, xx * 1.15, 0, xx * .8, 1, dark, .035); break;
    case 'ribs': rib([-.6, -.25, .25, .6], dark, .06); break;
    case 'lobes': rib([-.3, .3], dark, .07); break;
    case 'ridges': for (const xx of [-.18, 0, .18]) ln([xx, -1, xx, 1], dark, .04); break;
    case 'stripes': for (const xx of [-.4, -.13, .13, .4]) ln([xx, -1, xx, 1], L.stripeCol || light, .07); break;
    case 'dots': for (let i = 0; i < 9; i++) { const a = i * 2.4, r = .25 + (i % 3) * .18; E(Math.cos(a) * r * .9, Math.sin(a) * r * 1.4, .05, .05, 0, light, false); } break;
    case 'warts': for (let i = 0; i < 18; i++) { const a = i * 2.4, r = .1 + (i % 4) * .14; E(Math.cos(a) * r, Math.sin(a) * r * 2, .07, .09, 0, light, false); } break;
    case 'bumps': for (let i = 0; i < 9; i++) { const a = i * 2.4, r = .35 + (i % 3) * .2; E(Math.cos(a) * r * .8, Math.sin(a) * r, .06, .06, 0, dark, false); } break;
    case 'spots': for (const [sx, sy] of [[-.55, -.35], [.5, -.5], [.6, .35], [-.45, .55], [.05, .68]]) E(sx, sy, .07, .045, 0, dark, false); break;
    case 'leafarcs': for (let i = 0; i < 4; i++) { g.beginPath(); g.arc(0, 1.2 - i * .1, .55 + i * .22, Math.PI * 1.2, Math.PI * 1.8); g.strokeStyle = i % 2 ? light : shade(body, -.12); g.lineWidth = .06; g.stroke(); } break;
    case 'scales': case 'petals': for (let r = 0; r < 4; r++) for (let c = -2; c <= 2; c++) { const xx = c * .32 + (r % 2) * .16, yy = -.75 + r * .45; g.beginPath(); g.arc(xx, yy, .2, 0, Math.PI); g.strokeStyle = P === 'petals' ? '#fff' : dark; g.lineWidth = .05; g.stroke(); } break;
    case 'pumpkin': rib([-.6, -.25, .25, .6], shade(body, -.35), .07); for (let i = 0; i < 16; i++) { const a = i * 2.4, r = .2 + (i % 4) * .2; E(Math.cos(a) * r, Math.sin(a) * r * .8, .05, .035, a, '#c9d6a0', false); } break;
    case 'kernels': for (let r = 0; r < 7; r++) for (let c = -2; c <= 2; c++) E(c * .26, -.85 + r * .28, .11, .12, 0, (r + c) % 2 ? light : shade(body, -.05), false); break;
    case 'spiral': for (let i = 0; i < 16; i++) { const a = i * 2.39, r = Math.sqrt(i / 16) * .85; g.beginPath(); path(g, `M${Math.cos(a) * r - .1},${Math.sin(a) * r + .1}L${Math.cos(a) * r},${Math.sin(a) * r - .14}L${Math.cos(a) * r + .1},${Math.sin(a) * r + .1}Z`); g.fillStyle = i % 2 ? light : shade(body, -.15); g.fill(); } break;
    case 'holes': for (const [hx, hy] of [[0, 0], [-.5, -.35], [.5, -.35], [-.55, .3], [.55, .3], [0, -.62], [0, .6]]) E(hx, hy, .14, .12, 0, shade(body, -.22), false); break;
    case 'rings': for (const yy of [-.55, -.2, .15, .5]) { g.beginPath(); g.ellipse(0, yy, 1, .14, 0, 0, Math.PI); g.strokeStyle = dark; g.lineWidth = .04; g.stroke(); } break;
    case 'beans': for (const xx of [-.55, 0, .55]) E(xx, -.02, .24, .22, 0, light, false); break;
    case 'bigbeans': for (const xx of [-.48, .48]) E(xx, 0, .36, .3, 0, light, false); break;
    case 'peas': for (const xx of [-.66, -.33, 0, .33, .66]) E(xx, .02, .15, .15, 0, '#c8f08a', false); break;
    case 'star': for (let i = 0; i < 5; i++) { const xx = -.4 + i * .2; ln([xx, -.9, xx * .6, 1.1], dark, .04); } break;
    case 'frost': for (let i = 0; i < 20; i++) { const a = i * 2.4, r = .15 + (i % 5) * .17; E(Math.cos(a) * r, Math.sin(a) * r * .75, .06, .04, a, 'rgba(255,255,255,.7)', false); } break;
    case 'bark': for (const yy of [-.7, -.35, 0, .35, .7]) qc(-.42, yy, 0, yy + .1, .42, yy - .05, dark, .05); break;
    case 'hairs': for (let i = 0; i < 14; i++) { const yy = -.9 + i * .13, s = i % 2 ? 1 : -1; ln([s * .3, yy, s * .5, yy + .04], dark, .025); } break;
    case 'rosette': for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(0, .05, .3 + i * .25, 0, 7); g.strokeStyle = i % 2 ? light : shade(body, -.2); g.lineWidth = .06; g.stroke(); } break;
    case 'frills': for (const yy of [-.25, .2]) for (let i = 0; i < 8; i++) { const xx = -.95 + i * .26; qc(xx, yy, xx + .13, yy - .12, xx + .26, yy, light, .04); } break;
    case 'net': for (let i = -5; i <= 5; i++) { ln([i * .25 - .6, -1, i * .25 + .6, 1], 'rgba(255,255,255,.75)', .03); ln([i * .25 + .6, -1, i * .25 - .6, 1], 'rgba(255,255,255,.75)', .03); } break;
    case 'zigzag': for (const xx of [-.7, -.35, 0, .35, .7]) { g.beginPath(); g.moveTo(xx, -1); for (let k = 0; k < 10; k++) g.lineTo(xx + (k % 2 ? .07 : -.07), -1 + (k + 1) * .21); g.strokeStyle = '#1a4a22'; g.lineWidth = .1; g.stroke(); } break;
    case 'sheath': for (let i = 0; i < 6; i++) { const yy = -.8 + i * .32; g.beginPath(); g.arc(i % 2 ? .3 : -.3, yy + .5, .75, Math.PI * 1.15, Math.PI * 1.85); g.strokeStyle = dark; g.lineWidth = .05; g.stroke(); } for (let i = 0; i < 12; i++) E(-.5 + (i % 4) * .33, -.4 + Math.floor(i / 4) * .45, .03, .03, 0, '#4a2a1a', false); break;
    case 'collars': for (const yy of [-.6, -.15, .3, .75]) ln([-.5, yy, .5, yy], '#7a5a3a', .07); break;
    case 'needles': for (let i = 0; i < 22; i++) { const a = i * 2.4, r = .2 + (i % 5) * .15, x1 = Math.cos(a) * r, y1 = Math.sin(a) * r; ln([x1, y1, x1 + Math.cos(a) * .18, y1 + Math.sin(a) * .18], light, .035); } break;
    case 'needles2': for (let i = 0; i < 9; i++) { const yy = -.9 + i * .22; ln([0, yy, -.36, yy - .14], shade(body, -.25), .07); ln([0, yy + .1, .36, yy - .04], shade(body, -.25), .07); } break;
    case 'caviar': for (let i = 0; i < 26; i++) { const a = i * 2.4, r = .12 + (i % 6) * .14; E(Math.cos(a) * r, Math.sin(a) * r, .07, .07, 0, i % 3 ? light : dark, false); } break;
    case 'cracks': for (const [x1, y1, x2, y2] of [[-.6, -.5, -.2, -.3], [.2, -.75, .5, -.4], [-.1, -.5, .2, -.2], [.55, -.2, .8, -.35], [-.8, -.25, -.5, -.1]]) ln([x1, y1, x2, y2], 'rgba(255,240,220,.8)', .05); break;
    case 'scalesB': for (let i = 0; i < 10; i++) { const a = i * 2.4, r = .25 + (i % 3) * .2; E(Math.cos(a) * r * 1.4, -.45 + Math.sin(a) * r * .5, .1, .06, 0, dark, false); } break;
    case 'quilt': for (let i = -4; i <= 4; i++) { ln([i * .22, -1, i * .22, 1], 'rgba(255,255,255,.35)', .03); ln([-1, i * .22, 1, i * .22], 'rgba(255,255,255,.35)', .03); } break;
    case 'tinyleaves': for (let i = 0; i < 18; i++) { const a = i * 2.4, r = .15 + (i % 5) * .17; E(Math.cos(a) * r, Math.sin(a) * r, .09, .06, a, i % 2 ? light : shade(body, -.15), false); } break;
    case 'lace': for (let i = 0; i < 16; i++) { const a = i * 2.4, r = .15 + (i % 5) * .17, x1 = Math.cos(a) * r, y1 = Math.sin(a) * r; ln([x1, y1, x1 + .1, y1 - .1], '#ffffff', .025); } break;
    case 'slimleaves': for (let i = 0; i < 7; i++) { const yy = -.85 + i * .28, s = i % 2 ? 1 : -1; E(s * .22, yy, .26, .06, s * .6, shade(body, -.2), false); } break;
    case 'speckle': for (let i = 0; i < 20; i++) { const a = i * 2.4, r = .1 + (i % 5) * .17; E(Math.cos(a) * r, Math.sin(a) * r * .8, .07, .05, a, '#2a1a3a', false); } break;
    case 'seeds': for (let r = 0; r < 6; r++) for (let c = -3; c <= 3; c++) { const xx = c * .24 + (r % 2) * .12, yy = -.55 + r * .26; E(xx, yy, .035, .055, 0, '#ffe066', false); } break;
    case 'spines': for (let i = 0; i < 12; i++) { const a = i * 2.4, r = .2 + (i % 4) * .2, x1 = Math.cos(a) * r * .8, y1 = Math.sin(a) * r; E(x1, y1, .045, .045, 0, '#fff8d0', false); ln([x1, y1, x1 + .08, y1 - .1], '#fff8d0', .02); } break;
    case 'coilX': break;
    case 'dew': for (const [dx, dy] of [[-.35, -.2], [.3, .1], [-.1, .5], [.45, -.5]]) E(dx, dy, .06, .06, 0, 'rgba(255,255,255,.85)', false); break;
  }
  GROOVE = false;
  // 下側にうっすら影（丸みを出す）。つやのない野菜は少しだけ
  { const sh = g.createLinearGradient(0, .15, 0, 1.15); sh.addColorStop(0, 'rgba(0,0,0,0)'); sh.addColorStop(1, `rgba(40,20,0,${L.gloss ? .22 : .14})`); g.fillStyle = sh; g.fillRect(-1.4, .1, 2.8, 1.2); }
  if (L.shape === 'coil') { g.beginPath(); for (let t = 0; t < 14; t += .2) { const r = .58 - t * .035, x1 = Math.cos(t) * r, y1 = -.3 + Math.sin(t) * r; t ? g.lineTo(x1, y1) : g.moveTo(x1, y1); if (r < .25) break; } g.strokeStyle = L.coilCol || dark; g.lineWidth = .07; g.stroke(); }
  if (L.fuzz) { for (let i = 0; i < 24; i++) { const a = i * 2.4, r = .15 + (i % 6) * .15; ln([Math.cos(a) * r, Math.sin(a) * r, Math.cos(a) * r + .04, Math.sin(a) * r - .05], 'rgba(255,255,255,.55)', .025); } }
  g.restore();
  if (L.jelly) { bodyPath(); g.fillStyle = 'rgba(255,255,255,.22)'; g.fill(); g.globalAlpha = .7; E(-.35, -.45, .18, .1, -.5, '#ffffff', false); E(.4, -.2, .08, .05, 0, '#ffffff', false); g.globalAlpha = 1; }
  // つや：つやのある野菜は、ぼかした大きな光＋小さな強い光で、つやのない野菜と差をつける
  if (L.gloss) { const hx = -S.hw * .42, hy = -.42, gl = g.createRadialGradient(hx, hy, 0, hx, hy, S.hw * .42); gl.addColorStop(0, 'rgba(255,255,255,.75)'); gl.addColorStop(1, 'rgba(255,255,255,0)');
    g.save(); bodyPath(); g.clip(); g.fillStyle = gl; g.beginPath(); g.ellipse(hx, hy, S.hw * .42, .26, -.6, 0, 7); g.fill(); g.restore();
    g.globalAlpha = .9; E(hx - .02, hy - .02, S.hw * .1, .05, -.6, '#ffffff', false); g.globalAlpha = 1; }
  // まえの飾り
  g.save(); g.translate(0, S.top + .9);
  if (L.top === 'calyx') { g.save(); g.translate(0, -.82); for (let i = 0; i < 5; i++) { g.rotate(Math.PI * 2 / 5); E(0, -.22, .09, .24, 0, '#3f9a3f'); } E(0, 0, .1, .1, 0, '#2f7d32'); g.restore(); ln([0, -.85, .05, -1.12], '#2f7d32', .09); }
  if (L.top === 'cap') { g.beginPath(); g.moveTo(-.6, -.62); for (let i = 0; i <= 6; i++) g.lineTo(-.6 + i * .2, i % 2 ? -.38 : -.6); g.lineTo(.3, -.95); g.lineTo(-.3, -.95); g.closePath(); g.fillStyle = '#2f4d2a'; g.fill(); g.strokeStyle = OUT; g.lineWidth = LW; g.stroke(); ln([0, -.95, .08, -1.22], '#2f4d2a', .12); }
  g.restore();
  // ---- かお ----
  // 2026-12-09 夜：顔を大きく・低めに。うるっとした大きな目（2つの光）、やわらかいほっぺ、小さな口で、かわいさ（アピール）を強く
  const hw = S.hw, fy = S.face + .08, es = hw < .5 ? .82 : 1, ex = Math.min(.32, hw * .5) * (hw < .5 ? .95 : 1), bx = Math.min(.58, hw - .08), dk = lum(S.under ? (L.stem || body) : L.band ? '#ffffff' : body) < .38;
  for (const s of [-1, 1]) {
    const cx = s * ex, rx = .118 * es, ry = .15 * es;
    if (dk) E(cx, fy, rx + .045 * es, ry + .045 * es, 0, '#fff', false); // 暗い色の野菜は白いふち
    const eg = g.createLinearGradient(0, fy - ry, 0, fy + ry); eg.addColorStop(0, '#120c08'); eg.addColorStop(.7, '#3a2618'); eg.addColorStop(1, '#6a4428');
    g.beginPath(); g.ellipse(cx, fy, rx, ry, 0, 0, 7); g.fillStyle = eg; g.fill();
    E(cx - rx * .32, fy - ry * .38, rx * .42, rx * .42, 0, '#fff', false);  // 大きな光
    E(cx + rx * .38, fy + ry * .42, rx * .2, rx * .2, 0, 'rgba(255,255,255,.85)', false); // 小さな光
  }
  { const cy = fy + .2 * es; for (const s of [-1, 1]) { const ck = g.createRadialGradient(s * bx, cy, 0, s * bx, cy, .17 * es); ck.addColorStop(0, 'rgba(255,105,135,.78)'); ck.addColorStop(1, 'rgba(255,110,140,0)'); g.fillStyle = ck; g.beginPath(); g.ellipse(s * bx, cy, .17 * es, .12 * es, 0, 0, 7); g.fill(); } }
  // 口：小さな「ω」。ほんのり開いた口の中に舌
  { const my = fy + .17 * es, w = .065 * es; g.beginPath(); g.moveTo(-w * 1.9, my); g.quadraticCurveTo(-w, my + w * 1.5, 0, my + .01); g.quadraticCurveTo(w, my + w * 1.5, w * 1.9, my); g.quadraticCurveTo(0, my + w * 2.6, -w * 1.9, my); g.closePath();
    g.fillStyle = dk ? '#fff' : '#6a3020'; g.fill(); g.save(); g.clip(); g.fillStyle = '#ff8a8a'; g.beginPath(); g.ellipse(0, my + w * 1.9, w * 1.1, w * .7, 0, 0, 7); g.fill(); g.restore();
    g.strokeStyle = dk ? '#fff' : '#4a2216'; g.lineWidth = .04 * es; g.lineJoin = 'round'; g.beginPath(); g.moveTo(-w * 1.9, my); g.quadraticCurveTo(-w, my + w * 1.5, 0, my + .01); g.quadraticCurveTo(w, my + w * 1.5, w * 1.9, my); g.stroke(); }
  g.restore();
}

const BOMB = { normal: { col: '#ff6b6b', lab: '' }, time: { col: '#4dabf7', lab: '+3' }, score: { col: '#ffc61a', lab: '×3' }, ve: { col: '#3E8E41', lab: 'V' }, big: { col: '#e64980', lab: '大' } };
// 爆弾：黒い丸い本体＋金具＋導火線＋火花。本体の数字＝レベル1〜5（2赤・3金・4紫・5虹の光）。右下の丸数字＝時間の追加（①＝+0.5秒）
const BLV_COL = ['', '#ffffff', '#ff6b5a', '#ffd23f', '#c58cff', '#7af0ff'];
const circled = n => n <= 20 ? String.fromCharCode(0x2460 + n - 1) : '+' + n;
function drawBomb(g, kind, x, y, R, lv = 1, bx = 0) {
  g.save(); g.translate(x, y);
  if (lv >= 2) { const gl = g.createRadialGradient(0, 0, R * .6, 0, 0, R * 1.3);
    gl.addColorStop(0, lv >= 5 ? 'rgba(120,240,255,.9)' : lv >= 4 ? 'rgba(190,120,255,.85)' : lv >= 3 ? 'rgba(255,214,60,.85)' : 'rgba(255,80,60,.75)'); gl.addColorStop(1, 'rgba(255,200,60,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(0, 0, R * 1.3, 0, Math.PI * 2); g.fill(); }
  if (lv >= 5) { const cg = g.createConicGradient ? g.createConicGradient(0, 0, 0) : null; if (cg) { ['#ff5a5a', '#ffd23f', '#5fe07a', '#4dabf7', '#c58cff', '#ff5a5a'].forEach((c, i) => cg.addColorStop(i / 5, c)); g.strokeStyle = cg; g.lineWidth = R * .14; g.beginPath(); g.arc(0, R * .04, R * 1.02, 0, Math.PI * 2); g.stroke(); } }
  // 導火線（ロープ）と火花
  g.strokeStyle = '#c9a26b'; g.lineWidth = R * .12; g.lineCap = 'round'; g.beginPath(); g.moveTo(R * .42, -R * .78); g.bezierCurveTo(R * .62, -R * 1.18, R * .98, -R * .9, R * .9, -R * 1.18); g.stroke();
  g.strokeStyle = '#8a6a3a'; g.lineWidth = R * .04; g.setLineDash([R * .08, R * .08]); g.stroke(); g.setLineDash([]);
  g.fillStyle = '#ffeb6b'; g.beginPath(); for (let i = 0; i < 16; i++) { const a = i * Math.PI / 8, rr = i % 2 ? R * .13 : R * .36; g.lineTo(R * .9 + Math.cos(a) * rr, -R * 1.2 + Math.sin(a) * rr); } g.closePath(); g.fill();
  g.fillStyle = '#ff7a1a'; g.beginPath(); g.arc(R * .9, -R * 1.2, R * .13, 0, Math.PI * 2); g.fill();
  // 本体
  const grd = g.createRadialGradient(-R * .32, -R * .34, R * .06, 0, 0, R * .95); grd.addColorStop(0, '#6b6f7a'); grd.addColorStop(.45, '#2a2c33'); grd.addColorStop(1, '#0c0d10');
  g.beginPath(); g.arc(0, R * .04, R * .88, 0, Math.PI * 2); g.fillStyle = grd; g.fill();
  g.lineWidth = R * .07; g.strokeStyle = '#000'; g.stroke();
  // 金具（口金）
  g.save(); g.rotate(.5); g.fillStyle = '#9aa0ab'; g.fillRect(-R * .26, -R * 1.02, R * .52, R * .3); g.fillStyle = '#c9cfd8'; g.fillRect(-R * .26, -R * 1.02, R * .52, R * .08); g.strokeStyle = '#333'; g.lineWidth = R * .05; g.strokeRect(-R * .26, -R * 1.02, R * .52, R * .3); g.restore();
  // 光の反射
  g.fillStyle = 'rgba(255,255,255,.55)'; g.beginPath(); g.ellipse(-R * .38, -R * .3, R * .2, R * .11, -.7, 0, Math.PI * 2); g.fill();
  g.fillStyle = 'rgba(255,255,255,.3)'; g.beginPath(); g.arc(-R * .12, -R * .52, R * .06, 0, Math.PI * 2); g.fill();
  // レベル（数字）
  g.font = `900 ${R * .78}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = R * .1; g.strokeStyle = 'rgba(0,0,0,.6)'; g.strokeText(String(lv), R * .02, R * .14);
  g.fillStyle = BLV_COL[lv] || '#fff'; g.fillText(String(lv), R * .02, R * .14);
  // 時間の追加（丸数字の札）
  if (bx > 0) { g.fillStyle = '#2f76d6'; g.beginPath(); g.arc(R * .66, R * .6, R * .38, 0, Math.PI * 2); g.fill(); g.lineWidth = R * .07; g.strokeStyle = '#fff'; g.stroke();
    g.fillStyle = '#fff'; g.font = `900 ${R * (bx > 20 ? .3 : .46)}px sans-serif`; g.fillText(circled(bx), R * .66, R * .63); }
  g.restore();
}
const iconCache = {};
// アイコンのつや（2026-12-09 夜）：ぬった形の中だけに、上は明るく・下は少し暗いグラデーションと、上のほうに白い光の帯をのせる（ぷっくりした立体感）
function gloss(g) {
  g.save(); g.clip();
  const gr = g.createLinearGradient(0, 0, 0, 120); gr.addColorStop(0, 'rgba(255,255,255,.42)'); gr.addColorStop(.42, 'rgba(255,255,255,.06)'); gr.addColorStop(.6, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(60,30,10,.22)');
  g.fillStyle = gr; g.fillRect(0, 0, 120, 120); g.restore();
}
// 仕上げ：アイコン全体の下にやわらかい影をつける（浮いて見える）
function iconFinish(c) {
  const o = document.createElement('canvas'); o.width = c.width; o.height = c.height; const g = o.getContext('2d'), k = c.width / 120;
  g.shadowColor = 'rgba(70,40,15,.35)'; g.shadowOffsetY = 4 * k; g.shadowBlur = 5 * k; g.drawImage(c, 0, 0, c.width, c.height, c.width * .02, 0, c.width * .96, c.height * .96); return o;
}
function icon(id) {
  if (iconCache[id]) return iconCache[id];
  const c = document.createElement('canvas'); c.width = c.height = 200; drawVeg(c.getContext('2d'), id, 100, 112, 60);
  return iconCache[id] = c.toDataURL();
}
let sprites = {};
function sprite(key, R) {
  if (sprites[key]) return sprites[key];
  const S = Math.ceil(R * (key.startsWith('b:') ? 3.6 : 3.2) * DPR), c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), off = R * .2 * DPR;
  if (key.startsWith('b:')) { const [, lv, bx] = key.split(':'); drawBomb(g, 'normal', S / 2, S / 2 + off, R * DPR, +lv || 1, +bx || 0); } else drawVeg(g, key, S / 2, S / 2 + off, R * DPR);
  return sprites[key] = { c, half: S / 2 / DPR, off: off / DPR };
}

/* ========== 画面切り替え ========== */
let cur = 'sTitle';
const RENDER = {};
function show(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.toggle('hidden', s.id !== id)); cur = id;
  if (RENDER[id]) RENDER[id]();
  if (id === 'sQuiz') bgm('quiz'); // クイズ画面はクイズ用の曲
  else if (id === 'sGacha') bgm('gachalist'); // ガチャ一覧はガチャ一覧の曲（演出中はガチャの曲）
  else if (id !== 'sGame' && id !== 'sResult') bgm('home');
}
document.querySelectorAll('[data-back]').forEach(b => b.onclick = () => { se(500); show('sHome'); });
document.querySelectorAll('[data-go]').forEach(b => b.onclick = () => { se(650); show(b.dataset.go); });
// U+200B（区切りの印）を含む文は、区切りごとに折り返さないかたまりにする（Safariが「（」の直後で折り返すのを防ぐ）
function zwWrap(root) { const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), ns = []; while (w.nextNode()) if (w.currentNode.nodeValue.includes('\u200b') && !w.currentNode.parentNode.closest('svg')) ns.push(w.currentNode);
  ns.forEach(n => { const f = document.createDocumentFragment(); n.nodeValue.split('\u200b').forEach((c, i) => { if (i) f.appendChild(document.createElement('wbr')); if (!c) return; const sp = document.createElement('span'); sp.className = 'nw'; sp.textContent = c; f.appendChild(sp); }); n.parentNode.replaceChild(f, n); }); }
function openModal(h) { $('#modalBody').innerHTML = h; zwWrap($('#modalBody')); $('#modal').classList.remove('hidden'); }
function closeModal() { $('#modal').classList.add('hidden'); $('#modalBody').className = 'panel'; }
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });

/* ========== タイトル・最初の野菜 ========== */
(function () {
  const f = $('#floaters'), ids = REL().map(v => v.id), pos = [[6, 6], [72, 5], [38, 2], [4, 30], [78, 28], [10, 52], [76, 50], [82, 66]];
  pos.forEach((p, i) => { const im = new Image(); im.src = icon(ids[i % ids.length]); im.style.left = p[0] + '%'; im.style.top = p[1] + '%'; im.style.animationDelay = (i * .45) + 's'; f.appendChild(im); });
  $('#sTitle').onclick = () => { ac(); se(700, .1); se(1000, .12); show(save.my ? 'sHome' : 'sStarter'); };
  $('#bTitle').onclick = () => show('sTitle');
})();
let starterPick = null;
RENDER.sStarter = () => {
  const box = $('#starterGrid'); box.innerHTML = '';
  ['radish', 'toumyou', 'komatsuna', 'spinach'].forEach(id => {
    const v = V[id], d = document.createElement('div'); d.className = 'starter' + (starterPick === id ? ' on' : '');
    d.innerHTML = `<img src="${icon(id)}" alt=""><div class="n">${v.name}</div><div class="s">スキル：${v.skillName}<br>${VEGE_SKILLS[v.skill]}</div>`;
    d.onclick = () => { if (starterPick === id) return; starterPick = id; se(800); /* 作り直さず枠だけ切りかえる（ちらつき防止） */ d.parentNode.querySelectorAll('.starter').forEach(x => x.classList.toggle('on', x === d)); $('#bStarterOk').disabled = false; };
    box.appendChild(d);
  });
};
$('#bStarterOk').onclick = async () => {
  if (!starterPick) return; const b = $('#bStarterOk'); b.disabled = true; await NET.ready;
  if (NET.on) { try { applyState(await rpc('vl_pick_starter', { p_veg: starterPick })); } catch (e) { b.disabled = false; toast(errMsg()); return; } }
  else { save.my = starterPick; giveLocal(starterPick); persist(); }
  se(880, .15); show('sHome');
};

/* ========== ホーム ========== */
/* お知らせ：メール型。1通ずつ件名・日付があり、読んでいないものは数が出る（読んだかどうかは save.newsRead） */
// 文は「|」で区切った文節の切れ目でだけ改行する（単語の途中で改行しない）
const ph = t => t.split('|').map(x => `<span class="nw">${x}</span>`).join('<wbr>');
const NEWS = [
  { id: 'n6', date: '2026-12-09', title: 'プロフ・倉庫・|ギフトコード・|ルーレットが|登場！', body: () => `<p><b>${ph('プロフ')}</b><br>${ph('ホーム画面の|左上に|プロフが|できました。|タップすると、|プレイヤーコード|（英数字8けた）・|称号・|ひとことが|見られます。|ランキングでは|名前の|下に|プレイヤーコードが|出るので、|同じ|ニックネームでも|見分けられます。')}</p><p><b>${ph('倉庫と|ガチャの|アイテム')}</b><br>${ph('ガチャから|アイテムが|出るように|なりました。|手に入れた|アイテムは|ホームの|「倉庫」に|入り、|プレイの前に|えらぶと|Veを|使わずに|使えます。|「タイトルへ」は|設定の中に|移りました。')}</p><p><b>${ph('ギフトコード')}</b><br>${ph('設定画面で|ギフトコードを|入れると、|Ve・野菜・|アイテムが|もらえます。')}</p><p><b>${ph('ボーナスルーレット')}</b><br>${ph('アイテムを|5つ全部|使って|遊ぶと、|リザルトの前に|ルーレットに|挑戦できます。|当たれば|ほくほく収穫かごが|15倍に！')}</p><p>${ph('アイテムの|値段も|変わりました|（ポンポン肥料|500Ve・|間引きばさみ|800Ve）。')}</p>` },
  { id: 'n5', date: '2026-12-09', title: '受取箱と|ランキング報酬が|登場！', body: () => `<p>${ph('ホーム画面の|右上、|Veの|となりに|<b>受取箱</b>が|できました。|直売所の|売上・|ランキング報酬・|イベント報酬は|ここに|届きます。|<b>一括受取</b>で|まとめて|受け取れます|（届いてから|90日で|消えます）。')}</p><p><b>${ph('ランキング報酬')}</b><br>${ph('オンラインランキングの|週間・月間が|更新されたとき、|その期間に|5回以上|プレイした人に|順位に|おうじた|Veが|届きます。|くわしくは|ランキング画面の|「報酬」ボタンから。')}</p><p><b>${ph('栄養クイズ')}</b><br>${ph('問題が|約300問に|ふえて、|答えの|解説に|グラフや|地図などの|図が|つきました。|ひらくたびに|新しい|5問です。|正解数で|もらえるVeが|変わります|（5問正解で|1,500Ve）。')}</p><p><b>${ph('ガチャ')}</b><br>${ph('まく前に|確認が|出るように|なりました。|演出が|パワーアップ|して、|はじめての|野菜には|NEWの|印と|スキルが|出ます。|「出る野菜と確率」は|3ページの|画面で|見られます。')}</p><p><b>${ph('プレイで|もらえるVe')}</b><br>${ph('コンボが|続くほど|多く|もらえるように|なりました。|ボムや|スキル「金」で|もらえるVeも|ふえました。')}</p>` },
  { id: 'n4', date: '2026-12-05', title: 'ホーム画面が|リニューアル！', body: () => `<p>${ph('ホーム画面の|メニューを、|絵つきの札と|アイコンに|作りなおしました。')}</p><p>${ph('図鑑は|集めた数、|ガチャは|今日の|ピックアップ、|ミッションは|クリア数が|ひと目で|わかります。')}</p><p>${ph('ほかにも、|<b>まとめて|SLアップ</b>|（図鑑の|野菜の|くわしい画面から、|在庫を|まとめて|使えます）と、|<b>栄養クイズの曲</b>を|追加しました。')}</p>` },
  { id: 'n3', date: '2026-12-05', title: 'ガチャの|値段と確率が|変わりました', body: () => `<p><b>${ph('1回の値段')}</b><br>${GACHA.map(g => `<span class="nw">${g.name} ${fmt(g.cost)}Ve</span>`).join('／<wbr>')}</p><p>${ph('<b>10回まく</b>と、|値段が|1割引き＋|SR以上が|1つ確定！')}</p><p><b>${ph('ピックアップ')}</b><br>${ph('毎日13:01に、|各ガチャで|SR以上の|野菜から|3つが|ピックアップ。|同じレア度の|ほかの野菜の|2倍|出やすくなります。')}</p><p>${ph('地域ピックは、|最新の|地域の|野菜だけが|出るように|なりました。')}<br>${ph('くわしい確率は|ガチャ画面の|「出る野菜と確率」で|見られます。')}</p>` },
  { id: 'n2', date: '2026-12-05', title: 'アプリ版が|登場', body: () => `<p>${ph('PLAYROOMに|「ベジリンク|アプリ版」が|登場しました。|スマホの|ブラウザで、|画面いっぱいに|遊べます。')}</p><p>${ph('ホーム画面に|追加すると、|アプリのように|開けます。')}<br>${ph('iPhone：|共有ボタン →|「ホーム画面に追加」')}<br>${ph('Android：|メニュー →|「ホーム画面に追加」')}</p><p>${ph('アプリ版と|このWeb版は|別の|アカウントです。|行き来するときは、|設定の|「引き継ぎ」を|使ってください。')}</p>` },
  { id: 'n1', date: '2026-12-03', title: 'ベジリンク|公開！', body: () => { const soon = VEGE_REGIONS.filter(r => !r.released).map(r => `<li>${ph(`第${r.wave}弾|「${r.name}」……|<i>Coming soon...</i>`)}</li>`).join('');
    const rel = VEGE_REGIONS.filter(r => r.released).map(r => `<li>${ph(`「${r.name}」|${VEGE_DATA.filter(v => v.region === r.id).length}種`)}</li>`).join('');
    return `<p>${ph('世界の野菜を|つなげて消す|パズル。|遊びながら|野菜の|栄養・旬・原産地を|覚えよう。')}</p><p><b>${ph('いま遊べる野菜')}</b></p><ul>${rel}</ul><p><b>${ph('アップデート予定')}</b></p><ul>${soon}</ul>`; } },
];
const newsUnread = () => NEWS.filter(n => !(save.newsRead || []).includes(n.id)).length;
function newsBadge() { const d = $('#newsDot'), k = newsUnread(); if (d) { d.textContent = k; d.classList.toggle('hidden', !k); } }
// ホームの札に出す「いまの状況」
function homeStatus() {
  const rel = REL(); $('#hsZukan').textContent = `${rel.filter(v => owns(v.id)).length} / ${rel.length}種`;
  const pu = GACHA[0].pool().filter(x => x.pu).map(x => V[x.id].name); $('#hsGacha').textContent = pu.length ? `PU ${pu[0]}${pu.length > 1 ? 'ほか' : ''}` : '野菜を集めよう';
  $('#hsMission').textContent = `${save.mDone.filter(x => x).length} / 9 クリア`;
}
RENDER.sHome = () => {
  if (!save.my) return show('sStarter');
  const v = V[save.my];
  $('#hLv').textContent = save.level; $('#hExp').style.width = (save.exp / expNeed(save.level) * 100) + '%';
  $('#pfImg').src = icon(save.my); $('#pfName').textContent = save.name || 'ななし';
  const tt = titleName(); $('#pfTitle').textContent = tt; $('#pfTitle').classList.toggle('hidden', !tt);
  $('#hVe').textContent = fmtVe(save.ve); $('#hMyImg').src = icon(save.my);
  $('#hMyName').innerHTML = `${v.name} <span class="rar ${v.rarity}">${v.rarity}</span> <small>SL${slOf(save.my)}</small>`;
  $('#hMySkill').innerHTML = `<b>${v.skillName}</b>：${VEGE_SKILLS[v.skill]}`;
  $('#hBest').textContent = fmt(save.best);
  homeMenuIcons(); homeStatus(); newsBadge(); badges();
};
$('#bPlay').onclick = () => { se(800); show('sPrep'); };
$('#bNews').onclick = () => { se(650); newsList(); };
/* ---- プロフ（2026-12-09）：ホーム左上。ニックネーム・プレイヤーコード・称号・レベル・マイ野菜・ハイスコア・ひとこと・図鑑の数 ---- */
const titleName = () => { const t = (NET.titles || []).find(x => x.id === NET.title); return t ? t.name : ''; };
$('#bProf').onclick = () => { se(650); profModal(); };
function profModal() {
  const v = V[save.my], own = Object.keys(save.inv).filter(id => V[id]).length, all = Object.keys(V).length;
  openModal(`<div class="rmHead"><h3>プロフ</h3><button class="rmX" aria-label="とじる">×</button></div>
    <div class="pfTop"><img src="${icon(save.my)}" alt=""><div><div class="pfName"><b class="pfBig">${esc(save.name || 'ななし')}</b><button class="pfPen" id="pfPen" aria-label="ニックネームを変える"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l1.2-4.6L15.8 4.8a1.6 1.6 0 0 1 2.3 0l1.1 1.1a1.6 1.6 0 0 1 0 2.3L8.6 18.8z" fill="#fff" stroke="#1a1a1a" stroke-width="1.8" stroke-linejoin="round"/><path d="M13.8 6.8l3.4 3.4M4 20l1.2-4.6 3.4 3.4z" fill="#1a1a1a" stroke="#1a1a1a" stroke-width="1.8" stroke-linejoin="round"/></svg></button></div>${titleName() ? `<span class="pfTitle">${esc(titleName())}</span>` : ''}
      <div class="pfCode">プレイヤーコード <b>${NET.pcode ? esc(NET.pcode) : '—'}</b></div></div></div>
    <div class="pfGrid"><div><small>レベル</small><b>Lv${save.level}</b></div><div><small>ハイスコア</small><b>${fmt(save.best)}</b></div><div><small>図鑑</small><b>${own}<small> / ${all}</small></b></div><div><small>マイ野菜</small><b>${v.name}</b></div></div>
    <label class="pfLab">称号</label><select id="pfTitleSel" ${NET.on && NET.titles.length ? '' : 'disabled'}><option value="">${NET.titles.length ? '（つけない）' : 'まだ称号がありません'}</option>${(NET.titles || []).map(t => `<option value="${esc(t.id)}" ${t.id === NET.title ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select>
    <label class="pfLab">ひとこと（30文字まで）</label><div class="giftIn"><input id="pfCmt" maxlength="30" value="${esc(save.comment || '')}" placeholder="よろしくね！"><button class="btn main sm" id="pfSave">保存</button></div>
    ${NET.on ? '' : '<p class="note">称号と​ひとことの​保存は​オンラインの​ときに​使えます。</p>'}`);
  $('#pfPen').onclick = () => { se(650); nameModal(); };
  $('#modalBody .rmX').onclick = () => { se(500); closeModal(); };
  const sel = $('#pfTitleSel'); sel.onchange = async () => { try { applyState(await rpc('vl_set_bio', sel.value ? { p_title: sel.value } : { p_clear_title: true })); toast('称号を変えました'); RENDER.sHome(); } catch (e) { toast(errMsg(e)); } };
  $('#pfSave').onclick = async () => { const c = $('#pfCmt').value.trim().slice(0, 30);
    if (NET.on) { try { applyState(await rpc('vl_set_bio', { p_comment: c })); toast('ひとことを保存しました'); } catch (e) { toast(errMsg(e)); } }
    else { save.comment = c; persist(); toast('ひとことを保存しました'); } };
}
/* ---- 倉庫（2026-12-09）：ガチャやギフトで手に入れたアイテム。倉庫にあるアイテムは、プレイのときVeを使わずに1つずつ使われる ---- */
$('#bWh').onclick = () => { se(650); whModal(); };
function whModal() {
  openModal(`<div class="rmHead"><h3>倉庫</h3><button class="rmX" aria-label="とじる">×</button></div>
    <p class="note" style="margin:0">ガチャや​ギフトコードで​手に入れた​アイテムです。​プレイの前に​えらぶと、​Veを​使わずに​倉庫から​1つ使います（同じ​アイテムは​1回に​1つまで）。</p>
    <div class="whList">${ITEMS.map(it => { const n = save.wh[it.id] || 0; return `<div class="whRow ${n ? '' : 'none'}"><div class="ic" style="--ic:${it.col}"><img src="${itemIcon(it.id)}" alt=""></div><div class="nm">${it.nm}<small>${it.ds}</small></div><b class="whN">×${n}</b></div>`; }).join('')}</div>`);
  $('#modalBody .rmX').onclick = () => { se(500); closeModal(); };
}

/* ---- 受取箱（12/09）：直売所の売上・ランキング報酬・イベント報酬などをメールの形で受け取る。90日で期限切れ ---- */
$('#bMailBox').onclick = () => { se(650); mailBox(); };
// 単語の途中で折り返さない：日本語の単語に分けて、かたまりごとに折り返す（Intl.Segmenter が無い端末は空白で区切る）
const SEG = (() => { try { return new Intl.Segmenter('ja', { granularity: 'word' }); } catch (e) { return null; } })();
const mbt = t => { t = String(t || ''); if (!SEG) return t.split(/\s+/).filter(Boolean).map(x => `<span class="nw">${esc(x)}</span>`).join(' ');
  const out = []; let cur = ''; for (const { segment: g, isWordLike: w } of SEG.segment(t)) { if (/^\s+$/.test(g)) { if (cur) out.push(cur); cur = ''; out.push(' '); continue; }
    if (cur && w && !/[（「(]$/.test(cur)) { out.push(cur); cur = ''; } cur += g; } if (cur) out.push(cur);
  return out.map(x => x === ' ' ? ' ' : `<span class="nw">${esc(x)}</span>`).join('<wbr>'); };
const MB_KIND = { shop: ['直売所', '#e8742c'], rank: ['ランキング', '#d4a020'], notice: ['お知らせ', '#7a6c55'], event: ['イベント', '#e63946'] };
async function mailBox() {
  if (!NET.on) { openModal(`<h3>受取箱</h3><p class="note" style="text-align:center">受取箱は​オンラインの​ときに​使えます。<br><small>${esc(NET.msg || '')}</small></p><button class="btn main" onclick="closeModal()">とじる</button>`); return; }
  openModal('<h3>受取箱</h3><p class="note" style="text-align:center">読み込み中…</p>');
  let ml; try { ml = await rpc('vl_mail_list'); } catch (e) { if (!$('#modal').classList.contains('hidden')) openModal(`<h3>受取箱</h3><p class="note" style="text-align:center">${errMsg()}</p><button class="btn main" onclick="closeModal()">とじる</button>`); return; }
  if ($('#modal').classList.contains('hidden')) return;
  NET.mail = ml.length; badges();
  const sum = ml.reduce((a, m) => a + (m.ve || 0), 0), now = Date.now();
  const gifts = m => [...Object.entries(m.vegs || {}).filter(([id]) => V[id]).map(([id, n]) => `<span class="mbGift"><img src="${icon(id)}" alt="">${V[id].name}×${n}</span>`),
    ...Object.entries(m.items || {}).filter(([id]) => itemOf(id)).map(([id, n]) => `<span class="mbGift"><img src="${itemIcon(id)}" alt="">${itemOf(id).nm}×${n}</span>`)].join('');
  const hasThing = m => m.ve > 0 || Object.keys(m.vegs || {}).length || Object.keys(m.items || {}).length;
  const row = m => { const left = m.until ? Math.ceil((new Date(m.until).getTime() - now) / 86400e3) : null, k = MB_KIND[m.kind] || MB_KIND.notice;
    return `<div class="mbRow"><div class="mbMain"><span class="mbKind" style="background:${k[1]}">${k[0]}</span><b class="mbTitle">${mbt(m.title || m.note)}</b>${m.title && m.note ? `<small class="mbNote">${mbt(m.note)}</small>` : ''}${gifts(m) ? `<div class="mbGifts">${gifts(m)}</div>` : ''}
      <small class="mbDate"><span class="nw">${jstText(m.at)}</span>${left !== null ? ` <span class="nw ${left <= 7 ? 'mbSoon' : ''}">期限：${jstText(m.until).replace(/\s?\d+:\d+$/, '')}</span><wbr><span class="nw ${left <= 7 ? 'mbSoon' : ''}">（あと${Math.max(0, left)}日）</span>` : ''}</small></div>
      <div class="mbSide">${m.ve > 0 ? `<span class="lPrice"><i class="ve"></i>${fmt(m.ve)}</span>` : ''}<button class="btn ${hasThing(m) ? 'main' : ''} sm" data-claim="${m.id}">${hasThing(m) ? '受け取る' : '確認した'}</button></div></div>`; };
  openModal(`<h3>受取箱</h3>${ml.length ? `<div class="mbHead"><span>受け取れるVe<br><b><i class="ve"></i>${fmt(sum)}</b>（${ml.length}件）</span><button class="btn orange" id="bClaimAll">一括受取</button></div><div class="mbList">${ml.map(row).join('')}</div>`
    : '<p class="note" style="text-align:center">受取箱は​空です</p>'}<p class="mbFoot">受け取らないまま​90日たつと​消えます</p><button class="btn" onclick="closeModal()">とじる</button>`);
  const claim = async (id, btn) => { btn.disabled = true;
    try { const r = await rpc('vl_mail_claim', id == null ? {} : { p_id: id }); applyState(r.state); if (cur === 'sHome') $('#hVe').textContent = fmtVe(save.ve);
      const nv = Object.values(r.vegs || {}).reduce((a, b) => a + b, 0), ni = Object.values(r.items || {}).reduce((a, b) => a + b, 0);
      if (r.amount > 0 || nv || ni) { se(880, .12); setTimeout(() => se(1320, .25), 100); toast([r.amount > 0 ? `${fmt(r.amount)}Ve` : '', nv ? `野菜${nv}個` : '', ni ? `アイテム${ni}個` : ''].filter(Boolean).join('・') + ' 受け取りました'); } else se(700, .05);
    } catch (e) { toast(errMsg()); } mailBox(); };
  const all = $('#bClaimAll'); if (all) all.onclick = () => claim(null, all);
  document.querySelectorAll('#modalBody [data-claim]').forEach(b => b.onclick = () => claim(+b.dataset.claim, b));
}
/* ---- ホームのマイ野菜にさわる（12/08 アプリ版と同じ）：タップでぷにっと跳ねる、左右になぞると回る ---- */
(() => {
  const w = $('#hPet'); if (!w) return; let ang = 0, vel = 0, sx = 0, lx = 0, lt = 0, moved = false, down = false, raf = 0, sq = 0;
  const draw = () => { const s = 1 + sq; w.style.transform = `rotateY(${ang}deg) scale(${s * (1 + sq * .3)},${s * (1 - sq * .8)})`; };
  const spin = () => { cancelAnimationFrame(raf); const step = () => {
      if (!down) { if (Math.abs(vel) > .2) { ang += vel; vel *= .94; } else { const tgt = Math.round(ang / 360) * 360; ang += (tgt - ang) * .15; if (Math.abs(tgt - ang) < .5) ang = tgt; } }
      sq *= .85; draw(); if (down || Math.abs(vel) > .2 || ang % 360 !== 0 || Math.abs(sq) > .002) raf = requestAnimationFrame(step); else { ang = 0; w.style.transform = ''; } };
    raf = requestAnimationFrame(step); };
  w.addEventListener('pointerdown', e => { down = true; moved = false; sx = lx = e.clientX; lt = performance.now(); vel = 0; try { w.setPointerCapture(e.pointerId); } catch (_) { } spin(); });
  w.addEventListener('pointermove', e => { if (!down) return; const dx = e.clientX - lx, now = performance.now(); if (Math.abs(e.clientX - sx) > 6) moved = true;
    ang += dx * 1.2; vel = dx * 1.2 / Math.max(1, (now - lt) / 16.7); lx = e.clientX; lt = now; });
  const up = () => { if (!down) return; down = false;
    if (!moved) { sq = .18; vel = 0; ac(); se(520 + rnd(5) * 60, .08, 'sine', .08); setTimeout(() => se(780, .06, 'sine', .05), 70); w.classList.remove('hop'); void w.offsetWidth; w.classList.add('hop'); }
    else if (Math.abs(vel) > 4) se(400, .15, 'triangle', .05);
    spin(); };
  w.addEventListener('pointerup', up); w.addEventListener('pointercancel', up);
})();
function newsList() {
  const read = save.newsRead || [];
  openModal(`<h3>お知らせ</h3><div class="mailList">${NEWS.map(n => `<button class="mailRow${read.includes(n.id) ? '' : ' unread'}" data-n="${n.id}"><i class="mDot"></i><span class="mTxt"><b>${ph(n.title)}</b><small>${n.date.replace(/-/g, '.')}</small></span><span class="mArr">›</span></button>`).join('')}</div>
    <button class="btn main" onclick="closeModal()">とじる</button>`);
  document.querySelectorAll('#modalBody .mailRow').forEach(b => b.onclick = () => { se(700, .05); newsOpen(b.dataset.n); });
}
function newsOpen(id) {
  const n = NEWS.find(x => x.id === id); if (!n) return;
  save.newsRead = [...new Set([...(save.newsRead || []), id])]; persist(); newsBadge();
  openModal(`<div class="mailHead"><small>${n.date.replace(/-/g, '.')}</small><h3>${ph(n.title)}</h3></div><div class="mailBody">${n.body()}</div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><button class="btn" id="bMailBack">一覧へ</button><button class="btn main" onclick="closeModal()">とじる</button></div>`);
  $('#bMailBack').onclick = () => { se(600, .05); newsList(); };
}

/* ホームのメニューの絵（キャンバスで描く。Unity版にも同じ絵を書き出す） */
function menuIcon(id, size = 120) {
  const key = 'mi:' + id + ':' + size; if (iconCache[key]) return iconCache[key];
  const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d'); g.scale(size / 120, size / 120);
  const ol = '#3b3226'; g.lineJoin = g.lineCap = 'round'; g.lineWidth = 5; g.strokeStyle = ol;
  const blob = (f, fill) => { g.beginPath(); f(); g.fillStyle = fill; g.fill(); gloss(g); g.stroke(); };
  const rr = (x, y, w, h, r) => g.roundRect(x, y, w, h, r);
  const leaf = (x, y, s, rot) => { g.save(); g.translate(x, y); g.rotate(rot); blob(() => g.ellipse(0, 0, 14 * s, 7 * s, 0, 0, 7), '#5fb262'); g.lineWidth = 2.5; g.beginPath(); g.moveTo(-10 * s, 0); g.lineTo(10 * s, 0); g.stroke(); g.lineWidth = 5; g.restore(); };
  switch (id) {
    case 'zukan': // 葉っぱの紋章の本
      blob(() => rr(30, 18, 66, 86, 10), '#fffaf0');
      blob(() => rr(22, 14, 66, 86, 10), '#5fb262');
      g.fillStyle = '#2c6b2f'; g.fillRect(24, 16, 12, 82);
      g.strokeStyle = ol; g.beginPath(); g.moveTo(36, 16); g.lineTo(36, 98); g.stroke();
      blob(() => g.arc(62, 54, 18, 0, 7), '#fff8e7'); leaf(62, 54, 1, -.6);
      break;
    case 'gacha': // 種ぶくろ（窓から芽）
      blob(() => { g.moveTo(26, 30); g.lineTo(94, 30); g.lineTo(100, 104); g.quadraticCurveTo(60, 112, 20, 104); g.closePath(); }, '#e8c48a');
      blob(() => { g.moveTo(24, 18); for (let i = 0; i <= 8; i++) g.lineTo(24 + i * 9, i % 2 ? 26 : 18); g.lineTo(96, 34); g.lineTo(24, 34); g.closePath(); }, '#ff8c42');
      blob(() => g.arc(60, 70, 21, 0, 7), '#c9f0ff');
      g.save(); g.beginPath(); g.arc(60, 70, 19, 0, 7); g.clip(); g.fillStyle = '#a8743f'; g.fillRect(36, 76, 50, 20); g.restore();
      g.lineWidth = 4; g.beginPath(); g.moveTo(60, 80); g.lineTo(60, 64); g.stroke(); g.lineWidth = 5; leaf(53, 62, .6, -.5); leaf(67, 60, .6, .5);
      break;
    case 'mission': // 畑の看板にチェック
      blob(() => rr(54, 70, 12, 40, 3), '#a8743f');
      blob(() => rr(14, 16, 92, 62, 12), '#f6dfae');
      g.strokeStyle = '#3E8E41'; g.lineWidth = 9; g.beginPath(); g.moveTo(28, 46); g.lineTo(40, 58); g.lineTo(60, 32); g.stroke();
      g.strokeStyle = '#c9a777'; g.lineWidth = 6; [36, 50, 62].forEach(y => { g.beginPath(); g.moveTo(70, y); g.lineTo(94, y); g.stroke(); });
      g.strokeStyle = ol; g.lineWidth = 5;
      break;
    case 'quiz': // ふきだし＋？
      blob(() => { g.arc(60, 54, 40, 0, 7); }, '#ffd23f');
      blob(() => { g.moveTo(36, 84); g.lineTo(26, 108); g.lineTo(56, 92); }, '#ffd23f');
      g.fillStyle = '#ffd23f'; g.beginPath(); g.arc(60, 54, 37, 0, 7); g.fill();
      g.fillStyle = ol; g.font = '900 56px "Hiragino Maru Gothic ProN","Meiryo",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('?', 61, 57);
      leaf(92, 22, .8, .6);
      break;
    case 'rank': // 金のトロフィー
      g.beginPath(); g.arc(30, 44, 14, Math.PI * .5, Math.PI * 1.5); g.stroke(); g.beginPath(); g.arc(90, 44, 14, Math.PI * 1.5, Math.PI * .5); g.stroke();
      blob(() => { g.moveTo(28, 22); g.lineTo(92, 22); g.quadraticCurveTo(92, 78, 60, 80); g.quadraticCurveTo(28, 78, 28, 22); }, '#ffd23f');
      blob(() => rr(50, 80, 20, 12, 3), '#f2c230'); blob(() => rr(34, 92, 52, 16, 5), '#a8743f');
      g.fillStyle = '#fff'; g.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 7 : 16; g.lineTo(60 + Math.cos(a) * r, 46 + Math.sin(a) * r); } g.closePath(); g.fill();
      break;
    case 'shop': // 赤白テントの直売所
      blob(() => rr(18, 58, 84, 46, 6), '#c98b4f');
      g.fillStyle = '#a8743f'; g.fillRect(20, 62, 80, 6);
      blob(() => g.arc(40, 56, 11, Math.PI, 0), '#E63946'); blob(() => g.arc(62, 56, 11, Math.PI, 0), '#ff8c42'); blob(() => g.arc(84, 56, 9, Math.PI, 0), '#5fb262');
      for (let i = 0; i < 5; i++) blob(() => { const x = 12 + i * 19.2; g.moveTo(x, 18); g.lineTo(x + 19.2, 18); g.lineTo(x + 19.2, 34); g.arc(x + 9.6, 34, 9.6, 0, Math.PI); g.closePath(); }, i % 2 ? '#fff' : '#E63946');
      break;
    case 'friend': // 野菜ふたり＋ハート
      drawVeg(g, 'tomato', 38, 74, 26); drawVeg(g, 'radish', 84, 74, 26);
      g.fillStyle = '#ff6b8a'; g.strokeStyle = ol; g.lineWidth = 4; g.beginPath(); g.moveTo(61, 40); g.bezierCurveTo(44, 26, 50, 8, 61, 18); g.bezierCurveTo(72, 8, 78, 26, 61, 40); g.fill(); g.stroke();
      break;
    case 'wh': // 倉庫（木の小屋）
      blob(() => { g.moveTo(14, 52); g.lineTo(60, 16); g.lineTo(106, 52); g.closePath(); }, '#e8452c');
      blob(() => rr(22, 50, 76, 56, 6), '#c98a4b');
      g.lineWidth = 3; g.strokeStyle = 'rgba(90,50,20,.5)'; for (let i = 0; i < 3; i++) { g.beginPath(); g.moveTo(26, 64 + i * 14); g.lineTo(94, 64 + i * 14); g.stroke(); } g.strokeStyle = ol; g.lineWidth = 5;
      blob(() => rr(46, 70, 28, 36, 4), '#7a4a1a'); g.beginPath(); g.moveTo(46, 70); g.lineTo(74, 106); g.moveTo(74, 70); g.lineTo(46, 106); g.lineWidth = 3; g.stroke(); g.lineWidth = 5;
      break;
    case 'mail': // 封筒（ふたと、葉っぱのシール）
      blob(() => rr(12, 28, 96, 66, 10), '#fff8e7');
      blob(() => { g.moveTo(14, 34); g.lineTo(60, 70); g.lineTo(106, 34); g.quadraticCurveTo(106, 28, 98, 28); g.lineTo(22, 28); g.quadraticCurveTo(14, 28, 14, 34); g.closePath(); }, '#ffe3a8');
      blob(() => g.arc(60, 66, 12, 0, 7), '#ff6b6b'); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(60, 72); g.bezierCurveTo(50, 64, 54, 56, 60, 61); g.bezierCurveTo(66, 56, 70, 64, 60, 72); g.fill();
      break;
  }
  return iconCache[key] = iconFinish(c).toDataURL();
}
function homeMenuIcons() { document.querySelectorAll('#sHome img[data-mi]').forEach(im => { if (!im.src) im.src = menuIcon(im.dataset.mi); }); }
/* ========== 遊び方（絵のカードで見せる。点数の仕組みなど裏側の話は載せない） ========== */
let howFrom = 'sTitle';
function bombIcon() { if (iconCache._b) return iconCache._b; const c = document.createElement('canvas'); c.width = c.height = 120; drawBomb(c.getContext('2d'), 'normal', 56, 66, 40); return iconCache._b = c.toDataURL(); }
RENDER.sHow = () => {
  const ic = id => icon(id), B = bombIcon(), my = save.my || 'carrot';
  const img = (id, x, y, s) => `<image href="${ic(id)}" x="${x - s / 2}" y="${y - s / 2}" width="${s}" height="${s}"/>`;
  const finger = (x, y) => `<g transform="translate(${x},${y})"><circle r="9" fill="#ffd9b8" stroke="#3b3226" stroke-width="1.5"/><circle r="15" fill="none" stroke="#ff8c42" stroke-width="2" stroke-dasharray="3 3"/></g>`;
  const cards = [
    { b: 'なぞってつなぐ', s: '同じ野菜を3つ以上なぞると消える。長いほどおトク！',
      a: `${img('carrot', 30, 62, 40)}${img('tomato', 80, 26, 30)}${img('carrot', 72, 66, 40)}${img('carrot', 118, 50, 40)}${img('daikon', 132, 16, 26)}
      <polyline points="30,62 72,66 118,50" fill="none" stroke="#3E8E41" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" opacity=".55"/>
      <polyline points="30,62 72,66 118,50" fill="none" stroke="#fff" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>${finger(118, 50)}` },
    { b: '7つ以上でボム', s: 'ボムはタップで爆発（時間も少しのびる）。ボムどうしをなぞると数字を足して合体（4・5は全部消える）。8つ以上なら丸数字の分だけ時間がのびる',
      a: `<g stroke="#ff8c42" stroke-width="3" stroke-linecap="round">${[0, 1, 2, 3, 4, 5, 6, 7].map(i => { const t = i / 8 * Math.PI * 2; return `<line x1="${80 + Math.cos(t) * 30}" y1="${52 + Math.sin(t) * 30}" x2="${80 + Math.cos(t) * 42}" y2="${52 + Math.sin(t) * 42}"/>`; }).join('')}</g>
      <image href="${B}" x="52" y="22" width="56" height="56"/>${finger(86, 58)}<circle cx="138" cy="20" r="13" fill="#e63946"/><text x="138" y="25" font-size="14" font-weight="900" fill="#fff" text-anchor="middle">7</text>` },
    { b: 'スキルを使う', s: 'マイ野菜を消すとゲージがたまる。満タンでボタン（<kbd>Space</kbd>）。発動中は時間が止まる',
      a: `<circle cx="80" cy="50" r="34" fill="#fff"/><circle cx="80" cy="50" r="34" fill="none" stroke="#ffd23f" stroke-width="7"/>${img(my, 80, 52, 50)}
      <rect x="58" y="80" width="44" height="15" rx="7" fill="#e63946"/><text x="80" y="91" font-size="10" font-weight="900" fill="#fff" text-anchor="middle">スキル！</text>${finger(108, 30)}` },
    { b: 'フィーバー', s: '野菜を消してゲージを満タンに。時間が5秒ふえる！フィーバー中もゲージはたまる',
      a: `<rect x="14" y="58" width="132" height="16" rx="8" fill="#fff"/><rect x="14" y="58" width="132" height="16" rx="8" fill="url(#fv)"/>
      <defs><linearGradient id="fv"><stop offset="0" stop-color="#ffd23f"/><stop offset=".5" stop-color="#ff8c42"/><stop offset="1" stop-color="#e63946"/></linearGradient></defs>
      <text x="80" y="42" font-size="24" font-weight="900" fill="#ff8c42" stroke="#fff" stroke-width="1" text-anchor="middle">FEVER!</text>
      <text x="136" y="94" font-size="13" font-weight="900" fill="#2f76d6" text-anchor="end">+5秒</text>
      <g fill="#ffd23f">${[[24, 20], [140, 24], [30, 92], [70, 90]].map(([x, y]) => `<path d="M${x},${y - 6} L${x + 2},${y - 2} L${x + 6},${y} L${x + 2},${y + 2} L${x},${y + 6} L${x - 2},${y + 2} L${x - 6},${y} L${x - 2},${y - 2}Z"/>`).join('')}</g>` },
    { b: 'つまったら「かぜ」', s: '右下のボタン（<kbd>Z</kbd>）で風をおこす。1回だと少しゆれるだけ。連打するほど強くなる', w2: 1,
      a: `<g stroke="#9bbf86" stroke-width="3" fill="none" stroke-linecap="round"><path d="M8 30q20-10 40 0t40 0"/><path d="M14 52q20-10 40 0t40 0"/><path d="M8 74q20-10 40 0t40 0"/></g>
      ${img('tomato', 104, 30, 30)}${img('carrot', 132, 56, 32)}${img('eggplant', 108, 78, 28)}${img('cabbage', 140, 22, 22)}
` },
    { b: 'ガチャで集める', s: 'Veコインはスコア・ミッション・クイズでたまる',
      a: `<circle cx="30" cy="52" r="18" fill="#6cc04a" stroke="#23662a" stroke-width="2"/><text x="30" y="58" font-size="17" font-weight="900" fill="#fff" text-anchor="middle">V</text>
      <path d="M54 52 h20" stroke="#7a6a55" stroke-width="3" marker-end="url(#ar)"/><defs><marker id="ar" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0,0L10,5L0,10z" fill="#7a6a55"/></marker></defs>
      <ellipse cx="96" cy="56" rx="14" ry="16" fill="#a8743f"/>${img('spinach', 126, 40, 34)}${img('pumpkin', 140, 70, 30)}${img('onion', 116, 74, 28)}` },
    { b: '図鑑で栄養を学ぶ', s: '栄養のバー・旬・原産地。育つのに時間がかかる野菜ほどレア',
      a: `${img('carrot', 34, 50, 48)}${[['ビタミンC', 10, '#f6b21a'], ['カロテン', 96, '#ff8c42'], ['食物繊維', 34, '#8a6a3a']].map(([n, w, c], i) =>
        `<text x="66" y="${32 + i * 22}" font-size="8" font-weight="800" fill="#3b3226">${n}</text><rect x="66" y="${35 + i * 22}" width="80" height="7" rx="3.5" fill="#efe7d6"/><rect x="66" y="${35 + i * 22}" width="${w * .8}" height="7" rx="3.5" fill="${c}"/>`).join('')}` },
  ];
  $('#howGrid').innerHTML = cards.map(c => `<div class="hcard${c.w2 ? ' w2' : ''}"><svg viewBox="${c.w2 ? '-80 0 320 100' : '0 0 160 100'}">${c.a}</svg><b>${c.b}</b><small>${c.s}</small></div>`).join('');
};
function openHow(from) { howFrom = from; se(650); show('sHow'); }
$('#bTitleHow').onclick = e => { e.stopPropagation(); ac(); openHow('sTitle'); };
$('#bHowto').onclick = () => openHow('sHome');
$('#howBack').onclick = () => { se(500); show(howFrom); };

/* ========== 図鑑 ========== */
let zTab = 'jp';
RENDER.sZukan = () => {
  const tabs = $('#zTabs'); tabs.innerHTML = '';
  VEGE_REGIONS.forEach(r => { const b = document.createElement('button'); b.className = zTab === r.id ? 'on' : ''; b.textContent = r.released ? r.name : `第${r.wave}弾`; b.onclick = () => { zTab = r.id; se(600); RENDER.sZukan(); }; tabs.appendChild(b); });
  const rel = REL(); $('#zCount').textContent = `集めた野菜 ${rel.filter(v => owns(v.id)).length} / ${rel.length}`;
  const g = $('#zGrid'); g.innerHTML = '';
  VEGE_DATA.filter(v => v.region === zTab).forEach(v => {
    const d = document.createElement('div'), own = owns(v.id), soon = !isRel(v);
    d.className = 'zcard' + (soon ? ' soon' : own ? '' : ' un') + (save.my === v.id ? ' my' : '');
    d.innerHTML = soon ? `<img src="${icon(v.id)}" alt=""><div class="nm">Coming soon...</div>` :
      `<span class="rr rar ${v.rarity}">${v.rarity}</span>${own ? `<span class="sl">SL${slOf(v.id)}</span>${stockOf(v.id) ? `<span class="stk">×${stockOf(v.id)}</span>` : ''}` : ''}<img src="${icon(v.id)}" alt=""><div class="nm">${v.name}</div>`;
    d.onclick = () => { se(700); soon ? openModal(`<h3>Coming soon...</h3><p style="text-align:center">第${REG[v.region].wave}弾「${REG[v.region].name}」で登場予定です。<br>お楽しみに！</p><button class="btn main" onclick="closeModal()">とじる</button>`) : openDetail(v.id); };
    g.appendChild(d);
  });
};
function nutPoint(v) {
  if (!v.nut) return v.trivia ? v.trivia[0] : '';
  const hi = NUT.filter(n => v.nut[n.k] / NUTMAX[n.k] >= .45).map(n => `<b>${n.name}</b>が多い（${v.nut[n.k]}${n.unit}）`);
  const parts = [...hi]; if (v.green) parts.push('<b>緑黄色野菜</b>');
  return parts.length ? `${v.name}は ${parts.join('、')}。` : (v.trivia ? v.trivia[0] : '');
}
function openDetail(id) {
  const v = V[id], own = owns(id), sl = slOf(id), st = stockOf(id);
  const tags = `${isVC(v) ? '<span class="tag c">ビタミンC</span>' : ''}${isCar(v) ? '<span class="tag k">カロテン</span>' : ''}${v.green ? '<span class="tag g">緑黄色野菜</span>' : ''}`;
  const bars = v.nut ? NUT.map((n, i) => `<div class="nbar"><span>${n.name}</span><div class="tr"><div class="fl" style="background:${n.col};transition-delay:${i * .12}s" data-w="${Math.min(100, Math.max(2, v.nut[n.k] / NUTMAX[n.k] * 100))}"></div></div><span class="v">${v.nut[n.k]}${n.unit}</span></div>`).join('') : `<p class="note">${v.nutNote || 'データ準備中'}</p>`;
  openModal(`<div class="detail">
  <div class="dHead"><img src="${icon(id)}" alt="" style="${own ? '' : 'filter:grayscale(1) opacity(.6)'}"><div><div class="t">${v.name} <span class="rar ${v.rarity}">${v.rarity}</span></div>
  <div class="m">${own ? `所持：手元1＋在庫${st}<br>SL${sl}/${SL_MAX}（この野菜の得点×${ownMul(id).toFixed(1)}${save.my === id ? `＋マイ野菜${MY_BONUS.toFixed(1)}` : ''}）` : '未入手'}<br>原産：${v.origin}<br>旬：${seasonText(v)}　栽培期間：${v.grow}</div><div>${tags}</div></div></div>
  <div class="dBox"><h4>栄養（可食部100gあたり）</h4>${bars}<div class="prov">${[v.nut ? 'バーの長さは、図鑑の野菜の中での多さ。' : '', v.src ? `出典：${v.src}` : '', v.nutChecked === false ? '※数値は仮です。' : ''].filter(Boolean).join('<br>')}</div></div>
  ${v.desc ? `<div class="dBox"><h4>どんな野菜？</h4>${v.desc}</div>` : ''}
  ${v.eat ? `<div class="dBox"><h4>おいしい食べ方</h4>${v.eat}</div>` : ''}
  ${v.trivia ? `<div class="dBox"><h4>豆知識</h4><ul>${v.trivia.map(t => `<li>${t}</li>`).join('')}</ul></div>` : ''}
  <div class="dBox"><h4>スキル：${v.skillName || VEGE_SKILLS[v.skill]}</h4>${VEGE_SKILLS[v.skill]}${v.skillWhy ? `<br><small>理由：${v.skillWhy}</small>` : ''}<br><small>レア度 ${v.rarity}：栽培期間が${v.grow}なので</small></div>
  ${own ? `<div class="dBox slBox"><h4>SLアップ</h4><div class="slBar">${Array.from({ length: SL_MAX }, (_, i) => `<i class="${i < sl ? 'on' : ''}"></i>`).join('')}</div><small>被った野菜（在庫）を1つ使うごとにSL＋1。SLが1上がるごとに、この野菜を消したときの得点が＋0.1倍（SL10で＋1.0倍）。まとめて使えます。手元の1体は使えません。</small>
  ${sl >= SL_MAX ? '<button class="btn main" disabled>SL MAX</button>' : st < 1 ? '<button class="btn main" disabled>在庫がありません</button>' : `<div class="slStep"><button id="slM">−</button><b id="slN">1</b><button id="slP">＋</button><button id="slMax">最大</button></div>
  <button class="btn main" id="bLvUp"></button>`}</div>` : ''}
  ${own && save.my !== id ? `<button class="btn orange" id="bSetMy">マイ野菜にする</button>` : own ? '<p class="note">いまのマイ野菜です</p>' : '<p class="note">ガチャか、フレンドの直売所で手に入れよう</p>'}
  <button class="btn" onclick="closeModal()">とじる</button></div>`);
  requestAnimationFrame(() => requestAnimationFrame(() => document.querySelectorAll('#modalBody .fl').forEach(f => f.style.width = f.dataset.w + '%')));
  const b = $('#bSetMy'); if (b) b.onclick = async () => {
    if (NET.on) { try { applyState(await rpc('vl_set_profile', { p_name: null, p_my: id })); } catch (e) { toast(errMsg()); return; } } else { save.my = id; persist(); }
    se(900, .12); closeModal(); if (cur === 'sZukan') RENDER.sZukan(); };
  // まとめてSLアップ：使う数を −/＋/最大 で選ぶ（画面は作り直さず数字だけ変える）
  const lu = $('#bLvUp'), slMax = Math.min(st, SL_MAX - sl); let slN = 1;
  const slUpd = () => { $('#slN').textContent = slN; $('#slM').disabled = slN <= 1; $('#slP').disabled = $('#slMax').disabled = slN >= slMax;
    lu.innerHTML = `<span class="nw">${slN}個使って</span><span class="nw">SL${sl}→SL${sl + slN}</span><small class="nw">（在庫 ${st} → ${st - slN}）</small>`; };
  if (lu) { slUpd(); $('#slM').onclick = () => { slN = Math.max(1, slN - 1); se(500, .04); slUpd(); }; $('#slP').onclick = () => { slN = Math.min(slMax, slN + 1); se(700, .04); slUpd(); }; $('#slMax').onclick = () => { slN = slMax; se(800, .05); slUpd(); }; }
  if (lu) lu.onclick = async () => {
    lu.disabled = true; const from = slOf(id);
    if (NET.on) { // SLアップは在庫（被った野菜）だけを使う。Veは使わない。サーバーが「まとめてSLアップ」の更新前なら1個ずつ送る（2026-12-08）
      try { let r; try { r = await rpc('vl_level_up', { p_veg: id, p_n: slN }); } catch (e) { if (!(e && (e.code === 'PGRST202' || /Could not find the function/.test(e.message || '')))) throw e; for (let i = 0; i < slN; i++) { r = await rpc('vl_level_up', { p_veg: id }); if (!r.ok) break; applyState(r.state); } }
        if (!r.ok) { toast(errMsg(r)); return; } applyState(r.state); } catch (e) { toast(errMsg()); return; } }
    else { const it = inv(id); if (!it || it.stock < 1 || it.sl >= SL_MAX) return; const k = Math.min(slN, it.stock, SL_MAX - it.sl); it.stock -= k; it.sl += k; persist(); }
    closeModal(); slUpFx(id, from, slOf(id), () => { openDetail(id); if (cur === 'sZukan') RENDER.sZukan(); }); };
}

/* SLアップの演出：在庫の野菜が渦を巻いて吸い込まれ（予備動作）→ ぎゅっとつぶれてから光ってはねる → SLのメモリが1つ点く */
function slUpFx(id, from, to, done) {
  const v = V[id], ov = document.createElement('div'); ov.className = 'slFx';
  ov.innerHTML = `<div class="slRays"></div><div class="slOrbit">${Array.from({ length: 6 }, (_, i) => `<img src="${icon(id)}" alt="" style="--a:${i * 60}deg;animation-delay:${i * .05}s">`).join('')}</div>
    <div class="slMain"><img src="${icon(id)}" alt=""></div>
    <div class="slTitle">SL UP!</div>
    <div class="slNum"><span>SL${from}</span><b>→</b><span class="to">SL${to}</span></div>
    <div class="slGauge">${Array.from({ length: SL_MAX }, (_, i) => `<i class="${i < from ? 'on' : i < to ? 'new' : ''}"></i>`).join('')}</div>
    <div class="slMul">${esc(v.name)}の得点 <b>×${ownMul(id, to).toFixed(1)}</b></div><div class="slTap">タップでとじる</div>`;
  $('#app').appendChild(ov);
  [523, 659, 784].forEach((f, i) => setTimeout(() => se(f, .08, 'triangle'), 150 + i * 120));
  setTimeout(() => { se(1046, .25, 'triangle', .08); setTimeout(() => se(1568, .4, 'triangle', .06), 120); }, 900);
  let closed = false; const close = () => { if (closed) return; closed = true; ov.classList.add('out'); setTimeout(() => { ov.remove(); done && done(); }, 250); };
  setTimeout(() => ov.onclick = close, 600); setTimeout(close, 3200);
}

/* ========== ガチャ ========== */
const weekNo = () => Math.floor((Date.now() / 864e5 + 3) / 7);
const NUTRI_THEMES = [
  { name: 'ビタミンCたっぷり', f: isVC, info: '<span class="nw">ビタミンCが</span><span class="nw">100gあたり30mg以上の</span><span class="nw">野菜</span>' },
  { name: 'カロテンたっぷり', f: isCar, info: '<span class="nw">カロテンが</span><span class="nw">100gあたり1,500μg以上の</span><span class="nw">野菜</span>' },
  { name: '緑黄色野菜だけ', f: v => v.green, info: '<span class="nw">緑黄色野菜</span><span class="nw">（カロテンが多い野菜）</span>' },
];
function latestRegion() { return VEGE_REGIONS.filter(r => r.released).sort((a, b) => b.wave - a.wave)[0]; }
/* 排出率（2026-12-05 決定・スプレッドシート「ベジリンク ガチャ排出率の設定」）
 * ・各ガチャの N/R/SR/SSR/UR の確率。出る野菜がいないレア度は除いて割り直す
 * ・10連は確率そのまま・値段は10回分の1割引き・SR以上1枚確定
 * ・毎日13:01（日本時間）に、各ガチャでSR以上から3つピックアップ。ピックアップは同じレア度の他の野菜の2倍出やすい */
const GACHA = [
  { id: 'normal', name: 'ノーマル', cost: 100, rates: [.65, .34, .01, 0, 0], bg: 'linear-gradient(135deg,#5fb262,#2c6b2f)', desc: () => '公開中のすべての野菜から出ます。', list: () => REL() },
  { id: 'pickup', name: '地域ピック', cost: 1000, rates: [.5, .4, .09, .01, 0], bg: 'linear-gradient(135deg,#ffb347,#e8452c)', desc: () => `<span class="nw">最新の地域</span><span class="nw">「${latestRegion().name}」の</span><span class="nw">野菜だけが出ます。</span>`,
    list: () => { const lr = latestRegion().id; return REL().filter(v => v.region === lr); } },
  { id: 'premium', name: 'プレミアム', cost: 10000, rates: [0, 0, .5, .49, .01], bg: 'linear-gradient(135deg,#8f6bff,#ff5fa2)', desc: () => '<span class="nw">SR以上が確定！</span> <span class="nw">時間をかけて育つ</span><span class="nw">レアな野菜だけ。</span>', list: () => REL().filter(v => RAR.indexOf(v.rarity) >= 2) },
  { id: 'season', name: '旬の季節', cost: 3000, rates: [.4, .3, .15, .1, .05], bg: 'linear-gradient(135deg,#7fd0ff,#3e8e41)', desc: () => `<span class="nw">いま（${SEASON[nowSeason()]}）が旬の</span><span class="nw">野菜だけが出ます。</span><br><span class="nw">季節が変わると入れ替わり</span><br><span class="nw">（春3〜5月・夏6〜8月・</span><span class="nw">秋9〜11月・冬12〜2月）</span>`,
    list: () => { const s = nowSeason(); return REL().filter(v => v.season.includes(s) || v.season.includes('all')); } },
  { id: 'nutri', name: '栄養素', cost: 1500, rates: [.45, .4, .1, .047, .003], bg: 'linear-gradient(135deg,#ffd23f,#ff8c42)', desc: () => { const t = NUTRI_THEMES[weekNo() % 3]; return `<span class="nw">今週のテーマ「${t.name}」</span><br>${t.info}だけが出ます。<span class="nw">毎週入れ替わり。</span>`; },
    list: () => REL().filter(NUTRI_THEMES[weekNo() % 3].f) },
];
GACHA.forEach(ga => { ga.full = () => { const l = ga.list(); return byRarity([...l, ...ITEM_ENT], ga.rates, pickups(ga.id, l.filter(v => ga.rates[RAR.indexOf(v.rarity)] > 0))); }; // 確率0%のレア度はピックアップに選ばない。アイテムはピックアップに選ばない
  ga.pool = () => ga.full().filter(x => !isItemId(x.id)); ga.items = () => ga.full().filter(x => isItemId(x.id)); });
const cost10 = ga => Math.round(ga.cost * 10 * .9); // 10連は1割引き
// ガチャから出るアイテム（2026-12-09）：アイテムにもレア度があり、全部のガチャで野菜と同じ「レア度ごとの確率」から出る（同じレア度の中で等分）。ピックアップには選ばれない
const ITEM_RAR = { score: 'N', coin: 'N', time: 'N', bomb: 'R', five: 'SR' };
const ITEM_ENT = Object.entries(ITEM_RAR).map(([k, r]) => ({ id: 'item:' + k, rarity: r }));
const isItemId = id => typeof id === 'string' && id.startsWith('item:');
const rarOf = id => isItemId(id) ? ITEM_RAR[id.slice(5)] : V[id].rarity;
const rkOf = r => RAR.indexOf(r.item ? ITEM_RAR[r.item] : V[r.id].rarity); // アイテムもレア度の演出
const itemOf = id => ITEMS.find(x => x.id === id);
const ITEM_BRK = { score: 'めぐみの|じょうろ', coin: 'ほくほく|収穫かご', time: 'ひなたの|日時計', bomb: 'ポンポン|肥料', five: '間引き|ばさみ' }; // 狭いところで言葉の途中で折り返さないように
const itNm = id => ITEM_BRK[id].split('|').map(c => `<span class="nw">${c}</span>`).join('<wbr>');
// ピックアップ：日本時間13:01で日付が変わる番号。サーバー（vl__pickups）と同じ計算で同じ3つを選ぶ
const pickDay = () => Math.floor((Date.now() / 1000 + 32400 - 46860) / 86400);
function fnv(str) { let h = 2166136261; for (const b of new TextEncoder().encode(str)) { h = Math.imul(h ^ b, 16777619) >>> 0; } return h; }
function pickups(gid, list) {
  const d = pickDay();
  return list.filter(v => RAR.indexOf(v.rarity) >= 2).map(v => ({ id: v.id, h: fnv(`${d}:${gid}:${v.id}`) }))
    .sort((a, b) => a.h - b.h || (a.id < b.id ? -1 : 1)).slice(0, 3).map(x => x.id);
}
function byRarity(list, rates, pu = []) {
  const tiers = RAR.filter((r, i) => rates[i] > 0 && list.some(v => v.rarity === r)), tw = tiers.reduce((s, r) => s + rates[RAR.indexOf(r)], 0);
  const m = id => pu.includes(id) ? 2 : 1;
  return list.filter(v => tiers.includes(v.rarity)).map(v => { const same = list.filter(x => x.rarity === v.rarity);
    return { id: v.id, pu: pu.includes(v.id), w: rates[RAR.indexOf(v.rarity)] / tw * m(v.id) / same.reduce((s, x) => s + m(x.id), 0) }; });
}
function draw(pool) { let r = Math.random() * pool.reduce((s, x) => s + x.w, 0); for (const x of pool) { r -= x.w; if (r <= 0) return x.id; } return pool[pool.length - 1].id; }
const isSRup = id => RAR.indexOf(rarOf(id)) >= 2;
let gSel = 'normal';
/* ---- ガチャの「種袋」デザイン（星晶召喚のピックアップカードを畑の種袋に置きかえたもの） ---- */
const SEASON_PACK = { spring: ['#ffd6e4', '#ff8fb3', '🌸'], summer: ['#c9f0ff', '#29a3d9', '☀'], autumn: ['#ffe2bf', '#e8742c', '🍁'], winter: ['#eef6ff', '#6b8fd6', '❄'] };
const PACK = {
  normal: { k: 'ベジ畑のたね', en: 'VEGE SEEDS', bg: '#5fb262', bg2: '#2c6b2f', paper: '#f4ecd4', ink: '#2c6b2f' },
  pickup: { k: '地域ピックアップ', en: 'PICK UP', bg: '#ffb347', bg2: '#e8452c', paper: '#fff3df', ink: '#b3361f', ribbon: true },
  premium: { k: '黄金のたね', en: 'PREMIUM', bg: '#3b2366', bg2: '#140a2b', paper: '#2a1a4a', ink: '#ffd86b', gold: true },
  season: { k: '旬のたね', en: 'SEASON', bg: '#7fd0ff', bg2: '#3e8e41', paper: '#f3fbff', ink: '#1f6b8f' },
  nutri: { k: '栄養のたね', en: 'NUTRITION', bg: '#ffd23f', bg2: '#ff8c42', paper: '#fffbe6', ink: '#b35a10' },
};
function packTheme(id) { const p = { ...PACK[id] }; if (id === 'season') { const s = SEASON_PACK[nowSeason()]; p.bg = s[0]; p.bg2 = s[1]; p.mark = s[2]; p.k = `${SEASON[nowSeason()]}の旬のたね`; } return p; }
RENDER.sGacha = () => {
  loadThree(); // 3D演出の部品を先に読み込んでおく
  $('#gVe').textContent = fmtVe(save.ve);
  const tabs = $('#gTabs'); tabs.innerHTML = '';
  GACHA.forEach(ga => { const pt = packTheme(ga.id), b = document.createElement('button'); b.className = gSel === ga.id ? 'on' : ''; b.style.setProperty('--c', pt.bg2);
    b.innerHTML = `<i style="background:linear-gradient(135deg,${pt.bg},${pt.bg2})"></i>${ga.name}`; b.onclick = () => { gSel = ga.id; se(600); RENDER.sGacha(); }; tabs.appendChild(b); });
  const ga = GACHA.find(x => x.id === gSel), pool = ga.pool().sort((a, b) => b.w - a.w), pt = packTheme(ga.id), pus = pool.filter(x => x.pu).map(x => x.id);
  // 主役（いちばんレアな野菜）＋わき役3つ
  const byR = pool.map(x => x.id).sort((a, b) => RAR.indexOf(V[b].rarity) - RAR.indexOf(V[a].rarity));
  const hero = byR[0], subs = byR.slice(1, 4), hv = hero && V[hero];
  const bn = $('#gBanner'); bn.className = 'gBanner pack' + (pt.gold ? ' gold' : ''); bn.style.cssText = `--b1:${pt.bg};--b2:${pt.bg2};--paper:${pt.paper};--pink:${pt.ink}`;
  bn.innerHTML = hero ? `<div class="pkTop"></div>
    <div class="pkHead"><span class="pkEn">${pt.en}</span><h3>${pt.mark ? pt.mark + ' ' : ''}${pt.k}</h3></div>
    ${pt.ribbon ? '<div class="pkRibbon"><span>PICK UP</span></div>' : ''}
    <div class="pkArt"><div class="pkSun"></div><div class="pkField"></div>
      <div class="pkHero"><img src="${icon(hero)}" alt=""><i class="holo" style="-webkit-mask:url('${icon(hero)}') center/contain no-repeat;mask:url('${icon(hero)}') center/contain no-repeat"></i></div>
      <div class="pkSubs">${subs.map((id, i) => `<img src="${icon(id)}" alt="" style="animation-delay:${i * .4}s">`).join('')}</div></div>
    <div class="pkLabel"><div><span class="rar ${hv.rarity}">${hv.rarity}</span> <b>${hv.name}</b><small>${hv.skillName}：${VEGE_SKILLS[hv.skill]}</small></div>
      ${ga.id === 'premium' ? '<em class="pkRate">SR以上確定</em>' : ga.id === 'pickup' ? '<em class="pkRate">地域限定</em>' : ''}</div>
    <p class="pkDesc">${ga.desc()}${pus.length ? `<br><span class="nw">★今日のピックアップ</span>：${pus.map(id => `<span class="nw">${V[id].name}</span>`).join('・')}<br><span class="nw">（2倍出やすい／</span><span class="nw">毎日13:01に入れ替わり）</span>` : ''}${ga.id !== 'premium' ? '<br><span class="nw">10回まくと</span><span class="nw">SR以上が1つ確定！</span>' : ''}</p>` : `<p class="pkDesc">いまは出る野菜がありません</p>`;
  $('#bPull1').innerHTML = `<b>1回まく</b><span><i class="ve"></i>${fmt(ga.cost)}</span>`; $('#bPull10').innerHTML = `<b>10回まく<small>1割引き・SR以上1つ確定</small></b><span><i class="ve"></i>${fmt(cost10(ga))}</span>`;
  $('#bPull1').className = 'pullBtn'; $('#bPull10').className = 'pullBtn ten';
  $('#bPull1').disabled = save.ve < ga.cost || !pool.length; $('#bPull10').disabled = save.ve < cost10(ga) || !pool.length;
  $('#bRates').onclick = () => { se(600); ratesModal(ga); };
};

/* ---- 「出る野菜と確率」ポップ（12/09）：3ページ。上のラベルか左右スワイプで切りかえ、右上の×で閉じる ---- */
function ratesModal(ga, page = 0) {
  const list = ga.list(), full = ga.full(), pool = ga.pool(), tot = full.reduce((a, x) => a + x.w, 0) || 1, pct = w => (w / tot * 100).toFixed(2) + '%';
  const base = byRarity([...list, ...ITEM_ENT], ga.rates, []), btot = base.reduce((a, x) => a + x.w, 0) || 1; // ページ1：ピックアップの2倍が無いとした基本の確率（アイテムも同じレア度に入る）
  const cnt = xs => { const nv = xs.filter(x => !isItemId(x.id)).length, ni = xs.length - nv; return `${nv ? `野菜${nv}種` : ''}${nv && ni ? '＋' : ''}${ni ? `アイテム${ni}種` : ''}`; };
  const rows1 = RAR.slice().reverse().map(r => { const xs = base.filter(x => rarOf(x.id) === r); return xs.length ? `<tr><td><span class="rar ${r}">${r}</span></td><td>${cnt(xs)}</td><td class="pc">${(xs.reduce((a, x) => a + x.w, 0) / btot * 100).toFixed(2)}%</td></tr>` : ''; }).join('');
  const hi = full.filter(x => isSRup(x.id)), htot = hi.reduce((a, x) => a + x.w, 0) || 1;
  const rowsHi = ['UR', 'SSR', 'SR'].map(r => { const xs = hi.filter(x => rarOf(x.id) === r); return xs.length ? `<tr><td><span class="rar ${r}">${r}</span></td><td>${cnt(xs)}</td><td class="pc">${(xs.reduce((a, x) => a + x.w, 0) / htot * 100).toFixed(2)}%</td></tr>` : ''; }).join('');
  const p1 = `<table class="rmT">${rows1}</table><p class="rmNote">アイテムも​野菜と​同じように​レア度が​あり、​そのレア度の​確率の​中から​出ます。<br>★ピックアップの​野菜は、​この確率より​出やすく​なります（2倍）</p>` +
    (ga.id === 'premium' ? '<p class="rmBox">このガチャは​SR以上​だけが​出ます</p>' : hi.length ? `<div class="rmBox"><b>10回まくと、​SR以上が​1つ確定！</b><br><small>9個目までに​SR以上が​出なかったときは、​10個目が​SR以上に​なります</small><div class="rmSub">確定で​出るときの​確率</div><table class="rmT">${rowsHi}</table></div>` : '');
  const pus = pool.filter(x => x.pu).sort((a, b) => RAR.indexOf(V[b.id].rarity) - RAR.indexOf(V[a.id].rarity));
  const p2 = pus.length ? `${pus.map(x => `<div class="rmPu"><img src="${icon(x.id)}" alt=""><div><span class="rar ${V[x.id].rarity}">${V[x.id].rarity}</span> <b>${V[x.id].name}</b></div><span class="pc">${pct(x.w)}</span></div>`).join('')}<p class="rmNote">同じ​レア度の​ほかの​野菜より​2倍​出やすい／​毎日13:01に​入れ替わり</p>`
    : '<p class="rmNote" style="text-align:center">このガチャには​ピックアップは​ありません</p>';
  const all = full.slice().sort((a, b) => RAR.indexOf(rarOf(b.id)) - RAR.indexOf(rarOf(a.id)) || b.w - a.w);
  const p3 = `<table class="rmT all">${all.map(x => { const it = isItemId(x.id) ? itemOf(x.id.slice(5)) : null, r = rarOf(x.id);
    return `<tr><td><span class="rar ${r}">${r}</span></td><td>${it ? `<img src="${itemIcon(it.id)}" alt="">${it.nm} <b class="itTag">アイテム</b>` : `<img src="${icon(x.id)}" alt="">${V[x.id].name}${x.pu ? ' <b class="puTag">★PU</b>' : ''}`}</td><td class="pc">${pct(x.w)}</td></tr>`; }).join('')}</table>`;
  const LAB = ['レア度ごとの確率', 'ピックアップ', '1つずつの確率'], PG = [p1, p2, p3];
  openModal(`<div class="rmHead"><h3>出る野菜と確率</h3><button class="rmX" aria-label="とじる">×</button></div><div class="rmGa">${ga.name}ガチャ（${pool.length}種）</div>
    <div class="rmTabs">${LAB.map((l, i) => `<button data-p="${i}">${l}</button>`).join('')}</div><div class="rmPages"><div class="rmTrack">${PG.map(h => `<div class="rmPage">${h}</div>`).join('')}</div></div><div class="rmDots">${LAB.map(() => '<i></i>').join('')}</div>`);
  const body = $('#modalBody'); body.classList.add('rm');
  const go = k => { page = Math.max(0, Math.min(2, k)); body.querySelector('.rmTrack').style.transform = `translateX(${-page * 100}%)`;
    body.querySelectorAll('.rmTabs button').forEach((b, i) => b.classList.toggle('on', i === page)); body.querySelectorAll('.rmDots i').forEach((d, i) => d.classList.toggle('on', i === page)); };
  body.querySelectorAll('.rmTabs button').forEach(b => b.onclick = () => { se(600); go(+b.dataset.p); });
  body.querySelector('.rmX').onclick = () => { se(500); closeModal(); };
  const pg = body.querySelector('.rmPages'); let sx = null, sy = 0;
  pg.addEventListener('touchstart', e => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
  pg.addEventListener('touchend', e => { if (sx === null) return; const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy; sx = null; if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.3) { se(600); go(page + (dx < 0 ? 1 : -1)); } });
  go(page);
}
// まく前の確認（誤タップで引かないように）
function confirmPull(n) {
  const ga = GACHA.find(x => x.id === gSel), price = n === 10 ? cost10(ga) : ga.cost; if (pulling || save.ve < price) return;
  se(600);
  openModal(`<h3>${ga.name}ガチャを​${n}回​まきますか？</h3><p style="text-align:center"><b><i class="ve"></i>${fmt(price)}</b> つかいます<br><small>（いま <i class="ve"></i>${fmtVe(save.ve)} → <i class="ve"></i>${fmtVe(save.ve - price)}）</small></p>${n === 10 && ga.id !== 'premium' ? '<p style="text-align:center;font-size:13px">SR以上が​1つ確定！</p>' : ''}
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><button class="btn" id="cpNo">やめる</button><button class="btn orange" id="cpYes">まく！</button></div>`);
  $('#cpNo').onclick = () => { se(500); closeModal(); };
  $('#cpYes').onclick = () => { closeModal(); pull(n); };
}
/* ---- 3Dガチャ演出 ----
 * ディズニー12原則：ステージング（夜の畑・鉢だけに光）／予備動作（種がふるえて、ぐっとつぶれる）／つぶしと伸ばし（飛び出す種）／
 * スローイン・スローアウト（カメラの寄り）／アーク（弧を描いて飛ぶ）／副次アクション（まわる光の粒）／フォロースルー（出てきた野菜の揺れ戻り）／
 * タイミングと誇張（レア度が高いほど「ため」が長く、光の色が段階的に変わる） */
const RCOL = ['#ffffff', '#7fc3ff', '#d38bff', '#ffcf33', '#ff7ad1'];
// ガチャごとのセリフ（ためが1段階進むごとに次のセリフ）
const G_MSG = {
  normal: ['たねをまいています…', 'あれ…光った！', '芽がふくらんできた…！？', 'すごい力を感じる…！！', 'とんでもない野菜の予感…！！！'],
  pickup: ['地球儀をまわしています…', 'ある地域が光った！', '名産の香りがする…！？', 'その土地の宝もの…！！', '伝説の名産品の予感…！！！'],
  premium: ['黄金のたねを置いています…', '金色にかがやいた！', 'まばゆい光…！？', '宝物庫のいちばん奥から…！！', '伝説の黄金野菜…！！！'],
  nutri: ['栄養をはかっています…', 'ビタミンが集まってきた！', 'カロテンも合流…！？', '栄養満点の予感…！！', 'スーパーフード級…！！！'],
  spring: ['春風が吹いています…', '花びらが舞った！', 'つぼみがふくらむ…！？', '満開の予感…！！', '桜吹雪の大当たり…！！！'],
  summer: ['お日さまが照っています…', 'ひまわりが揺れた！', '入道雲がわいてきた…！？', '夏の太陽がまぶしい…！！', '真夏の大収穫…！！！'],
  autumn: ['落ち葉が舞っています…', 'もみじが赤くなった！', '実りの音がする…！？', '大豊作の予感…！！', '秋の味覚の王様…！！！'],
  winter: ['雪がふっています…', '雪の下で光った！', '霜がきらきら…！？', '寒さで甘くなってる…！！', '雪原の奇跡…！！！'],
};
const gTheme = gid => gid === 'season' ? nowSeason() : gid;
const TIER_MSG = ['たねをまいています…', 'あれ…光った！', '芽がふくらんできた…！？', 'すごい力を感じる…！！', 'とんでもない野菜の予感…！！！'];
let threeP = null;
function loadThree() {
  if (window.THREE) return Promise.resolve(true); if (threeP) return threeP;
  threeP = new Promise(res => { const sc = document.createElement('script'); sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js';
    sc.onload = () => res(!!window.THREE); sc.onerror = () => { threeP = null; res(false); }; document.head.appendChild(sc); setTimeout(() => res(!!window.THREE), 5000); });
  return threeP;
}
let pulling = false;
async function pull(n) {
  const ga = GACHA.find(x => x.id === gSel), pool = ga.pool(), price = n === 10 ? cost10(ga) : ga.cost; if (pulling || !pool.length || save.ve < price) return;
  let res = [];
  if (NET.on) { // 抽選はサーバーで
    pulling = true; $('#bPull1').disabled = $('#bPull10').disabled = true;
    try { const r = await rpc('vl_pull', { p_gacha: ga.id, p_n: n }); if (!r.ok) { toast(errMsg(r)); return; } applyState(r.state); res = r.results.map(x => x.item ? { item: x.item, lab: '倉庫へ' } : { id: x.id, lab: x.new ? 'NEW！' : '在庫＋1' }); }
    catch (e) { toast(errMsg()); return; } finally { pulling = false; RENDER.sGacha(); }
  } else {
    if (!spendVe(price)) return;
    const full = ga.full(), hi = full.filter(x => isSRup(x.id)), ids = [];
    for (let i = 0; i < n; i++) ids.push(i === 9 && hi.length && !ids.some(isSRup) ? draw(hi) : draw(full)); // 10連の10個目：SR以上がまだなければSR以上から（アイテムの間引きばさみもSR）
    ids.forEach(x => { if (isItemId(x)) { const it = x.slice(5); save.wh[it] = (save.wh[it] || 0) + 1; res.push({ item: it, lab: '倉庫へ' }); } else res.push({ id: x, lab: giveLocal(x) ? 'NEW！' : '在庫＋1' }); });
    persist(); RENDER.sGacha();
  }
  const best = Math.max(...res.map(rkOf)), topR = res.find(r => !r.item && rkOf(r) === best), top = topR ? topR.id : save.my;
  const th = gTheme(ga.id), ov = document.createElement('div'); ov.className = 'pullOv g3d'; ov.dataset.g = th; ov.style.setProperty('--gc', RCOL[0]);
  ov.innerHTML = `<canvas class="g3c"></canvas><div class="g3msg">${G_MSG[th][0]}</div><button class="g3skip">スキップ ›</button>`;
  $('#app').appendChild(ov); ac(); bgm('gacha');
  let done = false, stop = () => { };
  const reveal = () => { if (done) return; done = true; stop(); showPullResult(ov, res, best, th); };
  ov.querySelector('.g3skip').onclick = e => { e.stopPropagation(); reveal(); };
  loadThree().then(ok => { if (done) return; let r = null; if (ok) { try { r = gacha3D(ov, best, top, reveal, th); } catch (e) { r = null; } } stop = r || gacha2D(ov, best, reveal, th); });
}
function gacha2D(ov, best, end, th = 'normal') { // WebGLが使えないときの演出（ためはレア度で長くなる）
  ov.querySelector('.g3c').remove(); ov.insertAdjacentHTML('afterbegin', '<div class="seed"></div>');
  const sd = ov.querySelector('.seed'), msg = ov.querySelector('.g3msg'), C = 2.6 + .95 * best; let t = 0, tier = 0;
  const iv = setInterval(() => { t += .09; se(260 + t * 120, .05, 'square', .03); const nt = t < 1.65 ? 0 : Math.min(best, Math.floor((t - 1.65) / .95) + 1);
    if (nt !== tier) { tier = nt; msg.textContent = G_MSG[th][tier]; ov.style.setProperty('--gc', RCOL[tier]); se(500 + tier * 150, .2, 'triangle'); gTierFx(ov, tier); }
    sd.classList.toggle('glow', t > .5); if (t >= C) { clearInterval(iv); end(); } }, 90);
  return () => clearInterval(iv);
}
function gacha3D(ov, best, topId, end, th = 'normal') {
  const T = window.THREE, cv = ov.querySelector('.g3c'), w = ov.clientWidth, h = ov.clientHeight;
  const rd = new T.WebGLRenderer({ canvas: cv, antialias: true, alpha: true }); rd.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); rd.setSize(w, h, false);
  const sc = new T.Scene(), cam = new T.PerspectiveCamera(38, w / h, .1, 60);
  sc.fog = new T.Fog(0x0d1a0b, 7, 16);
  sc.add(new T.HemisphereLight(0xfff1cc, 0x23331a, .75)); const dl = new T.DirectionalLight(0xfff6e0, .7); dl.position.set(3, 6, 4); sc.add(dl);
  // 2026-12-09 夜：つや感。映りこみの景色（上が明るく地平線が光る）と、うしろからのふちの光で、立体の陰影とつやを出す
  try { sc.environment = envMap3D(rd); } catch (e) { }
  const rimL = new T.DirectionalLight(0xbfe0ff, .65); rimL.position.set(-3, 4, -5); sc.add(rimL);
  const pl = new T.PointLight(0xffffff, .4, 7); pl.position.set(0, 1.6, .8); sc.add(pl);
  const glowC = document.createElement('canvas'); glowC.width = glowC.height = 128; { const g = glowC.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.35, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); }
  const gtex = new T.CanvasTexture(glowC), objs = [];
  const add = (m) => { sc.add(m); objs.push(m); return m; };
  // 畑（地面）と畝
  const ground = add(new T.Mesh(new T.CircleGeometry(9, 48), new T.MeshStandardMaterial({ color: 0x3f6d2b, roughness: 1 }))); ground.rotation.x = -Math.PI / 2;
  const ridges = []; for (let i = -4; i <= 4; i++) { const ridge = add(new T.Mesh(new T.CylinderGeometry(.3, .3, 10, 12), new T.MeshStandardMaterial({ color: 0x5a3a20, roughness: 1 }))); ridge.rotation.z = Math.PI / 2; ridge.position.set(0, -.12, -2.2 - (i + 4) * .9); ridges.push(ridge); }
  // 植木鉢
  const potMat = new T.MeshPhysicalMaterial({ color: 0xc8643b, roughness: .4, clearcoat: .9, clearcoatRoughness: .12, envMapIntensity: .6, side: T.DoubleSide }); // 釉薬をかけたような鉢
  const pot = add(new T.Mesh(new T.CylinderGeometry(1, .74, 1, 40, 1, true), potMat)); pot.position.y = .5;
  const rim = add(new T.Mesh(new T.TorusGeometry(1.02, .1, 12, 48), potMat)); rim.rotation.x = Math.PI / 2; rim.position.y = 1;
  const soil = add(new T.Mesh(new T.CircleGeometry(.98, 40), new T.MeshStandardMaterial({ color: 0x4e321d, roughness: 1 }))); soil.rotation.x = -Math.PI / 2; soil.position.y = .93;
  // たね
  const seedMat = new T.MeshPhysicalMaterial({ color: 0x9a6a3c, roughness: .3, clearcoat: .7, clearcoatRoughness: .08, envMapIntensity: .35, emissive: 0x000000 }); // つやつやの種
  const seed = add(new T.Mesh(new T.SphereGeometry(.3, 32, 24), seedMat)); const SB = 1.2; seed.position.y = SB;
  const glow = add(new T.Sprite(new T.SpriteMaterial({ map: gtex, transparent: true, blending: T.AdditiveBlending, depthWrite: false, opacity: 0 }))); glow.scale.set(2.2, 2.2, 1);
  const flash = add(new T.Sprite(new T.SpriteMaterial({ map: gtex, transparent: true, blending: T.AdditiveBlending, depthWrite: false, opacity: 0 })));
  // まわる光の粒（副次アクション）
  const NP = 50 + best * 35, pp = new Float32Array(NP * 3), pg = new T.BufferGeometry(); pg.setAttribute('position', new T.BufferAttribute(pp, 3));
  const pm = new T.PointsMaterial({ size: .12, map: gtex, transparent: true, blending: T.AdditiveBlending, depthWrite: false, opacity: 0 }); add(new T.Points(pg, pm));
  const orb = Array.from({ length: NP }, () => ({ a: Math.random() * 6.28, r: .6 + Math.random() * 1.3, y: .9 + Math.random() * 2, s: .5 + Math.random() * 1.5, vx: 0, vy: 0, vz: 0 }));
  // 出てくる野菜（板にアイコンを貼る）
  const img = new Image(), vtex = new T.Texture(img); img.onload = () => { vtex.needsUpdate = true; }; img.src = icon(topId);
  const veg = add(new T.Sprite(new T.SpriteMaterial({ map: vtex, transparent: true }))); veg.visible = false;
  const col = new T.Color(), msg = ov.querySelector('.g3msg'), hooks = []; let SEEDC = 0x9a6a3c;
  /* ---- ガチャごとの舞台 ---- */
  const texOf = draw => { const c = document.createElement('canvas'); c.width = c.height = 64; draw(c.getContext('2d')); return new T.CanvasTexture(c); };
  const fall = (n, tex, size, spread, speed, sway) => { // 舞い落ちる粒（花びら・葉・雪・光）
    const a = new Float32Array(n * 3), g = new T.BufferGeometry(), d = []; for (let i = 0; i < n; i++) { a[i * 3] = (Math.random() - .5) * spread; a[i * 3 + 1] = Math.random() * 7; a[i * 3 + 2] = (Math.random() - .5) * spread - 1; d.push(Math.random() * 6); }
    g.setAttribute('position', new T.BufferAttribute(a, 3)); const m = new T.PointsMaterial({ size, map: tex, transparent: true, depthWrite: false, opacity: .95 }); add(new T.Points(g, m));
    hooks.push({ frame: (t, dt, s) => { const sp = speed * (1 + .35 * Math.max(0, s.tier)) * (s.popped ? 1.8 : 1); for (let i = 0; i < n; i++) { a[i * 3 + 1] -= sp * dt; a[i * 3] += Math.sin(t * 1.7 + d[i]) * sway * dt; if (a[i * 3 + 1] < 0) a[i * 3 + 1] = 7; } g.attributes.position.needsUpdate = true; } });
    return m; };
  if (th === 'pickup') { // 地域ピックアップ：地球儀が回って、光った場所から種がやってくる
    const gc = document.createElement('canvas'); gc.width = 256; gc.height = 128; const gg = gc.getContext('2d'); gg.fillStyle = '#3a8fd6'; gg.fillRect(0, 0, 256, 128);
    gg.fillStyle = '#6cc04a'; [[40, 40, 26, 18], [70, 70, 14, 26], [130, 38, 30, 16], [150, 70, 16, 22], [200, 45, 24, 20], [222, 90, 14, 10], [205, 30, 6, 10]].forEach(([x, y, rx, ry]) => { gg.beginPath(); gg.ellipse(x, y, rx, ry, .3, 0, 7); gg.fill(); });
    gg.fillStyle = '#ffd23f'; gg.beginPath(); gg.arc(212, 34, 5, 0, 7); gg.fill();
    const globe = add(new T.Mesh(new T.SphereGeometry(1.15, 40, 28), new T.MeshStandardMaterial({ map: new T.CanvasTexture(gc), roughness: .6 }))); globe.position.set(0, 3.2, -6); globe.scale.setScalar(1.3); globe.material.fog = false;
    const ring = add(new T.Mesh(new T.TorusGeometry(1.32, .05, 8, 60), new T.MeshStandardMaterial({ color: 0xd9a441, metalness: .6, roughness: .3 }))); ring.position.copy(globe.position); ring.scale.setScalar(1.3); ring.material.fog = false; ring.rotation.y = Math.PI / 2;
    const pin = add(new T.Sprite(new T.SpriteMaterial({ map: gtex, transparent: true, blending: T.AdditiveBlending, depthWrite: false, opacity: 0 }))); pin.position.set(0, 3.2, -4.4);
    hooks.push({ frame: (t, dt, s) => { const slow = s.popped ? 0 : Math.max(.2, 6 - t * 1.6); globe.rotation.y += dt * slow; globe.rotation.z = .4;
      pin.material.color.copy(col); pin.material.opacity = s.tier >= 0 ? .5 + .4 * Math.sin(t * 8) : 0; pin.scale.setScalar(.6 + .25 * Math.max(0, s.tier)); } });
  } else if (th === 'premium') { // プレミアム：紫の宝物庫、金の台座と金の輪
    ground.material.color.set(0x2a1a4a); ridges.forEach(r => r.visible = false); pot.visible = rim.visible = soil.visible = false; SEEDC = 0xd4a020;
    seedMat.metalness = .3; seedMat.roughness = .3; seedMat.emissive.set(0x3a2400);
    const gold = new T.MeshStandardMaterial({ color: 0xffc83d, metalness: .85, roughness: .25, emissive: 0x3a2400 });
    const ped = add(new T.Mesh(new T.CylinderGeometry(.9, 1.1, .9, 8), gold)); ped.position.y = .45;
    const top = add(new T.Mesh(new T.CylinderGeometry(1.05, .95, .12, 8), gold)); top.position.y = .96;
    const rings = [0, 1, 2].map(i => { const r = add(new T.Mesh(new T.TorusGeometry(.75 + i * .28, .035, 8, 64), gold)); r.position.y = 1.25; return r; });
    for (let i = 0; i < 6; i++) { const p = add(new T.Mesh(new T.CylinderGeometry(.18, .22, 4, 12), new T.MeshStandardMaterial({ color: 0x4b3380, roughness: .6 }))); const a = Math.PI * (1.1 + i * .16); p.position.set(Math.cos(a) * 4.6, 2, Math.sin(a) * 3 - 2.5); }
    fall(40 + best * 25, texOf(g => { g.fillStyle = '#ffe27a'; g.beginPath(); for (let j = 0; j < 8; j++) { const a = j * Math.PI / 4, r = j % 2 ? 8 : 30; g.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r); } g.fill(); }), .22, 9, .6, .4);
    hooks.push({ frame: (t, dt, s) => rings.forEach((r, i) => { r.rotation.x = Math.sin(t * (1 + i * .3)) * 1.2 + i; r.rotation.y = t * (1.5 + i * .7) * (1 + .4 * Math.max(0, s.tier)); r.visible = !s.popped; }) });
  } else if (th === 'nutri') { // 栄養素：栄養の玉がまわりながら、1段階ごとに種へ合体する
    const NC = [0xf6b21a, 0xff8c42, 0x8a6a3a, 0x7fc3ff, 0xe63946], NN = ['C', 'β', '繊', 'K', 'Fe'];
    const balls = NC.map((c, i) => { const m = add(new T.Mesh(new T.SphereGeometry(.2, 24, 16), new T.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: .35, roughness: .3 })));
      const lab = add(new T.Sprite(new T.SpriteMaterial({ map: texOf(g => { g.fillStyle = '#fff'; g.font = '900 34px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(NN[i], 32, 34); }), transparent: true, depthTest: false })));
      lab.scale.setScalar(.32); return { m, lab, a: i / NC.length * Math.PI * 2, gone: false, mt: 0 }; });
    hooks.push({ tier: k => { if (k > 0 && balls[k - 1]) balls[k - 1].gone = true; },
      frame: (t, dt, s) => balls.forEach((b, i) => { b.a += dt * (1.4 + .3 * Math.max(0, s.tier));
        if (b.gone || s.popped) b.mt = Math.min(1, b.mt + dt * 2.5); const r = 1.35 * (1 - EZ.in(b.mt));
        b.m.position.set(Math.cos(b.a) * r, SB + .3 + Math.sin(b.a * 2) * .25 * (1 - b.mt), Math.sin(b.a) * r); b.m.scale.setScalar(1 - b.mt * .9); b.m.visible = b.mt < 1;
        b.lab.position.copy(b.m.position); b.lab.visible = b.m.visible; }) });
    ground.material.color.set(0x5d8f3a);
  } else if (['spring', 'summer', 'autumn', 'winter'].includes(th)) { // 旬の季節：季節の粒が舞う
    const S = { spring: { g: 0x6fb04a, draw: g => { g.fillStyle = '#ffb3cf'; g.beginPath(); g.ellipse(32, 32, 26, 14, .6, 0, 7); g.fill(); g.fillStyle = '#ff8fb3'; g.beginPath(); g.ellipse(32, 32, 10, 5, .6, 0, 7); g.fill(); } },
      summer: { g: 0x5fb040, draw: g => { g.fillStyle = '#ffe14d'; for (let j = 0; j < 10; j++) { g.save(); g.translate(32, 32); g.rotate(j * .628); g.beginPath(); g.ellipse(0, -18, 6, 12, 0, 0, 7); g.fill(); g.restore(); } g.fillStyle = '#7a4a1a'; g.beginPath(); g.arc(32, 32, 10, 0, 7); g.fill(); } },
      autumn: { g: 0x8a6a2a, draw: g => { g.fillStyle = '#e8452c'; g.beginPath(); for (let j = 0; j < 10; j++) { const a = j * Math.PI / 5 - Math.PI / 2, r = j % 2 ? 12 : 28; g.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r); } g.fill(); } },
      winter: { g: 0xe8f2fb, draw: g => { const gr = g.createRadialGradient(32, 32, 0, 32, 32, 28); gr.addColorStop(0, '#fff'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); } } }[th];
    ground.material.color.set(S.g); if (th === 'winter') ridges.forEach(r => r.material.color.set(0xcfdbe6));
    fall(60 + best * 30, texOf(S.draw), th === 'summer' ? .34 : .26, 10, th === 'winter' ? .7 : 1, 1.2);
    if (th === 'summer') { const sun = add(new T.Sprite(new T.SpriteMaterial({ map: gtex, color: 0xfff0a0, transparent: true, blending: T.AdditiveBlending, depthWrite: false }))); sun.position.set(3.2, 5.5, -5); sun.scale.setScalar(4); }
  }
  // 12/09：全体を長く。はじめに種をまく（SOW）→ ため（1段ずつ .95秒）→ いちばん上の段で心臓の音 → つぶれて飛び出す
  const SOW = 1.1, T1 = 1.65, STEP_T = .95, C = 2.6 + STEP_T * best, A = .55, L = .55, POP = C + A + L, HOLD = 1.4;
  let beatT = 0;
  let t = 0, last = performance.now(), raf = 0, tier = -1, popped = false, tick = 0;
  let hitStop = 0;
  const setTier = k => { tier = k; if (k) hitStop = .07 + .02 * k; ov.style.setProperty('--vg', (.25 + .12 * k).toFixed(2)); // 段階が上がった瞬間に少し止める（誇張）＋まわりを暗く（ステージング） col.set(RCOL[k]); msg.textContent = G_MSG[th][k]; hooks.forEach(h => h.tier && h.tier(k)); msg.classList.remove('bump'); void msg.offsetWidth; msg.classList.add('bump'); ov.style.setProperty('--gc', RCOL[k]);
    if (k) { se(440 * Math.pow(2, k / 4), .25, 'triangle', .07); setTimeout(() => se(660 * Math.pow(2, k / 4), .3, 'triangle', .06), 90); gTierFx(ov, k); } };
  const frame = now => {
    let dt = Math.min(.05, (now - last) / 1000); last = now; raf = requestAnimationFrame(frame); if (hitStop > 0) { hitStop -= dt; dt = 0; } t += dt;
    // カメラ：ゆっくり寄る（スローイン・スローアウト）。飛び出す前はぐっと引いて（予備動作）、飛び出すと一気に寄る
    const cu = EZ.inOut(clamp01(t / (POP + .2))), back = t > C && t < POP + .3 ? .7 * EZ.inOut(clamp01((t - C) / A)) * (1 - EZ.out(clamp01((t - C - A) / (L + .3)))) : 0; cam.position.set(Math.sin(t * .25) * .5, 3.6 - cu * .9 + back * .3, 10.5 - cu * 4 + back); cam.lookAt(0, 1.3 + (popped ? .9 : 0) * EZ.out(clamp01((t - POP) / .5)), 0);
    if (t < SOW) { // 種まき：空から種が落ちてきて、鉢にぽすっと入る
      if (tier < 0) setTier(0);
      const u = t / SOW, fallU = clamp01(u / .7), y = SB + 3.6 * (1 - EZ.in(fallU)), bnc = u > .7 ? Math.sin((u - .7) / .3 * Math.PI) * .25 * (1 - (u - .7) / .3) : 0;
      seed.position.set(0, y + bnc, 0); seed.rotation.z = (1 - fallU) * 4; const sq = u > .7 && u < .8 ? 1 - (u - .7) * 3 : 1; seed.scale.set(1 + (1 - sq) * .8, 1.3 * sq, 1 + (1 - sq) * .8);
      if (fallU >= 1 && !seed.userData.landed) { seed.userData.landed = 1; se(180, .12, 'sine', .12); se(90, .2, 'sine', .1); }
    } else if (t < C) { // ため：段階的に色が変わり、ふるえが強くなる
      const k = t < T1 ? 0 : Math.min(best, Math.floor((t - T1) / STEP_T) + 1); if (k !== tier) setTier(k);
      if (k === best && best > 0 && (beatT -= dt) <= 0) { beatT = .55; se(70, .12, 'sine', .22); setTimeout(() => se(60, .14, 'sine', .18), 140); ov.classList.remove('beat'); void ov.offsetWidth; ov.classList.add('beat'); } // 心臓の音
      const amp = .05 + .045 * tier + .03 * ((t % STEP_T) / STEP_T), f = 16 + tier * 7;
      seed.rotation.z = Math.sin(t * f) * amp * 3; seed.position.set(Math.sin(t * f * 1.3) * amp * .4, SB, 0);
      const pulse = Math.exp(-((t % STEP_T) * 6)); seed.scale.set(1 + .12 * pulse, 1.3 - .16 * pulse, 1 + .12 * pulse);
      if ((tick += dt) > .11) { tick = 0; se(220 + t * 70, .04, 'square', .025); }
    } else if (t < C + A) { // 予備動作：ぐっとつぶれて止まる
      const u = EZ.inOut((t - C) / A); seed.rotation.z *= .8; seed.position.set(0, SB - .12 * u, 0); seed.scale.set(1 + .38 * u, 1.3 * (1 - .4 * u), 1 + .38 * u);
    } else if (t < POP) { // 飛び出す：伸びながら弧を描く
      const u = (t - C - A) / L; seed.position.set(Math.sin(u * Math.PI) * .25, SB - .12 + EZ.out(u) * 1.9, 0); seed.scale.set(.72, 1.3 * 1.55, .72); seed.rotation.y += dt * 18;
    } else if (!popped) { popped = true; seed.visible = false; veg.visible = true; se(880, .15); setTimeout(() => se(1320, .3), 110); if (best >= 3) setTimeout(() => se(1760, .4, 'triangle', .07), 220);
      orb.forEach(o => { const a = Math.random() * 6.28, b = Math.random() * 3.14; o.vx = Math.cos(a) * Math.sin(b) * (2 + Math.random() * 4); o.vy = Math.cos(b) * 3 + 2; o.vz = Math.sin(a) * Math.sin(b) * 3; o.x = 0; o.yy = SB + 1.8; o.z = 0; }); }
    seedMat.emissive.copy(col).multiplyScalar(tier < 0 ? 0 : .12 + .14 * tier + (t > C ? .2 : 0)); seedMat.color.set(SEEDC).lerp(col, .15 * Math.max(0, tier));
    glow.position.copy(seed.position); glow.material.color.copy(col); glow.material.opacity = popped ? 0 : Math.min(1, .25 + .17 * Math.max(0, tier) + (t > C ? .3 : 0)); glow.scale.setScalar(1.8 + .5 * Math.max(0, tier) + Math.sin(t * 9) * .15);
    pl.color.copy(col); pl.intensity = popped ? 1.6 : .4 + .5 * Math.max(0, tier);
    pm.color.copy(col); pm.opacity = popped ? Math.max(0, 1 - (t - POP) / 1.2) : Math.min(.9, .25 + .16 * Math.max(0, tier));
    for (let i = 0; i < NP; i++) { const o = orb[i];
      if (!popped) { o.a += dt * o.s * (1 + Math.max(0, tier) * .6); pp[i * 3] = Math.cos(o.a) * o.r; pp[i * 3 + 1] = o.y + Math.sin(o.a * 2) * .1; pp[i * 3 + 2] = Math.sin(o.a) * o.r; }
      else { o.vy -= 5 * dt; o.x += o.vx * dt; o.yy += o.vy * dt; o.z += o.vz * dt; pp[i * 3] = o.x; pp[i * 3 + 1] = o.yy; pp[i * 3 + 2] = o.z; } }
    pg.attributes.position.needsUpdate = true;
    if (popped) { const u = t - POP;
      flash.position.set(0, SB + 1.8, 0); flash.material.color.copy(col); flash.material.opacity = Math.max(0, 1 - u * 2.2); flash.scale.setScalar(1 + u * 14);
      // 野菜：ぽんと出て（はね返るように大きくなり）、つぶれと伸びで揺れ戻る
      const sz = 1.7 * EZ.back(clamp01(u / .45)), wob = .22 * Math.exp(-u * 4) * Math.cos(u * 20);
      veg.scale.set(sz * (1 + wob), sz * (1 - wob), 1); veg.position.set(0, SB + 1.9 + Math.sin(u * 3) * .05, 0); veg.material.rotation = .14 * Math.exp(-u * 3) * Math.sin(u * 13); // ゆれ戻り（フォロースルー）
      if (u > HOLD + (best >= 3 ? .5 : 0)) { end(); return; } }
    hooks.forEach(h => h.frame && h.frame(t, dt, { tier, popped, C, POP }));
    rd.render(sc, cam);
  };
  raf = requestAnimationFrame(frame);
  return () => { cancelAnimationFrame(raf); objs.forEach(o => { o.geometry && o.geometry.dispose(); o.material && o.material.dispose(); }); gtex.dispose(); vtex.dispose(); rd.dispose(); };
}
// 段階が上がったとき：画面がぴかっと光って揺れる
function gTierFx(ov, k) { if (!k) return; ov.classList.remove('tierUp'); void ov.offsetWidth; ov.classList.add('tierUp'); ov.style.setProperty('--shk', (3 + k * 2) + 'px'); }
const isNewLab = r => !r.item && r.lab === 'NEW！';
const skillHtml = v => `<div class="newSk"><span class="newChip">NEW</span><b>${v.skillName}</b><span>${VEGE_SKILLS[v.skill] || ''}</span></div>`;
/* 結果：SSR以上は全画面のお日さま演出 → カード。
 * 10連：裏向きの10枚を1枚ずつめくる。レア度が高いほど「ため」てからめくる（N 0／R .35／SR .9／SSR 1.5／UR 2.2秒）。タップで早送り。とじるは最後だけ */
const FLIP_CHARGE = [0, .35, .9, 1.5, 2.2];
// カードに宝石ときらきらをつける（2026-12-09 夜）
function luxify(root) {
  root.querySelectorAll('.pullCard,.mc .mcFace').forEach(el => { if (el.querySelector(':scope > .gem')) return; const k = +(((el.closest('.mc') || el).className.match(/\br(\d)\b/)) || [0, 0])[1];
    ['tl', 'tr', 'bl', 'br'].concat(k >= 2 ? ['tc'] : []).forEach(p => el.insertAdjacentHTML('beforeend', `<i class="gem ${p}"></i>`));
    for (let i = 0; i < (k >= 2 ? 2 + k : 0); i++) el.insertAdjacentHTML('beforeend', `<i class="twk" style="left:${8 + Math.random() * 80}%;top:${6 + Math.random() * 80}%;animation-delay:${(Math.random() * 2.4).toFixed(2)}s"></i>`); });
}
function showPullResult(ov, res, best, th = 'normal') {
  se(880, .15); setTimeout(() => se(1320, .25), 120);
  const finish = () => { ov.remove(); if (cur === 'sGacha') bgm('gachalist'); };
  const cards = () => {
    if (res.length === 1 && res[0].item) { // アイテム
      const it = itemOf(res[0].item);
      const ik = RAR.indexOf(ITEM_RAR[it.id]);
      ov.innerHTML = `<div class="flipWrap"><div class="pullCard flip r${ik}" style="--gc:${RCOL[ik]}"><span class="rar ${ITEM_RAR[it.id]}">${ITEM_RAR[it.id]}</span> <span class="rar itm">アイテム</span><img src="${itemIcon(it.id)}" alt=""><div class="nm">${it.nm}</div><div class="lab">倉庫に​入りました</div>
      <div class="nutPoint">${it.ds}<br><small>プレイの前に​えらぶと、​Veを​使わずに​倉庫から​1つ使います</small></div>
      <button class="btn main" id="pvClose" style="width:100%;margin-top:10px">とじる</button></div></div>`;
      zwWrap(ov); luxify(ov); ov.querySelector('#pvClose').onclick = finish; return;
    }
    if (res.length === 1) {
      const r = res[0], v = V[r.id], nw = isNewLab(r);
      ov.innerHTML = `<div class="flipWrap"><div class="pullCard flip r${RAR.indexOf(v.rarity)}" style="--gc:${RCOL[RAR.indexOf(v.rarity)]}">${nw ? '<span class="newBadge">NEW</span>' : ''}<span class="rar ${v.rarity}">${v.rarity}</span><img src="${icon(r.id)}" alt=""><div class="nm">${v.name}</div>${nw ? skillHtml(v) : `<div class="lab">${r.lab}</div>`}
      <div class="nutPoint">🥕 <b>栄養ポイント</b><br>${nutPoint(v)}</div><div class="nutPoint">原産：${v.origin}／旬：${seasonText(v)}／栽培期間：${v.grow}</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px"><button class="btn" id="pvDetail">図鑑で見る</button><button class="btn main" id="pvClose">とじる</button></div></div></div>`;
      luxify(ov); ov.querySelector('#pvDetail').onclick = () => { finish(); openDetail(r.id); };
      ov.querySelector('#pvClose').onclick = finish; return;
    }
    ov.innerHTML = `<div class="multi seq">${res.map((r, i) => { const k = rkOf(r); if (r.item) { const it = itemOf(r.item), ir = ITEM_RAR[r.item]; return `<div class="mc r${k}" style="--gc:${RCOL[k]}"><div class="mcIn"><div class="mcBack"></div><div class="mcFace"><span class="rar ${ir}">${ir}</span><span class="rar itm sm">アイテム</span><img src="${itemIcon(it.id)}" alt="">${itNm(it.id)}<br><span style="color:var(--leafD)">倉庫へ</span></div></div></div>`; } return `<div class="mc r${k}" style="--gc:${RCOL[k]}"><div class="mcIn"><div class="mcBack"></div><div class="mcFace">${isNewLab(r) ? '<span class="newChip sm">NEW</span>' : ''}<span class="rar ${V[r.id].rarity}">${V[r.id].rarity}</span><img src="${icon(r.id)}" alt="">${V[r.id].name}<br><span style="color:var(--carrotD)">${isNewLab(r) ? '' : r.lab}</span></div></div></div>`; }).join('')}</div>
      <div class="mcNew"></div><div class="mcFoot"><span class="mcHint">タップで​はやおくり</span><button class="btn main hidden" id="pvClose" style="width:60%">とじる</button></div>`;
    luxify(ov);
    const els = [...ov.querySelectorAll('.mc')]; let i = 0, tm = null, fast = false;
    let ended = false;
    const end = () => { if (ended) return; ended = true;
      ov.querySelector('.mcHint').remove(); const cb = ov.querySelector('#pvClose'); cb.classList.remove('hidden'); cb.onclick = finish;
      const nws = res.filter(isNewLab).map(r => r.id).filter((id, j, a) => a.indexOf(id) === j);
      if (nws.length) ov.querySelector('.mcNew').innerHTML = `<div class="mcNewIn"><div class="mcNewH">はじめて​そだった​野菜</div>${nws.map(id => `<div class="mcNewR"><img src="${icon(id)}" alt=""><div><span class="rar ${V[id].rarity}">${V[id].rarity}</span> <b>${V[id].name}</b>${skillHtml(V[id])}</div></div>`).join('')}</div>`;
    };
    const flip = el => { el.classList.remove('charge'); el.classList.add('half'); setTimeout(() => { el.classList.add('fl'); el.classList.remove('half'); }, 170); // 横にちぢんで裏→表（3Dが使えない端末でも同じに見える）
      const k = +el.className.match(/r(\d)/)[1]; se(600 + k * 180, .12, 'triangle', .06); if (k >= 2) setTimeout(() => se(900 + k * 200, .25, 'triangle', .06), 90); };
    const next = () => {
      if (i >= els.length) { end(); return; }
      const el = els[i++], k = +el.className.match(/r(\d)/)[1], ch = fast ? 0 : FLIP_CHARGE[k];
      if (ch > 0) { el.classList.add('charge'); el.style.setProperty('--ch', ch + 's'); se(300 + k * 60, ch, 'sine', .03); }
      tm = setTimeout(() => { flip(el); tm = setTimeout(next, fast ? 40 : 280); }, ch * 1000);
    };
    ov.querySelector('.multi').onclick = () => { if (fast) return; fast = true; clearTimeout(tm); els.forEach(el => { if (!el.classList.contains('fl')) flip(el); }); i = els.length; end(); };
    tm = setTimeout(next, 350);
  };
  if (best >= 3) { // SSR・UR：お日さまの光と大きな文字
    const top = res.find(r => !r.item && rkOf(r) === best), v = V[top.id];
    ov.innerHTML = `<div class="sunBurst r${best} t-${th}" style="--gc:${RCOL[best]}"><div class="sbRays"></div><div class="sbBand"></div><img class="sbArt" src="${icon(top.id)}" alt=""><div class="sbBig">${v.rarity}</div><div class="sbStars">${'★'.repeat(best + 1).split('').map((c, i) => `<i style="animation-delay:${.5 + i * .12}s">${c}</i>`).join('')}</div><div class="sbName">${v.name}</div></div>`;
    se(1046, .2, 'triangle', .08); setTimeout(() => se(1568, .5, 'triangle', .08), 160);
    const go = () => { if (ov.isConnected && ov.querySelector('.sunBurst')) cards(); };
    ov.querySelector('.sunBurst').onclick = go; setTimeout(go, 2300);
  } else cards();
}
$('#bPull1').onclick = () => confirmPull(1);
$('#bPull10').onclick = () => confirmPull(10);

/* ========== ミッション ========== */
function missions(t) {
  return [
    { txt: `1プレイで${fmt(80000 * t)}点以上`, chk: r => r.score >= 80000 * t },
    { txt: `1プレイでボムを${5 + 3 * t}個出す`, chk: r => r.bombs >= 5 + 3 * t },
    { txt: `${9 + 3 * t}チェーン以上を出す`, chk: r => r.maxChain >= 9 + 3 * t },
    { txt: `1プレイでフィーバー${1 + t}回`, chk: r => r.feverCount >= 1 + t },
    { txt: `マイ野菜を1プレイで${20 + 15 * t}個消す`, chk: r => r.myCleared >= 20 + 15 * t },
    { txt: `スキルを1プレイで${1 + t}回使う`, chk: r => r.skillUses >= 1 + t },
    { txt: `ビタミンCが多い野菜（30mg以上）を1プレイで${30 + 20 * t}個消す`, nut: 1, chk: r => r.vcCleared >= 30 + 20 * t },
    { txt: `緑黄色野菜を1プレイで${50 + 30 * t}個消す`, nut: 1, chk: r => r.greenCleared >= 50 + 30 * t },
    { txt: `栄養クイズに${5 * t}問正解する`, nut: 1, quiz: 1, chk: () => save.quizTier >= 5 * t },
  ];
}
RENDER.sMission = () => {
  $('#mTitle').textContent = `ミッション ${save.mTier}枚目`;
  // 畑の区画：まだは芽、クリアすると野菜が実って「収穫」
  const g = $('#mGrid'), rel = REL(), done = save.mDone.filter(x => x).length; g.innerHTML = '';
  $('#mTitle').innerHTML = `ミッション ${save.mTier}枚目 <small class="mHarv">収穫 ${done}/9</small>`;
  missions(save.mTier).forEach((m, i) => { const d = document.createElement('div'), veg = rel[(i * 5 + save.mTier * 3) % rel.length].id;
    d.className = 'mcell plot' + (m.nut ? ' nut' : '') + (save.mDone[i] ? ' done' : '');
    d.innerHTML = `<div class="mSign">${esc(m.txt)}</div><div class="mCrop">${save.mDone[i] ? `<span class="mStamp">収穫！</span><img src="${icon(veg)}" alt="">` : '<i class="sprout"></i>'}</div>`;
    g.appendChild(d); });
};
// quiz=true：クイズを解き終えたときだけ（クイズのミッションだけ見る）。プレイのあとはクイズのミッションを見ない（リザルトに出さない。2026-12-09）
function checkMissions(r, quiz = false) {
  const cleared = []; const ms = missions(save.mTier);
  ms.forEach((m, i) => { if (!save.mDone[i] && !!m.quiz === quiz && m.chk(r)) { save.mDone[i] = 1; cleared.push(m.txt); } });
  let card = false;
  if (save.mDone.every(x => x)) { save.mTier++; save.mDone = [0, 0, 0, 0, 0, 0, 0, 0, 0]; save.quizTier = 0; card = true; }
  return { cleared, card };
}

/* ========== 栄養クイズ（quiz300.json から1回5問。解説は図つき。2026-12-09 作り直し：入手できる野菜だけ・1種類50問以上） ==========
 * 画面を開くたびに新しい5問で1問目から。報酬は5問終えたときだけ：正解数 0〜5 → 0/50/100/200/500/1500Ve */
let Q = null, QDATA = null, QCOL = {};
const QUIZ_PAY = [0, 50, 100, 200, 500, 1500];
const QCAT = { nutrition: '栄養', season: '旬', origin: '原産地', grow: '育つ日数', family: '仲間（科）', part: '食べる部分', trivia: '豆知識', name: '名前', eat: '食べ方・保存', grow2: '育ち方', history: '歴史' };
const qPlain = s => String(s ?? '').replace(/​/g, '');
// 文の区切り（U+200B）ごとに nowrap のかたまりにして、言葉の途中で折り返さないようにする（長すぎるかたまりはそのまま）
const qEsc = s => { const t = esc(s ?? ''); return t.includes('\u200b') ? t.split('\u200b').map(c => c.length <= 18 ? `<span class="nw">${c}</span>` : c).join('<wbr>') : t; };
let QNAME = null;
function qVeg(n, big, cls = '') {
  if (!QNAME) QNAME = Object.fromEntries(Object.values(V).map(v => [qPlain(v.name), v.id]));
  const id = QNAME[qPlain(n)];
  if (id) return `<span class="qv ${big ? 'big' : ''} ${cls}"><img src="${icon(id)}" alt="">${qEsc(n)}</span>`;
  const c = QCOL[qPlain(n)] || ['#9fd27a', '#fff'];
  return `<span class="qv ${big ? 'big' : ''} ${cls}"><i style="background:radial-gradient(circle at 35% 30%,${c[1]},${c[0]} 60%)"></i>${qEsc(n)}</span>`;
}
const QREGPOS = { med: [52, 35], eu: [50, 24], wa: [61, 36], ca: [68, 30], in: [71, 44], cn: [79, 34], jp: [88, 33], sea: [80, 52], af: [52, 55], la: [27, 60], sib: [78, 18], oc: [89, 78] };
const QREGN = { med: '地中海', eu: 'ヨーロッパ', wa: '西アジア', ca: '中央アジア', in: 'インド', cn: '中国', jp: '日本', sea: '東南アジア', af: 'アフリカ', la: '中南米', sib: 'シベリア', oc: 'オセアニア' };
const QPARTS = { root: '根', stem: '茎', ustem: '土の中の茎', leaf: '葉', bud: 'つぼみ', fruit: '実', seed: '種', petiole: '葉の柄', hypocotyl: '胚軸（根と茎のあいだ）', flower: '花', sprout: '芽' };
function qMap(f) {
  const main = f.hl_main || (f.hl || [])[0];
  const land = `<path d="M8 22q10-10 26-8 12 6 10 20-2 10-10 16 8 10 6 24-6 14-14 12-8-14-12-30-10-14-6-34z"/><path d="M44 18q20-10 52-4 6 10-4 18-8 2-10 10 4 10-6 14-10-2-12-10-8 6-16 2-4 12-8 22-6 12-12 4-6-16-4-30-4-8 6-12z"/><path d="M80 70q10-4 16 2 0 8-8 10-8-2-8-12z"/>`;
  const dots = Object.entries(QREGPOS).map(([k, [x, y]]) => { const on = (f.hl || []).includes(k), m = k === main; return `<circle cx="${x}" cy="${y}" r="${m ? 3.4 : on ? 2.4 : 1.4}" fill="${m ? '#e8452c' : on ? '#f0b429' : '#c9b99a'}" stroke="#fff" stroke-width=".6"/>` + (m || on ? `<text x="${x}" y="${y - 4.5}" font-size="3.6" text-anchor="middle" font-weight="800" fill="#2b2418">${QREGN[k]}</text>` : ''); }).join('');
  const pins = (f.pins || []).map(p => { const [x, y] = QREGPOS[p.reg] || [50, 50]; return `<text x="${x}" y="${y + 7}" font-size="3" text-anchor="middle" fill="#2b2418">${esc(qPlain(p.veg))}</text>`; }).join('');
  return `<div class="qmap"><svg viewBox="0 0 100 90" role="img" aria-label="原産地の地図"><rect width="100" height="90" rx="6" fill="#d8eef7"/><g fill="#efe6c8">${land}</g>${dots}${pins}</svg></div>` + (f.veg ? `<div class="qrowc">${qVeg(f.veg)} <b>${qEsc(f.label || '')}</b></div>` : '');
}
function qPart(f) {
  const h = f.part, on = k => k === h || (h === 'petiole' && k === 'leaf') || (h === 'hypocotyl' && k === 'hypo');
  const c = k => on(k) ? '#e8452c' : '#5a4a30', o = k => on(k) ? 1 : .3, fl = k => on(k) ? 'rgba(232,69,44,.25)' : 'none';
  return `<div class="qmap"><svg viewBox="0 0 220 160" role="img" aria-label="植物の部分の図"><rect y="92" width="220" height="68" fill="#d9b98f"/><g fill="none" stroke-width="4" stroke-linecap="round">
<path d="M110 92V32" stroke="${c('stem')}" opacity="${o('stem')}"/>
<path d="M110 62q-30-6-42-26 28 0 42 20" stroke="${c('leaf')}" opacity="${o('leaf')}" fill="${fl('leaf')}"/><path d="M110 74q30-6 44-24-30 0-44 18" stroke="${c('leaf')}" opacity="${o('leaf')}" fill="${fl('leaf')}"/>
<path d="M110 92v8" stroke="${c('hypo')}" opacity="${o('hypo')}" stroke-width="10"/>
<path d="M110 100q-4 30-2 52" stroke="${c('root')}" opacity="${o('root')}" stroke-width="${on('root') ? 9 : 4}"/><path d="M110 104q-14 18-28 26M110 106q14 16 26 22" stroke="#5a4a30" opacity=".3"/>
<path d="M110 98q20 2 34 10" stroke="${c('ustem')}" opacity="${o('ustem')}"/></g>
<ellipse cx="156" cy="114" rx="16" ry="11" fill="${on('ustem') ? '#e8452c' : '#5a4a30'}" opacity="${on('ustem') ? 1 : .25}"/>
<circle cx="110" cy="24" r="9" fill="${c('bud')}" opacity="${o('bud')}"/><circle cx="62" cy="62" r="7" fill="${c('fruit')}" opacity="${o('fruit')}"/><circle cx="55" cy="74" r="3.5" fill="${c('seed')}" opacity="${o('seed')}"/><circle cx="66" cy="75" r="3.5" fill="${c('seed')}" opacity="${o('seed')}"/>
<g font-size="10" font-weight="800" fill="#2b2418"><text x="124" y="22">つぼみ・花</text><text x="28" y="60">実</text><text x="28" y="80">種</text><text x="160" y="46">葉</text><text x="116" y="84">茎</text><text x="138" y="140">土の中の茎</text><text x="92" y="152">根</text></g></svg></div>
<div class="qrowc">${qVeg(f.veg)}<b>食べるのは​「${qEsc(QPARTS[h] || h)}」</b></div>`;
}
const M12 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const QF = {
  bar: f => { const vals = f.vals || [], mx = Math.max(...vals, 1); return f.items.map((n, i) => `<div class="qbrow ${qPlain(n) === qPlain(f.hl) ? 'hl' : ''}"><span>${qEsc(n)}</span><b><span style="width:${(vals[i] / mx * 100).toFixed(1)}%"></span></b><em>${Number(vals[i]).toLocaleString()}${qEsc(f.unit || '')}</em></div>`).join('') + (f.ratio ? `<div class="qratio">→ 約${f.ratio}倍</div>` : ''); },
  season: f => `<div class="qcal"><span></span>${M12.map(m => `<span>${m}</span>`).join('')}${f.items.map((n, i) => `<span class="nm ${qPlain(n) === qPlain(f.hl) ? 'hl' : ''}">${qEsc(n)}</span>` + M12.map(m => `<i class="${f.months[i].includes(m) ? 'on' : ''}"></i>`).join('')).join('')}</div>`,
  map: qMap, part: qPart,
  family: f => `<div class="qfam"><h4>${qEsc(f.fam)}</h4>${f.members.map(m => qVeg(m, false, qPlain(m) === qPlain(f.hl) ? 'hl' : '')).join('')}</div>`,
  timeline: f => { const mx = Math.max(...f.days); return f.items.map((n, i) => `<div class="qbrow tl ${qPlain(n) === qPlain(f.hl) ? 'hl' : ''}"><span>${qEsc(n)}</span><b><span style="width:${(f.days[i] / mx * 100).toFixed(1)}%"></span></b><em>${qEsc(f.labels[i])}</em></div>`).join(''); },
  table: f => `<table class="qtbl"><thead><tr>${f.head.map(h => `<th>${qEsc(h)}</th>`).join('')}</tr></thead><tbody>${f.rows.map(r => `<tr>${r.map(c => `<td>${qEsc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`,
  steps: f => `<div class="qsteps">${f.items.map(s => `<span>${qEsc(s)}</span>`).join('<i>→</i>')}</div>`,
  compare: f => `<div class="qcmp">${[f.a, f.b].map(x => `<div>${x.veg ? qVeg(x.veg) : `<b>${qEsc(x.label)}</b>`}<div>${qEsc(x.value)}</div></div>`).join('')}</div>`,
  molecule: f => `<div class="qmol"><svg viewBox="0 0 60 40" width="72" aria-hidden="true"><g stroke="#3E8E41" stroke-width="3" fill="#fff"><path d="M10 20h40M30 6v28"/><circle cx="10" cy="20" r="6"/><circle cx="50" cy="20" r="6"/><circle cx="30" cy="6" r="5"/><circle cx="30" cy="34" r="5"/><circle cx="30" cy="20" r="7" fill="#3E8E41"/></g></svg><div><b>${qEsc(f.name)}</b><div>多い​ところ：${qEsc(f.where)}</div></div></div>`,
  ox: f => `<div class="qox" style="color:${f.ok ? 'var(--leaf)' : 'var(--tomato)'}">${f.ok ? '〇' : '×'}</div>`,
  temp: f => { const lv = { '冷凍': 8, '冷蔵': 28, '野菜室': 40, '冷暗所': 58, '常温': 70 }[f.place] ?? 50, col = lv < 30 ? '#4dabf7' : '#e8452c'; return `<div class="qtemp"><svg viewBox="0 0 30 60" aria-hidden="true"><rect x="10" y="4" width="10" height="44" rx="5" fill="#fff" stroke="#e4dac2" stroke-width="2"/><rect x="12" y="${48 - lv * .55}" width="6" height="${lv * .55}" rx="3" fill="${col}"/><circle cx="15" cy="51" r="7" fill="${col}"/></svg>${f.veg ? qVeg(f.veg) : ''}<div><b style="font-size:19px">${qEsc(f.place)}</b>${f.deg ? `<div>${qEsc(f.deg)}</div>` : ''}</div></div>`; },
  veg: f => `<div class="qrowc">${qVeg(f.veg, true)}<b>${qEsc(f.label || '')}</b></div>`,
};
const qFig = f => { let body = ''; try { body = (QF[f.t] || (() => ''))(f); } catch (e) { body = ''; } return body ? `<div class="qfig">${f.cap ? `<div class="cap">${qEsc(f.cap)}</div>` : ''}${body}</div>` : ''; };
let qLoading = null;
function quizLoad() {
  if (QDATA) return Promise.resolve(QDATA);
  if (!qLoading) qLoading = Promise.all([fetch('quiz300.json').then(r => { if (!r.ok) throw 0; return r.json(); }), fetch('vegcol.json').then(r => r.ok ? r.json() : {}).catch(() => ({}))])
    .then(([q, c]) => { QDATA = q.filter(x => x && x.ops && x.ops.length >= 2); QCOL = c || {}; return QDATA; }).catch(e => { qLoading = null; throw e; });
  return qLoading;
}
// 5問をえらぶ：種類がかたよらないように（同じ種類は2問まで）、最近出た問題はなるべく避ける
function quizPick() {
  const seen = new Set(save.qSeen || []);
  // 公開中の地域の野菜（入手できる野菜）の問題だけを出す（2026-12-09）。新しい地域を公開すると、その野菜の問題も自動で出る
  const act = QDATA.filter(q => q.veg && V[q.veg] && isRel(V[q.veg]));
  let pool = act.filter(q => !seen.has(q.id)); if (pool.length < 30) { save.qSeen = []; pool = act.slice(); }
  const byCat = {}; shuffle(pool).forEach(q => (byCat[q.cat] = byCat[q.cat] || []).push(q));
  const cats = Object.keys(byCat), out = [], cnt = {};
  while (out.length < 5) {
    const ok = cats.filter(c => byCat[c].length && (cnt[c] || 0) < (out.length < cats.length ? 1 : 2)); const use = ok.length ? ok : cats.filter(c => byCat[c].length); if (!use.length) break;
    const w = use.map(c => byCat[c].length), tot = w.reduce((a, b) => a + b, 0); let r = Math.random() * tot, k = 0; while (r > w[k]) { r -= w[k]; k++; }
    const c = use[Math.min(k, use.length - 1)], L = byCat[c]; let j = L.findIndex(q => !out.some(o => o.veg === q.veg)); if (j < 0) j = L.length - 1; out.push(L.splice(j, 1)[0]); cnt[c] = (cnt[c] || 0) + 1; // 同じ野菜は1回に1問まで（なるべく）
  }
  save.qSeen = [...(save.qSeen || []), ...out.map(q => q.id)].slice(-150); persist();
  return out;
}
RENDER.sQuiz = () => { $('#qVe').textContent = fmtVe(save.ve); quizStart(); }; // 開くたびに新しい5問で1問目から
function quizStart() {
  const box = $('#quizBox'); Q = null; box.innerHTML = '<div class="qnum">問題を​よみこみ中…</div>';
  quizLoad().then(() => { if (cur !== 'sQuiz') return; Q = { i: 0, ok: 0, list: quizPick(), answered: false, done: false, paid: false }; quizRender(); })
    .catch(() => { if (cur !== 'sQuiz') return; box.innerHTML = '<div class="qtext">問題を​読みこめませんでした。<br>通信を​たしかめて​もう一度​ためしてください。</div><button class="btn main" id="qRetry">もう一度</button>'; $('#qRetry').onclick = () => quizStart(); });
}
async function quizFinish() {
  if (Q.paid) return; Q.paid = true; const amt = QUIZ_PAY[Q.ok] || 0;
  save.quizTier += Q.ok; // ミッションは最後まで解いたときだけ数える
  const m = checkMissions({}, true); persist();
  if (m.cleared.length) { gainReward('mission', m.cleared.length, 200 * m.cleared.length); toast(`ミッションクリア！ ${m.cleared[0]}`); }
  if (m.card) gainReward('card', 1, 1500);
  if (amt > 0) await gainReward('quiz', Q.ok, amt); else persist();
  if (cur === 'sQuiz') $('#qVe').textContent = fmtVe(save.ve);
}
function quizRender() {
  const box = $('#quizBox');
  if (Q.done) {
    const amt = QUIZ_PAY[Q.ok] || 0;
    box.innerHTML = `<div class="qres"><div class="qnum">けっか</div><div class="qstars">${[0, 1, 2, 3, 4].map(i => `<i class="${i < Q.ok ? 'on' : ''}"></i>`).join('')}</div><div class="qtext" style="text-align:center">5問中 <b>${Q.ok}</b> 問正解！<br><span class="qgain"><i class="ve"></i>${fmt(amt)} ゲット</span></div></div>
    <button class="btn main" id="qAgain">新しい5問に​ちょうせん</button><button class="btn" data-home>ホームへ</button>`;
    $('#qAgain').onclick = () => { se(700); quizStart(); }; box.querySelector('[data-home]').onclick = () => show('sHome'); return;
  }
  const q = Q.list[Q.i], ox = q.type === 'ox';
  box.innerHTML = `<div class="qhead"><span class="qnum">第${Q.i + 1}問 / 5</span><span class="qtag">${QCAT[q.cat] || ''}</span></div><div class="qtext">${qEsc(q.q)}</div>
  <div class="qopts ${ox ? 'ox' : ''}">${q.ops.map((o, i) => `<button class="qopt" data-i="${i}">${ox ? `<span class="qoxb">${qEsc(o)}</span>` : qEsc(o)}</button>`).join('')}</div><div id="qExp"></div>`;
  box.querySelectorAll('.qopt').forEach(b => b.onclick = () => {
    if (Q.answered) return; Q.answered = true; const ok = +b.dataset.i === q.ans;
    box.querySelectorAll('.qopt').forEach(x => { x.disabled = true; if (+x.dataset.i === q.ans) x.classList.add('ok'); });
    if (ok) { Q.ok++; se(880, .12); setTimeout(() => se(1175, .15), 100); } else { b.classList.add('ng'); se(220, .25, 'sawtooth', .05); }
    if (Q.i === 4) quizFinish();
    $('#qExp').innerHTML = `<div class="qexp"><div class="qjudge ${ok ? 'ok' : 'ng'}">${ok ? '〇 せいかい！' : '× ざんねん'}</div><p>${qEsc(q.exp)}</p><div class="qfigs">${(q.figs || []).map(qFig).join('')}</div>${q.src ? `<div class="qsrc">出典：${qEsc(q.src)}</div>` : ''}</div><button class="btn main" id="qNext" style="width:100%;margin-top:10px">${Q.i < 4 ? '次の問題' : '結果を見る'}</button>`;
    $('#qExp').scrollIntoView({ behavior: 'smooth', block: 'start' });
    $('#qNext').onclick = () => { se(600); Q.answered = false; if (Q.i < 4) Q.i++; else Q.done = true; quizRender(); box.closest('.scroll').scrollTop = 0; };
  });
}

/* ========== ランキング ==========
 * オンライン／フレンド：週間（日曜15:01リセット）・月間（8日15:01リセット）・自己ベスト（全期間）。サーバーで計算
 * 端末内：今までどおり（自分の記録／マイ野菜別） */
let rScope = 'online', rPer = 'week', rTab = 'all';
// 順位の見た目（12/09）：1〜3位は金・銀・銅の王冠、4〜10位は青、11〜30位は薄い黄色、31位から白
const rkCls = n => n === 1 ? 'g1' : n === 2 ? 'g2' : n === 3 ? 'g3' : n <= 10 ? 'top10' : n <= 30 ? 'top30' : '';
const rkNo = n => n <= 3 ? `<span class="no crown c${n}"><i>${n}</i></span>` : `<span class="no">${n}</span>`;
const RK_PAY = { month: [100000, 90000, 80000, 65000, 50000, 30000], week: [30000, 20000, 10000, 5000, 3000, 2000] };
function rankRewardModal() {
  const lab = ['1位', '2位', '3位', '4〜10位', '11〜30位', '31位から'], rk = [1, 2, 3, 4, 11, 31];
  openModal(`<div class="rmHead"><h3>ランキング報酬</h3><button class="rmX" aria-label="とじる">×</button></div>
    <div class="rwWho"><small>もらえる人</small><div>オンラインランキングの​<b>週間・月間</b>で、​その期間に​<b>5回以上​プレイ</b>した人</div></div>
    <table class="rwT"><thead><tr><th>順位</th><th>月間</th><th>週間</th></tr></thead><tbody>${lab.map((l, i) => `<tr class="${rkCls(rk[i])}"><td>${i < 3 ? `<span class="rwCr c${i + 1}"></span>` : ''}${l}</td><td><i class="ve"></i>${fmt(RK_PAY.month[i])}</td><td><i class="ve"></i>${fmt(RK_PAY.week[i])}</td></tr>`).join('')}</tbody></table>
    <ul class="rwNotes"><li>報酬は​ホームの​「受取箱」に​届きます​（更新のあと、​つぎに​ひらいたとき）</li><li>同じ点数なら、​あとから​その点数を​出した人が​上の順位</li><li>更新：週間は​毎週日曜15:01、​月間は​毎月8日15:01</li><li>フレンドランキング・​自己ベストは​報酬の​対象外</li></ul>`);
  $('#modalBody .rmX').onclick = () => { se(500); closeModal(); };
}
const jstText = iso => { if (!iso) return ''; const d = new Date(new Date(iso).getTime() + 9 * 3600e3); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}（${'日月火水木金土'[d.getUTCDay()]}）${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`; };
function tabRow(el, list, curv, set) { el.innerHTML = ''; list.forEach(([id, n]) => { const b = document.createElement('button'); b.className = curv === id ? 'on' : ''; b.textContent = n; b.onclick = () => { set(id); se(600); RENDER.sRank(); }; el.appendChild(b); }); }
RENDER.sRank = async () => {
  $('#bRankRw').onclick = () => { se(650); rankRewardModal(); };
  tabRow($('#rTabs'), [['online', 'オンライン'], ['friends', 'フレンド'], ['local', '端末内']], rScope, v => rScope = v);
  const L = $('#rList'), note = $('#rNote');
  if (rScope === 'local') {
    tabRow($('#rPer'), [['all', '自分の記録'], ['vege', 'マイ野菜別']], rTab, v => rTab = v); note.textContent = 'この端末で遊んだ記録'; $('#rElig').innerHTML = '';
    let rows = save.scores.slice();
    if (rTab === 'vege') { const m = {}; rows.forEach(s => { if (!m[s.my] || m[s.my].score < s.score) m[s.my] = s; }); rows = Object.values(m).sort((a, b) => b.score - a.score); }
    L.innerHTML = rows.length ? rows.slice(0, 20).map((s, i) => `<div class="rrow ${rkCls(i + 1)}">${rkNo(i + 1)}<img src="${icon(s.my)}" alt=""><span>${V[s.my] ? V[s.my].name : ''}<small>${s.date}</small></span><span class="sc">${fmt(s.score)}</span></div>`).join('') : '<p class="note">まだ記録がありません。あそんでみよう！</p>';
    return;
  }
  tabRow($('#rPer'), [['week', '週間'], ['month', '月間'], ['best', '自己ベスト']], rPer, v => rPer = v);
  $('#rElig').innerHTML = '';
  if (!NET.on) { note.textContent = ''; L.innerHTML = offlineNote(); return; }
  note.textContent = '読み込み中…'; L.innerHTML = '';
  const key = rScope + rPer;
  try {
    const r = await rpc('vl_ranking', { p_scope: rScope, p_period: rPer }); if (cur !== 'sRank' || rScope + rPer !== key) return;
    note.textContent = rPer === 'best' ? 'これまでの最高スコアで比べます' : `${rPer === 'week' ? '週間' : '月間'}：${jstText(r.start)} から ／ 次のリセット ${jstText(r.next)}`;
    const row = x => `<div class="rrow ${rkCls(x.rank)}${x.me ? ' me' : ''}">${rkNo(x.rank)}${x.my && V[x.my] ? `<img src="${icon(x.my)}" alt="">` : '<span style="width:40px"></span>'}<span>${esc(x.name)}${x.title ? `<em class="rkTitle">${esc(x.title)}</em>` : ''}<small>${x.pcode ? `<span class="pc">${esc(x.pcode)}</span>` : ''}${x.me ? ' あなた' : ''}</small></span><span class="sc">${fmt(x.score)}</span></div>`;
    if (rScope === 'online' && rPer !== 'best' && r.need) { const left = Math.max(0, r.need - (r.plays || 0)), pn = rPer === 'week' ? '週間' : '月間';
      $('#rElig').innerHTML = left ? `<span class="elig">${pn}：あと<b>${left}</b>回で\u200b報酬獲得</span>` : `<span class="elig ok">${pn}：報酬獲得</span>`; }
    const inTop = r.rows.some(x => x.me);
    L.innerHTML = (r.rows.length ? r.rows.map(row).join('') : `<p class="note">${rScope === 'friends' ? 'フレンドを登録すると、ここで競えます' : 'まだ記録がありません'}</p>`)
      + (!inTop && r.mine ? `<p class="note">あなたの順位</p>${row({ rank: r.mine.rank, name: save.name || 'あなた', my: save.my, score: r.mine.score, me: true })}` : '');
  } catch (e) { note.textContent = ''; L.innerHTML = '<p class="note">読み込めませんでした</p>'; }
};
const offlineNote = () => `<div class="qexp" style="text-align:center;margin:10px 14px"><b>オンラインのときだけ使えます</b><br><small>${esc(NET.msg)}</small></div>`;

/* ========== 直売所 ==========
 * 被った野菜（在庫）をVeコインで売りに出す。10枠・まとめ売りは5個まで・1〜99,999Ve。買えるのはフレンドの売り場だけ。売れたVeは受け取り箱へ */
let shTab = 'mine', shFriend = null, sellSel = {};
const itemsHTML = items => items.map(it => `<span class="lItem"><img src="${icon(it.veg)}" alt="">${V[it.veg] ? V[it.veg].name : esc(it.veg)}${it.n > 1 ? `×${it.n}` : ''}</span>`).join('');
RENDER.sShop = async () => {
  $('#sVe').textContent = fmtVe(save.ve);
  const tabs = $('#shTabs'); tabs.innerHTML = '';
  if (shTab === 'mail') shTab = 'mine';
  [['mine', '自分の売り場'], ['friend', 'フレンドの売り場']].forEach(([id, n]) => { const b = document.createElement('button'); b.className = shTab === id ? 'on' : ''; b.textContent = n; b.onclick = () => { shTab = id; shFriend = null; se(600); RENDER.sShop(); }; tabs.appendChild(b); });
  const box = $('#shBox');
  if (!NET.on) { box.innerHTML = offlineNote(); return; }
  box.innerHTML = '<p class="note">読み込み中…</p>'; const tab = shTab;
  try {
    if (tab === 'mine') {
      const r = await rpc('vl_list_mine'); if (cur !== 'sShop' || shTab !== tab) return;
      box.innerHTML = `<p class="shMailNote">売れた\u200bお金（Ve）は\u200bホームの\u200b「受取箱」に\u200b届きます</p><div class="shHead"><b>売り場 ${r.open.length} / 10 枠</b><button class="btn orange" id="bSell" ${r.open.length >= 10 ? 'disabled' : ''}>＋ 出品する</button></div>
        ${r.open.length ? r.open.map(l => `<div class="lCard"><div class="lItems">${itemsHTML(l.items)}</div><div class="lFoot"><span class="lPrice"><i class="ve"></i>${fmt(l.price)}</span><button class="mini" data-cancel="${l.id}">取り下げ</button></div></div>`).join('') : '<p class="note">まだ出品していません。被った野菜を売りに出そう！</p>'}
        ${r.sold.length ? `<h4 class="shH4">売れたもの</h4>${r.sold.map(l => `<div class="lCard sold"><div class="lItems">${itemsHTML(l.items)}</div><div class="lFoot"><span>${esc(l.buyer || '')} さん</span><span class="lPrice"><i class="ve"></i>${fmt(l.price)}</span></div></div>`).join('')}` : ''}`;
      $('#bSell').onclick = () => { sellSel = {}; sellModal(); };
      box.querySelectorAll('[data-cancel]').forEach(b => b.onclick = async () => {
        if (b.dataset.arm !== '1') { b.dataset.arm = '1'; b.textContent = 'もう一度押す'; return; }
        b.disabled = true; try { const r2 = await rpc('vl_list_cancel', { p_id: +b.dataset.cancel }); if (!r2.ok) toast(errMsg(r2)); else { applyState(r2.state); toast('取り下げました（在庫に戻しました）'); } } catch (e) { toast(errMsg()); } RENDER.sShop(); });
    } else if (tab === 'friend') {
      const fl = await rpc('vl_friend_list'); if (cur !== 'sShop' || shTab !== tab) return;
      if (!shFriend) {
        box.innerHTML = fl.friends.length ? `<p class="note">売り場を見るフレンドをえらんでください</p>${fl.friends.map(f => `<button class="fRow" data-f="${esc(f.id)}"><span>${f.my && V[f.my] ? `<img src="${icon(f.my)}" alt="">` : ''}</span><span class="fn">${esc(f.name)}<small>出品 ${f.open}件</small></span><span>›</span></button>`).join('')}`
          : '<p class="note">フレンドがいません。「フレンド」画面でフレンドコードを交換しよう</p><button class="btn main" id="goFr" style="margin:0 14px">フレンド画面へ</button>';
        box.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { shFriend = fl.friends.find(f => f.id === b.dataset.f); se(650); RENDER.sShop(); });
        const gf = $('#goFr'); if (gf) gf.onclick = () => show('sFriend'); return;
      }
      const r = await rpc('vl_list_friend', { p_friend: shFriend.id }); if (cur !== 'sShop' || shTab !== tab) return;
      box.innerHTML = `<div class="shHead"><button class="mini" id="shBack">← フレンド一覧</button><b>${esc(shFriend.name)} さんの直売所</b></div>
        ${r.ok && r.open.length ? r.open.map(l => `<div class="lCard"><div class="lItems">${itemsHTML(l.items)}</div><div class="lFoot"><span class="lPrice"><i class="ve"></i>${fmt(l.price)}</span><button class="btn orange sm" data-buy="${l.id}" data-price="${l.price}">買う</button></div></div>`).join('') : '<p class="note">いま出品はありません</p>'}`;
      $('#shBack').onclick = () => { shFriend = null; RENDER.sShop(); };
      box.querySelectorAll('[data-buy]').forEach(b => b.onclick = () => {
        const l = r.open.find(x => String(x.id) === b.dataset.buy);
        openModal(`<h3>買いますか？</h3><div class="lItems" style="justify-content:center">${itemsHTML(l.items)}</div><p style="text-align:center"><b><i class="ve"></i>${fmt(l.price)}</b>（いま <i class="ve"></i>${fmtVe(save.ve)}）</p>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><button class="btn" onclick="closeModal()">やめる</button><button class="btn orange" id="bBuyOk" ${save.ve < l.price ? 'disabled' : ''}>買う</button></div>`);
        $('#bBuyOk').onclick = async () => { $('#bBuyOk').disabled = true;
          try { const r2 = await rpc('vl_buy', { p_id: l.id }); closeModal();
            if (!r2.ok) { toast(errMsg(r2)); se(220, .2, 'sawtooth', .05); } else { applyState(r2.state); se(880, .12); setTimeout(() => se(1320, .2), 90); toast(`買いました！ ${r2.got.map(g => (V[g.id] ? V[g.id].name : g.id) + (g.new ? '（NEW）' : '')).join('・')}`); } }
          catch (e) { closeModal(); toast(errMsg()); } RENDER.sShop(); };
      });
    }
  } catch (e) { box.innerHTML = '<p class="note">読み込めませんでした</p>'; }
};
// 出品：在庫から合計5個まで選び、値段を決める（手元の1体は選べない）
function sellModal() {
  const ids = Object.keys(save.inv).filter(id => stockOf(id) > 0 && V[id]).sort((a, b) => RAR.indexOf(V[b].rarity) - RAR.indexOf(V[a].rarity));
  const tot = Object.values(sellSel).reduce((a, n) => a + n, 0), pv = $('#sellPrice') ? $('#sellPrice').value : '';
  openModal(`<h3>直売所に出す</h3>
    <p class="note" style="padding:0">被った野菜（在庫）から選ぶ。合計5個まで（まとめ売り）。手元の1体は出せません。</p>
    <div class="sellGrid">${ids.length ? ids.map(id => `<div class="sellC${sellSel[id] ? ' on' : ''}"><img src="${icon(id)}" alt=""><b>${V[id].name}</b><small>在庫 ${stockOf(id)}</small>
      <div class="stp"><button data-d="${id}" ${!sellSel[id] ? 'disabled' : ''}>−</button><span>${sellSel[id] || 0}</span><button data-u="${id}" ${tot >= 5 || (sellSel[id] || 0) >= stockOf(id) ? 'disabled' : ''}>＋</button></div></div>`).join('') : '<p class="note">在庫がありません。ガチャで被った野菜が在庫になります。</p>'}</div>
    <label class="priceRow">値段 <input id="sellPrice" type="number" inputmode="numeric" min="1" max="99999" placeholder="1〜99,999" value="${esc(pv)}"> Ve</label>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><button class="btn" onclick="closeModal()">やめる</button><button class="btn orange" id="bSellOk" ${tot < 1 ? 'disabled' : ''}>${tot}個を出品</button></div>`);
  // ＋−では画面を作り直さず、数字・色・ボタンだけ書きかえる（作り直すとちらつくため）
  const upd = () => { const t = Object.values(sellSel).reduce((a, n) => a + n, 0);
    document.querySelectorAll('#modalBody .sellC').forEach(card => { const id = card.querySelector('[data-u]').dataset.u, n = sellSel[id] || 0;
      card.classList.toggle('on', n > 0); card.querySelector('.stp span').textContent = n;
      card.querySelector('[data-d]').disabled = !n; card.querySelector('[data-u]').disabled = t >= 5 || n >= stockOf(id); });
    const ok = $('#bSellOk'); ok.disabled = t < 1; ok.textContent = `${t}個を出品`; };
  document.querySelectorAll('#modalBody [data-u]').forEach(b => b.onclick = () => { if (Object.values(sellSel).reduce((a, n) => a + n, 0) >= 5) return; sellSel[b.dataset.u] = (sellSel[b.dataset.u] || 0) + 1; se(700, .04); upd(); });
  document.querySelectorAll('#modalBody [data-d]').forEach(b => b.onclick = () => { sellSel[b.dataset.d]--; if (!sellSel[b.dataset.d]) delete sellSel[b.dataset.d]; se(500, .04); upd(); });
  $('#bSellOk').onclick = async () => {
    const price = Math.floor(+$('#sellPrice').value); if (!(price >= 1 && price <= 99999)) { toast(ERRMSG.price); return; }
    $('#bSellOk').disabled = true;
    try { const r = await rpc('vl_list_create', { p_items: Object.entries(sellSel).map(([veg, n]) => ({ veg, n })), p_price: price });
      if (!r.ok) { toast(errMsg(r)); $('#bSellOk').disabled = false; return; } applyState(r.state); closeModal(); se(880, .12); toast('出品しました！'); RENDER.sShop(); }
    catch (e) { toast(String(e.message || '').includes('no_stock') ? ERRMSG.no_stock : errMsg()); $('#bSellOk').disabled = false; }
  };
}

/* ========== フレンド（8桁のフレンドコード・上限30人） ========== */
RENDER.sFriend = async () => {
  const box = $('#frBox');
  if (!NET.on) { box.innerHTML = offlineNote(); return; }
  box.innerHTML = '<p class="note">読み込み中…</p>';
  try {
    const fl = await rpc('vl_friend_list'); if (cur !== 'sFriend') return;
    NET.friendReq = fl.incoming.length; badges();
    const code = String(NET.code || '').replace(/(\d{4})(\d{4})/, '$1 $2');
    box.innerHTML = `<div class="myCode"><small>あなたのフレンドコード</small><b>${esc(code)}</b><button class="mini" id="bCopy">コピー</button></div>
      <div class="frAdd"><input id="iCode" inputmode="numeric" maxlength="9" placeholder="相手のコード 8けた"><button class="btn main sm" id="bReq">申請</button></div>
      ${fl.incoming.length ? `<h4 class="shH4">届いた申請</h4>${fl.incoming.map(f => `<div class="fRow"><span class="fn">${esc(f.name)}<small>${esc(f.code)}</small></span><button class="btn main sm" data-ok="${f.rel}">承認</button><button class="mini" data-ng="${f.rel}">拒否</button></div>`).join('')}` : ''}
      <h4 class="shH4">フレンド ${fl.friends.length} / 30</h4>
      ${fl.friends.length ? fl.friends.map(f => `<div class="fRow"><span>${f.my && V[f.my] ? `<img src="${icon(f.my)}" alt="">` : ''}</span><span class="fn">${esc(f.name)}<small>ベスト ${fmt(f.best)}・出品 ${f.open}件</small></span><button class="mini" data-rm="${f.rel}">解除</button></div>`).join('') : '<p class="note">まだフレンドがいません。コードを教え合おう！</p>'}
      ${fl.outgoing.length ? `<h4 class="shH4">申請中</h4>${fl.outgoing.map(f => `<div class="fRow"><span class="fn">${esc(f.name)}<small>${esc(f.code)}</small></span><button class="mini" data-rm="${f.rel}">取り消し</button></div>`).join('')}` : ''}`;
    $('#bCopy').onclick = async () => { try { await navigator.clipboard.writeText(String(NET.code)); toast('コピーしました'); } catch (e) { toast('コピーできませんでした'); } };
    $('#bReq').onclick = async () => { const c = $('#iCode').value.replace(/\D/g, ''); if (c.length !== 8) { toast('8けたの数字を入れてください'); return; }
      $('#bReq').disabled = true; try { const r = await rpc('vl_friend_request', { p_code: c }); toast(r.ok ? (r.accepted ? 'フレンドになりました！' : '申請しました') : errMsg(r)); } catch (e) { toast(errMsg()); } RENDER.sFriend(); };
    box.querySelectorAll('[data-ok],[data-ng]').forEach(b => b.onclick = async () => { b.disabled = true; const ok = !!b.dataset.ok;
      try { const r = await rpc('vl_friend_respond', { p_id: +(b.dataset.ok || b.dataset.ng), p_accept: ok }); toast(r.ok ? (ok ? 'フレンドになりました！' : '拒否しました') : errMsg(r)); } catch (e) { toast(errMsg()); } RENDER.sFriend(); });
    box.querySelectorAll('[data-rm]').forEach(b => b.onclick = async () => { if (b.dataset.arm !== '1') { b.dataset.arm = '1'; b.textContent = 'もう一度'; return; }
      b.disabled = true; try { await rpc('vl_friend_remove', { p_id: +b.dataset.rm }); } catch (e) { toast(errMsg()); } RENDER.sFriend(); });
  } catch (e) { box.innerHTML = '<p class="note">読み込めませんでした</p>'; }
};

/* ========== 設定 ========== */
let resetArm = false;
RENDER.sSet = () => {
  $('#iGift').disabled = $('#bGift').disabled = !NET.on; $('#giftNote').textContent = NET.on ? 'お知らせなどで配られるコードを入れると、Veや野菜・アイテムがもらえます（1つのコードは1回だけ）。' : 'ギフトコードはオンラインのときに使えます。';
  $('#tBgm').classList.toggle('on', save.bgm); $('#tSe').classList.toggle('on', save.se); $('#vBgm').value = Math.round(volOf('bgmVol') * 100); $('#vSe').value = Math.round(volOf('seVol') * 100); volLab(); 
  resetArm = false; $('#bReset').textContent = 'データを初期化';
  const ob = $('#onlineBox');
  ob.innerHTML = `<div class="setRow">オンライン<span class="olState ${NET.on ? 'on' : ''}">${esc(NET.msg)}</span></div>` + (NET.on ? `
    <div class="setRow col"><b>引き継ぎ（機種変更・ブラウザ変更）</b><small>コードは1回だけ使えます。入力した端末にデータが移り、この端末では新しいデータになります。</small>
      <div class="trRow"><button class="mini" id="bTrIssue">引き継ぎコードを発行</button><span id="trCode" class="trCode"></span></div>
      <div class="trRow"><input id="iTr" placeholder="XXXX-XXXX-XXXX" maxlength="14"><button class="mini" id="bTrIn">入力して引き継ぐ</button></div></div>` : '');
  if (!NET.on) return;
  $('#bTrIssue').onclick = async () => { try { const r = await rpc('vl_transfer_issue'); $('#trCode').textContent = r.code; toast('コードを書き写しておいてください'); } catch (e) { toast(errMsg()); } };
  $('#bTrIn').onclick = async () => { const c = $('#iTr').value.trim(); if (c.replace(/[^A-Za-z0-9]/g, '').length !== 12) { toast('12文字のコードを入れてください'); return; }
    try { const r = await rpc('vl_transfer_redeem', { p_code: c }); if (!r.ok) { toast('コードが見つかりません'); return; } applyState(r.state); toast('引き継ぎました！'); show('sHome'); } catch (e) { toast(errMsg()); } };
};
/* ---- ギフトコード（2026-12-09）：くろさんが配るコードで、Ve・野菜・アイテムを受け取る（1つのコードは1人1回・期限あり） ---- */
$('#bGift').onclick = async () => {
  const c = $('#iGift').value.replace(/[^A-Za-z0-9]/g, '').toUpperCase(); if (c.length < 4) { toast('コードを入れてください'); return; }
  const b = $('#bGift'); b.disabled = true;
  try { const r = await rpc('vl_gift_redeem', { p_code: c }); if (!r.ok) { toast(errMsg(r)); return; }
    applyState(r.state); $('#iGift').value = ''; se(880, .12); setTimeout(() => se(1320, .25), 100);
    const got = [r.ve > 0 ? `<div class="gfRow"><i class="ve"></i><b>${fmt(r.ve)}</b> Ve</div>` : '',
      ...Object.entries(r.vegs || {}).filter(([id]) => V[id]).map(([id, n]) => `<div class="gfRow"><img src="${icon(id)}" alt=""><b>${V[id].name}</b> ×${n}</div>`),
      ...Object.entries(r.items || {}).map(([id, n]) => { const it = ITEMS.find(x => x.id === id); return it ? `<div class="gfRow"><img src="${itemIcon(id)}" alt=""><b>${it.nm}</b> ×${n}<small>（倉庫へ）</small></div>` : ''; })].join('');
    openModal(`<h3>🎁 ${esc(r.title || 'ギフト')}</h3>${r.note ? `<p class="note" style="margin:0">${esc(r.note)}</p>` : ''}<div class="gfList">${got || '<p class="note">中身はありませんでした</p>'}</div><button class="btn main" onclick="closeModal()">うけとった！</button>`);
  } catch (e) { toast(errMsg(e)); } finally { b.disabled = false; }
};
$('#tBgm').onclick = () => { save.bgm = !save.bgm; persist(); RENDER.sSet(); if (save.bgm) { BG.name = null; bgm('home'); } else stopBgm(); };
// 音量スライダー：動かしている間に音量が変わる。効果音は離したときに試しに鳴らす
const volLab = () => { $('#vBgmN').textContent = $('#vBgm').value + '%'; $('#vSeN').textContent = $('#vSe').value + '%'; };
$('#vBgm').oninput = e => { save.bgmVol = e.target.value / 100; applyVol(); volLab(); };
$('#vSe').oninput = e => { save.seVol = e.target.value / 100; applyVol(); volLab(); };
$('#vBgm').onchange = () => persist(); $('#vSe').onchange = () => { persist(); se(800); };
$('#tSe').onclick = () => { save.se = !save.se; persist(); RENDER.sSet(); se(800); };
// ニックネームを変える（2026-12-09：設定から、プロフの名前の横の鉛筆へ移した）
function nameModal() {
  openModal(`<div class="rmHead"><h3>ニックネームを変える</h3><button class="rmX" aria-label="とじる">×</button></div>
    <input id="nmIn" class="nmIn" maxlength="10" value="${esc(save.name || '')}" placeholder="ななし">
    <p class="note" style="margin:6px 0 10px">10文字まで。​ランキング・​フレンド・​直売所で​表示されます。</p>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><button class="btn" id="nmNo">やめる</button><button class="btn main" id="nmOk">変える</button></div>`);
  const back = () => { closeModal(); profModal(); };
  $('#modalBody .rmX').onclick = () => { se(500); back(); }; $('#nmNo').onclick = () => { se(500); back(); };
  $('#nmOk').onclick = async () => { const nm = $('#nmIn').value.trim().slice(0, 10); if (!nm) { toast('ニックネームを​入れてください'); return; }
    if (nm === save.name) { back(); return; }
    const b = $('#nmOk'); b.disabled = true;
    if (NET.on) { try { applyState(await rpc('vl_set_profile', { p_name: nm, p_my: null })); } catch (er) { b.disabled = false; toast(errMsg(er)); return; } } else { save.name = nm; persist(); }
    toast('ニックネームを​変えました'); RENDER.sHome(); back(); };
}
$('#bReset').onclick = async () => {
  if (!resetArm) { resetArm = true; $('#bReset').textContent = 'もう一度押すと初期化します'; return; }
  const b = $('#bReset'); b.disabled = true;
  // オンラインのときは、サーバーの記録（Ve・野菜・レベル・ハイスコア・ランキング）も最初に戻す
  let st = null;
  // サーバーにつながっていないまま端末だけ初期化すると、次につながったときサーバーの記録で元に戻ってしまう（「初期化できない」の原因）。
  // サーバーを使う設定なのにつながっていないときは、初期化しない（2026-12-09）
  await NET.ready;
  if (cfgOK() && !NET.on) { b.disabled = false; resetArm = false; toast('サーバーに\u200bつながっていないので\u200b初期化できません。\u200bつながってから\u200bもう一度\u200b押してください'); RENDER.sSet(); return; }
  if (NET.on) { try { st = await rpc('vl_reset_me'); } catch (e) { b.disabled = false; resetArm = false; toast('初期化できませんでした。' + errMsg()); RENDER.sSet(); return; } }
  save = Object.assign(JSON.parse(JSON.stringify(DEF)), { bgm: save.bgm, se: save.se, name: save.name });
  if (st) applyState(st); persist(); b.disabled = false; se(300, .2); toast('データを初期化しました'); show('sTitle');
};

/* ========== アイテム ========== */
// アイテムは畑の道具がモチーフ。アイコンはプログラムで描く
const ITEMS = [
  { id: 'score', nm: 'めぐみのじょうろ', ds: 'スコアが1.1倍', cost: 200, col: '#f6b21a' },
  { id: 'coin', nm: 'ほくほく収穫かご', ds: 'ゲームでもらえるVeコインが1.5倍', cost: 200, col: '#3E8E41' },
  { id: 'time', nm: 'ひなたの日時計', ds: '制限時間が5秒のびて65秒に', cost: 300, col: '#4dabf7' },
  { id: 'bomb', nm: 'ポンポン肥料', ds: 'ボム2個を置いた状態でスタート', cost: 500, col: '#e64980' },
  { id: 'five', nm: '間引きばさみ', ds: '野菜の種類が5→4種類に。つなげやすくなる', cost: 800, col: '#845ef7' },
];
function itemIcon(id) {
  const key = 'it:' + id; if (iconCache[key]) return iconCache[key];
  const S = 120, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d');
  const ol = '#3b3226'; g.lineJoin = g.lineCap = 'round'; g.lineWidth = 5; g.strokeStyle = ol;
  const blob = (f, fill) => { g.beginPath(); f(); g.fillStyle = fill; g.fill(); gloss(g); g.stroke(); };
  const face = (x, y, s = 1) => { g.fillStyle = ol; g.beginPath(); g.arc(x - 9 * s, y, 3.2 * s, 0, 7); g.arc(x + 9 * s, y, 3.2 * s, 0, 7); g.fill(); g.lineWidth = 3; g.beginPath(); g.arc(x, y + 3 * s, 5 * s, .2, Math.PI - .2); g.stroke(); g.lineWidth = 5;
    g.fillStyle = 'rgba(255,120,120,.5)'; g.beginPath(); g.arc(x - 16 * s, y + 6 * s, 4 * s, 0, 7); g.arc(x + 16 * s, y + 6 * s, 4 * s, 0, 7); g.fill(); };
  switch (id) {
    case 'score': { // じょうろ＋しずく（2026-12-09 描き直し：取っ手・胴・先にハス口のついた注ぎ口）
      const tube = (pts, w, col) => { g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.lineWidth = w; g.strokeStyle = col; g.stroke(); };
      // 取っ手（ふちどり→中の色）
      g.beginPath(); g.moveTo(30, 52); g.bezierCurveTo(30, 16, 76, 16, 76, 52); g.lineWidth = 15; g.strokeStyle = ol; g.stroke();
      g.beginPath(); g.moveTo(30, 52); g.bezierCurveTo(30, 16, 76, 16, 76, 52); g.lineWidth = 7; g.strokeStyle = '#ffd23f'; g.stroke();
      // 注ぎ口（胴の下から右上へ）
      tube([[70, 92], [100, 44]], 15, ol); tube([[70, 92], [100, 44]], 7, '#ffd23f');
      // ハス口（先の丸いところ）
      g.lineWidth = 5; g.strokeStyle = ol;
      g.save(); g.translate(102, 40); g.rotate(-Math.PI / 5); blob(() => { g.ellipse(0, 0, 9, 13, 0, 0, 7); }, '#ffc61a');
      g.fillStyle = ol; for (const [x, y] of [[-3, -6], [3, -2], [-3, 2], [3, 6]]) { g.beginPath(); g.arc(x, y, 1.6, 0, 7); g.fill(); } g.restore();
      // 胴
      blob(() => { g.moveTo(26, 50); g.lineTo(80, 50); g.quadraticCurveTo(86, 50, 86, 58); g.lineTo(84, 100); g.quadraticCurveTo(83, 108, 75, 108); g.lineTo(31, 108); g.quadraticCurveTo(23, 108, 22, 100); g.lineTo(20, 58); g.quadraticCurveTo(20, 50, 26, 50); g.closePath(); }, '#ffc61a');
      blob(() => { g.ellipse(53, 50, 30, 6, 0, 0, 7); }, '#ffe27a'); // 口のふち
      g.fillStyle = 'rgba(255,255,255,.55)'; g.beginPath(); g.ellipse(30, 78, 4, 18, 0, 0, 7); g.fill(); // つや
      // しずく
      g.lineWidth = 3;
      for (const [x, y, r] of [[112, 60, 5], [100, 66, 4.5], [113, 78, 4]]) blob(() => { g.moveTo(x, y - r * 1.9); g.quadraticCurveTo(x + r * 1.2, y - r * .2, x, y + r); g.quadraticCurveTo(x - r * 1.2, y - r * .2, x, y - r * 1.9); }, '#7fd0ff');
      g.lineWidth = 5;
      face(53, 80); break;
    }
    case 'coin': // 収穫かご＋Veコイン
      g.beginPath(); g.arc(60, 56, 34, Math.PI, 0); g.lineWidth = 8; g.strokeStyle = '#a5672f'; g.stroke(); g.lineWidth = 5; g.strokeStyle = ol;
      blob(() => { g.arc(40, 46, 15, 0, 7); }, '#ffd23f'); blob(() => { g.arc(76, 42, 15, 0, 7); }, '#ffd23f');
      g.fillStyle = '#3e8e41'; g.font = '900 16px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('Ve', 40, 47); g.fillText('Ve', 76, 43);
      blob(() => { g.moveTo(18, 58); g.lineTo(102, 58); g.lineTo(90, 106); g.lineTo(30, 106); g.closePath(); }, '#d9954a');
      g.strokeStyle = 'rgba(110,60,20,.55)'; g.lineWidth = 3; for (let i = 0; i < 3; i++) { g.beginPath(); g.moveTo(24 + i * 2, 72 + i * 12); g.lineTo(96 - i * 2, 72 + i * 12); g.stroke(); } g.strokeStyle = ol; g.lineWidth = 5;
      face(60, 84, .9); break;
    case 'time': // お日さま＋日時計
      g.strokeStyle = '#ff9f1c'; g.lineWidth = 7; for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5; g.beginPath(); g.moveTo(60 + Math.cos(a) * 42, 56 + Math.sin(a) * 42); g.lineTo(60 + Math.cos(a) * 54, 56 + Math.sin(a) * 54); g.stroke(); }
      g.strokeStyle = ol; g.lineWidth = 5; blob(() => { g.arc(60, 56, 36, 0, 7); }, '#ffd23f');
      g.beginPath(); g.moveTo(60, 56); g.lineTo(60, 30); g.moveTo(60, 56); g.lineTo(78, 64); g.stroke();
      blob(() => { g.roundRect ? g.roundRect(34, 96, 52, 18, 8) : g.rect(34, 96, 52, 18); }, '#4dabf7');
      g.fillStyle = '#fff'; g.font = '900 14px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('+5', 60, 106); break;
    case 'bomb': // 肥料ぶくろ＋はじける火花
      blob(() => { g.moveTo(30, 34); g.quadraticCurveTo(60, 22, 90, 34); g.lineTo(98, 104); g.quadraticCurveTo(60, 114, 22, 104); g.closePath(); }, '#ff7aa8');
      g.beginPath(); g.moveTo(32, 38); g.lineTo(88, 38); g.stroke();
      g.fillStyle = '#ffd23f'; for (const [x, y, r] of [[36, 16, 9], [62, 8, 11], [88, 16, 9]]) { g.beginPath(); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5, rr = i % 2 ? r * .45 : r; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } g.closePath(); g.fill(); g.lineWidth = 2.5; g.stroke(); } g.lineWidth = 5;
      face(60, 72); break;
    case 'five': // 間引きばさみ
      g.save(); g.translate(60, 60); g.rotate(-.6);
      blob(() => { g.moveTo(-6, -8); g.lineTo(-2, -54); g.lineTo(8, -8); g.closePath(); }, '#dfe6ee');
      blob(() => { g.moveTo(6, -8); g.lineTo(26, -48); g.lineTo(14, -4); g.closePath(); }, '#c9d3dd');
      blob(() => { g.arc(-14, 22, 15, 0, 7); }, '#b197fc'); blob(() => { g.arc(20, 20, 15, 0, 7); }, '#b197fc');
      g.fillStyle = '#fff'; g.beginPath(); g.arc(-14, 22, 6, 0, 7); g.arc(20, 20, 6, 0, 7); g.fill();
      blob(() => { g.arc(3, 0, 6, 0, 7); }, '#ffd23f'); g.restore();
      g.fillStyle = '#5fb262'; g.strokeStyle = ol; g.lineWidth = 3; g.beginPath(); g.ellipse(96, 96, 12, 6, -.6, 0, 7); g.fill(); g.stroke(); g.beginPath(); g.ellipse(84, 104, 10, 5, .5, 0, 7); g.fill(); g.stroke(); break;
  }
  return iconCache[key] = iconFinish(c).toDataURL();
}
let sel = {};
const itemCostNow = it => (save.wh[it.id] || 0) > 0 ? 0 : it.cost; // 倉庫にあればVeはいらない
const prepCost = () => ITEMS.reduce((s, it) => s + (sel[it.id] ? itemCostNow(it) : 0), 0);
RENDER.sPrep = () => {
  $('#pVe').textContent = fmtVe(save.ve);
  const v = V[save.my];
  $('#prepMy').innerHTML = `<img src="${icon(save.my)}" alt=""><div><b>${v.name}</b> <span class="rar ${v.rarity}">${v.rarity}</span> SL${slOf(save.my)}（得点×${scoreMul(save.my).toFixed(1)}）<br><small>${v.skillName}：${VEGE_SKILLS[v.skill]}</small></div>`;
  const box = $('#pItems'); box.innerHTML = '';
  ITEMS.forEach(it => {
    const d = document.createElement('div'); d.className = 'item' + (sel[it.id] ? ' on' : '');
    d.innerHTML = `<div class="ic" style="--ic:${it.col}"><img src="${itemIcon(it.id)}" alt=""></div><div class="nm">${it.nm}<small>${it.ds}</small></div>${(save.wh[it.id] || 0) > 0 ? `<div class="cost wh"><span>倉庫 ×${save.wh[it.id]}</span><s><i class="ve"></i>${it.cost}</s></div>` : `<div class="cost"><i class="ve"></i>${it.cost}</div>`}<span class="chk" aria-hidden="true">✓</span>`;
    d.onclick = () => { sel[it.id] = !sel[it.id]; se(sel[it.id] ? 900 : 500); RENDER.sPrep(); };
    box.appendChild(d);
  });
  const all5 = ITEMS.every(it => sel[it.id]); box.insertAdjacentHTML('beforeend', `<p class="prepRl ${all5 ? 'on' : ''}">${all5 ? '🎯 5つ全部！\u200bゲームのあとに\u200bルーレットに\u200b挑戦できます' : 'アイテムを\u200b5つ全部\u200b使うと、\u200bゲームのあとに\u200bルーレットに\u200b挑戦できます'}</p>`);
  const c = prepCost(); $('#pCost').textContent = fmt(c); $('#bStart').disabled = c > save.ve;
};
$('#bStart').onclick = async () => {
  const c = prepCost(); if (c > save.ve) return; const items = { ...sel }, b = $('#bStart'); b.disabled = true;
  if (NET.on) { try { const r = await rpc('vl_start_play', { p_items: items }); if (!r.ok) { toast(errMsg(r)); b.disabled = false; return; } NET.play = r.play; applyState(r.state); } catch (e) { toast(errMsg()); b.disabled = false; return; } }
  else { if (!spendVe(c)) { b.disabled = false; return; } ITEMS.forEach(it => { if (sel[it.id] && (save.wh[it.id] || 0) > 0) save.wh[it.id]--; }); persist(); NET.play = null; }
  sel = {}; b.disabled = false; startGame(items);
};

/* ========== ゲーム本体 ========== */
const cv = $('#cv'), ctx = cv.getContext('2d');
const STEP = 1 / 60, FEVER_MAX = 55;
let W = 0, H = 0, R = 0, N = 0, G = null, rafId = 0, last = 0, acc = 0, types = [];

function startGame(items) {
  show('sGame');
  const wrap = $('#board'); W = wrap.clientWidth; H = wrap.clientHeight;
  cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR); cv.style.width = W + 'px'; cv.style.height = H + 'px'; ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  R = Math.min(W * .075, H * .055);
  N = Math.max(30, Math.min(70, Math.floor(W * H * .6 / (Math.PI * R * R))));
  sprites = {};
  const others = shuffle(REL().map(v => v.id).filter(id => id !== save.my));
  types = [save.my, ...others.slice(0, items.five ? 3 : 4)];
  const mv = V[save.my];
  G = { pieces: [], chain: [], score: 0, time: items.time ? 65 : 60, ve: 0, fever: 0, feverT: 0, feverCount: 0, skill: 0, skillUses: 0, combo: 0, maxCombo: 0, lastAct: -9,
    freezeT: 0, x2T: 0, bombs: 0, maxChain: 0, myCleared: 0, cleared: 0, vcCleared: 0, greenCleared: 0, state: 'ready', readyT: 2.6 /* READY→START：唐突すぎないように少し長め（12/08 アプリ版と同じ） */, bd: { raw: 0, chain: 0, fever: 0, sl: 0, my: 0, item: 0 }, parts: [], texts: [], fx: [], bq: [], items,
    elapsed: 0, paused: false, ended: false, windCd: 0, winds: 0, goShown: false, lbShown: false, need: RI[mv.rarity].need, base: RI[mv.rarity].base, pw: skillPower(save.my) };
  const cols = Math.max(4, Math.floor(W / (2.05 * R)));
  for (let i = 0; i < N; i++) { const c = i % cols, row = Math.floor(i / cols); addPiece(randType(), R + c * (W - 2 * R) / (cols - 1) + (Math.random() - .5) * 4, H - R - row * R * 1.9); }
  if (items.bomb) shuffle(G.pieces.slice()).slice(0, 2).forEach(p => toBomb(p));
  $('#gMyImg').src = icon(save.my);
  $('#pauseOv').classList.add('hidden');
  const tv = Math.random() < .5 ? mv : V[types[rnd(types.length)]];
  $('#tipBar').innerHTML = `<b>豆知識：${tv.name}</b> ${tv.trivia ? tv.trivia[rnd(tv.trivia.length)] : nutPoint(tv)}`; $('#tipBar').style.opacity = 1;
  banner('READY?'); se(600, .15); bgm('game');
  cancelAnimationFrame(rafId); last = performance.now(); acc = 0; rafId = requestAnimationFrame(loop);
}
const randType = () => types[rnd(types.length)];
function addPiece(type, x, y) { const p = { type, x, y, px: x, py: y, r: R * (.96 + Math.random() * .08), bomb: null, dead: false, ang: (Math.random() - .5) * 1.6, av: (Math.random() - .5) * .08, rest: 0 }; G.pieces.push(p); return p; }
function toBomb(p, lv = 1, bx = 0) { p.bomb = 'normal'; p.blv = lv; p.bx = bx; p.type = 'bomb'; p.r = R * (.95 + .07 * (lv - 1)); }
function makeBomb(x, y, bx = 0) { const p = addPiece('bomb', x, y); toBomb(p, 1, bx); G.bombs++; se(1200, .12, 'triangle'); return p; }

function loop(now) {
  if (!G || G.ended) return;
  rafId = requestAnimationFrame(loop);
  const dt = Math.min(.05, (now - last) / 1000); last = now;
  if (!G.paused) update(dt);
  if (!G || G.ended) return;
  render(); hud();
}
function physics() {
  const grav = W * 2.8 * STEP * STEP, ps = G.pieces, n = ps.length, vmax = R * .6;
  for (const p of ps) {
    let vx = (p.x - p.px) * .985, vy = (p.y - p.py) * .985; const v = Math.hypot(vx, vy); if (v > vmax) { vx *= vmax / v; vy *= vmax / v; }
    p.px = p.x; p.py = p.y; p.x += vx; p.y += vy + grav;
    // 回転：何かに乗っているときは転がる（横に動いた分だけ回る）。空中では勢いのまま少しずつ弱まる
    if (p.rest > 0) p.av += (vx / p.r - p.av) * .35; else p.av *= .995;
    if (p.av > .25) p.av = .25; else if (p.av < -.25) p.av = -.25;
    p.ang += p.av; p.rest = 0;
  }
  for (let it = 0; it < 3; it++) {
    for (let i = 0; i < n; i++) { const a = ps[i];
      for (let j = i + 1; j < n; j++) { const b = ps[j], dx = b.x - a.x, dy = b.y - a.y, rr = a.r + b.r;
        if (dx > rr || dx < -rr || dy > rr || dy < -rr) continue; const d2 = dx * dx + dy * dy; if (d2 >= rr * rr || d2 === 0) continue;
        const d = Math.sqrt(d2), o = (rr - d) / 2, nx = dx / d, ny = dy / d; a.x -= nx * o; a.y -= ny * o; b.x += nx * o; b.y += ny * o;
        if (ny > .3) a.rest = 1; else if (ny < -.3) b.rest = 1; // 下に何かあると「乗っている」
        if (it === 0) { // ぶつかった面のすべりで回転を少し伝える
          const tx = -ny, ty = nx, rv = ((b.x - b.px) - (a.x - a.px)) * tx + ((b.y - b.py) - (a.y - a.py)) * ty;
          a.av += rv * .08 / a.r; b.av += rv * .08 / b.r;
        } } }
    for (const p of ps) {
      if (p.x < p.r) { p.x = p.r; p.av += (p.y - p.py) * .1 / p.r; } else if (p.x > W - p.r) { p.x = W - p.r; p.av -= (p.y - p.py) * .1 / p.r; }
      if (p.y > H - p.r) { p.y = H - p.r; p.rest = 1; }
    }
  }
}
function update(dt) {
  G.elapsed += dt;
  acc += dt; let k = 0; while (acc >= STEP && k < 4) { physics(); acc -= STEP; k++; } if (k >= 4) acc = 0;
  const def = N - G.pieces.length; for (let i = 0; i < def; i++) addPiece(randType(), R + Math.random() * (W - 2 * R), -R * (1.2 + i * 2.1));
  for (const q of G.parts) { q.x += q.vx * dt; q.y += q.vy * dt; q.vy += (q.sh === 'leaf' || q.sh === 'petal' ? 260 : 600) * dt; if (q.sh) { q.rot += q.vr * dt; if (q.sh === 'leaf' || q.sh === 'petal') q.vx += Math.sin(q.life * 9) * 300 * dt; } q.life -= dt; } G.parts = G.parts.filter(q => q.life > 0);
  if (G.shake > 0) G.shake = Math.max(0, G.shake - dt * 30);
  for (const p of G.pieces) if (p.pop) p.pop = Math.max(0, p.pop - dt);
  for (const t of G.texts) { t.y -= 40 * dt; t.life -= dt; } G.texts = G.texts.filter(t => t.life > 0);
  for (const f of G.fx) { f.life -= dt; if (f.k === 'roll') f.t = 1 - f.life / f.max; } G.fx = G.fx.filter(f => f.life > 0);
  for (const q of G.bq) q.t -= dt; const ready = G.bq.filter(q => q.t <= 0); G.bq = G.bq.filter(q => q.t > 0); ready.forEach(q => explode(q.p));
  switch (G.state) {
    case 'ready': G.readyT -= dt; if (G.readyT < .9 && !G.goShown) { G.goShown = true; banner('START!', 'quick'); se(1000, .2); G.readyT = 0; } if (G.readyT <= 0) { G.state = 'play'; G.tipT = 0; $('#tipBar').style.opacity = 0; } break; // STARTが出た瞬間からつなげる（2026-12-09） // 豆知識はREADY中だけ（プレイの邪魔にならないように）
    case 'play':
      if (G.tipT > 0) { G.tipT -= dt; if (G.tipT <= 0) $('#tipBar').style.opacity = 0; }
      if (G.cut) cutTick(dt); // スキル演出中はタイマーを止める
      else if (G.freezeT > 0) G.freezeT -= dt; else G.time -= dt;
      if (G.feverT > 0) { G.feverT -= dt; if (G.feverT <= 0) { G.feverT = 0; bgm('game'); tryFever(); } }
      if (G.x2T > 0) G.x2T -= dt;
      if (G.time <= 0) { G.time = 0; G.state = 'timeup'; G.cut = null; $('#board').classList.remove('cutting'); G.chain = []; dragging = false; G.tuT = 1.4; stopBgm(); banner('TIME UP!'); se(300, .4, 'triangle'); /* 終了と同時にBGMを止める */ $('#tipBar').style.opacity = 0; }
      break;
    case 'timeup': G.tuT -= dt; if (G.tuT <= 0) { G.state = 'last'; G.lastT = .2; } break;
    case 'last': G.lastT -= dt;
      if (G.lastT <= 0) { const b = G.pieces.find(p => p.bomb && p.y > 0); if (b) { if (!G.lbShown) { G.lbShown = true; banner('ラストボム！'); } explode(b); G.lastT = (b.blv || 1) >= 4 ? 1.4 : .4; } // 全消しボム（4・5）のあとは、新しく降ってくる野菜が落ち着くまで少し長く待つ
        else if (!G.bq.length) { if (!G.sbDone) { G.sbDone = true; if (skillBonus()) { G.lastT = 1.3; break; } } G.state = 'end'; G.endT = 1; } }
      break;
    case 'end': G.endT -= dt; if (G.endT <= 0) finish(); break;
  }
}
/* 時間切れでスキルゲージが残っていたら、たまった分を得点に加算（満タンで野菜20個分） */
function skillBonus() {
  if (G.skill <= 0) return 0;
  const r = Math.min(1, G.skill / G.need), b = Math.round((G.base + save.level * 2) * 20 * r / 10) * 10;
  G.skillBonus = b; G.score += b; G.skill = 0;
  banner(r >= 1 ? 'スキルボーナス！' : 'ゲージボーナス！'); se(900, .12); setTimeout(() => se(1350, .25), 110);
  G.texts.push({ x: W / 2, y: H * .5, txt: '+' + fmt(b), life: 1.3, col: '#d96a22', size: R * 1.1 });
  flavorBurst(save.my, W / 2, H * .55, 18);
  return b;
}
function registerAction() { if (G.elapsed - G.lastAct < 2.5) G.combo++; else G.combo = 1; G.lastAct = G.elapsed; G.maxCombo = Math.max(G.maxCombo, G.combo); }
// n＝倍率込みの個数（マイ野菜込み）、rawN＝実際の個数、ownN＝持っている野菜の倍率だけの個数。内訳も記録して、リザルトで順に見せる
function addScore(n, chainLen, mult, rawN, ownN) {
  rawN = rawN || n; ownN = ownN || n;
  const b0 = (G.base + save.level * 2) * rawN * mult;                                               // 素点
  const s1 = b0 * (1 + Math.max(0, chainLen - 3) * .12) * (1 + Math.min(G.combo, 100) * .01);      // チェーン・コンボ
  const s2 = s1 * (G.feverT > 0 ? 3 : 1) * (G.x2T > 0 ? 2 : 1);                                      // フィーバー・スコア2倍
  const s3a = s2 * (ownN / rawN);                                                                   // 持っている野菜（レア度・SL）
  const s3 = s2 * (n / rawN);                                                                        // マイ野菜
  const s4 = s3 * (G.items.score ? 1.1 : 1);                                                         // めぐみのじょうろ
  const bd = G.bd; bd.raw += b0; bd.chain += s1 - b0; bd.fever += s2 - s1; bd.sl += s3a - s2; bd.my += s3 - s3a; bd.item += s4 - s3;
  const v = Math.round(s4); G.score += v; return v;
}
function burst(p) {
  const col = p.bomb ? BLV_COL_FX[p.blv || 1] : V[p.type].look.body;
  for (let i = 0; i < 7; i++) { const a = Math.random() * Math.PI * 2, v = 80 + Math.random() * 180; G.parts.push({ x: p.x, y: p.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 120, life: .5 + Math.random() * .3, max: .8, col, r: R * (.12 + Math.random() * .15) }); }
}
function clearList(list, mult = 1, chainLen) {
  list = list.filter(p => !p.dead); if (!list.length) return 0;
  let n = 0, nw = 0, nOwn = 0, cx = 0, cy = 0;
  for (const p of list) {
    p.dead = true; burst(p);
    if (p.bomb) { G.bq.push({ p, t: .15 }); continue; }
    n++; nw += scoreMul(p.type); nOwn += ownMul(p.type); cx += p.x; cy += p.y; G.cleared++; const v = V[p.type];
    if (isVC(v)) G.vcCleared++; if (v.green) G.greenCleared++;
    if (p.type === save.my) { G.myCleared++; G.skill = Math.min(G.need, G.skill + 1); }
  }
  G.pieces = G.pieces.filter(p => !p.dead); G.chain = G.chain.filter(p => !p.dead);
  if (n) {
    if (G.state === 'play') { G.fever += n; tryFever(); } // フィーバー中も裏でたまる
    const pts = addScore(nw, chainLen || n, mult, n, nOwn); G.texts.push({ x: cx / n, y: cy / n, txt: fmt(pts), life: .9, col: '#d96a22', size: R * .7 });
  }
  return n;
}
/* 爆弾：レベル1小爆発／2中爆発（1の1.5倍）／3大爆発（1の3倍）／4全消し／5全消し＋スキル満タン＋フィーバー。
   爆発で時間がのびる（1:+0.1 2:+0.2 3:+0.5 4:+3 5:+5秒）＋丸数字1つにつき+0.5秒 */
const BLV_COL_FX = ['', '#ff6b6b', '#ff5a3c', '#ffc61a', '#b06bff', '#4fd8ff'];
const BLV_TIME = [0, .1, .2, .5, 3, 5], BLV_NAME = ['', '小爆発', '中爆発', '大爆発', '全消し！', '超全消し！！'], BLV_BONUS = [0, 0, 12, 30, 60, 100];
function explode(p) {
  if (p.exploded) return; p.exploded = true;
  if (!p.dead) { p.dead = true; burst(p); G.pieces = G.pieces.filter(q => q !== p); G.chain = G.chain.filter(q => q !== p); }
  const lv = Math.min(5, p.blv || 1), bx = p.bx || 0, rad = R * 2.9 * (lv >= 3 ? 3 : lv === 2 ? 1.5 : 1);
  registerAction(); G.ve += 10;
  if (BLV_BONUS[lv]) { const bonus = addScore(BLV_BONUS[lv], 1, 1); G.texts.push({ x: p.x, y: p.y - R * 1.4, txt: `${BLV_NAME[lv]} +${fmt(bonus)}`, life: 1.3, col: BLV_COL_FX[lv], size: R * (lv >= 4 ? .9 : .7) }); G.shake = Math.max(G.shake || 0, lv >= 4 ? 18 : lv * 4); }
  if (G.state === 'play') {
    const add = BLV_TIME[lv] + .5 * bx; G.time += add;
    G.texts.push({ x: p.x, y: p.y - R * .4, txt: `+${add.toFixed(add < 1 ? 1 : add % 1 ? 1 : 0)}秒`, life: 1, col: '#2f76d6', size: R * (bx || lv >= 4 ? .85 : .6) });
    if (lv >= 5) { G.skill = G.need; banner('スキル満タン！'); feverNow(); }
  }
  if (lv >= 4) { // 画面上の全消し
    G.fx.push({ k: 'flash', life: .5, max: .5, col: lv >= 5 ? '#e6fbff' : '#fff6c8' }); G.fx.push({ k: 'ring', x: p.x, y: p.y, r: Math.hypot(W, H), life: .7, max: .7, col: BLV_COL_FX[lv] });
    se(90, .5, 'sawtooth', .1); setTimeout(() => se(1400, .4, 'triangle', .07), 120);
    clearList(G.pieces.filter(q => !q.dead && q.y > -R)); return; }
  G.fx.push({ k: 'ring', x: p.x, y: p.y, r: rad, life: lv >= 2 ? .55 : .4, max: lv >= 2 ? .55 : .4, col: BLV_COL_FX[lv] }); se(lv >= 2 ? 100 : 140, lv >= 2 ? .35 : .25, 'sawtooth', .08);
  clearList(G.pieces.filter(q => !q.dead && Math.hypot(q.x - p.x, q.y - p.y) < rad));
}
/* 爆弾の合体：爆弾どうしはいくつでもつなげられ、数字を足したレベルに進化する（最大5）。
   5を超えたら5で止めて、余りは別のボムに（例：7→5と2、13→5と5と3）。丸数字（時間の追加）は1つ目のボムにまとめる。
   5のボムはつなぐときの経由地点にできるだけで、変化しない */
function mergeBombs(list) {
  const src = list.filter(p => (p.blv || 1) < 5);
  if (src.length < 2) return false; // 合体できる相手がいない
  let sum = src.reduce((a, b) => a + (b.blv || 1), 0); const bx = src.reduce((a, b) => a + (b.bx || 0), 0);
  const lvs = []; while (sum > 0) { lvs.push(Math.min(5, sum)); sum -= 5; }
  const spots = src.slice(-lvs.length).reverse().map(p => [p.x, p.y]); // 新しいボムは、つないだボムの最後の方の場所に置く
  for (const p of src) { p.dead = true; burst(p); }
  G.pieces = G.pieces.filter(p => !p.dead); registerAction();
  lvs.forEach((lv, i) => { const [x, y] = spots[i]; const n = addPiece('bomb', x, y); toBomb(n, lv, i === 0 ? bx : 0); n.pop = .35;
    G.fx.push({ k: 'ring', x, y, r: R * 2.2, life: .35, max: .35, col: BLV_COL_FX[lv] });
    G.texts.push({ x, y: y - R * 1.3, txt: `合体！ ${lv} ${BLV_NAME[lv]}`, life: 1.1, col: BLV_COL_FX[lv], size: R * .8 }); });
  const top = Math.max(...lvs); se(660, .08, 'triangle'); setTimeout(() => se(990 + top * 160, .18, 'triangle'), 80);
  return true;
}
/* フィーバー：ゲージはフィーバー中も裏でたまる。3回入るごとに、次に必要な量が5%ずつ増える（そのプレイの中だけ） */
const feverNeed = () => FEVER_MAX * (1 + .05 * Math.floor(G.feverCount / 3));
function startFever() { G.feverT = 7; G.time += 5; G.feverCount++; banner('FEVER!'); se(1200, .3, 'triangle'); if (G.state === 'play') bgm('fever'); } // 時間切れ後（ラストボム）にフィーバーになってもBGMは鳴らさない
function tryFever() { if (G.state !== 'play' || G.feverT > 0) return; const need = feverNeed(); if (G.fever >= need) { G.fever -= need; startFever(); } }
// ボム5：すぐフィーバー。フィーバー中なら、次のフィーバー1回分をゲージにためておく（損しない）
function feverNow() { if (G.feverT > 0) G.fever += feverNeed(); else startFever(); }
/* ========== スキル（野菜ごとのカットイン演出） ==========
 * ディズニー12原則：ステージング（盤面を少し暗くして帯で見せる）／予備動作（しゃがむ）／つぶしと伸ばし／
 * スローイン・スローアウト（イージング）／アーク（弧を描いて登場）／フォロースルー（揺れ戻り）／副次アクション（野菜ごとの粒）／
 * 誇張（大きく伸びる）／タイミング（発動の瞬間をためる）
 * 演出中はタイマーが止まる。チェーン操作はそのまま続けられる。 */
const CUT_DUR = 1.7, CUT_FIRE = .72;
const clamp01 = t => t < 0 ? 0 : t > 1 ? 1 : t;
const EZ = { out: t => 1 - (1 - t) ** 3, in: t => t * t * t, inOut: t => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2,
  back: t => { const c = 1.9; return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2; } };
// 野菜ごとの「粒」（副次アクション）と決めゼリフの色。登録がない野菜は見た目から自動で決める
const FLAVOR = {
  radish: { p: 'leaf', c2: '#4caf50' }, toumyou: { p: 'sprout', c2: '#9ccc65' }, komatsuna: { p: 'leaf', c2: '#2e7d32' }, spinach: { p: 'spark', c2: '#a5d6a7' },
  cucumber: { p: 'petal', c2: '#ffe14d' }, daikon: { p: 'leaf', c2: '#66bb6a' }, potato: { p: 'dust', c2: '#8d6e4a' }, pumpkin: { p: 'seed', c2: '#ffb74d' },
  carrot: { p: 'spark', c2: '#ff9800' }, tomato: { p: 'drop', c2: '#ff5a3c' }, eggplant: { p: 'seed', c2: '#f3e5ab' }, piman: { p: 'ringlet', c2: '#d6ffcf' },
  cabbage: { p: 'leaf', c2: '#dcedc8' }, onion: { p: 'tear', c2: '#9fd8ff' },
};
function flavor(id) {
  const v = V[id], L = v.look, f = FLAVOR[id];
  if (f) return { p: f.p, c1: L.body, c2: f.c2 };
  const p = L.top === 'sprout' ? 'sprout' : L.top === 'flower' ? 'petal' : L.gloss ? 'spark' : L.shape === 'lumpy' ? 'dust' : L.pattern === 'dots' || L.pattern === 'spots' ? 'seed' : 'leaf';
  return { p, c1: L.body, c2: L.light };
}
const hashN = s => { let h = 0; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) | 0; return Math.abs(h); };
function flavorBurst(id, x, y, n, spd = 1) {
  const f = flavor(id); if (G.cut) n = Math.round(n * (1 + .5 * G.cut.ri)); // レア度で粒を増やす
  for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2, v = (120 + Math.random() * 220) * spd;
    G.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 160, life: .7 + Math.random() * .5, max: 1.2, col: i % 2 ? f.c1 : f.c2, r: R * (.16 + Math.random() * .14), sh: f.p, rot: Math.random() * 6, vr: (Math.random() - .5) * 10 }); }
}
function useSkill() {
  if (!G || G.state !== 'play' || G.paused || G.cut || G.skill < G.need) return;
  G.skill = 0; G.skillUses++; registerAction();
  const v = V[save.my], h = hashN(save.my);
  G.cut = { id: save.my, kind: v.skill, t: 0, fired: false, tone: 520 + h % 7 * 60, flip: h % 2 ? 1 : -1, ri: RAR.indexOf(v.rarity) }; // ri：レア度（0=N〜4=UR）。高いほど派手に
  se(G.cut.tone * .5, .25, 'triangle', .06); // ため
  $('#board').classList.add('cutting');
}
function cutTick(dt) {
  const c = G.cut; c.t += dt;
  if (!c.fired && c.t >= CUT_FIRE) { c.fired = true; applySkill(); se(c.tone, .1); setTimeout(() => se(c.tone * 1.5, .2), 80);
    // レア度が高いほど：画面のゆれ・白い光・広がる輪・和音が増える
    G.shake = Math.max(G.shake || 0, 3 + c.ri * 4);
    if (c.ri >= 2) G.fx.push({ k: 'flash', life: .25 + .08 * c.ri, max: .25 + .08 * c.ri, col: c.ri >= 4 ? '#ffe6fb' : '#ffffff' });
    for (let i = 0; i <= c.ri; i++) G.fx.push({ k: 'ring', x: W / 2, y: H * .58, r: W * (.35 + .18 * i), life: .45 + .12 * i, max: .45 + .12 * i, col: RCOL[c.ri] === '#ffffff' ? V[c.id].look.light : RCOL[c.ri] });
    if (c.ri >= 3) [1.25, 1.5, 2].forEach((m, i) => setTimeout(() => se(c.tone * m, .25, 'triangle', .05), 160 + i * 90)); }
  if (c.t >= CUT_DUR) { G.cut = null; $('#board').classList.remove('cutting'); }
}
function applySkill() {
  const v = V[save.my], p = G.pw, P = G.pieces.filter(q => !q.bomb && !q.dead && q.y > 0), cx = W / 2, cy = H * .58;
  G.cut.cx = cx; G.cut.cy = cy;
  switch (v.skill) {
    case '縦': { const w = W * .085 * p; G.fx.push({ k: 'vband', x: cx, w, life: .45, max: .45, col: v.look.body }); clearList(P.filter(q => Math.abs(q.x - cx) < w)); flavorBurst(save.my, cx, H * .8, 14); break; }
    case '横': { const h = H * .065 * p; G.fx.push({ k: 'hband', y: cy, h, life: .45, max: .45, col: v.look.body }); clearList(P.filter(q => Math.abs(q.y - cy) < h)); flavorBurst(save.my, W * .85, cy, 14); break; }
    case '円': { const rad = W * (.15 + .07 * p); G.fx.push({ k: 'ring', x: cx, y: cy, r: rad, life: .5, max: .5, col: v.look.body }); clearList(P.filter(q => Math.hypot(q.x - cx, q.y - cy) < rad)); flavorBurst(save.my, cx, cy, 18); break; }
    case '下': { const h = H * (.1 + .06 * p); G.fx.push({ k: 'hband', y: H - h / 2, h: h / 2, life: .45, max: .45, col: '#8a5a34' }); clearList(P.filter(q => q.y > H - h)); flavorBurst(save.my, cx, H - R, 18, 1.3); break; }
    case '転': { const y1 = H * (.35 + Math.random() * .3), y2 = H * (.55 + Math.random() * .35), w = R * (1.3 + .7 * p), dx = W, dy = y2 - y1, L = Math.hypot(dx, dy);
      G.fx.push({ k: 'roll', y1, y2, w, life: .6, max: .6, t: 0, id: save.my });
      clearList(P.filter(q => Math.abs((q.x) * dy - (q.y - y1) * dx) / L < w)); break; }
    case '散': clearList(shuffle(P).slice(0, Math.round(7 + 5 * p))); flavorBurst(save.my, cx, cy, 22, 1.4); break;
    case '変': P.sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy)).slice(0, Math.round(6 + 5 * p)).forEach(q => { q.type = save.my; burst(q); }); flavorBurst(save.my, cx, cy, 16); break;
    case '爆': shuffle(P).slice(0, Math.round(2 + 2 * p)).forEach(q => { toBomb(q, 1, 0); G.bombs++; }); flavorBurst(save.my, cx, cy, 16); break;
    case '止': G.freezeT = 3 + 2 * p; flavorBurst(save.my, cx, cy, 16, .8); break;
    case '倍': G.x2T = 3 + 2.5 * p; flavorBurst(save.my, cx, cy, 16); break;
    case '再': clearList(shuffle(P).slice(0, Math.round(5 + 3 * p))); G.skill = Math.floor(G.need / 2); flavorBurst(save.my, cx, H * .85, 18); break;
    case '金': { clearList(shuffle(P).slice(0, Math.round(6 + 4 * p))); const b = 100 + GOLD_RAR[v.rarity] + 10 * slOf(save.my); G.ve += b; G.texts.push({ x: cx, y: cy, txt: `+${b}Ve`, life: 1.2, col: '#2c6b2f', size: R }); flavorBurst(save.my, cx, cy, 20); break; }
  }
}
// 野菜を「つぶし・伸ばし」付きで描く（sx*sy がほぼ1になるように＝体積を保つ）
function drawActor(id, x, y, size, sx, sy, rot = 0, alpha = 1) {
  const s = sprite(id, R), k = size / R; ctx.save(); ctx.globalAlpha = alpha; ctx.translate(x, y); ctx.rotate(rot); ctx.scale(sx, sy);
  ctx.drawImage(s.c, -s.half * k, -(s.half + s.off) * k, s.half * 2 * k, s.half * 2 * k); ctx.restore();
}
const sq = a => [1 + a, 1 / (1 + a)]; // a>0 横につぶれる a<0 縦に伸びる
function renderCut() {
  const c = G.cut, t = c.t, v = V[c.id], L = v.look;
  // ステージング：盤面を少し暗く（操作は見える程度）
  const dim = Math.sin(clamp01(t / CUT_DUR) * Math.PI); ctx.fillStyle = `rgba(20,30,15,${(.26 + .06 * c.ri) * dim})`; ctx.fillRect(-20, -20, W + 40, H + 40);
  if (c.ri >= 2) { // SR以上：帯のうしろで光線が回る
    ctx.save(); ctx.globalAlpha = .35 * dim * (c.ri / 4 + .4); ctx.translate(W * .25, H * .24); ctx.rotate(t * (1 + c.ri * .4));
    const n = 10 + c.ri * 3; ctx.fillStyle = c.ri >= 4 ? `hsl(${(t * 240) % 360},100%,75%)` : c.ri >= 3 ? '#ffd23f' : '#d38bff';
    for (let i = 0; i < n; i++) { ctx.rotate(Math.PI * 2 / n); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(W * 1.5, -W * .06); ctx.lineTo(W * 1.5, W * .06); ctx.fill(); }
    ctx.restore(); }
  // カットインの帯（スローイン→とどまる→スローアウト）
  const inT = EZ.out(clamp01(t / .25)), outT = EZ.in(clamp01((t - 1.35) / .3)), bx = (1 - inT) * -W * c.flip + outT * W * c.flip;
  const by = H * .16, bh = H * .17;
  ctx.save(); ctx.translate(bx, 0);
  ctx.beginPath(); ctx.moveTo(-20, by + 18); ctx.lineTo(W + 20, by - 18); ctx.lineTo(W + 20, by + bh - 18); ctx.lineTo(-20, by + bh + 18); ctx.closePath();
  const gr = ctx.createLinearGradient(0, by, W, by + bh); gr.addColorStop(0, L.body); gr.addColorStop(1, L.light); ctx.fillStyle = gr; ctx.fill();
  // ふち：N・Rは白、SRは紫、SSRは金、URは虹色
  if (c.ri >= 4) { const rb = ctx.createLinearGradient(0, 0, W, 0); ['#ff6b8b', '#ffb84d', '#fff27a', '#6dffb0', '#62c8ff', '#a98bff'].forEach((cl, i) => rb.addColorStop((i / 5 + t * .6) % 1, cl)); ctx.strokeStyle = rb; }
  else ctx.strokeStyle = ['#fff', '#fff', '#e3b8ff', '#ffd23f'][c.ri];
  ctx.lineWidth = 4 + (c.ri >= 2 ? c.ri * 1.5 : 0); ctx.stroke();
  if (c.ri >= 3) { // SSR以上：帯の上できらきら
    ctx.fillStyle = '#fff'; for (let i = 0; i < 6 + c.ri * 2; i++) { const sx = (i * 97 + t * 160) % (W + 40) - 20, sy = by + ((i * 53) % bh), ss = 3 + ((i + Math.floor(t * 8)) % 3) * 2;
      ctx.beginPath(); for (let j = 0; j < 8; j++) { const a = j * Math.PI / 4, rr = j % 2 ? ss * .35 : ss; ctx.lineTo(sx + Math.cos(a) * rr, sy + Math.sin(a) * rr); } ctx.fill(); } }
  if (c.ri >= 2) { ctx.font = `900 ${Math.min(30, W * .075)}px sans-serif`; ctx.textAlign = 'right'; ctx.textBaseline = 'top'; ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(0,0,0,.35)';
    const rt = RAR[c.ri], rx = W - 14, ry = by - 4 + (1 - EZ.back(clamp01((t - .15) / .3))) * -30; ctx.strokeText(rt, rx, ry); ctx.fillStyle = c.ri >= 3 ? '#ffd23f' : '#f3d9ff'; ctx.fillText(rt, rx, ry); }
  // 帯の中の主役：弧を描いて登場 → しゃがむ（予備動作）→ 伸びあがる（アクション）→ 揺れ戻り（フォロースルー）
  const ax = W * (.25 + .0 * c.flip), groundY = by + bh * .72, size = bh * .42;
  let x = ax, y = groundY, d = 0, rot = 0;
  if (t < .3) { const u = EZ.out(t / .3); x = ax - c.flip * W * .3 * (1 - u); y = groundY - Math.sin(u * Math.PI) * bh * .5; d = -.25 * (1 - u); rot = -c.flip * (1 - u) * .8; }
  else if (t < .42) { d = .35 * Math.sin((t - .3) / .12 * Math.PI); } // 着地のつぶれ
  else if (t < CUT_FIRE) { d = .45 * EZ.inOut((t - .42) / (CUT_FIRE - .42)); y = groundY + size * .05 * d; } // 予備動作：ぐっとしゃがむ
  else if (t < CUT_FIRE + .12) { d = -.45; y = groundY - size * .35; } // 伸びる（誇張）
  else { const u = t - CUT_FIRE - .12; d = -.3 * Math.exp(-u * 5) * Math.cos(u * 22); rot = .25 * Math.exp(-u * 4) * Math.sin(u * 18) * c.flip; } // 揺れ戻り
  const [sx, sy] = sq(d); drawActor(c.id, x, y, size, sx, sy, rot);
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  const tx = W * .42, nameA = clamp01((t - .2) / .2);
  ctx.globalAlpha = nameA; ctx.font = `900 ${Math.min(26, W * .062)}px sans-serif`; ctx.lineWidth = 6; ctx.strokeStyle = shade(L.body, -.45);
  const ty = by + bh * .46 + (1 - EZ.back(nameA)) * 20;
  ctx.strokeText(v.skillName, tx, ty); ctx.fillStyle = '#fff'; ctx.fillText(v.skillName, tx, ty);
  ctx.font = `800 ${Math.min(13, W * .032)}px sans-serif`; ctx.lineWidth = 4; ctx.strokeText(v.name + 'のスキル', tx, ty - bh * .3); ctx.fillText(v.name + 'のスキル', tx, ty - bh * .3);
  ctx.restore(); ctx.globalAlpha = 1;
  // 盤面上のアクション（スキルの種類ごとの動き）
  if (t >= CUT_FIRE - .05 && t < CUT_FIRE + .7) {
    const u = clamp01((t - CUT_FIRE + .05) / .75), cx = c.cx ?? W / 2, cy = c.cy ?? H * .58, big = R * (2.2 + .35 * c.ri), fade = 1 - EZ.in(u);
    switch (c.kind) {
      case '縦': { const yy = -big + EZ.in(clamp01(u * 1.6)) * (H + big * 2); drawActor(c.id, cx, yy, big, .7, 1.5, 0, fade); break; }
      case '横': { const xx = -big + EZ.inOut(clamp01(u * 1.4)) * (W + big * 2); drawActor(c.id, xx, cy, big, 1.6, .65, 0, fade); break; }
      case '円': drawActor(c.id, cx, cy, big * (1 + EZ.out(u) * .6), 1, 1, EZ.out(u) * Math.PI * 4, fade); break;
      case '下': { const yy = H * .35 + EZ.in(clamp01(u * 1.3)) * H * .75; drawActor(c.id, cx, yy, big, .75, 1.4, 0, fade); break; }
      case '散': case '再': case '金': { const yy = cy - Math.sin(u * Math.PI) * H * .25, [a, b] = sq(u < .15 ? .4 : -.25 * (1 - u)); drawActor(c.id, cx, yy, big, a, b, 0, fade); break; }
      case '変': drawActor(c.id, cx, cy, big * (1 + Math.sin(u * Math.PI) * .3), 1, 1, Math.sin(u * 20) * .2 * (1 - u), fade); break;
      case '爆': { const inf = u < .55 ? EZ.inOut(u / .55) * .7 : 0; if (u < .55) drawActor(c.id, cx, cy, big * (1 + inf), 1 + inf * .15, 1 - inf * .1, Math.sin(u * 60) * .05, 1); break; }
      case '止': { drawActor(c.id, cx, cy, big, 1, 1, 0, fade); ctx.globalAlpha = .55 * fade; ctx.fillStyle = '#bfe8ff'; ctx.beginPath(); ctx.arc(cx, cy - R * .2, big * 1.1, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1; break; }
      case '倍': { const sp = EZ.out(u) * W * .22; drawActor(c.id, cx - sp, cy, big, 1, 1, -.2 * u, fade); drawActor(c.id, cx + sp, cy, big, 1, 1, .2 * u, fade); break; }
    }
  }
}


/* かぜ：詰まったときに盤面の並びを変える（ツムツムのシャッフルのように） */
const WIND_CD = 0; // 待ち時間なし（連打OK）
// 1回ではほんの少し揺れるだけ。続けて押すと（0.7秒以内）勢いが足されて強くなる。最大で以前の強さくらい
function wind() {
  if (!G || G.state !== 'play' || G.paused) return;
  const streak = G.elapsed - (G.windLast ?? -9) < .7; G.windLast = G.elapsed;
  G.windN = streak ? Math.min(6, (G.windN || 0) + 1) : 1;
  if (!streak) G.windDir = -(G.windDir || -1); // 連打中は同じ向き
  G.winds++; G.chain = []; dragging = false;
  const dir = G.windDir, pw = .22 + .06 * (G.windN - 1);
  for (const p of G.pieces) {
    const up = R * (.28 + Math.random() * .3) * (p.y / H + .4) * pw, side = (dir * R * (.12 + Math.random() * .2) + (Math.random() - .5) * R * .2) * pw;
    p.px -= side; p.py += up; // 今の動きに少しずつ足す（連打で勢いがたまる）
    p.av += (Math.random() - .5) * .3 * pw;
  }
  G.fx.push({ k: 'wind', dir, life: .5 + .05 * G.windN, max: .5 + .05 * G.windN, a: .35 + .1 * G.windN });
  windSound(.35 + .11 * G.windN); if (G.windN >= 3) banner('かぜ〜！');
}
function windSound(vol = 1) {
  if (!save.se) return; const c = ac(); if (!c || !AU.noise) return;
  try { const s = c.createBufferSource(), f = c.createBiquadFilter(), e = c.createGain(); s.buffer = AU.noise; s.loop = true; f.type = 'bandpass'; f.Q.value = 1.2;
    f.frequency.setValueAtTime(400, c.currentTime); f.frequency.exponentialRampToValueAtTime(2200, c.currentTime + .35); f.frequency.exponentialRampToValueAtTime(600, c.currentTime + .7);
    e.gain.setValueAtTime(.0001, c.currentTime); e.gain.exponentialRampToValueAtTime(.12 * vol, c.currentTime + .12); e.gain.exponentialRampToValueAtTime(.0001, c.currentTime + .75);
    s.connect(f); f.connect(e); e.connect(AU.se); s.start(); s.stop(c.currentTime + .8); } catch (e) { }
}
$('#bWind').onclick = () => wind();

/* 入力 */
function pos(e) { const r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left) * W / r.width, y: (e.clientY - r.top) * H / r.height }; }
/* 当たり判定（甘め）：タップは野菜の1.3倍、なぞり中は同じ種類だけを1.75倍の範囲で探す */
const TAP_HIT = 1.3, DRAG_HIT = 1.75, LINK_DIST = 3.6;
function hit(x, y, type, k = TAP_HIT) { let best = null, bd = 1e9; for (const p of G.pieces) { if (p.dead || (type && p.type !== type)) continue; const d = Math.hypot(p.x - x, p.y - y); if (d < p.r * k && d < bd) { bd = d; best = p; } } return best; }
let dragging = false;
cv.addEventListener('pointerdown', e => {
  if (!G || G.state !== 'play' || G.paused) return; e.preventDefault(); try { cv.setPointerCapture(e.pointerId); } catch (_) { }
  const { x, y } = pos(e), p = hit(x, y); if (!p) return;
  G.chain = [p]; dragging = true; se(p.bomb ? 300 : 500, .04); // 爆弾は指をはなしたときに爆発（なぞれば合体）
});
cv.addEventListener('pointermove', e => {
  if (!dragging || !G || G.state !== 'play' || !G.chain.length) return;
  const { x, y } = pos(e), ch = G.chain, lp = ch[ch.length - 1];
  // 戻る操作：1つ前の野菜に指が戻ったら外す
  if (ch.length > 1) { const pv = ch[ch.length - 2]; if (Math.hypot(pv.x - x, pv.y - y) < pv.r * 1.05) { ch.pop(); se(400, .03); return; } }
  // 次の野菜：まだつないでいない同じ種類を、広めの範囲で探す
  let q = null, bd = 1e9;
  for (const p of G.pieces) {
    if (p.dead || ch.includes(p)) continue;
    if (ch[0].bomb ? !p.bomb : (p.bomb || p.type !== ch[0].type)) continue; // 爆弾どうしは数字に関係なく、いくつでもつなげられる
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < p.r * DRAG_HIT && d < bd && Math.hypot(p.x - lp.x, p.y - lp.y) < R * LINK_DIST) { bd = d; q = p; }
  }
  if (q) { ch.push(q); se(500 + ch.length * 40, .04); }
});
function endDrag() {
  if (!dragging) return; dragging = false; if (!G) return;
  const ch = G.chain; G.chain = [];
  if (ch.length && ch[0].bomb) { if (G.state !== 'play') return; const live = ch.filter(p => !p.dead); if (live.length >= 2) { if (!mergeBombs(live)) se(300, .05); } else if (live.length) explode(live[0]); return; }
  if (ch.length >= 3 && G.state === 'play') {
    const n = ch.length, l = ch[n - 1], lx = l.x, ly = l.y;
    registerAction(); G.ve += G.combo; G.maxChain = Math.max(G.maxChain, n);
    clearList(ch, 1, n); if (n >= 7) makeBomb(lx, ly, n - 7); else se(700 + n * 30, .08); // 8つ以上は1つにつき丸数字＋1（爆発で+0.5秒）
  }
}
cv.addEventListener('pointerup', endDrag); cv.addEventListener('pointercancel', endDrag);
$('#bSkill').onclick = () => useSkill();
document.addEventListener('keydown', e => {
  if (cur !== 'sGame' || !G) return;
  if (e.code === 'Space') { e.preventDefault(); useSkill(); }
  if (e.code === 'KeyZ') wind();
  if (e.code === 'Escape') { if (G.paused) $('#bResume').click(); else $('#bPause').click(); }
});
$('#bPause').onclick = () => { if (!G || G.state === 'end') return; G.paused = true; endDrag(); $('#pauseOv').classList.remove('hidden'); };
$('#bResume').onclick = () => { if (!G) return; G.paused = false; last = performance.now(); $('#pauseOv').classList.add('hidden'); };
$('#bQuit').onclick = () => { if (G) G.ended = true; $('#board').classList.remove('cutting'); cancelAnimationFrame(rafId); $('#pauseOv').classList.add('hidden'); G = null; show('sHome'); };

/* 描画 */
// 野菜ごとの粒（葉っぱ・新芽・花びら・なみだ・たね・きらきら・つち・しずく）
function drawPart(q) {
  const r = q.r; ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(q.rot); ctx.beginPath();
  switch (q.sh) {
    case 'leaf': ctx.ellipse(0, 0, r * 1.3, r * .6, 0, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,.6)'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(-r * 1.1, 0); ctx.lineTo(r * 1.1, 0); ctx.stroke(); break;
    case 'petal': for (let i = 0; i < 5; i++) { ctx.ellipse(Math.cos(i * 1.257) * r * .6, Math.sin(i * 1.257) * r * .6, r * .5, r * .32, i * 1.257, 0, Math.PI * 2); } ctx.fill(); break;
    case 'sprout': ctx.lineWidth = r * .35; ctx.strokeStyle = q.col; ctx.moveTo(0, r); ctx.lineTo(0, 0); ctx.stroke(); ctx.beginPath(); ctx.ellipse(-r * .5, -r * .2, r * .55, r * .3, -.5, 0, Math.PI * 2); ctx.ellipse(r * .5, -r * .2, r * .55, r * .3, .5, 0, Math.PI * 2); ctx.fill(); break;
    case 'tear': case 'drop': ctx.moveTo(0, -r * 1.3); ctx.quadraticCurveTo(r, 0, 0, r * .8); ctx.quadraticCurveTo(-r, 0, 0, -r * 1.3); ctx.fill(); break;
    case 'seed': ctx.ellipse(0, 0, r * .5, r * .8, 0, 0, Math.PI * 2); ctx.fill(); break;
    case 'spark': for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, rr = i % 2 ? r * .45 : r * 1.3; ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); } ctx.closePath(); ctx.fill(); break;
    case 'ringlet': ctx.lineWidth = r * .4; ctx.strokeStyle = q.col; ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke(); break;
    default: ctx.arc(0, 0, r * .8, 0, Math.PI * 2); ctx.fill(); // dust
  }
  ctx.restore();
}
function render() {
  ctx.clearRect(0, 0, W, H); ctx.save();
  if (G.shake > 0) ctx.translate((Math.random() - .5) * G.shake, (Math.random() - .5) * G.shake); // 画面のゆれ
  for (const f of G.fx) {
    const a = f.life / f.max; ctx.globalAlpha = a * .55; ctx.fillStyle = f.col;
    if (f.k === 'ring') { ctx.beginPath(); ctx.arc(f.x, f.y, f.r * (1.15 - a * .15), 0, Math.PI * 2); ctx.fill(); }
    else if (f.k === 'flash') { ctx.globalAlpha = a * .85; ctx.fillRect(-20, -20, W + 40, H + 40); }
    else if (f.k === 'vband') ctx.fillRect(f.x - f.w, 0, f.w * 2, H);
    else if (f.k === 'hband') ctx.fillRect(0, f.y - f.h, W, f.h * 2);
    else if (f.k === 'wind') { const t = 1 - f.life / f.max; ctx.globalAlpha = Math.sin(t * Math.PI) * (f.a || .7); ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3; ctx.lineCap = 'round';
      for (let i = 0; i < 9; i++) { const y = H * (.1 + i * .1), x0 = f.dir > 0 ? -W * .4 + t * W * 1.6 - (i % 3) * 40 : W * 1.4 - t * W * 1.6 + (i % 3) * 40; ctx.beginPath(); ctx.moveTo(x0, y); ctx.quadraticCurveTo(x0 + f.dir * 40, y - 14, x0 + f.dir * 90, y); ctx.stroke(); } }
    else if (f.k === 'roll') { ctx.globalAlpha = 1; const x = f.t * W, y = f.y1 + (f.y2 - f.y1) * f.t, s = sprite(f.id, R); const k = f.w / R * 1.2;
      ctx.save(); ctx.translate(x, y); ctx.rotate(f.t * 12); ctx.drawImage(s.c, -s.half * k, -(s.half + s.off) * k, s.half * 2 * k, s.half * 2 * k); ctx.restore(); }
  }
  ctx.globalAlpha = 1;
  const inChain = new Set(G.chain), t = G.elapsed;
  for (const p of G.pieces) {
    if (p.y < -R * 2) continue;
    const sp = sprite(p.bomb ? `b:${p.blv || 1}:${p.bx || 0}` : p.type, R); let k = p.r / R;
    if (inChain.has(p)) { k *= 1.12; ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 1.18, 0, Math.PI * 2); ctx.fill(); }
    else if (p.bomb) k *= 1 + Math.sin(t * (8 + 4 * ((p.blv || 1) - 1))) * (.04 + .02 * ((p.blv || 1) - 1));
    if (p.pop) k *= 1 + Math.sin(p.pop / .35 * Math.PI) * .4;
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.ang); ctx.drawImage(sp.c, -sp.half * k, -(sp.half + sp.off) * k, sp.half * 2 * k, sp.half * 2 * k); ctx.restore();
  }
  if (G.cut) renderCut();
  if (G.chain.length > 1) {
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const [w, c] of [[R * .36, 'rgba(62,142,65,.55)'], [R * .18, '#fff']]) { ctx.lineWidth = w; ctx.strokeStyle = c; ctx.beginPath(); G.chain.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); ctx.stroke(); }
  }
  if (G.chain.length) {
    const l = G.chain[G.chain.length - 1], n = G.chain.length;
    ctx.fillStyle = n >= 7 ? '#e63946' : '#3E8E41'; ctx.beginPath(); ctx.arc(l.x + R * .8, l.y - R * .9, R * .45, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = `900 ${R * .55}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(n, l.x + R * .8, l.y - R * .88);
  }
  for (const q of G.parts) { ctx.globalAlpha = Math.max(0, q.life / q.max); ctx.fillStyle = q.col; if (q.sh) drawPart(q); else { ctx.beginPath(); ctx.arc(q.x, q.y, q.r, 0, Math.PI * 2); ctx.fill(); } }
  ctx.globalAlpha = 1; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const tx of G.texts) { ctx.globalAlpha = Math.min(1, tx.life * 2); ctx.font = `900 ${tx.size}px sans-serif`; ctx.lineWidth = 4; ctx.strokeStyle = '#fff'; ctx.strokeText(tx.txt, tx.x, tx.y); ctx.fillStyle = tx.col; ctx.fillText(tx.txt, tx.x, tx.y); }
  ctx.globalAlpha = 1;
  ctx.restore();
}
const hc = {};
const setT = (id, v) => { if (hc[id] !== v) { hc[id] = v; $(id).textContent = v; } };
function hud() {
  setT('#gScore', fmt(G.score)); setT('#gVeNow', String(G.ve));
  const tm = Math.ceil(G.time); setT('#gTime', String(tm));
  const te = $('#gTime'); te.classList.toggle('low', tm <= 10 && G.state === 'play'); te.classList.toggle('freeze', G.freezeT > 0 || !!G.cut);
  $('#board').classList.toggle('fever', G.feverT > 0); $('#board').classList.toggle('freeze', G.freezeT > 0);
  $('#gFevBar').classList.toggle('on', G.feverT > 0);
  $('#gFev').style.width = (G.feverT > 0 ? G.feverT / 7 * 100 : Math.min(1, G.fever / feverNeed()) * 100) + '%';
  setT('#gFevLab', G.cut ? 'スキル発動中！ 時間ストップ' : G.feverT > 0 ? 'FEVER!! スコア3倍' : G.x2T > 0 ? 'スコア2倍中！' : G.freezeT > 0 ? '時間ストップ中！' : 'フィーバーゲージ');
  const sb = $('#bSkill'); sb.style.setProperty('--p', (G.skill / G.need * 100) + '%'); sb.classList.toggle('ready', G.skill >= G.need);
  setT('#gSkillLab', G.skill >= G.need ? 'スキル！' : `${G.skill}/${G.need}`);
  setT('#gCombo', G.combo > 1 && G.elapsed - G.lastAct < 2.5 ? `${G.combo} COMBO` : '');
}
function banner(txt, cls) { const b = $('#banner'); b.textContent = txt; b.classList.remove('show', 'quick'); void b.offsetWidth; b.classList.add('show'); if (cls) b.classList.add(cls); }

/* 結果 */
async function finish() {
  const g = G; g.ended = true; cancelAnimationFrame(rafId); $('#board').classList.remove('cutting'); G = null;
  let earned, gain, lvUp = 0, isBest, rl = null; // rl＝アイテム5つ全部のときのルーレットの結果 { seg, prize }
  const all5 = ITEMS.every(it => g.items[it.id]);
  if (NET.on && NET.play) { // オンライン：獲得Ve・経験値・自己ベスト・ルーレットはサーバーで計算
    try { const r = await rpc('vl_finish_play', { p_play: NET.play, p_score: g.score, p_ve: Math.min(g.ve, 2147483647) }); NET.play = null;
      if (r.ok) { earned = r.earned; gain = r.gain; lvUp = r.lvUp; isBest = r.isBest; rl = r.roulette || null; applyState(r.state); } else toast(errMsg(r)); }
    catch (e) { toast('通信エラー：今回の記録はサーバーに送れませんでした'); }
  }
  if (earned === undefined) {
    if (NET.on) { earned = 0; gain = 0; isBest = false; }
    else {
      if (all5) rl = rollRoulette();
      earned = Math.round((g.ve + Math.floor(g.score / VE_PER_SCORE)) * (g.items.coin ? (rl && rl.prize === 'coin15' ? 15 : 1.5) : 1));
      if (rl && rl.prize === 'veg3') giveLocal(save.my, 3); // オフラインは受取箱が無いので、そのまま渡す
      isBest = g.score > save.best; if (isBest) { save.best = g.score; earned += 300; }
      addVe(earned); gain = 10 + Math.floor(g.score / 3000);
      save.exp += gain; while (save.exp >= expNeed(save.level)) { save.exp -= expNeed(save.level); save.level++; lvUp++; }
    }
  }
  if (rl) await showRoulette(rl); // アイテム5つ全部：リザルトの前にルーレット（2026-12-09）
  save.totalCleared += g.cleared; save.plays++;
  const d = new Date(); save.scores.push({ score: g.score, my: save.my, date: `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}` });
  save.scores.sort((a, b) => b.score - a.score); save.scores = save.scores.slice(0, 30);
  const m = checkMissions({ score: g.score, bombs: g.bombs, maxChain: g.maxChain, feverCount: g.feverCount, myCleared: g.myCleared, skillUses: g.skillUses, vcCleared: g.vcCleared, greenCleared: g.greenCleared });
  persist();
  if (m.cleared.length) gainReward('mission', m.cleared.length, 200 * m.cleared.length);
  if (m.card) gainReward('card', 1, 1500);
  // 得点の内訳（四捨五入のずれは素点で調整）
  const B = { chain: Math.round(g.bd.chain), fever: Math.round(g.bd.fever), sl: Math.round(g.bd.sl), my: Math.round(g.bd.my), item: Math.round(g.bd.item), skill: g.skillBonus || 0 };
  B.raw = Math.max(0, g.score - B.chain - B.fever - B.sl - B.my - B.item - B.skill);
  $('#rNew').innerHTML = isBest ? '<span class="newrec">NEW RECORD!（+300Ve）</span>' : `<span style="font-size:13px">ハイスコア ${fmt(save.best)}</span>`;
  // 使ったアイテムの効果
  const baseVe = g.ve + Math.floor(g.score / VE_PER_SCORE), coinMul = rl && rl.prize === 'coin15' ? 15 : 1.5, coinPlus = Math.round(baseVe * coinMul) - baseVe;
  const SHORT = { score: 'じょうろ', coin: 'かご', time: '日時計', bomb: '肥料', five: 'ばさみ' };
  const EFF = { score: `スコア×1.1 → <b>+${fmt(B.item)}点</b>`, coin: `Veコイン×${coinMul} → <b>+${fmt(coinPlus)}Ve</b>${coinMul === 15 ? ' <span class="rlHit">ルーレット大当たり！</span>' : ''}`, time: '制限時間 <b>65秒</b>（+5秒）', bomb: 'ボム<b>2個</b>を置いてスタート', five: '野菜<b>4種類</b>でプレイ（つなげやすい）' };
  const used = ITEMS.filter(it => g.items[it.id]);
  $('#rItems').classList.toggle('hidden', !used.length);
  $('#rItems').innerHTML = used.length ? `<b class="riT">アイテム効果</b>` + used.map(it => `<div>・${SHORT[it.id]}：${EFF[it.id]}</div>`).join('') : '';
  resultFx(g.score, isBest, B);
  $('#rGrid').innerHTML = [['最大チェーン', g.maxChain], ['ボム', g.bombs], ['フィーバー', g.feverCount + '回'], ['最大コンボ', g.maxCombo], ['消した野菜', g.cleared], ['スキル', g.skillUses + '回'], 
    [g.items.coin ? '獲得Ve（かご×1.5）' : '獲得Veコイン', `<span><i class="ve"></i>${earned}</span>`], ['経験値', `+${gain}${lvUp ? ' Lv UP!' : ''}`]].map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join('');
  $('#rMis').innerHTML = m.cleared.length ? `<b>ミッションクリア！（各 <i class="ve"></i>200）</b><br>${m.cleared.join('<br>')}${m.card ? '<br><b>カードコンプリート！ <i class="ve"></i>1,500</b>' : ''}` : '<span style="color:var(--sub)">今回クリアしたミッションはありません</span>';
  const tv = V[types[rnd(types.length)]];
  { const tr = tv.trivia ? tv.trivia[rnd(tv.trivia.length)] : '', np = nutPoint(tv); /* 同じ文が2回出ないように */
  $('#rTip').innerHTML = `<b style="color:var(--leafD)">🥬 今日の豆知識：${tv.name}</b><br>${tr}${np && np !== tr ? `<br><small>${np}</small>` : ''}`; }
  show('sResult');
}
/* ---- アイテム5つ全部のルーレット（2026-12-09）----
   区切り（時計回り・順番どおり）：ハズレ32％／かご15倍 2％／ハズレ31％／かご15倍 2％／ハズレ32％／マイ野菜3個 1％。
   矢は3本まで：ハズレなら投げ直し、当たったらそこで終わり（2026-12-09 夜）。
   当たる場所はサーバー（オンライン）か端末（オフライン）が先に決め、矢はそこに刺さるように飛ぶ（見た目は山なりに投げる）。
   見た目は3D（three.js）。使えない端末は2Dの絵で同じ流れ */
const RL_SEG = [{ p: 32, k: 'miss' }, { p: 2, k: 'coin15' }, { p: 31, k: 'miss' }, { p: 2, k: 'coin15' }, { p: 32, k: 'miss' }, { p: 1, k: 'veg3' }], RL_MAX = 3;
function rollOne() { let r = Math.random() * 100; for (let i = 0; i < RL_SEG.length; i++) { r -= RL_SEG[i].p; if (r < 0) return i; } return 5; }
function rollRoulette() { const segs = []; let seg = 0; for (let k = 0; k < RL_MAX; k++) { seg = rollOne(); segs.push(seg); if (RL_SEG[seg].k !== 'miss') break; } return { seg, prize: RL_SEG[seg].k, segs }; }
const RL_STARTS = (() => { const a = []; let acc = 0; RL_SEG.forEach(sg => { a.push(acc); acc += sg.p / 100; }); return a; })();
const rlLocal = seg => (RL_STARTS[seg] + RL_SEG[seg].p / 100 * (.2 + Math.random() * .6)) * Math.PI * 2; // 区切りの中（はしは少し避ける）
function showRoulette(rl) {
  return new Promise(resolve => {
    const segs = rl.segs && rl.segs.length ? rl.segs : [rl.seg];
    const ov = document.createElement('div'); ov.className = 'rlOv';
    ov.innerHTML = `<div class="rlBox"><h3>ボーナスルーレット！</h3><p class="rlSub">アイテムを​5つ全部​使ったので​挑戦できます。​矢は​${RL_MAX}本まで、​ハズレなら​投げ直し！</p>
      <div class="rlStage"><canvas class="rlCv" width="640" height="760"></canvas><div class="rlArrows"></div></div>
      <div class="rlLeg"><span><i style="background:#ffd23f"></i>かご×15</span><span><i style="background:#e63946"></i>マイ野菜×3</span><span><i style="background:#e9e3d3"></i>ハズレ</span></div>
      <div class="rlRes"></div><button class="btn orange rlBtn">矢を​投げる</button></div>`;
    $('#app').appendChild(ov); zwWrap(ov); ac();
    const btn = ov.querySelector('.rlBtn'), box = ov.querySelector('.rlRes'), arrowsEl = ov.querySelector('.rlArrows'), cv = ov.querySelector('.rlCv');
    let i = 0, busy = false, done = false, R = null;
    const left = () => { arrowsEl.innerHTML = Array.from({ length: RL_MAX }, (_, k) => `<i class="${k < i ? 'used' : ''}"></i>`).join(''); };
    left();
    const close = () => { if (done) return; done = true; R && R.stop(); ov.remove(); resolve(); };
    const onHit = () => {
      const k = RL_SEG[segs[i]].k; i++; left();
      setTimeout(() => {
        if (k === 'miss' && i < segs.length) { // まだ矢がある：投げ直し
          box.innerHTML = `<b>ハズレ…</b><small>あと​${RL_MAX - i}本！​もう一度！</small>`; se(300, .2, 'triangle', .05); zwWrap(box);
          btn.textContent = 'もう1本​投げる'; zwWrap(btn); btn.disabled = false; busy = false; R.resume(); return;
        }
        if (k === 'miss') { box.innerHTML = '<b>ざんねん…ハズレ</b><small>また​挑戦してね</small>'; se(300, .2, 'triangle', .05); }
        else { box.innerHTML = k === 'coin15' ? '<b class="win">大当たり！</b><small>今回の​ほくほく収穫かごが​<b>15倍</b>に！</small>' : `<b class="win">超大当たり！</b><small>マイ野菜​<b>${V[save.my].name}</b>を​3個${NET.on ? '​（受取箱に​届きます）' : 'ゲット！'}</small>`;
          ov.classList.add('won'); R.win(); [880, 1100, 1320, 1760].forEach((f, n) => setTimeout(() => se(f, .2, 'triangle', .07), n * 110)); }
        zwWrap(box); btn.textContent = 'OK'; btn.disabled = false; btn.onclick = close;
      }, 650);
    };
    btn.onclick = () => { if (busy || !R) return; busy = true; btn.disabled = true; btn.textContent = '…'; box.innerHTML = ''; se(600, .1, 'sine', .06); R.throw(segs[i], onHit); };
    btn.disabled = true;
    loadThree().then(ok => { if (done) return; if (ok) { try { R = roulette3D(cv); } catch (e) { R = null; } } if (!R) R = roulette2D(cv); btn.disabled = false; });
  });
}
const RL_COL = { miss: ['#fff4d6', '#ffd27a'], coin15: ['#ffc21a'], veg3: ['#e63946'] };
// 3D：つやのある円盤・金のふち・電球のふち飾り・山なりに飛んで刺さる矢（刺さるとぶるっとふるえる＝フォロースルー）
function roulette3D(cv) {
  const T = window.THREE, W = 640, H = 760, L = h => new T.Color(h).convertSRGBToLinear(); // 色は sRGB → リニアに直して渡す（白っぽくならない）
  const rd = new T.WebGLRenderer({ canvas: cv, antialias: true, alpha: true }); rd.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); rd.setSize(W, H, false);
  rd.outputEncoding = T.sRGBEncoding; rd.toneMapping = T.ACESFilmicToneMapping; rd.toneMappingExposure = 1.0;
  const sc = new T.Scene(), cam = new T.PerspectiveCamera(34, W / H, .1, 80); cam.position.set(0, .7, 13.6); cam.lookAt(0, 1.0, 0);
  sc.environment = envMap3D(rd);
  sc.add(new T.HemisphereLight(0xfff2d8, 0x302018, .55));
  const key = new T.DirectionalLight(0xffffff, 1.1); key.position.set(3, 5, 6); sc.add(key);
  const rimL = new T.DirectionalLight(0xbfe0ff, .9); rimL.position.set(-4, 3, -5); sc.add(rimL);
  const R0 = 3.1, wheel = new T.Group(), tilt = new T.Group(); tilt.add(wheel); tilt.position.set(0, 1.4, 0); tilt.rotation.x = -.12; sc.add(tilt);
  // 台
  const gold = new T.MeshPhysicalMaterial({ color: L(0xffc94a), metalness: .95, roughness: .22, clearcoat: .6 });
  const wood = new T.MeshPhysicalMaterial({ color: L(0x8a4f22), roughness: .45, clearcoat: .8, clearcoatRoughness: .2 });
  const pole = new T.Mesh(new T.CylinderGeometry(.22, .3, 5, 24), wood); pole.position.set(0, -2.2, -.5); sc.add(pole);
  const base = new T.Mesh(new T.CylinderGeometry(1.7, 2, .45, 40), wood); base.position.set(0, -4.6, -.5); sc.add(base);
  const baseRim = new T.Mesh(new T.TorusGeometry(1.75, .08, 12, 60), gold); baseRim.rotation.x = Math.PI / 2; baseRim.position.set(0, -4.38, -.5); sc.add(baseRim);
  // 円盤：区切りごとに扇形（角度がそのまま使える）
  RL_SEG.forEach((sg, k) => {
    const c = RL_COL[sg.k], a1 = RL_STARTS[k] * Math.PI * 2, al = sg.p / 100 * Math.PI * 2;
    const m = new T.MeshPhysicalMaterial({ color: L(c[(k >> 1) % c.length] || c[0]), roughness: .28, clearcoat: 1, clearcoatRoughness: .08, metalness: sg.k === 'coin15' ? .35 : 0, emissive: sg.k === 'miss' ? 0 : L(c[0]), emissiveIntensity: sg.k === 'miss' ? 0 : .18 });
    const w = new T.Mesh(new T.CircleGeometry(R0, Math.max(6, Math.round(al * 30)), a1, al), m); wheel.add(w);
    // 区切りの線（金）
    const ln = new T.Mesh(new T.BoxGeometry(R0, .05, .06), gold); ln.position.set(Math.cos(a1) * R0 / 2, Math.sin(a1) * R0 / 2, .03); ln.rotation.z = a1; wheel.add(ln);
    // 文字・しるし
    const mid = a1 + al / 2, lab = rlLabel(sg.k); if (lab) { const sp = new T.Mesh(new T.PlaneGeometry(lab.w, lab.h), new T.MeshBasicMaterial({ map: lab.tex, transparent: true, depthWrite: false }));
      const rr = sg.k === 'miss' ? R0 * .62 : R0 + .55; sp.position.set(Math.cos(mid) * rr, Math.sin(mid) * rr, .05); sp.rotation.z = sg.k === 'miss' ? mid - Math.PI / 2 : 0; sp.userData.upright = sg.k !== 'miss'; wheel.add(sp); }
  });
  const ring = new T.Mesh(new T.TorusGeometry(R0, .16, 16, 90), gold); wheel.add(ring);
  const side = new T.Mesh(new T.CylinderGeometry(R0, R0, .35, 90, 1, true), gold); side.rotation.x = Math.PI / 2; side.position.z = -.17; wheel.add(side);
  const back = new T.Mesh(new T.CircleGeometry(R0, 90), wood); back.position.z = -.34; back.rotation.y = Math.PI; wheel.add(back);
  // まん中：マイ野菜
  const hub = new T.Mesh(new T.CylinderGeometry(.85, .85, .3, 48), new T.MeshPhysicalMaterial({ color: L(0xffffff), roughness: .3, clearcoat: 1 })); hub.rotation.x = Math.PI / 2; hub.position.z = .12; wheel.add(hub);
  const hubRing = new T.Mesh(new T.TorusGeometry(.86, .07, 10, 48), gold); hubRing.position.z = .27; wheel.add(hubRing);
  const img = new Image(), mt = new T.Texture(img); img.onload = () => { mt.needsUpdate = true; }; img.src = icon(save.my); mt.encoding = T.sRGBEncoding;
  const face = new T.Mesh(new T.PlaneGeometry(1.4, 1.4), new T.MeshBasicMaterial({ map: mt, transparent: true })); face.position.z = .29; wheel.add(face); face.userData.upright = true;
  // ふちの電球（交互に点滅、当たると追いかけっこ）
  const bulbs = []; for (let k = 0; k < 28; k++) { const a = k / 28 * Math.PI * 2, b = new T.Mesh(new T.SphereGeometry(.11, 12, 10), new T.MeshStandardMaterial({ color: L(0xfff3c0), emissive: L(0xffd24a), emissiveIntensity: 1, roughness: .2 })); b.position.set(Math.cos(a) * (R0 + .02), Math.sin(a) * (R0 + .02), .16); wheel.add(b); bulbs.push(b); }
  // 真上の目じるし（三角）
  const ptr = new T.Mesh(new T.ConeGeometry(.28, .6, 3), gold); ptr.rotation.z = Math.PI; ptr.position.set(0, R0 + .55, .35); tilt.add(ptr);
  // 光の粒（当たったとき）
  const gtex = glowTex3D(T), sparks = [];
  const glow = new T.Sprite(new T.SpriteMaterial({ map: gtex, color: 0xffe08a, transparent: true, blending: T.AdditiveBlending, depthWrite: false, opacity: .35 })); glow.scale.set(9, 9, 1); glow.position.set(0, 1.4, -1); sc.add(glow);
  const mkArrow = () => { const g = new T.Group(); const sh = new T.Mesh(new T.CylinderGeometry(.045, .045, 2.2, 10), new T.MeshPhysicalMaterial({ color: L(0x9a6530), roughness: .4, clearcoat: .6 })); sh.rotation.x = Math.PI / 2; sh.position.z = 1.1; g.add(sh);
    const tip = new T.Mesh(new T.ConeGeometry(.12, .4, 16), new T.MeshStandardMaterial({ color: L(0xcfd8e3), metalness: 1, roughness: .2 })); tip.rotation.x = -Math.PI / 2; tip.position.z = -.15; g.add(tip);
    const fm = new T.MeshPhysicalMaterial({ color: L(0xe63946), roughness: .35, clearcoat: .8, side: T.DoubleSide });
    for (let k = 0; k < 3; k++) { const fl = new T.Mesh(new T.PlaneGeometry(.5, .26), fm); fl.position.z = 2.05; fl.rotation.z = k * Math.PI * 2 / 3; fl.rotation.y = Math.PI / 2; const p = new T.Group(); p.add(fl); p.rotation.z = k * Math.PI * 2 / 3; g.add(p); }
    g.scale.setScalar(1.35); return g; };   // 矢は -z の向きに先がある
  let ang = 0, spd = 2.6, phase = 'spin', t0 = 0, a0 = 0, aEnd = 0, hitL = 0, raf = 0, last = performance.now(), cb = null, fly = null, wobble = [], winT = -1, shake = 0, hitStop = 0, tAll = 0;
  const FLY = 1.0, HITR = R0 * .78;
  const ready = mkArrow(); ready.position.set(.9, -3.4, 7.2); ready.lookAt(0, 1.4 + HITR, 0); sc.add(ready);
  const loop = now => {
    let dt = Math.min(.05, (now - last) / 1000); last = now; raf = requestAnimationFrame(loop);
    if (hitStop > 0) { hitStop -= dt; dt = 0; } // 刺さった瞬間にほんの少し止める（ヒットストップ＝誇張）
    tAll += dt;
    if (phase === 'spin') { ang -= spd * dt; ready.position.y = -3.4 + Math.sin(tAll * 3) * .08; } // 予備動作：構えた矢が小さく上下
    else if (phase === 'fly') { const u = Math.min(1, (now - t0) / 1000 / FLY), e = u * u * (3 - 2 * u); ang = a0 - spd * FLY * u + (aEnd - a0 + spd * FLY) * e;
      const s0 = fly.s, e0 = fly.e, p = s0.clone().lerp(e0, u); p.y += Math.sin(u * Math.PI) * 2.6; // 弧
      const q = s0.clone().lerp(e0, Math.min(1, u + .02)); q.y += Math.sin(Math.min(1, u + .02) * Math.PI) * 2.6;
      fly.g.position.copy(p); fly.g.lookAt(q.multiplyScalar(2).sub(p)); fly.g.rotateY(Math.PI); fly.g.rotateZ(u * 6);
      if (u >= 1) { phase = 'hit'; ang = aEnd; stick(); } }
    else if (phase === 'hit') { spd *= Math.pow(.3, dt); ang -= spd * dt; }
    wheel.rotation.z = ang; wheel.children.forEach(o => { if (o.userData.upright) o.rotation.z = -ang; });
    wobble.forEach(w => { w.t += dt; w.g.rotation.x = w.rx + Math.sin(w.t * 38) * .12 * Math.exp(-w.t * 5); w.g.rotation.y = w.ry + Math.cos(w.t * 31) * .09 * Math.exp(-w.t * 5); }); // 刺さった矢がぶるっと（フォロースルー）
    bulbs.forEach((b, k) => { const on = winT >= 0 ? (Math.floor(tAll * 14) + k) % 4 === 0 : (Math.floor(tAll * 2.5) + k) % 2 === 0; b.material.emissiveIntensity = on ? 1.6 : .15; });
    if (winT >= 0) { winT += dt; glow.material.opacity = .45 + .3 * Math.sin(tAll * 10); glow.material.color.setHSL((tAll * .3) % 1, .8, .6); }
    sparks.forEach(p => { p.v.y -= 6 * dt; p.s.position.addScaledVector(p.v, dt); p.life -= dt; p.s.material.opacity = Math.max(0, p.life); });
    if (shake > 0) { shake -= dt; cam.position.set(Math.sin(tAll * 80) * shake * .5, .7 + Math.cos(tAll * 70) * shake * .4, 13.6); } else cam.position.set(0, .7, 13.6);
    rd.render(sc, cam);
  };
  function burst(n, col) { for (let k = 0; k < n; k++) { const s = new T.Sprite(new T.SpriteMaterial({ map: gtex, color: col, transparent: true, blending: T.AdditiveBlending, depthWrite: false })); s.scale.setScalar(.35 + Math.random() * .3);
    s.position.set(0, 1.4 + HITR, .6); sc.add(s); const a = Math.random() * Math.PI * 2; sparks.push({ s, v: new T.Vector3(Math.cos(a) * (2 + Math.random() * 4), 2 + Math.random() * 5, Math.random() * 2), life: 1 + Math.random() * .6 }); } }
  function stick() {
    se(180, .1, 'square', .1); setTimeout(() => se(120, .15, 'sine', .14), 40); hitStop = .09; shake = .35; burst(18, 0xfff0b0);
    const g = fly.g; sc.remove(g); wheel.add(g); // 円盤といっしょに回る
    g.position.set(Math.cos(hitL) * HITR, Math.sin(hitL) * HITR, .25); g.rotation.set(0, 0, 0); g.lookAt(g.position.clone().add(new T.Vector3(0, 0, -1)).applyMatrix4(wheel.matrixWorld)); // 先を円盤に向ける
    g.rotation.set(-.35, .2, 0); wobble.push({ g, t: 0, rx: g.rotation.x, ry: g.rotation.y });
    fly = null; const c = cb; cb = null; c && c();
  }
  raf = requestAnimationFrame(loop);
  return {
    throw(seg, done) { if (phase === 'fly') return; cb = done; hitL = rlLocal(seg); ready.visible = false;
      const g = mkArrow(); sc.add(g); const e = new T.Vector3(0, HITR, .4); e.applyAxisAngle(new T.Vector3(1, 0, 0), tilt.rotation.x); e.add(tilt.position);
      fly = { g, s: new T.Vector3(.9, -3.4, 7.2), e }; a0 = ang; t0 = performance.now(); phase = 'fly';
      // 刺さる時刻に、決めた場所が真上（π/2）に来る回り方
      let target = Math.PI / 2 - hitL; const natural = a0 - spd * FLY; while (target < natural - Math.PI) target += Math.PI * 2; while (target > natural + Math.PI) target -= Math.PI * 2; aEnd = target; },
    resume() { spd = 2.6 + Math.random() * .6; phase = 'spin'; ready.visible = true; },
    win() { winT = 0; burst(60, 0xffd24a); shake = .5; },
    stop() { cancelAnimationFrame(raf); rd.dispose(); }
  };
}
function rlLabel(k) {
  const c = document.createElement('canvas'), T = window.THREE;
  if (k === 'miss') { c.width = 256; c.height = 96; const g = c.getContext('2d'); g.fillStyle = '#a89c80'; g.font = '900 64px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('ハズレ', 128, 52); const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; return { tex: t, w: 1.5, h: .56 }; }
  c.width = c.height = 128; const g = c.getContext('2d'); g.fillStyle = k === 'veg3' ? '#e63946' : '#ffb400'; g.beginPath(); g.arc(64, 64, 56, 0, 7); g.fill(); g.lineWidth = 10; g.strokeStyle = '#fff'; g.stroke();
  g.fillStyle = '#fff'; g.font = '900 48px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(k === 'veg3' ? '野' : '×15', 64, 68); const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; return { tex: t, w: .85, h: .85 };
}
// 映りこみ用の景色（上は明るく、地平線に光の帯、下は暗い）：つやのある面に映って立体感が出る
function envMap3D(rd) {
  const T = window.THREE, c = document.createElement('canvas'); c.width = 256; c.height = 128; const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 128);
  gr.addColorStop(0, '#9fb6ff'); gr.addColorStop(.42, '#fff4dc'); gr.addColorStop(.5, '#ffffff'); gr.addColorStop(.56, '#c99a6a'); gr.addColorStop(1, '#1a120c'); g.fillStyle = gr; g.fillRect(0, 0, 256, 128);
  g.fillStyle = 'rgba(255,255,255,.9)'; [[60, 30, 26, 8], [180, 24, 34, 8]].forEach(([x, y, w, h]) => { g.beginPath(); g.ellipse(x, y, w, h, 0, 0, 7); g.fill(); }); // まぶしい窓のような光
  const tex = new T.CanvasTexture(c); tex.mapping = T.EquirectangularReflectionMapping; tex.encoding = T.sRGBEncoding;
  const pm = new T.PMREMGenerator(rd); const rt = pm.fromEquirectangular(tex); pm.dispose(); tex.dispose(); return rt.texture;
}
function glowTex3D(T) { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.35, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return new T.CanvasTexture(c); }
// 2D（WebGLが使えない端末）：同じ流れ
function roulette2D(cv) {
  const g = cv.getContext('2d'), CX = 320, CY = 300, RAD = 250, myImg = new Image(); myImg.src = icon(save.my);
  let ang = 0, spd = 3.2, phase = 'spin', t0 = 0, a0 = 0, aEnd = 0, hitL = 0, last = performance.now(), raf = 0, flash = 0, cb = null, win = false; const stuck = [];
  const HIT = -Math.PI / 2, T = .95;
  function drawArrow(x, y, rot, sc) { g.save(); g.translate(x, y); g.rotate(rot); g.scale(sc, sc);
    g.fillStyle = '#8a5a2b'; g.fillRect(-70, -4, 74, 8); g.fillStyle = '#5a6470'; g.beginPath(); g.moveTo(22, 0); g.lineTo(0, -12); g.lineTo(0, 12); g.closePath(); g.fill();
    g.fillStyle = '#e63946'; g.beginPath(); g.moveTo(-70, 0); g.lineTo(-86, -14); g.lineTo(-58, -4); g.closePath(); g.fill(); g.beginPath(); g.moveTo(-70, 0); g.lineTo(-86, 14); g.lineTo(-58, 4); g.closePath(); g.fill(); g.restore(); }
  const draw = now => {
    const dt = Math.min(.05, (now - last) / 1000); last = now; raf = requestAnimationFrame(draw);
    if (phase === 'spin') ang += spd * dt;
    else if (phase === 'fly') { const u = Math.min(1, (now - t0) / 1000 / T); ang = a0 + spd * T * u + (aEnd - a0 - spd * T) * (u * u * (3 - 2 * u)); if (u >= 1) { phase = 'hit'; ang = aEnd; stuck.push(hitL); flash = .35; se(180, .1, 'square', .1); const c = cb; cb = null; c && c(); } }
    else if (phase === 'hit') { spd *= Math.pow(.25, dt); ang += spd * dt; }
    g.clearRect(0, 0, 640, 760);
    g.fillStyle = '#7a4a1a'; g.fillRect(CX - 14, CY, 28, 330); g.beginPath(); g.ellipse(CX, CY + 330, 110, 22, 0, 0, 7); g.fill();
    g.save(); g.translate(CX, CY); g.rotate(ang);
    RL_SEG.forEach((sg, i) => { const a1 = RL_STARTS[i] * Math.PI * 2, a2 = (RL_STARTS[i] + sg.p / 100) * Math.PI * 2, c = RL_COL[sg.k];
      g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, RAD, a1, a2); g.closePath(); g.fillStyle = c[(i >> 1) % c.length] || c[0]; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = sg.p < 5 ? 2 : 4; g.stroke();
      if (sg.k === 'miss') { g.save(); g.rotate((a1 + a2) / 2); g.fillStyle = '#b0a68e'; g.font = '900 34px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('ハズレ', RAD * .62, 0); g.restore(); }
      else { g.save(); g.rotate((a1 + a2) / 2); g.fillStyle = sg.k === 'veg3' ? '#e63946' : '#ffb400'; g.beginPath(); g.arc(RAD + 22, 0, 16, 0, 7); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 4; g.stroke();
        g.translate(RAD + 22, 0); g.rotate(-(a1 + a2) / 2 - ang); g.fillStyle = '#fff'; g.font = '900 17px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(sg.k === 'veg3' ? '野' : '×15', 0, 1); g.restore(); } });
    g.beginPath(); g.arc(0, 0, RAD, 0, 7); g.lineWidth = 10; g.strokeStyle = win ? `hsl(${(now / 6) % 360},90%,55%)` : '#c99a2e'; g.stroke();
    g.beginPath(); g.arc(0, 0, 54, 0, 7); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 6; g.strokeStyle = '#c99a2e'; g.stroke();
    if (myImg.complete) g.drawImage(myImg, -44, -44, 88, 88);
    stuck.forEach(l => { g.save(); g.rotate(l); drawArrow(RAD * .82, 0, Math.PI, 1); g.restore(); });
    g.restore();
    if (phase === 'fly') { const u = Math.min(1, (now - t0) / 1000 / T), sx = CX, sy = 740, ex = CX + Math.cos(HIT) * RAD * .82, ey = CY + Math.sin(HIT) * RAD * .82,
        x = sx + (ex - sx) * u, y = sy + (ey - sy) * u - Math.sin(u * Math.PI) * 260, vx = ex - sx, vy = (ey - sy) - Math.cos(u * Math.PI) * Math.PI * 260; drawArrow(x, y, Math.atan2(vy, vx), 1.15 - u * .15); }
    else if (phase === 'spin') drawArrow(CX, 700, -Math.PI / 2, 1.15);
    if (flash > 0) { flash -= dt; g.fillStyle = `rgba(255,255,255,${Math.max(0, flash) * 1.6})`; g.fillRect(0, 0, 640, 760); }
  };
  raf = requestAnimationFrame(draw);
  return {
    throw(seg, done) { if (phase === 'fly') return; cb = done; hitL = rlLocal(seg); a0 = ang; t0 = performance.now(); phase = 'fly';
      let target = HIT - hitL; const natural = a0 + spd * T; while (target < natural - Math.PI) target += Math.PI * 2; while (target > natural + Math.PI) target -= Math.PI * 2; aEnd = target; },
    resume() { spd = 3.2; phase = 'spin'; }, win() { win = true; }, stop() { cancelAnimationFrame(raf); }
  };
}
/* リザルトの演出：素点を0から数え上げ → ボーナスを1つずつ足していく（カラオケの採点のように）。
   かかる時間は点数に関係なく一定（数え上げ2.4秒＋しめ0.6秒）。自己ベストの演出は数え終わってから */
let resRaf = 0, resTimers = [];
function resultFx(score, isBest, B) {
  const sr = $('#sResult'), el = $('#rScore'); cancelAnimationFrame(resRaf); resTimers.forEach(clearTimeout); resTimers = [];
  sr.classList.remove('best'); sr.querySelectorAll('.conf,.crown,.rays').forEach(x => x.remove());
  const steps = [['素点', B.raw], ['チェーン・コンボボーナス', B.chain], ['フィーバー・スコア2倍', B.fever], ['持っている野菜ボーナス', B.sl], ['マイ野菜ボーナス', B.my], ['<span class="riItem">★めぐみのじょうろ（×1.1）</span>', B.item], ['スキルゲージボーナス', B.skill]].filter((x, i) => i === 0 || x[1] > 0);
  const bd = $('#rBd'); bd.innerHTML = steps.map(([k], i) => `<div class="bdRow" id="bd${i}"><span>${k}</span><b>${i ? '+' : ''}0</b></div>`).join('');
  const rn = $('#rNew'); rn.style.opacity = 0;
  const COUNT = 2400, nb = steps.length - 1, rawDur = nb ? 1300 : COUNT, bonDur = nb ? (COUNT - 1300) / nb : 0;
  let total = 0, at = 300;
  const count = (from, val, dur, row, sign) => { const t0 = performance.now();
    const f = now => { const u = Math.min(1, (now - t0) / (dur * .9)), e = 1 - (1 - u) ** 3; el.textContent = fmt(from + val * e); row.textContent = sign + fmt(val * e); if (u < 1) resRaf = requestAnimationFrame(f); else { el.textContent = fmt(from + val); row.textContent = sign + fmt(val); } };
    resRaf = requestAnimationFrame(f); };
  el.textContent = '0';
  steps.forEach(([k, v], i) => { const from = total; total += v; const dur = i ? bonDur : rawDur;
    resTimers.push(setTimeout(() => { const r = $('#bd' + i); if (!r) return; r.classList.add('on'); se(i ? 900 + i * 60 : 700, .08); count(from, v, dur, r.querySelector('b'), i ? '+' : '');
      if (i) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); } }, at)); at += dur; });
  resTimers.push(setTimeout(() => { // しめ：合計をポンと出して、記録を表示
    cancelAnimationFrame(resRaf); el.textContent = fmt(score); el.classList.remove('land'); void el.offsetWidth; el.classList.add('land');
    rn.style.transition = 'opacity .3s'; rn.style.opacity = 1;
    if (isBest) {
      sr.classList.add('best');
      sr.insertAdjacentHTML('afterbegin', '<div class="rays" aria-hidden="true"></div><div class="crown" aria-hidden="true">👑</div>');
      const cols = ['#ffd23f', '#ff8c42', '#e63946', '#3e8e41', '#4dabf7', '#ff7ad1', '#ffffff'];
      let h = ''; for (let i = 0; i < 48; i++) h += `<i class="conf" style="left:${Math.random() * 100}%;background:${cols[i % cols.length]};animation-delay:${(Math.random() * 1.6).toFixed(2)}s;animation-duration:${(2.4 + Math.random() * 1.8).toFixed(2)}s;--sw:${(Math.random() * 80 - 40).toFixed(0)}px"></i>`;
      sr.insertAdjacentHTML('beforeend', h); fanfare();
    } else jingle();
  }, 300 + COUNT));
}
function fanfare() { const c = ac(); if (!c || !save.se) return; stopBgm(); const t = c.currentTime + .05;
  [[67, 0], [72, .14], [76, .28], [79, .42], [84, .6], [79, .78], [84, .9]].forEach(([n, d]) => note(mf(n), t + d, .28, 'square', .05));
  [72, 76, 79, 84].forEach(n => note(mf(n), t + 1.1, 1.2, 'triangle', .06)); }
const stopRes = () => { resTimers.forEach(clearTimeout); resTimers = []; cancelAnimationFrame(resRaf); };
$('#bHome2').onclick = () => { stopRes(); show('sHome'); };
$('#bAgain').onclick = () => { stopRes(); show('sPrep'); };

/* 起動：サーバーにつなぐ（つながらなくても遊べる） */
NET.ready = netInit();
