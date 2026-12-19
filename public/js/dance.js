// 機甲街舞大賽：學生端頁面（教舞步 → 用 Scratch 積木編舞 → 試跳 → 自動評分）
// 規格與接手說明見 docs/SPEC.md。這個檔案是唯一碰 DOM 的地方；pose.js、score.js、compile.js 都是純函式。
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { loadTemplate, makeMech } from './rig.js';
import { REST, fromLandmarks, smoothPose, poseDistance, clampPose } from './pose.js';
import { RULES, scoreDance, poseAt } from './score.js';
import { runProject } from './compile.js';
import { starterProject } from './starter.js';
import * as ED from './editor.js';

const $ = id => document.getElementById(id);
const rad = d => d * Math.PI / 180;
const SONGS = { practice: { bpm: 100, beats: 16 }, contest: { bpm: 100, beats: 32 } };
const COUNT_IN = 4, MAX_SLOTS = 8;
const COLORS = ['#52f6ff', '#ffb020', '#ff4fa3', '#5dff8a', '#c35cff', '#ffe14d', '#ff7a2e', '#7fb0ff'];
const DEMO = [
  { lu: 150, lf: 0, ru: 150, rf: 0, lean: 0, head: 0 },
  { lu: 90, lf: 90, ru: 35, rf: -95, lean: -8, head: -6 },
  { lu: 20, lf: 100, ru: 135, rf: 0, lean: 10, head: 8 },
];
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 存不了就算了：這一次還是能玩 */ } },
};
const savedSlots = store.get('dance.slots.v1', []);
const S = {
  tab: 'teach', song: store.get('dance.song.v1', 'practice'), slots: Array.from({ length: MAX_SLOTS }, (_, i) => savedSlots[i] ? clampPose(savedSlots[i]) : null),
  project: store.get('dance.project.v1', null) || starterProject(), compiled: null, result: null,
  live: null, liveOk: null, playing: null, shown: REST, peek: null, edReady: false,
};
if (!SONGS[S.song]) S.song = 'practice';
const song = () => SONGS[S.song];

