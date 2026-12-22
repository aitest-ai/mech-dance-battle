// 舞蹈引擎與自動評分。純函式、結果固定（同一支舞每次算出來都一樣），瀏覽器與 Node 共用。
// 規格見 docs/dance/SPEC.md 第 5、7 節。這裡的數值改了，規格也要一起改。
import { maxJointDelta, lerpPose, REST, normPose } from './pose.js';
import { gestDelta, lerpGest, RELAX } from './hand.js';
import { normItem, itemDistance, clipBeats, first, last, sample } from './clip.js';

export const RULES = Object.freeze({
  TPB: 24,              // 一拍切成 24 格（可以表示 1/2、1/3、1/4、1/8 拍）
  SPEED: 240,           // 關節最快每秒轉幾度（100 BPM 時，一拍最多轉 144 度）
  HAND_SPEED: 480,      // 手指和手腕最快每秒轉幾度（比手臂快一倍）
  LAYER: 2,             // 同時用到兩軌以上（舞步、手勢、腳步），豐富度多幾分（還是最多 15）
  MIN_TRAVEL: 0.12,     // 再小的動作也要這麼多秒
  LATE_OK: 0.04,        // 誤差（慢到位 + 沒對在格線上）在這個秒數內算完全準
  LATE_ZERO: 0.30,      // 誤差超過這個秒數，這個舞步 0 分
  COVER: 0.5,           // 至少一半的拍子有舞步，節拍分數才不打折
  DISTINCT: 25,         // 兩個姿勢差異超過這個度數才算「不同舞步」
  SPREAD_FULL: 75,      // 不同舞步之間平均差這麼多度，豐富度的差異分拿滿
  BAR: 4,               // 一小節幾拍
  STILL_OK: 0.25,       // 完全沒動的小節最多佔這個比例不扣分（當成定格）
  W: { beat: 20, rich: 15, struct: 15, done: 10 },
});

const secPerTick = bpm => 60 / bpm / RULES.TPB;
export const travelSec = (a, b) => Math.max(RULES.MIN_TRAVEL, maxJointDelta(a, b) / RULES.SPEED);
export const handTravelSec = (a, b) => Math.max(RULES.MIN_TRAVEL, gestDelta(a, b) / RULES.HAND_SPEED);
// 只有手勢、還沒有擺舞步時，機甲把手舉到胸前，手勢才看得到
export const SHOW = Object.freeze(normPose({ la: [-0.1, -0.86, 0.5], lb: [0.12, 0.93, 0.34], ra: [0.1, -0.86, 0.5], rb: [-0.12, 0.93, 0.34], lean: 0, head: 0 }));

