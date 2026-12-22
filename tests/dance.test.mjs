// 舞蹈引擎的單元測試：node tests/dance.test.mjs
import assert from 'node:assert/strict';
import { fromLandmarks, poseDistance, poseSimilarity, REST, maxJointDelta, normPose, fixBody, BODY, angleBetween } from '../public/js/pose.js';
import { RULES, simulate, scoreDance, travelSec, poseAt } from '../public/js/score.js';

// 造一組假的關鍵點：學生面對鏡頭。給「機甲座標」的手臂方向（x 畫面右、y 上、z 往前），換成 MediaPipe 的座標：
// 影像 x 往右（學生的左肩在畫面右邊）、y 往下；3D 世界座標 z 越小越靠近鏡頭。
function fake({ la = [-0.1, -1, 0], lb = [-0.1, -1, 0], ra = [0.1, -1, 0], rb = [0.1, -1, 0], tilt = 0, hide = [] } = {}) {
  const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0 })), wl = lm.map(() => ({ x: 0, y: 0, z: 0 }));
  const toMP = d => { const n = Math.hypot(...d); return [-d[0] / n, -d[1] / n, -d[2] / n]; };
  const rad = d => d * Math.PI / 180, L1 = 0.28, L2 = 0.26, dy = Math.tan(rad(tilt)) * 0.18;
  const set = (i, p) => { wl[i] = { x: p[0], y: p[1], z: p[2] }; lm[i] = { x: 0.5 + p[0] * 0.75, y: 0.45 + p[1] * 1.0, visibility: hide.includes(i) ? 0.1 : 1 }; };
  const SL = [0.18, -0.45 + dy, 0], SR = [-0.18, -0.45 - dy, 0];
  set(11, SL); set(12, SR); set(23, [0.12, 0, 0]); set(24, [-0.12, 0, 0]); set(7, [0.07, -0.62, 0]); set(8, [-0.07, -0.62, 0]);
  const arm = (S, e, w, a, b) => { const A = toMP(a), B = toMP(b); const E = S.map((v, k) => v + A[k] * L1), W = E.map((v, k) => v + B[k] * L2); set(e, E); set(w, W); };
  arm(SL, 13, 15, la, lb); arm(SR, 14, 16, ra, rb);
  return { lm, wl };
}
const near = (a, b, tol = 2) => assert.ok(Math.abs(a - b) <= tol, `${a} 應該接近 ${b}`);
const dirNear = (v, w, tol = 8) => assert.ok(angleBetween(v, w) <= tol, `${JSON.stringify(v)} 應該接近 ${JSON.stringify(w)}`);
const read = o => { const f = fake(o); return fromLandmarks(f.lm, 4 / 3, REST, f.wl); };

