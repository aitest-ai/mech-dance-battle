// 合舞共編：文件規則（不需要網路）＋連上本機後端的多人測試（有開 wrangler dev 才跑）
import assert from 'node:assert/strict';
import { newDoc, normalize, blocksOf, compileTeam, cleanVal, places, flowOf, projectAll, scoreTeam, partsOf, fromSb3 } from '../public/js/roomdoc.js';
import { Link } from '../public/js/roomlink.js';
import { songById } from '../public/js/songs.js';
import { build } from '../public/js/starter.js';
import { DEMO_ENTRIES } from '../public/js/demo.js';
import * as SC from '../public/js/stagecraft.js';
const moves = Array.from({ length: 8 }, (_, i) => DEMO_ENTRIES[i].dance.poses[0]), song = songById('final');
{ // 新的一組：四台都能跳、每個值都通過檢查
  const list = newDoc({ moves }), doc = new Map(list); for (const [k, v] of list) assert.ok(cleanVal(k, v) !== null, k);
  const T = compileTeam(doc, song); assert.equal(T.n, 4); T.list.forEach(c => { assert.equal(c.error, null); assert.ok(c.dance.cues.length >= 8); });
  const A = T.acts.map(d => SC.cast(d)[0]); let m = 9; for (let t = -1; t < 39; t += 0.05) { const o = A.map(a => SC.actorAt(a, t)); for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) m = Math.min(m, Math.hypot(o[i].x - o[j].x, o[i].z - o[j].z)); } console.log('合舞走位最近的距離', m.toFixed(2)); assert.ok(m > 0.4);
  for (let n = 1; n <= 4; n++) for (const p of places(flowOf(doc), n, [])) { assert.equal(p.length, n); assert.ok(p.every(Boolean)); } JSON.stringify(projectAll(doc));
  assert.equal(cleanVal('b:0:x', { opcode: '<img>' }), null); assert.equal(cleanVal('s:0', { f: '亂寫', c: 0 }), null); }
{ // 合舞積木、輪流和默契評分
  const doc = new Map(newDoc({ moves })), F = () => flowOf(doc), run = () => { const T = compileTeam(doc, song); return [T, scoreTeam(T, F(), song.bpm)]; };
  for (let n = 1; n <= 4; n++) for (const k of ['all', 'turn', 'solo']) { const len = [...Array(n).keys()].map(i => partsOf([{ f: '一字', c: 0, k }], n, i).reduce((s, p) => s + p[2] - p[1], 0)); assert.equal(len.reduce((a, b) => a + b), k === 'all' ? 8 * n : 8); }
  let [T, R] = run(); console.log('起始合舞', R.each, R.own, R.sync, R.total, R.tips.map(t => t.text)); assert.equal(R.sync, 15); assert.equal(R.tips.length, 0);
  T.acts.forEach((d, i) => { const P = partsOf(F(), 4, i); assert.ok(d.cues.every(c => P.some(([, a, z]) => c.t >= a * 24 && c.t < z * 24)), '只在自己的段落跳'); });
  const prog = (i, f) => { for (const k of [...doc.keys()]) if (k.startsWith(`b:${i}:`)) doc.delete(k); for (const [id, b] of Object.entries(fromSb3(build(f).targets[1].blocks, 'z'))) doc.set(`b:${i}:${id}`, b); };
  const base = b => b.forever([b.pose(1), b.wait(4), b.pose(2), b.wait(4)]), loop = b => b.forever([b.pose(1), b.wait(1), b.pose(2), b.wait(1), b.pose(5), b.wait(2)]), mine = b => b.mine([b.pose(3), b.wait(1), b.pose(4)]);
  prog(1, b => { b.all([b.wait(0.5), base(b)]); mine(b); }); [T, R] = run(); console.log('2 號慢半拍', R.sync, R.tips.map(t => t.text)); assert.ok(R.sync < 14 && R.tips.some(t => t.i === 1 && /慢了半拍/.test(t.text)));
  prog(1, b => { b.all([b.forever([b.pose(7), b.wait(4), b.pose(2), b.wait(4)])]); mine(b); }); [T, R] = run(); console.log('2 號跳錯', R.sync, R.tips.map(t => t.text)); assert.ok(R.tips.some(t => /2 號跳舞步 7/.test(t.text)));
  prog(1, b => { b.all([base(b)]); }); [T, R] = run(); console.log('2 號漏跳', R.sync, R.tips.map(t => t.text)); assert.ok(R.tips.some(t => /輪到 2 號/.test(t.text)));
  prog(1, b => { b.hat([loop(b)]); }); [T, R] = run(); console.log('2 號一直跳', R.sync, R.tips.map(t => t.text)); assert.ok(R.tips.some(t => /先不要跳/.test(t.text)));
  prog(1, b => { b.all([b.repeat(b.blk('dance_part'), [b.pose(1), b.wait(1)])]); }); [T, R] = run(); assert.equal(T.acts[1].cues.length, 32, '這一段有幾拍'); }
