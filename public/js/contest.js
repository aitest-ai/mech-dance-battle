// 賽制（純函式，Node 也能跑）：海選投票 → 八強名單 → 對決 → 頒獎。規格見 docs/SPEC.md 第 7、8 節。
// 同樣的作品、同樣的 seed 算幾次都一樣。示範同學的票也是照 seed 算出來的，不會每次重新整理就變。
import { scoreDance, poseAt, RULES } from './score.js';
import { DEMO_ENTRIES, MOVES } from './demo.js';
import { normPose, poseDistance, armsOnly } from './pose.js';
import { normItem } from './clip.js';
import { FEET_KINDS } from './feet.js';
import { cleanStage } from './stagecraft.js';

export const CONTEST = Object.freeze({ SIZE: 16, FINAL: 8, ASSIGN: 5, PICKS: 3, PEER: 25, PEER_FULL: 0.8, BATTLE_SYS: 45, BATTLE_SET: 15, BATTLE_VOTE: 40, CROWD: 28, SET_FULL: 12, SET_ZERO: 60, IDEA: 10, SHOW: 5, CLASS_MIN: 8, CLASS_MAX: 40 });
const hash = (...a) => { let h = 2166136261; for (const c of a.join('|')) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13; return (h >>> 0) / 4294967296; };
const r1 = v => Math.round(v * 10) / 10;

/* ---------------- 指定動作：每一屆出 3 個，編進舞裡就有分 ---------------- */
const SET_POOL = 'V T M O H X F W D d S s R r A a L l'.split(' ').map(k => ({ k, pose: normPose(MOVES[k]) }));
export function setMoves(seed) {
  const out = []; for (const m of SET_POOL.slice().sort((a, b) => hash(seed, 'set', a.k) - hash(seed, 'set', b.k))) { if (out.length < 3 && out.every(o => poseDistance(o.pose, m.pose) > 40)) out.push(m); }
  return out.map(m => m.pose);
}
// 整支舞裡最像的那一拍。差 12 度以內 = 做到了（1），差 60 度以上 = 0。只看上半身
export const likeness = (a, b) => Math.max(0, Math.min(1, (CONTEST.SET_ZERO - poseDistance(armsOnly(a), armsOnly(b))) / (CONTEST.SET_ZERO - CONTEST.SET_FULL)));
export function setScore(result, dance, targets) {
  const spb = 60 / dance.bpm, hits = targets.map(t => { let best = { like: 0, beat: 0 }; for (let b = 0; b < dance.beats; b++) { const like = likeness(poseAt(result.sim, b * spb + 1e-6), t); if (like > best.like) best = { like, beat: b }; } return best; });
  return { hits, score: r1(CONTEST.BATTLE_SET * hits.reduce((s, h) => s + h.like, 0) / targets.length) };
}