// 1. 關鍵點 → 手臂方向
{
  let p = read({ la: [-1, 0, 0], lb: [-1, 0, 0], ra: [1, 0, 0], rb: [1, 0, 0] }).pose;          // T 字
  dirNear(p.la, [-1, 0, 0]); dirNear(p.ra, [1, 0, 0]); dirNear(p.lb, [-1, 0, 0]); near(p.lean, 0);
  p = read({ la: [0, 0, 1], lb: [0, 0, 1], ra: [0, 0, 1], rb: [0, 0, 1] }).pose;               // 雙手往前伸：一定在身體前面
  assert.ok(p.la[2] > 0.9 && p.ra[2] > 0.9 && p.lb[2] > 0.9);
  p = read({ la: [0, 1, 0], lb: [0, 1, 0] }).pose; dirNear(p.la, [0, 1, 0]);                    // 舉左手（左手 = 畫面左邊的機甲手臂）
  p = read({ la: [-1, 0, 0], lb: [0, 1, 0] }).pose; dirNear(p.la, [-1, 0, 0]); dirNear(p.lb, [0, 1, 0]); // 平舉再往上彎
  p = read({ tilt: 10 }).pose; near(p.lean, 10, 3);                                             // 往學生的左邊傾
  // 在胸前揮手（左手往右揮過身體）：不會穿過胸口，而是在胸口前面
  p = read({ la: [0.2, -0.6, 0.4], lb: [1, 0.2, 0.1] }).pose;
  assert.ok(p.la[2] > 0.3 && p.lb[2] > 0.1, '手在身體前面');
  const S = [-BODY.sh, 0, 0], E = S.map((v, k) => v + p.la[k] * BODY.L1), H = E.map((v, k) => v + p.lb[k] * BODY.L2);
  assert.ok(H[2] > 0.24 || Math.abs(H[0]) > 0.27, '手腕沒有穿進胸口');
  // 看不清楚的手沿用上一幀
  const f = fake(); f.lm[13].visibility = 0.1;
  const r = fromLandmarks(f.lm, 4 / 3, normPose({ ...REST, la: [-1, 0, 0] }), f.wl); assert.equal(r.ok.l, false); dirNear(r.pose.la, [-1, 0, 0], 1);
  // 沒有 3D 資料時退回只看畫面（分不出前後，但左右上下要對）
  const g = fake({ la: [-1, 0, 0], lb: [-1, 0, 0] }); const q = fromLandmarks(g.lm, 4 / 3, REST, null).pose; dirNear(q.la, [-1, 0, 0], 10);
}
// 2. 格式換算、穿過身體的修正、姿勢差異
{
  const old = normPose({ lu: 90, lf: 90, ru: 0, rf: 0, lean: 5, head: 0 });                     // 舊格式：左手平舉、前臂往上彎
  dirNear(old.la, [-1, 0, 0], 1); dirNear(old.lb, [0, 1, 0], 1); dirNear(old.ra, [0, -1, 0], 1); assert.equal(old.lean, 5);
  const cross = fixBody({ ...REST, lb: [1, 0, 0], la: [0.3, -0.9, 0] });                       // 前臂往內橫過胸口
  assert.ok(cross.lb[2] > 0.3, '前臂被推到胸口前面');
  const back = normPose({ ...REST, la: [0, -0.5, -0.9], lb: [0.5, 0, -0.9] });                  // 手在背後：留在背後
  assert.ok(back.lb[2] < 0);
  const A = normPose({ la: [0, -1, 0], lb: [0, -1, 0], ra: [0, -1, 0], rb: [0, -1, 0] }), B = normPose({ la: [-1, 0, 0], lb: [-1, 0, 0], ra: [1, 0, 0], rb: [1, 0, 0] });
  near(poseDistance(A, B), 90, 0.5); assert.equal(poseDistance(A, A), 0); near(poseSimilarity(A, B), 0.25, 0.01);
  assert.equal(Math.round(maxJointDelta(A, B)), 90); near(travelSec(A, B), 0.375, 0.003);
  assert.deepEqual(normPose(normPose(B)), normPose(B)); // 再算一次結果一樣
}
// 3. 排隊與慢到位
const P = [{ lu: 140, lf: 0, ru: 140, rf: 0, lean: 0, head: 0 }, { lu: 0, lf: 0, ru: 0, rf: 0, lean: 0, head: 0 }, { lu: 90, lf: 90, ru: 90, rf: -90, lean: 10, head: 0 }];
const T = RULES.TPB;
{
  // 100 BPM 一拍 0.6 秒，140 度要 0.583 秒：每拍換一次剛好來得及
  const ok = simulate({ v: 1, bpm: 100, beats: 4, poses: P, cues: [0, 1, 2, 3].map(b => ({ t: b * T, p: b % 2 })) });
  assert.ok(ok.moves.every(m => m.late < 1e-9));
  assert.ok(ok.moves[0].start < 0); // 第一拍的舞步在預備拍裡就先出發
  // 200 BPM 一拍 0.3 秒：來不及，越排越慢
  const fast = simulate({ v: 1, bpm: 200, beats: 4, poses: P, cues: [0, 1, 2, 3].map(b => ({ t: b * T, p: b % 2 })) });
  assert.ok(fast.moves[3].late > fast.moves[1].late && fast.moves[1].late > 0.1);
  const mid = poseAt(ok, (ok.moves[1].start + ok.moves[1].arrive) / 2); near(angleBetween(mid.la, [0, -1, 0]), 70, 2);
}
// 4. 評分
{
  const mk = (seq, bpm = 100) => ({ v: 1, bpm, beats: seq.length, poses: P, cues: seq.map((p, b) => p < 0 ? null : { t: b * T, p }).filter(Boolean) });
  const good = scoreDance(mk([0, 1, 0, 1, 0, 2, 0, 2, 0, 1, 0, 1, 2, 1, 2, 0]));
  const flat = scoreDance(mk([0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1]));
  const lazy = scoreDance(mk([0, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1]));
  const empty = scoreDance(mk(Array(16).fill(-1)));
  const rush = scoreDance(mk([0, 1, 0, 1, 0, 2, 0, 2, 0, 1, 0, 1, 2, 1, 2, 0], 220));
  const far = scoreDance({ v: 1, bpm: 100, beats: 16, poses: [{ ...P[0], lu: 190, ru: 190 }, P[1]], cues: Array.from({ length: 16 }, (_, b) => ({ t: b * T, p: b % 2 })) });
  assert.ok(far.beat < 8 && far.detail.missed > 4); // 每拍在「舉到最高」和「放下」之間換：來不及，越來越慢
  console.table({ good, flat, lazy, empty, rush, far }, ['beat', 'rich', 'struct', 'done', 'auto']);
  console.log(good.detail.bars, flat.detail.bars, lazy.detail.bars);
  assert.ok(good.auto > flat.auto && flat.auto > lazy.auto && lazy.auto > empty.auto);
  assert.equal(empty.auto, 0); assert.ok(flat.struct === 0); assert.ok(rush.beat < good.beat - 5);
  assert.ok(good.auto <= good.max && good.auto > 50);
  const offgrid = scoreDance({ v: 1, bpm: 100, beats: 16, poses: P, cues: Array.from({ length: 16 }, (_, b) => ({ t: b * T + 6, p: b % 2 ? 1 : 2 })) });
  assert.ok(offgrid.beat < good.beat - 4 && offgrid.beat > 5); // 每個都排在四分之一拍上：沒對在格線
  assert.deepEqual(scoreDance(mk([0, 1, 2, 1])).detail, scoreDance(mk([0, 1, 2, 1])).detail); // 結果固定
}
console.log('全部通過');

