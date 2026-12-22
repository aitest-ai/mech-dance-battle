// 手勢資料（HandV1）：鏡頭的手部 3D 關鍵點 → 五根手指彎多少、張多開、手掌朝哪裡。純函式，瀏覽器與 Node 共用。
// 規格見 docs/SPEC.md 第 4.5 節。
//
//   一個手勢 = { l: 手 | null, r: 手 | null }，l / r 是「學生自己」的左手、右手（null = 沒拍到，機甲那隻手自然放鬆）
//   手 = { c: [拇, 食, 中, 無名, 小]，每根 0（伸直）～1（握緊）
//          s: 0～1 手指張多開
//          a: 手的方向（手腕 → 中指根），單位向量；n: 手心朝向，單位向量 }
// a、n 的座標跟 pose.js 一樣：x = 畫面右邊、y = 上、z = 朝向看機甲的人；而且是「前臂直直往上舉」時的方向。
// 前臂朝別的方向時，用 aim() 跟著前臂轉，所以同一個手勢可以配任何舞步。

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => Math.hypot(a[0], a[1], a[2]);
const unit = (a, fb = [0, 1, 0]) => { const n = len(a); return n > 1e-6 ? mul(a, 1 / n) : fb.slice(); };
const c01 = v => Math.max(0, Math.min(1, v));
const deg = r => r * 180 / Math.PI, rad = d => d * Math.PI / 180;
const ang = (a, b) => deg(Math.acos(Math.max(-1, Math.min(1, dot(unit(a), unit(b))))));
const r3 = v => Math.round(v * 1000) / 1000;
const slerp = (a, b, t) => { const w = Math.acos(Math.max(-1, Math.min(1, dot(a, b)))); if (w < 1e-4) return a.slice(); if (Math.PI - w < 1e-2) { const m = unit(cross(a, Math.abs(a[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])); return add(mul(a, Math.cos(t * Math.PI)), mul(m, Math.sin(t * Math.PI))); } const s = Math.sin(w); return add(mul(a, Math.sin((1 - t) * w) / s), mul(b, Math.sin(t * w) / s)); };
const UP = [0, 1, 0], MAX_WRIST = 70;

/* ---------------- 鏡頭 → 手勢 ---------------- */
const CHAIN = [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]];
// 每根手指的「彎曲量」原始值：四指是三個關節彎的角度加起來；拇指是指尖離小指根多近（用手掌寬度當單位）
export function rawCurls(w) {
  const P = i => [w[i].x, w[i].y, w[i].z], out = [];
  const palm = len(sub(P(5), P(17))) || 1e-6;
  out.push(-len(sub(P(4), P(17))) / palm * 100);
  for (let f = 1; f < 5; f++) { const [a, b, c, d] = CHAIN[f].map(P), v = [sub(a, P(0)), sub(b, a), sub(c, b), sub(d, c)]; out.push(ang(v[0], v[1]) + ang(v[1], v[2]) + ang(v[2], v[3])); }
  return out;
}
export const CURL_CAL = Object.freeze({ open: [-185, 28, 26, 24, 24], fist: [-85, 185, 200, 205, 205] }); // 用真人照片量的預設值；定位時換成學生自己的手

// 一隻手。w：21 個關鍵點，用「畫面座標換成像素」（x × 寬、y × 高、z × 寬）。實測比 MediaPipe 的 3D 世界座標穩：
// 真人照片裡張開的手，世界座標會誤判成食指彎了一半，畫面座標不會。
// side：'l' / 'r'（學生自己的手）；mirror：畫面有沒有左右翻轉顯示
export const toPixels = (lm, w, h) => lm.map(p => ({ x: p.x * w, y: p.y * h, z: p.z * w }));
export function readHand(wl, side, mirror = true, cal = CURL_CAL) {
  const mx = mirror ? -1 : 1, P = i => [mx * wl[i].x, -wl[i].y, -wl[i].z];
  const raw = rawCurls(wl), c = raw.map((v, i) => c01((v - cal.open[i]) / (cal.fist[i] - cal.open[i])));
  const a = unit(sub(P(9), P(0)));
  // 手心朝向：食指根、小指根和手腕決定的平面。機甲畫面左邊那隻手的拇指在哪一側是固定的，所以正負號看 side
  let n = cross(sub(P(5), P(0)), sub(P(17), P(0))); if (side === 'r') n = mul(n, -1);
  const sp = ang(sub(P(6), P(5)), sub(P(18), P(17))), straight = 1 - Math.max(c[1], c[2]); // 食指和中指張開的角度（比 YA 看得出來）
  const sp2 = ang(sub(P(8), P(5)), sub(P(12), P(9)));
  return normHand({ c, s: straight > 0.5 ? Math.max(c01((sp - 8) / 32) * (c[4] < 0.5 ? 1 : 0), c01((sp2 - 6) / 20)) : 0, a, n });
}
// 手在畫面裡多大（手腕到中指根，佔畫面短邊的比例）：自動切換模式用
export const handSize = (lm, w, h) => Math.hypot((lm[9].x - lm[0].x) * w, (lm[9].y - lm[0].y) * h) / Math.min(w, h);

