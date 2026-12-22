// 機甲街舞大賽：學生端頁面（教舞步 → 用 Scratch 積木編舞 → 試跳 → 自動評分 → 過關解鎖）
// 規格與接手說明見 docs/SPEC.md。這個檔案是唯一碰 DOM 的地方；pose.js、score.js、compile.js、levels.js、songs.js 都是純函式或純資料。
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { loadTemplate, makeMech, SLOTS } from './rig.js';
import { REST, fromLandmarks, smoothPose, poseDistance, clampPose, normPose, fixBody, averagePose, angleBetween } from './pose.js';
import { RULES, SHOW, scoreDance, poseAt, gestAt } from './score.js';
import { RELAX, CURL_CAL, FINGERS, THUMB, rawCurls, readHand, toPixels, handSize, normGest, gestDistance, lerpGest, averageGest, aim, fingerAngles, thumbDirs, handPoints, nextMode } from './hand.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { normItem, itemDistance, sample, clipBeats, first, motion, makeClip } from './clip.js';
import { footwork } from './feet.js';
import { runProject } from './compile.js';
import { starterProject } from './starter.js';
import { SONGS, songById, scheduleSong } from './songs.js';
import { LEVELS, unlocks, slotUnlockLevel, checkLevel } from './levels.js';
import * as ED from './editor.js';

const $ = id => document.getElementById(id);
const rad = d => d * Math.PI / 180;
const COUNT_IN = 4, MAX_SLOTS = 8;
const COLORS = ['#52f6ff', '#ffb020', '#ff4fa3', '#5dff8a', '#c35cff', '#ffe14d', '#ff7a2e', '#7fb0ff'];
const DEMO = [
  { lu: 150, lf: 0, ru: 150, rf: 0, lean: 0, head: 0 },
  { lu: 90, lf: 90, ru: 35, rf: -95, lean: -8, head: -6 },
  { lu: 20, lf: 100, ru: 135, rf: 0, lean: 10, head: 8 },
  { lu: 90, lf: 0, ru: 90, rf: 0, lean: 0, head: 0 },
  { lu: 160, lf: -40, ru: 20, rf: 0, lean: 14, head: 10 },
  { lu: 45, lf: 110, ru: 45, rf: 110, lean: 0, head: 0 },
  { lu: 20, lf: 0, ru: 160, rf: -40, lean: -14, head: -10 },
  { lu: -20, lf: 70, ru: 120, rf: 60, lean: -6, head: 12 },
];
// 示範手勢：張開手掌、握拳、比 YA、比讚、比 1、搖滾、指槍、一手開一手握
const hd = (c, s = 0, a = [0, 1, 0], n = [0, 0, 1]) => ({ c, s, a, n }), two = (c, s, a, n) => ({ l: hd(c, s, a, n), r: hd(c, s, a && [-a[0], a[1], a[2]], n) });
const DEMO_G = [two([0, 0, 0, 0, 0], 1), two([1, 1, 1, 1, 1]), two([1, 0, 0, 1, 1], 1), two([0, 1, 1, 1, 1], 0, [-0.94, 0.34, 0]), two([1, 0, 1, 1, 1]), two([1, 0, 1, 1, 0], 0.5), two([0, 0, 1, 1, 1], 0.4, [-0.6, 0.8, 0]), { l: hd([0, 0, 0, 0, 0], 1), r: hd([1, 1, 1, 1, 1]) }].map(normGest);
const mkClip = (kind, clip, f) => normItem(kind, { clip, k: Array.from({ length: clip * 4 + 1 }, (_, i) => f(i / 4)) });
DEMO[3] = mkClip('body', 2, b => { const w = 0.5 * Math.sin(b * Math.PI * 2); return { la: [-0.75, 0.6, 0.25], lb: [w, 0.9, 0.2], ra: REST.ra, rb: REST.rb, lean: -5 * Math.sin(b * Math.PI), head: 0 }; });
DEMO_G[3] = mkClip('hand', 4, b => two([0, 1, 2, 3, 4].map(i => 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, Math.min(2, b * 0.75 - i * 0.22)))), 0.4));
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 存不了就算了：這一次還是能玩 */ } },
};
// 老師試用時在網址後面加 ?unlock=all，五關全部打開（不會存起來）
const ALL = new URLSearchParams(location.search).get('unlock') === 'all';
let passed = ALL ? 5 : Math.max(0, Math.min(5, store.get('dance.level.v1', 0) | 0));
const U = () => unlocks(passed);
const savedSlots = store.get('dance.slots.v1', []);
const savedG = store.get('dance.gests.v1', []);
const S = {
  gslots: Array.from({ length: MAX_SLOTS }, (_, i) => normItem('hand', savedG[i])), mode: 'body', modePref: 'auto', liveG: null, shownG: RELAX, handCal: null, close: 0,
  cam: { id: '', rot: 0, mirror: true, ...store.get('dance.cam.v1', {}) },
  tab: 'teach', song: store.get('dance.song.v1', 'practice'), slots: Array.from({ length: MAX_SLOTS }, (_, i) => normItem('body', savedSlots[i])),
  project: store.get('dance.project.v1', null) || starterProject(), compiled: null, result: null,
  live: null, liveOk: null, playing: null, shown: REST, peek: null, edReady: false, camReady: false, big: false, lookKey: '',
};
const songOpen = id => songById(id).free || U().songs;
if (!songOpen(S.song)) S.song = 'practice';
const song = () => songById(S.song);

/* ---------------- 3D 舞台 ---------------- */
const stage = $('stage');
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
stage.prepend(renderer.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x05070b); scene.fog = new THREE.Fog(0x05070b, 12, 30);
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.45;
const cam = new THREE.PerspectiveCamera(32, 1, 0.2, 80);
function resize() {
  const w = stage.clientWidth, h = stage.clientHeight; if (!w || !h) return;
  renderer.setSize(w, h, false); cam.aspect = w / h;
  placeCam();
}
// S.close：0 = 看全身，1 = 拉近看雙手
function placeCam() {
  // 機甲舉手時大約高 2.6、寬 2.4：算出剛好裝得下的距離；大舞台再拉遠，把整個舞台拍進來
  const t = Math.tan(rad(cam.fov / 2)); let d = Math.max(1.5 / t, 1.45 / (t * cam.aspect));
  if (S.big) { d = Math.max(3.4 / t, 5.6 / (t * cam.aspect)); cam.position.set(0, 2.2, d); cam.lookAt(0, 1.9, 0); }
  else { const k = S.close, dc = Math.max(0.42 / t, 0.62 / (t * cam.aspect)) + 0.3; cam.position.set(0, 1.4 + 0.42 * k, d + (dc - d) * k); cam.lookAt(0, 1.24 + 0.48 * k, 0.1 * k); }
  cam.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(stage);

function floorTex() {
  const N = 1024, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d');
  g.fillStyle = '#0b0f16'; g.fillRect(0, 0, N, N);
  const n = 8, s = N / n;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { g.fillStyle = (x + y) % 2 ? '#111823' : '#0d131c'; g.fillRect(x * s + 2, y * s + 2, s - 4, s - 4); }
  g.strokeStyle = '#223247'; g.lineWidth = 3; for (let i = 0; i <= n; i++) { g.beginPath(); g.moveTo(i * s, 0); g.lineTo(i * s, N); g.moveTo(0, i * s); g.lineTo(N, i * s); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
function dotTex() {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
}
const DOT = dotTex();

// 舞台：圓形平台、背後的 LED 牆、上方的燈架與會擺動的光束
const metal = new THREE.MeshStandardMaterial({ color: 0x8a95a5, metalness: 0.9, roughness: 0.35 });
const plat = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 5.8, 0.32, 72), new THREE.MeshStandardMaterial({ color: 0x10151d, roughness: 0.45, metalness: 0.6 }));
plat.position.y = -0.16; plat.receiveShadow = true; scene.add(plat);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.MeshStandardMaterial({ color: 0x05070a, roughness: 0.95 }));
ground.rotation.x = -Math.PI / 2; ground.position.y = -0.32; scene.add(ground);
const floor = new THREE.Mesh(new THREE.CircleGeometry(5.5, 72), new THREE.MeshStandardMaterial({ map: floorTex(), roughness: 0.35, metalness: 0.5 }));
floor.rotation.x = -Math.PI / 2; floor.position.y = 0.001; floor.receiveShadow = true; scene.add(floor);
const ringM = new THREE.MeshBasicMaterial({ color: 0x52f6ff, transparent: true, opacity: 0.5, toneMapped: false });
const ring = new THREE.Mesh(new THREE.RingGeometry(1.5, 1.56, 96), ringM); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.01; scene.add(ring);
const edgeM = new THREE.MeshBasicMaterial({ color: 0x2652c4, toneMapped: false });
const edge = new THREE.Mesh(new THREE.RingGeometry(5.4, 5.5, 96), edgeM); edge.rotation.x = -Math.PI / 2; edge.position.y = 0.01; scene.add(edge);

