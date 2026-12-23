// 合舞的作品（純函式，Node 也能跑）：整組共用一張「鍵 → 值」的表。規格見 docs/SPEC.md 第 8.3 節。
//   n 幾台機甲　w 隊名　p:0～7 舞步　g:0～7 手勢　f:0～3 自己的隊形　s:0～7 流程（每段 8 拍）　o、t:… 自己做的歌（tune.js）　b:<機甲>:<積木代號>　v:<角色>:<變數代號>
// 積木存成 scratch-vm 裡面的樣子（inputs 是 { name, block, shadow }），一塊積木一個鍵，兩個人改不同的積木就不會互相蓋掉。
import { build } from './starter.js';
import { FORMS, MINE, slots, cleanForm } from './formation.js';
import { STAGE } from './stagecraft.js';
import { normItem, itemDistance } from './clip.js';
import { cleanTune, presetList, tuneSong } from './tune.js';
import { songById } from './songs.js';
import { runProject } from './compile.js';
import { scoreDance, simulate, poseAt } from './score.js';

export const ROOM = Object.freeze({ MECHS: 4, SEGS: 8, SEG_BEATS: 8, SONG: 'final', WALK: 2 });
// 每一段怎麼跳
export const KINDS = Object.freeze({ all: '一起跳', turn: '輪流跳', solo: '個人秀' });
const TPB = 24, clone = o => JSON.parse(JSON.stringify(o)), isObj = o => !!o && typeof o === 'object' && !Array.isArray(o), WORD = /^[A-Za-z0-9_]{1,60}$/;

/* ---------------- 檢查別人傳來的值 ---------------- */
const str = (v, n = 200) => String(v ?? '').slice(0, n), ref = v => (typeof v === 'string' && v && v.length <= 60 ? v : null);
function cleanMut(m, deep = 0) { if (!isObj(m) || deep > 3) return null; const o = { tagName: 'mutation', children: [] }; for (const [k, v] of Object.entries(m)) if (/^[a-z]{1,30}$/i.test(k) && k !== 'children' && k !== 'tagName' && (typeof v === 'string' || typeof v === 'boolean')) o[k] = str(v, 2000); return o; }
export function cleanBlock(b, id) {
  if (!isObj(b) || !WORD.test(b.opcode || '')) return null;
  const o = { id, opcode: b.opcode, next: ref(b.next), parent: ref(b.parent), inputs: {}, fields: {}, shadow: !!b.shadow, topLevel: !!b.topLevel };
  for (const [k, v] of Object.entries(isObj(b.inputs) ? b.inputs : {})) if (k.length <= 60 && isObj(v)) o.inputs[k] = { name: k, block: ref(v.block), shadow: ref(v.shadow) };
  for (const [k, v] of Object.entries(isObj(b.fields) ? b.fields : {})) if (WORD.test(k) && isObj(v)) { const f = o.fields[k] = { name: k, value: typeof v.value === 'number' ? v.value : str(v.value) }; if (v.id != null) f.id = str(v.id, 80); if (v.variableType != null) f.variableType = str(v.variableType, 20); }
  if (o.topLevel) { o.x = Math.round(+b.x || 0); o.y = Math.round(+b.y || 0); }
  if (b.mutation) o.mutation = cleanMut(b.mutation); return o;
}
export function cleanVal(k, v) {
  if (v === null) return null; const [a, i] = [k[0], +k[2]];
  if (a === 'n') return Math.max(1, Math.min(ROOM.MECHS, v | 0)); if (a === 'p') return normItem('body', v); if (a === 'g') return normItem('hand', v); if (a === 'f') return cleanForm(v);
  if (a === 's') return isObj(v) && [...FORMS, ...MINE].includes(v.f) ? { f: v.f, c: Math.max(0, Math.min(ROOM.MECHS - 1, v.c | 0)), k: KINDS[v.k] ? v.k : 'all' } : null;
  if (a === 'b') return cleanBlock(v, k.slice(4));
  if (a === 'w') return typeof v === 'string' ? str(v.replace(/[\u0000-\u001f\u007f]/g, '').trim(), 8) || null : null; // 隊名
  if (a === 'o' || a === 't') return cleanTune(k, v);
  if (a === 'v') return isObj(v) && ['', 'list', 'broadcast_msg'].includes(v.type) ? { name: str(v.name, 40), type: v.type } : null;
  return null;
}

