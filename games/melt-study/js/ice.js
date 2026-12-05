// Three.js：木の机・製氷皿・ロックグラス・溶ける氷
import * as THREE from 'three';
import { RoomEnvironment } from '../vendor/RoomEnvironment.js';

let renderer, scene, camera, canvas;
let desk, trayGroup, glassGroup, iceGroup, iceMesh, iceCore, water, shardGroup;
let lamp, hemi, fill;
let mode = 'title';
let camFrom = null, camTo = null, camT = 1;
const camState = { pos: new THREE.Vector3(), look: new THREE.Vector3(), w: 2.4, h: 2.6 };
let trayIces = [];
let selected = -1;
let onPick = null;
let progress = 0;          // 0〜1 溶けた割合
let glassEdge = 1;         // グラスの中の氷の一辺
const CUBE /* 形の指定がないときの立方体 */ = { id: 0, sx: 1, sy: 1, sz: 1, waves: [], chips: [], amp: 0, tilt: [0, 0], mw: [0.95, 1.1, 0.95] };
let glassShape = CUBE;     // グラスの中の氷の形
let dim = 0, dimTarget = 0;
let lastFrame = 0;
let shards = [];
let clock = new THREE.Clock();
let resultKind = null;
const roundedCache = new Map();

const GLASS_BOTTOM = 0.22;
const WATER_R = 0.9;
const BASE_WATER = 0.1;
const RIM_Y = 1.95;        // グラスの縁の高さ
const OPEN_R = 0.95;       // グラスの口の半径
let iceY = null;           // 氷の今の高さ（縁から落ちるときになめらかに動かす）
let glassTop = 2;          // グラスの中の氷のいちばん上（カメラの範囲を決める）
let glassWide = 2.2;       // グラスの中の氷の横幅（グラスより広いときはカメラを引く）

// 一辺 1 の角丸の箱（r は角の丸み 0〜0.5）
function roundedBox(r, seg = 6) {
  const key = r.toFixed(3) + ':' + seg;
  if (roundedCache.has(key)) return roundedCache.get(key);
  const g = new THREE.BoxGeometry(1, 1, 1, seg, seg, seg);
  const p = g.attributes.position;
  const v = new THREE.Vector3(), inner = new THREE.Vector3();
  const h = 0.5 - r;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    inner.set(THREE.MathUtils.clamp(v.x, -h, h), THREE.MathUtils.clamp(v.y, -h, h), THREE.MathUtils.clamp(v.z, -h, h));
    const d = v.clone().sub(inner);
    if (d.lengthSq() > 0) d.normalize().multiplyScalar(r);
    v.copy(inner).add(d);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  roundedCache.set(key, g);
  return g;
}

// ---------- 氷の形 ----------
// 氷ごとにばらばらの形を作る。縦横奥行きの比（直方体）、角の欠け・凹凸、少しの傾きをランダムに決める
// 体積は一辺 1 の立方体とほぼ同じにそろえる（大きさは e で決める）
let shapeSeq = 0;
export function randomShape() {
  const rnd = (a, b) => a + Math.random() * (b - a);
  // 直方体の比：たまに平たい・細長いものも出す
  const kind = Math.random();
  let sx, sy, sz;
  if (kind < 0.35) { sx = rnd(0.85, 1.15); sy = rnd(0.85, 1.15); sz = rnd(0.85, 1.15); }      // ほぼ立方体
  else if (kind < 0.6) { sx = rnd(1.15, 1.45); sy = rnd(0.7, 0.95); sz = rnd(0.9, 1.2); }     // 横長
  else if (kind < 0.8) { sx = rnd(0.8, 1.05); sy = rnd(1.15, 1.45); sz = rnd(0.8, 1.05); }    // 縦長
  else { sx = rnd(1.1, 1.4); sy = rnd(0.6, 0.8); sz = rnd(1.1, 1.4); }                        // 平たい
  const k = Math.cbrt(sx * sy * sz); sx /= k; sy /= k; sz /= k;
  // 凹凸：向きと周期のちがう波を重ねる
  const waves = [];
  const n = 5 + Math.floor(Math.random() * 3);
  for (let i = 0; i < n; i++) {
    const d = new THREE.Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).normalize();
    waves.push({ d, f: rnd(2.5, 7), ph: rnd(0, Math.PI * 2), a: rnd(0.4, 1) });
  }
  // 角の欠け：2〜4か所を平らに削る
  const chips = [];
  const nc = 2 + Math.floor(Math.random() * 3);
  for (let i = 0; i < nc; i++) {
    const d = new THREE.Vector3(Math.sign(rnd(-1, 1)), Math.sign(rnd(-1, 1)), Math.sign(rnd(-1, 1)))
      .add(new THREE.Vector3(rnd(-0.4, 0.4), rnd(-0.4, 0.4), rnd(-0.4, 0.4))).normalize();
    chips.push({ d, cut: rnd(0.62, 0.74) });
  }
  // 溶け方のかたより：どの向きが速く縮むか（3つの合計は3。体積の減り方は変わらない）
  let mw = [rnd(0.6, 1.4), rnd(0.8, 1.5), rnd(0.6, 1.4)];
  const ms = (mw[0] + mw[1] + mw[2]) / 3; mw = mw.map(w => w / ms);
  return { id: ++shapeSeq, sx, sy, sz, waves, chips, amp: rnd(0.025, 0.05), tilt: [rnd(-0.08, 0.08), rnd(-0.08, 0.08)], mw };
}

