// 跟跳挑戰的計分（純函式）：機甲跳一支舞，學生在鏡頭前跟著做，每個舞步看像不像。規格見 docs/SPEC.md 第 7.6 節。
import { poseDistance, armsOnly, normPose } from './pose.js';
import { scoreDance, poseAt, RULES } from './score.js';

export const FOLLOW = Object.freeze({ GREAT: 30, OK: 52, EARLY: 0.3, LATE: 0.65, GAP: 1, SPEEDS: { slow: 70, normal: 100 } }); // 差幾度算「很準」「不錯」；到位前 0.3 秒到後 0.65 秒之間最像的那一刻；兩個判定至少隔幾拍

// 一支舞 → 要跟的動作清單 [{ beat, sec, pose }]。放慢時整支舞用慢的速度重新算
export function follows(dance, bpm) {
  const d = { ...dance, bpm }, result = scoreDance(d), sim = result.sim, spb = 60 / bpm, out = [];
  for (const m of sim.moves) for (let k = 0; k <= Math.max(0, m.beats - 1); k++) out.push(m.t / RULES.TPB + k); // 錄的動作每一拍看一次
  const list = [...new Set(out.map(b => Math.round(b * 2) / 2))].sort((a, b) => a - b), keep = []; for (const b of list) if (!keep.length || b - keep[keep.length - 1] >= FOLLOW.GAP) keep.push(b);
  return { dance: d, result, spb, items: keep.filter(b => b < d.beats).map(beat => ({ beat, sec: beat * spb, pose: armsOnly(normPose(poseAt(sim, beat * spb + 1e-6))) })) };
}
// 難度：一首歌要做幾個動作、每次要動多大
export function level(dance) { const f = follows(dance, FOLLOW.SPEEDS.normal), n = f.items.length; return n <= 16 ? 0 : n <= 23 ? 1 : 2; }
export const LEVEL_NAME = ['簡單', '普通', '困難'];

export class Judge {
  constructor(items) { this.items = items; this.i = 0; this.best = Infinity; this.marks = []; this.combo = this.maxCombo = 0; }
  // 每一幀呼叫：sec 歌曲的第幾秒，pose 學生現在的姿勢（沒看到人就 null）。有動作判定完就回傳 'great' | 'ok' | 'miss'
  tick(sec, pose) {
    const it = this.items[this.i]; if (!it || sec < it.sec - FOLLOW.EARLY) return null;
    const next = this.items[this.i + 1], end = Math.min(it.sec + FOLLOW.LATE, next ? next.sec - FOLLOW.EARLY + 0.15 : Infinity);
    if (pose && sec <= end) this.best = Math.min(this.best, poseDistance(armsOnly(pose), it.pose));
    if (sec < end && this.best > 12) return null;
    const m = this.best <= FOLLOW.GREAT ? 'great' : this.best <= FOLLOW.OK ? 'ok' : 'miss';
    this.marks.push(m); this.combo = m === 'miss' ? 0 : this.combo + 1; this.maxCombo = Math.max(this.maxCombo, this.combo); this.i++; this.best = Infinity; return m;
  }
  get score() { const n = this.items.length; return n ? Math.round(this.marks.reduce((s, m) => s + (m === 'great' ? 1 : m === 'ok' ? 0.6 : 0), 0) / n * 100) : 0; }
  get stars() { const s = this.score; return s >= 85 ? 3 : s >= 60 ? 2 : s >= 30 ? 1 : 0; }
}