/* ---------------- 正規化、差異、內插 ---------------- */
export function normHand(h) {
  if (!h) return null;
  const c = Array.from({ length: 5 }, (_, i) => r3(c01(+(h.c || [])[i] || 0)));
  let a = unit(Array.isArray(h.a) ? h.a.map(Number) : UP); const w = ang(a, UP);
  if (w > MAX_WRIST) a = unit(slerp(UP, a, MAX_WRIST / w)); // 手腕彎不了那麼多
  let n = Array.isArray(h.n) ? h.n.map(Number) : [0, 0, 1]; n = unit(sub(n, mul(a, dot(n, a))), unit(cross([1, 0, 0], a), [0, 0, 1]));
  return { c, s: r3(c01(+h.s || 0)), a: a.map(r3), n: n.map(r3) };
}
export const normGest = g => ({ l: normHand(g && g.l), r: normHand(g && g.r) });
export const RELAX = Object.freeze({ l: null, r: null });
const LOOSE = { c: [0.15, 0.2, 0.25, 0.3, 0.35], s: 0.1, a: UP, n: [0, 0, 1] };
const full = (h, other) => h ? { w: 1, ...h } : { ...LOOSE, a: other ? other.a : UP, n: other ? other.n : [0, 0, 1], w: 0 };

// 兩個手勢差多少（度）。一根手指從伸直到握緊 = 35，所以比 YA 和比 1 算不同的手勢
function handDistance(a, b) {
  if (!a && !b) return 0; const x = full(a, b), y = full(b, a);
  return 35 * x.c.reduce((s, v, i) => s + Math.abs(v - y.c[i]), 0) + 12 * Math.abs(x.s - y.s) + 0.4 * ang(x.a, y.a) + 0.4 * ang(x.n, y.n);
}
export const gestDistance = (a, b) => Math.min(180, handDistance(a.l, b.l) + handDistance(a.r, b.r));
// 換手勢時轉最多的地方要轉幾度
export function gestDelta(a, b) {
  let m = 0; for (const k of ['l', 'r']) { if (!a[k] && !b[k]) continue; const x = full(a[k], b[k]), y = full(b[k], a[k]); m = Math.max(m, 120 * Math.max(...x.c.map((v, i) => Math.abs(v - y.c[i]))), ang(x.a, y.a), ang(x.n, y.n)); } return m;
}
export function lerpGest(a, b, t) {
  const o = {}; for (const k of ['l', 'r']) {
    if (!a[k] && !b[k]) { o[k] = null; continue; }
    const x = full(a[k], b[k]), y = full(b[k], a[k]);
    o[k] = { c: x.c.map((v, i) => v + (y.c[i] - v) * t), s: x.s + (y.s - x.s) * t, a: slerp(x.a, y.a, t), n: slerp(x.n, y.n, t), w: x.w + (y.w - x.w) * t };
    if (o[k].w < 0.01) o[k] = null;
  } return o;
}
export function averageGest(list) {
  const o = {}; for (const k of ['l', 'r']) {
    const hs = list.map(g => g[k]).filter(Boolean); if (hs.length < list.length / 2) { o[k] = null; continue; }
    o[k] = { c: [0, 1, 2, 3, 4].map(i => hs.reduce((s, h) => s + h.c[i], 0) / hs.length), s: hs.reduce((s, h) => s + h.s, 0) / hs.length, a: hs.reduce((s, h) => add(s, h.a), [0, 0, 0]), n: hs.reduce((s, h) => add(s, h.n), [0, 0, 0]) };
  } return normGest(o);
}