const LED = { W: 320, H: 140, cols: 40, rows: 17 };
const ledCv = document.createElement('canvas'); ledCv.width = LED.W; ledCv.height = LED.H; const ledG = ledCv.getContext('2d');
const ledTex = new THREE.CanvasTexture(ledCv); ledTex.colorSpace = THREE.SRGBColorSpace;
const wall = new THREE.Mesh(new THREE.PlaneGeometry(10.4, 4.55), new THREE.MeshBasicMaterial({ map: ledTex, toneMapped: false, color: 0xbbbbbb }));
wall.position.set(0, 2.55, -4.6); scene.add(wall);
const wallFrame = new THREE.Mesh(new THREE.BoxGeometry(10.8, 4.95, 0.2), new THREE.MeshStandardMaterial({ color: 0x151a22, metalness: 0.7, roughness: 0.4 }));
wallFrame.position.set(0, 2.55, -4.72); scene.add(wallFrame);
const hash = (a, b) => { const x = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return x - Math.floor(x); };
function drawLED(time, pulse, beatIdx, playing) {
  const g = ledG, cw = LED.W / LED.cols, chh = LED.H / LED.rows; g.fillStyle = '#020306'; g.fillRect(0, 0, LED.W, LED.H);
  for (let c = 0; c < LED.cols; c++) {
    const m = Math.min(c, LED.cols - 1 - c);
    const lv = playing ? Math.min(1, pulse * (0.3 + 0.7 * hash(m, beatIdx)) + 0.15 * hash(m, beatIdx + 77) + 0.08) : 0.14 + 0.1 * Math.sin(time * 1.6 + m * 0.45);
    const h = Math.round(lv * LED.rows);
    for (let r = 0; r < LED.rows; r++) {
      const on = r < h, k = r / LED.rows;
      g.fillStyle = on ? `rgb(${Math.round(82 + 173 * k)},${Math.round(246 - 167 * k)},${Math.round(255 - 92 * k)})` : '#0b1220';
      g.fillRect(c * cw + 1.5, LED.H - (r + 1) * chh + 1.5, cw - 3, chh - 3);
    }
  }
  ledTex.needsUpdate = true;
}

for (const x of [-5.7, 5.7]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.22, 5.92, 0.22), metal); p.position.set(x, 2.64, -3.3); p.castShadow = true; scene.add(p); }
const beam = new THREE.Mesh(new THREE.BoxGeometry(11.64, 0.22, 0.22), metal); beam.position.set(0, 5.6, -3.3); scene.add(beam);
const lamps = [0x52f6ff, 0xff4fa3, 0xffb020, 0xffb020, 0xff4fa3, 0x52f6ff].map((c, i) => {
  const g = new THREE.Group(); g.position.set(-4.5 + i * 1.8, 5.4, -3.3); scene.add(g);
  const head = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.17, 0.3, 16), new THREE.MeshStandardMaterial({ color: 0x20252e, metalness: 0.8, roughness: 0.4 })); g.add(head);
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.13, 16), new THREE.MeshBasicMaterial({ color: c, toneMapped: false })); lens.rotation.x = Math.PI / 2; lens.position.y = -0.151; g.add(lens);
  const geo = new THREE.ConeGeometry(1.05, 6.4, 32, 1, true); geo.translate(0, -3.2, 0);
  const cone = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.05, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
  g.add(cone); return { g, cone, i };
});
const key = new THREE.SpotLight(0xffffff, 90, 22, 0.5, 0.5, 1.6); key.position.set(2.5, 6.5, 5); key.target.position.set(0, 1.2, 0); key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -0.0005; scene.add(key, key.target);
const spots = [[-4, 0x52f6ff], [4, 0xff4fa3]].map(([x, c]) => { const l = new THREE.SpotLight(c, 60, 18, 0.45, 0.7, 1.5); l.position.set(x, 5, -3); l.target.position.set(0, 1.2, 0); scene.add(l, l.target); return l; });
const hemi = new THREE.HemisphereLight(0x8fb4ff, 0x10131a, 0.5); scene.add(hemi);

/* ---------------- 特效（不計分） ---------------- */
const live = []; let flash = 0;
const FX_COLORS = [0x52f6ff, 0xff4fa3, 0xffb020, 0x5dff8a, 0xc35cff, 0xffffff];
function fireFx(kind) {
  if (kind === 'flash') { flash = 0.85; return; }
  if (kind === 'firework') {
    for (let b = 0; b < 2; b++) {
      const N = 140, pos = new Float32Array(N * 3), col = new Float32Array(N * 3), vel = [];
      const cx = (Math.random() * 2 - 1) * 3.2, cy = 3.6 + Math.random() * 1.0, cz = -2.2 - Math.random() * 1.2, c1 = new THREE.Color(FX_COLORS[(Math.random() * 5) | 0]), c2 = new THREE.Color(0xffffff);
      for (let i = 0; i < N; i++) {
        const u = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u), sp = 1.6 + Math.random() * 1.2;
        vel.push(new THREE.Vector3(r * Math.cos(th) * sp, u * sp, r * Math.sin(th) * sp));
        pos.set([cx, cy, cz], i * 3); const c = i % 5 ? c1 : c2; col.set([c.r, c.g, c.b], i * 3);
      }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const mat = new THREE.PointsMaterial({ size: 0.16, map: DOT, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
      const pts = new THREE.Points(geo, mat); scene.add(pts); let age = -b * 0.25;
      live.push(dt => {
        age += dt; if (age < 0) { pts.visible = false; return true; } pts.visible = true;
        for (let i = 0; i < N; i++) { vel[i].y -= 2.0 * dt; vel[i].multiplyScalar(1 - dt * 0.9); pos[i * 3] += vel[i].x * dt; pos[i * 3 + 1] += vel[i].y * dt; pos[i * 3 + 2] += vel[i].z * dt; }
        geo.attributes.position.needsUpdate = true; mat.opacity = Math.max(0, 1 - age / 1.8);
        if (age > 1.8) { scene.remove(pts); geo.dispose(); mat.dispose(); return false; } return true;
      });
    }
    return;
  }
  if (kind === 'confetti') {
    const N = 180, mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.07, 0.11), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, transparent: true, toneMapped: false }), N);
    const P = [], m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1);
    for (let i = 0; i < N; i++) { P.push({ p: new THREE.Vector3((Math.random() * 2 - 1) * 3.6, 4.6 + Math.random() * 2, (Math.random() * 2 - 1) * 2.2), v: 0.8 + Math.random() * 0.6, ph: Math.random() * 6, r: new THREE.Vector3(Math.random() * 6, Math.random() * 6, Math.random() * 6), s: 2 + Math.random() * 4 }); mesh.setColorAt(i, new THREE.Color(FX_COLORS[i % 6])); }
    scene.add(mesh); let age = 0;
    live.push(dt => {
      age += dt;
      P.forEach((c, i) => {
        if (c.p.y > 0.01) { c.p.y -= c.v * dt; c.p.x += Math.sin(age * 2 + c.ph) * 0.4 * dt; c.r.x += c.s * dt; c.r.y += c.s * 0.7 * dt; } else { c.p.y = 0.01; c.r.set(-Math.PI / 2, 0, c.r.z); } // 落地就平躺在地上
        e.set(c.r.x, c.r.y, c.r.z); q.setFromEuler(e); m4.compose(c.p, q, one); mesh.setMatrixAt(i, m4);
      });
      mesh.instanceMatrix.needsUpdate = true; mesh.material.opacity = age > 6 ? Math.max(0, 1 - (age - 6)) : 1;
      if (age > 7) { scene.remove(mesh); mesh.geometry.dispose(); mesh.material.dispose(); return false; } return true;
    });
    return;
  }
  if (kind === 'fog') {
    const sprites = [];
    for (let i = 0; i < 14; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: DOT, color: 0xcfe6ff, transparent: true, opacity: 0, depthWrite: false }));
      const a = (i / 14) * Math.PI * 2; s.position.set(Math.cos(a) * 0.6, 0.35, Math.sin(a) * 0.6); s.scale.setScalar(1.6); scene.add(s);
      sprites.push({ s, dir: new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), sp: 0.8 + Math.random() * 0.6 });
    }
    let age = 0;
    live.push(dt => {
      age += dt; const k = age / 3.5;
      sprites.forEach(o => { o.s.position.addScaledVector(o.dir, o.sp * dt * (1 - k)); o.s.scale.setScalar(1.6 + k * 2.8); o.s.material.opacity = 0.32 * Math.sin(Math.min(1, k) * Math.PI); });
      if (age > 3.5) { sprites.forEach(o => { scene.remove(o.s); o.s.material.dispose(); }); return false; } return true;
    });
  }
}

