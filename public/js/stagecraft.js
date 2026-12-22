// 舞台調度（純函式）：走位、轉身、大小、特效、伴舞、大螢幕文字、燈光、音效。規格見 docs/SPEC.md 第 6.2 節。
// 原本的 Scratch 積木（動作、外觀、分身、音樂）在這裡變成機甲在舞台上真的會做的事。
//
// 舞台座標和 Scratch 一樣：x −240～240（左右）、y −180～180（後面是正的，前面是負的），從正上方往下看。
// 方向也一樣：0 = 往後、90 = 往右、180 = 面向觀眾（一開始）、−90 = 往左。r 會一直累加，轉 360 度就真的轉一圈。
// 時間單位是格（TPB = 24 格一拍）。
import { RULES, simulate, poseAt, gestAt } from './score.js';
import { footwork, withLegs } from './feet.js';
import { armsOnly } from './pose.js';

export const STAGE = Object.freeze({ X: 240, Y: 180, UNIT: 0.011, WALK: 2.2, SPIN: 300, STEP: 0.3, CREW: 6, SAY: 12, KEYS: 400, SND: 600, SIZE: [50, 130] }); // 1 點 = 1.1 公分；走路最快每秒 2.2 公尺；轉身最快每秒 300 度；每 0.3 秒換一隻腳
export const COSTUMES = Array.from({ length: 8 }, (_, i) => `舞步 ${i + 1}`);
export const THEMES = ['經典', '火焰', '海洋', '森林', '霓虹', '黑白'];
export const SOUNDS = ['拍手', '歡呼', '大鼓', '小鼓', '哨子', '刮碟', '雷射', '鈴鐺'];
export const START = Object.freeze({ x: 0, y: 0, r: 180, s: 100, c: 0, b: 0, g: 0 });

const rad = d => d * Math.PI / 180, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), r2 = v => Math.round(v * 100) / 100 || 0;
const near = (r, v) => { let d = (v - r) % 360; if (d > 180) d -= 360; if (d <= -180) d += 360; return r + d; }; // 面朝 v 度：走比較近的那一邊

/* ---------------- 積木留下的動作紀錄 → 每個時間點的狀態 ---------------- */
// ops：[{ t, d, k, v, w }]，依時間折疊。好幾段程式同時跑（一段走位、一段轉身）時，也會照時間順序合起來
export function applyOp(s, o) {
  const { k, v } = o;
  if (k === 'x') s.x = v; else if (k === 'y') s.y = v; else if (k === 'xy') { s.x = v; s.y = o.w; } else if (k === 'dx') s.x += v; else if (k === 'dy') s.y += v;
  else if (k === 'step') { s.x += v * Math.sin(rad(s.r)); s.y += v * Math.cos(rad(s.r)); }
  else if (k === 'r') s.r = near(s.r, v); else if (k === 'dr') s.r += v;
  else if (k === 'edge') { const dx = Math.sin(rad(s.r)), dy = Math.cos(rad(s.r)); if (Math.abs(s.x) >= STAGE.X && dx * s.x > 1e-6) s.r = near(s.r, -s.r); if (Math.abs(s.y) >= STAGE.Y && dy * s.y > 1e-6) s.r = near(s.r, 180 - s.r); }
  else if (k === 's') s.s = v; else if (k === 'ds') s.s += v;
  else if (k === 'e') s[o.w] = v; else if (k === 'de') s[o.w] += v; else if (k === 'clear') s.c = s.b = s.g = 0;
  s.x = clamp(s.x, -STAGE.X, STAGE.X); s.y = clamp(s.y, -STAGE.Y, STAGE.Y); s.s = clamp(s.s, ...STAGE.SIZE); s.b = clamp(s.b, -100, 100); s.g = clamp(s.g, 0, 100);
  return s;
}
const sorted = ops => ops.map((o, i) => [o, i]).sort((a, b) => a[0].t - b[0].t || a[1] - b[1]).map(x => x[0]);
export const stateOf = (ops, init, t) => { const s = { ...init }; for (const o of sorted(ops)) { if (o.t > t + 1e-6) break; applyOp(s, o); } return s; };
const MOVE = new Set(['x', 'y', 'xy', 'dx', 'dy', 'step', 'r', 'dr', 'edge']), SIZE = new Set(['s', 'ds']);
export function foldOps(ops, init = START) {
  const s = { ...init }, mv = [], sz = [], ef = [], put = (list, o) => { const l = list[list.length - 1]; if (l && l.t === o.t && !l.d && !o.d) list[list.length - 1] = o; else if (list.length < STAGE.KEYS) list.push(o); };
  for (const o of sorted(ops)) {
    const old = `${s.x},${s.y},${s.r}`; applyOp(s, o);
    if (MOVE.has(o.k)) { if (o.d || old !== `${s.x},${s.y},${s.r}` || (mv.length && mv[mv.length - 1].t === o.t)) put(mv, { t: o.t, ...(o.d ? { d: r2(o.d) } : {}), x: r2(s.x), y: r2(s.y), r: r2(s.r), ...(o.l ? { l: 1 } : {}) }); }
    else if (SIZE.has(o.k)) put(sz, { t: o.t, v: r2(s.s) }); else put(ef, { t: o.t, c: r2(s.c), b: r2(s.b), g: r2(s.g) });
  }
  return { mv, sz, ef };
}