// melt：0（新しい）〜1（ほとんど溶けた）。溶けるほど角が丸く、凹凸がなめらかになる
const shapeCache = new Map();
function iceGeometry(shape, melt = 0) {
  const q = Math.round(melt * 20) / 20;
  const key = shape.id + ':' + q;
  if (shapeCache.has(key)) return shapeCache.get(key);
  const r = 0.09 + 0.3 * q;
  const g = roundedBox(r, 10).clone();
  const p = g.attributes.position;
  const v = new THREE.Vector3(), dir = new THREE.Vector3();
  const amp = shape.amp * (1 - q * 0.7);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    dir.copy(v).normalize();
    // 凹凸（位置だけで決まるので、面のつなぎ目でずれない）
    let bump = 0;
    shape.waves.forEach(w => { bump += Math.sin(v.dot(w.d) * w.f + w.ph) * w.a; });
    v.addScaledVector(dir, bump * amp / shape.waves.length * 2.2);
    // 角の欠け：その向きに出すぎた分を平らにする
    shape.chips.forEach(c => {
      const over = v.dot(c.d) - c.cut * (1 + q * 0.15);
      if (over > 0) v.addScaledVector(c.d, -over * (1 - q * 0.5));
    });
    v.set(v.x * shape.sx, v.y * shape.sy, v.z * shape.sz);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  g.computeBoundingBox();
  if (shapeCache.size > 400) shapeCache.clear();
  shapeCache.set(key, g);
  return g;
}
// 形の外側の大きさ（一辺 1 のとき）
function extent(shape) {
  const b = iceGeometry(shape, 0).boundingBox;
  return { w: Math.max(b.max.x - b.min.x, b.max.z - b.min.z), h: b.max.y - b.min.y, bottom: -b.min.y };
}

function woodTexture() {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 1024;
  const x = c.getContext('2d');
  const planks = 4, pw = c.width / planks;
  const base = ['#7a5236', '#6f4a30', '#82593a', '#744d33'];
  for (let k = 0; k < planks; k++) {
    x.fillStyle = base[k];
    x.fillRect(k * pw, 0, pw, c.height);
    const seed = k * 17.3;
    for (let i = 0; i < 70; i++) {
      const gx = k * pw + Math.random() * pw;
      x.strokeStyle = `rgba(${Math.random() < 0.5 ? '40,22,10' : '160,110,70'},${0.06 + Math.random() * 0.12})`;
      x.lineWidth = 0.6 + Math.random() * 2.2;
      x.beginPath();
      for (let y = 0; y <= c.height; y += 16) {
        const xx = gx + Math.sin(y * 0.006 + i * 0.7 + seed) * 6 + Math.sin(y * 0.021 + i) * 2;
        y === 0 ? x.moveTo(xx, y) : x.lineTo(xx, y);
      }
      x.stroke();
    }
    // 節
    if (Math.random() < 0.8) {
      const kx = k * pw + pw * (0.3 + Math.random() * 0.4), ky = Math.random() * c.height;
      for (let r = 26; r > 2; r -= 3) {
        x.strokeStyle = `rgba(45,25,12,${0.08 + (26 - r) * 0.008})`;
        x.lineWidth = 1.5;
        x.beginPath(); x.ellipse(kx, ky, r * 0.55, r * 1.6, 0, 0, Math.PI * 2); x.stroke();
      }
    }
    x.fillStyle = 'rgba(25,12,5,0.55)';
    x.fillRect(k * pw, 0, 2, c.height);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, 2);
  t.anisotropy = 8;
  return t;
}

