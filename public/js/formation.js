// 隊形（純函式）：內建隊形、自己設計的隊形、隊形變換時誰走去哪、伴舞怎麼跟著主角跳。規格見 docs/SPEC.md 第 6.3 節。
// 座標和 stagecraft.js 一樣：x 左右、y 前後（後面是正的）。第 0 個位置永遠是主角。
import { normItem } from './clip.js';
import { mirrorPose } from './pose.js';
import { mirrorGest } from './hand.js';

export const TEAM = Object.freeze({ MAX: 6, D: 100, WAVE: 0.5, ENTER: 2, FIT: [235, 172], NEAR: 55 }); // 最多 6 台伴舞；標準間隔 100 點；一個接一個時每台晚半拍；進場走 2 拍；離多近會撞到
const TPB = 24, side = i => (i % 2 ? -1 : 1) * Math.ceil(i / 2); // 0, -1, 1, -2, 2, -3, 3
const ring = (n, r, sx = 1) => Array.from({ length: n }, (_, i) => { const a = i * 2 * Math.PI / n; return [r * sx * Math.sin(a), -r * Math.cos(a)]; });
const BUILT = {
  一字: n => Array.from({ length: n }, (_, i) => [side(i) * 100, 0]),
  箭頭: n => Array.from({ length: n }, (_, i) => [side(i) * 88, Math.abs(side(i)) * 78 - 70]),
  V字: n => Array.from({ length: n }, (_, i) => [side(i) * 88, 70 - Math.abs(side(i)) * 78]),
  圓形: n => (n < 3 ? [[-55, 0], [55, 0]].slice(0, n) : ring(n, Math.max(95, n * 21), 1.15)),
  兩排: n => { const f = Math.ceil(n / 2) - (n % 2 && n > 1 ? 1 : 0) || 1, b = n - f, odd = f % 2; return [...Array.from({ length: f }, (_, i) => [odd ? side(i) * 110 : (i % 2 ? -1 : 1) * (55 + 110 * Math.floor(i / 2)), -55]), ...Array.from({ length: b }, (_, i) => [(i - (b - 1) / 2) * 110, 60])]; },
  斜線: n => Array.from({ length: n }, (_, i) => [side(i) * 74, -side(i) * 48]),
  縱隊: n => Array.from({ length: n }, (_, i) => [0, -120 + i * Math.min(70, 290 / Math.max(1, n - 1))]),
  散開: n => [[0, -60], [-165, 40], [160, 70], [-90, 135], [105, -20], [15, 110], [-120, -95]].slice(0, n),
};
export const FORMS = Object.keys(BUILT), MINE = [1, 2, 3, 4].map(i => `我的隊形 ${i}`), MODES = ['一起', '一個接一個', '左右相反'];
const clamp = (v, m) => Math.max(-m, Math.min(m, v)), r1 = v => Math.round(v * 10) / 10 || 0;
export const cleanForm = f => (f && Array.isArray(f.p) && f.p.length === TEAM.MAX + 1 && f.p.every(q => Array.isArray(q) && q.every(Number.isFinite)) ? { p: f.p.map(q => [clamp(Math.round(q[0]), 240), clamp(Math.round(q[1]), 180)]) } : null);