/* ---------------- 走位：什麼時候出發、什麼時候到 ---------------- */
// 沒有 d 的（定位到、移動 10 點）：要在 t 到位，所以提早出發；太遠就慢到。有 d 的（滑行）：從 t 開始，走 d 格
export function runPath(mv, s0, spt, born = -Infinity) {
  const U = STAGE.UNIT, segs = []; let cur = { x: s0.x, y: s0.y, r: s0.r }, free = born;
  for (const m of mv || []) {
    const need = Math.max(Math.hypot(m.x - cur.x, m.y - cur.y) * U / STAGE.WALK, Math.abs(m.r - cur.r) / STAGE.SPIN), want = m.t * spt;
    const dur = m.d ? Math.max(need, m.d * spt) : need, start = Math.max(m.d ? want : want - dur, free);
    if (dur > 1e-6) segs.push({ a: start, b: start + dur, from: cur, to: { x: m.x, y: m.y, r: m.r }, l: m.l }); cur = { x: m.x, y: m.y, r: m.r }; free = start + dur;
  }
  return { s0: { x: s0.x, y: s0.y, r: s0.r }, segs };
}
export function placeAt(path, sec) {
  let p = path.s0; for (const g of path.segs) { if (sec < g.a) break; if (sec >= g.b) { p = g.to; continue; } const u = (sec - g.a) / (g.b - g.a), k = g.l ? u : u * u * (3 - 2 * u), m = f => g.from[f] + (g.to[f] - g.from[f]) * k; p = { x: m('x'), y: m('y'), r: m('r') }; break; }
  return { x: p.x * STAGE.UNIT, z: -p.y * STAGE.UNIT, yaw: rad(180 - p.r) };
}
// 走路的腳：踩在地上的腳固定在地板上的同一點，另一隻腳跨到下一步。at(sec) → { x, z, yaw }，公尺和弧度
const HIP = 0.17, ease = t => t * t * (3 - 2 * t), foot0 = () => ({ x: 0, y: 0, z: 0, p: 0, w: 0 });
export function gait(at, sec) {
  const P = STAGE.STEP, now = at(sec), ca = Math.cos(now.yaw), sa = Math.sin(now.yaw), o = { dip: 0.02, px: 0, pz: 0, L: foot0(), R: foot0() }; let far = 0;
  const plant = (t, h) => { const q = at(t); return { x: q.x + h * Math.cos(q.yaw), z: q.z - h * Math.sin(q.yaw), yaw: q.yaw }; };
  [['L', -HIP, 0], ['R', HIP, P]].forEach(([k, h, off]) => {
    const s0 = Math.floor((sec - off) / (2 * P)) * 2 * P + off, u = sec - s0, A = plant(s0 + P / 2, h), B = plant(s0 + 2.5 * P, h); let W = A, lift = 0;
    const D = Math.hypot(B.x - A.x, B.z - A.z) + Math.abs(B.yaw - A.yaw) * 0.12;
    if (u >= P) { const v = (u - P) / P, e = ease(v); W = { x: A.x + (B.x - A.x) * e, z: A.z + (B.z - A.z) * e, yaw: A.yaw + (B.yaw - A.yaw) * e }; lift = 0.1 * Math.sin(Math.PI * v) * Math.min(1, D / 0.12); }
    const dx = W.x - now.x, dz = W.z - now.z, f = o[k]; f.x = dx * ca - dz * sa - h; f.z = dx * sa + dz * ca; f.y = lift; f.w = (W.yaw - now.yaw) * 180 / Math.PI;
    const home = plant(sec, h); far = Math.max(far, Math.hypot(W.x - home.x, W.z - home.z) + Math.abs(W.yaw - now.yaw) * 0.15, lift);
  });
  return { legs: o, w: Math.min(1, far / 0.05) }; // 站定的時候 w = 0，換回平常的腳步
}
const mixFeet = (A, B, w) => {
  if (w <= 0) return A; if (w >= 1) return B; const m = (a, b) => a + (b - a) * w, f = (a, b) => ({ x: m(a.x, b.x), y: m(a.y, b.y), z: m(a.z, b.z), p: m(a.p, b.p), w: m(a.w, b.w) }), L = f(A.L, B.L), R = f(A.R, B.R), low = Math.min(L.y, R.y);
  L.y -= low; R.y -= low; return { dip: m(A.dip, B.dip), px: m(A.px, B.px), pz: m(A.pz, B.pz), L, R };
};

