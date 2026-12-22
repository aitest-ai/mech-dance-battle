// 首頁與比賽：作品清單、投票、對決、頒獎。3D 舞台來自 stage.js，賽制來自 contest.js，這裡只管「誰上台、鏡頭怎麼拍、畫面上寫什麼」。
import { V, cam, scene, resize, Dancer, crowd, led, focus, fireFx, tickStage, portrait, PODIUM, showPodium, stage } from './stage.js';
import { CONTEST, STAGES, makeEntries, assign, peerVotes, ranking, bracket, crowdVotes, judge, awards } from './contest.js';
import { RULES, poseAt, gestAt } from './score.js';
import { RELAX } from './hand.js';
import { footwork } from './feet.js';
import { songById } from './songs.js';
import { startSong, cheer, audio } from './music.js';
import { normPose } from './pose.js';

const $ = id => document.getElementById(id);
const LEFT = '#52f6ff', RIGHT = '#ffb020', COUNT_IN = 4;
const CALM = matchMedia('(prefers-reduced-motion:reduce)').matches;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const feetAt = (dance, tick) => { let f = 'bounce'; for (const c of dance.feet || []) { if (c.t <= tick) f = c.f; else break; } return f; };

let store = null, go = null, myEntry = () => null;
const C = { entries: [], by: {}, st: null, votes: null, view: 'list', sel: null, rank: [] };
const T = { cast: [], seg: null, queue: [], song: null, loop: null, shot: -1, cut: 0, tag: '' }; // 台上正在演什麼

/* ---------------- 台上的機甲 ---------------- */
const pool = new Map(); // 同一台機甲不重複建立
function dancer(e) { let d = pool.get(e.id); if (!d) { d = new Dancer(e.dance.look); d.visible = false; pool.set(e.id, d); } return d; }
// spots：[{ e, x, y }]
function setCast(list) {
  const keep = new Set(list.map(o => o.e.id));
  for (const [id, d] of pool) { d.visible = false; if (!keep.has(id) && pool.size > 5) { d.dispose(); pool.delete(id); } }
  T.cast = list.map(o => { const d = dancer(o.e); Object.assign(d, { x: o.x || 0, y: o.y || 0, z: 0, yaw: o.yaw || 0 }); d.visible = !o.hide; return { ...o, d, fx: 0 }; });
}
const WAIT = both => normPose({ la: [-0.42, -0.84, 0.34], lb: [0.84, 0.16, 0.52], ra: [0.42, -0.84, 0.34], rb: [-0.84, 0.2, 0.5], lean: both, head: -both * 1.6 }); // 等對手跳完：雙手抱胸，跟著點頭
const PROUD = normPose({ la: [-0.6, 0.78, 0.15], lb: [-0.35, 0.93, 0.1], ra: [0.72, -0.62, -0.2], rb: [-0.66, -0.62, 0.4], lean: -5, head: -6 });

/* ---------------- 一段一段演 ---------------- */
// seg：{ who: [台上第幾台], from: 從舞的第幾拍開始, beats, countIn, start() }；沒有 who = 大家一起跟著拍子點頭
function playQueue(list, done) { T.queue = list.slice(); T.done = done; nextSeg(); }
function nextSeg() {
  const s = T.queue.shift(); if (!s) { const f = T.done; T.seg = T.done = null; if (f) f(); return; }
  if (T.song) T.song.stop(false); const base = songById('contest');
  T.song = startSong({ ...base, beats: s.beats }, s.countIn ?? COUNT_IN); T.seg = s; T.cast.forEach(c => { c.fx = 0; }); T.shot = -1; if (s.start) s.start();
}
export function hush() { if (T.song) T.song.stop(false); T.song = T.seg = T.done = null; T.queue = []; }

