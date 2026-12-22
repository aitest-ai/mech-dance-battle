// 錄一小段（ClipV1）：連續動作存成一個舞步或手勢。純函式，瀏覽器與 Node 共用。規格見 docs/SPEC.md 第 4.6 節。
//   定格：直接是一個姿勢或手勢
//   一小段：{ clip: 2 或 4（幾拍）, k: [每 1/4 拍一格，共 clip × 4 + 1 格] }
import { normPose, lerpPose, averagePose, poseDistance, maxJointDelta } from './pose.js';
import { normGest, lerpGest, averageGest, gestDistance, gestDelta } from './hand.js';

export const KPB = 4; // 一拍存幾格
export const KINDS = {
  body: { norm: normPose, lerp: lerpPose, avg: averagePose, dist: poseDistance, turn: maxJointDelta },
  hand: { norm: normGest, lerp: lerpGest, avg: averageGest, dist: gestDistance, turn: gestDelta },
};
export const clipBeats = x => (x && x.clip) || 0;
export const first = x => x.clip ? x.k[0] : x;
export const last = x => x.clip ? x.k[x.k.length - 1] : x;
export function normItem(kind, x) {
  if (!x) return null; const K = KINDS[kind];
  if (!x.clip) return K.norm(x);
  const clip = x.clip === 4 ? 4 : 2, n = clip * KPB + 1, k = (Array.isArray(x.k) ? x.k : []).slice(0, n).map(K.norm);
  if (!k.length) return null; while (k.length < n) k.push(k[k.length - 1]);
  return { clip, k };
}
// 這一段跳到第 b 拍（0～clip）時的樣子
export function sample(kind, x, b) {
  if (!x.clip) return x; const f = Math.max(0, Math.min(x.k.length - 1, b * KPB)), i = Math.min(x.k.length - 2, Math.floor(f));
  return KINDS[kind].lerp(x.k[i], x.k[i + 1], f - i);
}
// 差多少度：整段平均。再加上「動的幅度差多少」，不然揮手會被當成手舉著不動
export function itemDistance(kind, a, b) {
  const D = KINDS[kind].dist; if (!a.clip && !b.clip) return D(a, b);
  const d = Array.from({ length: 9 }, (_, i) => D(sample(kind, a, (a.clip || 0) * i / 8), sample(kind, b, (b.clip || 0) * i / 8)));
  return d.reduce((s, v) => s + v, 0) / 9 + 0.8 * Math.abs(motion(kind, a) - motion(kind, b));
}
// 這一段動了多少（跟開頭比，轉最多的關節轉了幾度）
export const motion = (kind, x) => x.clip ? Math.max(...x.k.map(p => KINDS[kind].turn(x.k[0], p))) : 0;

// 錄到的畫面 [{ t: 毫秒, v }] → 一小段。t0：第 1 拍的時間；spb：一拍幾毫秒。畫面斷掉超過一拍就回傳 null
export function makeClip(kind, samples, t0, spb, clip) {
  const K = KINDS[kind], end = t0 + clip * spb; let list = samples.filter(s => s.t > t0 - spb / 2 && s.t < end + spb / 2);
  if (list.length < 3) return null;
  let prev = t0; for (const s of list) { if (s.t - prev > spb) return null; prev = Math.max(prev, s.t); } if (end - prev > spb) return null;
  if (kind === 'hand') { // 偶爾有一格沒抓到手：用最近的補；整段大多沒出現的那隻手就當作沒有
    list = list.map(s => ({ t: s.t, v: { ...s.v } }));
    for (const side of ['l', 'r']) { const src = list.map((s, i) => s.v[side] ? i : -1).filter(i => i >= 0), keep = src.length >= list.length * 0.4, vals = list.map(s => s.v[side]); list.forEach((s, i) => { s.v[side] = keep ? vals[src.reduce((a, j) => Math.abs(j - i) < Math.abs(a - i) ? j : a, src[0])] : null; }); }
  }
  const k = []; for (let i = 0; i <= clip * KPB; i++) {
    const t = t0 + i * spb / KPB, near = list.filter(s => Math.abs(s.t - t) <= spb / KPB / 2);
    if (near.length) { k.push(K.avg(near.map(s => s.v))); continue; }
    const a = list.filter(s => s.t <= t).pop(), b = list.find(s => s.t > t); k.push(K.norm(!a ? b.v : !b ? a.v : K.lerp(a.v, b.v, (t - a.t) / (b.t - a.t))));
  }
  return normItem(kind, { clip, k });
}
