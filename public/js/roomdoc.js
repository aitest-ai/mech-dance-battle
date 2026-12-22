// 合舞的作品（純函式，Node 也能跑）：整組共用一張「鍵 → 值」的表。規格見 docs/SPEC.md 第 8.3 節。
//   n 幾台機甲　p:0～7 舞步　g:0～7 手勢　f:0～3 自己的隊形　s:0～7 流程（每段 8 拍）　b:<機甲>:<積木代號>　v:<角色>:<變數代號>
// 積木存成 scratch-vm 裡面的樣子（inputs 是 { name, block, shadow }），一塊積木一個鍵，兩個人改不同的積木就不會互相蓋掉。
import { build } from './starter.js';
import { FORMS, MINE, slots, assign, cleanForm } from './formation.js';
import { normItem } from './clip.js';
import { runProject } from './compile.js';

export const ROOM = Object.freeze({ MECHS: 4, SEGS: 8, SEG_BEATS: 8, SONG: 'final', WALK: 2 });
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
  if (a === 's') return isObj(v) && [...FORMS, ...MINE].includes(v.f) ? { f: v.f, c: Math.max(0, Math.min(ROOM.MECHS - 1, v.c | 0)) } : null;
  if (a === 'b') return cleanBlock(v, k.slice(4));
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
export const FLOW = [['一字', 0], ['一字', 0], ['箭頭', 1], ['箭頭', 1], ['圓形', 2], ['兩排', 2], ['V字', 3], ['一字', 0]];
const starter = i => build(b => { b.hat([b.repeat(15, [b.pose(1 + i), b.wait(1), b.pose((i + 1) % 4 + 1), b.wait(1), b.pose(5 + i), b.wait(2)]), b.pose(1)]); const [a, c, g, nm] = PAINT[i]; b.paint([b.color('主裝甲', a), b.color('配色', c), b.color('光芒', g), b.name(nm)]); }).targets[1].blocks;
// moves、gests：開組的人自己的舞步；空的格子用示範舞步補
export function newDoc({ n = 4, moves = [], gests = [] } = {}) {
  const out = [['n', n]]; moves.slice(0, 8).forEach((v, i) => { if (v) out.push([`p:${i}`, v]); }); gests.slice(0, 8).forEach((v, i) => { if (v) out.push([`g:${i}`, v]); });
  FLOW.forEach(([f, c], i) => out.push([`s:${i}`, { f, c: c % n }])); for (let i = 0; i < ROOM.MECHS; i++) for (const [id, b] of Object.entries(fromSb3(starter(i), `m${i}_`))) out.push([`b:${i}:${id}`, b]); return out;
}

/* ---------------- 合體：四台的程式 ＋ 流程 → 一整隊的舞 ---------------- */
export const flowOf = doc => FLOW.map(([f, c], i) => doc.get(`s:${i}`) || { f, c }), countOf = doc => doc.get('n') || ROOM.MECHS, formsOf = doc => [0, 1, 2, 3].map(i => doc.get(`f:${i}`) || null);
export const stepsOf = (doc, k) => Array.from({ length: 8 }, (_, i) => doc.get(`${k}:${i}`) || null);
// 內建隊形置中：雙數台時主角不會剛好在正中間，整隊往旁邊移一點才不會偏一邊
export function spots(f, n, forms) { const P = slots({ form: f, n: n - 1, cx: 0, cy: 0, rot: 0, gap: 1 }, forms); if (MINE.includes(f)) return P; const x = P.map(p => p[0]), m = Math.round((Math.max(...x) + Math.min(...x)) / 2); return P.map(p => [p[0] - m, p[1]]); }
// 每一段每台站在哪裡。中間那台站第 0 個位置，其他人走不會撞到、又最短的路
export function places(flow, n, forms) {
  let cur = null; return flow.map(seg => { const c = Math.min(n - 1, seg.c), P = spots(seg.f, n, forms), rest = [...Array(n).keys()].filter(i => i !== c), k = cur && n > 1 ? assign(rest.map(i => cur[i]), P.slice(1), [cur[c], P[0]]) : rest.map((_, j) => j), out = []; out[c] = P[0]; rest.forEach((i, j) => { out[i] = P[1 + k[j]]; }); return (cur = out); });
}
export const compileOne = (doc, i, song, opts = {}) => runProject(projectOf(doc, i), stepsOf(doc, 'p'), song, { feet: true, fx: true, cap: 8, forms: [], ...opts }, stepsOf(doc, 'g'));
export function compileTeam(doc, song) {
  const n = countOf(doc), P = places(flowOf(doc), n, formsOf(doc)), list = Array.from({ length: n }, (_, i) => compileOne(doc, i, song));
  const acts = list.map((c, i) => {
    const d = c.dance ? { ...c.dance } : { v: 1, bpm: song.bpm, beats: song.beats, poses: [], cues: [], feet: [], fx: [] }, mv = []; delete d.crew; let q = P[0][i];
    for (let s = 1; s < P.length; s++) if (P[s][i][0] !== q[0] || P[s][i][1] !== q[1]) { q = P[s][i]; mv.push({ t: s * ROOM.SEG_BEATS * TPB, d: ROOM.WALK * TPB, x: q[0], y: q[1], r: 180 }); }
    d.mv = mv; d.s0 = { x: P[0][i][0], y: P[0][i][1] }; return d;
  });
  const all = k => acts.flatMap(d => d[k] || []).sort((a, b) => a.t - b.t); return { n, list, acts, places: P, fx: all('fx'), snd: all('snd').slice(0, 1200), say: all('say'), bg: all('bg') };
}