// 5. 直譯器：Scratch 作品 → DanceV1
import { runProject } from '../public/js/compile.js';
import { build, starterProject } from '../public/js/starter.js';
{
  const slots = [P[0], P[1], P[2], null, null, null, null, null], song = { bpm: 100, beats: 16 };
  const run = make => runProject(build(make), slots, song);
  const ts = r => r.dance.cues.map(c => `${c.t / T}:${c.p}`).join(' ');
  // 起始作品：舞步 1、2 輪流 4 次
  let r = runProject(starterProject(), slots, song);
  assert.equal(r.error, null); assert.equal(ts(r), '0:0 1:1 2:0 3:1 4:0 5:1 6:0 7:1'); assert.ok(r.concepts.重複);
  // 「在第 n 拍擺好」、半拍、變數與運算
  r = run(b => { b.hat([b.hit(1, 1), b.hit(2.5, 2), b.set('拍', 5), b.repeat(3, [b.hit(b.v('拍'), 3), b.change('拍', 2)])]); });
  assert.equal(ts(r), '0:0 1.5:1 4:2 6:2 8:2');
  // 重複無限次 + 等待：走到歌曲結尾自己停
  r = run(b => { b.hat([b.forever([b.pose(1), b.wait(2), b.pose(2), b.wait(2)])]); });
  assert.equal(r.dance.cues.length, 8); assert.ok(!r.dance.timeout);
  // 重複無限次沒有等待：逾時，穩定完成 0 分
  r = run(b => { b.hat([b.forever([b.pose(1)])]); });
  assert.ok(r.dance.timeout && r.warns.length); assert.equal(scoreDance(r.dance).done, 0);
  // 等待 0.6 秒 = 1 拍（100 BPM）；等待 0.5 秒會漸漸離開拍點
  r = run(b => { b.hat([b.repeat(4, [b.pose(1), b.waitSec(0.6), b.pose(2), b.waitSec(0.6)])]); });
  assert.equal(ts(r), '0:0 1:1 2:0 3:1 4:0 5:1 6:0 7:1');
  r = run(b => { b.hat([b.repeat(8, [b.pose(1), b.waitSec(0.5), b.pose(2), b.waitSec(0.5)])]); });
  assert.ok(scoreDance(r.dance).beat < 16);
  // 廣播：接收的程式從現在的拍子開始；「廣播並等待」會把拍子往後推
  r = run(b => { b.when('副歌', [b.pose(3), b.wait(1), b.pose(1), b.wait(1)]); b.hat([b.pose(2), b.wait(2), b.broadcast('副歌', true), b.pose(2), b.wait(2), b.broadcast('副歌', false), b.pose(2)]); });
  assert.equal(ts(r), '2:2 3:0 6:2 7:0 0:1 4:1 6:1'.split(' ').sort((a, c) => parseFloat(a) - parseFloat(c)).join(' '));
  // 如果 + 現在第幾拍、腳步、還沒記住的舞步、沒有帽子積木
  r = run(b => { b.hat([b.feet('踏步'), b.repeat(8, [b.iff(b.op('gt', b.beat(), 8), [b.pose(3)], [b.pose(1)]), b.wait(2)]), b.pose(5)]); });
  assert.equal(ts(r), '0:0 2:0 4:0 6:0 8:2 10:2 12:2 14:2'); assert.deepEqual(r.dance.feet, [{ t: 0, f: 'step' }]);
  r = run(b => { b.hat([b.pose(5), b.pose(9), b.pose(1)]); });
  assert.equal(r.dance.cues.length, 1); assert.equal(r.warns.length, 2);
  r = run(b => { b.when('x', [b.pose(1)]); }); assert.ok(r.error && !r.dance);
  // 空格子不會留在存檔裡
  r = runProject(build(b => { b.hat([b.pose(1), b.wait(1), b.pose(3)]); }), [P[0], null, P[2]], song);
  assert.equal(r.dance.poses.length, 2); assert.equal(ts(r), '0:0 1:1');
  console.log('直譯器通過');
}

