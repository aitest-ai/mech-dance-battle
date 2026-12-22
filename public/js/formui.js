// 隊形設計頁：從正上方往下看的舞台圖，拖曳機甲排隊形；3D 舞台上的機甲會真的走過去。計算在 formation.js
import { FORMS, MINE, TEAM, slots, assign, cleanForm } from './formation.js';
import { gait, STAGE } from './stagecraft.js';
import { footwork } from './feet.js';

const $ = id => document.getElementById(id);
let store, onEdit = () => {}, forms = [null, null, null, null], n = 4, sel = '我的隊形 1', walk = [];
export const getForms = () => forms;
// 合舞：隊形存在共用的表裡，人數跟著全組的機甲數
let room = null, solo = null;
export function setRoom(o) { if (o) { solo ||= { forms, n }; room = o; forms = o.forms.slice(); n = o.n; } else if (solo) { forms = solo.forms; n = solo.n; solo = room = null; } walk = []; }
export function refresh(f, k) { if (!room) return; forms = f.slice(); n = k; if (!$('form').hidden) { draw(); go(true); } }
export const TINT = ['#ffb020', '#52f6ff', '#ff4fa3', '#5dff8a', '#c35cff', '#ffe14d', '#7fb0ff'];
const base = () => ({ form: sel, n, cx: 0, cy: 0, rot: 0, gap: 1 }), mineIdx = () => MINE.indexOf(sel);
// 自己的隊形一開始從「一字」長出來；每份都存滿 7 個位置，改人數時不會不見
const full = k => (forms[k] ||= { p: slots({ ...base(), form: '一字', n: TEAM.MAX }) });
const now = () => (mineIdx() >= 0 ? full(mineIdx()).p.slice(0, n + 1) : slots(base()));

/* ---------------- 3D 舞台：走到新位置 ---------------- */
const at = (w, s) => { const u = Math.max(0, Math.min(1, (s - w.t) / w.d)), k = u * u * (3 - 2 * u); return { x: w.a[0] + (w.b[0] - w.a[0]) * k, z: w.a[1] + (w.b[1] - w.a[1]) * k, yaw: 0 }; };
function send(list, sec, quick) { // list：每台要去的位置（點）
  const to = list.map(([x, y]) => [x * STAGE.UNIT, -y * STAGE.UNIT]);
  while (walk.length > to.length) walk.pop();
  to.forEach((b, i) => { const w = walk[i], p = w ? at(w, sec) : { x: b[0] < 0 ? -2.7 : 2.7, z: -1.9 }, a = [p.x, p.z]; if (w && Math.hypot(w.b[0] - b[0], w.b[1] - b[1]) < 1e-6) return; walk[i] = { a, b, t: sec, d: Math.max(quick ? 0.25 : 1.1, Math.hypot(a[0] - b[0], a[1] - b[1]) / STAGE.WALK) }; });
}
export function places(sec) { return walk.map(w => { const f = s => at(w, s), g = gait(f, sec); return { ...f(sec), legs: g.w > 0.3 ? g.legs : footwork('still', 0) }; }); }
export const reset = () => { walk = []; };

