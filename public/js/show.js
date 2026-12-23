// 首頁與比賽：作品清單、投票、對決、頒獎。3D 舞台來自 stage.js，賽制來自 contest.js，這裡只管「誰上台、鏡頭怎麼拍、畫面上寫什麼」。
import { V, cam, scene, resize, Dancer, crowd, led, focus, fireFx, tickStage, portrait, PODIUM, showPodium, stage, setTheme } from './stage.js';
import { CONTEST, STAGES, setMoves, setScore, readEntry, packEntry, addEntries, classEntries, markOf, makeEntries, assign, peerVotes, ranking, bracket, crowdVotes, judge, awards } from './contest.js';
import { RULES, poseAt, gestAt } from './score.js';
import { RELAX } from './hand.js';
import { footwork } from './feet.js';
import { radar } from './formui.js';
import { cast, actorAt, gait, sayAt, themeAt, isStaged } from './stagecraft.js';
import { songById } from './songs.js';
import { startSong, cheer, audio } from './music.js';
import { normPose, lerpPose } from './pose.js';
import { drawFigure } from './figure.js';
import { TEAMS, teamEntries, teamEntry, teamSize } from './teams.js';
import { api } from './roomlink.js';

const $ = id => document.getElementById(id);
const LEFT = '#52f6ff', RIGHT = '#ffb020', COUNT_IN = 4;
const CALM = matchMedia('(prefers-reduced-motion:reduce)').matches;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const feetAt = (dance, tick) => { let f = 'bounce'; for (const c of dance.feet || []) { if (c.t <= tick) f = c.f; else break; } return f; };

let store = null, go = null, myEntry = () => null;
const C = { entries: [], by: {}, st: null, votes: null, view: 'list', sel: null, rank: [] };
const T = { cast: [], seg: null, queue: [], song: null, loop: null, shot: -1, cut: 0, tag: '', spb: 0.6, lock: null, over: null }; // 台上正在演什麼

/* ---------------- 台上的機甲 ---------------- */
const pool = new Map(); // 同一台機甲不重複建立
function dancer(e) { let d = pool.get(e.id); if (!d) { d = new Dancer(e.dance.look); d.visible = false; pool.set(e.id, d); } return d; }
// spots：[{ e, x, y }]
function setCast(list) {
  const keep = new Set(list.map(o => o.e.id));
  for (const [id, d] of pool) { d.visible = false; if (id.includes('#') || (!keep.has(id) && pool.size > 5)) { d.dispose(); pool.delete(id); } }
  T.cast = list.map(o => { const d = dancer(o.e); Object.assign(d, { x: o.x || 0, y: o.y || 0, z: 0, yaw: o.yaw || 0, size: 1 }); d.setFx(0, 0, 0); d.visible = !o.hide; const m = { x: o.x || 0, z: 0, yaw: o.yaw || 0 }; return { ...o, d, fx: 0, m0: m, m1: m, now: m, acts: null, crew: [] }; });
}
const WAIT = both => normPose({ la: [-0.42, -0.84, 0.34], lb: [0.84, 0.16, 0.52], ra: [0.42, -0.84, 0.34], rb: [-0.84, 0.2, 0.5], lean: both, head: -both * 1.6 }); // 等對手跳完：雙手抱胸，跟著點頭
const PROUD = normPose({ la: [-0.6, 0.78, 0.15], lb: [-0.35, 0.93, 0.1], ra: [0.72, -0.62, -0.2], rb: [-0.66, -0.62, 0.4], lean: -5, head: -6 });

/* ---------------- 一段一段演 ---------------- */
// seg：{ who: [台上第幾台], from: 從舞的第幾拍開始, beats, countIn, start() }；沒有 who = 大家一起跟著拍子點頭
function playQueue(list, done) { T.queue = list.slice(); T.done = done; nextSeg(); }
function nextSeg() {
  const s = T.queue.shift(); if (!s) { const f = T.done; T.seg = T.done = null; if (f) f(); return; }
  if (T.song) T.song.stop(false); const base = s.song || songById('contest'), solo = s.who && s.who.length === 1 && !T.flat ? T.cast[s.who[0]].e.dance : null;
  T.over = s.over || null; const bpm = s.bpm || base.bpm; T.spb = 60 / bpm;
  T.song = startSong({ ...base, bpm, beats: s.beats }, s.countIn ?? COUNT_IN, 0.75, solo && !s.from ? solo.snd : null);
  T.cast.forEach((c, i) => { c.m0 = { x: c.now.x, z: c.now.z, yaw: Math.atan2(Math.sin(c.now.yaw), Math.cos(c.now.yaw)) }; if (s.marks) c.m1 = s.marks[i]; }); // 預備拍的時候走到這一段的位置
  T.seg = s; T.cast.forEach(c => { c.fx = 0; }); T.shot = -1; if (s.start) s.start();
}
export function hush() { if (T.song) T.song.stop(false); T.song = T.seg = T.done = T.over = null; T.queue = []; T.spb = 0.6; led.say = ''; setTheme('經典'); T.cast.forEach(c => { c.m0 = c.m1; c.crew.forEach(d => { d.visible = false; }); }); }

/* ---------------- 鏡頭 ---------------- */
const mix = (a, b, k) => a + (b - a) * k;
// 每個鏡位：從 p0 走到 p1，看著 l。x 是主角的位置
const SHOT = {
  wide: x => ({ p0: [x * 0.15 - 0.5, 2.3, 11.6], p1: [x * 0.15 + 0.5, 2.3, 10.9], l: [x * 0.2, 1.75, 0] }),
  front: x => ({ p0: [x * 0.9, 1.45, 6.0], p1: [x * 0.9, 1.4, 5.3], l: [x, 1.22, 0] }),
  low: x => ({ p0: [x - 1.7, 0.5, 5.0], p1: [x + 1.3, 0.5, 5.0], l: [x, 1.4, 0] }),
  side: x => ({ p0: [x + 3.3, 1.7, 4.3], p1: [x + 2.1, 1.6, 4.9], l: [x, 1.25, 0] }),
  near: x => ({ p0: [x - 0.7, 1.7, 3.7], p1: [x - 0.2, 1.65, 3.4], l: [x, 1.55, 0] }),
  team: x => ({ p0: [-1.8, 0.65, 6.2], p1: [1.8, 0.65, 6.2], l: [0, 1.45, 0] }), // 隊形：正面低角度、從上往下看
  over: x => ({ p0: [-0.8, 6.4, 8.4], p1: [0.8, 6.4, 8.4], l: [0, 0.5, -0.2] }),
  podium: () => ({ p0: [-0.8, 1.75, 9.6], p1: [0.8, 1.75, 9.6], l: [0, 1.5, 0] }),
};
const ORDER = ['front', 'low', 'wide', 'side', 'front', 'near', 'wide', 'low'], DUET = ['wide', 'low', 'wide', 'front'], TEAM = ['wide', 'over', 'team', 'over', 'wide', 'team', 'over', 'wide'];
function aimCam(name, x, k, z = 0) {
  const s = SHOT[name](x), asp = cam.aspect, far = Math.max(1, Math.min(2.3, (name === 'podium' || name === 'wide' || name === 'team' || name === 'over' ? 1.45 : 0.95) / asp)), e = k * k * (3 - 2 * k);
  scene.fog.near = 12 * far; scene.fog.far = 30 * far; crowd.visible = asp > 1; // 直的螢幕鏡頭要退很遠，觀眾會擋住舞台，就不畫
  const p = s.p0.map((v, i) => mix(v, s.p1[i], CALM ? 0.5 : e)); cam.position.set(s.l[0] + (p[0] - s.l[0]) * far, Math.max(0.35, s.l[1] + (p[1] - s.l[1]) * far), p[2] * far + z); cam.lookAt(s.l[0], s.l[1], s.l[2] + z);
}