/* ---------------- 機甲 ---------------- */
let TPL = null, mech = null;
function buildMech(look) {
  if (mech) mech.dispose();
  mech = makeMech(TPL, look || 'hero');
  SLOTS.forEach(s => mech.setInstalled(s, 1)); // 一定要呼叫：天線拿掉、背翼收起這類設定，要在這一步才會真的藏起來
  mech.J.rifle.visible = false; mech.J.shield.visible = false; // 跳舞不拿武器
  buildHands();
  tuneFinish(look && look.finish);
  scene.add(mech.root);
  $('mechName').textContent = (look && look.name) || '';
}
// 塗裝質感：rig.js 給的三種差別在舞台燈光下太小，這裡把差距拉大（只改這一台機甲自己的材質）
function tuneFinish(fin) {
  const seen = new Set();
  mech.root.traverse(o => {
    const m = o.isMesh && o.material; if (!m || seen.has(m) || !m.isMeshPhysicalMaterial) return; seen.add(m); // 只有主裝甲和配色是這種材質
    if (fin === '金屬') Object.assign(m, { metalness: 0.92, roughness: 0.22, clearcoat: 0.6, clearcoatRoughness: 0.15, envMapIntensity: 2.6 });
    else if (fin === '霧面') Object.assign(m, { metalness: 0, roughness: 0.95, clearcoat: 0, envMapIntensity: 0.35 });
    else if (fin === '亮面') Object.assign(m, { metalness: 0.05, roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.7 });
    m.needsUpdate = true;
  });
}
function syncLook() {
  const look = S.compiled && S.compiled.look, k = JSON.stringify(look || null);
  if (TPL && k !== S.lookKey) { const first = !S.lookKey || S.lookKey === '__'; S.lookKey = k; buildMech(look); if (!first && !S.playing) S.spin = performance.now(); } // 換了外觀就轉一圈給學生看
}
// 用滑鼠或手指拖著轉機甲（沒在跳舞的時候）；放開後慢慢轉回正面
const view = { yaw: 0, drag: null, hold: 0 };
stage.addEventListener('pointerdown', e => { if (S.playing) return; view.drag = { x: e.clientX, yaw: view.yaw }; stage.setPointerCapture(e.pointerId); S.spin = 0; });
stage.addEventListener('pointermove', e => { if (view.drag) view.yaw = view.drag.yaw + (e.clientX - view.drag.x) * 0.012; });
const endDrag = () => { if (view.drag) { view.drag = null; view.hold = performance.now() + 1500; } };
stage.addEventListener('pointerup', endDrag); stage.addEventListener('pointercancel', endDrag);
const LEG = { L1: 0.469, L2: 0.508, H: 0.96 }; // 大腿、小腿長度與髖到腳踝的高度（從模型量的）
// 腿用兩節骨頭反算：骨盆下降 dip、某一隻腳抬高 lift 時，另一隻腳的腳底還是貼在地上
function legAngles(h) { const H = Math.max(0.55, Math.min(LEG.L1 + LEG.L2 - 0.002, h)); return [Math.acos((LEG.L1 ** 2 + H * H - LEG.L2 ** 2) / (2 * LEG.L1 * H)), Math.acos((LEG.L2 ** 2 + H * H - LEG.L1 ** 2) / (2 * LEG.L2 * H))]; }
// 手臂：肩膀用「上臂方向 + 手肘往哪邊彎」兩個方向決定（不會繞到奇怪的地方）；手肘只能往前彎，跟真的手肘一樣
// 機甲模型裡，上臂和前臂在關節歸零時都沿著 -y，手肘繞 x 軸、負的角度是往前彎（從模型量的）
const ARM = { L: { bend: new THREE.Vector3(0, 0, 1) }, R: { bend: new THREE.Vector3(0, 0, 1) } };
const _A = new THREE.Vector3(), _B = new THREE.Vector3(), _K = new THREE.Vector3(), _C0 = new THREE.Vector3(), _C1 = new THREE.Vector3(), _Z = new THREE.Vector3(0, 0, 1);
const _m0 = new THREE.Matrix4(), _m1 = new THREE.Matrix4();
function setArm(k, a, b) {
  const sh = mech.J['sh' + k], el = mech.J['el' + k], st = ARM[k];
  const u0 = st.u0 || (st.u0 = el.position.clone().normalize());
  _A.set(a[0], a[1], a[2]).normalize(); _B.set(b[0], b[1], b[2]).normalize();
  const theta = Math.min(_A.angleTo(_B), rad(150));
  // 手肘往哪邊彎：前臂扣掉跟上臂同方向的部分。手打直時沿用上一次的方向，避免突然翻轉
  _K.copy(_B).addScaledVector(_A, -_B.dot(_A));
  if (_K.lengthSq() < 0.03) {
    _K.copy(st.bend).addScaledVector(_A, -st.bend.dot(_A));
    if (_K.lengthSq() < 0.02) { _K.set(0, 0, 1).addScaledVector(_A, -_A.z); if (_K.lengthSq() < 0.02) _K.set(0, 1, 0).addScaledVector(_A, -_A.y); }
  }
  _K.normalize(); st.bend.copy(_K);
  _C0.crossVectors(u0, _Z); _C1.crossVectors(_A, _K);
  _m0.makeBasis(u0, _Z, _C0).transpose(); _m1.makeBasis(_A, _K, _C1).multiply(_m0);
  sh.quaternion.setFromRotationMatrix(_m1);
  el.rotation.set(-theta, 0, 0);
}
// 會動的手指：原本模型的手指是固定的（右手還是握槍的樣子），所以藏起來，換成每一節都有關節的手指
let FG = null;
function buildHands() {
  let mat = null, dark = null;
  mech.root.traverse(o => { if (!o.isMesh) return; if (/__(finger|thumb)[LR]/.test(o.name)) { mat = o.material; o.visible = false; } if (/__wristL/.test(o.name)) dark = o.material; });
  mech.root.traverse(o => { if (o.isMesh && /__palm[LR]/.test(o.name)) o.material = mat; }); // 手掌換成跟手指一樣的淺色，手勢才看得清楚
  if (!FG) { const seg = (w, L) => { const g = new RoundedBoxGeometry(w, L, w, 2, w * 0.3); g.translate(0, -L / 2, 0); return g; }; FG = { f: FINGERS.map(F => F.L.map((L, k) => seg(0.0235 - k * 0.002, L * 0.96))), t: THUMB.L.map((L, k) => seg(0.026 - k * 0.002, L * 0.96)), j: new THREE.SphereGeometry(0.0125, 12, 8) }; }
  mech.fingers = {};
  for (const k of ['L', 'R']) {
    const root = new THREE.Group(), out = { f: [], t: [] }; mech.J['hand' + k].add(root); mech.J['hand' + k].scale.setScalar(1.35); if (k === 'R') root.scale.x = -1; // 手放大一點，站遠也看得出手勢；右手是左手的鏡像
    const link = (parent, geo, y) => { const g = new THREE.Group(); g.position.y = y; const m = new THREE.Mesh(geo, mat), j = new THREE.Mesh(FG.j, dark); m.castShadow = true; g.add(m, j); parent.add(g); return g; };
    FINGERS.forEach((F, i) => { const base = new THREE.Group(); base.position.set(...F.p); root.add(base); let p = base; const js = F.L.map((L, n) => (p = link(p, FG.f[i][n], n ? -F.L[n - 1] : 0))); out.f.push({ base, js }); });
    const t1 = link(root, FG.t[0], 0); t1.position.set(...THUMB.p); const t2 = link(root, FG.t[1], 0); out.t.push(t1, t2);
    mech.fingers[k] = out;
  }
}
const _dn = new THREE.Vector3(0, -1, 0), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q0 = new THREE.Quaternion(), LOOSE_C = [0.15, 0.2, 0.25, 0.3, 0.35];
function setHand(k, h, b) {
  const fg = mech.fingers[k], c = h ? h.c : LOOSE_C, s = h ? h.s : 0.1, w = h ? (h.w ?? 1) : 0, J = mech.J;
  fg.f.forEach((f, i) => { const A = fingerAngles(c[i + 1], i, s); f.base.rotation.x = -A.side; f.js.forEach((j, n) => { j.rotation.z = A.bend[n]; }); });
  const [d1, d2] = thumbDirs(c[0]); fg.t[0].quaternion.setFromUnitVectors(_dn, _A.set(...d1)); fg.t[1].quaternion.setFromUnitVectors(_dn, _B.set(...d2));
  fg.t[1].position.copy(fg.t[0].position).addScaledVector(_A.set(...d1), THUMB.L[0]);
  if (w <= 0) { J['hand' + k].quaternion.identity(); return; }
  // 手掌方向：手腕的 -y 對到手的方向、手心（左手 +x、右手 -x）對到手心朝向
  const W = aim(h, b), sx = k === 'L' ? 1 : -1; _A.set(...W.a).normalize(); _K.set(...W.n).addScaledVector(_A, -_A.dot(_K)).normalize();
  _C0.copy(_K).multiplyScalar(sx); _C1.copy(_A).negate(); _B.crossVectors(_C0, _C1);
  _q.setFromRotationMatrix(_m0.makeBasis(_C0, _C1, _B));
  _q2.copy(J['sh' + k].quaternion).multiply(J['el' + k].quaternion).invert();
  J['hand' + k].quaternion.copy(_q0.identity()).slerp(_q2.multiply(_q), w);
}
function applyPose(p, legs, g = RELAX) {
  const J = mech.J;
  p = fixBody(p);
  setArm('L', p.la, p.lb); setArm('R', p.ra, p.rb);
  setHand('L', g.l, p.lb); setHand('R', g.r, p.rb);
  J.torso.rotation.set(0.03, 0, rad(p.lean)); J.head.rotation.z = rad(p.head);
  setLegs(legs || footwork('still', 0));
}
// 腿：先決定骨盆和兩隻腳掌要在哪裡，再反算髖、膝、踝的角度。站著的腳掌位置不動，所以不會滑、不會離地
const TOE = 0.26, HEEL = 0.16, SOLE = 0.13; // 腳踝到腳尖、腳跟、腳底的距離（從模型量的）
const _hq = new THREE.Quaternion(), _kq = new THREE.Quaternion(), _fq = new THREE.Quaternion(), _e = new THREE.Euler();
function setLegs(o) {
  const J = mech.J, full = LEG.L1 + LEG.L2 - 0.004, T = {}; let dip = o.dip;
  for (const [k, sx] of [['L', -1], ['R', 1]]) {
    const f = o[k], p = rad(f.p), tip = p > 0 ? TOE : HEEL; // 腳尖或腳跟往下壓時，腳踝要跟著抬高，才不會插進地板
    const y = f.y + (p ? tip * Math.abs(Math.sin(p)) + SOLE * (Math.cos(p) - 1) : 0), dx = f.x - o.px, dz = f.z - o.pz;
    T[k] = { f, y, dx, dz, sx }; dip = Math.max(dip, LEG.H - y - Math.sqrt(Math.max(0.1, full * full - dx * dx - dz * dz))); // 腳跨太遠就蹲低一點，不讓腳被拉離地面
  }
  for (const k of ['L', 'R']) {
    const { f, y, dx, dz } = T[k], h = LEG.H - dip - y, D = Math.hypot(h, dx, dz), [a, b] = legAngles(D);
    const th = Math.asin(Math.max(-1, Math.min(1, -dz / D))), ph = Math.atan2(dx, h);
    _hq.setFromEuler(_e.set(th - a, 0, ph, 'ZYX')); _kq.setFromEuler(_e.set(a + b, 0, 0, 'XYZ'));
    J['hip' + k].quaternion.copy(_hq); J['knee' + k].quaternion.copy(_kq);
    _fq.setFromEuler(_e.set(rad(f.p), rad(f.w), 0, 'YXZ')); J['ankle' + k].quaternion.copy(_hq.multiply(_kq).invert().multiply(_fq));
  }
  J.pelvis.position.x = o.px; J.pelvis.position.z = o.pz; J.pelvis.position.y -= dip;
}
const feetAt = (dance, tick) => { let f = 'bounce'; for (const c of dance.feet || []) { if (c.t <= tick) f = c.f; else break; } return f; };

