// 舞蹈引擎與自動評分。純函式、結果固定（同一支舞每次算出來都一樣），瀏覽器與 Node 共用。
// 規格見 docs/dance/SPEC.md 第 5、7 節。這裡的數值改了，規格也要一起改。
import { poseDistance, maxJointDelta, lerpPose, REST, normPose } from './pose.js';

export const RULES = Object.freeze({
  TPB: 24,              // 一拍切成 24 格（可以表示 1/2、1/3、1/4、1/8 拍）
  SPEED: 240,           // 關節最快每秒轉幾度（100 BPM 時，一拍最多轉 144 度）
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

// 舞蹈資料（DanceV1）→ 每個舞步實際什麼時候出發、什麼時候到位。
//   dance = { v:1, bpm, beats, poses:[PoseV1...], cues:[{ t, p }], feet:[{ t, f }] }
//   t：第幾格（0 = 第 1 拍的拍點，TPB = 第 2 拍…，可以有小數）；p：舞步編號（poses 的索引）
// 每個 cue 的意思是「在 t 這一格擺好」，機甲會自己提早出發。
// 機甲一次只能做一個動作：上一個還沒到位，下一個就只能排隊，於是慢到位。
export function simulate(dance) {
  const spt = secPerTick(dance.bpm), end = dance.beats * RULES.TPB, grid = RULES.TPB / 2;
  const poses = dance.poses.map(normPose);
  const cues = dance.cues.filter(c => poses[c.p] && c.t >= 0 && c.t < end).map((c, i) => ({ ...c, i })).sort((a, b) => a.t - b.t || a.i - b.i);
  let cur = REST, free = -Infinity; // free：機甲什麼時候有空（秒）
  const moves = [];
  for (const c of cues) {
    const to = poses[c.p], dur = travelSec(cur, to), want = c.t * spt;
    const start = Math.max(want - dur, free), arrive = start + dur;
    const off = Math.abs(c.t - Math.round(c.t / grid) * grid) * spt; // 沒有排在拍點或半拍上：離最近的格線幾秒
    moves.push({ t: c.t, p: c.p, from: cur, to, start, arrive, late: Math.max(0, arrive - want), off, err: Math.max(0, arrive - want) + off });
    cur = to; free = arrive;
  }
  return { moves, spt, duration: end * spt };
}

// 某一秒機甲的姿勢（播放用）
export function poseAt(sim, sec) {
  let p = REST;
  for (const m of sim.moves) {
    if (sec < m.start) break;
    if (sec >= m.arrive) { p = m.to; continue; }
    const k = (sec - m.start) / (m.arrive - m.start), e = k * k * (3 - 2 * k);
    return lerpPose(m.from, m.to, e);
  }
  return p;
}

const lateScore = late => late <= RULES.LATE_OK ? 1 : late >= RULES.LATE_ZERO ? 0 : 1 - (late - RULES.LATE_OK) / (RULES.LATE_ZERO - RULES.LATE_OK);

// 把姿勢分群：差異小於 DISTINCT 的當成同一個舞步。回傳每個 pose 屬於第幾群。
export function clusterPoses(poses) {
  const reps = [], group = [];
  poses.map(normPose).forEach(p => { let g = reps.findIndex(r => poseDistance(r, p) < RULES.DISTINCT); if (g < 0) { g = reps.length; reps.push(p); } group.push(g); });
  return { reps, group };
}

// 每一拍拍點上機甲「擺著」哪一個舞步群（-1 = 還是預備姿勢）
function heldPerBeat(dance, sim, group) {
  const out = [];
  for (let b = 0; b < dance.beats; b++) {
    const sec = b * RULES.TPB * sim.spt + 1e-6; let g = -1;
    for (const m of sim.moves) { if (m.arrive <= sec + RULES.LATE_ZERO) { if (m.t <= b * RULES.TPB) g = group[m.p]; } }
    out.push(g);
  }
  return out;
}

export function scoreDance(dance) {
  const sim = simulate(dance), W = RULES.W, n = sim.moves.length;
  const detail = { moves: sim.moves.map(m => ({ t: m.t, p: m.p, lateMs: Math.round(m.late * 1000), offMs: Math.round(m.off * 1000), s: +lateScore(m.err).toFixed(2) })) };
  // 一、節拍準度
  const acc = n ? sim.moves.reduce((s, m) => s + lateScore(m.err), 0) / n : 0;
  const beatsWithCue = new Set(sim.moves.map(m => Math.floor(m.t / RULES.TPB))).size;
  const cover = Math.min(1, beatsWithCue / (dance.beats * RULES.COVER));
  const beat = W.beat * acc * cover;
  // 二、舞步豐富度（只算有用到的舞步）
  const used = [...new Set(sim.moves.map(m => m.p))].map(i => normPose(dance.poses[i]));
  const { reps } = clusterPoses(used);
  const target = Math.max(3, Math.min(8, Math.round(dance.beats / 8) + 1));
  let spread = 0, pairs = 0;
  for (let i = 0; i < reps.length; i++) for (let j = i + 1; j < reps.length; j++) { spread += poseDistance(reps[i], reps[j]); pairs++; }
  spread = pairs ? Math.min(1, spread / pairs / RULES.SPREAD_FULL) : 0;
  const rich = W.rich * (0.7 * Math.min(1, reps.length / target) + 0.3 * spread);
  // 三、編排結構：以小節為單位，看「有重複」又「有變化」
  const all = clusterPoses(dance.poses), held = heldPerBeat(dance, sim, all.group);
  const bars = []; for (let b = 0; b + RULES.BAR <= dance.beats; b += RULES.BAR) bars.push(held.slice(b, b + RULES.BAR));
  const kinds = new Set(bars.map(b => b.join(','))).size, nb = bars.length;
  const x = nb > 1 ? (kinds - 1) / (nb - 1) : 0, shape = Math.max(0, Math.min(1, 3 * x, 3 * (1 - x)));
  const still = bars.filter((b, i) => b.every(v => v === b[0]) && (i === 0 || b[0] === bars[i - 1][RULES.BAR - 1])).length / (nb || 1);
  const struct = W.struct * shape * (1 - Math.max(0, still - RULES.STILL_OK));
  // 四、穩定完成：每個小節都有舞步、最後一小節有擺好收尾姿勢、沒有任何舞步慢到 0 分
  const barsWithCue = new Set(sim.moves.map(m => Math.floor(m.t / RULES.TPB / RULES.BAR))).size;
  const lastBarHit = sim.moves.some(m => m.t >= (dance.beats - RULES.BAR) * RULES.TPB && lateScore(m.err) > 0);
  const missed = sim.moves.filter(m => lateScore(m.err) === 0).length;
  const done = dance.timeout ? 0 : n ? W.done * (0.4 * (nb ? barsWithCue / nb : 0) + 0.2 * (lastBarHit ? 1 : 0) + 0.4 * (1 - missed / n)) : 0;
  const r1 = v => Math.round(v * 10) / 10;
  Object.assign(detail, { accuracy: +acc.toFixed(3), cover: +cover.toFixed(2), distinct: reps.length, target, spread: +spread.toFixed(2), bars: bars.map(b => b.join('')), kinds, still: +still.toFixed(2), missed });
  return { beat: r1(beat), rich: r1(rich), struct: r1(struct), done: r1(done), auto: r1(beat + rich + struct + done), max: W.beat + W.rich + W.struct + W.done, detail, sim };
}