// 舞蹈資料（DanceV1）→ 每個舞步實際什麼時候出發、什麼時候到位。
//   dance = { v:1, bpm, beats, poses:[PoseV2...], cues:[{ t, p }], gests:[手勢...], hcues:[{ t, p }], feet:[{ t, f }] }
//   t：第幾格（0 = 第 1 拍的拍點，TPB = 第 2 拍…，可以有小數）；p：舞步編號（poses 的索引）
// 每個 cue 的意思是「在 t 這一格擺好」，機甲會自己提早出發。
// 同一軌一次只能做一個動作：上一個還沒到位，下一個就只能排隊，於是慢到位。舞步和手勢是兩軌，可以同時動。
function runTrack(kind, cues0, states, cur, travel, lerp, end, spt) {
  const grid = RULES.TPB / 2, spb = spt * RULES.TPB;
  const cues = (cues0 || []).filter(c => states[c.p] && c.t >= 0 && c.t < end).map((c, i) => ({ ...c, i })).sort((a, b) => a.t - b.t || a.i - b.i);
  let free = -Infinity; // free：這一軌什麼時候有空（秒）
  const moves = [];
  for (const c of cues) {
    const item = states[c.p], to = first(item), dur = travel(cur, to), want = c.t * spt;
    const start = Math.max(want - dur, free), arrive = start + dur, beats = clipBeats(item);
    const off = Math.abs(c.t - Math.round(c.t / grid) * grid) * spt; // 沒有排在拍點或半拍上：離最近的格線幾秒
    // 錄的動作：到位之後接著跳完 beats 拍。最後一拍可以被下一個動作接走，這樣「等待」剛好等於錄的拍數時，下一個才來得及到位
    moves.push({ t: c.t, p: c.p, from: moves.length ? at(kind, moves, cur, lerp, start, spb) : cur, to, start, arrive, item, beats, late: Math.max(0, arrive - want), off, err: Math.max(0, arrive - want) + off });
    cur = last(item); free = arrive + Math.max(0, beats - 1) * spb;
  }
  return moves;
}
// 某一秒的樣子
function at(kind, moves, p, lerp, sec, spb) {
  for (const m of moves) {
    if (sec < m.start) break;
    if (sec >= m.arrive) { p = m.beats ? sample(kind, m.item, (sec - m.arrive) / spb) : m.to; continue; }
    const k = (sec - m.start) / (m.arrive - m.start), e = k * k * (3 - 2 * k);
    return lerp(m.from, m.to, e);
  }
  return p;
}
export function simulate(dance) {
  const spt = secPerTick(dance.bpm), end = dance.beats * RULES.TPB;
  const rest = (dance.hcues || []).length ? SHOW : REST;
  const moves = runTrack('body', dance.cues, dance.poses.map(p => normItem('body', p)), rest, travelSec, lerpPose, end, spt);
  const hmoves = runTrack('hand', dance.hcues, (dance.gests || []).map(g => normItem('hand', g)), RELAX, handTravelSec, lerpGest, end, spt);
  return { moves, hmoves, rest, spt, duration: end * spt };
}
export const poseAt = (sim, sec) => at('body', sim.moves, sim.rest, lerpPose, sec, sim.spt * RULES.TPB);
export const gestAt = (sim, sec) => at('hand', sim.hmoves, RELAX, lerpGest, sec, sim.spt * RULES.TPB);

const lateScore = late => late <= RULES.LATE_OK ? 1 : late >= RULES.LATE_ZERO ? 0 : 1 - (late - RULES.LATE_OK) / (RULES.LATE_ZERO - RULES.LATE_OK);

// 把姿勢（或手勢）分群：差異小於 DISTINCT 的當成同一個。回傳每個屬於第幾群。
function cluster(kind, list0) {
  const list = list0.map(x => normItem(kind, x)), dist = (a, b) => itemDistance(kind, a, b);
  const reps = [], group = [];
  list.forEach(p => { let g = reps.findIndex(r => dist(r, p) < RULES.DISTINCT); if (g < 0) { g = reps.length; reps.push(p); } group.push(g); });
  return { reps, group };
}
export const clusterPoses = poses => cluster('body', poses);
export const clusterGests = gests => cluster('hand', gests || []);

// 每一拍拍點上「擺著」哪一群（-1 = 還沒開始）
function heldPerBeat(beats, moves, spt, group) {
  const out = [];
  for (let b = 0; b < beats; b++) {
    const sec = b * RULES.TPB * spt + 1e-6; let g = -1;
    for (const m of moves) { if (m.arrive <= sec + RULES.LATE_ZERO) { if (m.t <= b * RULES.TPB) { const n = b - Math.round(m.t / RULES.TPB); g = m.beats && n < m.beats ? `${group[m.p]}${'₁₂₃₄'[n]}` : group[m.p]; } } } // 錄的動作每一拍都算有在動
    out.push(g);
  }
  return out;
}