/* ---------------- 一支舞 → 台上每個人某一秒的樣子 ---------------- */
const feetAt = (feet, tick) => { let f = 'bounce'; for (const c of feet || []) { if (c.t <= tick) f = c.f; else break; } return f; };
export const isStaged = d => !!((d.mv && d.mv.length) || (d.crew && d.crew.length));
// 回傳 [主角, 伴舞…]
export function cast(dance, sim) {
  const spt = 60 / dance.bpm / RULES.TPB, one = (a, s, s0, born, end) => ({ feet: a.feet, sim: s, path: runPath(a.mv, s0, spt, born), sz: a.sz || [], ef: a.ef || [], s0, born, end, spt });
  return [one(dance, sim || simulate(dance), dance.s0 ? { ...START, ...dance.s0 } : START, -Infinity, Infinity), ...(dance.crew || []).map(c => one(c, simulate({ ...dance, cues: c.cues, hcues: c.hcues }), { ...START, ...c.s0 }, c.t * spt, c.e == null ? Infinity : c.e * spt))];
}
const keyAt = (list, sec, spt, init, fields) => { // 大小和特效：0.25 秒滑順地變過去
  const o = {}; for (const f of fields) o[f] = init[f === 'v' ? 's' : f]; for (const k of list) { const u = (sec - k.t * spt) / 0.25; if (u <= 0) break; const e = ease(Math.min(1, u)); for (const f of fields) o[f] += (k[f] - o[f]) * e; } return o;
};
// base(sec) → 額外的位移 { x, z }（比賽時走到自己的位置）；k：走位範圍縮成幾倍
export function actorAt(a, sec, { base = null, k = 1 } = {}) {
  const tick = sec / a.spt, beatF = tick / RULES.TPB, at = s => { const p = placeAt(a.path, s), b = base ? base(s) : null; return { x: p.x * k + (b ? b.x : 0), z: p.z * k + (b ? b.z : 0), yaw: p.yaw + (b && b.yaw || 0) }; };
  const p0 = poseAt(a.sim, sec), pos = at(sec), g = a.path.segs.length || base ? gait(at, sec) : { w: 0 }, own = withLegs(p0.lg, footwork(feetAt(a.feet, Math.max(0, tick)), beatF));
  const sz = keyAt(a.sz, sec, a.spt, a.s0, ['v']).v / 100, ef = keyAt(a.ef, sec, a.spt, a.s0, ['c', 'b', 'g']);
  const fade = Number.isFinite(a.born) ? Math.min(1, (sec - a.born) / 0.3) : 1, out = sec > a.end ? Math.max(0, 1 - (sec - a.end) / 0.3) : 1; // 伴舞淡入、淡出
  return { pose: armsOnly(p0), gest: gestAt(a.sim, sec), legs: g.w ? mixFeet(own, g.legs, g.w) : own, ...pos, size: sz, c: ef.c, b: ef.b, g: 100 - (100 - ef.g) * Math.max(0, fade) * out, visible: sec >= a.born && out > 0 };
}
// 大螢幕現在的字、現在的燈光
const lastAt = (list, tick) => { let v = null; for (const o of list || []) { if (o.t <= tick + 1e-6) v = o; else break; } return v; };
export const sayAt = (d, tick) => { const o = lastAt(d.say, tick); return o ? o.s : ''; };
export const themeAt = (d, tick) => { const o = lastAt(d.bg, tick); return o ? o.k : '經典'; };