/* ---------------- 積木：合併之後修好斷掉的地方 ---------------- */
// 兩個人同時接積木，可能出現「兩塊都說自己接在同一個地方」。每台電腦用同樣的規則修，結果就會一樣
export function normalize(src) {
  const B = {}, all = Object.keys(src).sort(); for (const id of all) B[id] = clone(src[id]);
  // 先認預設格子（shadow）：一個格子只屬於一塊積木，沒人要的就丟掉
  const own = new Map(); for (const id of all) for (const i of Object.values(B[id].inputs)) { const s = i.shadow; if (s && s !== id && B[s] && B[s].shadow && !own.has(s)) own.set(s, id); else i.shadow = null; }
  for (let go = true; go;) { go = false; for (const id of all) if (B[id] && B[id].shadow && !B[own.get(id)]) { delete B[id]; go = true; } }
  const ids = all.filter(id => B[id]), up = new Map(own);
  // 再認積木：要兩邊都說「接在這裡」才算
  const take = (p, c) => { if (!c || c === p || !B[c] || B[c].shadow || B[c].parent !== p || up.has(c)) return null; up.set(c, p); return c; };
  for (const id of ids) { const b = B[id]; b.next = b.shadow ? null : take(id, b.next); for (const [k, i] of Object.entries(b.inputs)) { i.block = take(id, i.block) || i.shadow; if (!i.block) delete b.inputs[k]; } }
  for (const id of ids) { const b = B[id], p = up.get(id) || null; b.parent = p; b.topLevel = !p; if (p) { delete b.x; delete b.y; } }
  const seen = new Set(), walk = id => { const q = [id]; while (q.length) { const k = q.pop(), b = B[k]; if (!b || seen.has(k)) continue; seen.add(k); if (b.next) q.push(b.next); for (const i of Object.values(b.inputs)) q.push(i.block, i.shadow); } };
  for (const id of ids) if (B[id].topLevel) walk(id);
  for (const id of ids) if (!seen.has(id) && !B[id].shadow) { const b = B[id], p = B[b.parent]; if (p.next === id) p.next = null; for (const [k, i] of Object.entries(p.inputs)) if (i.block === id) { i.block = i.shadow; if (!i.block) delete p.inputs[k]; } b.parent = null; b.topLevel = true; walk(id); } // 互相接成一圈：從代號最小的切開
  for (const id of ids) if (!seen.has(id)) delete B[id];
  let y = 60; for (const id of ids) { const b = B[id]; if (b && b.topLevel && !Number.isFinite(b.x)) { b.x = 60; b.y = y; y += 60; } } return B;
}
export const stackKey = (B, id) => { const out = []; const q = [id]; while (q.length) { const b = B[q.pop()]; if (!b) continue; const { x, y, ...r } = b; out.push(r); if (b.next) q.push(b.next); for (const i of Object.values(b.inputs)) { if (i.shadow && i.shadow !== i.block) q.push(i.shadow); if (i.block) q.push(i.block); } } return JSON.stringify(out); };