/* ---------------- 鏡頭 ---------------- */
const mix = (a, b, k) => a + (b - a) * k;
// 每個鏡位：從 p0 走到 p1，看著 l。x 是主角的位置
const SHOT = {
  wide: x => ({ p0: [x * 0.15 - 0.5, 2.3, 11.6], p1: [x * 0.15 + 0.5, 2.3, 10.9], l: [x * 0.2, 1.75, 0] }),
  front: x => ({ p0: [x * 0.9, 1.45, 6.0], p1: [x * 0.9, 1.4, 5.3], l: [x, 1.22, 0] }),
  low: x => ({ p0: [x - 1.7, 0.5, 5.0], p1: [x + 1.3, 0.5, 5.0], l: [x, 1.4, 0] }),
  side: x => ({ p0: [x + 3.3, 1.7, 4.3], p1: [x + 2.1, 1.6, 4.9], l: [x, 1.25, 0] }),
  near: x => ({ p0: [x - 0.7, 1.7, 3.7], p1: [x - 0.2, 1.65, 3.4], l: [x, 1.55, 0] }),
  podium: () => ({ p0: [-0.8, 1.75, 9.6], p1: [0.8, 1.75, 9.6], l: [0, 1.5, 0] }),
};
const ORDER = ['front', 'low', 'wide', 'side', 'front', 'near', 'wide', 'low'], DUET = ['wide', 'low', 'wide', 'front'];
function aimCam(name, x, k) {
  const s = SHOT[name](x), asp = cam.aspect, far = Math.max(1, Math.min(2.3, (name === 'podium' || name === 'wide' ? 1.45 : 0.95) / asp)), e = k * k * (3 - 2 * k);
  scene.fog.near = 12 * far; scene.fog.far = 30 * far; crowd.visible = asp > 1; // 直的螢幕鏡頭要退很遠，觀眾會擋住舞台，就不畫
  const p = s.p0.map((v, i) => mix(v, s.p1[i], CALM ? 0.5 : e)); cam.position.set(s.l[0] + (p[0] - s.l[0]) * far, Math.max(0.35, s.l[1] + (p[1] - s.l[1]) * far), p[2] * far); cam.lookAt(...s.l);
}

/* ---------------- 每一幀（dance.js 的主迴圈在首頁和比賽時呼叫） ---------------- */
let lastCue = '';
export function frame(dt, now) {
  const time = now / 1000, spb = 0.6; let beatF = time / spb, on = null;
  if (T.seg) { const t = T.song.clock(); beatF = t / spb; on = T.seg.who || []; if (beatF > T.seg.beats + 0.7) { nextSeg(); } }
  else if (T.loop) { on = T.loop.who; beatF = ((time - T.loop.at) / spb) % T.loop.beats; }
  const ph = beatF - Math.floor(beatF), playing = !!(T.seg || T.loop), pulse = playing ? Math.exp(-ph * 5) : 0, from = (T.seg && T.seg.from) || 0;
  T.cast.forEach((c, i) => {
    const sim = c.e.result.sim, t = (beatF + from) * spb, act = on && on.includes(i); let pose, gest = RELAX, legs;
    if (act) {
      pose = poseAt(sim, t); gest = gestAt(sim, t); legs = footwork(feetAt(c.e.dance, Math.max(0, beatF + from) * RULES.TPB), beatF + from);
      const fx = c.e.dance.fx || []; while (c.fx < fx.length && fx[c.fx].t < from * RULES.TPB) c.fx++;
      if (T.loop) { if (beatF < 0.5) c.fx = 0; } while (c.fx < fx.length && fx[c.fx].t <= (beatF + from) * RULES.TPB) { if (!T.quietFx) fireFx(fx[c.fx].k); c.fx++; }
    } else { const w = Math.sin(beatF * Math.PI) * 2.2; pose = c.mood === 'win' ? PROUD : WAIT(w); legs = footwork(playing ? 'bounce' : 'still', Math.max(0, beatF)); }
    // 換動作時慢慢接過去，不會瞬間跳到另一個姿勢
    c.k = act ? Math.min(1, (c.k ?? 1) + dt * 5) : 0; c.p = c.k >= 1 ? pose : blend(c.p || pose, pose, 1 - Math.exp(-dt * 10));
    if (c.d.mech.root.visible) c.d.apply(dt, c.p, legs, gest);
  });
  // 鏡頭：每 8 拍（合跳每 4 拍）切一次
  let name = T.shotName, x = 0, k = (time * 0.05) % 1; const span = T.seg && T.seg.who && T.seg.who.length > 1 ? 4 : 8;
  if (T.seg || (T.loop && !name)) {
    const n = Math.floor(Math.max(0, beatF) / span), solo = on && on.length === 1; k = Math.max(0, beatF) / span - n; name = solo ? ORDER[n % ORDER.length] : DUET[n % DUET.length]; x = solo ? T.cast[on[0]].x : 0;
    if (beatF < 0) { name = 'wide'; k = 1 + beatF / COUNT_IN; }
  } else if (T.focusOn != null && T.cast[T.focusOn]) x = T.cast[T.focusOn].x;
  aimCam(name || 'wide', x, name === T.shotName && !T.seg ? 0.5 + 0.5 * Math.sin(time * 0.25) : Math.min(1, k)); focus.x = x;
  tickStage(dt, time, { pulse, beatF, playing });
  // 倒數與進度
  const cue = T.seg ? (beatF < 0 ? String(Math.min(4, Math.ceil(-beatF))) : '') : ''; if (cue !== lastCue) { lastCue = cue; $('cue').textContent = cue; }
  $('songBar').style.width = T.seg ? `${Math.max(0, Math.min(1, beatF / T.seg.beats)) * 100}%` : '0';
}
const lv = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
const blend = (a, b, k) => normPose({ la: lv(a.la, b.la, k), lb: lv(a.lb, b.lb, k), ra: lv(a.ra, b.ra, k), rb: lv(a.rb, b.rb, k), lean: mix(a.lean, b.lean, k), head: mix(a.head, b.head, k) });

