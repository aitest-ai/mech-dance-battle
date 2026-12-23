// 機甲街舞大賽：學生端頁面（教舞步 → 用 Scratch 積木編舞 → 試跳 → 自動評分 → 過關解鎖）
// 規格與接手說明見 docs/SPEC.md。3D 舞台在 stage.js，首頁和比賽在 show.js；pose.js、score.js、compile.js、levels.js、contest.js 都是純函式。
import * as THREE from 'three';
import * as SHOW_ from './show.js';
import { audio, startSong } from './music.js';
import { stage, V, resize, placeCam, loadMech, Dancer, applyPose, fireFx, tickStage, tuneQuality, render, focus, crowd, led, setTheme } from './stage.js';
import { REST, fromLandmarks, smoothPose, poseDistance, clampPose, normPose, fixBody, averagePose, angleBetween } from './pose.js';
import { RULES, SHOW, scoreDance, poseAt, gestAt } from './score.js';
import { RELAX, CURL_CAL, FINGERS, THUMB, rawCurls, readHand, toPixels, handSize, normGest, gestDistance, lerpGest, averageGest, aim, fingerAngles, thumbDirs, handPoints, nextMode } from './hand.js';
import { normItem, itemDistance, sample, clipBeats, first, motion, makeClip } from './clip.js';
import { footwork } from './feet.js';
import { drawFigure, drawGest } from './figure.js';
import * as FOLLOW_ from './followui.js';
import { setScore } from './contest.js';
import { runProject } from './compile.js';
import { starterProject, EXAMPLES, exampleProject } from './starter.js';
import * as FORM_ from './formui.js';
import * as ROOM_ from './roomui.js';
import * as TUNE_ from './tuneui.js';
import { cast, actorAt, isStaged, sayAt, themeAt, gait, STAGE } from './stagecraft.js';
import { SONGS, songById } from './songs.js';
import { LEVELS, unlocks, slotUnlockLevel, checkLevel } from './levels.js';
import * as ED from './editor.js';

const $ = id => document.getElementById(id);
const rad = d => d * Math.PI / 180;
const COUNT_IN = 4, MAX_SLOTS = 8;
const COLORS = ['#52f6ff', '#ffb020', '#ff4fa3', '#5dff8a', '#c35cff', '#ffe14d', '#ff7a2e', '#7fb0ff'];
const DEMO = [
  { lu: 150, lf: 0, ru: 150, rf: 0, lean: 0, head: 0 },
  { lu: 90, lf: 90, ru: 35, rf: -95, lean: -8, head: -6 },
  { lu: 20, lf: 100, ru: 135, rf: 0, lean: 10, head: 8 },
  { lu: 90, lf: 0, ru: 90, rf: 0, lean: 0, head: 0 },
  { lu: 160, lf: -40, ru: 20, rf: 0, lean: 14, head: 10 },
  { lu: 45, lf: 110, ru: 45, rf: 110, lean: 0, head: 0 },
  { lu: 20, lf: 0, ru: 160, rf: -40, lean: -14, head: -10 },
  { lu: -20, lf: 70, ru: 120, rf: 60, lean: -6, head: 12 },
];
// 示範手勢：張開手掌、握拳、比 YA、比讚、比 1、搖滾、指槍、一手開一手握
const hd = (c, s = 0, a = [0, 1, 0], n = [0, 0, 1]) => ({ c, s, a, n }), two = (c, s, a, n) => ({ l: hd(c, s, a, n), r: hd(c, s, a && [-a[0], a[1], a[2]], n) });
const DEMO_G = [two([0, 0, 0, 0, 0], 1), two([1, 1, 1, 1, 1]), two([1, 0, 0, 1, 1], 1), two([0, 1, 1, 1, 1], 0, [-0.94, 0.34, 0]), two([1, 0, 1, 1, 1]), two([1, 0, 1, 1, 0], 0.5), two([0, 0, 1, 1, 1], 0.4, [-0.6, 0.8, 0]), { l: hd([0, 0, 0, 0, 0], 1), r: hd([1, 1, 1, 1, 1]) }].map(normGest);
const mkClip = (kind, clip, f) => normItem(kind, { clip, k: Array.from({ length: clip * 4 + 1 }, (_, i) => f(i / 4)) });
DEMO[3] = mkClip('body', 2, b => { const w = 0.5 * Math.sin(b * Math.PI * 2); return { la: [-0.75, 0.6, 0.25], lb: [w, 0.9, 0.2], ra: REST.ra, rb: REST.rb, lean: -5 * Math.sin(b * Math.PI), head: 0 }; });
DEMO_G[3] = mkClip('hand', 4, b => two([0, 1, 2, 3, 4].map(i => 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, Math.min(2, b * 0.75 - i * 0.22)))), 0.4));
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 存不了就算了：這一次還是能玩 */ } },
};
// 老師試用時在網址後面加 ?unlock=all，五關全部打開（不會存起來）
const ALL = new URLSearchParams(location.search).get('unlock') === 'all';
let passed = ALL ? 5 : Math.max(0, Math.min(5, store.get('dance.level.v1', 0) | 0));
const U = () => unlocks(ROOM_.on() ? 5 : passed);
const savedSlots = store.get('dance.slots.v1', []);
const savedG = store.get('dance.gests.v1', []);
const S = {
  gslots: Array.from({ length: MAX_SLOTS }, (_, i) => normItem('hand', savedG[i])), mode: 'body', modePref: 'auto', liveG: null, shownG: RELAX, handCal: null, 
  cam: { id: '', rot: 0, mirror: true, ...store.get('dance.cam.v1', {}) },
  tab: 'teach', song: store.get('dance.song.v1', 'practice'), slots: Array.from({ length: MAX_SLOTS }, (_, i) => normItem('body', savedSlots[i])),
  project: store.get('dance.project.v1', null) || starterProject(), compiled: null, result: null,
  live: null, liveOk: null, playing: null, shown: REST, peek: null, edReady: false, camReady: false, big: false, lookKey: '',
};
const songOpen = id => songById(id).free || U().songs;
if (!songOpen(S.song)) S.song = 'practice';
const song = () => (ROOM_.on() ? ROOM_.song() : songById(S.song));

/* ---------------- 機甲（舞台本身在 stage.js） ---------------- */
let me = null; // 自己的機甲
S.crew = []; S.back = null; // 伴舞（分身）、跳完走回中間的起點
function buildMech(look) { S.crew.forEach(d => d.dispose()); S.crew = []; if (me) me.setLook(look); else me = new Dancer(look); $('mechName').textContent = (look && look.name) || ''; }
function syncLook() {
  const look = S.compiled && S.compiled.look, k = JSON.stringify(look || null);
  if (S.loaded && k !== S.lookKey) { const first = !S.lookKey || S.lookKey === '__'; S.lookKey = k; buildMech(look); if (!first && !S.playing) S.spin = performance.now(); } // 換了外觀就轉一圈給學生看
}
// 用滑鼠或手指拖著轉機甲（沒在跳舞的時候）；放開後慢慢轉回正面
const view = { yaw: 0, drag: null, hold: 0 };
stage.addEventListener('pointerdown', e => { if (S.playing) return; view.drag = { x: e.clientX, yaw: view.yaw }; stage.setPointerCapture(e.pointerId); S.spin = 0; });
stage.addEventListener('pointermove', e => { if (view.drag) view.yaw = view.drag.yaw + (e.clientX - view.drag.x) * 0.012; });
const endDrag = () => { if (view.drag) { view.drag = null; view.hold = performance.now() + 1500; } };
stage.addEventListener('pointerup', endDrag); stage.addEventListener('pointercancel', endDrag);

const feetAt = (dance, tick) => { let f = 'bounce'; for (const c of dance.feet || []) { if (c.t <= tick) f = c.f; else break; } return f; };