/* ---------------- 手勢 + 前臂方向 → 手真正的方向 ---------------- */
// 前臂方向 b：先在畫面平面裡轉，再往前後倒。這樣手心朝觀眾的手勢，手臂擺到哪裡都還是朝觀眾
export function aim(h, b) {
  const xy = Math.hypot(b[0], b[1]), k = c01((xy - 0.05) / 0.2), th = Math.atan2(b[0], b[1]) * k, ph = Math.asin(Math.max(-1, Math.min(1, b[2])));
  const R = v => { const y = v[1] * Math.cos(ph) - v[2] * Math.sin(ph), z = v[1] * Math.sin(ph) + v[2] * Math.cos(ph); return [v[0] * Math.cos(th) + y * Math.sin(th), -v[0] * Math.sin(th) + y * Math.cos(th), z]; };
  return { a: R(h.a), n: R(h.n) };
}

/* ---------------- 手指骨架：3D 機甲和小圖示共用 ---------------- */
// 手的座標：y 負 = 指尖方向、x 正 = 手心、z 正 = 拇指那一側（單位是機甲的公尺）
export const FINGERS = [ // 食、中、無名、小：根部位置、三節長度、張開時往旁邊幾度
  { p: [-0.008, -0.088, 0.044], L: [0.042, 0.03, 0.025], sp: 11 }, { p: [-0.008, -0.091, 0.016], L: [0.046, 0.033, 0.026], sp: 0 },
  { p: [-0.008, -0.089, -0.012], L: [0.043, 0.031, 0.025], sp: -8 }, { p: [-0.008, -0.083, -0.038], L: [0.034, 0.025, 0.022], sp: -18 },
];
export const THUMB = { p: [0.016, -0.018, 0.046], L: [0.046, 0.036] };
export const BEND = [82, 98, 62]; // 握緊時三個關節各彎幾度
export const fingerAngles = (c, i, s) => ({ bend: BEND.map(b => rad(b * c)), side: rad(FINGERS[i].sp * s * (1 - c)) });
export const thumbDirs = c => [unit(add(mul([0.12, -0.6, 0.79], 1 - c), mul([0.78, -0.6, -0.15], c))), unit(add(mul([0.05, -0.78, 0.62], 1 - c), mul([0.25, -0.35, -0.9], c)))];
// 小圖示用：回傳 { wrist, palm:[四角], fingers:[[點…]×5] }，座標是畫面上的 [x, y, z]（前臂往上）
export function handPoints(h, side) {
  const sx = side === 'l' ? 1 : -1, Y = mul(h.a, -1), X = h.n, Z = mul(cross(X, Y), sx); // 兩隻手互為鏡像
  const W = v => add(add(mul(X, v[0]), mul(Y, v[1])), mul(Z, v[2]));
  const fingers = FINGERS.map((F, i) => {
    const { bend, side: sd } = fingerAngles(h.c[i + 1], i, h.s); let p = F.p.slice(), th = 0; const pts = [W(p)];
    F.L.forEach((L, k) => { th += bend[k]; const d = [Math.sin(th), -Math.cos(th) * Math.cos(sd), Math.cos(th) * Math.sin(sd)]; p = add(p, mul(d, L)); pts.push(W(p)); }); return pts;
  });
  const [d1, d2] = thumbDirs(h.c[0]), t1 = add(THUMB.p, mul(d1, THUMB.L[0]));
  fingers.unshift([W(THUMB.p), W(t1), W(add(t1, mul(d2, THUMB.L[1])))]);
  return { wrist: W([0, 0.01, 0]), palm: [[0, 0, 0.034], [0, -0.09, 0.05], [0, -0.085, -0.044], [0, 0, -0.03]].map(W), fingers };
}

/* ---------------- 自動切換模式 ---------------- */
// 看畫面裡的手多大：手很大 = 手部特寫。要穩定一段時間才切換，走動或手晃過鏡頭不會亂跳
export const VIEW = Object.freeze({ IN: 0.16, IN_BODY: 0.22, OUT: 0.11, HOLD_IN: 900, HOLD_OUT: 1800 });
export function nextMode(st, now, { size = 0, body = false }) {
  const want = st.mode === 'hand' ? (size < VIEW.OUT ? 'body' : 'hand') : (size > (body ? VIEW.IN_BODY : VIEW.IN) ? 'hand' : 'body');
  if (want === st.mode) return { mode: st.mode, since: 0 };
  const since = st.since || now; return now - since >= (want === 'hand' ? VIEW.HOLD_IN : VIEW.HOLD_OUT) ? { mode: want, since: 0 } : { mode: st.mode, since };
}

// 左右相反的手勢
export const mirrorGest = g => { const m = h => h && { ...h, a: [-h.a[0], h.a[1], h.a[2]], n: [-h.n[0], h.n[1], h.n[2]] }; return normGest({ l: m(g.r), r: m(g.l) }); };