/* ---------------- 表 ↔ Scratch 作品 ---------------- */
export function blocksOf(doc, i) { const o = {}, p = `b:${i}:`; for (const [k, v] of doc) if (v && k.startsWith(p)) o[k.slice(p.length)] = v; return normalize(o); }
const toSb3 = B => Object.fromEntries(Object.entries(B).map(([id, b]) => [id, { opcode: b.opcode, next: b.next, parent: b.parent, shadow: b.shadow, topLevel: b.topLevel, ...(b.topLevel ? { x: b.x, y: b.y } : {}), ...(b.mutation ? { mutation: b.mutation } : {}),
  inputs: Object.fromEntries(Object.entries(b.inputs).map(([k, i]) => [k, i.block === i.shadow ? [1, i.block] : i.shadow ? [3, i.block, i.shadow] : [2, i.block]])), fields: Object.fromEntries(Object.entries(b.fields).map(([k, f]) => [k, [f.value, f.id ?? null]])) }]));
const BLANK = { name: '空白', bitmapResolution: 1, dataFormat: 'svg', assetId: 'cd21514d0531fdffb22204e0ec5ed84a', md5ext: 'cd21514d0531fdffb22204e0ec5ed84a.svg', rotationCenterX: 0, rotationCenterY: 0 };
function target(doc, t, blocks) {
  const o = { isStage: !t, name: t ? `機甲 ${t}` : 'Stage', variables: {}, lists: {}, broadcasts: {}, blocks, comments: {}, currentCostume: 0, costumes: [BLANK], sounds: [], volume: 100, layerOrder: t }, p = `v:${t}:`;
  for (const [k, v] of doc) if (v && k.startsWith(p)) { const id = k.slice(p.length); if (v.type === 'list') o.lists[id] = [v.name, []]; else if (v.type) o.broadcasts[id] = v.name; else o.variables[id] = [v.name, 0]; }
  return Object.assign(o, t ? { visible: true, x: 0, y: 0, size: 100, direction: 90, draggable: false, rotationStyle: 'all around' } : { tempo: 60, videoTransparency: 50, videoState: 'off', textToSpeechLanguage: null });
}
const wrap = targets => ({ targets, monitors: [], extensions: ['dance', 'team', 'mechlook', 'music'], meta: { semver: '3.0.0', vm: '0.2.0', agent: 'mech-dance-room' } });
export const projectOf = (doc, i) => wrap([target(doc, 0, {}), target(doc, i + 1, toSb3(blocksOf(doc, i)))]); // 只有一台：拿去編譯
export const projectAll = doc => wrap([target(doc, 0, {}), ...[0, 1, 2, 3].map(i => target(doc, i + 1, toSb3(blocksOf(doc, i))))]); // 四台：放進編輯器

const PRIM = { 4: ['math_number', 'NUM'], 5: ['math_positive_number', 'NUM'], 6: ['math_whole_number', 'NUM'], 7: ['math_integer', 'NUM'], 8: ['math_angle', 'NUM'], 9: ['colour_picker', 'COLOUR'], 10: ['text', 'TEXT'], 11: ['event_broadcast_menu', 'BROADCAST_OPTION'] };
// starter.js 組出來的作品 → 表的樣子；代號固定，兩個人同時開組也不會出現兩份
export function fromSb3(sb3, pre) {
  const order = Object.keys(sb3), name = new Map(order.map((k, i) => [k, `${pre}${i}`])), out = {};
  for (const k of order) {
    const b = sb3[k], id = name.get(k), o = out[id] = { id, opcode: b.opcode, next: name.get(b.next) || null, parent: name.get(b.parent) || null, inputs: {}, fields: {}, shadow: !!b.shadow, topLevel: !!b.topLevel, ...(b.topLevel ? { x: b.x, y: b.y } : {}), ...(b.mutation ? { mutation: b.mutation } : {}) };
    for (const [f, v] of Object.entries(b.fields)) o.fields[f] = { name: f, value: v[0], ...(v[1] != null ? { id: v[1] } : {}) };
    for (const [n, i] of Object.entries(b.inputs)) { const one = (x, j) => { if (!Array.isArray(x)) return name.get(x) || null; const sid = `${id}_${n}${j}`, [op, f] = PRIM[x[0]]; out[sid] = { id: sid, opcode: op, next: null, parent: id, inputs: {}, fields: { [f]: { name: f, value: x[1], ...(x[0] === 11 ? { id: x[2], variableType: 'broadcast_msg' } : {}) } }, shadow: true, topLevel: false }; return sid; }; const a = one(i[1], ''), c = i[0] === 1 ? a : i[2] ? one(i[2], 's') : null; o.inputs[n] = { name: n, block: a, shadow: c }; }
  } return out;
}