/* ---------------- 這一屆的指定動作（用比賽曲時顯示在舞台下面） ---------------- */
const setCv = [0, 1, 2].map(i => $('set' + i));
function renderSet() {
  const on = S.loaded && S.song === 'contest' && !ROOM_.on(); $('setBox').hidden = !on; if (!on) return;
  const T = SHOW_.targets(), c = S.compiled, ok = c && !c.error && c.dance && (c.dance.cues.length || (c.dance.hcues || []).length), r = ok ? setScore(scoreDance(c.dance), c.dance, T.poses) : null;
  $('setName').textContent = `第 ${T.round} 屆指定動作`; $('setPt').textContent = r ? `${r.score} / 15` : '';
  T.poses.forEach((p, i) => { const hit = r && r.hits[i].like >= 0.8; drawFigure(setCv[i], p, hit ? '#4dff9a' : '#ffb020'); setCv[i].classList.toggle('hit', !!hit); setCv[i].setAttribute('aria-label', hit ? `指定動作 ${i + 1}，做到了` : `指定動作 ${i + 1}`); });
}
const hint = (t, warn) => { $('hint').textContent = t; $('hint').classList.toggle('warn', !!warn); };

/* ---------------- 舞步格 ---------------- */
const bpmMs = () => 60000 / song().bpm;
const KIND = { body: { name: '舞步', list: () => S.slots, draw: drawFigure }, hand: { name: '手勢', list: () => S.gslots, draw: drawGest } };
$('slots').innerHTML = COLORS.map((c, i) => `<div class="slot" style="--c:${c}"><b></b><i class="len"></i><button class="fig" data-peek="${i}"><canvas width="160" height="160"></canvas></button><button class="btn" data-rec="${i}" disabled>記住</button></div>`).join('');
const slotEls = [...document.querySelectorAll('.slot')], slotCv = slotEls.map(s => s.querySelector('canvas'));
S.panel = 'body'; // 右邊現在顯示舞步還是手勢
const ready = kind => S.camReady && (kind === 'body' ? S.calibrated : !!S.handCal);
function renderSlots() {
  const cap = U().slots, K = KIND[S.panel], list = K.list();
  slotEls.forEach((el, i) => {
    const locked = i >= cap, btn = el.querySelector('[data-rec]');
    el.classList.toggle('locked', locked); el.querySelector('b').textContent = `${K.name} ${i + 1}`; el.querySelector('.fig').setAttribute('aria-label', `看${K.name} ${i + 1}`);
    const it = locked ? null : list[i]; K.draw(slotCv[i], it && first(it), COLORS[i]); el.querySelector('.len').textContent = it && it.clip ? `${it.clip} 拍` : '';
    btn.textContent = locked ? `第 ${slotUnlockLevel(i)} 關解鎖` : list[i] ? '重新記' : '記住';
    btn.disabled = locked || !ready(S.panel);
  });
  for (const k of ['body', 'hand']) $('pn_' + k).setAttribute('aria-selected', S.panel === k);
  ED.editor.steps = S.slots.slice(0, cap).filter(Boolean).length;
}
// 錄的動作，小圖會一直動
let figT = 0;
function animateFigs(now) {
  if (S.tab !== 'teach' || S.playing || now - figT < 80) return; figT = now; const list = KIND[S.panel].list(), cap = U().slots;
  list.forEach((it, i) => { if (it && it.clip && i < cap) KIND[S.panel].draw(slotCv[i], sample(S.panel, it, (now / bpmMs()) % (it.clip + 0.5)), COLORS[i]); });
}
// 記住的方式：定格、錄 2 拍、錄 4 拍
S.recLen = 0;
function renderLen() { for (const n of [0, 2, 4]) $('len_' + n).setAttribute('aria-selected', S.recLen === n); }
for (const n of [0, 2, 4]) $('len_' + n).onclick = () => { if (rec) return; S.recLen = n; renderLen(); hint(n ? `按「記住」後，聽四下預備拍，再跟著拍子做 ${n} 拍的動作。` : '按「記住」後有 3 秒可以擺好。'); };
renderLen();
function setPanel(k) { S.panel = k; S.peek = null; renderSlots(); }
$('pn_body').onclick = () => setPanel('body'); $('pn_hand').onclick = () => setPanel('hand');
function saveSlot(kind, i, v) {
  const K = KIND[kind], list = K.list(), dist = (a, b) => itemDistance(kind, a, b); list[i] = v;
  const twin = list.findIndex((p, j) => p && j !== i && j < U().slots && dist(p, v) < RULES.DISTINCT);
  hint(twin >= 0 ? `${K.name} ${i + 1} 和${K.name} ${twin + 1} 太像了，換一個差多一點的分數會更高。` : `記住${K.name} ${i + 1} 了。`, twin >= 0);
  if (ROOM_.on()) ROOM_.put([[`${kind === 'body' ? 'p' : 'g'}:${i}`, v]]); else store.set(kind === 'body' ? 'dance.slots.v1' : 'dance.gests.v1', list); renderSlots(); recompile();
}
const setSlot = (i, pose) => saveSlot('body', i, clampPose(pose));
$('slots').addEventListener('click', e => {
  const p = e.target.closest('[data-peek]'); if (!p) return;
  const i = +p.dataset.peek, v = KIND[S.panel].list()[i]; if (!v || i >= U().slots || S.playing) return;
  const now = performance.now(), long = clipBeats(v) * bpmMs() + 500;
  S.peek = S.panel === 'body' ? { pose: v, from: now, until: now + Math.max(1500, long) } : { gest: v, from: now, until: now + Math.max(2200, long) };
});

/* ---------------- 歌曲與關卡 ---------------- */
function renderSongs() {
  const sel = $('songSel');
  sel.innerHTML = SONGS.map(s => `<option value="${s.id}"${songOpen(s.id) ? '' : ' disabled'}>${s.name}　${s.beats} 拍${songOpen(s.id) ? '' : '　第 5 關解鎖'}</option>`).join('');
  if (!songOpen(S.song)) S.song = 'practice';
  sel.value = S.song; ED.editor.song = song();
}
$('songSel').onchange = e => { S.song = e.target.value; store.set('dance.song.v1', S.song); ED.editor.song = song(); $('timeline').innerHTML = ''; recompile(); };
function renderLevel(why, good) {
  const L = LEVELS[passed];
  $('lvName').textContent = L ? `第 ${L.n} 關　${L.name}` : '五關全部完成';
  $('lvGoal').textContent = L ? L.goal : '所有舞步、腳步、特效和歌曲都可以用了。';
  $('lvDots').innerHTML = LEVELS.map((_, i) => `<i class="${i < passed ? 'on' : ''}"></i>`).join('');
  $('lvWhy').textContent = why || ''; $('lvWhy').classList.toggle('good', !!good);
}