export function scoreDance(dance) {
  const sim = simulate(dance), W = RULES.W, all2 = sim.moves.concat(sim.hmoves), n = all2.length; // 舞步和手勢兩軌一起算
  const mark = ms => ms.map(m => ({ t: m.t, p: m.p, lateMs: Math.round(m.late * 1000), offMs: Math.round(m.off * 1000), s: +lateScore(m.err).toFixed(2) }));
  const detail = { moves: mark(sim.moves), hmoves: mark(sim.hmoves) };
  // 一、節拍準度
  const acc = n ? all2.reduce((s, m) => s + lateScore(m.err), 0) / n : 0;
  const beatsWithCue = new Set(all2.flatMap(m => Array.from({ length: Math.max(1, m.beats) }, (_, i) => Math.floor(m.t / RULES.TPB) + i)).filter(b => b < dance.beats)).size;
  const cover = Math.min(1, beatsWithCue / (dance.beats * RULES.COVER));
  const beat = W.beat * acc * cover;
  // 二、舞步豐富度（只算有用到的舞步和手勢）
  const used = [...new Set(sim.moves.map(m => m.p))].map(i => dance.poses[i]);
  const { reps } = clusterPoses(used), hreps = clusterGests([...new Set(sim.hmoves.map(m => m.p))].map(i => dance.gests[i])).reps, distinct = reps.length + hreps.length;
  const target = Math.max(3, Math.min(8, Math.round(dance.beats / 8) + 1));
  let spread = 0, pairs = 0;
  for (let i = 0; i < reps.length; i++) for (let j = i + 1; j < reps.length; j++) { spread += itemDistance('body', reps[i], reps[j]); pairs++; }
  for (let i = 0; i < hreps.length; i++) for (let j = i + 1; j < hreps.length; j++) { spread += itemDistance('hand', hreps[i], hreps[j]); pairs++; }
  spread = pairs ? Math.min(1, spread / pairs / RULES.SPREAD_FULL) : 0;
  const tracks = (sim.moves.length ? 1 : 0) + (sim.hmoves.length ? 1 : 0) + ((dance.feet || []).some(f => f.f !== 'bounce') || used.some(p => p.lg || (p.clip && p.k.some(k => k.lg))) ? 1 : 0) + ((dance.mv || []).length || (dance.crew || []).length ? 1 : 0); // 走位或伴舞也算一種
  const rich = Math.min(W.rich, W.rich * (0.7 * Math.min(1, distinct / target) + 0.3 * spread) + (tracks >= 2 ? RULES.LAYER : 0));
  // 三、編排結構：以小節為單位，看「有重複」又「有變化」
  const all = clusterPoses(dance.poses), held = heldPerBeat(dance.beats, sim.moves, sim.spt, all.group);
  if (sim.hmoves.length) heldPerBeat(dance.beats, sim.hmoves, sim.spt, clusterGests(dance.gests).group).forEach((g, i) => { held[i] = `${held[i]}${g === -1 ? '' : String(g).replace(/^\d/, d => 'abcdefgh'[d])}`; }); // 例如 0a = 舞步 0 配手勢 a
  const bars = []; for (let b = 0; b + RULES.BAR <= dance.beats; b += RULES.BAR) bars.push(held.slice(b, b + RULES.BAR));
  const kinds = new Set(bars.map(b => b.join(','))).size, nb = bars.length;
  const x = nb > 1 ? (kinds - 1) / (nb - 1) : 0, shape = Math.max(0, Math.min(1, 3 * x, 3 * (1 - x)));
  const still = bars.filter((b, i) => b.every(v => v === b[0]) && (i === 0 || b[0] === bars[i - 1][RULES.BAR - 1])).length / (nb || 1);
  const struct = W.struct * shape * (1 - Math.max(0, still - RULES.STILL_OK));
  // 四、穩定完成：每個小節都有舞步、最後一小節有擺好收尾姿勢、沒有任何舞步慢到 0 分
  const barsWithCue = new Set(all2.flatMap(m => Array.from({ length: Math.max(1, m.beats) }, (_, i) => Math.floor((m.t / RULES.TPB + i) / RULES.BAR))).filter(b => b < nb)).size;
  const lastBarHit = all2.some(m => m.t + Math.max(0, m.beats - 1) * RULES.TPB >= (dance.beats - RULES.BAR) * RULES.TPB && lateScore(m.err) > 0);
  const missed = all2.filter(m => lateScore(m.err) === 0).length;
  const done = dance.timeout ? 0 : n ? W.done * (0.4 * (nb ? barsWithCue / nb : 0) + 0.2 * (lastBarHit ? 1 : 0) + 0.4 * (1 - missed / n)) : 0;
  const r1 = v => Math.round(v * 10) / 10;
  Object.assign(detail, { accuracy: +acc.toFixed(3), cover: +cover.toFixed(2), distinct, tracks, target, spread: +spread.toFixed(2), bars: bars.map(b => b.join('')), kinds, still: +still.toFixed(2), missed });
  return { beat: r1(beat), rich: r1(rich), struct: r1(struct), done: r1(done), auto: r1(beat + rich + struct + done), max: W.beat + W.rich + W.struct + W.done, detail, sim };
}
