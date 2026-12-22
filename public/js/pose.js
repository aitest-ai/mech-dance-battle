// 姿勢資料（PoseV2）：鏡頭的人體 3D 關鍵點 → 兩隻手臂的方向 + 上身傾斜 + 歪頭。純函式，瀏覽器與 Node 共用。
// 規格見 docs/SPEC.md 第 4 節。
//
//   la / ra   左、右上臂的方向（從肩膀指向手肘），單位向量 [x, y, z]
//   lb / rb   左、右前臂的方向（從手肘指向手腕），單位向量 [x, y, z]
//   lean      上半身左右傾斜（度），正數 = 往學生自己的左手邊
//   head      頭相對上半身左右歪（度），正數 = 往學生自己的左手邊
//   lg        （可以沒有）腿：{ d 蹲低幾公尺, l / r: [往旁邊, 抬高, 往前] 腳離站好的位置幾公尺, w 0～1 }。有拍到全身才會有；沒有就由「腳步」那一軌決定
//
// 座標是「機甲的身體」：x = 畫面右邊，y = 上，z = 往前（朝向看機甲的人）。
// l / r 指的是「學生自己」的左手、右手。機甲面對學生，像照鏡子：學生舉左手，畫面左邊那隻機甲手臂（shL）跟著舉。
// 所以學生左手往外伸 = 機甲的 la 指向 x 負的方向。
//
// 舊的 PoseV1（lu、lf、ru、rf 六個角度）還是讀得進來：normPose() 會自動換算。

export const POSE_KEYS = ['la', 'lb', 'ra', 'rb', 'lean', 'head'];
const ARMS = ['la', 'lb', 'ra', 'rb'];
export const LIMITS = Object.freeze({ lean: [-30, 30], head: [-30, 30] });
const REST_RAW = { la: [-0.2, -0.98, 0.03], lb: [-0.16, -0.93, 0.33], ra: [0.2, -0.98, 0.03], rb: [0.16, -0.93, 0.33], lean: 0, head: 0 };

// 姿勢差異的權重：上臂最重要；傾斜與歪頭的角度範圍小，所以放大後再算
export const DIST_W = Object.freeze({ la: 1, ra: 1, lb: 0.7, rb: 0.7, lean: 1.5, head: 0.9 });
const W_SUM = 3.4;

const deg = r => r * 180 / Math.PI;
const rad = d => d * Math.PI / 180;
const clamp = (v, [a, b]) => Math.max(a, Math.min(b, v));
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => Math.hypot(a[0], a[1], a[2]);
const unit = (a, fb = [0, -1, 0]) => { const n = len(a); return n > 1e-6 ? mul(a, 1 / n) : fb.slice(); };
export const angleBetween = (a, b) => deg(Math.acos(Math.max(-1, Math.min(1, dot(unit(a), unit(b))))));
const r3 = a => a.map(v => Math.round(v * 1000) / 1000);

/* ---------------- 機甲的身體：手臂不能穿過胸口和頭 ---------------- */
// 數字從機甲模型量的（以肩膀高度為 y = 0）：肩關節在 x = ±0.35，上臂 0.31、前臂 0.32
export const BODY = Object.freeze({
  sh: 0.35, L1: 0.31, L2: 0.32,
  boxes: [
    { x: [-0.27, 0.27], y: [-0.62, 0.1], z: [-0.2, 0.24] },   // 胸口和肚子
    { x: [-0.13, 0.13], y: [0.05, 0.36], z: [-0.13, 0.18] },  // 頭
  ],
  margin: 0.06,
});
const inside = p => BODY.boxes.find(b => p[0] > b.x[0] - BODY.margin && p[0] < b.x[1] + BODY.margin && p[1] > b.y[0] - BODY.margin && p[1] < b.y[1] + BODY.margin && p[2] > b.z[0] - BODY.margin && p[2] < b.z[1] + BODY.margin);
// 某隻手臂碰到身體：把手肘、手腕往前推（原本在身體後面的就往後推），直到不穿過為止
function clearArm(side, a, b) {
  const S = [side * BODY.sh, 0, 0];
  for (let k = 0; k < 14; k++) {
    const E = add(S, mul(a, BODY.L1)), H = add(E, mul(b, BODY.L2));
    const pts = [add(S, mul(a, BODY.L1 * 0.6)), E, add(E, mul(b, BODY.L2 * 0.5)), H];
    const hit = pts.findIndex(p => inside(p)); if (hit < 0) break;
    const back = pts[hit][2] < -0.04 && (a[2] < -0.1 || b[2] < -0.1), dz = back ? -0.18 : 0.18;
    if (hit <= 1) a = unit([a[0], a[1], a[2] + dz]);
    b = unit([b[0], b[1], b[2] + dz]);
  }
  return [a, b];
}
export function fixBody(p) {
  const o = { ...p };
  [o.la, o.lb] = clearArm(-1, o.la, o.lb);
  [o.ra, o.rb] = clearArm(1, o.ra, o.rb);
  return o;
}

