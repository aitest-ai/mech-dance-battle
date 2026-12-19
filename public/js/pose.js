// 姿勢資料（PoseV1）：鏡頭的人體關鍵點 → 六個角度。純函式，瀏覽器與 Node 共用。
// 規格見 docs/dance/SPEC.md 第 4 節。角度單位一律是「度」，存檔時取整數。
//
//   lu / ru  上臂抬起角度：0 = 垂在身體旁，90 = 向外平舉，180 = 舉到頭頂，負數 = 往身體內側交叉
//   lf / rf  前臂相對上臂的彎曲：0 = 伸直，正數 = 往「抬起的方向」彎（例如平舉再把手往上彎是 +90）
//   lean     上半身左右傾斜，正數 = 往學生自己的左手邊
//   head     頭左右歪（相對於上半身），正數 = 往學生自己的左手邊
//
// l / r 指的是「學生自己」的左手、右手。機甲面對學生，像照鏡子：學生舉左手，畫面左邊那隻機甲手臂跟著舉。
// 機甲模型裡，畫面左邊的手臂關節叫 shL / elL（見 js/rig.js），所以 l → shL、r → shR，直接對應。

export const POSE_KEYS = ['lu', 'lf', 'ru', 'rf', 'lean', 'head'];
export const REST = Object.freeze({ lu: 12, lf: 8, ru: 12, rf: 8, lean: 0, head: 0 });
export const LIMITS = Object.freeze({ lu: [-40, 200], ru: [-40, 200], lf: [-150, 150], rf: [-150, 150], lean: [-30, 30], head: [-30, 30] });

// 姿勢差異的權重：上臂最重要；傾斜與歪頭的角度範圍小，所以放大後再算
export const DIST_W = Object.freeze({ lu: 1, ru: 1, lf: 0.7, rf: 0.7, lean: 1.5, head: 0.9 });
const W_SUM = 3.4; // 只算手臂四項的權重和，讓「兩手都差 X 度」剛好等於 X

export const wrap = d => { d = ((d + 180) % 360 + 360) % 360 - 180; return d === -180 ? 180 : d; };
const clamp = (v, [a, b]) => Math.max(a, Math.min(b, v));
const deg = r => r * 180 / Math.PI;

export function clampPose(p) {
  const o = {}; for (const k of POSE_KEYS) o[k] = Math.round(clamp(+p[k] || 0, LIMITS[k])); return o;
}

// 兩個姿勢差多少（度）。0 = 一樣；兩隻上臂都差 90 度 ≈ 53。
export function poseDistance(a, b) {
  let s = 0; for (const k of POSE_KEYS) s += DIST_W[k] * Math.abs(a[k] - b[k]); return s / W_SUM;
}
// 相似度 0～1（指定動作回合用）
export const poseSimilarity = (a, b) => Math.max(0, 1 - poseDistance(a, b) / 90);

// 從一個姿勢換到另一個姿勢，轉最多的那個關節要轉幾度（決定機甲需要多少時間）
export function maxJointDelta(a, b) {
  let m = 0; for (const k of POSE_KEYS) m = Math.max(m, Math.abs(a[k] - b[k]) * (k === 'lean' || k === 'head' ? 2 : 1)); return m;
}

export function lerpPose(a, b, t) {
  const o = {}; for (const k of POSE_KEYS) o[k] = a[k] + (b[k] - a[k]) * t; return o;
}

// MediaPipe Pose 的 33 個關鍵點（影像座標 0～1，沒有左右翻轉）→ 姿勢。
// aspect = 影像寬 / 高。回傳 { pose, ok }；ok.l / ok.r 表示左手、右手這一幀看不看得清楚。
const VIS = 0.5;
export function fromLandmarks(lm, aspect = 4 / 3, prev = REST) {
  const P = i => ({ x: lm[i].x * aspect, y: lm[i].y, v: lm[i].visibility ?? 1 });
  const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
  const dot = (a, b) => a.x * b.x + a.y * b.y;
  const norm = a => { const n = Math.hypot(a.x, a.y) || 1; return { x: a.x / n, y: a.y / n }; };
  const SL = P(11), SR = P(12); // 學生的左肩、右肩
  const out = { ...prev }, ok = { body: SL.v > VIS && SR.v > VIS, l: false, r: false };
  if (!ok.body) return { pose: clampPose(out), ok };
  const s = sub(SL, SR);                       // 肩線：學生右肩 → 左肩（畫面上通常是由左往右）
  let d = norm({ x: -s.y, y: s.x });           // 身體的「下」：垂直於肩線
  if (d.y < 0) d = { x: -d.x, y: -d.y };
  out.lean = deg(Math.atan2(s.y, Math.abs(s.x) || 1e-6));
  const EL = P(7), ER = P(8);
  if (EL.v > VIS && ER.v > VIS) { const e = sub(EL, ER); out.head = deg(Math.atan2(e.y, Math.abs(e.x) || 1e-6)) - out.lean; }
  const arm = (sh, el, wr, side) => {          // side：這隻手「向外」是肩線的哪一邊（+1 / -1）
    if (sh.v <= VIS || el.v <= VIS) return null;
    const o = norm({ x: s.x * side, y: s.y * side });
    const u = sub(el, sh); let up = deg(Math.atan2(dot(u, o), dot(u, d)));
    if (up < -90) up += 360;             // 舉過頭頂再往內：當成 180 度以上，不要跳到負數
    let bend = 0;
    if (wr.v > VIS) { const f = sub(wr, el); bend = wrap(deg(Math.atan2(dot(f, o), dot(f, d))) - up); }
    return [up, bend];
  };
  const a1 = arm(SL, P(13), P(15), 1);   // 學生左手
  const a2 = arm(SR, P(14), P(16), -1);  // 學生右手
  if (a1) { out.lu = a1[0]; out.lf = a1[1]; ok.l = true; }
  if (a2) { out.ru = a2[0]; out.rf = a2[1]; ok.r = true; }
  return { pose: clampPose(out), ok };
}

// 即時跟隨用的平滑（指數移動平均）
export function smoothPose(prev, next, k = 0.4) {
  const o = {}; for (const key of POSE_KEYS) o[key] = prev[key] + (next[key] - prev[key]) * k; return o;
}