/* ---------------- 每一幀（dance.js 的主迴圈在首頁和比賽時呼叫） ---------------- */
let lastCue = '';
export function frame(dt, now) {
  const time = now / 1000, spb = T.spb; let beatF = time / spb, on = null;
  if (T.seg) { const t = T.song.clock(); beatF = t / spb; on = T.seg.who || []; if (beatF > T.seg.beats + 0.7) { nextSeg(); } }
  else if (T.loop) { on = T.loop.who; beatF = ((time - T.loop.at) / spb) % T.loop.beats; }
  const ph = beatF - Math.floor(beatF), playing = !!(T.seg || T.loop), pulse = playing ? Math.exp(-ph * 5) : 0, from = (T.seg && T.seg.from) || 0;
  const one = on && on.length === 1 && T.seg && !T.flat ? T.cast[on[0]] : null, walkAt = c => sec => { const u = T.seg ? Math.max(0, Math.min(1, (sec + 2.3) / 2.1)) : 1, k = u * u * (3 - 2 * u), m = f => mix(c.m0[f], c.m1[f], k); return { x: m('x'), z: m('z'), yaw: m('yaw') }; };
  T.cast.forEach((c, i) => {
    const own = 60 / c.e.dance.bpm, t = (beatF + from) * own, act = on && on.includes(i), base = walkAt(c), sec = beatF * spb, at = T.seg ? s => base((s / own - from) * spb) : base; let pose, gest = RELAX, legs, o = { ...base(sec), size: 1, c: 0, b: 0, g: 0 };
    if (act) {
      c.acts ||= cast(c.e.dance, c.e.result && c.e.result.sim); o = actorAt(c.acts[0], t, { base: at, k: one === c ? 1 : T.seg && !T.flat && !c.y ? 0.3 : 0 }); pose = o.pose; gest = o.gest; legs = o.legs; // 單獨表演走完整的位置，合跳縮小範圍才不會撞到
      const fx = c.e.dance.fx || []; while (c.fx < fx.length && fx[c.fx].t < from * RULES.TPB) c.fx++;
      if (T.loop) { if (beatF < 0.5) c.fx = 0; } while (c.fx < fx.length && fx[c.fx].t <= (beatF + from) * RULES.TPB) { if (!T.quietFx) fireFx(fx[c.fx].k); c.fx++; }
    } else { const w = Math.sin(beatF * Math.PI) * 2.2, g = gait(base, sec); pose = T.over && beatF > -1 ? T.over(i, beatF) : c.mood === 'win' ? PROUD : WAIT(w); legs = g.w > 0.3 ? g.legs : footwork(playing ? 'bounce' : 'still', Math.max(0, beatF)); }
    // 換動作時慢慢接過去，不會瞬間跳到另一個姿勢
    c.k = act ? Math.min(1, (c.k ?? 1) + dt * 5) : 0; c.p = c.k >= 1 ? pose : blend(c.p || pose, pose, 1 - Math.exp(-dt * 10));
    c.now = o; Object.assign(c.d, { x: o.x, z: o.z, yaw: o.yaw, size: o.size }); if (act && !c.hide) c.d.visible = true; c.d.setFx(o.c, o.b, o.g);
    if (c.d.mech.root.visible) c.d.apply(dt, c.p, legs, gest);
    // 伴舞（分身）：只有單獨表演時上台
    const team = one === c ? c.acts.slice(1) : []; while (c.crew.length < team.length) { const d = new Dancer(c.e.dance.crew[c.crew.length]?.look || c.e.dance.look); pool.set(`${c.e.id}#${c.crew.length}`, d); c.crew.push(d); }
    c.crew.forEach((d, n) => { const q = team[n] && actorAt(team[n], t, { base: at, k: 1 }); d.visible = !!(q && q.visible); if (!q || !q.visible) return; Object.assign(d, { x: q.x, z: q.z, yaw: q.yaw, size: q.size }); d.setFx(q.c, q.b, q.g); d.apply(dt, q.pose, q.legs, q.gest); });
  });
  radar(one && isStaged(one.e.dance) ? [{ x: one.now.x, z: one.now.z }, ...one.crew.filter(d => d.mech.root.visible)] : null);
  led.say = one ? sayAt(one.e.dance, beatF * RULES.TPB) : ''; setTheme(one ? themeAt(one.e.dance, beatF * RULES.TPB) : '經典');
  // 鏡頭：每 8 拍（合跳每 4 拍）切一次
  let name = T.shotName, x = 0, z = 0, k = (time * 0.05) % 1; const span = T.seg && T.seg.who && T.seg.who.length > 1 ? 4 : 8;
  if (T.seg || (T.loop && !name)) {
    const n = Math.floor(Math.max(0, beatF) / span), solo = on && on.length === 1; k = Math.max(0, beatF) / span - n; name = solo ? (one && one.e.dance.crew ? TEAM : ORDER)[n % ORDER.length] : DUET[n % DUET.length]; x = solo ? T.cast[on[0]].now.x : 0; if (one) z = one.now.z;
    if (beatF < 0) { name = 'wide'; k = 1 + beatF / COUNT_IN; }
    if (T.lock || T.over) { name = T.lock || 'wide'; k = 0.5; }
  } else if (T.focusOn != null && T.cast[T.focusOn]) x = T.cast[T.focusOn].now.x;
  T.cx = T.cx == null || name !== T.lastShot ? x : T.cx + (x - T.cx) * (1 - Math.exp(-dt * 3)); T.cz = name !== T.lastShot ? z : T.cz + (z - T.cz) * (1 - Math.exp(-dt * 3)); T.lastShot = name; // 機甲走動時，鏡頭慢慢跟上
  aimCam(name || 'wide', T.cx, name === T.shotName && !T.seg ? 0.5 + 0.5 * Math.sin(time * 0.25) : Math.min(1, k), name === 'wide' || name === 'team' || name === 'over' ? 0 : T.cz); focus.x = x;
  tickStage(dt, time, { pulse, beatF, playing });
  // 倒數與進度
  const cue = T.seg ? (beatF < 0 ? String(Math.min(4, Math.ceil(-beatF))) : '') : ''; if (cue !== lastCue) { lastCue = cue; $('cue').textContent = cue; }
  $('songBar').style.width = T.seg ? `${Math.max(0, Math.min(1, beatF / T.seg.beats)) * 100}%` : '0';
}
const blend = lerpPose;