/* ---------------- 腿 ---------------- */
// 規則：至少一隻腳踩在地上（抬高 = 0）。所以每次算完都把比較低的那隻腳當成地面
export const LEG_LIMIT = Object.freeze({ x: 0.36, y: 0.5, z: 0.5, back: 0.3, dip: 0.3 });
const near0 = (v, d) => Math.abs(v) < d ? 0 : v - Math.sign(v) * d * 0.5;
const r2 = v => Math.round(v * 100) / 100;
export function normLegs(g) {
  if (!g || !Array.isArray(g.l) || !Array.isArray(g.r)) return null;
  const M = LEG_LIMIT, w = g.w == null ? 1 : clamp(+g.w || 0, [0, 1]); if (w < 0.02) return null;
  const f = v => [clamp(+v[0] || 0, [-M.x, M.x]), clamp(+v[1] || 0, [0, M.y]), clamp(+v[2] || 0, [-M.back, M.z])], l = f(g.l), r = f(g.r), low = Math.min(l[1], r[1]);
  l[1] -= low; r[1] -= low; return { d: r2(clamp(+g.d || 0, [0, M.dip])), l: l.map(r2), r: r.map(r2), w: r2(w) };
}
const lerpLegs = (a, b, t) => {
  if (!a && !b) return null; const A = a || { ...b, w: 0 }, B = b || { ...a, w: 0 }, m = (x, y) => x + (y - x) * t, v = (x, y) => x.map((q, i) => m(q, y[i])), l = v(A.l, B.l), r = v(A.r, B.r), low = Math.min(l[1], r[1]);
  const w = m(A.w ?? 1, B.w ?? 1); if (w < 0.02) return null;
  l[1] -= low; r[1] -= low; return { d: m(A.d, B.d), l, r, w };
};
const NO_LEGS = { d: 0, l: [0, 0, 0], r: [0, 0, 0] };
const legMove = (a, b) => { if (!a && !b) return 0; const A = a || NO_LEGS, B = b || NO_LEGS; return Math.max(len(sub(A.l, B.l)), len(sub(A.r, B.r)), Math.abs(A.d - B.d)); }; // 腳移動最多的那一段，幾公尺
export const armsOnly = p => { const { lg, ...o } = p; return o; };

/* ---------------- 正規化、差異、內插 ---------------- */
const fromAngles = (side, up, bend) => [[side * Math.sin(rad(up)), -Math.cos(rad(up)), 0], [side * Math.sin(rad(up + bend)), -Math.cos(rad(up + bend)), 0]];
// 任何格式（PoseV2、舊的 PoseV1、缺欄位）→ 乾淨的 PoseV2：單位向量、取三位小數、不穿過身體
export function normPose(p) {
  p = p || {};
  const o = {};
  if (!Array.isArray(p.la) && ('lu' in p || 'ru' in p)) { // 舊格式
    [o.la, o.lb] = fromAngles(-1, +p.lu || 0, +p.lf || 0);
    [o.ra, o.rb] = fromAngles(1, +p.ru || 0, +p.rf || 0);
  } else for (const k of ARMS) o[k] = unit(Array.isArray(p[k]) && p[k].length === 3 ? p[k].map(Number) : REST_RAW[k]);
  o.lean = Math.round(clamp(+p.lean || 0, LIMITS.lean)); o.head = Math.round(clamp(+p.head || 0, LIMITS.head));
  const f = fixBody(o); for (const k of ARMS) f[k] = r3(f[k]);
  const lg = normLegs(p.lg); if (lg) f.lg = lg;
  return f;
}
export const clampPose = normPose;
export const REST = Object.freeze(normPose(REST_RAW)); // 預備姿勢：手自然垂下、手肘微彎