// 隊形 → 每台機甲的位置。s：{ form, n 伴舞幾台, cx, cy 整隊中心, rot 轉幾度, gap 間距倍率 }；超出舞台就整隊縮小
export function slots(s, mine = []) {
  const n = s.n + 1, k = MINE.indexOf(s.form), raw = k >= 0 ? (mine[k] ? mine[k].p.slice(0, n) : BUILT.一字(n)) : (BUILT[s.form] || BUILT.一字)(n), a = (s.rot || 0) * Math.PI / 180, c = Math.cos(a), q = Math.sin(a);
  let p = raw.map(([x, y]) => [(x * c + y * q) * s.gap, (y * c - x * q) * s.gap]);
  const fit = Math.min(1, ...p.flatMap(([x, y]) => [Math.abs(x) > 1 ? TEAM.FIT[0] / Math.abs(x) : 1, Math.abs(y) > 1 ? TEAM.FIT[1] / Math.abs(y) : 1])); p = p.map(([x, y]) => [x * fit, y * fit]);
  const mx = i => Math.max(...p.map(v => v[i])), mn = i => Math.min(...p.map(v => v[i])), ox = Math.max(-TEAM.FIT[0] - mn(0), Math.min(TEAM.FIT[0] - mx(0), s.cx)), oy = Math.max(-TEAM.FIT[1] - mn(1), Math.min(TEAM.FIT[1] - mx(1), s.cy)); // 整隊移到邊邊時不會有人掉出去
  return p.map(([x, y]) => [r1(x + ox), r1(y + oy)]);
}
// 誰走去哪個位置：先避開路上會撞到的走法，再選大家走最短的。lead：[主角從, 主角到]，主角固定去第 0 個位置
export function assign(from, to, lead = null) {
  const n = from.length, D = from.map(a => to.map(b => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2));
  const hit = (a, b, c, d) => { const px = a[0] - c[0], py = a[1] - c[1], vx = b[0] - d[0] - px, vy = b[1] - d[1] - py, vv = vx * vx + vy * vy, u = vv ? Math.max(0, Math.min(1, -(px * vx + py * vy) / vv)) : 0, m = Math.hypot(px + vx * u, py + vy * u); return m < TEAM.NEAR + 10 ? (TEAM.NEAR + 10 - m) ** 2 * 400 : 0; }; // 兩個人同時走，最近的時候差多遠
  let best = null, min = Infinity; const used = Array(n).fill(false), cur = [];
  const go = (i, sum) => { if (sum >= min) return; if (i === n) { min = sum; best = cur.slice(); return; } for (let j = 0; j < n; j++) if (!used[j]) { let c = sum + D[i][j] + (lead ? hit(from[i], to[j], ...lead) : 0); for (let k = 0; k < i && c < min; k++) c += hit(from[i], to[j], from[k], to[cur[k]]); used[j] = true; cur.push(j); go(i + 1, c); cur.pop(); used[j] = false; } };
  go(0, 0); return best || [];
}
const mirrorItem = (kind, x) => { const f = kind === 'body' ? mirrorPose : mirrorGest; return normItem(kind, x.clip ? { clip: x.clip, k: x.k.map(f) } : f(x)); };