/* ---------------- 小人圖 ---------------- */
function drawFigure(cv, p, color) {
  const g = cv.getContext('2d'), W = cv.width, H = cv.height, u = W / 100;
  g.clearRect(0, 0, W, H); if (!p) { g.strokeStyle = '#2a3646'; g.setLineDash([4 * u, 4 * u]); g.lineWidth = 1.5 * u; g.strokeRect(22 * u, 14 * u, 56 * u, 72 * u); g.setLineDash([]); return; }
  g.save(); g.translate(50 * u, 78 * u); g.rotate(-rad(p.lean)); g.lineCap = 'round'; g.lineJoin = 'round';
  g.strokeStyle = '#8a9bb0'; g.lineWidth = 5 * u; g.beginPath(); g.moveTo(-9 * u, 0); g.lineTo(-13 * u, -34 * u); g.lineTo(13 * u, -34 * u); g.lineTo(9 * u, 0); g.closePath(); g.stroke();
  g.save(); g.translate(0, -34 * u); g.rotate(-rad(p.head)); g.beginPath(); g.arc(0, -11 * u, 7 * u, 0, 7); g.stroke(); g.restore();
  p = normPose(p); const L = 19 * u;
  for (const [sx, a, b] of [[-1, p.la, p.lb], [1, p.ra, p.rb]]) {
    const x0 = sx * 13 * u, y0 = -34 * u, x1 = x0 + a[0] * L, y1 = y0 - a[1] * L, x2 = x1 + b[0] * L, y2 = y1 - b[1] * L;
    const z = (a[2] + b[2]) / 2;
    g.globalAlpha = z < -0.3 ? 0.45 : 1; g.strokeStyle = color;
    g.lineWidth = 6 * u * (1 + Math.max(0, a[2]) * 0.4); g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
    g.lineWidth = 6 * u * (1 + Math.max(0, b[2]) * 0.5); g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
    g.globalAlpha = 1; g.fillStyle = color; g.beginPath(); g.arc(x2, y2, 4 * u * (1 + Math.max(0, b[2]) * 0.8), 0, 7); g.fill(); // 手往前伸，拳頭畫大一點
  }
  g.restore();
}
// 手勢小圖：畫出兩隻手的手指骨架
function drawGest(cv, g, color) {
  const x = cv.getContext('2d'), W = cv.width, H = cv.height, u = W / 100; x.clearRect(0, 0, W, H); if (!g) return drawFigure(cv, null);
  x.lineCap = x.lineJoin = 'round';
  for (const k of ['l', 'r']) {
    const h = g[k], cx = (k === 'l' ? 26 : 74) * u, cy = 74 * u, z = 215 * u; if (!h) continue;
    const P = handPoints(h, k), T = p => [cx + p[0] * z, cy - p[1] * z], line = pts => { x.beginPath(); pts.forEach((p, i) => x[i ? 'lineTo' : 'moveTo'](...T(p))); x.stroke(); };
    const back = h.n[2] < 0; const palm = () => { x.fillStyle = back ? '#5d6b7d' : '#8a9bb0'; x.beginPath(); P.palm.forEach((p, i) => x[i ? 'lineTo' : 'moveTo'](...T(p))); x.closePath(); x.fill(); };
    const fingers = () => P.fingers.forEach((pts, i) => { x.strokeStyle = '#07090d'; x.lineWidth = 7.5 * u; line(pts); x.strokeStyle = color; x.globalAlpha = h.c[i] > 0.5 ? 0.6 : 1; x.lineWidth = 5 * u; line(pts); x.globalAlpha = 1; });
    if (back) { fingers(); palm(); } else { palm(); fingers(); }
  }
}
const hint = (t, warn) => { $('hint').textContent = t; $('hint').classList.toggle('warn', !!warn); };

/* ---------------- 舞步格 ---------------- */
const bpmMs = () => 60000 / song().bpm;
const KIND = { body: { name: '舞步', list: () => S.slots, draw: drawFigure }, hand: { name: '手勢', list: () => S.gslots, draw: drawGest } };
$('slots').innerHTML = COLORS.map((c, i) => `<div class="slot" style="--c:${c}"><b></b><i class="len"></i><button class="fig" data-peek="${i}"><canvas width="160" height="160"></canvas></button><button class="btn" data-rec="${i}" disabled>記住</button></div>`).join('');
const slotEls = [...document.querySelectorAll('.slot')], slotCv = slotEls.map(s => s.querySelector('canvas'));
S.panel = 'body'; // 右邊現在顯示舞步還是手勢
const ready = kind => S.camReady && (kind === 'body' ? S.calibrated : !!S.handCal);
function renderSlots() {
  const cap = U().slots, K = KIND[S.panel], list = K.list();
  slotEls.forEach((el, i) => {
    const locked = i >= cap, btn = el.querySelector('[data-rec]');
    el.classList.toggle('locked', locked); el.querySelector('b').textContent = `${K.name} ${i + 1}`; el.querySelector('.fig').setAttribute('aria-label', `看${K.name} ${i + 1}`);
    const it = locked ? null : list[i]; K.draw(slotCv[i], it && first(it), COLORS[i]); el.querySelector('.len').textContent = it && it.clip ? `${it.clip} 拍` : '';
    btn.textContent = locked ? `第 ${slotUnlockLevel(i)} 關解鎖` : list[i] ? '重新記' : '記住';
    btn.disabled = locked || !ready(S.panel);
  });
  for (const k of ['body', 'hand']) $('pn_' + k).setAttribute('aria-selected', S.panel === k);
  ED.editor.steps = S.slots.slice(0, cap).filter(Boolean).length;
}
// 錄的動作，小圖會一直動
let figT = 0;
function animateFigs(now) {
  if (S.tab !== 'teach' || S.playing || now - figT < 80) return; figT = now; const list = KIND[S.panel].list(), cap = U().slots;
  list.forEach((it, i) => { if (it && it.clip && i < cap) KIND[S.panel].draw(slotCv[i], sample(S.panel, it, (now / bpmMs()) % (it.clip + 0.5)), COLORS[i]); });
}
// 記住的方式：定格、錄 2 拍、錄 4 拍
S.recLen = 0;
function renderLen() { for (const n of [0, 2, 4]) $('len_' + n).setAttribute('aria-selected', S.recLen === n); }
for (const n of [0, 2, 4]) $('len_' + n).onclick = () => { if (rec) return; S.recLen = n; renderLen(); hint(n ? `按「記住」後，聽四下預備拍，再跟著拍子做 ${n} 拍的動作。` : '按「記住」後有 3 秒可以擺好。'); };
renderLen();
function setPanel(k) { S.panel = k; S.peek = null; renderSlots(); }
$('pn_body').onclick = () => setPanel('body'); $('pn_hand').onclick = () => setPanel('hand');
function saveSlot(kind, i, v) {
  const K = KIND[kind], list = K.list(), dist = (a, b) => itemDistance(kind, a, b); list[i] = v;
  const twin = list.findIndex((p, j) => p && j !== i && j < U().slots && dist(p, v) < RULES.DISTINCT);
  hint(twin >= 0 ? `${K.name} ${i + 1} 和${K.name} ${twin + 1} 太像了，換一個差多一點的分數會更高。` : `記住${K.name} ${i + 1} 了。`, twin >= 0);
  store.set(kind === 'body' ? 'dance.slots.v1' : 'dance.gests.v1', list); renderSlots(); recompile();
}
const setSlot = (i, pose) => saveSlot('body', i, clampPose(pose));
$('slots').addEventListener('click', e => {
  const p = e.target.closest('[data-peek]'); if (!p) return;
  const i = +p.dataset.peek, v = KIND[S.panel].list()[i]; if (!v || i >= U().slots || S.playing) return;
  const now = performance.now(), long = clipBeats(v) * bpmMs() + 500;
  S.peek = S.panel === 'body' ? { pose: v, from: now, until: now + Math.max(1500, long) } : { gest: v, from: now, until: now + Math.max(2200, long) };
});

/* ---------------- 歌曲與關卡 ---------------- */
function renderSongs() {
  const sel = $('songSel');
  sel.innerHTML = SONGS.map(s => `<option value="${s.id}"${songOpen(s.id) ? '' : ' disabled'}>${s.name}　${s.beats} 拍${songOpen(s.id) ? '' : '　第 5 關解鎖'}</option>`).join('');
  if (!songOpen(S.song)) S.song = 'practice';
  sel.value = S.song; ED.editor.song = song();
}
$('songSel').onchange = e => { S.song = e.target.value; store.set('dance.song.v1', S.song); ED.editor.song = song(); $('timeline').innerHTML = ''; recompile(); };
function renderLevel(why, good) {
  const L = LEVELS[passed];
  $('lvName').textContent = L ? `第 ${L.n} 關　${L.name}` : '五關全部完成';
  $('lvGoal').textContent = L ? L.goal : '所有舞步、腳步、特效和歌曲都可以用了。';
  $('lvDots').innerHTML = LEVELS.map((_, i) => `<i class="${i < passed ? 'on' : ''}"></i>`).join('');
  $('lvWhy').textContent = why || ''; $('lvWhy').classList.toggle('good', !!good);
}