// 6. M2：特效、解鎖限制、上色、五關
import { LEVELS, checkLevel, unlocks } from '../public/js/levels.js';
import { SONGS } from '../public/js/songs.js';
{
  const P8 = [P[0], P[1], P[2], { ...P[1], lu: 30, ru: 160 }, null, null, null, null];
  const prac = { id: 'practice', bpm: 100, beats: 16 };
  const go = (make, opts, song = prac, slots = P8) => { const compiled = runProject(build(make), slots, song, opts); return { compiled, result: compiled.dance && scoreDance(compiled.dance), songId: song.id }; };
  // 特效與腳步：沒解鎖就忽略並提醒
  let c = go(b => { b.hat([b.fx('煙火'), b.feet('踏步'), b.pose(1), b.wait(2), b.fx('閃光')]); }).compiled;
  assert.deepEqual(c.dance.fx, [{ t: 0, k: 'firework' }, { t: 48, k: 'flash' }]); assert.equal(c.dance.feet.length, 1);
  c = go(b => { b.hat([b.fx('煙火'), b.feet('踏步'), b.pose(1), b.pose(4)]); }, { feet: false, fx: false, cap: 2 }).compiled;
  assert.equal(c.dance.fx.length + c.dance.feet.length, 0); assert.equal(c.warns.length, 3); assert.equal(c.dance.cues.length, 1);
  // 上色
  c = go(b => { b.hat([b.pose(1)]); b.paint([b.color('配色', '#123456'), b.name('閃電號')]); }).compiled;
  assert.deepEqual(c.look, { accent: '#123456', name: '閃電號' }); assert.deepEqual(c.dance.look, c.look);
  // 解鎖
  assert.deepEqual(unlocks(0), { slots: 2, feet: false, fx: false, songs: false });
  assert.deepEqual(unlocks(5), { slots: 8, feet: true, fx: true, songs: true });
  assert.ok(SONGS.every(s => s.beats % 4 === 0 && s.bpm >= 60) && SONGS.filter(s => s.free).map(s => s.id).join() === 'practice,contest');
  const ok = (n, ctx) => checkLevel(n, ctx).ok, why = (n, ctx) => checkLevel(n, ctx).why;
  // 第 1 關：起始作品只排 8 拍不能過；排滿 16 拍可以
  assert.ok(!ok(1, go(b => { b.hat([b.repeat(4, [b.pose(1), b.wait(1), b.pose(2), b.wait(1)])]); })));
  assert.match(why(1, go(b => { b.hat([b.repeat(4, [b.pose(1), b.wait(1), b.pose(2), b.wait(1)])]); })), /第 9 拍/);
  assert.ok(ok(1, go(b => { b.hat([b.repeat(8, [b.pose(1), b.wait(1), b.pose(2), b.wait(1)])]); })));
  assert.ok(!ok(1, go(b => { b.hat([b.repeat(16, [b.pose(1), b.wait(1)])]); })));
  // 第 2 關：要用重複、結構 12 分以上
  assert.ok(!ok(2, go(b => { b.hat([b.repeat(8, [b.pose(1), b.wait(1), b.pose(2), b.wait(1)])]); })));
  assert.ok(ok(2, go(b => { b.hat([b.repeat(2, [b.pose(1), b.wait(1), b.pose(2), b.wait(1), b.pose(1), b.wait(1), b.pose(2), b.wait(1)]), b.repeat(1, [b.pose(3), b.wait(1), b.pose(2), b.wait(1), b.pose(3), b.wait(1), b.pose(2), b.wait(1)]), b.repeat(2, [b.pose(1), b.wait(1), b.pose(3), b.wait(1)])]); })));
  // 第 3 關：自己的積木，用兩次
  const chorus = b => b.def('副歌', [b.pose(3), b.wait(1), b.pose(1), b.wait(1)]);
  assert.match(why(3, go(b => { chorus(b); b.hat([b.call('副歌'), b.pose(2)]); })), /兩次/);
  assert.ok(ok(3, go(b => { chorus(b); b.hat([b.call('副歌'), b.pose(2), b.wait(2), b.call('副歌')]); })));
  // 第 4 關：變數放進舞步積木
  assert.match(why(4, go(b => { b.hat([b.set('x', 1), b.pose(1)]); })), /數字/);
  assert.ok(ok(4, go(b => { b.hat([b.set('拍', 1), b.repeat(4, [b.hit(b.v('拍'), 1), b.change('拍', 2)])]); })));
  // 第 5 關：如果 + 現在第幾拍 + 後半不一樣
  assert.match(why(5, go(b => { b.hat([b.repeat(8, [b.iff(b.op('gt', b.v('x'), 8), [b.pose(3)], [b.pose(1)]), b.wait(2)])]); })), /現在第幾拍/);
  assert.ok(ok(5, go(b => { b.hat([b.repeat(8, [b.iff(b.op('gt', b.beat(), 8), [b.pose(3)], [b.pose(1)]), b.wait(1), b.pose(2), b.wait(1)])]); })));
  // 程式停不下來就不能過關
  assert.ok(!ok(2, go(b => { b.hat([b.forever([b.pose(1)])]); })));
  assert.equal(LEVELS.length, 5);
  console.log('五關與 M2 通過');
}

