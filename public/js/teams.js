// 小組賽（純函式）：一組合舞的資料 → 比賽名單裡的一筆。把整組變成「有伴舞的一支舞」，舞台、運鏡、投票都沿用個人賽。規格見 docs/SPEC.md 第 8.4 節。
import { newDoc, fromSb3, compileTeam, scoreTeam, flowOf, songOf, cleanVal } from './roomdoc.js';
import { MOVES } from './demo.js';
import { normItem } from './clip.js';
import { build } from './starter.js';
import { presetList } from './tune.js';

export const TEAMS = Object.freeze({ MAX: 12, SMALL: 4 }); // 4 組以內直接從準決賽開始
export const cleanDoc = list => new Map((Array.isArray(list) ? list : []).slice(0, 6000).filter(e => Array.isArray(e) && typeof e[0] === 'string').map(([k, v]) => [k, cleanVal(k, v)]).filter(([, v]) => v !== null));

const memo = new WeakMap();
// o：{ id, code, doc（鍵值清單）, demo }
export function teamEntry(o) {
  let c = memo.get(o.doc); if (!c) {
    const doc = cleanDoc(o.doc), song = songOf(doc), T = compileTeam(doc, song), R = scoreTeam(T, flowOf(doc), song.bpm), name = doc.get('w') || '', gests = (T.acts.find(d => d.gests) || {}).gests, part = d => ({ s0: d.s0, cues: d.cues, feet: d.feet, mv: d.mv, ...(d.hcues && gests ? { hcues: d.hcues } : {}), ...(d.sz ? { sz: d.sz } : {}), ...(d.ef ? { ef: d.ef } : {}) });
    const look = i => ({ ...(T.list[i].look || {}) }), dance = { v: 1, bpm: song.bpm, beats: song.beats, poses: (T.acts.find(d => d.poses.length) || T.acts[0]).poses, ...part(T.acts[0]), fx: T.fx, look: look(0) };
    if (gests) dance.gests = gests; if (T.n > 1) dance.crew = T.acts.slice(1).map((d, i) => ({ t: -1e6, ...part(d), look: look(i + 1) })); for (const k of ['say', 'bg', 'snd']) if (T[k].length) dance[k] = T[k];
    c = { name, n: T.n, own: R.own, sync: R.sync, auto: R.total, song, dance, empty: !T.acts.some(d => d.cues.length || (d.hcues || []).length), names: T.list.map((x, i) => (x.look && x.look.name) || `機甲 ${i + 1}`) }; memo.set(o.doc, c);
  }
  return { id: o.id, code: o.code || '', demo: !!o.demo, mech: c.name || (o.code ? `隊伍 ${o.code}` : '沒有隊名'), title: c.names.join('、'), dance: c.dance, song: c.song, auto: c.auto, beat: c.sync, own: c.own, sync: c.sync, n: c.n, empty: c.empty };
}