/* ---------------- 編譯與時間軸 ---------------- */
const currentProject = () => S.edReady ? ED.projectJSON() : S.project;
const slotsForCompile = () => S.slots.map((p, i) => i < U().slots ? p : null);
function compileNow() { const u = U(); S.compiled = runProject(currentProject(), slotsForCompile(), song(), { feet: u.feet, fx: u.fx, cap: u.slots }, S.gslots.map((g, i) => i < u.slots ? g : null)); syncLook(); return S.compiled; }
const cueCount = c => c.dance.cues.length + (c.dance.hcues || []).length;
let compT = 0;
function recompile() { clearTimeout(compT); compT = setTimeout(() => { if (S.playing) return; compileNow(); S.result = null; renderTimeline(); renderMsg(); $('score').classList.remove('on'); $('legend').classList.remove('on'); }, 250); }
function renderMsg(extra) {
  const c = S.compiled, lines = [];
  if (c && c.error) lines.push(c.error); else if (c) { lines.push(...c.warns); if (!cueCount(c)) lines.push('程式裡還沒有排到任何舞步。'); }
  if (extra) lines.unshift(extra);
  $('msg').innerHTML = ''; lines.slice(0, 4).forEach(t => { const d = document.createElement('div'); d.textContent = t; $('msg').append(d); });
}
function renderTimeline() {
  const n = song().beats, c = S.compiled, tl = $('timeline');
  if (tl.children.length !== n) tl.innerHTML = Array.from({ length: n }, (_, b) => `<div class="tc" title="第 ${b + 1} 拍"></div>`).join('');
  const cells = [...tl.children]; cells.forEach(el => { el.className = 'tc'; el.textContent = ''; delete el.dataset.m; });
  if (!c || !c.dance) return;
  const rank = { ok: 1, late: 2, miss: 3 }, row = (cues, marks, slotOf, cls0, items) => (cues || []).forEach((cue, i) => {
    const b = Math.floor(cue.t / RULES.TPB), el = cells[b]; if (!el) return;
    const slot = slotOf[cue.p];
    if (el.children.length < 4) { const s = document.createElement('span'); s.textContent = slot + 1; s.className = cls0; s.style.setProperty('--c', COLORS[slot]); el.append(s); }
    const len = clipBeats(items[cue.p]); for (let j = 1; j < len; j++) { const e2 = cells[b + j]; if (!e2 || (cues[i + 1] && Math.floor(cues[i + 1].t / RULES.TPB) <= b + j)) break; const s = document.createElement('span'); s.className = 'run'; s.style.setProperty('--c', COLORS[slot]); e2.append(s); }
    if (marks && marks[i]) { const m = marks[i], cls = m.s >= 1 ? 'ok' : m.s > 0 ? 'late' : 'miss'; if (rank[cls] > (+el.dataset.m || 0)) { el.dataset.m = rank[cls]; el.classList.remove('ok', 'late', 'miss'); el.classList.add(cls); } }
  });
  row(c.dance.cues, S.result && S.result.detail.moves, c.slotOf, '', c.dance.poses); row(c.dance.hcues, S.result && S.result.detail.hmoves, c.gslotOf, 'g', c.dance.gests);
}

/* ---------------- 音樂 ---------------- */
let actx = null, noiseBuf = null, out = null;
function audio() {
  if (!actx) { actx = new (window.AudioContext || window.webkitAudioContext)(); noiseBuf = actx.createBuffer(1, actx.sampleRate, actx.sampleRate); const d = noiseBuf.getChannelData(0); let s = 1; for (let i = 0; i < d.length; i++) { s = (s * 16807) % 2147483647; d[i] = s / 1073741823.5 - 1; } }
  if (actx.state === 'suspended') actx.resume(); return actx;
}

/* ---------------- 試跳與評分 ---------------- */
let bannerT = 0;
function banner(html, ms = 2600) { $('banner').innerHTML = html; $('banner').classList.add('on'); clearTimeout(bannerT); bannerT = setTimeout(() => $('banner').classList.remove('on'), ms); }
function play() {
  if (S.playing) return;
  const c = compileNow(); S.result = null; renderTimeline(); $('score').classList.remove('on'); $('legend').classList.remove('on');
  renderMsg(); if (c.error || !cueCount(c)) return;
  const result = scoreDance(c.dance), ctx = audio(), sg = song(), spb = 60 / sg.bpm;
  out = ctx.createGain(); out.gain.value = 0.75; out.connect(ctx.destination);
  const t0 = ctx.currentTime + 0.15 + COUNT_IN * spb; scheduleSong(ctx, out, noiseBuf, t0, sg, COUNT_IN);
  const wall0 = performance.now() / 1000 + (t0 - ctx.currentTime);
  S.playing = { result, compiled: c, dance: c.dance, fxNext: 0, clock: () => ctx.state === 'running' ? ctx.currentTime - t0 : performance.now() / 1000 - wall0 };
  $('play').disabled = true; $('stop').disabled = false; $('songSel').disabled = true; $('banner').classList.remove('on');
}
function endPlay(done) {
  const P = S.playing, r = P.result; S.playing = null;
  if (out) { out.gain.cancelScheduledValues(actx.currentTime); out.gain.setValueAtTime(out.gain.value, actx.currentTime); out.gain.linearRampToValueAtTime(0, actx.currentTime + (done ? 0.6 : 0.05)); const o = out; setTimeout(() => o.disconnect(), 900); }
  [...$('timeline').children].forEach(c => c.classList.remove('now')); beatLamps.forEach(l => l.classList.remove('on'));
  $('play').disabled = false; $('stop').disabled = true; $('songSel').disabled = false;
  if (!done) return;
  S.result = r; renderTimeline(); $('legend').classList.add('on');
  const d = r.detail, dm = d.moves.concat(d.hmoves), n = dm.length, onTime = dm.filter(m => m.s >= 1).length, nb = d.bars.length;
  const offGrid = dm.filter(m => m.offMs > 40).length, lateN = dm.filter(m => m.lateMs > 40).length;
  const why = {
    beat: onTime === n ? (d.cover < 1 ? '都準時，但舞步太少，至少排滿一半的拍子。' : '每個舞步都準時到位。')
      : `${n} 個舞步有 ${onTime} 個準時。` + (lateN ? (P.result.sim.moves.concat(P.result.sim.hmoves).some(m => m.beats) ? '錄的動作要等它跳完，再接下一個。' : '差很遠的舞步來不及換，隔久一點再換。') : '') + (offGrid ? '有些舞步沒有對在拍點或半拍上。' : ''),
    rich: `用了 ${d.distinct} 種舞步和手勢，目標 ${d.target} 種。${d.tracks >= 2 ? '有配合不同的動作，加分。' : ''}${d.distinct > 1 && d.spread < 0.7 ? '舞步之間再差多一點。' : ''}`,
    struct: d.kinds === 1 ? '每個小節都一樣，加一點變化。' : d.kinds === nb ? '每個小節都不一樣，讓其中一段重複出現。' : d.still > RULES.STILL_OK ? '有重複也有變化，但太多小節沒有動。' : '有重複，也有變化。',
    done: P.dance.timeout ? '程式停不下來。' : d.missed ? `有 ${d.missed} 個舞步沒跳到。` : r.done >= 10 ? '從頭跳到尾。' : '有些小節沒有舞步，或是最後沒有收尾。',
  };
  const box = (k, name, max) => `<div class="sc"><span>${name}</span><b>${r[k]}<small> / ${max}</small></b><p>${why[k]}</p></div>`;
  $('score').innerHTML = `<div class="sc total"><span>系統分數</span><b>${r.auto}<small> / ${r.max}</small></b></div>` + box('beat', '節拍準度', 20) + box('rich', '舞步豐富度', 15) + box('struct', '編排結構', 15) + box('done', '穩定完成', 10);
  $('score').classList.add('on');
  let extra = '';
  if (passed < 5) {
    const L = LEVELS[passed], res = checkLevel(L.n, { compiled: P.compiled, result: r, songId: P.dance.song || S.song });
    if (res.ok) { passed++; if (!ALL) store.set('dance.level.v1', passed); renderSlots(); renderSongs(); renderLevel(`過關！${L.reward}。`, true); extra = `<small>第 ${L.n} 關過關</small>`; fireFx('confetti'); }
    else renderLevel(res.why, false);
  }
  banner(`${r.auto} 分${extra}`, 3200);
}
$('play').onclick = play;
$('stop').onclick = () => S.playing && endPlay(false);
$('big').onclick = () => { S.big = !S.big; document.body.classList.toggle('big', S.big); $('big').textContent = S.big ? '回到編輯' : '大舞台'; setTimeout(resize, 30); };
addEventListener('keydown', e => { if (e.key === 'Escape' && S.big) $('big').click(); });

/* ---------------- 分頁與編輯器 ---------------- */
let saveT = 0;
async function openEditor() {
  if (S.edReady || openEditor.busy) return; openEditor.busy = true;
  try {
    await ED.mount($('edSlot'));
    try { await ED.loadProject(S.project); } catch (e) { console.warn(e); await ED.loadProject(starterProject()); renderMsg('上次的程式讀不出來，先換成範例程式。'); }
    S.edReady = true; $('edWait').remove();
    ED.editor.onChange = () => { recompile(); clearTimeout(saveT); saveT = setTimeout(() => { S.project = JSON.parse(ED.projectJSON()); store.set('dance.project.v1', S.project); }, 1200); };
    recompile();
  } catch (e) { console.warn(e); $('edWait').textContent = '編輯器沒有載入成功，請重新整理網頁。'; }
  openEditor.busy = false;
}
function setTab(tab) {
  S.tab = tab; $('teach').hidden = tab !== 'teach'; $('code').hidden = tab !== 'code';
  $('tabTeach').setAttribute('aria-selected', tab === 'teach'); $('tabCode').setAttribute('aria-selected', tab === 'code');
  if (tab === 'code') { openEditor(); setTimeout(() => window.dispatchEvent(new Event('resize')), 50); }
}
$('tabTeach').onclick = () => setTab('teach'); $('tabCode').onclick = () => setTab('code');
addEventListener('pagehide', () => { if (S.edReady) store.set('dance.project.v1', JSON.parse(ED.projectJSON())); });

