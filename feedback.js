// PLAYROOM 意見箱：公開中のゲームから1つ選んで、意見（200字）と画像（5枚まで）を送る
(() => {
  const form = document.querySelector('#fb-form');
  if (!form) return;
  const $ = s => form.querySelector(s);
  const gameSel = $('#fb-game'), msg = $('#fb-msg'), counter = $('#fb-count'), fileIn = $('#fb-files'),
        thumbs = $('#fb-thumbs'), agree = $('#fb-agree'), sendBtn = $('#fb-send'), note = $('#fb-note'),
        imgInfo = $('#fb-imginfo');
  const MAX_CHARS = 200, MAX_IMAGES = 5, MAX_INPUT_MB = 20, LONG_SIDE = 1600;
  const cfg = window.PORTAL_CONFIG || {};
  const configured = cfg.supabaseUrl && cfg.supabaseAnonKey && !cfg.supabaseUrl.includes('YOUR-') && !cfg.supabaseAnonKey.includes('YOUR_');
  let images = []; // { blob, url }
  let busy = false;

  const clientId = (() => {
    const key = 'playroom_client';
    try { let id = localStorage.getItem(key); if (!id) { id = crypto.randomUUID(); localStorage.setItem(key, id); } return id; }
    catch { return crypto.randomUUID(); }
  })();
  const chars = s => [...s].length; // 絵文字も1字として数える

  // --- どのゲームについて（公開中のゲームのみ＋その他） ---
  // 公開予約（releaseAt）の判定。時刻はサイトのサーバー時刻に合わせる（端末の時計がずれていても大丈夫）
  let timeOffset = 0;
  (async () => {
    if (location.protocol === 'file:') return;
    try {
      const r = await fetch(location.href.split('#')[0], { method: 'HEAD', cache: 'no-store' });
      const d = Date.parse(r.headers.get('Date'));
      if (!isNaN(d)) { timeOffset = d - Date.now(); buildGames(); }
    } catch {}
  })();
  function released() {
    const list = (window.PLAYROOM_GAMES || { games: [] }).games;
    return list.filter(g => !g.releaseAt || Date.now() + timeOffset >= Date.parse(g.releaseAt));
  }
  let builtKey = null;
  function buildGames() {
    const key = released().map(g => g.id).join('|');
    if (key === builtKey) return; // 変わっていなければ作り直さない
    builtKey = key;
    const keep = gameSel.value;
    const opts = ['<option value="" disabled>選んでください</option>']
      .concat(released().map(g => `<option value="${esc(g.id)}">${esc(g.title)}</option>`))
      .concat('<option value="other">その他（サイト全体・新しいゲームの希望など）</option>');
    gameSel.innerHTML = opts.join('');
    gameSel.value = [...gameSel.options].some(o => o.value === keep && keep) ? keep : '';
  }
  function esc(v) { return String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  // --- 文字数 ---
  function updateCount() {
    const n = chars(msg.value);
    counter.textContent = `${n} / ${MAX_CHARS}`;
    counter.classList.toggle('over', n > MAX_CHARS);
    validate();
  }

  // --- 画像（ブラウザで縮小してJPEGにする） ---
  async function shrink(file) {
    if (file.size > MAX_INPUT_MB * 1024 * 1024) throw new Error('big');
    let bmp;
    try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch { bmp = await new Promise((ok, ng) => { const im = new Image(); im.onload = () => ok(im); im.onerror = ng; im.src = URL.createObjectURL(file); }); }
    const w0 = bmp.width, h0 = bmp.height;
    for (const [side, q] of [[LONG_SIDE, .85], [1280, .78], [1024, .7]]) {
      const r = Math.min(1, side / Math.max(w0, h0));
      const c = document.createElement('canvas');
      c.width = Math.round(w0 * r); c.height = Math.round(h0 * r);
      const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(bmp, 0, 0, c.width, c.height);
      const blob = await new Promise(ok => c.toBlob(ok, 'image/jpeg', q));
      if (blob && blob.size <= 2.8 * 1024 * 1024) return blob;
    }
    throw new Error('big');
  }
  async function addFiles(list) {
    const files = [...list];
    if (!files.length) return;
    const room = MAX_IMAGES - images.length;
    if (files.length > room) say(`画像は${MAX_IMAGES}枚までです。最初の${Math.max(room, 0)}枚だけ追加しました。`, 'warn');
    for (const f of files.slice(0, Math.max(room, 0))) {
      try { const blob = await shrink(f); images.push({ blob, url: URL.createObjectURL(blob) }); }
      catch { say(`「${f.name}」は読み込めませんでした（画像以外、または${MAX_INPUT_MB}MBを超えています）。`, 'warn'); }
    }
    drawThumbs();
  }
  function drawThumbs() {
    thumbs.innerHTML = images.map((im, i) =>
      `<li><img src="${im.url}" alt="添付画像${i + 1}"><button type="button" class="fb-x" data-i="${i}" aria-label="画像${i + 1}を外す">×</button></li>`).join('');
    imgInfo.textContent = `${images.length} / ${MAX_IMAGES}枚`;
    $('.fb-add').hidden = images.length >= MAX_IMAGES;
    validate();
  }
  thumbs.addEventListener('click', e => {
    const b = e.target.closest('.fb-x'); if (!b) return;
    const [im] = images.splice(Number(b.dataset.i), 1); URL.revokeObjectURL(im.url); drawThumbs();
  });
  fileIn.addEventListener('change', async () => { await addFiles(fileIn.files); fileIn.value = ''; });

  // --- 入力チェック ---
  function kind() { const r = form.querySelector('input[name="fb-kind"]:checked'); return r ? r.value : ''; }
  function validate() {
    const n = chars(msg.value.trim());
    const ok = configured && !busy && gameSel.value && kind() && n > 0 && chars(msg.value) <= MAX_CHARS && agree.checked;
    sendBtn.disabled = !ok;
    return ok;
  }
  function say(text, type = '') { note.textContent = text; note.className = 'fb-note' + (type ? ' ' + type : ''); }

  // --- 送信 ---
  async function rpc(name, body) {
    const r = await fetch(`${cfg.supabaseUrl}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: { apikey: cfg.supabaseAnonKey, Authorization: `Bearer ${cfg.supabaseAnonKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    if (!r.ok) throw new Error('rpc');
    return r.json();
  }
  async function upload(path, blob) {
    const r = await fetch(`${cfg.supabaseUrl}/storage/v1/object/feedback/${path}`, {
      method: 'POST',
      headers: { apikey: cfg.supabaseAnonKey, Authorization: `Bearer ${cfg.supabaseAnonKey}`, 'Content-Type': 'image/jpeg', 'x-upsert': 'false' },
      body: blob
    });
    if (!r.ok) throw new Error('upload');
  }
  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (!validate()) return;
    busy = true; validate(); sendBtn.textContent = '送信中…'; say('');
    const g = released().find(x => x.id === gameSel.value);
    try {
      const res = await rpc('submit_feedback', {
        p_client_id: clientId,
        p_game_id: g ? g.id : 'other',
        p_game_title: g ? g.title : 'その他',
        p_kind: kind(),
        p_message: msg.value.trim(),
        p_image_count: images.length
      });
      if (!res.ok) {
        say(res.reason === 'limit' ? '意見を送れるのは1日5件までです。また明日お願いします。' : '入力内容を確認してください。', 'warn');
        return;
      }
      let failed = 0;
      for (let i = 0; i < images.length; i++) {
        try { await upload(res.paths[i], images[i].blob); } catch { failed++; }
      }
      form.reset(); images.forEach(im => URL.revokeObjectURL(im.url)); images = []; drawThumbs(); builtKey = null; buildGames(); updateCount();
      const left = Math.max(0, Number(res.remaining) || 0);
      say((failed ? `意見は届きましたが、画像${failed}枚を送れませんでした。` : '届きました。ありがとうございます！') +
          `（今日はあと${left}件送れます）`, failed ? 'warn' : 'ok');
    } catch {
      say('送信できませんでした。通信状態を確かめて、もう一度お試しください。', 'warn');
    } finally {
      busy = false; sendBtn.textContent = '送信する'; validate();
    }
  });

  [gameSel, agree].forEach(el => el.addEventListener('change', validate));
  form.addEventListener('change', e => { if (e.target.name === 'fb-kind') validate(); });
  msg.addEventListener('input', updateCount);
  gameSel.addEventListener('focus', buildGames); // 公開予約のゲームが公開時刻を過ぎていたら選択肢に加える
  document.addEventListener('visibilitychange', () => { if (!document.hidden) buildGames(); });

  buildGames(); updateCount(); drawThumbs();
  if (!configured) { say('意見箱は準備中です。', 'warn'); form.classList.add('is-off'); }
})();
