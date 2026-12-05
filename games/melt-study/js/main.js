// 画面の切り替えとアプリ全体の流れ
import * as Ice from './ice.js';
import * as Store from './storage.js';
import * as Bgm from './bgm.js';
import * as Rw from './rewards.js';
import * as Session from './session.js';

const $ = s => document.querySelector(s);
// 改行してよい区切りごとに分けて、意味の途中で改行させない
const nw = (...parts) => parts.map(t => `<span class="nw">${t}</span>`).join('');
const data = Store.load();
if (!['musicbox', 'lofi', 'piano'].includes(data.settings.bgmTrack)) data.settings.bgmTrack = 'musicbox'; // 旧「雨音」はオルゴールへ
Bgm.setSe(data.settings.seOn);

let current = null;
let ices = [];
let picked = -1;
let calMonth = null;

function show(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.toggle('on', s.id === id));
  current = id;
}

// ---------- 絵 ----------
function stampSvg(level) {
  if (level === -1) return `<svg viewBox="0 0 40 40"><path d="M10 12h10l-3 9 6 2-4 9H10z" fill="#7a6a5c" opacity=".8"/><path d="M23 12h7v20h-6l3-8-5-2z" fill="#7a6a5c" opacity=".55"/></svg>`;
  const cube = (x, y, s, c) => `<rect x="${x}" y="${y}" width="${s}" height="${s}" rx="${s * 0.22}" fill="${c}" stroke="#fff" stroke-opacity=".7" stroke-width="1.2"/>`;
  if (level === 1) return `<svg viewBox="0 0 40 40">${cube(12, 12, 16, '#cfe9f2')}</svg>`;
  if (level === 2) return `<svg viewBox="0 0 40 40">${cube(6, 14, 15, '#bfe3ef')}${cube(19, 10, 15, '#a9d8e8')}</svg>`;
  return `<svg viewBox="0 0 40 40"><path d="M8 8l3 28h18l3-28" fill="rgba(111,178,200,.35)" stroke="#e8f6fa" stroke-width="1.6" stroke-linejoin="round"/><rect x="10" y="17" width="20" height="18" fill="#6fb2c8" opacity=".7"/>${cube(13, 12, 9, '#e3f4f9')}${cube(20, 15, 8, '#d3eef6')}<path d="M33 5l1 3 3 1-3 1-1 3-1-3-3-1 3-1z" fill="#fff"/></svg>`;
}
function badgeSvg(group, on) {
  const c = on ? '#bfe3ef' : '#6b5a4c';
  const shapes = {
    '連続記録': `<path d="M20 5l3 7 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z" fill="${c}"/><path d="M8 32h24" stroke="${c}" stroke-width="2"/>`,
    '累計時間': `<path d="M6 30l9-16 5 7 4-5 10 14z" fill="${c}"/><path d="M15 14l2 4 3-1" stroke="#fff" stroke-opacity=".6" fill="none"/>`,
    '成功回数': `<path d="M10 9l2 23h16l2-23z" fill="none" stroke="${c}" stroke-width="2"/><rect x="14" y="15" width="7" height="7" rx="2" fill="${c}"/><rect x="20" y="19" width="6" height="6" rx="2" fill="${c}"/>`,
    '特別': `<rect x="9" y="9" width="22" height="22" rx="5" fill="${c}" transform="rotate(8 20 20)"/><path d="M14 14l5 3" stroke="#fff" stroke-width="2" stroke-linecap="round"/>`
  };
  return `<svg viewBox="0 0 40 40">${shapes[group]}</svg>`;
}

// ---------- カレンダー ----------
function calendar(el, year, month, popKey) {
  const first = new Date(year, month, 1);
  const days = new Date(year, month + 1, 0).getDate();
  const today = Rw.todayKey();
  let html = '日月火水木金土'.split('').map(d => `<div class="dow">${d}</div>`).join('');
  for (let i = 0; i < first.getDay(); i++) html += '<div class="day blank"></div>';
  for (let d = 1; d <= days; d++) {
    const key = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const lv = Rw.stampLevel(key);
    html += `<div class="day${key === today ? ' today' : ''}">${d}${lv ? `<span class="stamp${key === popKey ? ' pop' : ''}" data-key="${key}">${stampSvg(lv)}</span>` : ''}</div>`;
  }
  el.innerHTML = html;
}

// ---------- タイトル ----------
$('#s-title').addEventListener('click', () => {
  Bgm.unlock();
  Bgm.se('tap');
  if (!data.tutorialSeen) openTutorial(); else goHome();
});