/* ---------------- 版面：左邊有面板時，把舞台往右讓 ---------------- */
function layout(panel) { const w = innerWidth, wide = w > 900; V.free = true; V.shift = panel && wide ? 210 : 0; V.up = panel && !wide ? innerHeight * 0.24 : 0; resize(); }
let panelOn = false; const setPanel = v => { panelOn = v; layout(v); }; addEventListener('resize', () => { if (V.free) layout(panelOn); });

/* ---------------- 首頁 ---------------- */
export function openHome() {
  hush(); document.body.dataset.scr = 'home'; crowd.visible = true; crowd.paint(null); showPodium(false); led.text = []; led.split = led.img = null; T.quietFx = true;
  const e = C.by.me || C.by.d3 || C.entries[0]; setCast([{ e, x: 0 }]); T.loop = { who: [0], beats: 32, at: performance.now() / 1000 }; T.shotName = null; T.focusOn = null;
  V.free = true; const wide = innerWidth > 900; V.shift = wide ? innerWidth * 0.2 : 0; V.up = wide ? 0 : innerHeight * 0.16; panelOn = false; resize();
}

/* ---------------- 比賽：資料 ---------------- */
// 兩種比賽：示範比賽（自己加示範選手，用投票）；全班比賽（老師匯入作品檔，用老師評分和現場舉手）
const KC = { list: [], marks: {}, on: false }, KG = { list: [], marks: {}, on: false, team: true }; let K = KC; // K：全班比賽或小組賽，現在用哪一個
const stKey = () => (K.on ? (K.team ? 'dance.contestg.v1' : 'dance.contestc.v1') : 'dance.contest.v1');
const save = () => store.set(stKey(), C.st), saveClass = () => { store.set('dance.class.v1', { v: 1, ...KC }); store.set('dance.teams.v1', { v: 1, ...KG }); };
const fresh = seed => ({ v: 2, seed, step: 'list', seen: [], picks: null, done: small() ? [null, null, null, null] : [], top8: null });
const small = () => !!(K.on && K.team && teamSize(C.entries) === TEAMS.SMALL), begun = () => C.st.done.some(Boolean);
export function reload() { // 作品換了（重新參賽、匯入檔案）就重新計算
  hush(); T.loop = null; T.cast = []; for (const d of pool.values()) d.dispose(); pool.clear();
  C.entries = K.on ? (K.team ? teamEntries(K.list) : classEntries(K.list)) : makeEntries(myEntry()); C.by = Object.fromEntries(C.entries.map(e => [e.id, e]));
}
function compute() {
  C.votes = !K.on && C.st.picks ? peerVotes(C.entries, C.st.seed, C.st.picks, assign(C.entries, C.st.seed)) : null;
  C.rank = ranking(C.entries, C.votes, K.on ? K.marks : null); C.top8 = begun() && C.st.top8 ? C.st.top8 : C.rank.slice(0, small() ? TEAMS.SMALL : CONTEST.FINAL).map(r => r.id); // 對決開始後名單就固定
}
export function resetContest(seed) { C.st = fresh(seed ?? (C.st ? C.st.seed + 1 : 1)); save(); compute(); }
function loadState() { const s = store.get(stKey(), null); C.st = s && s.v === 2 && (s.done || []).every(m => !m || (C.by[m.a] && C.by[m.b])) && (!K.team || !K.on || (s.done[0] === null) === small()) ? s : fresh(1); compute(); }
export function leaveClass() { if (!K.on) return; K.on = false; K = KC; saveClass(); }
function switchMode(on, k = K) { KC.on = KG.on = false; K = on ? k : KC; K.on = on; saveClass(); reload(); loadState(); }
// 指定動作：全班用同一屆，題目才會一樣
let round = 1; const clampR = n => Math.max(1, Math.min(99, n | 0 || 1));
export const targets = () => ({ round, poses: setMoves(round) });
const setOf = e => K.on && K.team ? { score: e.sync, hits: [] } : setScore(e.result, e.dance, setMoves(round));

// 名單上的大字和小字：個人賽是舞名、機甲；小組賽是隊名、成員
const G = () => K.on && K.team, big = e => (K.on && K.team ? e.mech : e.title), sub = e => (K.on && K.team ? e.title : [e.seat, e.mech].filter(Boolean).join('　'));

/* ---------------- 比賽：畫面 ---------------- */
const STEPS = [['list', '作品'], ['vote', '投票'], ['battle', '對決'], ['award', '頒獎']];
const pic = e => `<img class="face" alt="" data-face="${e.id}"${portrait.has(e.dance.look) ? ` src="${portrait(e.dance.look)}"` : ''} style="background:${esc((e.dance.look && e.dance.look.accent) || '#2652c4')}">`;
// 大頭照一次畫一張，畫面才不會卡住
let faceQ = []; function faces() { document.querySelectorAll('[data-face]').forEach(i => { if (!i.src) faceQ.push(i); }); if (faceQ.length && !faces.on) { faces.on = true; const step = () => { let i; do i = faceQ.shift(); while (i && (!i.isConnected || i.src)); if (!i) { faces.on = false; return; } i.src = portrait(C.by[i.dataset.face].dance.look); setTimeout(step, 16); }; setTimeout(step, 60); } }
const open = k => k === 'list' || (k === 'vote') || (k === 'battle' && (K.on || C.st.picks)) || (k === 'award' && C.st.done.length === 8);
function steps() { $('steps').innerHTML = STEPS.map(([k, n]) => `<button data-step="${k}" ${open(k) ? '' : 'disabled'} aria-current="${C.view === k}">${K.on && k === 'vote' ? '評分' : n}</button>`).join(''); }
function panel(html) { $('cPanel').innerHTML = html; $('cPanel').hidden = !html; $('cPanel').scrollTop = 0; faces(); }
function clearStage() { hush(); T.loop = null; T.shotName = 'wide'; T.focusOn = null; $('hud').hidden = true; $('voteBox').hidden = true; $('board').hidden = true; $('awardBox').hidden = true; $('cap').innerHTML = ''; led.text = []; led.split = led.img = null; T.lock = null; T.flat = false; crowd.paint(null); showPodium(false); document.body.classList.remove('live'); T.quietFx = false; }