/* ---------------- 四組示範隊伍：水準有高有低 ---------------- */
const pack = (keys, name, n, flow, looks, prog, tune) => {
  const moves = [...keys].map(k => normItem('body', MOVES[k])), out = newDoc({ n, moves, tune: presetList(tune ?? 0) }).filter(([k]) => !/^[bs]:/.test(k)).map(([k, v]) => (k === 'o' ? [k, { ...v, on: tune != null }] : [k, v])); out.push(['w', name]);
  flow.forEach(([f, c, k], i) => out.push([`s:${i}`, { f, c, k }]));
  looks.forEach(([a, c, g, nm], i) => { const B = build(b => { prog(b, i); b.paint([b.color('主裝甲', a), b.color('配色', c), b.color('光芒', g), b.name(nm)]); }).targets[1].blocks; for (const [id, x] of Object.entries(fromSb3(B, `q${i}_`))) out.push([`b:${i}:${id}`, x]); }); return out;
};
const seq = (b, list) => list.flatMap(([p, w]) => [b.pose(p), b.wait(w)]);
const DEMO = [
  () => pack('VTXHMDdA', '霓虹四重奏', 4, [['一字', 0, 'all'], ['箭頭', 1, 'all'], ['一字', 0, 'turn'], ['箭頭', 2, 'solo'], ['圓形', 2, 'all'], ['V字', 3, 'solo'], ['斜線', 0, 'turn'], ['箭頭', 0, 'all']],
    [['#141a26', '#ff3f8e', '#ff7ad9', '霓紅'], ['#141a26', '#16c7d9', '#52f6ff', '霓藍'], ['#141a26', '#e8c21a', '#ffe14d', '霓黃'], ['#141a26', '#35c26b', '#5dff8a', '霓綠']],
    (b, i) => { b.all([b.forever(seq(b, [[1, 4], [2, 2], [1, 2]]))]); b.mine([b.fx('閃光'), b.pose(4 + i)]); }, 2),
  () => pack('MVHTSsWB', '鋼鐵啦啦隊', 4, [['兩排', 0, 'all'], ['一字', 1, 'all'], ['V字', 1, 'turn'], ['圓形', 0, 'all'], ['箭頭', 3, 'solo'], ['兩排', 2, 'all'], ['一字', 0, 'turn'], ['V字', 0, 'all']],
    [['#d63a3a', '#ffffff', '#ffd23f', '鋼妹'], ['#d63a3a', '#ffffff', '#ffd23f', '鐵哥'], ['#ffffff', '#d63a3a', '#ff5f5f', '銅鈴'], ['#ffffff', '#d63a3a', '#ff5f5f', '銀鼓']],
    (b, i) => { b.all([...(i === 2 ? [b.wait(0.5)] : []), b.forever(seq(b, [[1, 2], [2, 2], [1, 4]]))]); b.mine([b.pose(3 + i % 2)]); }),
  () => pack('OWFLlTVM', '月光小隊', 3, [['一字', 0, 'all'], ['一字', 1, 'solo'], ['箭頭', 1, 'all'], ['箭頭', 2, 'solo'], ['圓形', 2, 'all'], ['斜線', 0, 'solo'], ['一字', 0, 'turn'], ['V字', 0, 'all']],
    [['#24325e', '#c9d6ff', '#ffffff', '弦月'], ['#1b2547', '#8fa5ff', '#cfe0ff', '半月'], ['#303f74', '#fff2b8', '#fff6d5', '滿月']],
    (b, i) => { b.all([b.forever(seq(b, [[1, 4], [2 + i % 2, 4]]))]); b.mine([...seq(b, [[4, 4]]), b.pose(5)]); }, 1),
  () => pack('XRrDHAaT', '暴走零件', 4, [['散開', 0, 'all'], ['散開', 1, 'turn'], ['兩排', 1, 'all'], ['一字', 2, 'solo'], ['散開', 2, 'all'], ['縱隊', 3, 'turn'], ['圓形', 3, 'all'], ['散開', 0, 'all']],
    [['#5a4632', '#ff7a2e', '#ff3b2e', '螺絲'], ['#4a4f55', '#ff7a2e', '#ffb020', '齒輪'], ['#6b5a45', '#c94f1a', '#ff5f2e', '彈簧'], ['#3a3f45', '#ffb020', '#ffd23f', '電線']],
    (b, i) => { if (i === 3) b.hat([b.forever(seq(b, [[4, 1], [6, 3]]))]); else { b.all([b.forever(seq(b, i === 1 ? [[2, 1], [3, 1], [5, 2]] : [[1, 1], [3, 1], [5, 1], [2, 1]]))]); b.mine([b.pose(6)]); } }),
];
let demo = null; const demos = () => (demo ||= DEMO.map((f, i) => teamEntry({ id: 't' + (i + 1), doc: f(), demo: true })));
// 名單：自己的隊伍加上示範隊伍，補到 4 組或 8 組
export function teamEntries(list) { const real = list.map(teamEntry).filter(e => !e.empty), size = real.length > TEAMS.SMALL ? 8 : TEAMS.SMALL; return real.concat(demos().slice(0, Math.max(0, size - real.length))); }
export const teamSize = entries => (entries.length > TEAMS.SMALL ? 8 : TEAMS.SMALL);