// 兩個姿勢差多少（度）。0 = 一樣；兩隻手臂整隻轉 90 度 = 90。
export function poseDistance(a, b) {
  let s = 0; for (const k of ARMS) s += DIST_W[k] * angleBetween(a[k], b[k]);
  s += DIST_W.lean * Math.abs(a.lean - b.lean) + DIST_W.head * Math.abs(a.head - b.head);
  return s / W_SUM + 82 * legMove(a.lg, b.lg); // 一隻腳移動 30 公分 = 25 度，剛好算不同的舞步
}
// 相似度 0～1（指定動作回合用）
export const poseSimilarity = (a, b) => Math.max(0, 1 - poseDistance(a, b) / 120);

// 從一個姿勢換到另一個姿勢，轉最多的那個關節要轉幾度（決定機甲需要多少時間）
// 肩膀轉的角度 = 上臂方向變多少；手肘 = 彎曲角度變多少；前臂整體方向的變化打六折（肩膀扭轉和手肘可以同時動）
export function maxJointDelta(a, b) {
  let m = 0;
  for (const s of ['l', 'r']) {
    const ua = a[s + 'a'], fa = a[s + 'b'], ub = b[s + 'a'], fb = b[s + 'b'];
    m = Math.max(m, angleBetween(ua, ub), Math.abs(angleBetween(ua, fa) - angleBetween(ub, fb)), 0.6 * angleBetween(fa, fb));
  }
  return Math.max(m, 100 * legMove(a.lg, b.lg), 2 * Math.abs(a.lean - b.lean), 2 * Math.abs(a.head - b.head));
}

// 方向用球面內插（不會變短），角度用直線內插
function slerp(a, b, t) {
  const d = Math.max(-1, Math.min(1, dot(a, b))), w = Math.acos(d);
  if (w < 1e-4) return a.slice();
  if (Math.PI - w < 1e-3) return unit(add(mul(a, 1 - t), mul(b, t)), a); // 剛好相反：直線內插再補一點往前
  const s = Math.sin(w), k1 = Math.sin((1 - t) * w) / s, k2 = Math.sin(t * w) / s;
  return add(mul(a, k1), mul(b, k2));
}
export function lerpPose(a, b, t) {
  const o = {}; for (const k of ARMS) o[k] = slerp(a[k], b[k], t);
  o.lean = a.lean + (b.lean - a.lean) * t; o.head = a.head + (b.head - a.head) * t; const lg = lerpLegs(a.lg, b.lg, t); if (lg) o.lg = lg; return o;
}
export const smoothPose = (prev, next, k = 0.4) => lerpPose(prev, next, k);

/* ---------------- 鏡頭 → 姿勢 ---------------- */
// lm：MediaPipe 的 33 個影像關鍵點（0～1，沒有左右翻轉）；wl：同一幀的 3D 世界關鍵點（公尺，y 朝下，z 越小越靠近鏡頭）。
// 有 wl 就用 3D（分得出手在身體前面還是後面）；沒有就只用畫面上的位置。
// aspect = 影像寬 / 高。回傳 { pose, ok }；ok.l / ok.r 表示左手、右手這一幀看不看得清楚。
const VIS = 0.5;
export function fromLandmarks(lm, aspect = 4 / 3, prev = REST, wl = null) {
  const vis = i => (lm[i].visibility ?? 1);
  const P = wl ? (i => [wl[i].x, wl[i].y, wl[i].z]) : (i => [lm[i].x * aspect, lm[i].y, 0]);
  const out = { ...prev }, ok = { body: vis(11) > VIS && vis(12) > VIS, l: false, r: false };
  if (!ok.body) return { pose: normPose(out), ok };
  // 學生的身體座標：L = 往學生自己的左邊，U = 往上，F = 往前（朝鏡頭）
  const L = unit(sub(P(11), P(12)), [1, 0, 0]);
  let U = vis(23) > VIS && vis(24) > VIS ? sub(mul(add(P(11), P(12)), 0.5), mul(add(P(23), P(24)), 0.5)) : [0, -1, 0];
  U = unit(sub(U, mul(L, dot(U, L))), [0, -1, 0]);
  let F = unit(cross(L, U), [0, 0, -1]); if (F[2] > 0) F = mul(F, -1);
  // 學生的方向 → 機甲的方向（照鏡子：學生的左邊 = 畫面左邊 = x 負）
  const toMech = d => unit([-dot(d, L), dot(d, U), wl ? dot(d, F) : 0]);
  // 傾斜和歪頭用畫面上的位置算（比 3D 穩）
  const I = i => [lm[i].x * aspect, lm[i].y];
  const s2 = [I(11)[0] - I(12)[0], I(11)[1] - I(12)[1]];
  out.lean = deg(Math.atan2(s2[1], Math.abs(s2[0]) || 1e-6));
  if (vis(7) > VIS && vis(8) > VIS) { const e = [I(7)[0] - I(8)[0], I(7)[1] - I(8)[1]]; out.head = deg(Math.atan2(e[1], Math.abs(e[0]) || 1e-6)) - out.lean; }
  const arm = (sh, el, wr, key) => {
    if (vis(sh) <= VIS || vis(el) <= VIS) return false;
    out[key + 'a'] = toMech(sub(P(el), P(sh)));
    out[key + 'b'] = vis(wr) > VIS ? toMech(sub(P(wr), P(el))) : out[key + 'a'];
    return true;
  };
  ok.l = arm(11, 13, 15, 'l');
  ok.r = arm(12, 14, 16, 'r');
  const lg = wl && legsFrom(lm, P, L, F); ok.legs = !!lg; if (lg) out.lg = lg; else delete out.lg;
  return { pose: normPose(out), ok };
}