function iceMaterial() {
  return new THREE.MeshPhysicalMaterial({
    color: 0xf4fbff, roughness: 0.14, metalness: 0, transmission: 0.78, thickness: 0.5, ior: 1.31, emissive: 0x2a3a44, emissiveIntensity: 0.25,
    clearcoat: 0.4, clearcoatRoughness: 0.15, envMapIntensity: 1.2, attenuationColor: new THREE.Color(0xcfe9f7), attenuationDistance: 2.5
  });
}
function coreMaterial() {
  return new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.42, roughness: 1, depthWrite: false });
}

function buildGlass() {
  glassGroup = new THREE.Group();
  const pts = [
    [0, 0], [0.98, 0], [1.03, 0.04], [1.08, 1.95], [1.03, 1.97], [0.98, 1.95], [0.95, GLASS_BOTTOM + 0.02], [0.9, GLASS_BOTTOM], [0, GLASS_BOTTOM]
  ].map(([a, b]) => new THREE.Vector2(a, b));
  const glassGeo = new THREE.LatheGeometry(pts, 64);
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, transparent: true, opacity: 0.16, roughness: 0.03, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05,
    envMapIntensity: 1.6, side: THREE.DoubleSide, depthWrite: false
  });
  const glass = new THREE.Mesh(glassGeo, glassMat);
  glass.renderOrder = 3;
  glassGroup.add(glass);
  // 底の厚いガラス
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.97, 0.98, GLASS_BOTTOM, 64),
    new THREE.MeshPhysicalMaterial({ color: 0xd8e6ea, transparent: true, opacity: 0.16, roughness: 0.05, clearcoat: 1, envMapIntensity: 1.0, depthWrite: false }));
  base.position.y = GLASS_BOTTOM / 2;
  base.renderOrder = 2;
  glassGroup.add(base);

  water = new THREE.Mesh(new THREE.CylinderGeometry(WATER_R, WATER_R * 0.97, 1, 64),
    new THREE.MeshPhysicalMaterial({ color: 0x7fb6cb, transparent: true, opacity: 0.3, roughness: 0.05, clearcoat: 1, envMapIntensity: 1.2, depthWrite: false }));
  water.renderOrder = 2;
  glassGroup.add(water);
  const surf = new THREE.Mesh(new THREE.CircleGeometry(WATER_R * 0.995, 64),
    new THREE.MeshPhysicalMaterial({ color: 0xa9d6e6, transparent: true, opacity: 0.32, roughness: 0.02, clearcoat: 1, envMapIntensity: 2, depthWrite: false }));
  surf.rotation.x = -Math.PI / 2; surf.renderOrder = 2;
  water.userData.surf = surf;
  glassGroup.add(surf);

  iceGroup = new THREE.Group();
  iceMesh = new THREE.Mesh(roundedBox(0.09), iceMaterial());
  iceMesh.castShadow = true;
  iceCore = new THREE.Mesh(roundedBox(0.25), coreMaterial());
  iceCore.scale.setScalar(0.5);
  iceCore.renderOrder = 1;
  iceGroup.add(iceMesh); iceGroup.add(iceCore);
  glassGroup.add(iceGroup);

  shardGroup = new THREE.Group();
  glassGroup.add(shardGroup);

  // 机に落ちる淡い影
  const sh = new THREE.Mesh(new THREE.CircleGeometry(1.25, 48), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.22, depthWrite: false }));
  sh.rotation.x = -Math.PI / 2; sh.position.y = 0.003; sh.scale.set(1, 1, 0.9);
  glassGroup.add(sh);
  scene.add(glassGroup);
}

function buildTray() {
  trayGroup = new THREE.Group();
  const cols = 2, rows = 4, cell = 1.05, wall = 0.08;
  const W = cols * cell + wall, D = rows * cell + wall;
  const mat = new THREE.MeshPhysicalMaterial({ color: 0x8fbccc, roughness: 0.45, clearcoat: 0.5, clearcoatRoughness: 0.3, envMapIntensity: 0.9 });
  const base = new THREE.Mesh(roundedBox(0.03, 4), mat);
  base.scale.set(W + 0.2, 0.12, D + 0.2);
  base.position.y = 0.06;
  base.receiveShadow = true; base.castShadow = true;
  trayGroup.add(base);
  const wallH = 0.55;
  for (let i = 0; i <= cols; i++) {
    const m = new THREE.Mesh(roundedBox(0.2, 2), mat);
    m.scale.set(i === 0 || i === cols ? 0.14 : wall, wallH, D + (i === 0 || i === cols ? 0.2 : 0));
    m.position.set(-W / 2 + wall / 2 + i * cell, 0.12 + wallH / 2, 0);
    m.castShadow = true;
    trayGroup.add(m);
  }
  for (let j = 0; j <= rows; j++) {
    const m = new THREE.Mesh(roundedBox(0.2, 2), mat);
    m.scale.set(W + (j === 0 || j === rows ? 0.06 : 0), wallH * (j === 0 || j === rows ? 1 : 0.8), j === 0 || j === rows ? 0.14 : wall);
    m.position.set(0, 0.12 + m.scale.y / 2, -D / 2 + wall / 2 + j * cell);
    m.castShadow = true;
    trayGroup.add(m);
  }
  trayGroup.userData.cells = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    trayGroup.userData.cells.push(new THREE.Vector3(-W / 2 + wall / 2 + cell / 2 + i * cell, 0.12, -D / 2 + wall / 2 + cell / 2 + j * cell));
  }
  trayGroup.rotation.y = 0.0;
  scene.add(trayGroup);
}

