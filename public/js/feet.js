// 預設腳步：第幾拍時，兩隻腳和骨盆在哪裡。純函式。規格見 docs/SPEC.md 第 4.7 節。
// 回傳 { dip 骨盆往下幾公尺, px / pz 骨盆往旁邊 / 往前, L, R: { x, y, z 腳往旁邊 / 抬高 / 往前, p 腳尖往下幾度, w 腳尖往外轉幾度（正 = 畫面右） } }
// 規則：任何時候至少一隻腳平踩在地上（y = 0、p = 0），不能離地跳躍。tests 會檢查。
export const FEET_KINDS = Object.freeze({ 律動: 'bounce', 踏步: 'step', 點地: 'tap', 側踏: 'side', 踢腿: 'kick', 腳跟轉: 'heel', 弓步: 'lunge', 定格: 'still' });
const foot = () => ({ x: 0, y: 0, z: 0, p: 0, w: 0 });
const ease = t => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
export function footwork(kind, beatF) {
  const b = Math.floor(beatF), ph = beatF - b, o = { dip: 0, px: 0, pz: 0, L: foot(), R: foot() };
  const up = Math.sin(Math.min(1, ph * 1.6) * Math.PI), odd = ((b % 2) + 2) % 2, four = ((b % 4) + 4) % 4, A = odd ? o.R : o.L;
  const e = ease(ph * 1.7), go = four % 2 ? 1 - e : e, arc = Math.sin(Math.min(1, ph * 1.7) * Math.PI), F = four < 2 ? o.L : o.R, sx = four < 2 ? -1 : 1; // 兩拍一組：第 1 拍出去、第 2 拍收回來
  switch (kind) {
    case 'still': break;
    case 'step': o.dip = 0.015; A.y = 0.13 * up; break;
    case 'tap': o.dip = 0.02; A.z = 0.2 * up; A.p = 26 * up; break;
    case 'side': o.dip = 0.02 + 0.03 * arc; F.x = sx * 0.22 * go; F.y = 0.07 * arc; o.px = sx * 0.11 * go; break;
    case 'kick': o.dip = 0.02; o.pz = -0.04 * up; A.z = 0.6 * up; A.y = 0.34 * up; A.p = 18 * up; break;
    case 'heel': { const s = odd ? -1 : 1, w = 28 * (b <= 0 && ph < 1 && !odd ? e : s * (2 * e - 1)); o.dip = 0.02 + 0.02 * arc; o.L.w = o.R.w = b === 0 ? 28 * e : w; break; }
    case 'lunge': o.dip = 0.15 * go; F.z = 0.4 * go; F.y = 0.06 * arc; o.pz = 0.2 * go; break;
    default: o.dip = 0.05 * Math.sin(Math.min(1, ph * 2.2) * Math.PI);
  }
  return o;
}

// 舞步裡有腿（pose.lg）就用舞步的腿，沒有就用腳步那一軌；換來換去時照 w 慢慢混過去，而且永遠有一隻腳踩在地上
export function withLegs(lg, base) {
  if (!lg || !(lg.w > 0)) return base; const b = base || footwork('still', 0), w = Math.min(1, lg.w ?? 1), m = (x, y) => x + (y - x) * w;
  const f = (o, v) => ({ x: m(o.x, v[0]), y: m(o.y, v[1]), z: m(o.z, v[2]), p: o.p * (1 - w), w: o.w * (1 - w) }), L = f(b.L, lg.l), R = f(b.R, lg.r), low = Math.min(L.y, R.y);
  L.y -= low; R.y -= low; return { dip: m(b.dip, lg.d), px: b.px * (1 - w), pz: b.pz * (1 - w), L, R };
}