/* ---------------- 新的一組 ---------------- */
const PAINT = [['#c9d2dc', '#d63f7d', '#52f6ff', '紅隊長'], ['#2f3d52', '#ffb020', '#ffe14d', '橘電'], ['#e8eef6', '#1fae7a', '#5dff8a', '綠風'], ['#3a2f5c', '#8a63ff', '#ff7ad9', '紫星']];
export const FLOW = [['一字', 0, 'all'], ['箭頭', 1, 'all'], ['一字', 0, 'turn'], ['箭頭', 2, 'solo'], ['圓形', 2, 'all'], ['V字', 3, 'solo'], ['斜線', 0, 'turn'], ['一字', 0, 'all']];
const starter = i => build(b => { b.all([b.forever([b.pose(1), b.wait(4), b.pose(2), b.wait(4)])]); b.mine([b.pose(3 + i)]); const [a, c, g, nm] = PAINT[i]; b.paint([b.color('主裝甲', a), b.color('配色', c), b.color('光芒', g), b.name(nm)]); }).targets[1].blocks;
// moves、gests：開組的人自己的舞步；空的格子用示範舞步補
export function newDoc({ n = 4, moves = [], gests = [], tune = presetList(0) } = {}) {
  const out = [['n', n], ...tune.map(([k, v]) => (k === 'o' ? [k, { ...v, on: false }] : [k, v]))]; moves.slice(0, 8).forEach((v, i) => { if (v) out.push([`p:${i}`, v]); }); gests.slice(0, 8).forEach((v, i) => { if (v) out.push([`g:${i}`, v]); });
  FLOW.forEach(([f, c, k], i) => out.push([`s:${i}`, { f, c: c % n, k }])); for (let i = 0; i < ROOM.MECHS; i++) for (const [id, b] of Object.entries(fromSb3(starter(i), `m${i}_`))) out.push([`b:${i}:${id}`, b]); return out;
}