export function init(el, pickHandler) {
  canvas = el;
  onPick = pickHandler;
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power', preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x24170f);
  scene.fog = new THREE.Fog(0x24170f, 9, 22);
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;

  camera = new THREE.PerspectiveCamera(40, 1, 0.1, 60);

  hemi = new THREE.HemisphereLight(0xffe7c7, 0x2a1a10, 0.55);
  scene.add(hemi);
  lamp = new THREE.DirectionalLight(0xffd9a8, 2.2);
  lamp.position.set(-3.5, 7, 3);
  lamp.castShadow = true;
  lamp.shadow.mapSize.set(1024, 1024);
  lamp.shadow.camera.left = -4; lamp.shadow.camera.right = 4; lamp.shadow.camera.top = 4; lamp.shadow.camera.bottom = -4;
  lamp.shadow.radius = 6; lamp.shadow.bias = -0.0008;
  scene.add(lamp);
  fill = new THREE.PointLight(0x9fc8ff, 6, 12, 2);
  fill.position.set(3, 3, 4);
  scene.add(fill);

  desk = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshStandardMaterial({ map: woodTexture(), roughness: 0.62, metalness: 0 }));
  desk.rotation.x = -Math.PI / 2;
  desk.position.x = 0.37;
  desk.receiveShadow = true;
  scene.add(desk);

  buildGlass();
  buildTray();

  setMode('title', true);
  resize();
  window.addEventListener('resize', resize);
  setupPicking();
  requestAnimationFrame(loop);
}

function resize() {
  const w = canvas.clientWidth || window.innerWidth, h = canvas.clientHeight || window.innerHeight;
  renderer.setSize(w, h, false);
  const wasWide = camera.aspect > 0.9;
  camera.aspect = w / h;
  if (mode === 'home' && wasWide !== camera.aspect > 0.9) setMode('home', true);
  applyCamera();
}

// 指定した幅・高さが画面に収まるよう画角を決める
function applyCamera() {
  const dist = camState.pos.distanceTo(camState.look);
  const vNeed = 2 * Math.atan(camState.h / 2 / dist);
  const hNeed = 2 * Math.atan(camState.w / 2 / dist);
  const vFromH = 2 * Math.atan(Math.tan(hNeed / 2) / camera.aspect);
  camera.fov = THREE.MathUtils.radToDeg(Math.max(vNeed, vFromH));
  camera.position.copy(camState.pos);
  camera.lookAt(camState.look);
  camera.updateProjectionMatrix();
}

const VIEWS = {
  title: { pos: [0, 2.6, 5.6], look: [0, 1.0, 0], w: 3.2, h: 3.4 },
  home: { pos: [0, 7.6, 4.4], look: [0, 0, 0.55], w: 4.5, h: 7.2 },
  homeWide: { pos: [0, 7.6, 4.4], look: [0, 0, 0.3], w: 4.5, h: 8.6 },
  focus: { pos: [0, 2.3, 5.0], look: [0, 0.95, 0], w: 2.7, h: 2.9 },
  result: { pos: [0, 3.0, 6.2], look: [0, -1.1, 0], w: 4.6, h: 9.4 }
};

// 大きい氷がはみ出していても、上まで画面に入るようにする
function fitIce(m, v) {
  const extra = Math.max(0, glassTop - 2);
  const wideX = Math.max(0, glassWide - 2.2);
  if ((!extra && !wideX) || (m !== 'focus' && m !== 'result')) return v;
  const k = m === 'focus' ? 1 : 1.6;
  return { pos: [v.pos[0], v.pos[1] + extra * 0.5, v.pos[2] + extra * 0.9 * k + wideX * 0.8],
           look: [v.look[0], v.look[1] + extra * 0.5, v.look[2]], w: v.w + extra * 0.6 + wideX * 1.1, h: v.h + extra * k };
}