let seed = 7; const rnd = n => { seed = (seed * 16807) % 2147483647; return seed % n; };
// 檢查積木圖沒有斷：每一塊都接在正確的地方、沒有繞圈
const sound = B => { const seen = new Set(); const go = (id, p) => { assert.ok(B[id], '接到不存在的積木'); assert.ok(!seen.has(id), '同一塊出現兩次'); seen.add(id); assert.equal(B[id].parent, p); if (B[id].next) go(B[id].next, id); for (const i of Object.values(B[id].inputs)) { if (i.block) go(i.block, id); if (i.shadow && i.shadow !== i.block) seen.add(i.shadow); } }; for (const [id, b] of Object.entries(B)) if (b.topLevel) go(id, null); assert.equal(seen.size, Object.keys(B).length, '有積木不見了'); };
{ for (let r = 0; r < 400; r++) { const B = blocksOf(new Map(newDoc({ moves })), 0), ids = Object.keys(B); for (let i = 0; i < 1 + rnd(8); i++) { const a = ids[rnd(ids.length)], c = ids[rnd(ids.length)]; const w = rnd(4); if (!B[a]) continue; if (w === 0) delete B[a]; else if (w === 1) B[a].next = c; else if (w === 2) B[a].parent = c; else { B[a].next = c; if (B[c]) { B[c].parent = a; B[c].topLevel = false; } } } const N = normalize(B); sound(N); assert.equal(JSON.stringify(normalize(N)), JSON.stringify(N)); } }
{ // 自己做的歌
  const { PRESETS, presetList, tuneSong, tuneStep, cleanTune } = await import('../public/js/tune.js'); for (let i = 0; i < PRESETS.length; i++) { const d = new Map(presetList(i)); for (const [k, v] of d) assert.deepEqual(cleanTune(k, v), v, k); let n = 0; const V = { tone: (t, a, b, c, v) => { assert.ok(a > 20 && a < 9000 && v < 1); n++; }, pad: () => n++, noise: () => n++ }, s = tuneSong(d, true); assert.equal(s.beats, 64); for (let k = 0; k < 128; k++) tuneStep(V, s, k, k, 0.6); assert.ok(n > 200); }
  assert.equal(cleanVal('t:0:3', 70000), 70000 & 65535); assert.equal(cleanVal('t:0:12', { a: 'x', b: '開朗', s: 0 }), null); const doc = new Map(newDoc({ moves })); doc.set('o', { ...doc.get('o'), on: true, bpm: 130 }); const { songOf } = await import('../public/js/roomdoc.js'); assert.equal(songOf(doc).bpm, 130); assert.equal(compileTeam(doc, songOf(doc)).acts[0].bpm, 130); }
{ // 小組賽：示範隊伍、名單大小、4 組賽程
  const { teamEntries, teamSize, teamEntry } = await import('../public/js/teams.js'), { bracket, judge, awards, ranking } = await import('../public/js/contest.js');
  const E = teamEntries([]); assert.equal(E.length, 4); console.log('示範隊伍', E.map(e => `${e.mech} ${e.own}+${e.sync}=${e.auto}`)); assert.ok(new Set(E.map(e => e.auto)).size === 4 && E[0].auto > E[3].auto);
  for (const e of E) { const A = SC.cast(e.dance); assert.equal(A.length, e.n); let m = 9; for (let t = -2; t < e.dance.beats * 60 / e.dance.bpm; t += 0.1) { const o = A.map(a => SC.actorAt(a, t)); assert.ok(o.every(x => x.visible)); for (let i = 0; i < o.length; i++) for (let j = i + 1; j < o.length; j++) m = Math.min(m, Math.hypot(o[i].x - o[j].x, o[i].z - o[j].z)); } assert.ok(m > 0.4, e.mech + m); }
  const real = k => Array.from({ length: k }, (_, i) => ({ id: 'g' + (i + 1), code: String(100000 + i), doc: newDoc({ moves }) })); assert.deepEqual([1, 4, 5, 8, 10].map(k => teamEntries(real(k)).length), [4, 4, 8, 8, 10]); assert.equal(teamSize(teamEntries(real(5))), 8); assert.ok(teamEntry({ id: 'g1', code: '1', doc: [['n', 2]] }).empty);
  const top = ranking(E, null, {}).map(r => r.id), done = [null, null, null, null], by = Object.fromEntries(E.map(e => [e.id, e])); for (let i = 4; i < 8; i++) { const x = bracket(top, done)[i]; done.push(judge(by[x.a], by[x.b], [0, 0], [by[x.a].sync, by[x.b].sync])); } const W = awards(done, null, {}); assert.equal(W.top[0], top[0]); assert.equal(new Set(W.top).size, 3); }