/* ---------------- 合體：四台的程式 ＋ 流程 → 一整隊的舞 ---------------- */
export const songOf = doc => { const o = doc.get('o'); return o && o.on ? tuneSong(doc, true) : songById(ROOM.SONG); };
export const flowOf = doc => FLOW.map(([f, c, k], i) => doc.get(`s:${i}`) || { f, c, k }), countOf = doc => doc.get('n') || ROOM.MECHS, formsOf = doc => [0, 1, 2, 3].map(i => doc.get(`f:${i}`) || null);
export const stepsOf = (doc, k) => Array.from({ length: 8 }, (_, i) => doc.get(`${k}:${i}`) || null);
// 內建隊形置中：雙數台時主角不會剛好在正中間，整隊往旁邊移一點才不會偏一邊
export function spots(f, n, forms) { const P = slots({ form: f, n: n - 1, cx: 0, cy: 0, rot: 0, gap: 1 }, forms); if (MINE.includes(f)) return P; const x = P.map(p => p[0]), m = Math.round((Math.max(...x) + Math.min(...x)) / 2); return P.map(p => [p[0] - m, p[1]]); }
// 每一段每台站在哪裡。中間那台站第 0 個位置，其他人走不會撞到、又最短的路
const PERM = { 0: [[]], 1: [[0]], 2: [[0, 1], [1, 0]], 3: [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]] }, SAFE = 58, ease = u => u * u * (3 - 2 * u);
// 全部的人從 A 走到 B，late 裡的人晚一拍出發：路上最近的距離
function closest(A, B, late, spb) {
  const mv = A.map((a, i) => { const len = Math.hypot(B[i][0] - a[0], B[i][1] - a[1]); return { s: late & (1 << i) ? spb : 0, d: Math.max(ROOM.WALK * spb, len * STAGE.UNIT / STAGE.WALK) }; }), end = Math.max(...mv.map(m => m.s + m.d)); let m = Infinity;
  for (let k = 0; k <= 24; k++) { const t = end * k / 24, P = A.map((a, i) => { const u = ease(Math.max(0, Math.min(1, (t - mv[i].s) / mv[i].d))); return [a[0] + (B[i][0] - a[0]) * u, a[1] + (B[i][1] - a[1]) * u]; }); for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) m = Math.min(m, Math.hypot(P[i][0] - P[j][0], P[i][1] - P[j][1])); } return m;
}
// 回傳每一段每台的位置 out[i] = [x, y]，out.late = 晚一拍出發的人（位元）
export function places(flow, n, forms, spb = 0.6) {
  let cur = null; return flow.map(seg => {
    const c = Math.min(n - 1, seg.c), P = spots(seg.f, n, forms), rest = [...Array(n).keys()].filter(i => i !== c); if (seg.k === 'solo' && n > 1) P[0] = [P[0][0], Math.max(-150, Math.min(...P.map(p => p[1])) - 70)];
    const put = k => { const out = []; out[c] = P[0]; rest.forEach((i, j) => { out[i] = P[1 + k[j]]; }); return out; }; if (!cur) return (cur = put(rest.map((_, j) => j)));
    const all = PERM[n - 1].map(k => { const B = put(k); return { B, len: B.reduce((s, q, i) => s + Math.hypot(q[0] - cur[i][0], q[1] - cur[i][1]), 0) }; }).sort((a, b) => a.len - b.len); let best = null;
    search: for (let late = 0; late < 1 << n; late++) for (const o of all) { const gap = Math.min(SAFE, closest(cur, o.B, late, spb)); if (!best || gap > best.gap) best = { gap, late, B: o.B }; if (gap >= SAFE) break search; } // 大家同時走就好的先選，再選路最短的
    best.B.late = best.late; return (cur = best.B);
  });
}
// 輪流跳：從站中間的那台開始，8 拍盡量平分
export const turnsOf = (n, c) => { let t = 0; return Array.from({ length: n }, (_, j) => { const d = Math.floor(ROOM.SEG_BEATS / n) + (j < ROOM.SEG_BEATS % n ? 1 : 0), o = { who: (c + j) % n, a: t, z: t + d }; t += d; return o; }); };
// 第 i 台每一段什麼時候要跳：[['all' 或 'mine', 開始, 結束], …]
export const partsOf = (flow, n, i) => flow.flatMap((s, k) => { const t0 = k * ROOM.SEG_BEATS, c = Math.min(n - 1, s.c); return s.k === 'all' ? [['all', t0, t0 + ROOM.SEG_BEATS]] : s.k === 'solo' ? (c === i ? [['mine', t0, t0 + ROOM.SEG_BEATS]] : []) : turnsOf(n, c).filter(x => x.who === i).map(x => ['mine', t0 + x.a, t0 + x.z]); });
export const compileOne = (doc, i, song) => runProject(projectOf(doc, i), stepsOf(doc, 'p'), song, { feet: true, fx: true, cap: 8, forms: [], parts: partsOf(flowOf(doc), countOf(doc), i) }, stepsOf(doc, 'g'));
export function compileTeam(doc, song) {
  const n = countOf(doc), P = places(flowOf(doc), n, formsOf(doc), 60 / song.bpm), list = Array.from({ length: n }, (_, i) => compileOne(doc, i, song));
  const acts = list.map((c, i) => {
    const d = c.dance ? { ...c.dance } : { v: 1, bpm: song.bpm, beats: song.beats, poses: [], cues: [], feet: [], fx: [] }, mv = []; delete d.crew; let q = P[0][i];
    for (let s = 1; s < P.length; s++) if (P[s][i][0] !== q[0] || P[s][i][1] !== q[1]) { q = P[s][i]; mv.push({ t: (s * ROOM.SEG_BEATS + (P[s].late >> i & 1)) * TPB, d: ROOM.WALK * TPB, x: q[0], y: q[1], r: 180 }); }
    d.mv = mv; d.s0 = { x: P[0][i][0], y: P[0][i][1] }; return d;
  });
  acts.forEach((d, i) => { d.slot = list[i].slotOf || []; });
  const all = k => acts.flatMap(d => d[k] || []).sort((a, b) => a.t - b.t); return { n, list, acts, places: P, fx: all('fx'), snd: all('snd').slice(0, 1200), say: all('say'), bg: all('bg') };
}