export function setMode(m, instant = false) {
  mode = m;
  trayGroup.visible = m === 'home';
  glassGroup.visible = m !== 'home';
  dimTarget = m === 'focus' ? 1 : 0;
  const v = (m === 'home' && camera.aspect > 0.9) ? VIEWS.homeWide : fitIce(m, VIEWS[m]);
  const to = { pos: new THREE.Vector3(...v.pos), look: new THREE.Vector3(...v.look), w: v.w, h: v.h };
  if (instant) {
    camState.pos.copy(to.pos); camState.look.copy(to.look); camState.w = to.w; camState.h = to.h; camT = 1;
    applyCamera();
  } else {
    camFrom = { pos: camState.pos.clone(), look: camState.look.clone(), w: camState.w, h: camState.h };
    camTo = to; camT = 0;
  }
  if (m === 'title') { setGlassIce(0.64, 0, false, randomShape()); }
}

// 見た目の大きさ：長いほど大きいが完全な比例ではない（5分=30%、10分=40%、180分=100%）
export function sizeFactor(minutes) {
  if (minutes < 10) return 0.3 + 0.1 * THREE.MathUtils.clamp((minutes - 5) / 5, 0, 1);
  return 0.4 + 0.6 * THREE.MathUtils.clamp((minutes - 10) / 170, 0, 1);
}

export function setTray(ices) {
  trayIces.forEach(t => trayGroup.remove(t.group));
  trayIces = [];
  selected = -1;
  const cells = trayGroup.userData.cells;
  const order = [...cells.keys()].sort(() => Math.random() - 0.5);
  ices.forEach((ice, i) => {
    const cell = cells[order[i]];
    const shape = ice.shape || CUBE;
    const ex = extent(shape);
    // 製氷皿のマスからはみ出さない大きさにおさえる
    const e = Math.min(0.9 * sizeFactor(ice.minutes), 0.95 / ex.w);
    const g = new THREE.Group();
    const m = new THREE.Mesh(iceGeometry(shape, 0), iceMaterial());
    m.scale.setScalar(e);
    m.castShadow = true;
    m.userData.index = i;
    const core = new THREE.Mesh(roundedBox(0.25), coreMaterial());
    core.scale.set(e * 0.5 * shape.sx, e * 0.5 * shape.sy, e * 0.5 * shape.sz); core.renderOrder = 1;
    g.add(m); g.add(core);
    const rot = (Math.random() - 0.5) * 0.25;
    g.rotation.y = rot;
    g.position.set(cell.x, cell.y + e * ex.bottom + 0.01, cell.z);
    g.userData = { base: g.position.clone(), rot, e, phase: Math.random() * 6 };
    trayGroup.add(g);
    trayIces.push({ group: g, mesh: m });
  });
}

export function select(i) { selected = i; }

function setupPicking() {
  const ray = new THREE.Raycaster();
  const v = new THREE.Vector2();
  let down = null;
  canvas.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY }; });
  canvas.addEventListener('pointerup', e => {
    if (mode !== 'home' || !down) return;
    if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 12) return;
    const r = canvas.getBoundingClientRect();
    v.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(v, camera);
    const hit = ray.intersectObjects(trayIces.map(t => t.mesh), false)[0];
    if (hit && onPick) onPick(hit.object.userData.index);
  });
}

// グラスの中の氷の大きさ（立方体にしたときの一辺）。小さい氷はグラスに収まり、大きい氷ほど急に大きくなる。
// いちばん大きい氷（180分）の体積は一辺 1.86 の立方体ぶん。口に入る太さにすると、グラスの高さの2倍以上の柱になる
export function glassEdgeOf(sf) {
  const t = THREE.MathUtils.clamp((sf - 0.4) / 0.6, 0, 1);
  return 1.18 * sf * (1 + 0.58 * Math.pow(t, 1.5));
}
// 氷は必ずグラスの中から始まる（縁に乗せない）。
// 口に入りきらない太さのときは、体積はそのままで横を細く・縦を高くして、グラスの上へ大きく突き出させる
const FIT_R = 0.84; // 氷の横断面が入ってよい半径（グラスの内側に少し余裕を残す）
const LIE_R = 0.86; // 倒れて横になれる半径（これより長いと横になれず、壁にもたれる）
const AX = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];
const UP = new THREE.Vector3(0, 1, 0);
// 向き：up=上を向いている軸（0:x 1:y 2:z）、sign=上下の向き。q は今の回転、qT は目標の回転
let ori = { up: 1, sign: 1, lean: 0, leanDir: 0, q: new THREE.Quaternion(), qT: new THREE.Quaternion(), cool: 0 };
let lastT = null;