/* ---------------- 全班比賽：作品檔 ---------------- */
const text = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, n);
const HEX = /^#[0-9a-f]{6}$/i;
export const FILE_TAG = 'mech-dance';
export const packEntry = e => ({ app: FILE_TAG, v: 1, mech: e.mech, title: e.title, seat: e.seat || '', dance: e.dance });
// 檔案內容 → 乾淨的作品；看不懂就回傳 null。檔案是別台電腦來的，每個欄位都要檢查
export function readEntry(o) {
  try {
    if (!o || o.app !== FILE_TAG || !o.dance) return null; const d = o.dance, mech = text(o.mech, 8), title = text(o.title, 10); if (!mech || !title) return null;
    const poses = (d.poses || []).slice(0, 24).map(p => normItem('body', p)).filter(Boolean), gests = (d.gests || []).slice(0, 16).map(g => normItem('hand', g)).filter(Boolean), end = 32 * RULES.TPB;
    const cues = (a, n) => (Array.isArray(a) ? a : []).slice(0, 400).map(c => ({ t: +c.t, p: c.p | 0 })).filter(c => c.t >= 0 && c.t < end && c.p >= 0 && c.p < n);
    const marks = (a, k, ok) => (Array.isArray(a) ? a : []).slice(0, 200).map(c => ({ t: +c.t, [k]: c[k] })).filter(c => c.t >= 0 && c.t < end && ok.includes(c[k]));
    const out = { v: 1, song: 'contest', bpm: 100, beats: 32, poses, cues: cues(d.cues, poses.length), feet: marks(d.feet, 'f', Object.values(FEET_KINDS)), fx: marks(d.fx, 'k', ['firework', 'fog', 'confetti', 'flash']) };
    if (gests.length) { out.gests = gests; out.hcues = cues(d.hcues, gests.length); } if (d.timeout) out.timeout = true;
    Object.assign(out, cleanStage(d, end, (a, k) => cues(a, k === 'p' ? poses.length : gests.length), a => marks(a, 'f', Object.values(FEET_KINDS))));
    if (!out.cues.length && !(out.hcues || []).length) return null;
    const look = {}; for (const [k, v] of Object.entries(d.look || {})) if ((typeof v === 'string' && (HEX.test(v) || /^[\u4e00-\u9fff]{1,4}$/.test(v))) || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) look[k] = v;
    out.look = { ...look, name: mech }; return { mech, title, seat: text(o.seat, 8), dance: out };
  } catch { return null; }
}
// 加進清單：同一個座號、機甲、舞名算同一份，後來的取代先前的
export function addEntries(list, more) {
  const key = e => `${e.seat}|${e.mech}|${e.seat ? '' : e.title}`, out = list.slice(); let n = Math.max(0, ...out.map(e => +e.id.slice(1)));
  for (const e of more) { const i = out.findIndex(x => key(x) === key(e)); if (i >= 0) out[i] = { ...e, id: out[i].id }; else if (out.length < CONTEST.CLASS_MAX) out.push({ ...e, id: 'c' + (++n) }); }
  return out;
}
const scored = e => { const r = scoreDance(e.dance); return { ...e, auto: r.auto, beat: r.beat, result: r }; };
// 全班比賽的名單：不到 8 支時用示範選手補滿
export const classEntries = list => list.concat(DEMO_ENTRIES.slice(0, Math.max(0, CONTEST.CLASS_MIN - list.length)).map(e => ({ ...e, demo: true }))).map(scored);
// 老師評分：marks = { 代號: [創意 0～10, 台風 0～5] }
export const markOf = m => (m ? (m[0] || 0) + (m[1] || 0) : 0);

// mine：自己的作品 { mech, title, dance } 或 null。有自己的作品時，換掉最後一位示範選手
export function makeEntries(mine) {
  const list = DEMO_ENTRIES.slice(0, mine ? CONTEST.SIZE - 1 : CONTEST.SIZE).map(e => ({ ...e }));
  if (mine) list.push({ ...mine, id: 'me' });
  return list.map(scored);
}
// 分派給我看的 5 支舞：不含自己的
export const assign = (entries, seed) => entries.filter(e => e.id !== 'me').sort((a, b) => hash(seed, 'as', a.id) - hash(seed, 'as', b.id)).slice(0, CONTEST.ASSIGN).map(e => e.id);

