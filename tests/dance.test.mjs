// 舞蹈引擎的單元測試：node tests/dance.test.mjs
import assert from 'node:assert/strict';
import { fromLandmarks, poseDistance, poseSimilarity, REST, maxJointDelta } from '../public/js/pose.js';
import { RULES, simulate, scoreDance, travelSec, poseAt } from '../public/js/score.js';

// 造一組假的關鍵點：學生面對鏡頭，所以學生的左肩在畫面右邊（x 比較大）
function fake({ l = [0, 0], r = [0, 0], tilt = 0 } = {}) {
  const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0 }));
  const set = (i, x, y) => lm[i] = { x: x / (4 / 3), y, visibility: 1 };
  const rad = d => d * Math.PI / 180, L = 0.15;
  const SLx = 0.767, SRx = 0.567, sy = 0.4, dy = Math.tan(rad(tilt)) * 0.1;
  set(11, SLx, sy + dy); set(12, SRx, sy - dy); set(7, 0.70, 0.25); set(8, 0.634, 0.25);
  const arm = (sh, el, wr, sx, sy0, side, [up, bend]) => {
    const ex = sx + side * Math.sin(rad(up)) * L, ey = sy0 + Math.cos(rad(up)) * L;
    const wx = ex + side * Math.sin(rad(up + bend)) * L, wy = ey + Math.cos(rad(up + bend)) * L;
    set(el, ex, ey); set(wr, wx, wy);
  };
  arm(11, 13, 15, SLx, sy, 1, l); arm(12, 14, 16, SRx, sy, -1, r);
  return lm;
}
const near = (a, b, tol = 2) => assert.ok(Math.abs(a - b) <= tol, `${a} 應該接近 ${b}`);

// 1. 關鍵點 → 角度
{
  let p = fromLandmarks(fake({ l: [90, 0], r: [0, 0] })).pose;
  near(p.lu, 90); near(p.lf, 0); near(p.ru, 0); near(p.lean, 0);
  p = fromLandmarks(fake({ l: [90, 90], r: [170, 0] })).pose;   // 左手平舉再往上彎，右手舉高
  near(p.lu, 90); near(p.lf, 90); near(p.ru, 170);
  p = fromLandmarks(fake({ l: [185, 0], r: [-20, 0] })).pose;   // 舉過頭、往內交叉
  near(p.lu, 185); near(p.ru, -20);
  p = fromLandmarks(fake({ tilt: 10 })).pose; near(p.lean, 10, 3); // 左肩（畫面右）比較低 = 往學生的左邊傾
  const hidden = fake(); hidden[13].visibility = 0.1;
  const r = fromLandmarks(hidden, 4 / 3, { ...REST, lu: 77 }); assert.equal(r.ok.l, false); assert.equal(r.pose.lu, 77); // 看不清楚就沿用上一幀
}
// 2. 姿勢差異
{
  const A = { lu: 0, lf: 0, ru: 0, rf: 0, lean: 0, head: 0 }, B = { ...A, lu: 90, ru: 90 };
  near(poseDistance(A, B), 52.9, 0.2); assert.equal(poseDistance(A, A), 0); near(poseSimilarity(A, B), 0.41, 0.01);
  assert.equal(maxJointDelta(A, B), 90); near(travelSec(A, B), 0.375, 0.001);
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
  const mid = poseAt(ok, (ok.moves[1].start + ok.moves[1].arrive) / 2); near(mid.lu, 70, 1);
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
  assert.ok(SONGS.every(s => s.beats % 4 === 0 && s.bpm >= 60) && SONGS.filter(s => s.free).length === 1);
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