function axisQuat(up, sign) {
  return new THREE.Quaternion().setFromUnitVectors(AX[up].clone().multiplyScalar(sign), UP);
}
// 溶けた割合 p のときの、氷の各軸の長さ（回す前）
// 口に入りきらない太さのあいだだけ、体積はそのままで横を細く・縦を高くする。
// 溶けて細くなるほど元の形の比に戻っていく
function iceScale(e0, g, p, shape) {
  const left = Math.max(1e-4, 1 - p);
  const f = shape.mw.map(w => Math.pow(left, w / 3)); // 3軸のかけ算＝残りの体積
  const bb = g.boundingBox;
  const wx = e0 * f[0] * (bb.max.x - bb.min.x), wy = e0 * f[1] * (bb.max.y - bb.min.y), wz = e0 * f[2] * (bb.max.z - bb.min.z);
  const c = Math.min(1, FIT_R / (0.5 * Math.hypot(wx, wz)));
  const cy = Math.min(1 / (c * c), Math.max(1, 5 / wy)); // 高さは5まで
  return new THREE.Vector3(e0 * f[0] * c, e0 * f[1] * cy, e0 * f[2] * c);
}
function dimsOf(S, g) {
  const bb = g.boundingBox;
  return [S.x * (bb.max.x - bb.min.x), S.y * (bb.max.y - bb.min.y), S.z * (bb.max.z - bb.min.z)];
}
// 形が変わったあと、安定する向きを選ぶ。変える必要がなければ null
function chooseOrientation(d, floating) {
  const h = d[ori.up];
  const others = [0, 1, 2].filter(i => i !== ori.up);
  const minBase = Math.min(d[others[0]], d[others[1]]);
  const flat = [0, 1, 2].reduce((a, i) => d[i] < d[a] ? i : a, 0); // いちばん薄い軸を上に向けると安定
  if (flat === ori.up) return null;
  const rest = [0, 1, 2].filter(i => i !== flat);
  const fits = 0.5 * Math.hypot(d[rest[0]], d[rest[1]]) <= LIE_R;
  if (floating) return h > d[flat] * 1.3 && fits ? { up: flat } : null;           // 浮いているときは平たい面を上に
  if (h > minBase * 1.35) return fits ? { up: flat } : { lean: true };             // 背が高くて細いと倒れる
  return null;
}

export function setGlassIce(sf, p, withWater = true, shape = CUBE) {
  glassShape = shape || CUBE;
  glassEdge = glassEdgeOf(sf);
  iceY = null;
  ori = { up: 1, sign: 1, lean: 0, leanDir: Math.random() * Math.PI * 2, q: new THREE.Quaternion(), qT: new THREE.Quaternion(), cool: 0 };
  lastT = null;
  glassTop = Math.max(2, GLASS_BOTTOM + dimsOf(iceScale(glassEdge, iceGeometry(glassShape, 0), 0, glassShape), iceGeometry(glassShape, 0))[1] + 0.1);
  glassWide = 2.2;
  // 途中から表示するとき（前回の続きなど）は、その時点の向きにすぐそろえる
  if (p > 0) for (let i = 0; i < 3; i++) {
    const d = dimsOf(iceScale(glassEdge, iceGeometry(glassShape, p), p, glassShape), iceGeometry(glassShape, p));
    const c = chooseOrientation(d, false);
    if (!c || c.lean) break;
    ori.up = c.up; ori.sign = Math.random() < 0.5 ? 1 : -1; ori.qT = axisQuat(ori.up, ori.sign); ori.q.copy(ori.qT);
  }
  progress = p;
  resultKind = null;
  shards.forEach(s => shardGroup.remove(s.mesh)); shards = [];
  iceGroup.visible = true;
  water.visible = withWater;
  water.userData.withWater = withWater;
  updateGlass(0);
}
export function setProgress(p) { progress = THREE.MathUtils.clamp(p, 0, 1); }

function waterLevel() {
  if (!water.userData.withWater) return GLASS_BOTTOM;
  const melted = Math.pow(glassEdge, 3) * progress;
  // あふれた分はこぼれたことにして、水位は縁の少し下までにする
  return Math.min(RIM_Y - 0.06, GLASS_BOTTOM + BASE_WATER + melted / (Math.PI * WATER_R * WATER_R));
}