// 得票：示範同學每支舞看 9 次；分數高的舞比較容易拿到票，但不是絕對。我投的票也算進去
export function peerVotes(entries, seed, picks, seenIds) {
  const out = {};
  for (const e of entries) {
    let seen = 9, votes = 0; const like = 0.25 + 0.5 * (e.auto / 60) + 0.3 * (hash(seed, 'like', e.id) - 0.5);
    for (let i = 0; i < 9; i++) if (hash(seed, 'v', e.id, i) < like) votes++;
    if (seenIds && seenIds.includes(e.id)) { seen++; if (picks && picks.includes(e.id)) votes++; }
    out[e.id] = { seen, votes, rate: votes / seen, peer: r1(CONTEST.PEER * Math.min(1, votes / seen / CONTEST.PEER_FULL)) };
  }
  return out;
}
// 海選排名：系統分 60 + 同學分 25（示範比賽）或老師分 15（全班比賽）。同分比節拍準度，再比代號
export function ranking(entries, votes, marks) {
  return entries.map(e => ({ id: e.id, auto: e.auto, peer: votes ? votes[e.id].peer : 0, total: r1(e.auto + (votes ? votes[e.id].peer : 0) + (marks ? markOf(marks[e.id]) : 0)), beat: e.beat }))
    .sort((a, b) => b.total - a.total || b.beat - a.beat || (a.id < b.id ? -1 : 1));
}
// 八強對戰表：1 對 8、4 對 5、2 對 7、3 對 6，前兩名要到冠軍戰才會碰到
export const seedBracket = ids => [[0, 7], [3, 4], [1, 6], [2, 5]].map(([a, b]) => ({ a: ids[a], b: ids[b] }));
export const STAGES = [...Array(4).fill('八強賽'), '準決賽', '準決賽', '季軍戰', '冠軍戰'];
const winner = m => m && (m.win === 'a' ? m.a : m.b), loser = m => m && (m.win === 'a' ? m.b : m.a);
// done：已經打完的場次（照順序，每場 { a, b, win, … }）。回傳 8 場的對戰表，還不知道對手的是 null
export function bracket(top8, done) {
  const small = top8.length <= 4, M = small ? [null, null, null, null] : seedBracket(top8).map((m, i) => done[i] || m), get = i => done[i]; // 只有 4 支時沒有八強賽
  if (small) M.push(done[4] || { a: top8[0], b: top8[3] }, done[5] || { a: top8[1], b: top8[2] });
  const next = (i, a, b) => done[i] || { a: a || null, b: b || null };
  if (!small) M.push(next(4, winner(get(0)), winner(get(1))), next(5, winner(get(2)), winner(get(3))));
  M.push(next(6, loser(get(4)), loser(get(5))), next(7, winner(get(4)), winner(get(5))));
  return M;
}
// 現場示範觀眾會投給左邊的人數
export function crowdVotes(a, b, seed, n = CONTEST.CROWD) {
  const p = Math.max(0.15, Math.min(0.85, 0.5 + (a.auto - b.auto) / 90 + 0.34 * (hash(seed, 'mood', a.id, b.id) - 0.5)));
  let l = 0; for (let i = 0; i < n; i++) if (hash(seed, a.id, b.id, i) < p) l++;
  return [l, n - l];
}
// 一場對決：系統分 45（海選的 60 分換算）+ 指定動作 15 + 現場票 40。同分比系統分，再比節拍準度，再同分左邊贏
// set：兩邊的指定動作分數
export function judge(a, b, votes, set = [0, 0]) {
  const n = votes[0] + votes[1], v = votes.map(x => (n ? CONTEST.BATTLE_VOTE * x / n : CONTEST.BATTLE_VOTE / 2)), sys = [a, b].map(e => e.own ?? e.auto / 60 * CONTEST.BATTLE_SYS); // 小組賽：個人表現 45，指定動作的 15 分換成默契
  const total = [0, 1].map(i => r1(sys[i] + set[i] + v[i]));
  const d = total[0] - total[1] || a.auto - b.auto || a.beat - b.beat || 1;
  return { a: a.id, b: b.id, votes, vote: v.map(r1), set, sys: sys.map(r1), total, win: d > 0 ? 'a' : 'b' };
}
// 頒獎：冠、亞、季軍；人氣王 = 海選得票率最高（示範比賽）或對決得票率最高（全班比賽）；最佳創意 = 老師的創意分最高（全班比賽）
export function awards(done, votes, marks) {
  if (done.length < 8) return null; let pop = null, idea = null;
  if (votes) pop = Object.entries(votes).sort((a, b) => b[1].rate - a[1].rate || b[1].votes - a[1].votes || (a[0] < b[0] ? -1 : 1))[0][0];
  else { const s = {}; for (const m of done) if (m) [m.a, m.b].forEach((id, i) => { const n = m.votes[0] + m.votes[1]; if (n) { const o = s[id] ||= { v: 0, n: 0 }; o.v += m.votes[i]; o.n += n; } }); const r = Object.entries(s).sort((a, b) => b[1].v / b[1].n - a[1].v / a[1].n || b[1].v - a[1].v); pop = r.length ? r[0][0] : null; }
  if (marks) { const r = Object.entries(marks).filter(([, m]) => m[0] > 0).sort((a, b) => b[1][0] - a[1][0] || markOf(b[1]) - markOf(a[1])); idea = r.length ? r[0][0] : null; }
  return { top: [winner(done[7]), loser(done[7]), winner(done[6])], popular: pop, idea };
}