/* ---------------- 合舞分數：個人表現 45 ＋ 默契 15 ---------------- */
export const TEAM_W = Object.freeze({ each: 45, sync: 15, SAME: 15, DIFF: 75 }); // 兩台姿勢差 15 度以內算一樣，差 75 度以上 0 分
// 只看自己要跳的那幾段，接起來當成一支短一點的舞來評分；別人的部分不用跳，也不會扣分
function ownPart(d, parts) {
  let t = 0; const o = { ...d, cues: [], hcues: [], feet: [], fx: [] }; for (const [, a, z] of parts) { for (const k of ['cues', 'hcues', 'feet']) for (const c of d[k] || []) if (c.t >= a * TPB && c.t < z * TPB) o[k].push({ ...c, t: c.t - a * TPB + t * TPB }); t += z - a; } o.beats = t; return o;
}
const beatName = t => { const b = t / TPB + 1; return Number.isInteger(b) ? `第 ${b} 拍` : `第 ${Math.floor(b)} 拍後面`; };
const gapName = d => { const b = Math.abs(d) / TPB; return Math.abs(b - 0.5) < 0.05 ? '半拍' : Math.abs(b - Math.round(b)) < 0.05 ? ` ${Math.round(b)} 拍` : '一點點'; };
// 回傳 { each:[每台 0～45], own 平均, sync 0～15, total, segs:[每段 0～1], tips:[{ i 第幾台, s 第幾段, text }] }
export function scoreTeam(T, flow, bpm) {
  const n = T.n, sims = T.acts.map(simulate), spb = 60 / bpm, tips = [], has = (i, a, z) => T.acts[i].cues.some(c => c.t >= a * TPB && c.t < z * TPB) || (T.acts[i].hcues || []).some(c => c.t >= a * TPB && c.t < z * TPB);
  const each = T.acts.map((d, i) => { const p = partsOf(flow, n, i); return p.length ? Math.round(scoreDance(ownPart(d, p)).auto / 60 * TEAM_W.each * 10) / 10 : null; }), got = each.filter(v => v != null), own = got.length ? got.reduce((a, b) => a + b, 0) / got.length : 0;
  const segs = flow.map((s, k) => {
    const t0 = k * ROOM.SEG_BEATS, z0 = t0 + ROOM.SEG_BEATS, c0 = Math.min(n - 1, s.c); if (n < 2) return 0;
    if (s.k === 'all') {
      const on = T.acts.map((_, i) => has(i, t0, z0)); on.forEach((v, i) => { if (!v) tips.push({ i, s: k, text: `第 ${k + 1} 段，${i + 1} 號沒有跳。` }); }); if (on.filter(Boolean).length < 2) return 0;
      const like = Array.from({ length: n }, () => Array(n).fill(0)); let m = 0;
      for (let b = t0 + 0.25; b < z0; b += 0.5) { m++; const P = sims.map(x => poseAt(x, b * spb)); for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (on[i] && on[j]) { const v = Math.max(0, Math.min(1, 1 - (itemDistance('body', P[i], P[j]) - TEAM_W.SAME) / (TEAM_W.DIFF - TEAM_W.SAME))); like[i][j] += v; like[j][i] += v; } }
      const sum = like.map(r => r.reduce((a, b) => a + b, 0) / m), ref = sum.indexOf(Math.max(...sum)), cs = i => T.acts[i].cues.filter(c => c.t >= t0 * TPB && c.t < z0 * TPB), R = cs(ref); // 跟大家最像的那台當標準
      const alike = (i, a, b) => a === b || itemDistance('body', normItem('body', T.acts[i].poses[a]), normItem('body', T.acts[ref].poses[b])) < 25; let hit = 0, worst = 1;
      for (let i = 0; i < n; i++) {
        if (i === ref || !on[i]) continue; const mine = cs(i); let ok = 0, told = false;
        for (const r of R) {
          if (mine.some(c => alike(i, c.p, r.p) && Math.abs(c.t - r.t) < 2)) { ok++; continue; }
          const near = mine.filter(c => alike(i, c.p, r.p) && Math.abs(c.t - r.t) <= TPB && !R.some(q => alike(i, c.p, q.p) && Math.abs(q.t - c.t) < 2)).sort((a, b) => Math.abs(a.t - r.t) - Math.abs(b.t - r.t))[0], other = mine.find(c => Math.abs(c.t - r.t) < 2); if (near) ok += Math.max(0, 0.6 - 0.4 * Math.abs(near.t - r.t) / TPB);
          if (told) continue; told = true; tips.push({ i, s: k, text: near ? `${beatName(r.t)}，${i + 1} 號${near.t > r.t ? '慢' : '快'}了${gapName(near.t - r.t)}。` : other ? `${beatName(r.t)}，${i + 1} 號跳舞步 ${T.acts[i].slot[other.p] + 1}，${ref + 1} 號跳舞步 ${T.acts[ref].slot[r.p] + 1}。` : `${beatName(r.t)}，${i + 1} 號漏了舞步 ${T.acts[ref].slot[r.p] + 1}。` });
        }
        const v = R.length ? ok / Math.max(R.length, mine.length) : 1; hit += v; worst = Math.min(worst, v);
      }
      return Math.min(1, 0.75 * (hit / (n - 1) + worst) / 2 + 0.25 * sum.reduce((a, b) => a + b, 0) / (n * (n - 1)) / 0.95); // 對拍佔 75%（全組平均和最跟不上的那一台各半），整段看起來像不像佔 25%（換段時出發的姿勢本來就不同，留一點餘地）
    }
    const slots = s.k === 'solo' ? [{ who: c0, a: 0, z: ROOM.SEG_BEATS }] : turnsOf(n, c0); let v = 0; // 輪到的人有跳，其他人沒有搶
    for (const x of slots) { const a = t0 + x.a, z = t0 + x.z, ok = has(x.who, a, z), rude = T.acts.findIndex((_, i) => i !== x.who && has(i, a, z)); if (!ok) tips.push({ i: x.who, s: k, text: `第 ${k + 1} 段輪到 ${x.who + 1} 號，還沒有舞步。` }); if (rude >= 0) tips.push({ i: rude, s: k, text: `第 ${k + 1} 段現在輪到 ${x.who + 1} 號，${rude + 1} 號先不要跳。` }); v += ok ? (rude >= 0 ? 0.5 : 1) : 0; } return v / slots.length;
  });
  const sync = n < 2 ? 0 : segs.reduce((a, b) => a + b, 0) / segs.length * TEAM_W.sync, r1 = v => Math.round(v * 10) / 10, seen = new Set(), few = tips.filter(t => { const k = t.i + '|' + t.s; if (seen.has(k)) return false; seen.add(k); return true; });
  return { each, own: r1(own), sync: r1(sync), total: r1(own + sync), segs, tips: few };
}
