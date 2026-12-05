// BGM 3曲（オルゴール／ローファイ／ピアノ）と効果音を Web Audio API でその場で作る
// BGM には雑音（ノイズ）を使わず、高い音は出口のローパスで必ず削る（砂嵐音・モスキート音を出さない）
let ctx = null;
let master = null;   // BGM 用
let seBus = null;    // 効果音用
let reverb = null;
let current = null;  // { name, stop() }

function ensure() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  // BGM の出口：耳に刺さる高い音を削ってから、つぶれない程度に音量をそろえる
  const cut = ctx.createBiquadFilter(); cut.type = 'lowpass'; cut.frequency.value = 2800; cut.Q.value = 0.5;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -20; comp.ratio.value = 3; comp.attack.value = 0.02; comp.release.value = 0.4;
  master = ctx.createGain();
  master.gain.value = 0;
  master.connect(cut); cut.connect(comp); comp.connect(ctx.destination);
  seBus = ctx.createGain();
  seBus.gain.value = 0.5;
  seBus.connect(ctx.destination);
  // 響き：やわらかい残響（高い成分を抑えて「サー」という音にしない）
  reverb = ctx.createConvolver();
  reverb.buffer = impulse(2.6, 3);
  const rvF = ctx.createBiquadFilter(); rvF.type = 'lowpass'; rvF.frequency.value = 1800;
  const rv = ctx.createGain();
  rv.gain.value = 0.28;
  reverb.connect(rvF); rvF.connect(rv); rv.connect(master);
  return ctx;
}

// ユーザー操作の中で呼んで、音を出せる状態にする
export function unlock() {
  const c = ensure();
  if (c && c.state === 'suspended') c.resume();
}

function impulse(sec, decay) {
  const len = Math.floor(ctx.sampleRate * sec);
  const b = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      lp = lp * 0.85 + (Math.random() * 2 - 1) * 0.15; // あらかじめ丸めておく
      d[i] = lp * Math.pow(1 - i / len, decay) * 2.5;
    }
  }
  return b;
}

// 効果音（割れる音）専用の短いノイズ
function noiseBuffer(sec) {
  const len = Math.floor(ctx.sampleRate * sec);
  const b = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return b;
}

const midi = n => 440 * Math.pow(2, (n - 69) / 12);

// 1音を鳴らす共通の部品
// partials: [倍音, 大きさ] / env: [立ち上がり, 減衰の速さ, 長さ] / lp: こもらせる周波数
function tone(dest, n, t, vel, partials, env, lp, toReverb = 0) {
  const [atk, half, len] = env;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vel, t + atk);
  g.gain.setTargetAtTime(0.0001, t + atk, half);
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; f.Q.value = 0.3;
  partials.forEach(([m, a]) => {
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.value = midi(n) * m;
    const og = ctx.createGain(); og.gain.value = a;
    o.connect(og); og.connect(f); o.start(t); o.stop(t + len);
  });
  f.connect(g); g.connect(dest);
  if (toReverb) { const s = ctx.createGain(); s.gain.value = toReverb; g.connect(s); s.connect(reverb); }
}

// 先読みしながら曲を進める共通の仕組み
function sequencer(stepSec, onStep, ahead = 0.8) {
  let alive = true, step = 0, next = ctx.currentTime + 0.15, timer = null;
  const tick = () => {
    if (!alive) return;
    while (next < ctx.currentTime + ahead) { onStep(step, next); next += stepSec; step++; }
    timer = setTimeout(tick, 120);
  };
  tick();
  return () => { alive = false; clearTimeout(timer); };
}

// ---------- オルゴール ----------
// ゆっくりのワルツ。高すぎない音域で、ころころした粒の音
function musicbox() {
  const out = ctx.createGain(); out.gain.value = 0.9; out.connect(master);
  const bpm = 84, beat = 60 / bpm;
  // C → Am → F → G → C → Em → F → G
  const prog = [[48, 55, 60, 64], [45, 52, 57, 60], [41, 48, 53, 57], [43, 50, 55, 59],
                [48, 55, 60, 64], [40, 47, 52, 55], [41, 48, 53, 57], [43, 50, 55, 62]];
  // 1小節＝3拍×2（8分音符6つ）。0 は休み
  const mel = [
    [76, 0, 74, 72, 0, 74], [72, 0, 69, 0, 72, 0], [69, 0, 72, 77, 0, 76], [74, 0, 0, 71, 0, 0],
    [76, 0, 79, 76, 0, 74], [72, 0, 71, 0, 67, 0], [69, 72, 77, 76, 0, 74], [74, 0, 0, 0, 0, 0],
  ];
  const box = [[1, 1], [3, 0.12], [5.4, 0.03]];
  const stopSeq = sequencer(beat / 2, (step, t) => {
    const bar = Math.floor(step / 6) % 8, s = step % 6;
    const c = prog[bar];
    if (s === 0) tone(out, c[0] + 12, t, 0.07, [[1, 1], [2, 0.2]], [0.01, 0.9, 3.5], 1200, 0.3);
    if (s === 2 || s === 4) { tone(out, c[2] + 12, t, 0.035, box, [0.005, 0.5, 2], 2200, 0.4); tone(out, c[3] + 12, t + 0.01, 0.03, box, [0.005, 0.5, 2], 2200, 0.4); }
    const m = mel[bar][s];
    if (m) tone(out, m, t, 0.07, box, [0.004, 0.7, 3], 2400, 0.5);
  });
  return () => { stopSeq(); setTimeout(() => out.disconnect(), 4000); };
}