// 7. 手勢：用真人照片（MediaPipe 官方測試照片）的關鍵點驗證
import fs from 'node:fs';
import { readHand, toPixels, handSize, gestDistance, normGest, normHand, lerpGest, aim, nextMode, handPoints, RELAX } from '../public/js/hand.js';
import { gestAt, SHOW } from '../public/js/score.js';
{
  const real = JSON.parse(fs.readFileSync(new URL('./hands.json', import.meta.url))), H = {};
  for (const [k, v] of Object.entries(real)) H[k] = v.hands.map(h => { const lm = h.lm.map(p => ({ x: p[0], y: p[1], z: p[2] })), side = h.side === 'Left' ? 'l' : 'r'; return { side, size: handSize(lm, v.w, v.h), h: readHand(toPixels(lm, v.w, v.h), side) }; });
  const bent = h => h.c.map(v => v > 0.5 ? 1 : 0).join('');
  assert.equal(bent(H.victory[0].h), '10011'); assert.equal(bent(H.pointing_up[0].h), '10111'); assert.equal(bent(H.fist[0].h), '11111'); assert.equal(bent(H.thumb_up[0].h), '01111');
  for (const x of [...H.right_hands, ...H.left_hands]) { assert.equal(bent(x.h), '00000'); assert.ok(x.h.s > 0.4, '手指張開'); }
  assert.ok(H.fist[0].h.n[2] > 0.8 && H.victory[0].h.n[2] > 0.8, '手心朝鏡頭'); assert.ok(H.right_hands[0].h.n[2] < -0.8 && H.left_hands[1].h.n[2] < -0.8, '手背朝鏡頭');
  assert.ok(Object.values(H).flat().every(x => x.size > 0.16), '特寫照片都要認成手部模式');
  const G = k => normGest({ r: H[k][0].h }), names = ['victory', 'pointing_up', 'fist', 'thumb_up', 'right_hands'];
  names.forEach((a, i) => names.forEach((b, j) => { const d = gestDistance(G(a), G(b)); assert.ok(i === j ? d < 0.01 : d > RULES.DISTINCT, `${a} ${b} ${d}`); }));
  assert.deepEqual(normHand(normHand(H.fist[0].h)), normHand(H.fist[0].h));
  assert.equal(lerpGest(RELAX, G('fist'), 0).r, null); assert.ok(Math.abs(lerpGest(RELAX, G('fist'), 1).r.c[2] - 1) < 1e-6);
  // 手心朝觀眾的手勢：前臂往上、平舉、垂下都還是朝觀眾
  for (const b of [[0, 1, 0], [-1, 0, 0], [1, 0, 0], [-0.16, -0.93, 0.33]]) { const n = Math.hypot(...b); assert.ok(aim({ a: [0, 1, 0], n: [0, 0, 1] }, b.map(v => v / n)).n[2] > 0.9, String(b)); }
  assert.ok(handPoints(H.victory[0].h, 'r').fingers.flat(2).every(Number.isFinite));
  // 自動切換：手要大而且穩定一段時間
  let st = { mode: 'body', since: 0 }; const go = (from, to, o) => { for (let t = from; t <= to; t += 100) st = nextMode(st, t, o); return st.mode; };
  assert.equal(go(1000, 1500, { size: 0.3 }), 'body'); assert.equal(go(1600, 1700, { size: 0 }), 'body'); assert.equal(go(1800, 3000, { size: 0.3 }), 'hand');
  assert.equal(go(3100, 4000, { size: 0 }), 'hand'); assert.equal(go(4100, 4200, { size: 0.3 }), 'hand'); assert.equal(go(4300, 6500, { size: 0 }), 'body');
  assert.equal(go(7000, 9000, { size: 0.19, body: true }), 'body'); // 看得到身體時，手伸向鏡頭不會誤切

  // 積木：手勢是另一軌，跟舞步同時進行
  const gs = [G('fist'), G('right_hands'), G('victory'), null], song = { bpm: 100, beats: 16 }, run = (make, g = gs, o) => runProject(build(make), [P[0], P[1], P[2]], song, o, g);
  let r = run(b => { b.when('手', [b.repeat(8, [b.gest(1), b.wait(1), b.gest(2), b.wait(1)])]); b.hat([b.broadcast('手'), b.repeat(8, [b.pose(1), b.wait(1), b.pose(2), b.wait(1)])]); });
  assert.equal(r.dance.cues.length, 16); assert.equal(r.dance.hcues.length, 16);
  let sc = scoreDance(r.dance); assert.equal(sc.beat, 20); assert.equal(sc.detail.distinct, 4); assert.equal(sc.detail.tracks, 2); assert.equal(sc.detail.hmoves.length, 16);
  assert.ok(gestAt(sc.sim, 0.6 * 2).r.c[1] > 0.9 && gestAt(sc.sim, 0.6 * 3).r.c[1] < 0.2);
  // 只有手勢也能拿高分，而且機甲會把手舉到胸前
  r = run(b => { b.hat([b.repeat(2, [b.gest(1), b.wait(1), b.gest(2), b.wait(1), b.gest(1), b.wait(1), b.gest(2), b.wait(1)]), b.repeat(4, [b.gest(3), b.wait(1), b.gest(2), b.wait(1)])]); });
  sc = scoreDance(r.dance); assert.ok(sc.auto > 50, `只有手勢 ${sc.auto}`); assert.deepEqual(poseAt(sc.sim, 3), SHOW);
  // 沒記住、沒解鎖的手勢會提醒；沒有手勢時資料裡不會多出欄位
  r = run(b => { b.hat([b.gest(4), b.gest(9), b.pose(1)]); }); assert.equal(r.warns.length, 2); assert.ok(!('gests' in r.dance));
  r = run(b => { b.hat([b.gest(3)]); }, gs, { cap: 2 }); assert.match(r.warns[0], /解鎖/);
  console.log('手勢通過');
}