// ---------- 使い方 ----------
const track = $('#tut-track');
const cards = [...track.children];
$('#tut-dots').innerHTML = cards.map(() => '<i></i>').join('');
function tutIndex() { return Math.round(track.scrollLeft / track.clientWidth); }
function tutUpdate() {
  const i = tutIndex();
  [...$('#tut-dots').children].forEach((d, k) => d.classList.toggle('on', k === i));
  $('#tut-next').textContent = i >= cards.length - 1 ? 'はじめる' : 'つぎへ';
}
track.addEventListener('scroll', () => requestAnimationFrame(tutUpdate));
$('#tut-next').addEventListener('click', () => {
  const i = tutIndex();
  if (i >= cards.length - 1) { data.tutorialSeen = true; Store.save(); goHome(); return; }
  track.scrollTo({ left: (i + 1) * track.clientWidth, behavior: 'smooth' });
});
function openTutorial() {
  show('s-tutorial');
  track.scrollLeft = 0;
  tutUpdate();
}
$('#btn-tutorial').addEventListener('click', () => { Bgm.cancelPreview(); Bgm.stop(0.5); openTutorial(); });

// ---------- ホーム ----------
function goHome() {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  document.body.classList.remove('dim');
  Rw.refreshStreak();
  // 長さは秒の小数第2位まで細かくランダム（例：17分43.27秒）。形も1個ずつばらばら
  ices = Rw.ICE_RANGES.map(([a, b], range) => {
    const sec = Math.round((a * 60 + Math.random() * (b - a) * 60) * 100) / 100;
    return { minutes: sec / 60, seconds: sec, range, shape: Ice.randomShape() };
  });
  picked = -1;
  Ice.setTray(ices);
  Ice.setMode('home');
  $('#btn-choose').disabled = true;
  $('#home-hint').style.opacity = 1;
  renderStreak();
  renderSound();
  show('s-home');
}
function renderStreak() {
  $('#home-streak').innerHTML = `連続<b>${data.streak.current}</b>日`;
}
function renderSound() {
  const s = data.settings;
  $('#bgm-toggle').setAttribute('aria-pressed', String(s.bgmOn));
  $('#se-toggle').setAttribute('aria-pressed', String(s.seOn));
  $('#bgm-chips').classList.toggle('off', !s.bgmOn);
  document.querySelectorAll('#bgm-chips .chip').forEach(c => c.classList.toggle('sel', c.dataset.track === s.bgmTrack));
}
function onPick(i) {
  if (current !== 's-home') return;
  picked = i;
  Ice.select(i);
  Bgm.se('select');
  $('#btn-choose').disabled = false;
  $('#home-hint').style.opacity = 0;
}
$('#bgm-toggle').addEventListener('click', () => {
  data.settings.bgmOn = !data.settings.bgmOn; Store.save(); renderSound();
  if (data.settings.bgmOn) Bgm.preview(data.settings.bgmTrack); else { Bgm.cancelPreview(); Bgm.stop(0.6); }
});
$('#se-toggle').addEventListener('click', () => {
  data.settings.seOn = !data.settings.seOn; Store.save(); Bgm.setSe(data.settings.seOn); renderSound();
  Bgm.se('tap');
});
document.querySelectorAll('#bgm-chips .chip').forEach(c => c.addEventListener('click', () => {
  data.settings.bgmTrack = c.dataset.track;
  if (!data.settings.bgmOn) data.settings.bgmOn = true;
  Store.save(); renderSound();
  Bgm.preview(c.dataset.track);
}));
$('#btn-choose').addEventListener('click', () => {
  if (picked < 0) return;
  Bgm.cancelPreview(); Bgm.stop(0.6);
  Bgm.se('tap');
  Ice.setGlassIce(Ice.sizeFactor(ices[picked].minutes), 0, true, ices[picked].shape);
  Ice.setMode('result');
  $('#prep-lock').hidden = Session.wakeLockSupported();
  show('s-prep');
});
$('#btn-back').addEventListener('click', () => { Bgm.se('tap'); goHome(); });

// ---------- 集中 ----------
$('#btn-go').addEventListener('click', async () => {
  const ice = ices[picked];
  try { await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); } catch {}
  try { await window.screen.orientation?.lock?.('portrait'); } catch {}
  if (data.settings.bgmOn) Bgm.play(data.settings.bgmTrack, 4);
  document.body.classList.add('dim');
  Ice.setMode('focus');
  show('s-focus');
  Session.start({ startedAt: Date.now(), minutes: ice.minutes, seconds: ice.seconds, range: ice.range, hiddenAt: null }, {
    onTick: p => Ice.setProgress(p),
    onSuccess: a => finishSuccess(a),
    onFail: (a, why) => finishFail(a, why)
  });
});
Session.setupHold($('#s-focus'), $('#hold-fg'), () => Session.abort());