// ---------- ローファイ ----------
// 雑音・シンバルなし。FMで作ったあたたかいエレピ、テープのゆれ、キックに合わせて少し沈む（うねり）、
// 丸いベース、やわらかいキックとコツッというリム。8小節で1周
function lofi() {
  const out = ctx.createGain(); out.gain.value = 0.9; out.connect(master);
  const bpm = 76, beat = 60 / bpm;
  // 鍵盤のまとまり：こもらせて、キックのたびに少し沈ませる
  const keysBus = ctx.createGain(); keysBus.gain.value = 1;
  const warm = ctx.createBiquadFilter(); warm.type = 'lowpass'; warm.frequency.value = 1700; warm.Q.value = 0.6;
  const body = ctx.createBiquadFilter(); body.type = 'peaking'; body.frequency.value = 320; body.gain.value = 3; body.Q.value = 0.8;
  keysBus.connect(warm); warm.connect(body); body.connect(out);
  const keysVerb = ctx.createGain(); keysVerb.gain.value = 0.45; keysBus.connect(keysVerb); keysVerb.connect(reverb);
  // テープのゆれ（音程がほんの少しゆらぐ）
  const wow = ctx.createOscillator(); wow.frequency.value = 0.45;
  const wowG = ctx.createGain(); wowG.gain.value = 7; wow.connect(wowG); wow.start();
  const drums = ctx.createGain(); drums.gain.value = 1; drums.connect(out);

  // Dm9 → G13 → Cmaj9 → Am9 → Dm9 → G7(13) → Em7 → A7(13)
  const chords = [[53, 57, 60, 64], [53, 57, 59, 64], [52, 55, 59, 62], [52, 55, 59, 60],
                  [53, 57, 60, 64], [53, 55, 59, 64], [50, 55, 59, 62], [49, 55, 59, 66]];
  const roots = [38, 43, 36, 45, 38, 43, 40, 45];
  // メロディ（8分音符8つ×8小節、0は休み）。後半の4小節だけ少し動く
  const mel = [
    [0, 0, 69, 0, 72, 0, 0, 0], [71, 0, 0, 67, 0, 0, 0, 0], [0, 0, 64, 67, 71, 0, 69, 0], [67, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 69, 72, 76, 0, 74, 72], [71, 0, 0, 0, 67, 69, 0, 0], [71, 0, 74, 0, 72, 0, 71, 0], [69, 0, 0, 0, 0, 0, 0, 0],
  ];

  // FMエレピ：たたいた瞬間だけ明るく、すぐ丸い音になる
  function ep(n, t, vel, dur) {
    const f = midi(n);
    const car = ctx.createOscillator(); car.type = 'sine'; car.frequency.value = f;
    const mod = ctx.createOscillator(); mod.type = 'sine'; mod.frequency.value = f;
    const idx = ctx.createGain();
    idx.gain.setValueAtTime(f * 2.2, t); idx.gain.setTargetAtTime(f * 0.35, t, 0.12);
    mod.connect(idx); idx.connect(car.frequency);
    const oct = ctx.createOscillator(); oct.type = 'sine'; oct.frequency.value = f * 2;
    const octG = ctx.createGain(); octG.gain.value = 0.12;
    wowG.connect(car.detune); wowG.connect(mod.detune); wowG.connect(oct.detune);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vel, t + 0.012);
    g.gain.setTargetAtTime(vel * 0.45, t + 0.012, 0.35);
    g.gain.setTargetAtTime(0.0001, t + dur, 0.25);
    car.connect(g); oct.connect(octG); octG.connect(g); g.connect(keysBus);
    const end = t + dur + 1.5;
    [car, mod, oct].forEach(o => { o.start(t); o.stop(end); });
    setTimeout(() => { try { wowG.disconnect(car.detune); wowG.disconnect(mod.detune); wowG.disconnect(oct.detune); } catch {} },
      (end - ctx.currentTime) * 1000 + 200);
  }
  // ベース：丸いサイン＋少しだけ芯
  function bass(n, t, dur, vel = 0.24) {
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = midi(n);
    const o2 = ctx.createOscillator(); o2.type = 'triangle'; o2.frequency.value = midi(n);
    const o2g = ctx.createGain(); o2g.gain.value = 0.25;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 320;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vel, t + 0.02);
    g.gain.setTargetAtTime(vel * 0.6, t + 0.02, 0.3); g.gain.setTargetAtTime(0.0001, t + dur, 0.08);
    o.connect(g); o2.connect(o2g); o2g.connect(g); g.connect(lp); lp.connect(out);
    [o, o2].forEach(x => { x.start(t); x.stop(t + dur + 0.6); });
  }
  // キック：やわらかく低い「ドン」。鍵盤を少し沈ませる
  function kickSoft(t, vol) {
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(85, t); o.frequency.exponentialRampToValueAtTime(48, t + 0.12);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
    o.connect(g); g.connect(drums); o.start(t); o.stop(t + 0.35);
    keysBus.gain.cancelScheduledValues(t);
    keysBus.gain.setValueAtTime(0.62, t); keysBus.gain.setTargetAtTime(1, t + 0.03, 0.12);
  }
  // リム：ノイズを使わない、木をたたいたような「コツッ」
  function rim(t, vol) {
    [[420, 1], [655, 0.5]].forEach(([fq, a]) => {
      const o = ctx.createOscillator(); o.type = 'triangle';
      o.frequency.setValueAtTime(fq, t); o.frequency.exponentialRampToValueAtTime(fq * 0.82, t + 0.05);
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol * a, t + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
      o.connect(g); g.connect(drums);
      const v = ctx.createGain(); v.gain.value = 0.5; g.connect(v); v.connect(reverb);
      o.start(t); o.stop(t + 0.1);
    });
  }

  const stopSeq = sequencer(beat / 2, (step, t0) => {
    const bar = Math.floor(step / 8) % 8, s = step % 8;
    const lap = Math.floor(step / 64);
    const t = t0 + (s % 2 ? beat * 0.1 : 0); // ゆるいスウィング
    const c = chords[bar];
    // 鍵盤：1拍目に少しずらして（ストラム）、3拍目の裏で軽く
    if (s === 0) c.forEach((n, i) => ep(n + 12, t + i * 0.018, 0.05 - i * 0.004, beat * 3.2));
    if (s === 5) [c[1], c[3]].forEach((n, i) => ep(n + 12, t + i * 0.015, 0.028, beat * 1.1));
    // ベース
    if (s === 0) bass(roots[bar], t, beat * 1.6);
    if (s === 3) bass(roots[bar] + 7, t, beat * 0.4, 0.14);
    if (s === 4) bass(roots[bar] + 12, t, beat * 0.9, 0.16);
    if (s === 7 && bar % 2) bass(roots[(bar + 1) % 8] - 1, t, beat * 0.4, 0.12); // 次のコードへつなぐ音
    // ドラム
    if (s === 0 || (s === 3 && bar % 2 === 0) || s === 5) kickSoft(t, s === 0 ? 0.3 : 0.2);
    if (s === 2 || s === 6) rim(t, 0.09);
    // メロディは2周目から
    const m = mel[bar][s];
    if (m && lap % 2 === 1) ep(m + 12, t, 0.045, beat * 0.9);
  });
  return () => { stopSeq(); try { wow.stop(); } catch {} setTimeout(() => out.disconnect(), 4000); };
}