/* ---------------- 鏡頭與姿勢辨識（影像只在這台電腦裡處理，不會上傳） ---------------- */
const MP_LOCAL = '/vendor/mediapipe', MP_CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const MODEL_CDN = { pose: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task', hand: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task' };
let landmarker = null, hander = null; const video = $('video'), overlay = $('overlay'), recent = [], recentG = [];
// 鏡頭畫面先轉正再拿去辨識（實物投影機那種從上面照的鏡頭，畫面常常是倒的）
const feed = document.createElement('canvas'), feedG = feed.getContext('2d', { willReadFrequently: false });
function drawFeed() {
  const r = S.cam.rot, vw = video.videoWidth, vh = video.videoHeight, k = Math.min(1, 720 / Math.max(vw, vh)), w = Math.round(vw * k), h = Math.round(vh * k), W = r % 180 ? h : w, H = r % 180 ? w : h;
  if (feed.width !== W || feed.height !== H) { feed.width = overlay.width = W; feed.height = overlay.height = H; }
  feedG.setTransform(1, 0, 0, 1, 0, 0); feedG.translate(W / 2, H / 2); feedG.rotate(rad(r)); feedG.drawImage(video, -w / 2, -h / 2, w, h);
}
async function openStream() {
  if (video.srcObject) video.srcObject.getTracks().forEach(t => t.stop());
  const size = { width: { ideal: 640 }, height: { ideal: 480 } }, get = v => navigator.mediaDevices.getUserMedia({ video: v, audio: false });
  let stream; try { stream = await get(S.cam.id ? { ...size, deviceId: { exact: S.cam.id } } : { ...size, facingMode: 'user' }); }
  catch (e) { if (!S.cam.id || e.name === 'NotAllowedError') throw e; S.cam.id = ''; stream = await get(size); } // 上次用的鏡頭拔掉了：改用預設的
  video.srcObject = stream; await video.play();
  const list = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput'), now = stream.getVideoTracks()[0].getSettings().deviceId, sel = $('camSel');
  sel.innerHTML = ''; list.forEach((d, i) => { const o = document.createElement('option'); o.value = d.deviceId; o.textContent = d.label || `鏡頭 ${i + 1}`; sel.append(o); }); sel.value = now; sel.hidden = list.length < 2;
}
const saveCam = () => { store.set('dance.cam.v1', S.cam); overlay.classList.toggle('mirror', S.cam.mirror); };
overlay.classList.toggle('mirror', S.cam.mirror);
$('camSel').onchange = async e => { S.cam.id = e.target.value; saveCam(); try { await openStream(); recalibrate(); } catch (x) { console.warn(x); hint('這個鏡頭打不開，換另一個試試。', true); } };
$('camRot').onclick = () => { S.cam.rot = (S.cam.rot + 90) % 360; saveCam(); };
$('camFlip').onclick = () => { S.cam.mirror = !S.cam.mirror; saveCam(); };
async function startCamera() {
  const msg = $('camMsg'); msg.innerHTML = '<p>正在打開鏡頭</p>';
  try {
    await openStream();
    msg.innerHTML = '<p>正在準備姿勢辨識</p>';
    // 先用放在自己網站裡的檔案；沒有（本機開發時）才用外部網址
    const has = f => fetch(`${MP_LOCAL}/${f}`, { method: 'HEAD' }).then(r => r.ok && !(r.headers.get('content-type') || '').includes('html')).catch(() => false);
    const local = await has('hand_landmarker.task') && await has('pose_landmarker_lite.task');
    const base = local ? MP_LOCAL : MP_CDN, model = k => local ? `${MP_LOCAL}/${k === 'pose' ? 'pose_landmarker_lite' : 'hand_landmarker'}.task` : MODEL_CDN[k];
    const { PoseLandmarker, HandLandmarker, FilesetResolver } = await import(/* @vite-ignore */ base + '/vision_bundle.mjs');
    const files = await FilesetResolver.forVisionTasks(base + '/wasm');
    // 顯示卡（GPU）通常快很多，但舊電腦可能反過來：先試跑兩次，超過 0.12 秒就改試 CPU，留下比較快的
    // 試跑的時間戳記要很小：MediaPipe 規定時間只能往前，比正式畫面還新的話，辨識器會壞掉
    const make = async (T, k, more) => {
      const go = delegate => T.createFromOptions(files, { baseOptions: { modelAssetPath: model(k), delegate }, runningMode: 'VIDEO', ...more });
      const time = d => { let ms = 0; for (let i = 0; i < 2; i++) { const t = performance.now(); d.detectForVideo(feed, i + 1); ms = performance.now() - t; } return ms; };
      drawFeed(); let g; try { g = await go('GPU'); } catch { return go('CPU'); }
      const tg = time(g); if (tg < 120) return g;
      const c = await go('CPU'), tc = time(c); (S.speed ||= {})[k] = [Math.round(tg), Math.round(tc)];
      if (tc < tg) { g.close(); return c; } c.close(); return g;
    };
    if (!landmarker) landmarker = await make(PoseLandmarker, 'pose', { numPoses: 1 });
    if (!hander) hander = await make(HandLandmarker, 'hand', { numHands: 2 });
    S.mpSource = local ? 'local' : 'cdn'; S.camReady = true;
    msg.style.display = 'none'; $('camBar').hidden = false; recalibrate();
  } catch (e) {
    console.warn(e);
    msg.innerHTML = `<p>${e && e.name === 'NotAllowedError' ? '鏡頭沒有打開。請在網址列旁邊允許使用鏡頭，再按一次。' : '鏡頭或姿勢辨識沒有啟動成功。'}</p><button class="btn hot" id="camOn">再試一次</button><button class="btn ghost" id="demo">用示範舞步</button>`;
    bindCamButtons();
  }
}
function useDemo() {
  DEMO.forEach((p, i) => { S.slots[i] = normItem('body', p); }); store.set('dance.slots.v1', S.slots);
  DEMO_G.forEach((g, i) => { S.gslots[i] = g; }); store.set('dance.gests.v1', S.gslots);
  $('camMsg').innerHTML = '<p>已放入示範舞步。</p><button class="btn ghost" id="camOn">改用鏡頭</button>'; bindCamButtons();
  renderSlots(); recompile(); hint('到「編舞」用積木把舞步排進拍子。');
}
$('calibSkip').onclick = () => nextCalib();
$('recalib').onclick = () => { if (S.mode === 'hand') S.handCal = null; else S.calibrated = false; startCalib(); };
function bindCamButtons() { const a = $('camOn'), b = $('demo'); if (a) a.onclick = startCamera; if (b) b.onclick = useDemo; }
bindCamButtons();