/* ---------------- 畫面 ---------------- */
const X = x => (x + 240) / 480 * 100, Y = y => (180 - y) / 360 * 100, snap = v => Math.round(v / 10) * 10;
const mini = p => `<svg viewBox="-260 -200 520 400" aria-hidden="true"><rect x="-240" y="-180" width="480" height="360"/>${p.map(([x, y], i) => `<circle cx="${x}" cy="${-y}" r="${i ? 26 : 32}" fill="${i ? '#52f6ff' : '#ffb020'}"/>`).join('')}</svg>`;
function draw(keep) {
  const P = now(), mine = mineIdx() >= 0, map = $('fmap'); $('fnum').textContent = n; $('fless').disabled = n <= 0; $('fmore').disabled = n >= TEAM.MAX;
  if (!keep) map.innerHTML = P.map((_, i) => `<button class="dot" data-i="${i}" style="--c:${TINT[i]}" ${mine ? '' : 'disabled'}>${i ? i : '主'}</button>`).join('');
  [...map.children].forEach((el, i) => { const [x, y] = P[i], near = P.some((q, j) => j !== i && Math.hypot(q[0] - x, q[1] - y) < TEAM.NEAR); el.style.left = X(x) + '%'; el.style.top = Y(y) + '%'; el.classList.toggle('near', near); el.setAttribute('aria-label', `${i ? '伴舞 ' + i : '主角'}，x ${x}，y ${y}`); });
  $('fname').textContent = sel; $('fmsg').textContent = !mine ? '內建的隊形不能改。想改就先複製一份。' : map.querySelector('.near') ? '紅色的兩台太近，會撞到。' : '拖曳機甲，排出你的隊形。';
  $('fcopy').hidden = mine; $('fmir').hidden = $('fclr').hidden = !mine;
  $('fcards').innerHTML = [...MINE, ...FORMS].map((k, i) => { const m = i < MINE.length, p = m ? (forms[i] ? forms[i].p.slice(0, n + 1) : null) : slots({ ...base(), form: k }); return `${i === 0 ? '<h3>我的隊形</h3>' : i === MINE.length ? '<h3>內建隊形</h3>' : ''}<button class="fcard" data-f="${k}" aria-pressed="${k === sel}">${p ? mini(p) : '<svg viewBox="-260 -200 520 400" aria-hidden="true"><rect x="-240" y="-180" width="480" height="360"/></svg>'}<b>${k}</b></button>`; }).join('');
}
const save = () => { if (room) { const k = mineIdx(); if (k >= 0 && forms[k]) room.save(k, { p: forms[k].p.map(q => q.slice()) }); return; } store.set('dance.forms.v1', forms); store.set('dance.formn.v1', n); onEdit(); };
// 換隊形時照「路線不交叉」重新分配，跟真的跳舞時一樣
function go(quick) { const P = now(), s = performance.now() / 1000; if (!quick && walk.length === P.length && P.length > 1) { const cur = walk.map(w => [w.b[0] / STAGE.UNIT, -w.b[1] / STAGE.UNIT]), k = assign(cur.slice(1), P.slice(1), [cur[0], P[0]]); send([P[0], ...k.map(i => P[1 + i])], s); } else send(P, s, quick); }
export function open() { draw(); go(); }
export function init(o) {
  ({ store, onEdit } = o); const f = store.get('dance.forms.v1', null); if (Array.isArray(f)) forms = [0, 1, 2, 3].map(i => cleanForm(f[i])); n = Math.max(0, Math.min(TEAM.MAX, store.get('dance.formn.v1', 4) | 0));
  $('fless').onclick = () => { n = Math.max(0, n - 1); save(); draw(); go(true); }; $('fmore').onclick = () => { n = Math.min(TEAM.MAX, n + 1); save(); draw(); go(true); };
  $('fcards').onclick = e => { const b = e.target.closest('[data-f]'); if (!b) return; sel = b.dataset.f; draw(); go(); };
  $('fcopy').onclick = () => { const p = slots({ ...base(), n: TEAM.MAX }), q = now(); q.forEach((v, i) => { p[i] = v; }); let k = forms.findIndex(x => !x); if (k < 0) k = 0; forms[k] = { p: p.map(v => [Math.round(v[0]), Math.round(v[1])]) }; sel = MINE[k]; save(); draw(); go(); };
  // 左右對稱：以主角為中心，左邊的排法照到右邊
  $('fmir').onclick = () => { const F = full(mineIdx()).p, c = F[0][0], L = []; for (let i = 1; i <= n; i++) if (F[i][0] < c - 5) L.push(F[i].slice()); if (!L.length) { $('fmsg').textContent = '先把幾台伴舞放在主角左邊。'; return; } let k = 1; for (const [x, y] of L) for (const q of [[x, y], [2 * c - x, y]]) if (k <= n) F[k++] = [Math.max(-240, Math.min(240, q[0])), q[1]]; while (k <= n) { F[k] = [c, Math.min(180, F[0][1] + 60 * (k - 2 * L.length))]; k++; } save(); draw(); go(); };
  $('fclr').onclick = () => { forms[mineIdx()] = null; full(mineIdx()); save(); draw(); go(); };
  const map = $('fmap'); let drag = null; const set = (i, x, y) => { const F = full(mineIdx()).p; F[i] = [Math.max(-240, Math.min(240, snap(x))), Math.max(-180, Math.min(180, snap(y)))]; draw(true); go(true); };
  map.onpointerdown = e => { const b = e.target.closest('.dot'); if (!b || b.disabled) return; drag = +b.dataset.i; b.setPointerCapture(e.pointerId); e.preventDefault(); b.focus(); };
  map.onpointermove = e => { if (drag == null) return; const r = map.getBoundingClientRect(); set(drag, (e.clientX - r.left) / r.width * 480 - 240, 180 - (e.clientY - r.top) / r.height * 360); };
  map.onpointerup = map.onpointercancel = () => { if (drag != null) { drag = null; save(); } };
  map.onkeydown = e => { const b = e.target.closest('.dot'), d = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, 10], ArrowDown: [0, -10] }[e.key]; if (!b || b.disabled || !d) return; e.preventDefault(); const i = +b.dataset.i, p = full(mineIdx()).p[i]; set(i, p[0] + d[0], p[1] + d[1]); save(); };
}
/* ---------------- 走位圖：表演時的小地圖 ---------------- */
// list：[{ x, z }]（公尺），第 0 個是主角；沒有就收起來
export function radar(list) {
  const cv = $('radar'); if (!list || !list.length) { if (!cv.hidden) cv.hidden = true; return; } cv.hidden = false;
  const g = cv.getContext('2d'), W = cv.width, H = cv.height, m = 16, px = x => W / 2 + x / (240 * STAGE.UNIT) * (W / 2 - m), py = z => H / 2 + z / (180 * STAGE.UNIT) * (H / 2 - m); g.clearRect(0, 0, W, H);
  g.fillStyle = '#080c13cc'; g.fillRect(0, 0, W, H); g.strokeStyle = '#3a4a60'; g.lineWidth = 2; g.strokeRect(1, 1, W - 2, H - 2); g.beginPath(); g.moveTo(W / 2, 1); g.lineTo(W / 2, H - 1); g.moveTo(1, H / 2); g.lineTo(W - 1, H / 2); g.globalAlpha = 0.4; g.stroke(); g.globalAlpha = 1;
  list.map((p, i) => [p, i]).reverse().forEach(([p, i]) => { g.fillStyle = i ? '#52f6ff' : '#ffb020'; g.beginPath(); g.arc(px(p.x), py(p.z), i ? 9 : 11, 0, 7); g.fill(); });
}
