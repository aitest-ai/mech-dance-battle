// 合舞共編：文件規則（不需要網路）＋連上本機後端的多人測試（有開 wrangler dev 才跑）
import assert from 'node:assert/strict';
import { newDoc, normalize, blocksOf, compileTeam, cleanVal, places, flowOf, projectAll } from '../public/js/roomdoc.js';
import { Link } from '../public/js/roomlink.js';
import { songById } from '../public/js/songs.js';
import { DEMO_ENTRIES } from '../public/js/demo.js';
import * as SC from '../public/js/stagecraft.js';
const moves = Array.from({ length: 8 }, (_, i) => DEMO_ENTRIES[i].dance.poses[0]), song = songById('final');
{ // 新的一組：四台都能跳、每個值都通過檢查
  const list = newDoc({ moves }), doc = new Map(list); for (const [k, v] of list) assert.ok(cleanVal(k, v) !== null, k);
  const T = compileTeam(doc, song); assert.equal(T.n, 4); T.list.forEach(c => { assert.equal(c.error, null); assert.ok(c.dance.cues.length > 20); });
  const A = T.acts.map(d => SC.cast(d)[0]); let m = 9; for (let t = -1; t < 39; t += 0.05) { const o = A.map(a => SC.actorAt(a, t)); for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) m = Math.min(m, Math.hypot(o[i].x - o[j].x, o[i].z - o[j].z)); } console.log('合舞走位最近的距離', m.toFixed(2)); assert.ok(m > 0.4);
  for (let n = 1; n <= 4; n++) for (const p of places(flowOf(doc), n, [])) { assert.equal(p.length, n); assert.ok(p.every(Boolean)); } JSON.stringify(projectAll(doc));
  assert.equal(cleanVal('b:0:x', { opcode: '<img>' }), null); assert.equal(cleanVal('s:0', { f: '亂寫', c: 0 }), null); }
let seed = 7; const rnd = n => { seed = (seed * 16807) % 2147483647; return seed % n; };
// 檢查積木圖沒有斷：每一塊都接在正確的地方、沒有繞圈
const sound = B => { const seen = new Set(); const go = (id, p) => { assert.ok(B[id], '接到不存在的積木'); assert.ok(!seen.has(id), '同一塊出現兩次'); seen.add(id); assert.equal(B[id].parent, p); if (B[id].next) go(B[id].next, id); for (const i of Object.values(B[id].inputs)) { if (i.block) go(i.block, id); if (i.shadow && i.shadow !== i.block) seen.add(i.shadow); } }; for (const [id, b] of Object.entries(B)) if (b.topLevel) go(id, null); assert.equal(seen.size, Object.keys(B).length, '有積木不見了'); };
{ for (let r = 0; r < 400; r++) { const B = blocksOf(new Map(newDoc({ moves })), 0), ids = Object.keys(B); for (let i = 0; i < 1 + rnd(8); i++) { const a = ids[rnd(ids.length)], c = ids[rnd(ids.length)]; const w = rnd(4); if (!B[a]) continue; if (w === 0) delete B[a]; else if (w === 1) B[a].next = c; else if (w === 2) B[a].parent = c; else { B[a].next = c; if (B[c]) { B[c].parent = a; B[c].topLevel = false; } } } const N = normalize(B); sound(N); assert.equal(JSON.stringify(normalize(N)), JSON.stringify(N)); } }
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
{ // 離線改，連回來補送；別人同時也改了別的地方
  const [a, b] = P; a.k.open = () => {}; a.k.ws.close(); await until(() => !a.k.up); a.k.put([['s:1', { f: 'V字', c: 2 }]]); b.k.put([['s:2', { f: '縱隊', c: 1 }]]); await wait(300); delete a.k.open; a.k.open(); await calm(); assert.equal(b.k.doc.get('s:1').f, 'V字'); assert.equal(a.k.doc.get('s:2').f, '縱隊'); }
{ // 版本：存一版、亂刪、換回來
  const [a, b] = P, before = JSON.stringify([...b.k.doc].sort()); a.k.send({ t: 'mark' }); await until(() => a.vers); const v = a.vers[0].id; b.k.put([...b.k.doc.keys()].filter(k => k.startsWith('b:0:')).map(k => [k, null])); await calm(); assert.ok(!Object.keys(blocksOf(a.k.doc, 0)).length); a.k.send({ t: 'back', v }); await wait(400); await calm(); assert.equal(JSON.stringify([...b.k.doc].sort()), before); a.vers = null; a.k.send({ t: 'vers' }); await until(() => a.vers); assert.ok(a.vers.length >= 2); }
{ await wait(1600); P[2].k.send({ t: 'play' }); await until(() => P.every(p => p.at)); const s = P.map(p => p.at); assert.ok(Math.max(...s) - Math.min(...s) < 60); console.log('一起試跳，四台的開始時間差', (Math.max(...s) - Math.min(...s)).toFixed(0), '毫秒'); }
{ const q = join('p0'); await until(() => q.hi && P[0].gone === 'moved'); assert.equal(q.k.members.length || 4, 4); const z = new Link({ code: '100001', name: 'z', cid: 'z', host: H, headers: O, on: { doc() {}, set() {}, mem() {}, state() {}, gone: w => { z.gone = w; } } }); await until(() => z.gone === 'none'); q.k.close(); }
P.forEach(p => p.k.close()); console.log('合舞連線通過'); process.exit(0);
