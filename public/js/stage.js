// 3D 舞台：平台、LED 牆、燈光、觀眾、頒獎台、特效，以及「一台會跳舞的機甲」Dancer。dance.js（練習）和 show.js（比賽）共用。
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { loadTemplate, makeMech, SLOTS } from './rig.js';
import { fixBody } from './pose.js';
import { RELAX, FINGERS, THUMB, aim, fingerAngles, thumbDirs } from './hand.js';
import { footwork, withLegs } from './feet.js';

const rad = d => d * Math.PI / 180;
/* ---------------- 3D 舞台 ---------------- */
export const stage = document.getElementById('stage');
export const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
stage.prepend(renderer.domElement);
export const scene = new THREE.Scene(); scene.background = new THREE.Color(0x05070b); scene.fog = new THREE.Fog(0x05070b, 12, 30);
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.45;
export const cam = new THREE.PerspectiveCamera(32, 1, 0.2, 80);
export function resize() {
  const w = stage.clientWidth, h = stage.clientHeight; if (!w || !h) return;
  renderer.setSize(w, h, false); cam.aspect = w / h;
  if (V.shift || V.up) cam.setViewOffset(w, h, -V.shift, V.up, w, h); else cam.clearViewOffset();
  placeCam();
}
// V.close：0 = 看全身，1 = 拉近看雙手；V.big：大舞台；V.free：鏡頭由 show.js 控制
export const V = { close: 0, wide: 0, big: false, free: false, shift: 0, up: 0 }; // shift、up：畫面往右、往上移幾個像素（讓開面板）
export function placeCam() {
  // 機甲舉手時大約高 2.6、寬 2.4：算出剛好裝得下的距離；大舞台再拉遠，把整個舞台拍進來
  const t = Math.tan(rad(cam.fov / 2)); let d = Math.max(1.5 / t, 1.45 / (t * cam.aspect));
  if (V.free) return cam.updateProjectionMatrix();
  if (V.big) { d = Math.max(3.4 / t, 5.6 / (t * cam.aspect)); cam.position.set(0, 2.9, d); cam.lookAt(0, 1.75, 0); }
  else { const k = V.close, dc = Math.max(0.42 / t, 0.62 / (t * cam.aspect)) + 0.3; const w = V.wide; cam.position.set(0, 1.4 + 0.42 * k + 0.9 * w, (d + (dc - d) * k) * (1 + 1.3 * w)); cam.lookAt(0, 1.24 + 0.48 * k, 0.1 * k); } // V.wide：有走位或伴舞時拉遠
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

// LED 牆：後面是跟著拍子跳的頻譜，前面可以打字（比賽時顯示名字、輪到誰、分數）
const LED = { W: 768, H: 336, cols: 48, rows: 21 };
const ledCv = document.createElement('canvas'); ledCv.width = LED.W; ledCv.height = LED.H; const ledG = ledCv.getContext('2d');
const ledTex = new THREE.CanvasTexture(ledCv); ledTex.colorSpace = THREE.SRGBColorSpace; ledTex.generateMipmaps = false; ledTex.minFilter = THREE.LinearFilter;
const wall = new THREE.Mesh(new THREE.PlaneGeometry(10.4, 4.55), new THREE.MeshBasicMaterial({ map: ledTex, toneMapped: false, color: 0xbbbbbb }));
wall.position.set(0, 2.55, -4.6); scene.add(wall);
const wallFrame = new THREE.Mesh(new THREE.BoxGeometry(10.8, 4.95, 0.2), new THREE.MeshStandardMaterial({ color: 0x151a22, metalness: 0.7, roughness: 0.4 }));
wallFrame.position.set(0, 2.55, -4.72); scene.add(wallFrame);
const hash = (a, b) => { const x = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return x - Math.floor(x); };
// led.text：[{ t: 文字, x: 0～1, y: 0～1, size: 佔牆高的比例, color, w: 最寬佔多少 }]；led.split：左右兩邊的顏色（對決時用）
export const led = { text: [], split: null, img: null, say: '' }; // led.say：「說出」積木的字，會蓋過 led.text
// 燈光（背景積木）：頻譜由下到上的兩個顏色、三組燈的顏色、平台邊緣的色相
const THEME = {
  經典: { lo: [82, 246, 255], hi: [255, 79, 163], lamp: [0x52f6ff, 0xff4fa3, 0xffb020], hue: null, sat: 0.7 }, 火焰: { lo: [255, 196, 60], hi: [255, 44, 24], lamp: [0xff5a1f, 0xffb020, 0xff2e2e], hue: 0.05, sat: 0.9 },
  海洋: { lo: [40, 96, 255], hi: [130, 255, 236], lamp: [0x1f7bff, 0x38e0ff, 0x7fffe0], hue: 0.55, sat: 0.9 }, 森林: { lo: [38, 190, 92], hi: [232, 255, 120], lamp: [0x2fbf71, 0xc8ff5a, 0x5dff8a], hue: 0.35, sat: 0.8 },
  霓虹: { lo: [120, 60, 255], hi: [255, 60, 214], lamp: [0x7a4bff, 0xff2fd0, 0x2ff3ff], hue: 0.83, sat: 0.95 }, 黑白: { lo: [96, 104, 116], hi: [255, 255, 255], lamp: [0xffffff, 0xaab4c4, 0xffffff], hue: 0, sat: 0 },
};
let theme = THEME.經典, themeName = '經典';
export function setTheme(k) { if (k === themeName || !THEME[k]) return; themeName = k; theme = THEME[k]; lamps.forEach((L, i) => { const c = theme.lamp[[0, 1, 2, 2, 1, 0][i]]; L.cone.material.color.set(c); L.lens.material.color.set(c); }); spots.forEach((l, i) => l.color.set(theme.lamp[i])); } // led.img：{ cv, x, y, h } 牆上放一張圖（指定動作的小人）
function drawLED(time, pulse, beatIdx, playing) {
  const words = led.say ? [{ t: led.say, x: 0.5, y: 0.3, size: 0.34, color: '#fff' }] : led.text, g = ledG, cw = LED.W / LED.cols, chh = LED.H / LED.rows; g.globalAlpha = 1; g.fillStyle = '#020306'; g.fillRect(0, 0, LED.W, LED.H);
  g.globalAlpha = words.length ? 0.34 : 1;
  for (let c = 0; c < LED.cols; c++) {
    const m = Math.min(c, LED.cols - 1 - c);
    const lv = playing ? Math.min(1, pulse * (0.3 + 0.7 * hash(m, beatIdx)) + 0.15 * hash(m, beatIdx + 77) + 0.08) : 0.14 + 0.1 * Math.sin(time * 1.6 + m * 0.45);
    const h = Math.round(lv * LED.rows), side = led.split && led.split[c < LED.cols / 2 ? 0 : 1];
    for (let r = 0; r < h; r++) {
      const k = r / LED.rows; g.fillStyle = side || `rgb(${theme.lo.map((v, n) => Math.round(v + (theme.hi[n] - v) * k)).join()})`;
      g.fillRect(c * cw + 2, LED.H - (r + 1) * chh + 2, cw - 4, chh - 4);
    }
  }
  g.globalAlpha = 1; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (const o of words) {
    let px = o.size * LED.H; g.font = `${px}px "WDXL Lubrifont TC","Noto Sans TC",sans-serif`; const mw = (o.w || 0.94) * LED.W, tw = g.measureText(o.t).width;
    if (tw > mw) { px *= mw / tw; g.font = `${px}px "WDXL Lubrifont TC","Noto Sans TC",sans-serif`; }
    g.lineJoin = 'round'; g.lineWidth = px * 0.16; g.strokeStyle = '#020306'; g.strokeText(o.t, o.x * LED.W, o.y * LED.H); g.fillStyle = o.color || '#fff'; g.fillText(o.t, o.x * LED.W, o.y * LED.H);
  }
  if (led.img && !led.say) { const h = led.img.h * LED.H; g.drawImage(led.img.cv, led.img.x * LED.W - h / 2, led.img.y * LED.H - h / 2, h, h); }
  if (words.length) { g.fillStyle = '#02030688'; for (let y = 3; y < LED.H; y += 4) g.fillRect(0, y, LED.W, 1); for (let x = 3; x < LED.W; x += 4) g.fillRect(x, 0, 1, LED.H); } // 燈珠的格子感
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
  g.add(cone); return { g, cone, lens, i };
});
const key = new THREE.SpotLight(0xffffff, 90, 22, 0.5, 0.5, 1.6); key.position.set(2.5, 6.5, 5); key.target.position.set(0, 1.2, 0); key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -0.0005; scene.add(key, key.target);
const spots = [[-4, 0x52f6ff], [4, 0xff4fa3]].map(([x, c]) => { const l = new THREE.SpotLight(c, 60, 18, 0.45, 0.7, 1.5); l.position.set(x, 5, -3); l.target.position.set(0, 1.2, 0); scene.add(l, l.target); return l; });
const hemi = new THREE.HemisphereLight(0x8fb4ff, 0x10131a, 0.5); scene.add(hemi);