/* ---------------- 3D 舞台 ---------------- */
const stage = $('stage');
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
stage.prepend(renderer.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x07090d); scene.fog = new THREE.Fog(0x07090d, 10, 26);
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.45;
const cam = new THREE.PerspectiveCamera(32, 1, 0.2, 60);
function resize() {
  const w = stage.clientWidth, h = stage.clientHeight; if (!w || !h) return;
  renderer.setSize(w, h, false); cam.aspect = w / h;
  // 機甲舉手時大約高 2.6、寬 2.4：算出剛好裝得下的距離
  const t = Math.tan(rad(cam.fov / 2)), d = Math.max(1.5 / t, 1.45 / (t * cam.aspect));
  cam.position.set(0, 1.4, d); cam.lookAt(0, 1.24, 0); cam.updateProjectionMatrix();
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
const floor = new THREE.Mesh(new THREE.CircleGeometry(5.5, 64), new THREE.MeshStandardMaterial({ map: floorTex(), roughness: 0.35, metalness: 0.5 }));
floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
const ringM = new THREE.MeshBasicMaterial({ color: 0x52f6ff, transparent: true, opacity: 0.5, toneMapped: false });
const ring = new THREE.Mesh(new THREE.RingGeometry(1.5, 1.56, 96), ringM); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.01; scene.add(ring);
const ring2 = new THREE.Mesh(new THREE.RingGeometry(5.4, 5.5, 96), new THREE.MeshBasicMaterial({ color: 0x2652c4, toneMapped: false })); ring2.rotation.x = -Math.PI / 2; ring2.position.y = 0.01; scene.add(ring2);
const key = new THREE.SpotLight(0xffffff, 90, 20, 0.5, 0.5, 1.6); key.position.set(2.5, 6.5, 5); key.target.position.set(0, 1.2, 0); key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -0.0005; scene.add(key, key.target);
const spots = [[-4, 0x52f6ff], [4, 0xff4fa3]].map(([x, c]) => { const l = new THREE.SpotLight(c, 60, 18, 0.45, 0.7, 1.5); l.position.set(x, 5, -3); l.target.position.set(0, 1.2, 0); scene.add(l, l.target); return l; });
scene.add(new THREE.HemisphereLight(0x8fb4ff, 0x10131a, 0.5));

let mech = null;
const LEG = { L1: 0.469, L2: 0.508, H: 0.96 }; // 大腿、小腿長度與髖到腳踝的高度（從模型量的）
// 腿用兩節骨頭反算：骨盆下降 dip、某一隻腳抬高 lift 時，另一隻腳的腳底還是貼在地上
function legAngles(h) { const H = Math.max(0.55, Math.min(LEG.L1 + LEG.L2 - 0.002, h)); return [Math.acos((LEG.L1 ** 2 + H * H - LEG.L2 ** 2) / (2 * LEG.L1 * H)), Math.acos((LEG.L2 ** 2 + H * H - LEG.L1 ** 2) / (2 * LEG.L2 * H))]; }
function applyPose(p, legs) {
  const J = mech.J, { dip = 0, liftL = 0, liftR = 0 } = legs || {};
  J.shL.rotation.set(-0.08, 0, -rad(p.lu)); J.elL.rotation.set(0, 0, -rad(p.lf));
  J.shR.rotation.set(-0.08, 0, rad(p.ru)); J.elR.rotation.set(0, 0, rad(p.rf));
  J.handL.rotation.set(0, 0, 0); J.handR.rotation.set(0, 0, 0);
  J.torso.rotation.set(0.03, 0, rad(p.lean)); J.head.rotation.z = rad(p.head);
  for (const [k, lift] of [['L', liftL], ['R', liftR]]) { const [a, b] = legAngles(LEG.H - dip - lift); J['hip' + k].rotation.x = -a; J['knee' + k].rotation.x = a + b; J['ankle' + k].rotation.x = -b; }
  J.pelvis.position.y -= dip;
}
// 腳步：律動（每拍屈膝）、踏步（左右腳輪流抬）、定格
function legsAt(kind, beatF) {
  const ph = beatF - Math.floor(beatF), b = Math.floor(beatF), pulse = Math.sin(Math.min(1, ph * 2.2) * Math.PI);
  if (kind === 'still') return {};
  if (kind === 'step') { const up = 0.13 * Math.sin(Math.min(1, ph * 1.6) * Math.PI); return (b % 2 + 2) % 2 ? { dip: 0.015, liftR: up } : { dip: 0.015, liftL: up }; }
  return { dip: 0.05 * pulse };
}
const feetAt = (dance, tick) => { let f = 'bounce'; for (const c of dance.feet || []) { if (c.t <= tick) f = c.f; else break; } return f; };

/* ---------------- 小人圖 ---------------- */
function drawFigure(cv, p, color) {
  const g = cv.getContext('2d'), W = cv.width, H = cv.height, u = W / 100;
  g.clearRect(0, 0, W, H); if (!p) { g.strokeStyle = '#2a3646'; g.setLineDash([4 * u, 4 * u]); g.lineWidth = 1.5 * u; g.strokeRect(22 * u, 14 * u, 56 * u, 72 * u); g.setLineDash([]); return; }
  g.save(); g.translate(50 * u, 78 * u); g.rotate(-rad(p.lean)); g.lineCap = 'round'; g.lineJoin = 'round';
  g.strokeStyle = '#8a9bb0'; g.lineWidth = 5 * u; g.beginPath(); g.moveTo(-9 * u, 0); g.lineTo(-13 * u, -34 * u); g.lineTo(13 * u, -34 * u); g.lineTo(9 * u, 0); g.closePath(); g.stroke();
  g.save(); g.translate(0, -34 * u); g.rotate(-rad(p.head)); g.beginPath(); g.arc(0, -11 * u, 7 * u, 0, 7); g.stroke(); g.restore();
  g.strokeStyle = color; g.lineWidth = 6 * u;
  for (const [sx, up, bend] of [[-1, p.lu, p.lf], [1, p.ru, p.rf]]) {
    const L = 17 * u, x0 = sx * 13 * u, y0 = -34 * u;
    const x1 = x0 + sx * Math.sin(rad(up)) * L, y1 = y0 + Math.cos(rad(up)) * L;
    const x2 = x1 + sx * Math.sin(rad(up + bend)) * L, y2 = y1 + Math.cos(rad(up + bend)) * L;
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.lineTo(x2, y2); g.stroke();
  }
  g.restore();
}
const hint = (t, warn) => { $('hint').textContent = t; $('hint').classList.toggle('warn', !!warn); };

/* ---------------- 舞步格 ---------------- */
$('slots').innerHTML = S.slots.map((_, i) => `<div class="slot" style="--c:${COLORS[i]}"><b>舞步 ${i + 1}</b><button class="fig" data-peek="${i}" aria-label="看舞步 ${i + 1}"><canvas width="160" height="160"></canvas></button><button class="btn" data-rec="${i}" disabled>記住</button></div>`).join('');
const slotCv = [...document.querySelectorAll('.slot canvas')];
function renderSlots() {
  slotCv.forEach((c, i) => drawFigure(c, S.slots[i], COLORS[i]));
  document.querySelectorAll('[data-rec]').forEach((b, i) => { b.textContent = S.slots[i] ? '重新記' : '記住'; });
  ED.editor.steps = S.slots.filter(Boolean).length;
}
function setSlot(i, pose) {
  S.slots[i] = clampPose(pose);
  const twin = S.slots.findIndex((p, j) => p && j !== i && poseDistance(p, S.slots[i]) < RULES.DISTINCT);
  hint(twin >= 0 ? `舞步 ${i + 1} 和舞步 ${twin + 1} 太像了，換一個差多一點的姿勢分數會更高。` : `記住舞步 ${i + 1} 了。`, twin >= 0);
  store.set('dance.slots.v1', S.slots); renderSlots(); recompile();
}
$('slots').addEventListener('click', e => {
  const p = e.target.closest('[data-peek]'); if (!p) return;
  const pose = S.slots[+p.dataset.peek]; if (pose && !S.playing) S.peek = { pose, until: performance.now() + 1500 };
});

/* ---------------- 編譯與時間軸 ---------------- */
function currentProject() { return S.edReady ? ED.projectJSON() : S.project; }
function compileNow() { S.compiled = runProject(currentProject(), S.slots, song()); return S.compiled; }
let compT = 0;
function recompile() { clearTimeout(compT); compT = setTimeout(() => { if (S.playing) return; compileNow(); S.result = null; renderTimeline(); renderMsg(); $('score').classList.remove('on'); $('legend').classList.remove('on'); }, 250); }
function renderMsg(extra) {
  const c = S.compiled, lines = [];
  if (c && c.error) lines.push(c.error); else if (c) { lines.push(...c.warns); if (!c.dance.cues.length) lines.push('程式裡還沒有排到任何舞步。'); }
  if (extra) lines.unshift(extra);
  $('msg').innerHTML = ''; lines.slice(0, 4).forEach(t => { const d = document.createElement('div'); d.textContent = t; $('msg').append(d); });
}
function renderTimeline() {
  const n = song().beats, c = S.compiled, tl = $('timeline');
  if (tl.children.length !== n) tl.innerHTML = Array.from({ length: n }, (_, b) => `<div class="tc" title="第 ${b + 1} 拍"></div>`).join('');
  const cells = [...tl.children]; cells.forEach(el => { el.className = 'tc'; el.textContent = ''; delete el.dataset.m; });
  if (!c || !c.dance) return;
  const marks = S.result ? S.result.detail.moves : null;
  c.dance.cues.forEach((cue, i) => {
    const b = Math.floor(cue.t / RULES.TPB), el = cells[b]; if (!el) return;
    const slot = c.slotOf[cue.p];
    if (el.children.length < 3) { const s = document.createElement('span'); s.textContent = slot + 1; s.style.setProperty('--c', COLORS[slot]); el.append(s); }
    if (marks && marks[i]) { const m = marks[i], cls = m.s >= 1 ? 'ok' : m.s > 0 ? 'late' : 'miss', rank = { ok: 1, late: 2, miss: 3 }; if (rank[cls] > (+el.dataset.m || 0)) { el.dataset.m = rank[cls]; el.classList.remove('ok', 'late', 'miss'); el.classList.add(cls); } }
  });
}

/* ---------------- 音樂（瀏覽器直接合成，沒有授權問題） ---------------- */
let actx = null, noiseBuf = null, out = null;
function audio() {
  if (!actx) { actx = new (window.AudioContext || window.webkitAudioContext)(); noiseBuf = actx.createBuffer(1, actx.sampleRate, actx.sampleRate); const d = noiseBuf.getChannelData(0); let s = 1; for (let i = 0; i < d.length; i++) { s = (s * 16807) % 2147483647; d[i] = s / 1073741823.5 - 1; } }
  if (actx.state === 'suspended') actx.resume(); return actx;
}
function tone(t, f0, f1, dur, vol, type = 'sine') { const o = actx.createOscillator(), g = actx.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur); o.connect(g).connect(out); o.start(t); o.stop(t + dur + 0.02); }
function noise(t, dur, vol, freq, q = 1, type = 'highpass') { const n = actx.createBufferSource(), f = actx.createBiquadFilter(), g = actx.createGain(); n.buffer = noiseBuf; f.type = type; f.frequency.value = freq; f.Q.value = q; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur); n.connect(f).connect(g).connect(out); n.start(t); n.stop(t + dur + 0.02); }
function scheduleSong(t0, sg) {
  const spb = 60 / sg.bpm, bass = [55, 55, 65.4, 49], lead = [440, 523.3, 659.3, 523.3, 392, 493.9, 587.3, 493.9];
  out = actx.createGain(); out.gain.value = 0.8; out.connect(actx.destination);
  for (let i = 0; i < COUNT_IN; i++) tone(t0 + (i - COUNT_IN) * spb, 1400, 1200, 0.06, 0.25, 'square');
  for (let b = 0; b < sg.beats; b++) {
    const t = t0 + b * spb, bar = Math.floor(b / 4);
    tone(t, 150, 45, 0.22, 0.9);
    if (b % 2 === 1) { noise(t, 0.16, 0.45, 1800, 0.8, 'bandpass'); tone(t, 220, 160, 0.08, 0.25, 'triangle'); }
    noise(t, 0.04, 0.16, 7000); noise(t + spb / 2, 0.04, 0.22, 7000);
    const f = bass[bar % 4]; tone(t, f, f, spb * 0.45, 0.35, 'sawtooth'); tone(t + spb * 0.75, f * 2, f * 2, spb * 0.2, 0.18, 'sawtooth');
    if (bar >= 4) { const k = (b * 2) % 8; tone(t, lead[k], lead[k], spb * 0.4, 0.09, 'square'); tone(t + spb / 2, lead[k + 1], lead[k + 1], spb * 0.4, 0.09, 'square'); } // 後半首加一條旋律
  }
  tone(t0 + sg.beats * spb, 150, 40, 0.5, 0.9); noise(t0 + sg.beats * spb, 0.6, 0.3, 5000);
}