/* ---------------- 版面：左邊有面板時，把舞台往右讓 ---------------- */
function layout(panel) { const w = innerWidth, wide = w > 900; V.free = true; V.shift = panel && wide ? 210 : 0; V.up = panel && !wide ? innerHeight * 0.24 : 0; resize(); }
let panelOn = false; const setPanel = v => { panelOn = v; layout(v); }; addEventListener('resize', () => { if (V.free) layout(panelOn); });

/* ---------------- 首頁 ---------------- */
export function openHome() {
  hush(); document.body.dataset.scr = 'home'; crowd.visible = true; crowd.paint(null); showPodium(false); led.text = []; led.split = null; T.quietFx = true;
  const e = C.by.me || C.by.d3; setCast([{ e, x: 0 }]); T.loop = { who: [0], beats: 32, at: performance.now() / 1000 }; T.shotName = null; T.focusOn = null;
  V.free = true; const wide = innerWidth > 900; V.shift = wide ? innerWidth * 0.2 : 0; V.up = wide ? 0 : innerHeight * 0.16; panelOn = false; resize();
}

/* ---------------- 比賽：資料 ---------------- */
const save = () => store.set('dance.contest.v1', C.st);
const fresh = seed => ({ v: 1, seed, step: 'list', seen: [], picks: null, done: [] });
export function reload() { // 作品換了（重新參賽）就重新計算
  C.entries = makeEntries(myEntry()); C.by = Object.fromEntries(C.entries.map(e => [e.id, e])); const me = pool.get('me'); if (me) { me.dispose(); pool.delete('me'); }
}
function compute() {
  C.votes = C.st.picks ? peerVotes(C.entries, C.st.seed, C.st.picks, assign(C.entries, C.st.seed)) : null;
  C.rank = ranking(C.entries, C.votes); C.top8 = C.rank.slice(0, CONTEST.FINAL).map(r => r.id);
}
export function resetContest(seed) { C.st = fresh(seed ?? (C.st ? C.st.seed + 1 : 1)); save(); compute(); }

