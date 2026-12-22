// 賽制（純函式，Node 也能跑）：海選投票 → 八強名單 → 對決 → 頒獎。規格見 docs/SPEC.md 第 7、8 節。
// 同樣的作品、同樣的 seed 算幾次都一樣。示範同學的票也是照 seed 算出來的，不會每次重新整理就變。
import { scoreDance } from './score.js';
import { DEMO_ENTRIES } from './demo.js';

export const CONTEST = Object.freeze({ SIZE: 16, FINAL: 8, ASSIGN: 5, PICKS: 3, PEER: 25, PEER_FULL: 0.8, BATTLE_SYS: 60, BATTLE_VOTE: 40, CROWD: 28 });
const hash = (...a) => { let h = 2166136261; for (const c of a.join('|')) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13; return (h >>> 0) / 4294967296; };
const r1 = v => Math.round(v * 10) / 10;

// mine：自己的作品 { mech, title, dance } 或 null。有自己的作品時，換掉最後一位示範選手
export function makeEntries(mine) {
  const list = DEMO_ENTRIES.slice(0, mine ? CONTEST.SIZE - 1 : CONTEST.SIZE).map(e => ({ ...e }));
  if (mine) list.push({ ...mine, id: 'me' });
  return list.map(e => { const r = scoreDance(e.dance); return { ...e, auto: r.auto, beat: r.beat, result: r }; });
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
// 海選排名：系統分 60 + 同學分 25（還沒投票時只看系統分）。同分比節拍準度，再比代號
export function ranking(entries, votes) {
  return entries.map(e => ({ id: e.id, auto: e.auto, peer: votes ? votes[e.id].peer : 0, total: r1(e.auto + (votes ? votes[e.id].peer : 0)), beat: e.beat }))
    .sort((a, b) => b.total - a.total || b.beat - a.beat || (a.id < b.id ? -1 : 1));
}
// 八強對戰表：1 對 8、4 對 5、2 對 7、3 對 6，前兩名要到冠軍戰才會碰到
export const seedBracket = ids => [[0, 7], [3, 4], [1, 6], [2, 5]].map(([a, b]) => ({ a: ids[a], b: ids[b] }));
export const STAGES = [...Array(4).fill('八強賽'), '準決賽', '準決賽', '季軍戰', '冠軍戰'];
const winner = m => m && (m.win === 'a' ? m.a : m.b), loser = m => m && (m.win === 'a' ? m.b : m.a);
// done：已經打完的場次（照順序，每場 { a, b, win, … }）。回傳 8 場的對戰表，還不知道對手的是 null
export function bracket(top8, done) {
  const M = seedBracket(top8).map((m, i) => done[i] || m), get = i => done[i];
  const next = (i, a, b) => done[i] || { a: a || null, b: b || null };
  M.push(next(4, winner(get(0)), winner(get(1))), next(5, winner(get(2)), winner(get(3))));
  M.push(next(6, loser(get(4)), loser(get(5))), next(7, winner(get(4)), winner(get(5))));
  return M;
}
// 現場示範觀眾會投給左邊的人數
export function crowdVotes(a, b, seed, n = CONTEST.CROWD) {
  const p = Math.max(0.15, Math.min(0.85, 0.5 + (a.auto - b.auto) / 90 + 0.34 * (hash(seed, 'mood', a.id, b.id) - 0.5)));
  let l = 0; for (let i = 0; i < n; i++) if (hash(seed, a.id, b.id, i) < p) l++;
  return [l, n - l];
}
// 一場對決：系統分 60 + 現場票 40。同分比系統分，再比節拍準度，再同分左邊贏
export function judge(a, b, votes) {
  const n = votes[0] + votes[1], v = votes.map(x => (n ? CONTEST.BATTLE_VOTE * x / n : CONTEST.BATTLE_VOTE / 2));
  const total = [r1(a.auto + v[0]), r1(b.auto + v[1])];
  const d = total[0] - total[1] || a.auto - b.auto || a.beat - b.beat || 1;
  return { a: a.id, b: b.id, votes, vote: v.map(r1), sys: [a.auto, b.auto], total, win: d > 0 ? 'a' : 'b' };
}
// 頒獎：冠、亞、季軍與人氣王（海選得票率最高）
export function awards(done, votes) {
  if (done.length < 8) return null;
  const pop = Object.entries(votes).sort((a, b) => b[1].rate - a[1].rate || b[1].votes - a[1].votes || (a[0] < b[0] ? -1 : 1))[0][0];
  return { top: [winner(done[7]), loser(done[7]), winner(done[6])], popular: pop };
}