/* ---------------- 試跳與評分 ---------------- */
function play() {
  if (S.playing) return;
  const c = compileNow(); S.result = null; renderTimeline(); $('score').classList.remove('on'); $('legend').classList.remove('on');
  if (c.error) return renderMsg();
  if (!c.dance.cues.length) return renderMsg();
  renderMsg();
  const result = scoreDance(c.dance), ctx = audio(), sg = song(), spb = 60 / sg.bpm;
  const t0 = ctx.currentTime + 0.15 + COUNT_IN * spb; scheduleSong(t0, sg);
  const wall0 = performance.now() / 1000 + (t0 - ctx.currentTime);
  S.playing = { result, dance: c.dance, clock: () => ctx.state === 'running' ? ctx.currentTime - t0 : performance.now() / 1000 - wall0 };
  $('play').disabled = true; $('stop').disabled = false; $('songSel').disabled = true;
}
function endPlay(done) {
  const r = S.playing.result; S.playing = null;
  if (out) { out.gain.cancelScheduledValues(actx.currentTime); out.gain.setValueAtTime(out.gain.value, actx.currentTime); out.gain.linearRampToValueAtTime(0, actx.currentTime + (done ? 0.4 : 0.05)); const o = out; setTimeout(() => o.disconnect(), 700); }
  [...$('timeline').children].forEach(c => c.classList.remove('now')); lamps.forEach(l => l.classList.remove('on'));
  $('play').disabled = false; $('stop').disabled = true; $('songSel').disabled = false;
  if (!done) return;
  S.result = r; renderTimeline(); $('legend').classList.add('on');
  const d = r.detail, n = d.moves.length, onTime = d.moves.filter(m => m.s >= 1).length, nb = d.bars.length;
  const offGrid = d.moves.filter(m => m.offMs > 40).length, lateN = d.moves.filter(m => m.lateMs > 40).length;
  const why = {
    beat: onTime === n ? (d.cover < 1 ? '都準時，但舞步太少，至少排滿一半的拍子。' : '每個舞步都準時到位。')
      : `${n} 個舞步有 ${onTime} 個準時。` + (lateN ? '差很遠的舞步來不及換，隔久一點再換。' : '') + (offGrid ? '有些舞步沒有對在拍點或半拍上。' : ''),
    rich: `用了 ${d.distinct} 種舞步，目標 ${d.target} 種。${d.distinct > 1 && d.spread < 0.7 ? '舞步之間再差多一點。' : ''}`,
    struct: d.kinds === 1 ? '每個小節都一樣，加一點變化。' : d.kinds === nb ? '每個小節都不一樣，讓其中一段重複出現。' : d.still > RULES.STILL_OK ? '有重複也有變化，但太多小節沒有動。' : '有重複，也有變化。',
    done: S.compiled && S.compiled.dance.timeout ? '程式停不下來。' : d.missed ? `有 ${d.missed} 個舞步沒跳到。` : r.done >= 10 ? '從頭跳到尾。' : '有些小節沒有舞步，或是最後沒有收尾。',
  };
  const box = (k, name, max) => `<div class="sc"><span>${name}</span><b>${r[k]}<small> / ${max}</small></b><p>${why[k]}</p></div>`;
  $('score').innerHTML = `<div class="sc total"><span>系統分數</span><b>${r.auto}<small> / ${r.max}</small></b></div>` + box('beat', '節拍準度', 20) + box('rich', '舞步豐富度', 15) + box('struct', '編排結構', 15) + box('done', '穩定完成', 10);
  $('score').classList.add('on');
}
$('play').onclick = play;
$('stop').onclick = () => S.playing && endPlay(false);