/* ---------------- 特效（不計分） ---------------- */
const live = []; let flash = 0;
const FX_COLORS = [0x52f6ff, 0xff4fa3, 0xffb020, 0x5dff8a, 0xc35cff, 0xffffff];
export function fireFx(kind) {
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


// 塗裝質感：rig.js 給的三種差別在舞台燈光下太小，這裡把差距拉大（只改這一台機甲自己的材質）
function tuneFinish(mech, fin) {
  const seen = new Set();
  mech.root.traverse(o => {
    const m = o.isMesh && o.material; if (!m || seen.has(m) || !m.isMeshPhysicalMaterial) return; seen.add(m); // 只有主裝甲和配色是這種材質
    if (fin === '金屬') Object.assign(m, { metalness: 0.92, roughness: 0.22, clearcoat: 0.6, clearcoatRoughness: 0.15, envMapIntensity: 2.6 });
    else if (fin === '霧面') Object.assign(m, { metalness: 0, roughness: 0.95, clearcoat: 0, envMapIntensity: 0.35 });
    else if (fin === '亮面') Object.assign(m, { metalness: 0.05, roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.7 });
    m.needsUpdate = true;
  });
}
const LEG = { L1: 0.469, L2: 0.508, H: 0.96 }; // 大腿、小腿長度與髖到腳踝的高度（從模型量的）
// 腿用兩節骨頭反算：骨盆下降 dip、某一隻腳抬高 lift 時，另一隻腳的腳底還是貼在地上
function legAngles(h) { const H = Math.max(0.55, Math.min(LEG.L1 + LEG.L2 - 0.002, h)); return [Math.acos((LEG.L1 ** 2 + H * H - LEG.L2 ** 2) / (2 * LEG.L1 * H)), Math.acos((LEG.L2 ** 2 + H * H - LEG.L1 ** 2) / (2 * LEG.L2 * H))]; }
// 手臂：肩膀用「上臂方向 + 手肘往哪邊彎」兩個方向決定（不會繞到奇怪的地方）；手肘只能往前彎，跟真的手肘一樣
// 機甲模型裡，上臂和前臂在關節歸零時都沿著 -y，手肘繞 x 軸、負的角度是往前彎（從模型量的）
const _A = new THREE.Vector3(), _B = new THREE.Vector3(), _K = new THREE.Vector3(), _C0 = new THREE.Vector3(), _C1 = new THREE.Vector3(), _Z = new THREE.Vector3(0, 0, 1);
const _m0 = new THREE.Matrix4(), _m1 = new THREE.Matrix4();
function setArm(mech, k, a, b) {
  const sh = mech.J['sh' + k], el = mech.J['el' + k], st = mech.arm[k];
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
function buildHands(mech) {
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
function setHand(mech, k, h, b) {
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
export function applyPose(mech, p, legs, g = RELAX) {
  const J = mech.J;
  p = fixBody(p);
  setArm(mech, 'L', p.la, p.lb); setArm(mech, 'R', p.ra, p.rb);
  setHand(mech, 'L', g.l, p.lb); setHand(mech, 'R', g.r, p.rb);
  J.torso.rotation.set(0.03, 0, rad(p.lean)); J.head.rotation.z = rad(p.head);
  setLegs(mech, withLegs(p.lg, legs || footwork('still', 0)));
}
// 腿：先決定骨盆和兩隻腳掌要在哪裡，再反算髖、膝、踝的角度。站著的腳掌位置不動，所以不會滑、不會離地
const TOE = 0.26, HEEL = 0.16, SOLE = 0.13; // 腳踝到腳尖、腳跟、腳底的距離（從模型量的）
const _hq = new THREE.Quaternion(), _kq = new THREE.Quaternion(), _fq = new THREE.Quaternion(), _e = new THREE.Euler();
function setLegs(mech, o) {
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



/* ---------------- 合併零件：同一節身體、同一種材質的零件併成一塊，畫起來快很多 ---------------- */
// 會動的節點（關節、手指）各自保留；看不見的零件直接拿掉。同一種外觀的機甲共用合併好的形狀
const MERGED = new Map();
function compact(mech, look) {
  const key = JSON.stringify({ ...(look || {}), name: '' }), root = mech.root, nodes = new Set([root, ...Object.values(mech.J)]), body = nodes.size; // body 之後加進來的是手指
  for (const k of ['L', 'R']) { const F = mech.fingers[k]; F.f.forEach(f => { nodes.add(f.base); f.js.forEach(j => nodes.add(j)); }); F.t.forEach(t => { nodes.add(t); nodes.add(t.parent); }); }
  root.updateMatrixWorld(true); const groups = new Map(), drop = [], list = [...nodes];
  root.traverse(o => {
    if (!o.isMesh) return; const m = o.material; if (m.transparent || m.map || m.isShaderMaterial || !m.isMeshStandardMaterial) return; // 光束、貼紙不合併
    let v = true, n = null; for (let q = o; q; q = q.parent) { if (!q.visible) v = false; if (!n && nodes.has(q)) n = q; } drop.push(o); if (!v) return;
    const id = list.indexOf(n), g = groups.get(id) || new Map(); groups.set(id, g); if (!g.has(m)) g.set(m, []); g.get(m).push(o);
  });
  let hit = MERGED.get(key), first = !hit; if (first) MERGED.set(key, hit = { refs: 0, geos: [] }); hit.refs++; let n = 0; const inv = new THREE.Matrix4(), rel = new THREE.Matrix4(), made = [];
  for (const [id, g] of groups) for (const [m, meshes] of g) {
    if (first) {
      inv.copy(list[id].matrixWorld).invert(); const at = ['normal', 'uv', 'color'].filter(a => meshes.every(o => o.geometry.attributes[a]));
      hit.geos.push(mergeGeometries(meshes.map(o => {
        const src = o.geometry, q = new THREE.BufferGeometry(); for (const a of ['position', ...at]) { const s = src.attributes[a], A = new Float32Array(s.count * s.itemSize); for (let i = 0; i < s.count; i++) for (let c = 0; c < s.itemSize; c++) A[i * s.itemSize + c] = s.getComponent(i, c); q.setAttribute(a, new THREE.BufferAttribute(A, s.itemSize)); }
        const ix = src.index ? Array.from(src.index.array) : Array.from({ length: src.attributes.position.count }, (_, i) => i); rel.multiplyMatrices(inv, o.matrixWorld);
        if (rel.determinant() < 0) for (let i = 0; i < ix.length; i += 3) [ix[i], ix[i + 1]] = [ix[i + 1], ix[i]]; // 鏡像的零件要把正反面翻回來
        q.setIndex(ix); return q.applyMatrix4(rel);
      })));
    }
    const x = new THREE.Mesh(hit.geos[n++], m); x.receiveShadow = true; x.castShadow = list.indexOf(list[id]) < body; // 手指太細，不另外算影子
    made.push([list[id], x]);
  }
  drop.forEach(o => o.removeFromParent()); made.forEach(([a, x]) => a.add(x)); return key;
}
function release(key) { const h = MERGED.get(key); if (h && --h.refs <= 0 && MERGED.size > 20) { h.geos.forEach(g => g.dispose()); MERGED.delete(key); } }

/* ---------------- 一台會跳舞的機甲 ---------------- */
let TPL = null;
export async function loadMech() { if (!TPL) { const { default: b64 } = await import('../assets/mechglb.js'); TPL = await loadTemplate(b64); } }
const arms = () => ({ L: { bend: new THREE.Vector3(0, 0, 1) }, R: { bend: new THREE.Vector3(0, 0, 1) } });
export class Dancer {
  constructor(look) { this.x = 0; this.y = 0; this.z = 0; this.yaw = 0; this.setLook(look); }
  setLook(look) {
    if (this.mech) this.dispose();
    const mech = this.mech = makeMech(TPL, look || 'hero'); mech.arm = arms();
    SLOTS.forEach(s => mech.setInstalled(s, 1)); // 一定要呼叫：天線拿掉、背翼收起這類設定，要在這一步才會真的藏起來
    mech.J.rifle.visible = false; mech.J.shield.visible = false; // 跳舞不拿武器
    buildHands(mech); tuneFinish(mech, look && look.finish); this.key = compact(mech, look); scene.add(mech.root);
    this.size = 1; this.fxKey = '0,0,0'; this.mats = new Map(); mech.root.traverse(o => { if (o.isMesh && o.material.color && !o.material.transparent && !this.mats.has(o.material)) this.mats.set(o.material, { c: o.material.color.clone(), e: o.material.emissive && o.material.emissive.clone() }); });
  }
  // 顏色、亮度、幻影（和 Scratch 的圖像效果同樣的數字：顏色 200 一圈、亮度 −100～100、幻影 0～100）
  setFx(c, b, g) {
    c = Math.round(c); b = Math.round(b); g = Math.round(g); const key = `${c},${b},${g}`; if (key === this.fxKey) return; this.fxKey = key; const h = {};
    for (const [m, o] of this.mats) {
      m.color.copy(o.c); if (m.emissive) m.emissive.copy(o.e);
      if (c % 200) { m.color.getHSL(h); m.color.setHSL(((h.h + c / 200) % 1 + 1) % 1, Math.max(h.s, h.l > 0.12 ? 0.5 : h.s), h.l > 0.12 ? Math.max(0.3, Math.min(0.62, h.l)) : h.l); if (m.emissive && (o.e.r || o.e.g || o.e.b)) m.emissive.offsetHSL(c / 200, 0, 0); }
      if (b) { m.color.lerp(b > 0 ? WHITE : BLACK, Math.abs(b) / 100); if (m.emissive && b < 0) m.emissive.multiplyScalar(1 + b / 100); }
      const t = g > 0; if (m.transparent !== t) { m.transparent = t; m.needsUpdate = true; } m.opacity = 1 - g / 100;
    }
    this.gone = g >= 99;
  }
  apply(dt, pose, legs, gest) {
    this.mech.update(dt); applyPose(this.mech, pose, legs, gest);
    const r = this.mech.root; r.rotation.y = this.yaw; r.scale.setScalar(this.size); if (this.gone) r.visible = false; r.position.set(this.x, this.y + 0.022 * this.size, this.z); // 模型的腳底比原點低 2.2 公分，墊高才剛好踩在地板上
  }
  set visible(v) { this.mech.root.visible = v; }
  dispose() {
    const seen = new Set(); this.mech.root.traverse(o => { if (o.isMesh && !seen.has(o.material)) { seen.add(o.material); o.material.dispose(); } });
    release(this.key); this.mech.dispose(); this.mech = null;
  }
}

/* ---------------- 觀眾（剪影加螢光棒） ---------------- */
const NC = 66, seats = [];
for (let r = 0; r < 3; r++) for (let i = 0; i < 22; i++) seats.push({ x: (i - 10.5) * 0.66 + (r % 2) * 0.33 + (hash(i, r) - 0.5) * 0.2, z: 6.5 + r * 0.85, h: 0.92 + hash(r, i) * 0.16, ph: hash(i + 9, r) * 0.5, k: hash(i, r + 5) });
const crowdG = new THREE.Group(); crowdG.visible = false; scene.add(crowdG);
const bodyGeo = new THREE.CapsuleGeometry(0.15, 0.66, 4, 12), headGeo = new THREE.SphereGeometry(0.105, 16, 12), armGeo = new THREE.CapsuleGeometry(0.045, 0.42, 3, 8), stickGeo = new THREE.CapsuleGeometry(0.014, 0.26, 3, 8);
bodyGeo.scale(1.15, 1, 0.75); armGeo.translate(0, 0.21, 0); stickGeo.translate(0, 0.6, 0);
const darkM = new THREE.MeshLambertMaterial({ color: 0x131a26 }), stickM = new THREE.MeshBasicMaterial({ toneMapped: false });
const cBody = new THREE.InstancedMesh(bodyGeo, darkM, NC), cHead = new THREE.InstancedMesh(headGeo, darkM, NC), cArm = new THREE.InstancedMesh(armGeo, darkM, NC), cStick = new THREE.InstancedMesh(stickGeo, stickM, NC);
for (const m of [cBody, cHead, cArm, cStick]) { m.frustumCulled = false; crowdG.add(m); }
const WHITE = new THREE.Color(0xdfe8f5), BLACK = new THREE.Color(0), _c = new THREE.Color(), _cm = new THREE.Matrix4(), _ce = new THREE.Euler(), _cq = new THREE.Quaternion(), _cp = new THREE.Vector3(), _cs = new THREE.Vector3(1, 1, 1);
export const crowd = {
  colors: seats.map(() => WHITE.clone()),
  set visible(v) { crowdG.visible = v; }, get visible() { return crowdG.visible; },
  // 全部同一色；或照票數比例分成兩色（order：0～1，投到第幾個人了）
  paint(hex) { this.colors.forEach(c => (hex ? c.set(hex) : c.copy(WHITE))); },
  vote(share, order, left, right) { seats.forEach((s, i) => { const on = s.k <= order; this.colors[i].copy(WHITE); if (on) this.colors[i].set(((s.k * 97.3) % 1) < share ? left : right); }); },
};
for (let i = 0; i < NC; i++) cStick.setColorAt(i, WHITE);
function tickCrowd(beatF, playing, time) {
  if (!crowdG.visible) return;
  seats.forEach((s, i) => {
    const sway = Math.sin((playing ? beatF * Math.PI : time * 1.6) + s.ph) * (playing ? 0.38 : 0.12), y0 = -0.32, sh = y0 + 1.02 * s.h;
    _cq.identity(); _cs.set(1, s.h, 1); cBody.setMatrixAt(i, _cm.compose(_cp.set(s.x, y0 + 0.5 * s.h, s.z), _cq, _cs));
    _cs.set(1, 1.08, 1); cHead.setMatrixAt(i, _cm.compose(_cp.set(s.x + sway * 0.05, sh + 0.12, s.z), _cq, _cs));
    _cs.set(1, 1, 1); _cq.setFromEuler(_ce.set(-0.15, 0, -sway - 0.12)); _cm.compose(_cp.set(s.x + 0.2, sh - 0.14, s.z), _cq, _cs); cArm.setMatrixAt(i, _cm); cStick.setMatrixAt(i, _cm);
    cStick.setColorAt(i, crowd.colors[i]);
  });
  for (const m of [cBody, cHead, cArm, cStick]) m.instanceMatrix.needsUpdate = true; cStick.instanceColor.needsUpdate = true;
}

/* ---------------- 頒獎台 ---------------- */
export const PODIUM = [{ x: 0, h: 0.62 }, { x: -1.75, h: 0.4 }, { x: 1.75, h: 0.3 }]; // 冠軍、亞軍、季軍
const podG = new THREE.Group(); podG.visible = false; scene.add(podG);
PODIUM.forEach((p, i) => {
  const b = new THREE.Mesh(new RoundedBoxGeometry(1.66, p.h, 1.5, 3, 0.04), new THREE.MeshStandardMaterial({ color: 0x1a212c, metalness: 0.6, roughness: 0.4 })); b.position.set(p.x, p.h / 2, 0); b.castShadow = b.receiveShadow = true; podG.add(b);
  const c = document.createElement('canvas'); c.width = 256; c.height = Math.round(256 * p.h / 1.66); const g = c.getContext('2d'); g.fillStyle = ['#ffcf3f', '#c9d6e6', '#e0914f'][i]; g.fillRect(0, 0, 256, c.height);
  g.fillStyle = '#10141b'; g.font = `700 ${Math.round(c.height * 0.86)}px "Chakra Petch",sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(i + 1, 128, c.height * 0.55);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const f = new THREE.Mesh(new THREE.PlaneGeometry(1.5, Math.max(0.1, p.h - 0.08)), new THREE.MeshBasicMaterial({ map: t, color: 0xd8d8d8 })); f.position.set(p.x, p.h / 2, 0.756); podG.add(f);
});
export const showPodium = v => { podG.visible = v; ring.visible = !v; };

/* ---------------- 機甲大頭照（作品清單用） ---------------- */
let shotR = null; const shots = new Map();
export function portrait(look) {
  const k = JSON.stringify(look || null); if (shots.has(k)) return shots.get(k);
  const N = 192; if (!shotR) { shotR = new THREE.WebGLRenderTarget(N, N, { samples: 4 }); shotR.texture.colorSpace = THREE.SRGBColorSpace; }
  const d = new Dancer(look), sc = new THREE.Scene(); sc.background = new THREE.Color(0x141c28); sc.environment = scene.environment; sc.environmentIntensity = 0.7;
  const l = new THREE.DirectionalLight(0xffffff, 2.6); l.position.set(2, 3, 4); const r = new THREE.DirectionalLight(0x7fb8ff, 1.6); r.position.set(-3, 1.5, -1); sc.add(l, r);
  d.yaw = 0.42; d.apply(0, { la: [-0.3, -0.95, 0], lb: [-0.1, -0.95, 0.3], ra: [0.3, -0.95, 0], rb: [0.1, -0.95, 0.3], lean: 0, head: 0 }); sc.add(d.mech.root);
  const c = new THREE.PerspectiveCamera(24, 1, 0.1, 20); c.position.set(0, 1.86, 2.5); c.lookAt(0.02, 1.74, 0);
  const buf = new Uint8Array(N * N * 4); renderer.setRenderTarget(shotR); renderer.render(sc, c); renderer.readRenderTargetPixels(shotR, 0, 0, N, N, buf); renderer.setRenderTarget(null); d.dispose();
  const cv = document.createElement('canvas'); cv.width = cv.height = N; const g = cv.getContext('2d'), im = g.createImageData(N, N);
  for (let y = 0; y < N; y++) im.data.set(buf.subarray((N - 1 - y) * N * 4, (N - y) * N * 4), y * N * 4);
  g.putImageData(im, 0, 0); const url = cv.toDataURL('image/jpeg', 0.88); shots.set(k, url); return url;
}

portrait.has = look => shots.has(JSON.stringify(look || null));

/* ---------------- 每一幀 ---------------- */
export const focus = { x: 0, warm: null }; // 聚光燈照著誰
let slow = 16, slowN = 0;
// o：{ pulse 拍子的亮度, beatF 第幾拍（小數）, playing }
export function tickStage(dt, time, o) {
  const { pulse = 0, beatF = 0, playing = false } = o;
  ringM.opacity = 0.25 + pulse * 0.6; ring.scale.setScalar(1 + pulse * 0.08); ring.position.x += (focus.x - ring.position.x) * (1 - Math.exp(-dt * 6));
  edgeM.color.setHSL(theme.hue ?? (playing ? (0.6 + 0.25 * Math.sin(time * 0.7)) % 1 : 0.62), theme.sat, 0.35 + pulse * 0.25);
  key.target.position.x += (focus.x - key.target.position.x) * (1 - Math.exp(-dt * 6)); key.position.x = 2.5 + key.target.position.x * 0.6;
  spots.forEach(s => { s.intensity = 45 + pulse * 60; s.target.position.x = key.target.position.x; });
  lamps.forEach(L => { L.g.rotation.set(0.5 + (playing ? 0.12 * Math.sin(time * 1.3 + L.i) : 0), 0, (playing ? 0.45 : 0.15) * Math.sin(time * (playing ? 1.1 : 0.4) + L.i * 1.2)); L.cone.material.opacity = 0.035 + (playing ? 0.05 + pulse * 0.08 : 0.01); });
  drawLED(time, pulse, Math.floor(beatF), playing); tickCrowd(beatF, playing, time);
  for (let i = live.length - 1; i >= 0; i--) if (!live[i](dt)) live.splice(i, 1);
  flash *= Math.exp(-dt * 7); document.getElementById('flash').style.opacity = flash.toFixed(3); hemi.intensity = 0.5 + flash * 3;
}
// 舊電腦跑不動時自動降低畫質：先降解析度，再關影子
export function tuneQuality(ms) {
  slow += (Math.min(200, ms) - slow) * 0.05; if (++slowN < 90 || slow < 45) return; slowN = 0;
  if (renderer.getPixelRatio() > 1) { renderer.setPixelRatio(1); resize(); } else if (renderer.shadowMap.enabled) { renderer.shadowMap.enabled = false; key.castShadow = false; scene.traverse(o => { if (o.material) o.material.needsUpdate = true; }); }
}
export const render = () => renderer.render(scene, cam);