// 腿：要拍到整個人（兩隻腳踝都在畫面裡，而且上到下是髖、膝、踝）才算，不然辨識會亂猜
const LEG_H = 0.96; // 機甲髖到腳踝的長度
function legsFrom(lm, P, L, F) {
  for (const i of [23, 24, 25, 26, 27, 28]) if ((lm[i].visibility ?? 1) < 0.6 || lm[i].y > 0.99 || lm[i].y < 0.01) return null;
  const hipY = (lm[23].y + lm[24].y) / 2, foot = Math.max(lm[27].y, lm[28].y), sh = (lm[11].y + lm[12].y) / 2; if (foot - hipY < 0.6 * (hipY - sh)) return null; // 坐著或只拍到上半身
  const seg = (h, k, a) => len(sub(P(k), P(h))) + len(sub(P(a), P(k))), size = (seg(23, 25, 27) + seg(24, 26, 28)) / 2; if (!(size > 0.2)) return null;
  const Lh = unit([L[0], 0, L[2]], [1, 0, 0]), Fh = unit([F[0], 0, F[2]], [0, 0, -1]), k = LEG_H / size;
  const one = (hip, ank) => { const d = sub(P(ank), P(hip)); return [-dot(d, Lh) * k, d[1] * k, dot(d, Fh) * k]; }; // [往旁邊, 往下多長, 往前]
  const l = one(23, 27), r = one(24, 28), down = Math.max(l[1], r[1]);
  const f = v => [near0(v[0], 0.05), near0(down - v[1], 0.06), near0(v[2] * 0.8, 0.1)];
  return normLegs({ d: near0(LEG_H - down, 0.05), l: f(l), r: f(r) });
}

// 一組姿勢取平均（「記住」時用最後幾幀平均，比較穩）
export function averagePose(list) {
  const o = {}; for (const k of ARMS) o[k] = unit(list.reduce((s, p) => add(s, p[k]), [0, 0, 0]));
  o.lean = list.reduce((s, p) => s + p.lean, 0) / list.length; o.head = list.reduce((s, p) => s + p.head, 0) / list.length;
  const g = list.map(p => p.lg).filter(Boolean); // 一半以上的畫面看得到腿才算
  if (g.length * 2 > list.length) { const m = f => g.reduce((s, x) => s + f(x), 0) / g.length; o.lg = { d: m(x => x.d), l: [0, 1, 2].map(i => m(x => x.l[i])), r: [0, 1, 2].map(i => m(x => x.r[i])) }; }
  return normPose(o);
}

// 左右相反的姿勢
export function mirrorPose(p) {
  const m = v => [-v[0], v[1], v[2]], o = { la: m(p.ra), lb: m(p.rb), ra: m(p.la), rb: m(p.lb), lean: -p.lean, head: -p.head };
  if (p.lg) o.lg = { ...p.lg, l: m(p.lg.r), r: m(p.lg.l) }; return normPose(o);
}