/* ---------------- 定位：確定機甲的手臂真的跟學生一致，才開始記舞步 ---------------- */
const X = [1, 0, 0], NX = [-1, 0, 0], UP = [0, 1, 0], DN = [0, -1, 0], FW = [0, 0, 1];
const CAL = [
  { title: '站好', text: '站到鏡頭前，讓畫面看得到你的肩膀和兩隻手。', fig: { la: [-0.15, -0.99, 0], lb: [-0.15, -0.99, 0], ra: [0.15, -0.99, 0], rb: [0.15, -0.99, 0] },
    test: (p, ok) => ok.body && ok.l && ok.r },
  { title: '雙手平舉', text: '兩隻手往旁邊伸直，像一個 T 字。', fig: { la: NX, lb: NX, ra: X, rb: X }, bias: true,
    test: (p, ok) => ok.l && ok.r && p.la[0] < -0.75 && p.ra[0] > 0.75 && p.lb[0] < -0.7 && p.rb[0] > 0.7 && Math.abs(p.la[1]) < 0.45 && Math.abs(p.ra[1]) < 0.45 },
  { title: '雙手往前伸', text: '兩隻手往前伸直，指著鏡頭。', fig: { la: [-0.15, 0, 0.99], lb: [-0.1, 0, 1], ra: [0.15, 0, 0.99], rb: [0.1, 0, 1] },
    test: (p, ok) => ok.l && ok.r && p.la[2] > 0.55 && p.ra[2] > 0.55 && Math.abs(p.la[1]) < 0.6 && Math.abs(p.ra[1]) < 0.6 },
  { title: '只舉右手', text: '把右手舉高，左手放下。', fig: { la: [-0.15, -0.99, 0], lb: [-0.15, -0.99, 0], ra: [0.2, 0.98, 0], rb: [0.15, 0.99, 0] },
    test: (p, ok) => ok.l && ok.r && p.ra[1] > 0.6 && p.la[1] < -0.3 },
];
// 手部特寫的定位：量這位學生的手張開和握緊時，手指彎多少
const avg4 = h => (h.c[1] + h.c[2] + h.c[3] + h.c[4]) / 4;
const HCAL = [
  { title: '張開手', text: '把手舉到鏡頭前，五根手指張開。', gest: DEMO_G[0], key: 'open', test: hs => hs.length && hs.every(h => avg4(h) < 0.35) },
  { title: '握拳', text: '手停在原地，握緊拳頭。', gest: DEMO_G[1], key: 'fist', test: hs => hs.length && hs.every(h => avg4(h) > 0.65) },
];
const HOLD = 900, SKIP_AFTER = 10000;
const C = { kind: 'body', step: -1, since: 0, start: 0, zs: [], raw: {} };
const steps = () => C.kind === 'hand' ? HCAL : CAL;
S.calibrated = false; S.zBias = 0;
// 這台鏡頭看「前後」的偏差：T 字時手臂應該剛好在身體兩側（z = 0），量到多少就扣掉多少
const unbias = p => { if (!S.zBias) return p; const o = { ...p }; for (const k of ['la', 'lb', 'ra', 'rb']) o[k] = [p[k][0], p[k][1], p[k][2] - S.zBias]; return normPose(o); };
function recalibrate() { S.calibrated = false; S.handCal = null; startCalib(); }
// 目前模式還沒定位過就開始定位；定位過就收起來
function startCalib() {
  C.kind = S.mode; C.since = 0; C.start = performance.now(); C.zs = [];
  const need = !ready(S.mode); C.step = need ? 0 : -1; if (need && S.mode === 'body') S.zBias = 0;
  $('calib').hidden = !need; $('recalib').hidden = need; renderCalib(); renderSlots();
  hint(need ? (S.mode === 'hand' ? '先讓機甲認識你的手。' : '先定位，確定機甲的手跟你一樣。') : '按「記住」後有 3 秒可以擺好。');
}
function renderCalib(prog = 0) {
  const st = steps()[C.step]; if (!st) return;
  $('calibTitle').textContent = `定位 ${C.step + 1} / ${steps().length}　${st.title}`; $('calibText').textContent = st.text;
  const col = prog > 0 ? '#5dff8a' : '#52f6ff'; if (st.gest) drawGest($('calibFig'), st.gest, col); else drawFigure($('calibFig'), { ...st.fig, lean: 0, head: 0 }, col);
  $('calibBar').style.width = `${Math.round(prog * 100)}%`;
  $('calibSkip').hidden = performance.now() - C.start < SKIP_AFTER;
}
function nextCalib() {
  const st = steps()[C.step]; if (!st) return;
  if (st.bias && C.zs.length) { const z = C.zs.reduce((a, b) => a + b, 0) / C.zs.length; S.zBias = Math.max(-0.5, Math.min(0.5, z)); }
  if (st.key) C.raw[st.key] = C.zs.length ? [0, 1, 2, 3, 4].map(i => C.zs.reduce((s, r) => s + r[i], 0) / C.zs.length) : null;
  C.step++; C.since = 0; C.start = performance.now(); C.zs = [];
  if (C.step < steps().length) return renderCalib();
  if (C.kind === 'body') S.calibrated = true;
  else { // 量到的和預設值各佔一半，量壞了也不會差太多
    const mix = (k, i) => C.raw[k] ? (C.raw[k][i] + CURL_CAL[k][i]) / 2 : CURL_CAL[k][i]; S.handCal = { open: [0, 1, 2, 3, 4].map(i => mix('open', i)), fist: [0, 1, 2, 3, 4].map(i => mix('fist', i)) };
  }
  C.step = -1; $('calib').hidden = true; $('recalib').hidden = false; renderSlots(); hint('定位完成！按「記住」後有 3 秒可以擺好。');
}
function calibStep(now, good, sample) {
  if (good) { if (!C.since) C.since = now; if (sample) C.zs.push(...sample); } else { C.since = 0; C.zs = []; }
  const prog = C.since ? Math.min(1, (now - C.since) / HOLD) : 0;
  renderCalib(prog); if (prog >= 1) nextCalib();
}
function tickCalib(now, raw, ok) {
  if (C.kind !== 'body' || !CAL[C.step]) return;
  const st = CAL[C.step], p = raw && (st.bias ? raw : unbias(raw));
  calibStep(now, raw && ok && st.test(p, ok), st.bias && raw ? [(raw.la[2] + raw.ra[2] + raw.lb[2] + raw.rb[2]) / 4] : null);
}
function tickHandCalib(now, hands) { // hands：[{ h, raw }]
  if (C.kind !== 'hand' || !HCAL[C.step]) return;
  calibStep(now, HCAL[C.step].test(hands.map(x => x.h)), hands.map(x => x.raw));
}

/* ---------------- 模式：上半身 / 手部特寫，自動切換 ---------------- */
const MODE_NAME = { body: '上半身', hand: '手部特寫' };
let auto = { mode: 'body', since: 0 };
function setMode(m) {
  auto = { mode: m, since: 0 }; if (S.mode === m) return renderMode();
  S.mode = m; S.live = S.liveOk = S.liveG = null; recent.length = recentG.length = 0; S.panel = m; renderMode(); if (S.camReady) startCalib(); else renderSlots();
}
function renderMode() {
  $('modeTag').textContent = MODE_NAME[S.mode];
  for (const k of ['auto', 'body', 'hand']) $('md_' + k).setAttribute('aria-selected', S.modePref === k);
}
for (const k of ['auto', 'body', 'hand']) $('md_' + k).onclick = () => { if (rec) return; S.modePref = k; if (k !== 'auto') setMode(k); else renderMode(); };
renderMode();

const BONES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16]];
const HBONES = [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [5, 9, 10, 11, 12], [9, 13, 14, 15, 16], [13, 17, 18, 19, 20], [0, 17]];
let lastVideoT = -1, lastProbe = 0, bodySeen = false, upside = 0, upHint = false;
function track(now) {
  if (!hander || S.tab !== 'teach' || S.playing || video.readyState < 2 || video.currentTime === lastVideoT) return; // 只在教舞步時辨識，省電腦的力氣
  lastVideoT = video.currentTime; drawFeed(); if (rec && now >= rec.at) rec.frames++;
  const g = overlay.getContext('2d'), W = overlay.width, H = overlay.height; g.drawImage(feed, 0, 0); g.lineCap = g.lineJoin = 'round'; g.lineWidth = W / 110;
  // 兩套辨識不同時全速跑：上半身模式時，手只每 0.4 秒看一次（用來判斷要不要切換）
  let hr = null; if (S.mode === 'hand' || (S.modePref === 'auto' && now - lastProbe > 400)) { hr = hander.detectForVideo(feed, now); lastProbe = now; }
  if (hr && S.modePref === 'auto' && !rec && !(C.kind === 'body' && C.step > 0 && bodySeen)) { // 倒數和定位做到一半時不切換
    auto = nextMode(auto, now, { size: Math.max(0, ...hr.landmarks.map(l => handSize(l, W, H))), body: S.mode === 'body' && bodySeen });
    if (auto.mode !== S.mode) setMode(auto.mode);
  }
  if (S.mode === 'hand') { if (hr) trackHands(now, hr, g, W, H); return; }
  const res = landmarker.detectForVideo(feed, now), lm = res.landmarks && res.landmarks[0], wl = res.worldLandmarks && res.worldLandmarks[0];
  if (!lm) { S.liveOk = null; bodySeen = false; tickCalib(now, null, null); return; }
  const { pose: raw, ok } = fromLandmarks(lm, W / H, S.live || REST, wl); bodySeen = ok.body && (ok.l || ok.r);
  tickCalib(now, raw, ok);
  const pose = unbias(raw);
  S.live = S.live ? smoothPose(S.live, pose, 0.4) : pose; S.liveOk = ok;
  if (rec && rec.len && ok.body && (ok.l || ok.r)) rec.samples.push({ t: now, v: pose });
  recent.push({ pose, ok, t: now }); while (recent.length > 12) recent.shift();
  const okCol = l => l ? '#52f6ffee' : '#ff4d6dcc';
  for (const [a, b] of BONES) { const A = lm[a], B = lm[b]; if ((A.visibility ?? 1) < 0.5 || (B.visibility ?? 1) < 0.5) continue; g.strokeStyle = a === 11 && b === 12 ? '#ffffffcc' : okCol(a % 2 ? ok.l : ok.r); g.beginPath(); g.moveTo(A.x * W, A.y * H); g.lineTo(B.x * W, B.y * H); g.stroke(); }
}
function trackHands(now, hr, g, W, H) {
  const found = hr.landmarks.map((lm, i) => { const px = toPixels(lm, W, H), side = hr.handednesses[i][0].categoryName === 'Left' ? 'l' : 'r'; return { lm, side, x: lm[0].x, raw: rawCurls(px), px }; });
  // 兩隻手被認成同一邊：用畫面左右來分
  if (found.length === 2 && found[0].side === found[1].side) { const [a, b] = found.sort((p, q) => p.x - q.x); a.side = S.cam.mirror ? 'r' : 'l'; b.side = S.cam.mirror ? 'l' : 'r'; }
  const gest = { l: null, r: null }; found.forEach(f => { f.h = readHand(f.px, f.side, S.cam.mirror, S.handCal || CURL_CAL); gest[f.side] = f.h; });
  if (found.length && found.every(f => f.lm[9].y > f.lm[0].y + 0.04)) { if (!upside) upside = now; else if (now - upside > 1500) { upHint = true; hint('手是倒過來的，按「轉畫面」把它轉正。', true); } } else { upside = 0; if (upHint && found.length) { upHint = false; hint(C.step >= 0 ? '先讓機甲認識你的手。' : '按「記住」後有 3 秒可以擺好。'); } }
  tickHandCalib(now, found);
  S.liveG = found.length ? (S.liveG ? normGest(lerpGest(S.liveG, gest, 0.5)) : gest) : null;
  if (rec && rec.len && found.length) rec.samples.push({ t: now, v: normGest(gest) });
  if (found.length) recentG.push({ g: gest, t: now }); while (recentG.length > 12) recentG.shift();
  for (const f of found) { g.strokeStyle = '#52f6ffee'; for (const c of HBONES) { g.beginPath(); c.forEach((i, n) => g[n ? 'lineTo' : 'moveTo'](f.lm[i].x * W, f.lm[i].y * H)); g.stroke(); } }
}
let rec = null;
document.addEventListener('click', e => {
  const b = e.target.closest('[data-rec]'); if (!b || b.disabled || S.playing || rec) return;
  if (S.mode !== S.panel) setMode(S.panel); // 要記手勢就切到手部特寫，要記舞步就切回上半身
  const len = S.recLen, now = performance.now(); S.peek = null;
  rec = { i: +b.dataset.rec, kind: S.panel, len, at: now + (len ? 4 * bpmMs() + 150 : 3000), samples: [], frames: 0 }; $('count').classList.add('on');
  if (len) { const ctx = audio(), t0 = ctx.currentTime + 0.15; for (let i = 0; i < 4 + len; i++) click(ctx, t0 + i * bpmMs() / 1000, i < 4 ? 1400 : 700); return hint('聽四下預備拍，再開始動。'); } hint(`擺出${KIND[rec.kind].name} ${rec.i + 1}，停住不要動。`);
});
// 取最後 0.4 秒的畫面；電腦比較慢、張數不夠時，放寬到 2 秒內的最後 3 張
const pick = (list, now) => { const a = list.filter(r => now - r.t < 400); return a.length >= 3 ? a : list.filter(r => now - r.t < 2000).slice(-3); };
function click(ctx, t, f) { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = f; g.gain.setValueAtTime(0.25, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.08); o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 0.1); }
function endRec() { $('count').className = ''; $('recBar').style.width = '0'; rec = null; auto = { mode: S.mode, since: 0 }; }
function tickClip(now) {
  const spb = bpmMs(), t = (now - rec.at) / spb;
  if (t < 0) { $('count').textContent = Math.min(4, Math.ceil(-t)); return; }
  $('count').className = 'on rec'; $('count').textContent = '錄影中'; $('recBar').style.width = `${Math.min(100, t / rec.len * 100)}%`;
  if (t < rec.len + 0.25) return;
  const { i, kind, len, at: t0, samples, frames } = rec; endRec();
  const c = makeClip(kind, samples, t0, spb, len);
  if (!c && frames < len * 2.5) return hint('這台電腦現在跑得比較慢，關掉其他視窗再試，或改用「定格」。', true);
  if (!c) return hint(kind === 'hand' ? '中間有一段看不到手，再錄一次。' : '中間有一段看不到你，退後一點再錄一次。', true);
  if (motion(kind, c) < 18) return hint('幾乎沒有動。動作大一點，或是改用「定格」。', true);
  saveSlot(kind, i, c); S.peek = { [kind === 'hand' ? 'gest' : 'pose']: c, from: performance.now(), until: performance.now() + len * spb + 500 }; // 錄完馬上跳一次給學生看
}
function tickRecord(now) {
  if (rec && rec.len) return tickClip(now);
  if (!rec) return;
  const left = rec.at - now;
  if (left > 0) { $('count').textContent = Math.ceil(left / 1000); return; }
  $('count').classList.remove('on'); const { i, kind } = rec; rec = null; auto = { mode: S.mode, since: 0 };
  if (kind === 'hand') {
    const good = pick(recentG, now); if (good.length < 2) return hint('鏡頭要看得到整隻手，再試一次。', true);
    return saveSlot('hand', i, averageGest(good.map(r => r.g)));
  }
  const good = pick(recent.filter(r => r.ok.body && r.ok.l && r.ok.r), now);
  if (good.length < 2) return hint('鏡頭要看得到肩膀和兩隻手，退後一點再試一次。', true);
  setSlot(i, averagePose(good.map(r => r.pose)));
}