/* ---------------- 分頁、歌曲、編輯器 ---------------- */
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
$('songSel').value = S.song; ED.editor.song = song();
$('songSel').onchange = e => { S.song = e.target.value; store.set('dance.song.v1', S.song); ED.editor.song = song(); $('timeline').innerHTML = ''; recompile(); };
addEventListener('pagehide', () => { if (S.edReady) store.set('dance.project.v1', JSON.parse(ED.projectJSON())); });

/* ---------------- 鏡頭與姿勢辨識（影像只在這台電腦裡處理，不會上傳） ---------------- */
const MP_LOCAL = '/vendor/mediapipe', MP_CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const MODEL_CDN = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
let landmarker = null; const video = $('video'), overlay = $('overlay'), recent = [];
async function startCamera() {
  const msg = $('camMsg'); msg.innerHTML = '<p>正在打開鏡頭</p>';
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' }, audio: false });
    video.srcObject = stream; await video.play();
    msg.innerHTML = '<p>正在準備姿勢辨識</p>';
    // 先用放在自己網站裡的檔案；沒有（本機開發時）才用外部網址
    const local = await fetch(MP_LOCAL + '/pose_landmarker_lite.task', { method: 'HEAD' }).then(r => r.ok && !(r.headers.get('content-type') || '').includes('html')).catch(() => false);
    const base = local ? MP_LOCAL : MP_CDN, model = local ? MP_LOCAL + '/pose_landmarker_lite.task' : MODEL_CDN;
    const { PoseLandmarker, FilesetResolver } = await import(/* @vite-ignore */ base + '/vision_bundle.mjs');
    const files = await FilesetResolver.forVisionTasks(base + '/wasm');
    const make = delegate => PoseLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: model, delegate }, runningMode: 'VIDEO', numPoses: 1 });
    try { landmarker = await make('GPU'); } catch { landmarker = await make('CPU'); }
    S.mpSource = local ? 'local' : 'cdn';
    msg.style.display = 'none'; overlay.width = video.videoWidth; overlay.height = video.videoHeight;
    document.querySelectorAll('[data-rec]').forEach(b => b.disabled = false);
    hint('按「記住」後有 3 秒可以擺好姿勢。');
  } catch (e) {
    console.warn(e);
    msg.innerHTML = `<p>${e && e.name === 'NotAllowedError' ? '鏡頭沒有打開。請在網址列旁邊允許使用鏡頭，再按一次。' : '鏡頭或姿勢辨識沒有啟動成功。'}</p><button class="btn hot" id="camOn">再試一次</button><button class="btn ghost" id="demo">用示範舞步</button>`;
    bindCamButtons();
  }
}
function useDemo() { DEMO.forEach((p, i) => { S.slots[i] = clampPose(p); }); store.set('dance.slots.v1', S.slots); $('camMsg').innerHTML = '<p>已放入三個示範舞步。</p><button class="btn ghost" id="camOn">改用鏡頭</button>'; bindCamButtons(); renderSlots(); recompile(); hint('到「編舞」用積木把舞步排進拍子。'); }
function bindCamButtons() { const a = $('camOn'), b = $('demo'); if (a) a.onclick = startCamera; if (b) b.onclick = useDemo; }
bindCamButtons();