function updateGlass(t) {
  const lvl = waterLevel();
  const h = Math.max(0.001, lvl - GLASS_BOTTOM);
  water.scale.y = h;
  water.position.y = GLASS_BOTTOM + h / 2;
  water.userData.surf.visible = water.visible;
  water.userData.surf.position.y = lvl + 0.001;
  if (resultKind === 'fail') return;
  // 体積が一定の速さで減る（水位も一定の速さで上がる）
  const s = Math.cbrt(Math.max(0, 1 - progress));
  if (s <= 0.03) { iceGroup.visible = false; return; }
  iceGroup.visible = true;
  const dt = lastT === null ? 0 : Math.min(0.2, t - lastT); lastT = t;
  const g = iceGeometry(glassShape, progress);
  if (iceMesh.geometry !== g) iceMesh.geometry = g;
  const S = iceScale(glassEdge, g, progress, glassShape);
  iceMesh.scale.copy(S);
  iceCore.scale.set(S.x * 0.5 * glassShape.sx, S.y * 0.45 * glassShape.sy, S.z * 0.5 * glassShape.sz);
  const d = dimsOf(S, g);

  if (mode === 'title') {
    iceGroup.rotation.set(0.12, t * 0.25, 0.08);
    iceGroup.position.set(0, GLASS_BOTTOM + d[1] / 2 + 0.01, 0);
    return;
  }

  // ---- 向きの変化：形が変わって不安定になったら、ゆっくり倒れる（音は鳴らさない）----
  const turning = ori.q.angleTo(ori.qT) > 0.01;
  ori.cool = Math.max(0, ori.cool - dt);
  const hNow = d[ori.up];
  const floating = water.userData.withWater && lvl > GLASS_BOTTOM + hNow * 0.88;
  if (!turning && ori.cool <= 0) {
    const c = chooseOrientation(d, floating);
    if (c && c.lean) {
      if (ori.lean === 0) { ori.lean = 0.1; ori.cool = 8; }   // 長すぎて横になれないときは、壁にもたれる
    } else if (c) {
      ori.up = c.up;
      ori.sign = Math.random() < 0.5 ? 1 : -1;                // どちらに倒れるか（上下が入れかわることもある）
      ori.qT = axisQuat(ori.up, ori.sign);
      ori.lean = 0;
      ori.cool = 12;
    }
  }
  // 一定より速く回らない（90度で5〜6秒ほど）。終わりぎわはさらにゆっくり
  const left = ori.q.angleTo(ori.qT);
  if (left > 0.0005) ori.q.rotateTowards(ori.qT, Math.max(0.05, Math.min(0.32, left * 0.5)) * dt);
  ori.curLean = (ori.curLean || 0) + (ori.lean - (ori.curLean || 0)) * Math.min(1, dt * 0.4);

  // 背の高い氷ほどゆれ・傾きを小さく
  const tall = Math.min(1, 1.6 / Math.max(1.6, d[ori.up]));
  const yaw = new THREE.Quaternion().setFromAxisAngle(UP, 0.6 + Math.sin(t * 0.07) * 0.08);
  const leanAxis = new THREE.Vector3(Math.cos(ori.leanDir), 0, Math.sin(ori.leanDir));
  const lean = new THREE.Quaternion().setFromAxisAngle(leanAxis, ori.curLean);
  const sway = new THREE.Quaternion().setFromEuler(new THREE.Euler(
    (0.05 + glassShape.tilt[0] + Math.sin(t * 0.3) * 0.02) * tall, 0, (0.04 + glassShape.tilt[1]) * tall));
  iceGroup.quaternion.copy(yaw).multiply(lean).multiply(sway).multiply(ori.q);

  // 回したあとの高さの半分（倒れる途中も正しく底に着くように）
  const m = new THREE.Matrix4().makeRotationFromQuaternion(iceGroup.quaternion).elements;
  const halfH = 0.5 * (Math.abs(m[1]) * d[0] + Math.abs(m[5]) * d[1] + Math.abs(m[9]) * d[2]);
  const sit = GLASS_BOTTOM + halfH + 0.01;          // 底に置く
  const float = lvl + halfH * 0.24 - halfH;         // 水が増えたら浮く
  const target = Math.max(sit, float);
  if (iceY === null || target >= iceY) iceY = target; else iceY = Math.max(target, iceY - 0.4 * Math.max(dt, 0.016));
  const bob = water.userData.withWater ? Math.sin(t * 0.6) * 0.008 : 0;
  // もたれるときは、根元を反対側へ少しずらす
  const shift = Math.sin(ori.curLean) * 0.5;
  iceGroup.position.set(leanAxis.z * shift, iceY + bob, -leanAxis.x * shift);
}