// 8. 錄一小段、預設腳步
import { normItem, makeClip, sample as sampleClip, itemDistance, motion, first as cFirst } from '../public/js/clip.js';
import { footwork, FEET_KINDS } from '../public/js/feet.js';
{
  const wave = b => normPose({ ...REST, la: [-0.75, 0.6, 0.25], lb: [0.6 * Math.sin(b * Math.PI * 2), 0.9, 0.2] });
  // 模擬 25 張/秒、時間不整齊的畫面
  const rec = []; for (let t = 700; t < 2400; t += 34 + (t % 13)) rec.push({ t, v: wave((t - 1000) / 600) });
  const c = makeClip('body', rec, 1000, 600, 2); assert.equal(c.clip, 2); assert.equal(c.k.length, 9);
  for (const b of [0, 0.25, 0.75, 1.5, 2]) assert.ok(angleBetween(sampleClip('body', c, b).lb, wave(b).lb) < 9, `第 ${b} 拍`);
  assert.deepEqual(normItem('body', c), c); assert.ok(motion('body', c) > 18);
  assert.equal(makeClip('body', rec.filter(s => s.t < 1300 || s.t > 2050), 1000, 600, 2), null); // 中間斷掉超過一拍
  const slow = rec.filter((_, i) => i % 6 === 0); assert.ok(makeClip('body', slow, 1000, 600, 2)); // 慢電腦一秒 4 張也錄得起來
  assert.ok(itemDistance('body', c, wave(0)) > RULES.DISTINCT && itemDistance('body', c, c) < 0.01);
  // 手：偶爾掉一格會補起來
  const hs = rec.map((s, i) => ({ t: s.t, v: { l: null, r: i % 5 === 2 ? null : normHand({ c: Array(5).fill(0.5 + 0.5 * Math.sin((s.t - 1000) / 200)), s: 0, a: [0, 1, 0], n: [0, 0, 1] }) } }));
  const hc = makeClip('hand', hs, 1000, 600, 2); assert.ok(hc.k.every(g => g.r && !g.l)); assert.ok(motion('hand', hc) > 60);
  // 排進程式：等待 = 錄的拍數，接下一個剛好準時；等太短就會慢
  const song = { bpm: 100, beats: 16 }, S = [c, normPose(P[1]), null], run = make => scoreDance(runProject(build(make), S, song, undefined, []).dance);
  let r = run(b => { b.hat([b.repeat(4, [b.pose(1), b.wait(2), b.pose(2), b.wait(2)])]); });
  assert.ok(r.detail.moves.every(m => m.s === 1), JSON.stringify(r.detail.moves)); assert.equal(r.detail.cover, 1);
  assert.ok(angleBetween(poseAt(r.sim, 0.6 * 0.25).lb, wave(0.25).lb) < 9, '照著錄的動'); assert.ok(angleBetween(poseAt(r.sim, 0.6 * 4.75).lb, wave(0.75).lb) < 9, '第二次也一樣');
  r = run(b => { b.hat([b.repeat(8, [b.pose(1), b.wait(0.5), b.pose(2), b.wait(0.5)])]); }); assert.ok(r.beat < 8, `太快 ${r.beat}`);
  r = run(b => { b.hat([b.repeat(8, [b.pose(1), b.wait(2)])]); }); assert.equal(r.detail.still, 0); assert.equal(r.done, 10); // 錄的動作不算「沒有動」
  let prev = null; for (let t = -1; t < 9.6; t += 0.01) { const p = poseAt(r.sim, t); if (prev) assert.ok(angleBetween(prev.lb, p.lb) < 15, `${t.toFixed(2)} 秒突然跳動`); prev = p; }
  // 腳步：每一刻至少一隻腳平踩在地上，而且前後連續不會跳一下
  for (const k of Object.values(FEET_KINDS)) { let q = null; for (let b = 0; b < 12; b += 0.02) { const f = footwork(k, b); assert.ok([f.L, f.R].some(x => x.y === 0 && x.p === 0), `${k} ${b}`); const v = [f.dip, f.px, f.pz, f.L.x, f.L.y, f.L.z, f.R.x, f.R.y, f.R.z, f.L.w / 90, f.L.p / 90, f.R.p / 90]; if (q) v.forEach((x, i) => assert.ok(Math.abs(x - q[i]) < 0.075, `${k} 第 ${b.toFixed(2)} 拍不連續 ${i}`)); q = v; } }
  assert.equal(runProject(build(b => { b.hat([b.feet('弓步'), b.pose(1)]); }), S, song).dance.feet[0].f, 'lunge');
  console.log('錄一小段與腳步通過');
}