console.log('合舞文件通過');

/* ---------------- 真的連上後端 ---------------- */
const H = process.env.ROOM_HOST || 'http://127.0.0.1:8787', O = { Origin: 'http://localhost:8630' }; let up = false; try { up = (await fetch(H + '/has/123456', { headers: O, signal: AbortSignal.timeout(8000) })).ok; } catch { /* 沒開 */ }
if (!up) { console.log('沒有開本機後端，跳過連線測試'); process.exit(0); }
const wait = ms => new Promise(r => setTimeout(r, ms)), until = async (f, ms = 6000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('等太久 ' + f); await wait(20); } };
assert.equal((await fetch(H + '/new', { method: 'POST' })).status, 403); const { code } = await (await fetch(H + '/new', { method: 'POST', headers: O })).json(); assert.match(code, /^\d{6}$/);
const join = (name, cid = name) => { const L = { log: [] }; L.k = new Link({ code, name, cid, host: H, headers: O, on: { doc: o => { L.hi = o; L.docs = (L.docs || 0) + 1; }, set: k => L.log.push(...k), mem: () => {}, play: at => { L.at = at; }, stop: () => {}, vers: v => { L.vers = v; }, gone: w => { L.gone = w; } } }); return L; };
const P = []; for (let i = 0; i < 4; i++) { P.push(join('p' + i)); await until(() => P[i].hi); if (P[i].hi.empty) P[i].k.put(newDoc({ moves })); await wait(150); }
await until(() => P.every(p => p.k.members.length === 4)); assert.equal(new Set(P[0].k.members.map(m => m.color)).size, 4); const same = () => { const s = P.map(p => JSON.stringify([...p.k.doc].sort((a, b) => (a[0] < b[0] ? -1 : 1)))); return s.every(x => x === s[0]); }; const calm = async () => { try { await until(() => P.every(p => p.k.up && !p.k.pending()) && same(), 25000); } catch (e) { console.log(P.map(p => [p.k.up, p.k.seq, p.k.fly.size, p.k.queue.size, p.k.tries, p.gone, p.k.doc.size])); throw e; } };
await calm(); console.log('四個人看到同一份', P[0].k.doc.size);
{ // 同時亂改：每人 120 次，搬積木、改數字、刪積木、改流程，中間隨機斷線
  for (let r = 0; r < 120; r++) { for (const p of P) { const d = p.k.doc, m = rnd(4), B = blocksOf(d, m), ids = Object.keys(B), id = ids[rnd(ids.length)], b = B[id], w = rnd(10); if (!b) continue;
      if (w < 4 && b.fields.NUM) p.k.put([[`b:${m}:${id}`, { ...b, fields: { NUM: { name: 'NUM', value: rnd(99) } } }]]); else if (w < 6) p.k.put([['s:' + rnd(8), { f: ['一字', '圓形', '箭頭'][rnd(3)], c: rnd(4) }]]); else if (w === 6 && ids.length > 12 && !b.shadow) p.k.put([[`b:${m}:${id}`, null]]);
      else if (w === 7) p.k.put([[`b:${m}:new${r}${p.k.name}`, { id: 'x', opcode: 'dance_wait', next: null, parent: null, inputs: {}, fields: {}, shadow: false, topLevel: true, x: rnd(300), y: rnd(300) }]]); else if (b.topLevel) p.k.put([[`b:${m}:${id}`, { ...b, x: rnd(400), y: rnd(400) }]]); if (rnd(60) === 0 && p.k.ws) p.k.ws.close(); } await wait(15); }
  await calm(); for (let m = 0; m < 4; m++) sound(blocksOf(P[0].k.doc, m)); console.log('同時亂改 480 次、隨機斷線後，四份完全一樣'); }
{ // 刪除和修改撞在一起：刪除為準，兩邊都一樣
  const [a, b] = P, k = 'b:1:hit'; a.k.put([[k, { opcode: 'dance_wait', inputs: {}, fields: {}, topLevel: true, x: 1, y: 1 }]]); await calm(); a.k.put([[k, null]]); a.k.flush(); b.k.put([[k, { opcode: 'dance_wait', inputs: {}, fields: {}, topLevel: true, x: 90, y: 1 }]]); b.k.flush(); await calm(); assert.ok(!a.k.doc.has(k), '刪除為準'); a.k.put([[k, { opcode: 'dance_wait', inputs: {}, fields: {}, topLevel: true, x: 5, y: 1 }]]); await calm(); assert.ok(b.k.doc.has(k), '知道被刪了再放回來，可以'); }
{ // 四個人同時點同一列鼓的不同格子：全部都要留下；同時有人取消也要算
  P[0].k.put([['t:0:0', 0]]); await calm(); for (let k = 0; k < 16; k++) { const p = P[k % 4]; p.k.put([['t:0:0', (p.k.doc.get('t:0:0') || 0) | (1 << k)]]); if (k % 3 === 0) await wait(25); } await calm(); assert.equal(P[0].k.doc.get('t:0:0'), 65535, '同一列都留下'); P[1].k.put([['t:0:0', P[1].k.doc.get('t:0:0') & ~2]]); P[2].k.put([['t:0:0', P[2].k.doc.get('t:0:0') & ~4]]); await calm(); assert.equal(P[3].k.doc.get('t:0:0'), 65535 & ~6, '同時取消'); console.log('同一列同時點，格子都有留下'); }
{ // 離線時點格子，別人也點同一列
  const [a, b] = P; a.k.open = () => {}; a.k.lose(0); a.k.put([['t:2:3', 5]]); b.k.put([['t:2:3', (b.k.doc.get('t:2:3') || 0) | 64]]); await wait(300); delete a.k.open; a.k.open(); await calm(); assert.equal(b.k.doc.get('t:2:3') & 69, 69, '離線點的格子和別人點的都在'); }
{ // 離線改，連回來補送；別人同時也改了別的地方
  const [a, b] = P; a.k.open = () => {}; a.k.ws.close(); await until(() => !a.k.up); a.k.put([['s:1', { f: 'V字', c: 2 }]]); b.k.put([['s:2', { f: '縱隊', c: 1 }]]); await wait(300); delete a.k.open; a.k.open(); await calm(); assert.equal(b.k.doc.get('s:1').f, 'V字'); assert.equal(a.k.doc.get('s:2').f, '縱隊'); }
{ // 版本：存一版、亂刪、換回來
  const [a, b] = P, before = JSON.stringify([...b.k.doc].sort()); a.k.send({ t: 'mark' }); await until(() => a.vers); const v = a.vers[0].id; b.k.put([...b.k.doc.keys()].filter(k => k.startsWith('b:0:')).map(k => [k, null])); await calm(); assert.ok(!Object.keys(blocksOf(a.k.doc, 0)).length); a.k.send({ t: 'back', v }); await wait(400); await calm(); assert.equal(JSON.stringify([...b.k.doc].sort()), before); a.vers = null; a.k.send({ t: 'vers' }); await until(() => a.vers); assert.ok(a.vers.length >= 2); }
{ await wait(1600); P[2].k.send({ t: 'play' }); await until(() => P.every(p => p.at)); const s = P.map(p => p.at); assert.ok(Math.max(...s) - Math.min(...s) < 60); console.log('一起試跳，四台的開始時間差', (Math.max(...s) - Math.min(...s)).toFixed(0), '毫秒'); }
{ const q = join('p0'); await until(() => q.hi && P[0].gone === 'moved'); assert.equal(q.k.members.length || 4, 4); const z = new Link({ code: '100001', name: 'z', cid: 'z', host: H, headers: O, on: { doc() {}, set() {}, mem() {}, state() {}, gone: w => { z.gone = w; } } }); await until(() => z.gone === 'none'); q.k.close(); }
P.forEach(p => p.k.close()); console.log('合舞連線通過'); process.exit(0);