const BONES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16]];
let lastVideoT = -1;
function track(now) {
  if (!landmarker || S.tab !== 'teach' || S.playing || video.readyState < 2 || video.currentTime === lastVideoT) return; // 只在教舞步時辨識，省電腦的力氣
  lastVideoT = video.currentTime;
  const res = landmarker.detectForVideo(video, now), lm = res.landmarks && res.landmarks[0];
  const g = overlay.getContext('2d'), W = overlay.width, H = overlay.height; g.clearRect(0, 0, W, H);
  if (!lm) { S.liveOk = null; return; }
  const { pose, ok } = fromLandmarks(lm, W / H, S.live || REST);
  S.live = S.live ? smoothPose(S.live, pose, 0.45) : pose; S.liveOk = ok;
  recent.push({ pose, ok, t: now }); while (recent.length > 12) recent.shift();
  g.lineWidth = 6; g.lineCap = 'round';
  for (const [a, b] of BONES) { const A = lm[a], B = lm[b]; if ((A.visibility ?? 1) < 0.5 || (B.visibility ?? 1) < 0.5) continue; g.strokeStyle = a === 11 && b === 12 ? '#ffffffcc' : '#52f6ffee'; g.beginPath(); g.moveTo(A.x * W, A.y * H); g.lineTo(B.x * W, B.y * H); g.stroke(); }
}
let rec = null;
document.addEventListener('click', e => {
  const b = e.target.closest('[data-rec]'); if (!b || b.disabled || S.playing || rec) return;
  rec = { i: +b.dataset.rec, at: performance.now() + 3000 }; $('count').classList.add('on'); hint(`擺出舞步 ${rec.i + 1} 的姿勢，停住不要動。`);
});
function tickRecord(now) {
  if (!rec) return;
  const left = rec.at - now;
  if (left > 0) { $('count').textContent = Math.ceil(left / 1000); return; }
  $('count').classList.remove('on'); const i = rec.i; rec = null;
  const good = recent.filter(r => now - r.t < 400 && r.ok.body && r.ok.l && r.ok.r);
  if (good.length < 3) return hint('鏡頭要看得到肩膀和兩隻手，退後一點再試一次。', true);
  const avg = {}; for (const k of Object.keys(REST)) avg[k] = good.reduce((s, r) => s + r.pose[k], 0) / good.length;
  setSlot(i, avg);
}