// 9. 賽制：海選、八強對戰表、對決、頒獎
{
  const T = await import('../public/js/contest.js'), { DEMO_ENTRIES } = await import('../public/js/demo.js'), { CONTEST } = T;
  assert.equal(DEMO_ENTRIES.length, CONTEST.SIZE); assert.equal(new Set(DEMO_ENTRIES.map(e => e.mech)).size, 16);
  const mine = { mech: '測試號', title: '測試', dance: DEMO_ENTRIES[2].dance }, E = T.makeEntries(mine), by = Object.fromEntries(E.map(e => [e.id, e]));
  assert.equal(E.length, 16); assert.ok(by.me && !by.d16); assert.ok(E.every(e => e.auto > 0 && e.auto <= 60)); assert.equal(by.me.auto, by.d3.auto); // 示範選手照同一套規則算分
  for (let seed = 1; seed <= 30; seed++) {
    const as = T.assign(E, seed); assert.equal(as.length, 5); assert.ok(!as.includes('me')); assert.deepEqual(as, T.assign(E, seed));
    const v = T.peerVotes(E, seed, as.slice(0, 3), as), none = T.peerVotes(E, seed, [], as); assert.ok(v[as[0]].votes === none[as[0]].votes + 1); assert.ok(Object.values(v).every(x => x.peer >= 0 && x.peer <= 25));
    const top = T.ranking(E, v).slice(0, 8).map(r => r.id), done = []; assert.deepEqual(T.bracket(top, [])[0], { a: top[0], b: top[7] }); assert.equal(T.bracket(top, [])[7].a, null);
    for (let i = 0; i < 8; i++) { const m = T.bracket(top, done)[i]; assert.ok(m.a && m.b && m.a !== m.b); const vs = T.crowdVotes(by[m.a], by[m.b], seed); assert.equal(vs[0] + vs[1], CONTEST.CROWD); done.push(T.judge(by[m.a], by[m.b], vs)); }
    const A = T.awards(done, v); assert.equal(new Set(A.top).size, 3); assert.ok(top.includes(A.top[0]) && by[A.popular]);
  }
  const a = { id: 'x', auto: 50, beat: 20 }, b = { id: 'y', auto: 40, beat: 10 };
  assert.deepEqual(T.judge(a, b, [5, 15]).total, [60, 70]); assert.equal(T.judge(a, b, [5, 15]).win, 'b'); assert.equal(T.judge(a, b, [0, 0]).win, 'a'); assert.equal(T.awards([], {}), null);
  console.log('賽制通過');
}