export function openContest(view) {
  document.body.dataset.scr = 'contest'; crowd.visible = true; clearStage(); C.view = view || C.st.step; if (!open(C.view)) C.view = 'list';
  if (C.view !== C.st.step) { C.st.step = C.view; save(); } // 重新整理後回到同一頁
  steps(); ({ list: viewList, vote: K.on ? viewMarks : viewVote, battle: viewBoard, award: viewAward })[C.view]();
}
function watch(e, note, then) { // 在台上播一支舞
  audio(); hush(); T.loop = null; setCast([{ e, x: 0 }]); T.shotName = 'front'; led.text = [{ t: big(e), x: 0.5, y: 0.28, size: 0.24, color: '#fff' }];
  $('cap').innerHTML = `<b>${esc(big(e))}</b><span>${esc(G() ? sub(e) : e.mech)}</span>`; document.querySelectorAll('[data-watch]').forEach(b => b.setAttribute('aria-current', b.dataset.watch === e.id));
  playQueue([{ who: [0], beats: e.dance.beats, song: e.song, bpm: e.dance.bpm }], () => { cheer(false); T.cast[0].mood = 'win'; if (then) then(); });
}
const showIdle = e => { setCast([{ e, x: 0 }]); T.loop = null; T.shotName = 'front'; $('cap').innerHTML = `<b>${esc(big(e))}</b><span>${esc(G() ? sub(e) : e.mech)}</span>`; };