/* ---------------- 編譯與時間軸 ---------------- */
const currentProject = () => S.edReady ? ED.projectJSON() : S.project;
const slotsForCompile = () => S.slots.map((p, i) => i < U().slots ? p : null);
function compileNow() { const u = U(); if (ROOM_.on()) { S.compiled = ROOM_.compile(); if (S.tab === 'teach') syncLook(); return S.compiled; } S.compiled = runProject(currentProject(), slotsForCompile(), song(), { feet: u.feet, fx: u.fx, cap: u.slots, forms: FORM_.getForms() }, S.gslots.map((g, i) => i < u.slots ? g : null)); syncLook(); return S.compiled; }
const cueCount = c => c.dance.cues.length + (c.dance.hcues || []).length;
let compT = 0;
function recompile() { clearTimeout(compT); compT = setTimeout(() => { if (S.playing) return; compileNow(); S.result = null; renderTimeline(); renderMsg(); renderSet(); $('score').classList.remove('on'); $('legend').classList.remove('on'); }, 250); }
function renderMsg(extra) {
  const c = S.compiled, lines = [];
  if (c && c.error) lines.push(c.error); else if (c) { lines.push(...c.warns); if (!cueCount(c)) lines.push('程式裡還沒有排到任何舞步。'); }
  if (extra) lines.unshift(extra);
  $('msg').innerHTML = ''; lines.slice(0, 4).forEach(t => { const d = document.createElement('div'); d.textContent = t; $('msg').append(d); });
}
function renderTimeline() {
  const n = song().beats, c = S.compiled, tl = $('timeline');
  if (tl.children.length !== n) tl.innerHTML = Array.from({ length: n }, (_, b) => `<div class="tc" title="第 ${b + 1} 拍"></div>`).join('');
  if (ROOM_.on()) queueMicrotask(() => ROOM_.on() && ROOM_.shade());
  const cells = [...tl.children]; cells.forEach(el => { el.className = 'tc'; el.textContent = ''; delete el.dataset.m; });
  if (!c || !c.dance) return;
  const rank = { ok: 1, late: 2, miss: 3 }, row = (cues, marks, slotOf, cls0, items) => (cues || []).forEach((cue, i) => {
    const b = Math.floor(cue.t / RULES.TPB), el = cells[b]; if (!el) return;
    const slot = slotOf[cue.p];
    if (el.children.length < 4) { const s = document.createElement('span'); s.textContent = slot + 1; s.className = cls0; s.style.setProperty('--c', COLORS[slot]); el.append(s); }
    const len = clipBeats(items[cue.p]); for (let j = 1; j < len; j++) { const e2 = cells[b + j]; if (!e2 || (cues[i + 1] && Math.floor(cues[i + 1].t / RULES.TPB) <= b + j)) break; const s = document.createElement('span'); s.className = 'run'; s.style.setProperty('--c', COLORS[slot]); e2.append(s); }
    if (marks && marks[i]) { const m = marks[i], cls = m.s >= 1 ? 'ok' : m.s > 0 ? 'late' : 'miss'; if (rank[cls] > (+el.dataset.m || 0)) { el.dataset.m = rank[cls]; el.classList.remove('ok', 'late', 'miss'); el.classList.add(cls); } }
  });
  row(c.dance.cues, S.result && S.result.detail.moves, c.slotOf, '', c.dance.poses); row(c.dance.hcues, S.result && S.result.detail.hmoves, c.gslotOf, 'g', c.dance.gests);
}