/* ---------------- 比賽：畫面 ---------------- */
const STEPS = [['list', '作品'], ['vote', '投票'], ['battle', '對決'], ['award', '頒獎']];
const pic = e => `<img class="face" alt="" data-face="${e.id}"${portrait.has(e.dance.look) ? ` src="${portrait(e.dance.look)}"` : ''} style="background:${esc((e.dance.look && e.dance.look.accent) || '#2652c4')}">`;
// 大頭照一次畫一張，畫面才不會卡住
let faceQ = []; function faces() { document.querySelectorAll('[data-face]').forEach(i => { if (!i.src) faceQ.push(i); }); if (faceQ.length && !faces.on) { faces.on = true; const step = () => { let i; do i = faceQ.shift(); while (i && (!i.isConnected || i.src)); if (!i) { faces.on = false; return; } i.src = portrait(C.by[i.dataset.face].dance.look); setTimeout(step, 16); }; setTimeout(step, 60); } }
const open = k => k === 'list' || (k === 'vote') || (k === 'battle' && C.st.picks) || (k === 'award' && C.st.done.length === 8);
function steps() { $('steps').innerHTML = STEPS.map(([k, n]) => `<button data-step="${k}" ${open(k) ? '' : 'disabled'} aria-current="${C.view === k}">${n}</button>`).join(''); }
function panel(html) { $('cPanel').innerHTML = html; $('cPanel').hidden = !html; $('cPanel').scrollTop = 0; faces(); }
function clearStage() { hush(); T.loop = null; T.shotName = 'wide'; T.focusOn = null; $('hud').hidden = true; $('voteBox').hidden = true; $('board').hidden = true; $('awardBox').hidden = true; $('cap').innerHTML = ''; led.text = []; led.split = null; crowd.paint(null); showPodium(false); document.body.classList.remove('live'); T.quietFx = false; }

export function openContest(view) {
  document.body.dataset.scr = 'contest'; crowd.visible = true; clearStage(); C.view = view || C.st.step; if (!open(C.view)) C.view = 'list';
  if (C.view !== C.st.step && STEPS.findIndex(s => s[0] === C.view) > STEPS.findIndex(s => s[0] === C.st.step)) { C.st.step = C.view; save(); }
  steps(); ({ list: viewList, vote: viewVote, battle: viewBoard, award: viewAward })[C.view]();
}
function watch(e, note, then) { // 在台上播一支舞
  audio(); hush(); T.loop = null; setCast([{ e, x: 0 }]); T.shotName = 'front'; led.text = [{ t: e.title, x: 0.5, y: 0.28, size: 0.24, color: '#fff' }];
  $('cap').innerHTML = `<b>${esc(e.title)}</b><span>${esc(e.mech)}</span>`; document.querySelectorAll('[data-watch]').forEach(b => b.setAttribute('aria-current', b.dataset.watch === e.id));
  playQueue([{ who: [0], beats: 32 }], () => { cheer(false); T.cast[0].mood = 'win'; if (then) then(); });
}
const showIdle = e => { setCast([{ e, x: 0 }]); T.loop = null; T.shotName = 'front'; $('cap').innerHTML = `<b>${esc(e.title)}</b><span>${esc(e.mech)}</span>`; };