/* ---------------- 主迴圈 ---------------- */
const lamps = [...document.querySelectorAll('#beatLamp s')];
const clock = new THREE.Clock();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, clock.getDelta());
  track(now); tickRecord(now);
  if (!mech) return;
  let target = S.tab === 'teach' && S.live && S.liveOk ? S.live : REST, legs = {}, snap = false, pulse = 0;
  if (S.peek) { if (now < S.peek.until) target = S.peek.pose; else S.peek = null; }
  if (S.playing) {
    const t = S.playing.clock(), sg = song(), spb = 60 / sg.bpm, sim = S.playing.result.sim;
    target = poseAt(sim, t); snap = true;
    const beatF = t / spb, ph = beatF - Math.floor(beatF), b = Math.floor(beatF); pulse = Math.exp(-ph * 5);
    if (beatF > -COUNT_IN) legs = legsAt(feetAt(S.playing.dance, Math.max(0, beatF) * RULES.TPB), beatF);
    const cells = $('timeline').children; for (let i = 0; i < cells.length; i++) cells[i].classList.toggle('now', i === b);
    const lb = ((b % 4) + 4) % 4; lamps.forEach((l, i) => l.classList.toggle('on', i === lb && ph < 0.5));
    if (t > sim.duration + 0.6) endPlay(true);
  }
  const k = snap ? 1 : 1 - Math.exp(-dt * 12);
  S.shown = smoothPose(S.shown, target, k);
  mech.update(dt); applyPose(S.shown, legs);
  ringM.opacity = 0.25 + pulse * 0.6; ring.scale.setScalar(1 + pulse * 0.08);
  spots[0].intensity = 45 + pulse * 60; spots[1].intensity = 45 + pulse * 60;
  renderer.render(scene, cam);
}

(async () => {
  renderSlots(); compileNow(); renderTimeline(); renderMsg();
  const { default: b64 } = await import('../assets/mechglb.js');
  mech = makeMech(await loadTemplate(b64), 'hero');
  mech.J.rifle.visible = false; mech.J.shield.visible = false; // 跳舞不拿武器
  scene.add(mech.root); $('loading').remove(); resize();
  requestAnimationFrame(frame);
})();

// 給自動測試與接手的人用
window.__dance = { S, ED, setSlot, useDemo, play, setTab, compileNow, scoreDance, peek: p => { S.peek = { pose: clampPose(p), until: Infinity }; }, legs: null };