// events：[{ t, d, k: 'n' | 'form' | 'go' | 'spin' | 'gap' | 'mode', v, w }]（格）；lead：主角的 { cues, hcues, feet }
// 回傳 { crew 伴舞, ops 主角要跟著走的位置, poses, gests（左右相反時會多出鏡像的舞步）}
export function buildTeam(events, lead, poses, gests, beats, mine = [], room = TEAM.MAX) {
  const S = { form: '一字', n: 0, cx: 0, cy: 0, rot: 0, gap: 1 }, ops = [], team = [], all = [], end = beats * TPB, ev = events.map((e, i) => [e, i]).sort((a, b) => a[0].t - b[0].t || a[1] - b[1]).map(x => x[0]).filter(e => e.t < end), modes = [], order = []; let L = [0, 0];
  const mark = t => order.push({ t, x: [L[0], ...team.map(m => m.p[0])], who: [null, ...team] });
  for (let i = 0; i < ev.length;) {
    const t = ev[i].t, now = []; while (i < ev.length && ev[i].t === t) now.push(ev[i++]); let d = 0, spin = 0, moved = false; const old = S.n;
    for (const e of now) {
      if (e.k === 'n') { S.n = Math.max(0, Math.min(room, Math.round(e.v))); moved = moved || S.n !== old; } else if (e.k === 'form') { S.form = e.v; moved = true; d = Math.max(d, e.d || 0); } else if (e.k === 'go') { S.cx = clamp(e.v, 240); S.cy = clamp(e.w, 180); moved = true; d = Math.max(d, e.d || 0); }
      else if (e.k === 'gap') { S.gap = Math.max(0.6, Math.min(1.6, e.v / 100)); moved = true; d = Math.max(d, TPB); } else if (e.k === 'spin') { spin += e.v; d = Math.max(d, e.d || 0); } else if (e.k === 'mode') modes.push({ t, m: e.v });
    }
    while (team.length > S.n) team.pop().e = t;
    const place = (at, dur, lin) => {
      const P = slots(S, mine), hold = lin ? team.map(m => m.s) : assign(team.map(m => m.p), P.slice(1, team.length + 1), [L, P[0]]), rest = P.slice(1).map((q, j) => ({ q, j })).filter(o => !hold.includes(o.j)); // m.s：站在第幾個位置，繞圈時才不會換來換去
      const x = lin ? { l: 1 } : {}; if (L[0] !== P[0][0] || L[1] !== P[0][1] || dur) ops.push({ t: at, k: 'xy', v: P[0][0], w: P[0][1], ...(dur ? { d: dur } : {}), ...x }); L = P[0];
      team.forEach((m, j) => { const q = P[1 + hold[j]]; m.s = hold[j]; if (q[0] !== m.p[0] || q[1] !== m.p[1]) { m.mv.push({ t: at, ...(dur ? { d: dur } : {}), x: q[0], y: q[1], r: 180, ...x }); m.p = q; } });
      for (const { q, j } of rest) { // 新加入：音樂一開始就站好；中途加入就從旁邊走進來
        if (team.length >= S.n) break; const late = at > 0, m = { t: at, s0: { x: late ? (q[0] < 0 ? -240 : 240) : q[0], y: late ? 150 : q[1], r: 180, s: 100, c: 0, b: 0, g: 0 }, mv: late ? [{ t: at, d: TEAM.ENTER * TPB, x: q[0], y: q[1], r: 180 }] : [], p: q, s: j }; team.push(m); all.push(m);
      }
    };
    if (S.n > old && !moved) moved = true;
    if (moved && (S.n || old || now.some(e => e.k === 'go'))) place(t, t > 0 ? d || (S.n !== old ? TEAM.ENTER * TPB : 0) : 0);
    if (spin && S.n) { const k = Math.max(1, Math.ceil(Math.abs(spin) / 20)), r0 = S.rot; for (let j = 1; j <= k; j++) { S.rot = r0 + spin * j / k; place(t + d * (j - 1) / k, d / k, true); } }
    mark(t);
  }
  // 伴舞的舞步：照主角的順序，依「跟法」晚一點或左右相反
  const P2 = poses.slice(), G2 = (gests || []).slice(), mir = { p: new Map(), g: new Map() }, flip = (kind, i) => { const M = kind === 'body' ? mir.p : mir.g, A = kind === 'body' ? P2 : G2; if (!M.has(i)) { A.push(mirrorItem(kind, A[i])); M.set(i, A.length - 1); } return M.get(i); };
  const modeAt = t => { let v = '一起'; for (const o of modes) if (o.t <= t) v = o.m; return v; }, rowAt = t => { let v = null; for (const o of order) if (o.t <= t) v = o; return v; };
  const copy = (list, kind, m) => {
    const out = []; let pre = null;
    for (const c of list || []) {
      const row = rowAt(c.t), mode = modeAt(c.t), j = row ? row.who.indexOf(m) : -1; let t = c.t, p = c.p;
      if (j > 0 && mode === '一個接一個') { const s = row.x.map((x, q) => [x, q]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(a => a[1]), same = row.x.every(x => Math.abs(x - row.x[0]) < 1); t += (same ? j : Math.abs(s.indexOf(j) - s.indexOf(0))) * TEAM.WAVE * TPB; } // 從主角往兩邊傳出去
      if (j > 0 && mode === '左右相反' && row.x[j] > row.x[0] + 1) p = flip(kind, p);
      if (t < m.t) { pre = { t: m.t, p }; continue; } if (t >= (m.e ?? end) || t >= end) continue; out.push({ t: Math.round(t * 100) / 100, p });
    }
    if (pre && !(out[0] && out[0].t === m.t)) out.unshift(pre); return out.sort((a, b) => a.t - b.t);
  };
  const crew = all.filter(m => m.e == null || m.e > m.t).map(m => { const o = { t: m.t, ...(m.e != null ? { e: m.e } : {}), s0: m.s0, cues: copy(lead.cues, 'body', m), feet: [] }, h = copy(lead.hcues, 'hand', m); if (h.length) o.hcues = h; let f0 = null; for (const f of lead.feet || []) { if (f.t <= m.t) f0 = { t: m.t, f: f.f }; else if (f.t < (m.e ?? end)) o.feet.push(f); } if (f0) o.feet.unshift(f0); if (m.mv.length) o.mv = m.mv.map(v => ({ ...v, t: Math.round(v.t * 100) / 100, ...(v.d ? { d: Math.round(v.d * 100) / 100 } : {}) })); return o; });
  return { crew, ops, poses: P2, gests: G2 };
}