/* ---------------- 主迴圈 ---------------- */
const beatLamps = [...document.querySelectorAll('#beatLamp s')];
const clock = new THREE.Clock();
let slowMs = 16, lastFrame = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, clock.getDelta()), time = now / 1000;
  track(now); tickRecord(now); animateFigs(now);
  if (!mech) return;
  let target = S.tab === 'teach' && S.live && S.liveOk ? S.live : REST, legs = null, snap = false, pulse = 0, beatIdx = 0;
  let tg = RELAX, close = 0;
  if (S.tab === 'teach' && S.camReady && S.mode === 'hand') { target = SHOW; tg = S.liveG || RELAX; close = 1; }
  if (S.peek) { if (now >= S.peek.until) S.peek = null; else if (S.peek.gest) { target = SHOW; tg = sample('hand', S.peek.gest, (now - (S.peek.from || now)) / bpmMs()); close = 1; } else { target = sample('body', S.peek.pose, (now - (S.peek.from || now)) / bpmMs()); tg = RELAX; close = 0; } }
  if (S.playing) {
    const P = S.playing, t = P.clock(), sg = song(), spb = 60 / sg.bpm, sim = P.result.sim;
    target = poseAt(sim, t); tg = gestAt(sim, t); snap = true; close = sim.hmoves.length && !sim.moves.length ? 1 : 0; // 只有手勢的舞，鏡頭拉近看手
    const beatF = t / spb, ph = beatF - Math.floor(beatF), b = Math.floor(beatF); beatIdx = b; pulse = Math.exp(-ph * 5);
    if (beatF > -COUNT_IN) legs = footwork(feetAt(P.dance, Math.max(0, beatF) * RULES.TPB), beatF);
    const fx = P.dance.fx || []; while (P.fxNext < fx.length && fx[P.fxNext].t <= beatF * RULES.TPB) fireFx(fx[P.fxNext++].k);
    const cells = $('timeline').children; for (let i = 0; i < cells.length; i++) cells[i].classList.toggle('now', i === b);
    const lb = ((b % 4) + 4) % 4; beatLamps.forEach((l, i) => l.classList.toggle('on', i === lb && ph < 0.5));
    if (t > sim.duration + 0.6) endPlay(true);
  }
  const k = snap ? 1 : 1 - Math.exp(-dt * 12);
  S.shown = smoothPose(S.shown, target, k);
  S.shownG = k >= 1 ? tg : lerpGest(S.shownG, tg, k);
  if (S.big) close = 0; if (Math.abs(close - S.close) > 0.002) { S.close += (close - S.close) * (1 - Math.exp(-dt * 5)); placeCam(); }
  if (S.testLegs) legs = footwork(...S.testLegs); // 自動測試用
  mech.update(dt); applyPose(S.shown, legs, S.shownG);
  // 轉身：換外觀時轉一圈；拖著轉；跳舞時一律面向前方
  let yaw = view.yaw;
  if (S.playing) { view.yaw = 0; yaw = 0; S.spin = 0; }
  else if (S.spin) { const k = (now - S.spin) / 2600; if (k >= 1) S.spin = 0; else yaw = view.yaw + Math.PI * 2 * (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2); }
  else if (!view.drag && now > view.hold) { view.yaw = view.yaw % (Math.PI * 2); if (view.yaw > Math.PI) view.yaw -= Math.PI * 2; if (view.yaw < -Math.PI) view.yaw += Math.PI * 2; view.yaw *= Math.exp(-dt * 3); yaw = view.yaw; }
  mech.root.rotation.y = yaw; mech.root.position.y = 0.022; // 模型的腳底比原點低 2.2 公分，墊高才剛好踩在地板上
  // 舞台燈光跟著拍子
  const playing = !!S.playing;
  ringM.opacity = 0.25 + pulse * 0.6; ring.scale.setScalar(1 + pulse * 0.08);
  edgeM.color.setHSL(playing ? (0.6 + 0.25 * Math.sin(time * 0.7)) % 1 : 0.62, 0.7, 0.35 + pulse * 0.25);
  spots[0].intensity = 45 + pulse * 60; spots[1].intensity = 45 + pulse * 60;
  lamps.forEach(L => { L.g.rotation.set(0.5 + (playing ? 0.12 * Math.sin(time * 1.3 + L.i) : 0), 0, (playing ? 0.45 : 0.15) * Math.sin(time * (playing ? 1.1 : 0.4) + L.i * 1.2)); L.cone.material.opacity = 0.035 + (playing ? 0.05 + pulse * 0.08 : 0.01); });
  drawLED(time, pulse, beatIdx, playing);
  for (let i = live.length - 1; i >= 0; i--) if (!live[i](dt)) live.splice(i, 1);
  flash *= Math.exp(-dt * 7); $('flash').style.opacity = flash.toFixed(3); hemi.intensity = 0.5 + flash * 3;
  // 電腦比較慢時，錄影中先不畫 3D，把力氣留給辨識，錄到的動作才會順
  slowMs += ((now - lastFrame) - slowMs) * 0.15; lastFrame = now;
  if (!(rec && rec.len && slowMs > 70)) renderer.render(scene, cam);
}

(async () => {
  renderSongs(); renderLevel(); renderSlots(); compileNow(); renderTimeline(); renderMsg();
  const { default: b64 } = await import('../assets/mechglb.js');
  TPL = await loadTemplate(b64); S.lookKey = '__'; syncLook();
  $('loading').remove(); resize();
  requestAnimationFrame(frame);
})();

// 給自動測試與接手的人用
window.__dance = { S, ED, DEMO_G, setMode, setPanel, peekG: g => { S.peek = { gest: normItem('hand', g), from: performance.now(), until: Infinity }; }, applyPose, footwork, SHOW, view, THREE, C, CAL, tickCalib, startCalib, get mech() { return mech; }, buildMech: l => { S.lookKey = JSON.stringify(l); buildMech(l); }, setSlot, useDemo, play, setTab, compileNow, scoreDance, fireFx, peek: p => { S.peek = { pose: clampPose(p), until: Infinity }; }, get passed() { return passed; } };