function viewList() {
  setPanel(true); const mine = C.by.me, voted = !!C.votes, rows = C.rank.map((r, i) => { const e = C.by[r.id]; return `${voted && i === 8 ? '<li class="line">前八名進決賽</li>' : ''}<li><button class="row${r.id === 'me' ? ' me' : ''}" data-watch="${r.id}"><i>${i + 1}</i>${pic(e)}<span><b>${esc(e.title)}</b><small>${esc(e.mech)}</small></span><em>${voted ? r.total : r.auto}</em></button></li>`; }).join('');
  panel(`<h2>${voted ? '海選結果' : '海選作品'}</h2><p>${voted ? '系統分數 60 分加上同學投票 25 分。' : '點一支舞，請它上台跳給你看。'}</p>
  ${mine ? '' : '<div class="note"><span>你還沒有參賽。用比賽曲編一支舞，跳完就能報名。</span><button class="btn ghost" id="toCode">去編舞</button></div>'}
  <ol class="rows">${rows}</ol><div class="foot"><button class="btn hot" id="next">${voted ? '進入八強對決' : '開始投票'}</button></div>`);
  showIdle(mine || C.by[C.rank[0].id]);
  if ($('toCode')) $('toCode').onclick = () => go('code'); $('next').onclick = () => openContest(voted ? 'battle' : 'vote');
  $('cPanel').onclick = ev => { const b = ev.target.closest('[data-watch]'); if (b) watch(C.by[b.dataset.watch]); };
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
  setPanel(false); panel(''); $('board').hidden = false; const M = bracket(C.top8, C.st.done), n = C.st.done.length, by = C.by;
  const side = (m, k) => { const e = m[k] && by[m[k]], w = m.win; return `<div class="sd ${k}${w ? (w === k ? ' win' : ' out') : ''}">${e ? pic(e) : '<i class="face"></i>'}<b>${e ? esc(e.mech) : '等前一場'}</b><em>${w ? m.total[k === 'a' ? 0 : 1] : ''}</em></div>`; };
  const box = i => `<div class="mt${i === n ? ' next' : ''}" style="grid-area:m${i}">${i > 5 ? `<h3>${STAGES[i]}</h3>` : ''}${side(M[i], 'a')}${side(M[i], 'b')}</div>`;
  const nx = M[n];
  $('board').innerHTML = `<div class="bk">${[0, 1, 2, 3, 4, 5, 7, 6].map(box).join('')}</div><div class="foot">${nx ? `<p>${STAGES[n]}<b>${esc(by[nx.a].mech)}</b>對上<b>${esc(by[nx.b].mech)}</b></p><button class="btn ghost" id="quick">直接看結果</button><button class="btn hot" id="fight">請他們上台</button>` : '<p>八場都比完了。</p><button class="btn hot" id="toAward">去頒獎</button>'}</div>`;
  faces(); setCast([]); T.shotName = 'wide'; led.split = [LEFT, RIGHT];
  if (nx) {
    $('fight').onclick = () => fight(by[nx.a], by[nx.b], n);
    $('quick').onclick = () => { C.st.done.push(judge(by[nx.a], by[nx.b], crowdVotes(by[nx.a], by[nx.b], C.st.seed))); save(); openContest('battle'); };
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
  const end = () => ballot(a, b, n); $('skip').hidden = false; $('skip').onclick = () => { if (T.queue.length) nextSeg(); else { hush(); end(); } };
  playQueue([
    { who: [0], beats: 32, start: () => turn(0) }, { who: [1], beats: 32, start: () => turn(1) },
    { who: [0, 1], beats: 16, from: 16, start: () => { turn(2); $('hudMid').textContent = '一起跳'; } },
  ], end);
}
// 投票：觀眾的螢光棒變成支持那一邊的顏色
function ballot(a, b, n) {
  hush(); T.shotName = 'wide'; $('skip').hidden = true; V.up = innerHeight * 0.09; resize(); $('hudMid').textContent = '投票'; crowd.paint(null); led.text = [{ t: '投給誰？', x: 0.5, y: 0.26, size: 0.4, color: '#fff' }]; cheer(false);
  const box = $('voteBox'); box.hidden = false;
  box.innerHTML = `<div class="two"><button class="big a" data-v="0">${esc(a.mech)}</button><button class="big b" data-v="1">${esc(b.mech)}</button></div><button class="btn ghost" id="hands">改成全班舉手</button>`;
  const base = crowdVotes(a, b, C.st.seed);
  box.querySelectorAll('[data-v]').forEach(x => { x.onclick = () => { const v = base.slice(); v[+x.dataset.v]++; reveal(a, b, n, v); }; });
  $('hands').onclick = () => {
    box.innerHTML = `<div class="two"><label class="cnt a"><span>${esc(a.mech)}</span><input id="na" type="number" min="0" max="99" value="0" inputmode="numeric"></label><label class="cnt b"><span>${esc(b.mech)}</span><input id="nb" type="number" min="0" max="99" value="0" inputmode="numeric"></label></div><button class="btn hot" id="okHands">算票</button>`;
    const val = i => Math.max(0, Math.min(99, parseInt($(i).value, 10) || 0)); $('na').select(); $('okHands').onclick = () => { if (val('na') + val('nb')) reveal(a, b, n, [val('na'), val('nb')]); else $('na').focus(); };
  };
}
let revealing = 0;
function reveal(a, b, n, votes) {
  const r = judge(a, b, votes), share = votes[0] / (votes[0] + votes[1]), box = $('voteBox'), t0 = performance.now(), id = ++revealing, dur = CALM ? 1 : 2600; $('hudMid').textContent = '計分';
  C.st.done[n] = r; save();
  const bar = (k, e, i) => `<div class="res ${k}"><b>${esc(e.mech)}</b><div class="bars"><i class="s"></i><i class="v"></i></div><p>系統分數 ${r.sys[i]}，現場 ${votes[i]} 票</p><em>0</em></div>`;
  box.innerHTML = `<div class="two">${bar('a', a, 0)}${bar('b', b, 1)}</div><button class="btn hot" id="after" hidden>${n < 7 ? '回到對戰表' : '去頒獎'}</button>`; led.text = [];
  const R = [...box.querySelectorAll('.res')], tick = () => {
    if (id !== revealing || box.hidden) return; const k = Math.min(1, (performance.now() - t0) / dur), ks = Math.min(1, k * 2), kv = Math.max(0, k * 2 - 1);
    R.forEach((el, i) => { el.querySelector('.s').style.width = `${r.sys[i] * ks}%`; el.querySelector('.v').style.width = `${r.vote[i] * kv}%`; el.querySelector('em').textContent = (r.sys[i] * ks + r.vote[i] * kv).toFixed(1); });
    crowd.vote(share, k, LEFT, RIGHT); if (k < 1) return requestAnimationFrame(tick);
    const w = r.win === 'a' ? 0 : 1, e = w ? b : a; R[w].classList.add('win'); R[1 - w].classList.add('out'); T.cast[w].mood = 'win'; T.shotName = 'front'; T.focusOn = w; T.loop = null;
    $('hudMid').textContent = `${e.mech}獲勝`; led.split = null; led.text = [{ t: '獲勝', x: w ? 0.66 : 0.34, y: 0.33, size: 0.3, color: w ? RIGHT : LEFT }];
    fireFx('confetti'); fireFx('firework'); cheer(true); $('after').hidden = false; $('after').onclick = () => openContest(n < 7 ? 'battle' : 'award'); $('after').focus();
  };
  tick();
}

/* ---------------- 頒獎 ---------------- */
function viewAward() {
  setPanel(false); panel(''); const A = awards(C.st.done, C.votes), E = A.top.map(i => C.by[i]); audio(); document.body.classList.add('live'); showPodium(true);
  setCast(E.map((e, i) => ({ e, x: PODIUM[i].x, y: PODIUM[i].h, hide: true }))); T.shotName = 'podium'; const NAME = ['冠軍', '亞軍', '季軍'], COL = ['#ffcf3f', '#dfe8f5', '#ffab6b'];
  const token = ++revealing, alive = () => token === revealing && document.body.dataset.scr === 'contest' && C.view === 'award';
  const step = i => {
    if (!alive()) return; const c = T.cast[i]; c.d.visible = true; c.mood = 'win'; fireFx('flash'); if (i === 0) { fireFx('firework'); fireFx('confetti'); } cheer(i === 0); crowd.paint(COL[i]);
    led.text = [{ t: `${NAME[i]}　${E[i].mech}`, x: 0.5, y: 0.16, size: 0.26, color: COL[i] }];
    if (i > 0) return setTimeout(() => step(i - 1), CALM ? 600 : 2600);
    setTimeout(() => { if (!alive()) return; playQueue([{ who: [0, 1, 2], beats: 32, countIn: 0 }], () => { T.loop = { who: [0, 1, 2], beats: 32, at: performance.now() / 1000 }; T.quietFx = true; T.shotName = 'podium'; }); }, 2600);
    const pop = C.by[A.popular], box = $('awardBox'); box.hidden = false;
    box.innerHTML = `<ol>${[0, 1, 2].map(k => `<li style="--m:${COL[k]}">${pic(E[k])}<span><small>${NAME[k]}</small><b>${esc(E[k].mech)}</b></span></li>`).join('')}<li style="--m:#ff4fa3">${pic(pop)}<span><small>人氣王</small><b>${esc(pop.mech)}</b></span></li></ol><button class="btn ghost" id="again">重新比一次</button>`; faces();
    $('again').onclick = () => { resetContest(); openContest('list'); };
  };
  setTimeout(() => step(2), 500);
}

export function leave() { hush(); revealing++; T.loop = null; T.cast.forEach(c => { c.d.visible = false; }); T.cast = []; clearStage(); crowd.visible = false; V.free = false; V.shift = V.up = 0; scene.fog.near = 12; scene.fog.far = 30; focus.x = 0; resize(); }
export function initShow(o) {
  ({ store, go, myEntry } = o); reload(); const s = store.get('dance.contest.v1', null); C.st = s && s.v === 1 ? s : fresh(1); compute();
  $('steps').onclick = e => { const b = e.target.closest('[data-step]'); if (b && !b.disabled) openContest(b.dataset.step); };
}
export const _test = { C, T, nextSeg, pool, stage };