// ---------- ピアノ ----------
// 決まったコード進行の上で、ゆっくりした分散和音。音は低め・やわらかめ
function piano() {
  const out = ctx.createGain(); out.gain.value = 0.9; out.connect(master);
  const bpm = 60, beat = 60 / bpm;
  // Fmaj7 → Em7 → Dm7 → Cmaj7 → Fmaj7 → G → Em7 → Am
  const prog = [[41, 53, 57, 60, 64], [40, 52, 55, 59, 62], [38, 50, 53, 57, 60], [36, 48, 52, 55, 59],
                [41, 53, 57, 60, 64], [43, 50, 55, 59, 62], [40, 52, 55, 59, 64], [45, 52, 57, 60, 64]];
  const order = [0, 1, 2, 3, 4, 3, 2, 1]; // 上がって下がる
  const pf = [[1, 1], [2, 0.3], [3, 0.08]];
  const stopSeq = sequencer(beat / 2, (step, t) => {
    const bar = Math.floor(step / 8) % 8, s = step % 8;
    const c = prog[bar];
    const k = order[s];
    const n = c[k];
    tone(out, n, t, k === 0 ? 0.08 : 0.045, pf, [0.006, k === 0 ? 1.6 : 0.9, 6], k === 0 ? 700 : 1500, 0.45);
    // 4小節ごとの後半だけ、上で静かな音をひとつ足す
    if (s === 4 && Math.floor(step / 32) % 2) tone(out, c[4] + 12, t, 0.03, pf, [0.006, 1, 4], 1600, 0.6);
  });
  return () => { stopSeq(); setTimeout(() => out.disconnect(), 6000); };
}