// 失敗：氷が割れる
export function crack() {
  resultKind = 'fail';
  iceGroup.visible = false;
  const e = glassEdge * Math.max(0.35, Math.cbrt(Math.max(0, 1 - progress)));
  const center = iceGroup.position.clone();
  const mat = iceMaterial();
  const n = 11;
  for (let i = 0; i < n; i++) {
    const m = new THREE.Mesh(roundedBox(0.05 + Math.random() * 0.12, 3), mat);
    const sz = Math.min(0.55, e * (0.22 + Math.random() * 0.28));
    m.scale.set(sz * (0.6 + Math.random() * 0.8), sz * (0.5 + Math.random() * 0.7), sz * (0.6 + Math.random() * 0.8));
    m.position.copy(center).add(new THREE.Vector3((Math.random() - 0.5) * e * 0.7, (Math.random() - 0.5) * e * 0.6, (Math.random() - 0.5) * e * 0.7));
    m.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    m.castShadow = true;
    const dir = m.position.clone().sub(center); dir.y = 0;
    const vel = dir.normalize().multiplyScalar(0.9 + Math.random() * 0.8);
    vel.y = 1.2 + Math.random() * 1.2;
    shardGroup.add(m);
    shards.push({ mesh: m, vel, spin: new THREE.Vector3(Math.random() * 6 - 3, Math.random() * 6 - 3, Math.random() * 6 - 3), rest: false });
  }
}

function updateShards(dt) {
  const lvl = waterLevel();
  shards.forEach(s => {
    if (s.rest) return;
    s.vel.y -= 6.5 * dt;
    s.mesh.position.addScaledVector(s.vel, dt);
    s.mesh.rotation.x += s.spin.x * dt; s.mesh.rotation.y += s.spin.y * dt; s.mesh.rotation.z += s.spin.z * dt;
    const rr = Math.hypot(s.mesh.position.x, s.mesh.position.z);
    const lim = WATER_R - s.mesh.scale.x * 0.6;
    if (rr > lim) { s.mesh.position.x *= lim / rr; s.mesh.position.z *= lim / rr; s.vel.x *= -0.3; s.vel.z *= -0.3; }
    const floor = Math.max(GLASS_BOTTOM + s.mesh.scale.y / 2, lvl - s.mesh.scale.y * 0.3);
    if (s.mesh.position.y < floor && s.vel.y < 0) {
      s.mesh.position.y = floor;
      if (Math.abs(s.vel.y) < 0.5) { s.rest = true; } else { s.vel.y *= -0.25; s.vel.x *= 0.5; s.vel.z *= 0.5; s.spin.multiplyScalar(0.4); }
    }
  });
}

export function showResult(kind) {
  setMode('result');
  if (kind === 'success') { progress = 1; resultKind = 'success'; }
}

function loop(now) {
  requestAnimationFrame(loop);
  const minGap = mode === 'focus' ? 1000 / 15 : 1000 / 60;
  if (now - lastFrame < minGap - 2) return;
  const dt = Math.min(0.1, (now - lastFrame) / 1000 || 0.016);
  lastFrame = now;
  const t = clock.getElapsedTime();

  if (camT < 1) {
    camT = Math.min(1, camT + dt / 1.4);
    const k = camT < 0.5 ? 4 * camT ** 3 : 1 - Math.pow(-2 * camT + 2, 3) / 2;
    camState.pos.lerpVectors(camFrom.pos, camTo.pos, k);
    camState.look.lerpVectors(camFrom.look, camTo.look, k);
    camState.w = THREE.MathUtils.lerp(camFrom.w, camTo.w, k);
    camState.h = THREE.MathUtils.lerp(camFrom.h, camTo.h, k);
    applyCamera();
  }
  dim += (dimTarget - dim) * Math.min(1, dt * 0.8);
  lamp.intensity = 2.2 * (1 - 0.55 * dim);
  hemi.intensity = 0.55 * (1 - 0.5 * dim);
  fill.intensity = 6 * (1 - 0.3 * dim);
  scene.environmentIntensity = 0.55 * (1 - 0.35 * dim);

  if (mode === 'home') {
    trayIces.forEach((ti, i) => {
      const g = ti.group, u = g.userData;
      const target = i === selected ? 0.55 : 0;
      g.position.y += (u.base.y + target - g.position.y) * Math.min(1, dt * 6);
      g.rotation.y = i === selected ? u.rot + Math.sin(t * 1.4) * 0.35 : u.rot;
      g.rotation.x = i === selected ? Math.sin(t * 1.1 + u.phase) * 0.12 : 0;
    });
  } else {
    updateGlass(t);
    if (shards.length) updateShards(dt);
  }
  renderer.render(scene, camera);
}

export function snapshot() { return renderer.domElement.toDataURL('image/jpeg', 0.9); }