function setCards() { // 指定動作三張圖
  const box = $('setCards'); if (!box) return; box.innerHTML = setMoves(round).map(() => '<canvas width="150" height="150"></canvas>').join(''); setMoves(round).forEach((p, i) => drawFigure(box.children[i], p, '#ffb020'));
}
function viewList() {
  const mine = !K.on && C.by.me, voted = !!C.votes, marked = K.on && Object.values(K.marks).some(markOf), fin = voted || marked, lock = begun(), G = K.on && K.team, cut = C.top8.length;
  setPanel(true); const rows = C.rank.map((r, i) => { const e = C.by[r.id]; return `${fin && i === cut ? `<li class="line">前${cut === 4 ? '四' : '八'}名進決賽</li>` : ''}<li><button class="row${r.id === 'me' ? ' me' : ''}" data-watch="${r.id}"><i>${i + 1}</i>${pic(e)}<span><b>${esc(big(e))}</b><small>${esc(K.on && K.team ? sub(e) : e.mech)}${e.demo ? '（示範）' : ''}</small></span><em>${r.total}</em></button></li>`; }).join('');
  panel(`<h2>${G ? '小組作品' : K.on ? '全班作品' : voted ? '海選結果' : '海選作品'}</h2><p>${K.on ? (marked ? '系統分數 60 分加上老師評分 15 分。' : G ? (K.list.length ? `收到 ${K.list.length} 組。點一組，請他們上台。` : '這是示範隊伍。點一組，請他們上台。') : `收到 ${K.list.length} 支舞。點一支，請它上台。`) : voted ? '系統分數 60 分加上同學投票 25 分。' : '點一支舞，請它上台跳給你看。'}</p>
  ${G ? '' : `<div class="setb"><div class="rd"><b>第 ${round} 屆指定動作</b>${lock ? '' : '<button class="btn ghost" id="rdA" aria-label="上一屆">−</button><button class="btn ghost" id="rdB" aria-label="下一屆">＋</button>'}</div><div id="setCards"></div><small>把這三個動作編進舞裡，對決時最多加 15 分。</small></div>`}
  ${K.on ? '' : mine ? '<div class="note"><span>你的舞報名好了。要參加全班比賽，把檔案交給老師。</span><button class="btn ghost" id="toFile">存成檔案</button></div>' : '<div class="note"><span>你還沒有參賽。用比賽曲編一支舞，跳完就能報名。</span><button class="btn ghost" id="toCode">去編舞</button></div>'}
  <ol class="rows">${rows}</ol>${G ? '' : `<button class="lnk" id="toClass">${K.on ? '管理全班比賽' : '老師：辦全班比賽'}</button>`}<button class="lnk" id="toTeams"${K.on && !G ? ' hidden' : ''}>${G ? '管理小組賽' : '老師：辦小組賽'}</button><div class="foot"><button class="btn hot" id="next">${K.on ? (marked ? `進入${cut === 4 ? '準' : '八強對'}決${cut === 4 ? '賽' : ''}` : '老師評分') : voted ? '進入八強對決' : '開始投票'}</button></div>`);
  setCards(); showIdle(mine || C.by[C.rank[0].id]); if ($('toClass')) $('toClass').onclick = viewClass; $('toTeams').onclick = viewTeams;
  if ($('toCode')) $('toCode').onclick = () => go('code'); if ($('toFile')) $('toFile').onclick = () => download(C.by.me);
  if (!lock && !G) for (const [id, d] of [['rdA', -1], ['rdB', 1]]) $(id).onclick = () => { round = clampR(round + d); store.set('dance.round.v1', round); viewList(); };
  $('next').onclick = () => openContest(fin ? 'battle' : 'vote');
  $('cPanel').onclick = ev => { const b = ev.target.closest('[data-watch]'); if (b) watch(C.by[b.dataset.watch]); };
}
// 作品檔：學生存出去，老師一次匯入
function download(e) {
  const name = [e.seat, e.mech, e.title].filter(Boolean).join('_').replace(/[^\p{L}\p{N}_-]/gu, ''), a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(packEntry(e))], { type: 'application/json' })); a.download = `街舞_${name}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
async function importFiles(files) {
  if (K.team) switchMode(false);
  const good = [], bad = [];
  for (const f of files) { let e = null; if (f.size < 400000) try { e = readEntry(JSON.parse(await f.text())); } catch { /* 不是作品檔 */ } if (e) good.push(e); else bad.push(f.name); }
  const before = K.list.length; if (good.length) { K.list = addEntries(K.list, good); for (const e of good) { const o = K.list.find(x => x.mech === e.mech && x.seat === e.seat); if (o) delete K.marks[o.id]; } K.on = true; KG.on = false; K = KC; saveClass(); reload(); C.st = fresh(1); save(); compute(); steps(); }
  const add = K.list.length - before, upd = good.length - add; viewClass([good.length ? `加入 ${add} 支${upd > 0 ? `，更新 ${upd} 支` : ''}。` : '', bad.length ? `這些不是作品檔：${bad.slice(0, 4).join('、')}${bad.length > 4 ? ` 等 ${bad.length} 個` : ''}。` : ''].join(''));
}
function viewClass(msg) {
  if (K.team) switchMode(false);
  clearStage(); setPanel(true); T.shotName = 'wide'; setCast([]);
  panel(`<h2>全班比賽</h2><ol class="how"><li>學生報名後，在比賽頁按「存成檔案」。</li><li>把檔案交到老師這台電腦。</li><li>按下面的按鈕，一次選取全部檔案。</li></ol>
  <label class="btn hot file" id="drop">選取作品檔<input type="file" id="files" accept=".json,application/json" multiple></label><p class="msg" role="status">${esc(typeof msg === 'string' ? msg : '')}</p>
  <ol class="rows">${K.list.map(e => `<li class="cl"><span><b>${esc(e.title)}</b><small>${esc([e.seat, e.mech].filter(Boolean).join('　'))}</small></span><button class="btn ghost" data-del="${e.id}">移除</button></li>`).join('')}</ol>
  <div class="foot">${K.list.length ? `<button class="btn hot" id="goClass">開始全班比賽，共 ${K.list.length} 支</button>` : ''}<button class="btn ghost" id="goDemo">回到示範比賽</button></div>`);
  $('files').onchange = ev => importFiles([...ev.target.files]);
  const d = $('cPanel'); d.ondragover = ev => ev.preventDefault(); d.ondrop = ev => { ev.preventDefault(); if ($('drop')) importFiles([...ev.dataTransfer.files]); };
  if ($('goClass')) $('goClass').onclick = () => { if (!K.on) switchMode(true); openContest('list'); }; $('goDemo').onclick = () => { switchMode(false); openContest('list'); };
  d.onclick = ev => { const b = ev.target.closest('[data-del]'); if (!b) return; K.list = K.list.filter(e => e.id !== b.dataset.del); delete K.marks[b.dataset.del]; K.on = K.list.length > 0; saveClass(); reload(); if (K.on) { C.st = fresh(1); save(); compute(); } else loadState(); steps(); viewClass(); };
}
// 小組賽：老師輸入各組的代碼，直接把雲端的作品收下來
async function fetchTeam(code) { try { const r = await api('/doc/' + code); return r.ok ? { doc: r.doc } : { why: r.why === 'busy' ? '現在太忙，等一下再試。' : `找不到 ${code} 這一組。` }; } catch { return { why: '連不上，請檢查網路再試一次。' }; } }
async function takeTeams(codes) {
  const bad = []; let add = 0, upd = 0;
  for (const code of codes) {
    const old = KG.list.find(t => t.code === code); if (!old && KG.list.length >= TEAMS.MAX) { bad.push(`最多 ${TEAMS.MAX} 組。`); break; }
    const x = await fetchTeam(code); if (!x.doc) { bad.push(x.why); continue; } const o = { id: old ? old.id : 'g' + (Math.max(0, ...KG.list.map(t => +t.id.slice(1))) + 1), code, doc: x.doc }; if (teamEntry(o).empty) { bad.push(`${code} 這一組還沒有舞步。`); continue; }
    if (old) { if (JSON.stringify(old.doc) !== JSON.stringify(o.doc)) { KG.list[KG.list.indexOf(old)] = o; delete KG.marks[old.id]; upd++; } } else { KG.list.push(o); add++; }
  }
  if (add || upd || !(K.on && K.team)) { switchMode(true, KG); if (add || upd) { C.st = fresh(1); save(); compute(); } steps(); }
  return [add ? `加入 ${add} 組。` : '', upd ? `更新 ${upd} 組。` : '', !add && !upd && !bad.length ? '每一組都是最新的。' : '', ...new Set(bad)].join('');
}
function viewTeams(msg) {
  clearStage(); setPanel(true); T.shotName = 'wide'; setCast([]); const n = KG.list.length;
  panel(`<h2>小組賽</h2><p>輸入各組的代碼，可以一次貼上好幾個。</p>
  <form class="codes" id="gForm"><input id="gCode" inputmode="numeric" autocomplete="off" placeholder="6 個數字" aria-label="小組代碼"><button class="btn hot" id="gAdd">加入</button></form><p class="msg" role="status" id="gMsg">${esc(typeof msg === 'string' ? msg : '')}</p>
  <ol class="rows">${KG.list.map(o => { const e = teamEntry(o); return `<li class="cl"><span><b>${esc(e.mech)}</b><small>${esc(`${o.code}　${e.title}`)}</small></span><button class="btn ghost" data-del="${o.id}">移除</button></li>`; }).join('')}</ol>
  <div class="foot">${n ? `<button class="btn hot" id="gGo">開始小組賽，共 ${n} 組</button><button class="btn ghost" id="gUp">重新收全部作品</button>` : '<button class="btn hot" id="gGo">先看示範小組賽</button>'}<button class="btn ghost" id="goDemo">回到個人比賽</button></div>`);
  const run = async codes => { for (const b of $('cPanel').querySelectorAll('button')) b.disabled = true; $('gMsg').textContent = '正在收作品。'; const m = await takeTeams(codes); if (document.body.dataset.scr === 'contest' && $('gForm')) viewTeams(m); };
  $('gForm').onsubmit = ev => { ev.preventDefault(); const c = [...new Set($('gCode').value.match(/\d{6}/g) || [])]; if (c.length) run(c); else $('gMsg').textContent = '代碼是 6 個數字。'; }; if ($('gUp')) $('gUp').onclick = () => run(KG.list.map(t => t.code));
  $('gGo').onclick = () => { if (!(K.on && K.team)) switchMode(true, KG); openContest('list'); }; $('goDemo').onclick = () => { switchMode(false); openContest('list'); };
  $('cPanel').onclick = ev => { const b = ev.target.closest('[data-del]'); if (!b) return; KG.list = KG.list.filter(t => t.id !== b.dataset.del); delete KG.marks[b.dataset.del]; switchMode(true, KG); C.st = fresh(1); save(); compute(); steps(); viewTeams(); };
}
// 老師評分：一支一支看，拉兩條滑桿
function viewMarks() {
  setPanel(true); const list = C.entries.filter(e => !e.demo || (K.team && !K.list.length)), lock = begun(), one = K.team ? '組' : '支'; let cur = list.find(e => !K.marks[e.id]) || list[0];
  const draw = () => {
    const m = K.marks[cur.id] || [0, 0], n = list.filter(e => K.marks[e.id]).length;
    panel(`<h2>老師評分</h2><p>${lock ? '對決已經開始，分數不能再改。' : `評了 ${n} ${one}，還有 ${list.length - n} ${one}。`}</p>
    <div class="mark"><b>${esc(big(cur))}</b><small>${esc(sub(cur))}，系統分數 ${cur.auto}</small>
    <label>創意<input type="range" id="mk0" min="0" max="10" value="${m[0]}" ${lock ? 'disabled' : ''}><output>${m[0]}</output></label><label>台風<input type="range" id="mk1" min="0" max="5" value="${m[1]}" ${lock ? 'disabled' : ''}><output>${m[1]}</output></label>
    <div class="two"><button class="btn ghost" id="mkPlay">${K.team ? '看他們跳' : '看它跳'}</button><button class="btn hot" id="mkNext" ${lock ? 'disabled' : ''}>記分，看下一${one}</button></div></div>
    <ol class="rows">${list.map(e => `<li><button class="row" data-pick="${e.id}" aria-current="${e.id === cur.id}">${pic(e)}<span><b>${esc(big(e))}</b><small>${esc(sub(e))}</small></span><em>${K.marks[e.id] ? markOf(K.marks[e.id]) : ''}</em></button></li>`).join('')}</ol><div class="foot"><button class="btn hot" id="next">看排名</button></div>`);
    for (const i of [0, 1]) $('mk' + i).oninput = ev => { ev.target.nextElementSibling.value = ev.target.value; };
    $('mkPlay').onclick = () => watch(cur); $('next').onclick = () => openContest('list');
    $('mkNext').onclick = () => { K.marks[cur.id] = [+$('mk0').value, +$('mk1').value]; saveClass(); compute(); const i = list.indexOf(cur), nx = list.slice(i + 1).concat(list.slice(0, i)).find(e => !K.marks[e.id]); if (nx) { cur = nx; draw(); watch(cur); } else draw(); };
    $('cPanel').onclick = ev => { const b = ev.target.closest('[data-pick]'); if (b) { cur = C.by[b.dataset.pick]; draw(); showIdle(cur); } };
  };
  draw(); showIdle(cur);
}
function viewVote() {
  setPanel(true); const ids = assign(C.entries, C.st.seed), picks = new Set(C.st.picks || []);
  const draw = () => {
    const seen = C.st.seen, all = ids.every(i => seen.includes(i)), nextId = ids.find(i => !seen.includes(i)), locked = !!C.st.picks;
    panel(`<h2>${locked ? '你投的三支舞' : all ? '選出最喜歡的三支' : '先看完這五支舞'}</h2><p>${locked ? '票已經送出去了。' : all ? (picks.size < CONTEST.PICKS ? `還可以選 ${CONTEST.PICKS - picks.size} 支。` : '選好了就送出。') : `已經看了 ${ids.filter(i => seen.includes(i)).length} 支，還有 ${ids.filter(i => !seen.includes(i)).length} 支。`}</p>
    <ol class="cards">${ids.map(id => { const e = C.by[id], s = seen.includes(id); return `<li class="card${picks.has(id) ? ' on' : ''}"><button class="see" data-watch="${id}">${pic(e)}<span><b>${esc(e.title)}</b><small>${esc(e.mech)}</small></span></button>${all && !locked ? `<button class="pick" data-pick="${id}" aria-pressed="${picks.has(id)}">${picks.has(id) ? '選了' : '選它'}</button>` : `<span class="st">${picks.has(id) ? '投了' : s ? '看過了' : ''}</span>`}</li>`; }).join('')}</ol>
    <div class="foot">${locked ? '<button class="btn hot" id="next">看海選結果</button>' : all ? `<button class="btn hot" id="send" ${picks.size === CONTEST.PICKS ? '' : 'disabled'}>送出三票</button>` : `<button class="btn hot" id="see">${seen.length ? '看下一支' : '開始看'}</button>`}</div>`);
    const show = id => { if (!seen.includes(id)) seen.push(id); save(); draw(); watch(C.by[id]); };
    if ($('see')) $('see').onclick = () => show(nextId); if ($('next')) $('next').onclick = () => openContest('list');
    if ($('send')) $('send').onclick = () => { C.st.picks = [...picks]; C.st.step = 'list'; save(); compute(); cheer(false); openContest('list'); };
    $('cPanel').onclick = ev => { const w = ev.target.closest('[data-watch]'), p = ev.target.closest('[data-pick]'); if (w) show(w.dataset.watch); if (p) { const id = p.dataset.pick; if (picks.has(id)) picks.delete(id); else if (picks.size < CONTEST.PICKS) picks.add(id); draw(); } };
  };
  draw(); showIdle(C.by[ids[0]]);
}

/* ---------------- 對戰表 ---------------- */
function viewBoard() {
  setPanel(false); panel(''); $('board').hidden = false; const M = bracket(C.top8, C.st.done), n = C.st.done.length, by = C.by, sm = C.top8.length <= 4;
  const side = (m, k) => { const e = m[k] && by[m[k]], w = m.win; return `<div class="sd ${k}${w ? (w === k ? ' win' : ' out') : ''}">${e ? pic(e) : '<i class="face"></i>'}<b>${e ? esc(e.mech) : '等前一場'}</b><em>${w ? m.total[k === 'a' ? 0 : 1] : ''}</em></div>`; };
  const box = i => `<div class="mt${i === n ? ' next' : ''}" style="grid-area:m${i}">${i > 5 ? `<h3>${STAGES[i]}</h3>` : ''}${side(M[i], 'a')}${side(M[i], 'b')}</div>`;
  const nx = M[n];
  $('board').innerHTML = `<div class="bk${sm ? ' sm' : ''}">${(sm ? [4, 5, 7, 6] : [0, 1, 2, 3, 4, 5, 7, 6]).map(box).join('')}</div><div class="foot">${nx ? `<p>${STAGES[n]}<b>${esc(by[nx.a].mech)}</b>對上<b>${esc(by[nx.b].mech)}</b></p><button class="btn ghost" id="quick">${K.on ? '不投票，只看分數' : '直接看結果'}</button><button class="btn hot" id="fight">請他們上台</button>` : `<p>${sm ? '四' : '八'}場都比完了。</p>`+'<button class="btn hot" id="toAward">去頒獎</button>'}</div>`;
  faces(); setCast([]); T.shotName = 'wide'; led.split = [LEFT, RIGHT];
  if (nx) {
    $('fight').onclick = () => fight(by[nx.a], by[nx.b], n);
    $('quick').onclick = () => { const a = by[nx.a], b = by[nx.b]; C.st.top8 = C.top8; C.st.done.push(judge(a, b, K.on ? [0, 0] : crowdVotes(a, b, C.st.seed), [setOf(a).score, setOf(b).score])); save(); openContest('battle'); };
  } else $('toAward').onclick = () => openContest('award');
}

const DX = () => (innerWidth > innerHeight ? 1.45 : 1.05); // 對決時兩台機甲離中間多遠

/* ---------------- 一場對決 ---------------- */
function fight(a, b, n) {
  clearStage(); C.view = 'battle'; document.body.classList.add('live'); audio(); led.split = [LEFT, RIGHT];
  setCast([{ e: a, x: -DX(), yaw: 0.12 }, { e: b, x: DX(), yaw: -0.12 }]);
  $('hud').hidden = false; $('hudA').innerHTML = `<b>${esc(a.mech)}</b><span>${esc(a.title)}</span>`; $('hudB').innerHTML = `<b>${esc(b.mech)}</b><span>${esc(b.title)}</span>`; $('hudMid').textContent = STAGES[n];
  const names = big => { led.text = [{ t: a.mech, x: 0.25, y: 0.31, size: big === 1 ? 0.15 : 0.24, w: 0.42, color: big === 1 ? '#6b7a8c' : LEFT }, { t: b.mech, x: 0.75, y: 0.31, size: big === 0 ? 0.15 : 0.24, w: 0.42, color: big === 0 ? '#6b7a8c' : RIGHT }]; };
  const turn = i => { $('hudA').classList.toggle('on', i !== 1); $('hudB').classList.toggle('on', i !== 0); names(i); crowd.paint(i === 0 ? LEFT : i === 1 ? RIGHT : null); };
  // 指定動作回合：每 4 拍一題，兩台機甲各自擺出自己舞裡最像的那一拍，牆上是題目和像的程度
  const P = K.team ? [] : setMoves(round), R = [setOf(a), setOf(b)], figs = P.map(p => { const c = document.createElement('canvas'); c.width = c.height = 260; drawFigure(c, p, '#ffffff'); return c; }); let shown = '';
  const over = (i, bf) => {
    const q = Math.max(0, Math.min(2, Math.floor(bf / 4))), show = bf - q * 4 > 1.2, key = q + '' + show;
    if (key !== shown) { shown = key; led.img = { cv: figs[q], x: 0.5, y: 0.4, h: 0.74 }; led.text = [0, 1].map(k => ({ t: show ? `${Math.round(R[k].hits[q].like * 100)}%` : '？', x: k ? 0.82 : 0.18, y: 0.36, size: 0.3, w: 0.3, color: k ? RIGHT : LEFT })); crowd.paint(null); }
    const e = i ? b : a, h = R[i].hits[q]; return poseAt(e.result.sim, h.beat * 0.6 + 1e-6);
  };
  const MID = { x: 0, z: 0.2, yaw: 0 }, side = (s, near) => (near ? { x: s * DX(), z: 0, yaw: -s * 0.12 } : { x: s * Math.max(DX() * 2.05, 3.9), z: -1.7, yaw: -s * 0.55 }); // 輪到的人走到中間，另一個人退到旁邊
  const end = () => ballot(a, b, n); $('skip').hidden = false; $('skip').onclick = () => { if (T.queue.length) nextSeg(); else { hush(); end(); } };
  // 小組賽：兩組各跳完整一支，輪到的整組上台，另一組由一台在旁邊等
  if (K.team) return playQueue([a, b].map((e, i) => ({ who: [i], beats: e.dance.beats, song: e.song, bpm: e.dance.bpm, marks: i ? [side(-1), MID] : [MID, side(1)], start: () => turn(i) })), end);
  playQueue([
    { who: [0], beats: 32, marks: [MID, side(1)], start: () => turn(0) }, { who: [1], beats: 32, marks: [side(-1), MID], start: () => turn(1) },
    { who: null, beats: 12, marks: [side(-1, 1), side(1, 1)], over, start: () => { turn(2); led.text = [{ t: '指定動作', x: 0.5, y: 0.36, size: 0.4, color: '#fff' }]; $('hudMid').textContent = '指定動作'; } },
    { who: [0, 1], beats: 16, from: 16, marks: [side(-1, 1), side(1, 1)], start: () => { led.img = null; turn(2); $('hudMid').textContent = '一起跳'; } },
  ], end);
}
// 投票：觀眾的螢光棒變成支持那一邊的顏色
function ballot(a, b, n) {
  hush(); T.cast.forEach((c, i) => { c.m0 = c.m1 = { x: (i ? 1 : -1) * DX(), z: 0, yaw: i ? -0.12 : 0.12 }; }); led.img = null; T.shotName = 'wide'; $('skip').hidden = true; V.up = innerHeight * 0.09; resize(); $('hudMid').textContent = ''; crowd.paint(null); led.text = [{ t: '投給誰？', x: 0.5, y: 0.26, size: 0.4, color: '#fff' }]; cheer(false);
  const box = $('voteBox'); box.hidden = false;
  box.innerHTML = `<div class="two"><button class="side a" data-v="0">${esc(a.mech)}</button><button class="side b" data-v="1">${esc(b.mech)}</button></div><button class="btn ghost" id="hands">改成全班舉手</button>`;
  const base = crowdVotes(a, b, C.st.seed);
  box.querySelectorAll('[data-v]').forEach(x => { x.onclick = () => { const v = base.slice(); v[+x.dataset.v]++; reveal(a, b, n, v); }; });
  const hands = $('hands').onclick = () => {
    box.innerHTML = `<div class="two"><label class="cnt a"><span>${esc(a.mech)}</span><input id="na" type="number" min="0" max="99" value="0" inputmode="numeric"></label><label class="cnt b"><span>${esc(b.mech)}</span><input id="nb" type="number" min="0" max="99" value="0" inputmode="numeric"></label></div><button class="btn hot" id="okHands">算票</button>`;
    const val = i => Math.max(0, Math.min(99, parseInt($(i).value, 10) || 0)); $('na').select(); $('okHands').onclick = () => { if (val('na') + val('nb')) reveal(a, b, n, [val('na'), val('nb')]); else $('na').focus(); };
  };
  if (K.on) hands(); // 全班比賽沒有模擬的票，一律現場舉手
}
let revealing = 0;
function reveal(a, b, n, votes) {
  const r = judge(a, b, votes, [setOf(a).score, setOf(b).score]), share = votes[0] / (votes[0] + votes[1]), box = $('voteBox'), t0 = performance.now(), id = ++revealing, dur = CALM ? 1 : 2600; $('hudMid').textContent = '計分';
  C.st.top8 = C.top8; C.st.done[n] = r; save();
  const bar = (k, e, i) => `<div class="res ${k}"><b>${esc(e.mech)}</b><div class="bars"><i class="s"></i><i class="t"></i><i class="v"></i></div><p>${K.team ? '個人表現' : '系統'} ${r.sys[i]}，${K.team ? '默契' : '指定'} ${r.set[i]}，現場 ${votes[i]} 票</p><em>0</em></div>`;
  box.innerHTML = `<div class="two">${bar('a', a, 0)}${bar('b', b, 1)}</div><button class="btn hot" id="after" hidden>${n < 7 ? '回到對戰表' : '去頒獎'}</button>`; led.text = [];
  const R = [...box.querySelectorAll('.res')], tick = () => {
    if (id !== revealing || box.hidden) return; const k = Math.min(1, (performance.now() - t0) / dur), ks = Math.min(1, k * 3), kt = Math.max(0, Math.min(1, k * 3 - 1)), kv = Math.max(0, k * 3 - 2);
    R.forEach((el, i) => { el.querySelector('.s').style.width = `${r.sys[i] * ks}%`; el.querySelector('.t').style.width = `${r.set[i] * kt}%`; el.querySelector('.v').style.width = `${r.vote[i] * kv}%`; el.querySelector('em').textContent = (k < 1 ? r.sys[i] * ks + r.set[i] * kt + r.vote[i] * kv : r.total[i]).toFixed(1); });
    crowd.vote(share, kv, LEFT, RIGHT); if (k < 1) return requestAnimationFrame(tick);
    const w = r.win === 'a' ? 0 : 1, e = w ? b : a; R[w].classList.add('win'); R[1 - w].classList.add('out'); T.cast[w].mood = 'win'; T.shotName = 'front'; T.focusOn = w; T.loop = null;
    $('hudMid').textContent = `${e.mech}獲勝`; led.split = null; led.text = [];
    fireFx('confetti'); fireFx('firework'); cheer(true); $('after').hidden = false; $('after').onclick = () => openContest(n < 7 ? 'battle' : 'award'); $('after').focus();
  };
  tick();
}

/* ---------------- 頒獎 ---------------- */
function viewAward() {
  setPanel(false); panel(''); const A = awards(C.st.done, C.votes, K.on ? K.marks : null), E = A.top.map(i => C.by[i]); audio(); document.body.classList.add('live'); showPodium(true);
  setCast(E.map((e, i) => ({ e, x: PODIUM[i].x, y: PODIUM[i].h, hide: true }))); T.shotName = 'podium'; const NAME = ['冠軍', '亞軍', '季軍'], COL = ['#ffcf3f', '#dfe8f5', '#ffab6b'];
  const token = ++revealing, alive = () => token === revealing && document.body.dataset.scr === 'contest' && C.view === 'award';
  const step = i => {
    if (!alive()) return; const c = T.cast[i]; c.hide = false; c.d.visible = true; c.mood = 'win'; fireFx('flash'); if (i === 0) { fireFx('firework'); fireFx('confetti'); } cheer(i === 0); crowd.paint(COL[i]);
    led.text = [{ t: `${NAME[i]}　${E[i].mech}`, x: 0.5, y: 0.16, size: 0.26, color: COL[i] }];
    if (i > 0) return setTimeout(() => step(i - 1), CALM ? 600 : 2600);
    setTimeout(() => { if (!alive()) return; playQueue([{ who: [0, 1, 2], beats: 32, countIn: 0 }], () => { T.loop = { who: [0, 1, 2], beats: 32, at: performance.now() / 1000 }; T.quietFx = true; T.shotName = 'podium'; }); }, 2600);
    const box = $('awardBox'), li = (e, n, c) => (e ? `<li style="--m:${c}">${pic(e)}<span><small>${n}</small><b>${esc(e.mech)}</b></span></li>` : ''); box.hidden = false;
    box.innerHTML = `<ol>${[0, 1, 2].map(k => li(E[k], NAME[k], COL[k])).join('')}${li(C.by[A.popular], '人氣王', '#ff4fa3')}${li(C.by[A.idea], '最佳創意', '#5dff8a')}${K.team ? li(C.entries.slice().sort((x, y) => y.sync - x.sync || y.auto - x.auto)[0], '最佳默契', '#52f6ff') : ''}</ol><button class="btn ghost" id="again">重新比一次</button>`; faces();
    $('again').onclick = () => { resetContest(); openContest('list'); };
  };
  setTimeout(() => step(2), 500);
}

export function leave() { hush(); revealing++; T.loop = null; T.cast.forEach(c => { c.d.visible = false; c.crew.forEach(d => { d.visible = false; }); }); T.cast = []; clearStage(); crowd.visible = false; V.free = false; V.shift = V.up = 0; scene.fog.near = 12; scene.fog.far = 30; radar(null); focus.x = 0; resize(); }
export function initShow(o) {
  ({ store, go, myEntry } = o); round = clampR(store.get('dance.round.v1', 1)); const k = store.get('dance.class.v1', null); if (k && k.v === 1) { K.list = k.list || []; K.marks = k.marks || {}; K.on = !!k.on && K.list.length > 0; }
  const g = store.get('dance.teams.v1', null); if (g && g.v === 1) { KG.list = (g.list || []).filter(t => t && /^\d{6}$/.test(t.code) && Array.isArray(t.doc)); KG.marks = g.marks || {}; if (g.on && !KC.on) { KG.on = true; K = KG; } } reload(); loadState();
  $('steps').onclick = e => { const b = e.target.closest('[data-step]'); if (b && !b.disabled) openContest(b.dataset.step); };
}
export { setCast, playQueue, clearStage, setPanel, pic, faces, esc, T, C };
export const _test = { K, importFiles, C, T, nextSeg, pool, stage };