/* ---------------- 試跳與評分 ---------------- */
let bannerT = 0;
function banner(html, ms = 2600) { $('banner').innerHTML = html; $('banner').classList.add('on'); clearTimeout(bannerT); bannerT = setTimeout(() => $('banner').classList.remove('on'), ms); }
function play() {
  if (S.playing) return;
  if (ROOM_.on()) return ROOM_.playHere();
  TUNE_.close(); const c = compileNow(); S.result = null; renderTimeline(); $('score').classList.remove('on'); $('legend').classList.remove('on');
  renderMsg(); if (c.error || !cueCount(c)) return;
  const result = scoreDance(c.dance), music = startSong(song(), COUNT_IN, 0.75, c.dance.snd), acts = cast(c.dance, result.sim);
  while (S.crew.length < acts.length - 1) S.crew.push(new Dancer(S.compiled.look));
  S.back = null; S.playing = { result, compiled: c, acts, dance: c.dance, fxNext: 0, music, clock: music.clock };
  $('play').disabled = true; $('stop').disabled = false; $('songSel').disabled = true; $('banner').classList.remove('on');
}
function endPlay(done) {
  const P = S.playing, r = P.result; S.playing = null; S.crew.forEach(d => { d.visible = false; }); led.say = ''; setTheme('經典'); me.size = 1; me.setFx(0, 0, 0); me.visible = S.scr === 'studio';
  S.back = { x: me.x, z: me.z, yaw: ((me.yaw + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI, at: performance.now() / 1000 }; // 跳完走回中間
  P.music.stop(done);
  [...$('timeline').children].forEach(c => c.classList.remove('now')); beatLamps.forEach(l => l.classList.remove('on'));
  $('play').disabled = false; $('stop').disabled = true; $('songSel').disabled = false;
  if (!done) return;
  S.result = r; renderTimeline(); $('legend').classList.add('on');
  const d = r.detail, dm = d.moves.concat(d.hmoves), n = dm.length, onTime = dm.filter(m => m.s >= 1).length, nb = d.bars.length;
  const offGrid = dm.filter(m => m.offMs > 40).length, lateN = dm.filter(m => m.lateMs > 40).length;
  const why = {
    beat: onTime === n ? (d.cover < 1 ? '都準時，但舞步太少，至少排滿一半的拍子。' : '每個舞步都準時到位。')
      : `${n} 個舞步有 ${onTime} 個準時。` + (lateN ? (P.result.sim.moves.concat(P.result.sim.hmoves).some(m => m.beats) ? '錄的動作要等它跳完，再接下一個。' : '差很遠的舞步來不及換，隔久一點再換。') : '') + (offGrid ? '有些舞步沒有對在拍點或半拍上。' : ''),
    rich: `用了 ${d.distinct} 種舞步和手勢，目標 ${d.target} 種。${d.tracks >= 2 ? '有配合不同的動作，加分。' : ''}${d.distinct > 1 && d.spread < 0.7 ? '舞步之間再差多一點。' : ''}`,
    struct: d.kinds === 1 ? '每個小節都一樣，加一點變化。' : d.kinds === nb ? '每個小節都不一樣，讓其中一段重複出現。' : d.still > RULES.STILL_OK ? '有重複也有變化，但太多小節沒有動。' : '有重複，也有變化。',
    done: P.dance.timeout ? '程式停不下來。' : d.missed ? `有 ${d.missed} 個舞步沒跳到。` : r.done >= 10 ? '從頭跳到尾。' : '有些小節沒有舞步，或是最後沒有收尾。',
  };
  const box = (k, name, max) => `<div class="sc"><span>${name}</span><b>${r[k]}<small> / ${max}</small></b><p>${why[k]}</p></div>`;
  $('score').innerHTML = `<div class="sc total"><span>系統分數</span><b>${r.auto}<small> / ${r.max}</small></b></div>` + box('beat', '節拍準度', 20) + box('rich', '舞步豐富度', 15) + box('struct', '編排結構', 15) + box('done', '穩定完成', 10);
  const can = P.dance.song === 'contest';
  $('score').querySelector('.total').insertAdjacentHTML('afterend', can ? '<button class="btn hot" id="enter">用這支舞參賽</button>' : '<p class="tip">想參賽，就用「比賽曲」編一支舞。</p>');
  if (can) $('enter').onclick = () => openEnter(P.dance);
  $('score').classList.add('on');
  let extra = '';
  if (passed < 5) {
    const L = LEVELS[passed], res = checkLevel(L.n, { compiled: P.compiled, result: r, songId: P.dance.song || S.song });
    if (res.ok) { passed++; if (!ALL) store.set('dance.level.v1', passed); renderSlots(); renderSongs(); renderLevel(`過關！${L.reward}。`, true); extra = `<small>第 ${L.n} 關過關</small>`; fireFx('confetti'); }
    else renderLevel(res.why, false);
  }
  banner(`${r.auto} 分${extra}`, 3200);
}
// 參賽：取舞名和機甲名字，存下這一版的舞
function openEnter(dance) {
  const dlg = $('enterDlg'), old = store.get('dance.entry.v1', null);
  $('enMech').value = (dance.look && dance.look.name) || (old && old.mech) || ''; $('enTitle').value = (old && old.title) || ''; $('enSeat').value = (old && old.seat) || ''; dlg.showModal();
  $('enterForm').onsubmit = e => {
    e.preventDefault(); const mech = $('enMech').value.trim().slice(0, 8), title = $('enTitle').value.trim().slice(0, 10); if (!mech || !title) return;
    store.set('dance.entry.v1', { mech, title, seat: $('enSeat').value.trim().slice(0, 8), dance: { ...dance, look: { ...(dance.look || {}), name: mech } } }); dlg.close();
    SHOW_.leaveClass(); SHOW_.reload(); SHOW_.resetContest(1); location.hash = 'contest';
  };
}
$('enCancel').onclick = () => $('enterDlg').close();
$('play').onclick = play;
$('stop').onclick = () => (ROOM_.on() ? ROOM_.stop() : S.playing && endPlay(false));
$('big').onclick = () => { S.big = V.big = !S.big; crowd.visible = S.big; document.body.classList.toggle('big', S.big); $('big').textContent = S.big ? '回到編輯' : '大舞台'; setTimeout(resize, 30); };
addEventListener('keydown', e => { if (e.key === 'Escape' && S.big) $('big').click(); });

/* ---------------- 分頁與編輯器 ---------------- */
let saveT = 0;
function watchEditor() { if (S.edReady) ED.editor.onChange = () => { recompile(); clearTimeout(saveT); saveT = setTimeout(() => { if (ROOM_.on()) return; S.project = JSON.parse(ED.projectJSON()); store.set('dance.project.v1', S.project); }, 1200); }; }
async function openEditor() {
  if (S.edReady || openEditor.busy) return; openEditor.busy = true;
  try {
    await ED.mount($('edSlot'));
    try { await ED.loadProject(ROOM_.on() ? ROOM_.project() : S.project); } catch (e) { console.warn(e); await ED.loadProject(starterProject()); renderMsg('上次的程式讀不出來，先換成範例程式。'); }
    S.edReady = true; $('edWait').remove();
    if (ROOM_.on()) ROOM_.bindEditor(); else watchEditor();
    recompile();
  } catch (e) { console.warn(e); $('edWait').textContent = '編輯器沒有載入成功，請重新整理網頁。'; }
  openEditor.busy = false;
}
// 範例：先把學生自己的程式收好，隨時可以換回來
$('exSel').insertAdjacentHTML('beforeend', EXAMPLES.map((x, i) => `<option value="${i}">${x.name}</option>`).join(''));
const renderEx = () => { $('exBack').hidden = !store.get('dance.backup.v1', null); };
$('exSel').onchange = async e => {
  const i = e.target.value; e.target.value = ''; if (i === '' || !S.edReady || S.playing) return;
  if (!store.get('dance.backup.v1', null)) store.set('dance.backup.v1', JSON.parse(ED.projectJSON()));
  await ED.loadProject(exampleProject(+i)); renderEx(); recompile();
};
$('exBack').onclick = async () => { const p = store.get('dance.backup.v1', null); if (!p || !S.edReady || S.playing) return; await ED.loadProject(p); try { localStorage.removeItem('dance.backup.v1'); } catch { /* 存不了就算了 */ } renderEx(); recompile(); };
renderEx();
function setTab(tab) {
  S.tab = tab; $('teach').hidden = tab !== 'teach'; $('code').hidden = tab !== 'code'; $('form').hidden = tab !== 'form'; $('flow').hidden = tab !== 'flow'; $('tune').hidden = tab !== 'tune'; $('tabTune').setAttribute('aria-selected', tab === 'tune'); if (tab === 'tune') TUNE_.open(); else TUNE_.close(); $('tabFlow').setAttribute('aria-selected', tab === 'flow'); $('tabForm').setAttribute('aria-selected', tab === 'form');
  if (tab === 'form') { S.back = null; FORM_.open(); } else if (S.formOn) { S.formOn = false; S.crew.forEach(d => { d.visible = false; }); S.back = { x: me.x, z: me.z, yaw: 0, at: performance.now() / 1000 }; FORM_.reset(); }
  $('tabTeach').setAttribute('aria-selected', tab === 'teach'); $('tabCode').setAttribute('aria-selected', tab === 'code');
  if (ROOM_.on()) { S.formOn = false; if (me && !ROOM_.playing()) me.visible = tab === 'teach'; ROOM_.tab(tab); if (tab === 'teach') recompile(); }
  if (tab === 'code') { openEditor(); setTimeout(() => ROOM_.centerOnce(), 500); setTimeout(() => window.dispatchEvent(new Event('resize')), 50); }
}
// 三個地方：首頁（#home）、練習（#teach、#code）、比賽（#contest）
S.scr = 'studio';
function route() {
  const h = location.hash.slice(1), scr = h === 'teach' || h === 'code' || h === 'form' || h === 'tune' || (h === 'flow' && ROOM_.on()) ? 'studio' : h === 'contest' || h === 'follow' ? h : /^team|^flow/.test(h) ? 'team' : 'home';
  if (scr !== 'studio' && ROOM_.on()) ROOM_.leave();
  if (scr !== 'studio') TUNE_.close();
  if (S.playing) endPlay(false); if (S.big) $('big').click();
  if (scr !== 'studio') { S.crew.forEach(d => { d.visible = false; }); FORM_.radar(null); }
  if (S.scr === 'follow') FOLLOW_.close(); if (S.scr !== 'studio' && S.loaded) SHOW_.leave();
  S.scr = scr; document.body.dataset.scr = scr; $('tabContest').setAttribute('aria-selected', scr === 'contest'); $('tabFollow').setAttribute('aria-selected', scr === 'follow'); $('tabTeam').setAttribute('aria-selected', scr === 'team');
  if (scr === 'studio') { if (me) me.visible = true; setTab(h); } else { $('tabTeach').setAttribute('aria-selected', false); $('tabForm').setAttribute('aria-selected', false); $('tabCode').setAttribute('aria-selected', false); }
  if (!S.loaded) return;
  if (scr !== 'studio') { if (me) me.visible = false; if (scr === 'home' || scr === 'team') { SHOW_.openHome(); document.body.dataset.scr = scr; if (scr === 'team') ROOM_.openLobby((h.match(/^team=(\d{6})$/) || [])[1]); } else if (scr === 'follow') FOLLOW_.open(); else SHOW_.openContest(); } else renderSet();
  resize();
}
addEventListener('hashchange', route);
$('tabTune').onclick = () => { location.hash = 'tune'; }; $('tabTeam').onclick = () => { location.hash = 'team'; }; $('tabFlow').onclick = () => { location.hash = 'flow'; }; $('tabForm').onclick = () => { location.hash = 'form'; }; $('tabTeach').onclick = () => { location.hash = 'teach'; }; $('tabCode').onclick = () => { location.hash = 'code'; }; $('tabFollow').onclick = () => { if (S.scr === 'follow') { FOLLOW_.close(); FOLLOW_.open(); } else location.hash = 'follow'; }; $('tabContest').onclick = () => { if (S.scr === 'contest') SHOW_.openContest(); else location.hash = 'contest'; };
addEventListener('pagehide', () => { if (S.edReady && !ROOM_.on()) store.set('dance.project.v1', JSON.parse(ED.projectJSON())); });

/* ---------------- 鏡頭與姿勢辨識（影像只在這台電腦裡處理，不會上傳） ---------------- */
const MP_LOCAL = '/vendor/mediapipe', MP_CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const MODEL_CDN = { pose: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task', hand: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task' };
let landmarker = null, hander = null; const video = $('video'), overlay = $('overlay'), recent = [], recentG = [];
// 鏡頭畫面先轉正再拿去辨識（實物投影機那種從上面照的鏡頭，畫面常常是倒的）
const feed = document.createElement('canvas'), feedG = feed.getContext('2d', { willReadFrequently: false });
function drawFeed() {
  const r = S.cam.rot, vw = video.videoWidth, vh = video.videoHeight, k = Math.min(1, 720 / Math.max(vw, vh)), w = Math.round(vw * k), h = Math.round(vh * k), W = r % 180 ? h : w, H = r % 180 ? w : h;
  if (feed.width !== W || feed.height !== H) { feed.width = overlay.width = W; feed.height = overlay.height = H; }
  feedG.setTransform(1, 0, 0, 1, 0, 0); feedG.translate(W / 2, H / 2); feedG.rotate(rad(r)); feedG.drawImage(video, -w / 2, -h / 2, w, h);
}
async function openStream() {
  if (video.srcObject) video.srcObject.getTracks().forEach(t => t.stop());
  const size = { width: { ideal: 640 }, height: { ideal: 480 } }, get = v => navigator.mediaDevices.getUserMedia({ video: v, audio: false });
  let stream; try { stream = await get(S.cam.id ? { ...size, deviceId: { exact: S.cam.id } } : { ...size, facingMode: 'user' }); }
  catch (e) { if (!S.cam.id || e.name === 'NotAllowedError') throw e; S.cam.id = ''; stream = await get(size); } // 上次用的鏡頭拔掉了：改用預設的
  video.srcObject = stream; await video.play();
  const list = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput'), now = stream.getVideoTracks()[0].getSettings().deviceId, sel = $('camSel');
  sel.innerHTML = ''; list.forEach((d, i) => { const o = document.createElement('option'); o.value = d.deviceId; o.textContent = d.label || `鏡頭 ${i + 1}`; sel.append(o); }); sel.value = now; sel.hidden = list.length < 2;
}
const saveCam = () => { store.set('dance.cam.v1', S.cam); overlay.classList.toggle('mirror', S.cam.mirror); };
overlay.classList.toggle('mirror', S.cam.mirror);
$('camSel').onchange = async e => { S.cam.id = e.target.value; saveCam(); try { await openStream(); recalibrate(); } catch (x) { console.warn(x); hint('這個鏡頭打不開，換另一個試試。', true); } };
$('camRot').onclick = () => { S.cam.rot = (S.cam.rot + 90) % 360; saveCam(); };
$('camFlip').onclick = () => { S.cam.mirror = !S.cam.mirror; saveCam(); };
S.legs = store.get('dance.legs.v1', true);
function renderLegs() { $('camLegs').textContent = S.legs ? '腿也一起記' : '只記上半身'; $('camLegs').setAttribute('aria-pressed', S.legs); }
$('camLegs').onclick = () => { S.legs = !S.legs; store.set('dance.legs.v1', S.legs); renderLegs(); }; renderLegs();
async function startCamera() {
  const msg = $('camMsg'); msg.innerHTML = '<p>正在打開鏡頭</p>';
  try {
    await openStream();
    msg.innerHTML = '<p>正在準備姿勢辨識</p>';
    // 先用放在自己網站裡的檔案；沒有（本機開發時）才用外部網址
    const has = f => fetch(`${MP_LOCAL}/${f}`, { method: 'HEAD' }).then(r => r.ok && !(r.headers.get('content-type') || '').includes('html')).catch(() => false);
    const local = await has('hand_landmarker.task') && await has('pose_landmarker_lite.task');
    const base = local ? MP_LOCAL : MP_CDN, model = k => local ? `${MP_LOCAL}/${k === 'pose' ? 'pose_landmarker_lite' : 'hand_landmarker'}.task` : MODEL_CDN[k];
    const { PoseLandmarker, HandLandmarker, FilesetResolver } = await import(/* @vite-ignore */ base + '/vision_bundle.mjs');
    const files = await FilesetResolver.forVisionTasks(base + '/wasm');
    // 顯示卡（GPU）通常快很多，但舊電腦可能反過來：先試跑兩次，超過 0.12 秒就改試 CPU，留下比較快的
    // 試跑的時間戳記要很小：MediaPipe 規定時間只能往前，比正式畫面還新的話，辨識器會壞掉
    const make = async (T, k, more) => {
      const go = delegate => T.createFromOptions(files, { baseOptions: { modelAssetPath: model(k), delegate }, runningMode: 'VIDEO', ...more });
      const time = d => { let ms = 0; for (let i = 0; i < 2; i++) { const t = performance.now(); d.detectForVideo(feed, i + 1); ms = performance.now() - t; } return ms; };
      drawFeed(); let g; try { g = await go('GPU'); } catch { return go('CPU'); }
      const tg = time(g); if (tg < 120) return g;
      const c = await go('CPU'), tc = time(c); (S.speed ||= {})[k] = [Math.round(tg), Math.round(tc)];
      if (tc < tg) { g.close(); return c; } c.close(); return g;
    };
    if (!landmarker) landmarker = await make(PoseLandmarker, 'pose', { numPoses: 1 });
    if (!hander) hander = await make(HandLandmarker, 'hand', { numHands: 2 });
    S.mpSource = local ? 'local' : 'cdn'; S.camReady = true;
    msg.style.display = 'none'; $('camBar').hidden = false; recalibrate(); return true;
  } catch (e) {
    console.warn(e); S.camErr = e && e.name === 'NotAllowedError' ? '鏡頭沒有打開。請在網址列旁邊允許使用鏡頭，再按一次。' : '鏡頭或姿勢辨識沒有啟動成功，再試一次。';
    msg.innerHTML = `<p>${e && e.name === 'NotAllowedError' ? '鏡頭沒有打開。請在網址列旁邊允許使用鏡頭，再按一次。' : '鏡頭或姿勢辨識沒有啟動成功。'}</p><button class="btn hot" id="camOn">再試一次</button><button class="btn ghost" id="demo">用示範舞步</button>`;
    bindCamButtons();
  }
}
function useDemo() {
  DEMO.forEach((p, i) => { S.slots[i] = normItem('body', p); }); store.set('dance.slots.v1', S.slots);
  DEMO_G.forEach((g, i) => { S.gslots[i] = g; }); store.set('dance.gests.v1', S.gslots);
  $('camMsg').innerHTML = '<p>已放入示範舞步。</p><button class="btn ghost" id="camOn">改用鏡頭</button>'; bindCamButtons();
  renderSlots(); recompile(); hint('到「編舞」用積木把舞步排進拍子。');
}
$('calibSkip').onclick = () => nextCalib();
$('recalib').onclick = () => { if (S.mode === 'hand') S.handCal = null; else S.calibrated = false; startCalib(); };
function bindCamButtons() { const a = $('camOn'), b = $('demo'); if (a) a.onclick = startCamera; if (b) b.onclick = useDemo; }
bindCamButtons();

/* ---------------- 定位：確定機甲的手臂真的跟學生一致，才開始記舞步 ---------------- */
const X = [1, 0, 0], NX = [-1, 0, 0], UP = [0, 1, 0], DN = [0, -1, 0], FW = [0, 0, 1];
const CAL = [
  { title: '站好', text: '站到鏡頭前，讓畫面看得到你的肩膀和兩隻手。', fig: { la: [-0.15, -0.99, 0], lb: [-0.15, -0.99, 0], ra: [0.15, -0.99, 0], rb: [0.15, -0.99, 0] },
    test: (p, ok) => ok.body && ok.l && ok.r },
  { title: '雙手平舉', text: '兩隻手往旁邊伸直，像一個 T 字。', fig: { la: NX, lb: NX, ra: X, rb: X }, bias: true,
    test: (p, ok) => ok.l && ok.r && p.la[0] < -0.75 && p.ra[0] > 0.75 && p.lb[0] < -0.7 && p.rb[0] > 0.7 && Math.abs(p.la[1]) < 0.45 && Math.abs(p.ra[1]) < 0.45 },
  { title: '雙手往前伸', text: '兩隻手往前伸直，指著鏡頭。', fig: { la: [-0.15, 0, 0.99], lb: [-0.1, 0, 1], ra: [0.15, 0, 0.99], rb: [0.1, 0, 1] },
    test: (p, ok) => ok.l && ok.r && p.la[2] > 0.55 && p.ra[2] > 0.55 && Math.abs(p.la[1]) < 0.6 && Math.abs(p.ra[1]) < 0.6 },
  { title: '只舉右手', text: '把右手舉高，左手放下。', fig: { la: [-0.15, -0.99, 0], lb: [-0.15, -0.99, 0], ra: [0.2, 0.98, 0], rb: [0.15, 0.99, 0] },
    test: (p, ok) => ok.l && ok.r && p.ra[1] > 0.6 && p.la[1] < -0.3 },
];
// 手部特寫的定位：量這位學生的手張開和握緊時，手指彎多少
const avg4 = h => (h.c[1] + h.c[2] + h.c[3] + h.c[4]) / 4;
const HCAL = [
  { title: '張開手', text: '把手舉到鏡頭前，五根手指張開。', gest: DEMO_G[0], key: 'open', test: hs => hs.length && hs.every(h => avg4(h) < 0.35) },
  { title: '握拳', text: '手停在原地，握緊拳頭。', gest: DEMO_G[1], key: 'fist', test: hs => hs.length && hs.every(h => avg4(h) > 0.65) },
];
const HOLD = 900, SKIP_AFTER = 10000;
const C = { kind: 'body', step: -1, since: 0, start: 0, zs: [], raw: {} };
const steps = () => C.kind === 'hand' ? HCAL : CAL;
S.calibrated = false; S.zBias = 0;
// 這台鏡頭看「前後」的偏差：T 字時手臂應該剛好在身體兩側（z = 0），量到多少就扣掉多少
const unbias = p => { if (!S.zBias) return p; const o = { ...p }; for (const k of ['la', 'lb', 'ra', 'rb']) o[k] = [p[k][0], p[k][1], p[k][2] - S.zBias]; return normPose(o); };
function recalibrate() { S.calibrated = false; S.handCal = null; startCalib(); }
// 目前模式還沒定位過就開始定位；定位過就收起來
function startCalib() {
  C.kind = S.mode; C.since = 0; C.start = performance.now(); C.zs = [];
  const need = !ready(S.mode); C.step = need ? 0 : -1; if (need && S.mode === 'body') S.zBias = 0;
  $('calib').hidden = !need; $('recalib').hidden = need; renderCalib(); renderSlots();
  hint(need ? (S.mode === 'hand' ? '先讓機甲認識你的手。' : '先定位，確定機甲的手跟你一樣。') : '按「記住」後有 3 秒可以擺好。');
}
function renderCalib(prog = 0) {
  const st = steps()[C.step]; if (!st) return;
  $('calibTitle').textContent = `定位 ${C.step + 1} / ${steps().length}　${st.title}`; $('calibText').textContent = st.text;
  const col = prog > 0 ? '#5dff8a' : '#52f6ff'; if (st.gest) drawGest($('calibFig'), st.gest, col); else drawFigure($('calibFig'), { ...st.fig, lean: 0, head: 0 }, col);
  $('calibBar').style.width = `${Math.round(prog * 100)}%`;
  $('calibSkip').hidden = performance.now() - C.start < SKIP_AFTER;
}
function nextCalib() {
  const st = steps()[C.step]; if (!st) return;
  if (st.bias && C.zs.length) { const z = C.zs.reduce((a, b) => a + b, 0) / C.zs.length; S.zBias = Math.max(-0.5, Math.min(0.5, z)); }
  if (st.key) C.raw[st.key] = C.zs.length ? [0, 1, 2, 3, 4].map(i => C.zs.reduce((s, r) => s + r[i], 0) / C.zs.length) : null;
  C.step++; C.since = 0; C.start = performance.now(); C.zs = [];
  if (C.step < steps().length) return renderCalib();
  if (C.kind === 'body') S.calibrated = true;
  else { // 量到的和預設值各佔一半，量壞了也不會差太多
    const mix = (k, i) => C.raw[k] ? (C.raw[k][i] + CURL_CAL[k][i]) / 2 : CURL_CAL[k][i]; S.handCal = { open: [0, 1, 2, 3, 4].map(i => mix('open', i)), fist: [0, 1, 2, 3, 4].map(i => mix('fist', i)) };
  }
  C.step = -1; $('calib').hidden = true; $('recalib').hidden = false; renderSlots(); hint('定位完成！按「記住」後有 3 秒可以擺好。');
}
function calibStep(now, good, sample) {
  if (good) { if (!C.since) C.since = now; if (sample) C.zs.push(...sample); } else { C.since = 0; C.zs = []; }
  const prog = C.since ? Math.min(1, (now - C.since) / HOLD) : 0;
  renderCalib(prog); if (prog >= 1) nextCalib();
}
function tickCalib(now, raw, ok) {
  if (C.kind !== 'body' || !CAL[C.step]) return;
  const st = CAL[C.step], p = raw && (st.bias ? raw : unbias(raw));
  calibStep(now, raw && ok && st.test(p, ok), st.bias && raw ? [(raw.la[2] + raw.ra[2] + raw.lb[2] + raw.rb[2]) / 4] : null);
}
function tickHandCalib(now, hands) { // hands：[{ h, raw }]
  if (C.kind !== 'hand' || !HCAL[C.step]) return;
  calibStep(now, HCAL[C.step].test(hands.map(x => x.h)), hands.map(x => x.raw));
}

/* ---------------- 模式：上半身 / 手部特寫，自動切換 ---------------- */
const MODE_NAME = { body: '上半身', hand: '手部特寫' };
let auto = { mode: 'body', since: 0 };
function setMode(m) {
  auto = { mode: m, since: 0 }; if (S.mode === m) return renderMode();
  S.mode = m; S.live = S.liveOk = S.liveG = null; recent.length = recentG.length = 0; S.panel = m; renderMode(); if (S.camReady) startCalib(); else renderSlots();
}
function renderMode() {
  $('modeTag').textContent = MODE_NAME[S.mode];
  for (const k of ['auto', 'body', 'hand']) $('md_' + k).setAttribute('aria-selected', S.modePref === k);
}
for (const k of ['auto', 'body', 'hand']) $('md_' + k).onclick = () => { if (rec) return; S.modePref = k; if (k !== 'auto') setMode(k); else renderMode(); };
renderMode();

const BONES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16]], LEG_BONES = [[11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28]];
const HBONES = [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [5, 9, 10, 11, 12], [9, 13, 14, 15, 16], [13, 17, 18, 19, 20], [0, 17]];
let lastVideoT = -1, lastProbe = 0, bodySeen = false, upside = 0, upHint = false;
function track(now) {
  const follow = S.scr === 'follow' && FOLLOW_.watching();
  if (!hander || !(follow || (S.scr === 'studio' && S.tab === 'teach')) || S.playing || video.readyState < 2 || video.currentTime === lastVideoT) return; // 只在教舞步時辨識，省電腦的力氣
  lastVideoT = video.currentTime; drawFeed(); if (rec && now >= rec.at) rec.frames++;
  const g = overlay.getContext('2d'), W = overlay.width, H = overlay.height; g.drawImage(feed, 0, 0); g.lineCap = g.lineJoin = 'round'; g.lineWidth = W / 110;
  // 兩套辨識不同時全速跑：上半身模式時，手只每 0.4 秒看一次（用來判斷要不要切換）
  let hr = null; if (follow) { /* 跟跳只看身體 */ } else if (S.mode === 'hand' || (S.modePref === 'auto' && now - lastProbe > 400)) { hr = hander.detectForVideo(feed, now); lastProbe = now; }
  if (hr && S.modePref === 'auto' && !rec && !(C.kind === 'body' && C.step > 0 && bodySeen)) { // 倒數和定位做到一半時不切換
    auto = nextMode(auto, now, { size: Math.max(0, ...hr.landmarks.map(l => handSize(l, W, H))), body: S.mode === 'body' && bodySeen });
    if (auto.mode !== S.mode) setMode(auto.mode);
  }
  if (S.mode === 'hand' && !follow) { if (hr) trackHands(now, hr, g, W, H); return; }
  const res = landmarker.detectForVideo(feed, now), lm = res.landmarks && res.landmarks[0], wl = res.worldLandmarks && res.worldLandmarks[0];
  if (!lm) { S.liveOk = null; bodySeen = false; if (follow) FOLLOW_.see(null); else tickCalib(now, null, null); return; }
  const { pose: raw, ok } = fromLandmarks(lm, W / H, S.live || REST, wl); bodySeen = ok.body && (ok.l || ok.r);
  if (follow) FOLLOW_.see(ok.body && (ok.l || ok.r) ? unbias(raw) : null); else tickCalib(now, raw, ok);
  if (!S.legs) { delete raw.lg; ok.legs = false; } if (!follow) $('modeTag').textContent = ok.legs ? '全身' : MODE_NAME[S.mode];
  const pose = unbias(raw);
  S.live = S.live ? smoothPose(S.live, pose, 0.4) : pose; S.liveOk = ok;
  if (rec && rec.len && ok.body && (ok.l || ok.r)) rec.samples.push({ t: now, v: pose });
  recent.push({ pose, ok, t: now }); while (recent.length > 12) recent.shift();
  const okCol = l => l ? '#52f6ffee' : '#ff4d6dcc';
  if (ok.legs) { g.strokeStyle = '#ffb020ee'; for (const [a, b] of LEG_BONES) { g.beginPath(); g.moveTo(lm[a].x * W, lm[a].y * H); g.lineTo(lm[b].x * W, lm[b].y * H); g.stroke(); } }
  for (const [a, b] of BONES) { const A = lm[a], B = lm[b]; if ((A.visibility ?? 1) < 0.5 || (B.visibility ?? 1) < 0.5) continue; g.strokeStyle = a === 11 && b === 12 ? '#ffffffcc' : okCol(a % 2 ? ok.l : ok.r); g.beginPath(); g.moveTo(A.x * W, A.y * H); g.lineTo(B.x * W, B.y * H); g.stroke(); }
}
function trackHands(now, hr, g, W, H) {
  const found = hr.landmarks.map((lm, i) => { const px = toPixels(lm, W, H), side = hr.handednesses[i][0].categoryName === 'Left' ? 'l' : 'r'; return { lm, side, x: lm[0].x, raw: rawCurls(px), px }; });
  // 兩隻手被認成同一邊：用畫面左右來分
  if (found.length === 2 && found[0].side === found[1].side) { const [a, b] = found.sort((p, q) => p.x - q.x); a.side = S.cam.mirror ? 'r' : 'l'; b.side = S.cam.mirror ? 'l' : 'r'; }
  const gest = { l: null, r: null }; found.forEach(f => { f.h = readHand(f.px, f.side, S.cam.mirror, S.handCal || CURL_CAL); gest[f.side] = f.h; });
  if (found.length && found.every(f => f.lm[9].y > f.lm[0].y + 0.04)) { if (!upside) upside = now; else if (now - upside > 1500) { upHint = true; hint('手是倒過來的，按「轉畫面」把它轉正。', true); } } else { upside = 0; if (upHint && found.length) { upHint = false; hint(C.step >= 0 ? '先讓機甲認識你的手。' : '按「記住」後有 3 秒可以擺好。'); } }
  tickHandCalib(now, found);
  S.liveG = found.length ? (S.liveG ? normGest(lerpGest(S.liveG, gest, 0.5)) : gest) : null;
  if (rec && rec.len && found.length) rec.samples.push({ t: now, v: normGest(gest) });
  if (found.length) recentG.push({ g: gest, t: now }); while (recentG.length > 12) recentG.shift();
  for (const f of found) { g.strokeStyle = '#52f6ffee'; for (const c of HBONES) { g.beginPath(); c.forEach((i, n) => g[n ? 'lineTo' : 'moveTo'](f.lm[i].x * W, f.lm[i].y * H)); g.stroke(); } }
}
let rec = null;
document.addEventListener('click', e => {
  const b = e.target.closest('[data-rec]'); if (!b || b.disabled || S.playing || rec) return;
  if (S.mode !== S.panel) setMode(S.panel); // 要記手勢就切到手部特寫，要記舞步就切回上半身
  const len = S.recLen, now = performance.now(); S.peek = null;
  rec = { i: +b.dataset.rec, kind: S.panel, len, at: now + (len ? 4 * bpmMs() + 150 : 3000), samples: [], frames: 0 }; $('count').classList.add('on');
  if (len) { const ctx = audio(), t0 = ctx.currentTime + 0.15; for (let i = 0; i < 4 + len; i++) click(ctx, t0 + i * bpmMs() / 1000, i < 4 ? 1400 : 700); return hint('聽四下預備拍，再開始動。'); } hint(`擺出${KIND[rec.kind].name} ${rec.i + 1}，停住不要動。`);
});
// 取最後 0.4 秒的畫面；電腦比較慢、張數不夠時，放寬到 2 秒內的最後 3 張
const pick = (list, now) => { const a = list.filter(r => now - r.t < 400); return a.length >= 3 ? a : list.filter(r => now - r.t < 2000).slice(-3); };
function click(ctx, t, f) { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = f; g.gain.setValueAtTime(0.25, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.08); o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 0.1); }
function endRec() { $('count').className = ''; $('recBar').style.width = '0'; rec = null; auto = { mode: S.mode, since: 0 }; }
function tickClip(now) {
  const spb = bpmMs(), t = (now - rec.at) / spb;
  if (t < 0) { $('count').textContent = Math.min(4, Math.ceil(-t)); return; }
  $('count').className = 'on rec'; $('count').textContent = '錄影中'; $('recBar').style.width = `${Math.min(100, t / rec.len * 100)}%`;
  if (t < rec.len + 0.25) return;
  const { i, kind, len, at: t0, samples, frames } = rec; endRec();
  const c = makeClip(kind, samples, t0, spb, len);
  if (!c && frames < len * 2.5) return hint('這台電腦現在跑得比較慢，關掉其他視窗再試，或改用「定格」。', true);
  if (!c) return hint(kind === 'hand' ? '中間有一段看不到手，再錄一次。' : '中間有一段看不到你，退後一點再錄一次。', true);
  if (motion(kind, c) < 18) return hint('幾乎沒有動。動作大一點，或是改用「定格」。', true);
  saveSlot(kind, i, c); S.peek = { [kind === 'hand' ? 'gest' : 'pose']: c, from: performance.now(), until: performance.now() + len * spb + 500 }; // 錄完馬上跳一次給學生看
}
function tickRecord(now) {
  if (rec && rec.len) return tickClip(now);
  if (!rec) return;
  const left = rec.at - now;
  if (left > 0) { $('count').textContent = Math.ceil(left / 1000); return; }
  $('count').classList.remove('on'); const { i, kind } = rec; rec = null; auto = { mode: S.mode, since: 0 };
  if (kind === 'hand') {
    const good = pick(recentG, now); if (good.length < 2) return hint('鏡頭要看得到整隻手，再試一次。', true);
    return saveSlot('hand', i, averageGest(good.map(r => r.g)));
  }
  const good = pick(recent.filter(r => r.ok.body && r.ok.l && r.ok.r), now);
  if (good.length < 2) return hint('鏡頭要看得到肩膀和兩隻手，退後一點再試一次。', true);
  setSlot(i, averagePose(good.map(r => r.pose)));
}