const TRACKS = { musicbox, lofi, piano };

export function play(name, fadeSec = 3) {
  const c = ensure(); if (!c) return;
  if (c.state === 'suspended') c.resume();
  stop(0.4);
  const fn = TRACKS[name] || musicbox; // 以前の「雨音」設定はオルゴールに置きかえる
  const stopFn = fn();
  current = { name, stop: stopFn };
  const t = c.currentTime;
  master.gain.cancelScheduledValues(t);
  master.gain.setValueAtTime(master.gain.value, t);
  master.gain.linearRampToValueAtTime(0.6, t + fadeSec);
}

export function stop(fadeSec = 2.5) {
  if (!ctx || !current) return;
  const t = ctx.currentTime;
  const cur = current; current = null;
  master.gain.cancelScheduledValues(t);
  master.gain.setValueAtTime(master.gain.value, t);
  master.gain.linearRampToValueAtTime(0, t + fadeSec);
  setTimeout(() => cur.stop(), fadeSec * 1000 + 50);
}

// 設定画面の試聴：止めるまで流し続ける（自動でフェードアウトしない）。同じ曲ならそのまま
export function preview(name) {
  if (current && current.name === name) return;
  play(name, 1);
}
export function cancelPreview() {}

export function isPlaying() { return !!current; }

// ---------- 効果音 ----------
let seOn = true;
export function setSe(on) { seOn = on; }

export function se(kind) {
  if (!seOn) return;
  const c = ensure(); if (!c) return;
  if (c.state === 'suspended') c.resume();
  const t = c.currentTime + 0.01;
  if (kind === 'select') {
    [1046, 1568].forEach((f, i) => {
      const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = f;
      const g = c.createGain(); g.gain.setValueAtTime(0.0001, t + i * 0.05);
      g.gain.exponentialRampToValueAtTime(0.1, t + i * 0.05 + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.05 + 0.5);
      o.connect(g); g.connect(seBus); o.start(t + i * 0.05); o.stop(t + 0.7);
    });
  } else if (kind === 'tap') {
    const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = 660;
    const g = c.createGain(); g.gain.setValueAtTime(0.06, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    o.connect(g); g.connect(seBus); o.start(t); o.stop(t + 0.15);
  } else if (kind === 'success') {
    [72, 76, 79, 84, 88].forEach((n, i) => {
      const tt = t + i * 0.12;
      const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = midi(n);
      const o2 = c.createOscillator(); o2.type = 'sine'; o2.frequency.value = midi(n) * 2.01;
      const g = c.createGain(); g.gain.setValueAtTime(0.0001, tt); g.gain.exponentialRampToValueAtTime(0.12, tt + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, tt + 1.6);
      const g2 = c.createGain(); g2.gain.value = 0.2;
      o.connect(g); o2.connect(g2); g2.connect(g); g.connect(seBus); g.connect(reverb);
      o.start(tt); o2.start(tt); o.stop(tt + 1.7); o2.stop(tt + 1.7);
    });
  } else if (kind === 'stamp') {
    const o = c.createOscillator(); o.frequency.setValueAtTime(180, t); o.frequency.exponentialRampToValueAtTime(70, t + 0.12);
    const g = c.createGain(); g.gain.setValueAtTime(0.25, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    o.connect(g); g.connect(seBus); o.start(t); o.stop(t + 0.22);
  } else if (kind === 'crack') {
    // 割れる音：短い「パキッ」だけ。高すぎる帯域は使わない
    const b = noiseBuffer(0.3);
    for (let i = 0; i < 4; i++) {
      const tt = t + i * 0.05 + Math.random() * 0.03;
      const s = c.createBufferSource(); s.buffer = b;
      const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1400 + Math.random() * 1200; f.Q.value = 3;
      const g = c.createGain(); g.gain.setValueAtTime(i === 0 ? 0.45 : 0.2, tt); g.gain.exponentialRampToValueAtTime(0.0001, tt + 0.05 + Math.random() * 0.05);
      s.connect(f); f.connect(g); g.connect(seBus); s.start(tt); s.stop(tt + 0.15);
    }
    [0.35, 0.5].forEach(d => {
      const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = 1200 + Math.random() * 600;
      const g = c.createGain(); g.gain.setValueAtTime(0.0001, t + d); g.gain.exponentialRampToValueAtTime(0.04, t + d + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.25);
      o.connect(g); g.connect(seBus); o.start(t + d); o.stop(t + d + 0.3);
    });
  }
}