/* ---------------- 檢查別台電腦來的資料 ---------------- */
const num = (v, a, b, def = 0) => (Number.isFinite(+v) ? clamp(+v, a, b) : def), arr = (a, n) => (Array.isArray(a) ? a.slice(0, n) : []).filter(o => o && typeof o === 'object');
export function cleanStage(d, end, cues, feet) {
  const out = {}, ok = o => +o.t >= 0 && +o.t < end, S = STAGE;
  const keys = o => { const r = {}, mv = arr(o.mv, S.KEYS).filter(ok).map(m => ({ t: +m.t, ...(+m.d > 0 ? { d: num(m.d, 0, end) } : {}), x: num(m.x, -S.X, S.X), y: num(m.y, -S.Y, S.Y), r: num(m.r, -36000, 36000, 180), ...(m.l ? { l: 1 } : {}) })), sz = arr(o.sz, S.KEYS).filter(ok).map(m => ({ t: +m.t, v: num(m.v, ...S.SIZE, 100) })), ef = arr(o.ef, S.KEYS).filter(ok).map(m => ({ t: +m.t, c: num(m.c, -1e4, 1e4), b: num(m.b, -100, 100), g: num(m.g, 0, 100) })); if (mv.length) r.mv = mv; if (sz.length) r.sz = sz; if (ef.length) r.ef = ef; return r; };
  Object.assign(out, keys(d));
  const say = arr(d.say, 200).filter(ok).map(o => ({ t: +o.t, s: String(o.s ?? '').replace(/[\u0000-\u001f]/g, '').slice(0, S.SAY) })), bg = arr(d.bg, 200).filter(o => ok(o) && THEMES.includes(o.k)).map(o => ({ t: +o.t, k: o.k }));
  const snd = arr(d.snd, S.SND).filter(ok).map(o => SOUNDS.includes(o.k) ? { t: +o.t, k: o.k } : o.dr ? { t: +o.t, dr: num(o.dr, 1, 18, 1) | 0 } : o.n != null ? { t: +o.t, n: num(o.n, 0, 130, 60), d: num(o.d, 0.05, 16, 1), i: num(o.i, 1, 21, 1) | 0 } : null).filter(Boolean);
  if (say.length) out.say = say; if (bg.length) out.bg = bg; if (snd.length) out.snd = snd;
  const crew = arr(d.crew, S.CREW).filter(ok).map(c => { const s = c.s0 || {}; return { t: +c.t, ...(Number.isFinite(+c.e) && c.e != null ? { e: +c.e } : {}), s0: { x: num(s.x, -S.X, S.X), y: num(s.y, -S.Y, S.Y), r: num(s.r, -36000, 36000, 180), s: num(s.s, ...S.SIZE, 100), c: num(s.c, -1e4, 1e4), b: num(s.b, -100, 100), g: num(s.g, 0, 100) }, cues: cues(c.cues, 'p'), hcues: cues(c.hcues, 'g'), feet: feet(c.feet), ...keys(c) }; });
  if (crew.length) out.crew = crew; return out;
}