/* ---------------- 主迴圈 ---------------- */
const beatLamps = [...document.querySelectorAll('#beatLamp s')];
const clock = new THREE.Clock();
let slowMs = 16, lastFrame = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, clock.getDelta()), time = now / 1000;
  if (S.scr !== 'studio') { if (S.scr === 'follow') { track(now); FOLLOW_.tick(now); } SHOW_.frame(dt, now); tuneQuality(now - lastFrame); lastFrame = now; render(); return; }
  if (ROOM_.on() && (S.tab !== 'teach' || ROOM_.playing())) { ROOM_.frame(dt, time); tuneQuality(now - lastFrame); lastFrame = now; render(); return; }
  track(now); tickRecord(now); animateFigs(now);
  if (!me) return;
  let place = null, target = S.tab === 'teach' && S.live && S.liveOk ? S.live : REST, legs = null, snap = false, pulse = 0, beatNow = 0;
  let tg = RELAX, close = 0;
  if (S.tab === 'teach' && S.camReady && S.mode === 'hand') { target = SHOW; tg = S.liveG || RELAX; close = 1; }
  if (S.peek) { if (now >= S.peek.until) S.peek = null; else if (S.peek.gest) { target = SHOW; tg = sample('hand', S.peek.gest, (now - (S.peek.from || now)) / bpmMs()); close = 1; } else { target = sample('body', S.peek.pose, (now - (S.peek.from || now)) / bpmMs()); tg = RELAX; close = 0; } }
  if (S.playing) {
    const P = S.playing, t = P.clock(), sg = song(), spb = 60 / sg.bpm, sim = P.result.sim;
    place = actorAt(P.acts[0], t); target = place.pose; tg = place.gest; snap = true; close = sim.hmoves.length && !sim.moves.length ? 1 : 0; // 只有手勢的舞，鏡頭拉近看手
    const beatF = t / spb, ph = beatF - Math.floor(beatF), b = Math.floor(beatF); beatNow = beatF; pulse = Math.exp(-ph * 5);
    legs = place.legs; led.say = sayAt(P.dance, beatF * RULES.TPB); setTheme(themeAt(P.dance, beatF * RULES.TPB));
    P.acts.slice(1).forEach((a, i) => { const d = S.crew[i], o = actorAt(a, t); d.visible = o.visible; if (!o.visible) return; Object.assign(d, { x: o.x, z: o.z, yaw: o.yaw, size: o.size }); d.setFx(o.c, o.b, o.g); d.apply(dt, o.pose, o.legs, o.gest); });
    if (isStaged(P.dance)) FORM_.radar([place, ...S.crew.filter((d, i) => i < P.acts.length - 1 && d.mech.root.visible)]);
    const fx = P.dance.fx || []; while (P.fxNext < fx.length && fx[P.fxNext].t <= beatF * RULES.TPB) fireFx(fx[P.fxNext++].k);
    const cells = $('timeline').children; for (let i = 0; i < cells.length; i++) cells[i].classList.toggle('now', i === b);
    const lb = ((b % 4) + 4) % 4; beatLamps.forEach((l, i) => l.classList.toggle('on', i === lb && ph < 0.5));
    if (t > sim.duration + 0.6) endPlay(true);
  }
  const k = snap ? 1 : 1 - Math.exp(-dt * 12);
  S.shown = smoothPose(S.shown, target, k);
  S.shownG = k >= 1 ? tg : lerpGest(S.shownG, tg, k);
  const forming = S.tab === 'form' && !S.playing, wide = forming || (S.playing && isStaged(S.playing.dance)) ? 1 : 0; if (Math.abs(wide - V.wide) > 0.002) { V.wide += (wide - V.wide) * (1 - Math.exp(-dt * 4)); placeCam(); }
  if (S.big) close = 0; if (Math.abs(close - V.close) > 0.002) { V.close += (close - V.close) * (1 - Math.exp(-dt * 5)); placeCam(); }
  if (S.testLegs) legs = footwork(...S.testLegs); // 自動測試用
  // 轉身：換外觀時轉一圈；拖著轉；跳舞時一律面向前方
  let yaw = view.yaw;
  if (S.playing) { view.yaw = 0; yaw = place.yaw; S.spin = 0; me.visible = true; me.setFx(place.c, place.b, place.g); }
  else if (S.spin) { const k = (now - S.spin) / 2600; if (k >= 1) S.spin = 0; else yaw = view.yaw + Math.PI * 2 * (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2); }
  else if (!view.drag && now > view.hold) { view.yaw = view.yaw % (Math.PI * 2); if (view.yaw > Math.PI) view.yaw -= Math.PI * 2; if (view.yaw < -Math.PI) view.yaw += Math.PI * 2; view.yaw *= Math.exp(-dt * 3); yaw = view.yaw; }
  let mx = place ? place.x : 0, mz = place ? place.z : 0; me.size = place ? place.size : 1;
  if (!place && S.back) {
    const B = S.back, far = Math.max(0.3, Math.hypot(B.x, B.z) / (STAGE.WALK * 0.7), Math.abs(B.yaw) / 4), at = s => { const u = Math.max(0, Math.min(1, (s - B.at - 0.5) / far)), k = 1 - u * u * (3 - 2 * u); return { x: B.x * k, z: B.z * k, yaw: B.yaw * k }; }, o = at(time);
    mx = o.x; mz = o.z; yaw += o.yaw; const g = gait(at, time); if (g.w > 0) legs = g.legs; if (time > B.at + far + 1.2 || S.tab === 'teach') S.back = null;
  }
  if (forming) { // 隊形頁：大家走到排好的位置
    S.formOn = true; const L = FORM_.places(time); while (S.crew.length < L.length - 1) S.crew.push(new Dancer(S.compiled && S.compiled.look));
    S.crew.forEach((d, i) => { const o = L[i + 1]; d.visible = !!o; if (!o) return; Object.assign(d, { x: o.x, z: o.z, yaw: 0, size: 1 }); d.setFx(0, 0, 0); d.apply(dt, REST, o.legs, RELAX); }); if (L[0]) { mx = L[0].x; mz = L[0].z; legs = L[0].legs; }
  }
  if (!S.playing || !isStaged(S.playing.dance)) FORM_.radar(null);
  me.x = mx; me.z = mz; focus.x = mx; me.yaw = yaw; me.apply(dt, S.shown, legs, S.shownG);
  tickStage(dt, time, { pulse, beatF: beatNow, playing: !!S.playing }); if (!rec) tuneQuality(now - lastFrame);
  // 電腦比較慢時，錄影中先不畫 3D，把力氣留給辨識，錄到的動作才會順
  slowMs += ((now - lastFrame) - slowMs) * 0.15; lastFrame = now;
  if (!(rec && rec.len && slowMs > 70)) render();
}