function finishSuccess(a) {
  Bgm.stop(3);
  document.body.classList.remove('dim');
  const r = Rw.recordSuccess(a);
  Ice.setProgress(1);
  Ice.showResult('success');
  const [y, m] = r.day.split('-').map(Number);
  calendar($('#succ-cal'), y, m - 1, null);
  const stamp = $(`#succ-cal .stamp[data-key="${r.day}"]`);
  if (stamp) stamp.style.visibility = 'hidden';
  $('#succ-streak').innerHTML = `連続<b>${r.streak}</b>日`;
  $('#succ-titles').innerHTML = r.newTitles.map((t, i) => `<div class="new-title" style="animation-delay:${1.6 + i * 0.3}s"><small>称号を手に入れた</small><strong>${t.name}</strong></div>`).join('');
  show('s-success');
  Bgm.se('success');
  setTimeout(() => {
    if (!stamp) return;
    stamp.style.visibility = '';
    stamp.classList.add('pop');
    Bgm.se('stamp');
  }, 1300);
}

function finishFail(a, why) {
  Bgm.stop(0.8);
  document.body.classList.remove('dim');
  const r = Rw.recordFail(a);
  Ice.crack();
  Ice.showResult('fail');
  Bgm.se('crack');
  $('#fail-msg').innerHTML = nw(...(why === 'hold' ? ['長押しで、', '集中をやめました']
    : why === 'stale' ? ['前回、', '集中中に', 'アプリが閉じられたため、', '氷が割れました']
    : ['アプリを離れたため、', '氷が割れました']));
  $('#fail-streak').innerHTML = r.before > 0 ? `連続記録 <b>${r.before}</b>日 → <b>0</b>日` : '連続記録は 0日 のまま';
  show('s-fail');
}

document.querySelectorAll('[data-home]').forEach(b => b.addEventListener('click', () => { Bgm.se('tap'); goHome(); }));

// ---------- 記録 ----------
function renderRecords() {
  $('#rec-cur').innerHTML = `${data.streak.current}<small>日</small>`;
  $('#rec-best').innerHTML = `${data.streak.best}<small>日</small>`;
  $('#cal-label').textContent = `${calMonth.y}年${calMonth.m + 1}月`;
  calendar($('#rec-cal'), calMonth.y, calMonth.m, null);
  const groups = ['連続記録', '累計時間', '成功回数', '特別'];
  $('#rec-titles').innerHTML = groups.map(g => `<div class="tgroup"><h4>${g}</h4><div class="tgrid">${Rw.TITLES.filter(t => t.group === g).map(t => {
    const on = data.titles.includes(t.id);
    return `<div class="badge${on ? '' : ' locked'}">${badgeSvg(g, on)}<div><strong>${on ? t.name : '？？？'}</strong><small>${nw(...t.cond.split('/'))}</small></div></div>`;
  }).join('')}</div></div>`).join('');
}
$('#btn-records').addEventListener('click', () => {
  Bgm.cancelPreview(); Bgm.stop(0.6); Bgm.se('tap');
  const [y, m] = Rw.todayKey().split('-').map(Number);
  calMonth = { y, m: m - 1 };
  renderRecords();
  $('#s-records').scrollTop = 0;
  show('s-records');
});
$('#rec-back').addEventListener('click', () => { Bgm.se('tap'); show('s-home'); });
$('#cal-prev').addEventListener('click', () => { calMonth.m--; if (calMonth.m < 0) { calMonth.m = 11; calMonth.y--; } renderRecords(); });
$('#cal-next').addEventListener('click', () => { calMonth.m++; if (calMonth.m > 11) { calMonth.m = 0; calMonth.y++; } renderRecords(); });
$('#btn-export').addEventListener('click', () => { Bgm.se('tap'); Store.exportFile(); });
$('#btn-import').addEventListener('click', () => { $('#file-import').value = ''; $('#file-import').click(); });
$('#file-import').addEventListener('change', async e => {
  const f = e.target.files[0]; if (!f) return;
  const r = await Store.readImport(f);
  if (!r.ok) { await ask(r.reason, true); return; }
  if (await ask(['今の記録は、', '読み込む記録で', '上書きされます。', '読み込みますか？'])) {
    Store.applyImport(r.data);
    Object.assign(data, Store.get());
    renderRecords();
    await ask(['記録を', '読み込みました。'], true);
  }
});

function ask(text, alertOnly = false) {
  return new Promise(res => {
    $('#modal-text').innerHTML = Array.isArray(text) ? nw(...text) : text;
    $('#modal-cancel').hidden = alertOnly;
    $('#modal-cancel').parentElement.classList.toggle('single', alertOnly);
    $('#modal').hidden = false;
    const done = v => { $('#modal').hidden = true; $('#modal-ok').onclick = $('#modal-cancel').onclick = null; res(v); };
    $('#modal-ok').onclick = () => done(true);
    $('#modal-cancel').onclick = () => done(false);
  });
}

// ---------- 起動 ----------
Ice.init($('#scene'), onPick);
const stale = Session.staleSession();
if (stale) {
  Store.get().active = null; Store.save();
  Ice.setGlassIce(Ice.sizeFactor(stale.minutes), Math.min(0.9, Session.progressOf(stale)), true);
  setTimeout(() => finishFail(stale, 'stale'), 300);
} else {
  show('s-title');
}

try { if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
} } catch {}