(async () => {
  route(); renderSongs(); renderLevel(); renderSlots(); compileNow(); renderTimeline(); renderMsg();
  await loadMech(); S.loaded = true; S.lookKey = '__'; syncLook();
  FORM_.init({ store, onEdit: () => recompile() });
  SHOW_.initShow({ store, go: h => { location.hash = h; }, myEntry: () => store.get('dance.entry.v1', null) });
  FOLLOW_.init({ store, cam: { start: async () => (S.camReady && video.srcObject ? true : startCamera()), error: () => S.camErr, canvas: overlay, mirror: () => S.cam.mirror }, go: h => { location.hash = h; } });
  TUNE_.init({ store, room: ROOM_.on, roomDoc: () => ROOM_.state().L.doc, roomPut: ROOM_.put, quiet: () => { if (ROOM_.on()) ROOM_.stop(); else if (S.playing) endPlay(false); },
    using: () => (ROOM_.on() ? !!(ROOM_.state().L.doc.get('o') || {}).on : S.song === 'mine'), soloChanged: () => { renderSongs(); if (S.song === 'mine') { $('timeline').innerHTML = ''; recompile(); } },
    use: v => { if (ROOM_.on()) return ROOM_.put([['o', { ...ROOM_.state().L.doc.get('o'), on: v }]]); S.song = v ? 'mine' : 'practice'; store.set('dance.song.v1', S.song); renderSongs(); $('timeline').innerHTML = ''; recompile(); } });
  if (store.get('dance.song.v1', '') === 'mine') S.song = 'mine';
  ROOM_.init({ store, S, ED, route, renderSlots, recompile, watchEditor, busy: () => !!rec, hideMe: v => { me.visible = !v && S.scr === 'studio'; }, refreshSong: () => { ED.editor.song = song(); $('timeline').innerHTML = ''; }, compiledRoom: () => { ED.editor.song = song(); },
    seed: k => (k === 'body' ? S.slots.map((p, i) => p || normItem('body', DEMO[i])) : S.gslots.map((g, i) => g || DEMO_G[i])), lamps: i => beatLamps.forEach((l, j) => l.classList.toggle('on', j === i)) });
  $('loading').remove(); route(); renderSet(); resize();
  requestAnimationFrame(frame);
})();

// 給自動測試與接手的人用
window.__dance = { S, ED, DEMO_G, setMode, setPanel, peekG: g => { S.peek = { gest: normItem('hand', g), from: performance.now(), until: Infinity }; }, applyPose: (...a) => applyPose(me.mech, ...a), footwork, SHOW, view, show: SHOW_, follow: FOLLOW_, form: FORM_, room: ROOM_, route, renderSet, THREE, C, CAL, tickCalib, startCalib, get mech() { return me.mech; }, buildMech: l => { S.lookKey = JSON.stringify(l); buildMech(l); }, setSlot, useDemo, play, setTab, compileNow, scoreDance, fireFx, peek: p => { S.peek = { pose: clampPose(p), until: Infinity }; }, get passed() { return passed; } };
