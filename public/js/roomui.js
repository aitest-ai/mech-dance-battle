// 合舞：大廳（開一組、輸入代碼）、流程頁、每台機甲的分頁、整隊演出、版本。規格見 docs/SPEC.md 第 8.3 節。
import { Dancer, V, placeCam, tickStage, fireFx, led, setTheme, focus } from './stage.js';
import { REST } from './pose.js';
import { RELAX } from './hand.js';
import { RULES } from './score.js';
import { footwork } from './feet.js';
import { cast, actorAt, gait, sayAt, themeAt, STAGE } from './stagecraft.js';
import { startSong, audio } from './music.js';
import { FORMS, MINE } from './formation.js';
import * as FORM_ from './formui.js';
import * as TUNE_ from './tuneui.js';
import * as CO from './coedit.js';
import { Link, api } from './roomlink.js';
import { ROOM, KINDS, songOf, scoreTeam, partsOf, spots, newDoc, compileTeam, compileOne, projectAll, flowOf, countOf, formsOf, stepsOf } from './roomdoc.js';

const $ = id => document.getElementById(id), TINT = ['#ff6b8b', '#ffb020', '#4dff9a', '#b48cff'], COUNT_IN = 4;
const ses = { get: k => { try { return sessionStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { v == null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v); } catch { /* 存不了就算了 */ } } };
let sg = null, D = null, L = null, code = '', solo = null, page = 0, seg = 0, team = null, P = null, teamT = 0, toastT = 0, atKey = '', atT = 0, shut = Promise.resolve();
const dancers = [], walk = [];
export const on = () => !!solo, song = () => sg, playing = () => !!P;
export const project = () => projectAll(L.doc), compile = () => compileOne(L.doc, page, song(), { forms: formsOf(L.doc) });
const others = () => (L ? L.members.filter(m => m.id !== L.me) : []), who = id => { const m = L && L.members.find(x => x.id === id); return m ? m.name : '同學'; };
function toast(t, ms = 3200) { const e = $('toast'); e.textContent = t; e.hidden = !t; clearTimeout(toastT); if (t && ms) toastT = setTimeout(() => { e.hidden = true; }, ms); }

/* ---------------- 大廳 ---------------- */
export function openLobby(preset) {
  $('lbName').value = $('lbName').value || D.store.get('dance.nick.v1', ''); if (preset) $('lbCode').value = preset; const last = D.store.get('dance.room.v1', ''); $('lbLast').hidden = !last || last === $('lbCode').value; $('lbLast').textContent = `回到 ${last}`; $('lbMsg').textContent = '';
}
const say = t => { $('lbMsg').textContent = t; };
function nick() { const n = $('lbName').value.trim(); if (!n) { say('先輸入你的名字或暱稱。'); $('lbName').focus(); return null; } D.store.set('dance.nick.v1', n); audio(); return n; }
async function lobby(f) { const n = nick(); if (!n) return; for (const b of $('lobby').querySelectorAll('button')) b.disabled = true; try { await f(n); } catch (e) { console.warn(e); say('連不上，請檢查網路再試一次。'); } for (const b of $('lobby').querySelectorAll('button')) b.disabled = false; }
const create = () => lobby(async n => { say('正在開組。'); const r = await api('/new', { method: 'POST' }); if (!r.ok) return say('現在人太多，等一下再試。'); await join(r.code, n); });
const enter = c => lobby(async n => { const k = String(c).replace(/\D/g, ''); if (k.length !== 6) return say('代碼是 6 個數字。'); say('正在加入。'); if (!(await api('/has/' + k)).ok) return say('找不到這一組，再看一次代碼。'); await join(k, n); });

function join(c, name) {
  return new Promise((done, fail) => {
    if (L) L.close(); code = c; let cid = ses.get('dance.cid'); if (!cid) ses.set('dance.cid', cid = Math.random().toString(36).slice(2, 14)); let pend = null; try { pend = JSON.parse(ses.get('dance.pend.' + c)); } catch { /* 沒有 */ } ses.set('dance.pend.' + c, null);
    const me = L = new Link({ code: c, name, cid, pend, on: {
      doc: async o => { if (o.empty) me.put(newDoc({ moves: D.seed('body'), gests: D.seed('hand'), tune: TUNE_.soloList() })); if (!solo) { await start(); done(); } else { full(); if (o.back) toast(`${who(o.by)}換回了之前的版本。`); } },
      set: keys => changed(keys, true), mem: () => { people(); peers(); }, state: up => { $('roomBar').classList.toggle('off', !up); if (!up && solo) toast('網路斷了，可以繼續編，連上後會自動同步。', 0); else toast(''); },
      play: (at, by) => { if (!solo) return; if (D.busy()) return toast(`${who(by)}開始一起試跳了。`); if (P) stop(); if (by !== me.me) toast(`${who(by)}帶大家一起試跳。`); play(at); }, stop: () => {}, vers: showVers,
      gone: why => { const t = { none: '這一組已經不在了。', full: '這一組已經滿了，最多 10 個人。', moved: '這一組已經在另一個分頁打開了。' }[why]; if (solo) { leave(); location.hash = 'team'; } say(t); done(); },
    } }); setTimeout(() => { if (!solo && L === me && !me.dead) { me.close(); L = null; fail(new Error('timeout')); } }, 12000);
  });
}

/* ---------------- 進組、離開：自己原本的作品先收好 ---------------- */
async function start() {
  await shut; const S = D.S; sg = songOf(L.doc); solo = { slots: S.slots, gslots: S.gslots, project: S.edReady ? JSON.parse(D.ED.projectJSON()) : S.project, tab: S.tab };
  document.body.classList.add('room'); D.ED.editor.room = true; page = seg = 0; D.store.set('dance.room.v1', code); ses.set('dance.in', code); $('rmCode').textContent = code; $('rmCode').setAttribute('aria-label', `代碼 ${code}，看 QR code`);
  FORM_.setRoom({ forms: formsOf(L.doc), n: countOf(L.doc) - 1, save: (k, f) => { put([[`f:${k}`, f]]); } }); if (S.edReady) { D.ED.editor.onChange = null; await D.ED.loadProject(project()); bindEditor(); }
  full(); people(); toast(''); if (!/^#(teach|code|form|flow|tune)$/.test(location.hash)) location.hash = 'flow'; else D.route();
}
export function bindEditor() { CO.bind(L, { at: sendAt, changed: k => changed(k, false), painted: peers }); D.ED.editor.onChange = CO.local; CO.show(page); CO.remoteAll(); peers(); }
export function leave() {
  if (!solo) return; if (P) stop(); if (CO.bound()) { CO.capture(); } L.flush(); const S = D.S, old = solo; solo = null; const l = L; L = null; setTimeout(() => l.close(), 150); CO.unbind(); document.querySelectorAll('.tab .ppl').forEach(e => e.remove()); FORM_.setRoom(null); document.body.classList.remove('room'); D.ED.editor.room = false; ses.set('dance.in', null); toast(''); clearTimeout(teamT);
  dancers.forEach(d => d.dispose()); dancers.length = walk.length = 0; team = null; S.slots = old.slots; S.gslots = old.gslots; S.project = old.project; D.renderSlots();
  shut = (async () => { if (S.edReady) { D.ED.editor.onChange = null; await D.ED.loadProject(S.project); lost = true; } D.watchEditor(); D.recompile(); })(); D.refreshSong();
}
addEventListener('pagehide', () => { if (!solo) return; if (CO.bound()) CO.capture(); const p = L.pending(); L.flush(); if (p && !L.up) ses.set('dance.pend.' + code, JSON.stringify(p)); });

/* ---------------- 資料有變 ---------------- */
export function put(list) { L.put(list); changed(list.map(x => x[0]), false); }
function full() { const S = D.S; sg = songOf(L.doc); TUNE_.refresh(); S.slots = stepsOf(L.doc, 'p'); S.gslots = stepsOf(L.doc, 'g'); D.renderSlots(); FORM_.refresh(formsOf(L.doc), countOf(L.doc) - 1); CO.remoteAll(); fixPage(); drawFlow(); refresh(); }
function changed(keys, far) {
  if (!solo) return; const has = c => keys.some(k => k[0] === c), S = D.S; if (has('o') || has('t')) { sg = songOf(L.doc); TUNE_.refresh(); if (has('o')) D.refreshSong(); if (!has('o') && keys.every(k => k[0] === 't')) return; }
  if (far) { CO.remote(keys); if (has('p') || has('g')) { S.slots = stepsOf(L.doc, 'p'); S.gslots = stepsOf(L.doc, 'g'); D.renderSlots(); } if (has('f') || has('n')) FORM_.refresh(formsOf(L.doc), countOf(L.doc) - 1); }
  if (has('n')) { FORM_.refresh(formsOf(L.doc), countOf(L.doc) - 1); fixPage(); } if (has('n') || has('s') || has('f') || has('w')) drawFlow(); refresh();
}
const refresh = () => { D.recompile(); clearTimeout(teamT); teamT = setTimeout(rebuild, team ? 260 : 0); };
function rebuild() {
  if (!solo) return; if (P) { teamT = setTimeout(rebuild, 600); return; } team = compileTeam(L.doc, song()); D.compiledRoom();
  while (dancers.length > team.n) { dancers.pop().dispose(); walk.pop(); } team.list.forEach((c, i) => { const k = JSON.stringify(c.look || null); if (!dancers[i]) dancers[i] = new Dancer(c.look); else if (dancers[i].lk !== k) { const o = dancers[i], v = o.mech.root.visible; o.setLook(c.look); o.visible = v; } dancers[i].lk = k; }); drawPages(); drawFlow(); drawScore();
}

/* ---------------- 誰在這裡 ---------------- */
function sendAt() { clearTimeout(atT); atT = setTimeout(() => { if (!solo || !L) return; const t = D.S.tab, m = CO.mine(), o = { t: 'at', page: t === 'code' ? 'c' + page : t, sel: t === 'code' ? m.sel : t === 'flow' ? 's' + seg : '', hold: t === 'code' ? m.hold : '' }, k = JSON.stringify(o); if (k !== atKey) { atKey = k; L.send(o); } }, 90); }
const dot = m => { const b = document.createElement('i'); b.className = 'pp'; b.style.setProperty('--c', CO.COLORS[m.color % 10]); b.textContent = [...m.name].pop(); b.title = m.name; return b; };
function people() { atKey = ''; sendAt(); $('rmWho').replaceChildren(...(L ? L.members : []).map(m => { const e = dot(m); if (m.id === L.me) e.classList.add('me'); return e; })); }
function peers() { if (!solo) return; CO.peers(D.S.tab === 'code' ? others().filter(m => m.page === 'c' + page) : []); drawPages(); document.querySelectorAll('.sg').forEach((e, i) => e.querySelector('.ppl').replaceChildren(...others().filter(m => m.page === 'flow' && m.sel === 's' + i).map(dot))); for (const [id, k] of [['tabTeach', 'teach'], ['tabForm', 'form'], ['tabFlow', 'flow'], ['tabTune', 'tune'], ['tabCode', 'c']]) { let e = $(id).querySelector('.ppl'); if (!e) { e = document.createElement('span'); e.className = 'ppl'; $(id).append(e); } e.replaceChildren(...others().filter(m => (k === 'c' ? /^c\d$/.test(m.page) : m.page === k)).map(dot)); } }

/* ---------------- 每台機甲一頁 ---------------- */
const mechName = i => (team && team.list[i] && team.list[i].look && team.list[i].look.name) || `機甲 ${i + 1}`;
function fixPage() { if (page >= countOf(L.doc)) go(0); seg = Math.min(seg, ROOM.SEGS - 1); }
function go(i) { page = i; CO.show(i); drawPages(); sendAt(); setTimeout(peers, 250); D.recompile(); }
let pgKey = '', flKey = '';
function drawPages() { // 內容沒變就不重畫，正要按的按鈕才不會被換掉
  if (!solo) return; const n = countOf(L.doc), key = JSON.stringify([n, page, team && team.list.map((_, i) => mechName(i)), others().map(m => [m.id, m.page, m.name, m.color])]); if (key === pgKey && $('pages').children.length) return; pgKey = key; $('pages').replaceChildren(...Array.from({ length: n }, (_, i) => { const b = document.createElement('button'); b.className = 'pg'; b.style.setProperty('--c', TINT[i]); b.setAttribute('aria-pressed', i === page); const s = document.createElement('b'); s.textContent = `${i + 1}`; const p = document.createElement('span'); p.className = 'ppl'; p.append(...others().filter(m => m.page === 'c' + i).map(dot)); b.append(s, mechName(i), p); b.onclick = () => go(i); return b; }));
  if (n < ROOM.MECHS) { const a = document.createElement('button'); a.className = 'pg add'; a.textContent = '＋'; a.setAttribute('aria-label', '多一台機甲'); a.onclick = () => put([['n', n + 1]]); $('pages').append(a); }
}

/* ---------------- 流程頁 ---------------- */
const pic = (p, c) => `<svg viewBox="-260 -200 520 400" aria-hidden="true"><rect x="-240" y="-180" width="480" height="360"/>${p.map(([x, y], i) => `<circle cx="${x}" cy="${-y}" r="36" fill="${c ? c[i] : i ? '#8a9bb0' : '#e8eef6'}"/>${c ? `<text x="${x}" y="${-y + 16}">${i + 1}</text>` : ''}`).join('')}</svg>`;
function drawFlow() {
  if (!solo || !team) return; const F = flowOf(L.doc), n = countOf(L.doc), forms = formsOf(L.doc), cur = F[seg], key = JSON.stringify([F, n, forms, seg, team.places, L.doc.get('w')]); if (key === flKey && $('segs').children.length) return; flKey = key; if (document.activeElement !== $('flTeam')) $('flTeam').value = L.doc.get('w') || ''; $('flNum').textContent = n; $('flLess').disabled = n <= 1; $('flMore').disabled = n >= ROOM.MECHS;
  $('segs').innerHTML = F.map((s, i) => `<button class="sg" data-s="${i}" aria-pressed="${i === seg}"><b>第 ${i + 1} 段</b><small>${i * 8 + 1}～${i * 8 + 8} 拍</small>${pic(team.places[i] || [], TINT)}<span>${KINDS[s.k]}</span><span class="ppl"></span></button>`).join('');
  $('flName').textContent = `第 ${seg + 1} 段`; $('flMidT').textContent = { all: '站中間的機甲', turn: '誰先跳', solo: '誰的個人秀' }[cur.k]; $('flKind').innerHTML = Object.entries(KINDS).map(([k, t]) => `<button class="chip" data-k="${k}" aria-pressed="${k === cur.k}">${t}</button>`).join(''); $('flMid').innerHTML = Array.from({ length: n }, (_, i) => `<button data-c="${i}" aria-pressed="${i === Math.min(n - 1, cur.c)}" style="--c:${TINT[i]}">${i + 1}</button>`).join('');
  $('flForms').innerHTML = [...FORMS, ...MINE.filter((_, i) => forms[i])].map(f => `<button class="fcard" data-f="${f}" aria-pressed="${f === cur.f}">${pic(spots(f, n, forms))}<b>${f}</b></button>`).join('');
  document.querySelectorAll('.sg').forEach((e, i) => e.querySelector('.ppl').replaceChildren(...others().filter(m => m.page === 'flow' && m.sel === 's' + i).map(dot)));
}

/* ---------------- 分數和提示：編的時候就一直看得到 ---------------- */
function drawScore() {
  const R = scoreTeam(team, flowOf(L.doc), song().bpm), box = $('tres'), row = (n, v, m, c = '') => `<div class="sc ${c}"><span>${n}</span><b>${v}<small> / ${m}</small></b></div>`;
  box.innerHTML = row('合舞分數', R.total, 60, 'total') + `<div class="two2">${row('個人表現', R.own, 45)}${row('默契', R.sync, 15)}</div>`; for (const t of R.tips.slice(0, 3)) { const b = document.createElement('button'); b.className = 'fix'; b.style.setProperty('--c', TINT[t.i]); b.textContent = t.text; b.onclick = () => { go(t.i); location.hash = 'code'; }; box.append(b); }
}
// 時間軸：不是這台要跳的拍子畫暗一點
export function shade() { const cells = $('timeline').children, on = new Set(partsOf(flowOf(L.doc), countOf(L.doc), page).flatMap(([, a, z]) => Array.from({ length: z - a }, (_, i) => a + i))); for (let i = 0; i < cells.length; i++) cells[i].classList.toggle('rest', !on.has(i)); }

/* ---------------- 演出 ---------------- */
function play(at) {
  if (!solo) return; if (P) stop(); clearTimeout(teamT); if (CO.bound()) CO.capture(); clearTimeout(teamT); rebuild(); TUNE_.close(); const c = team, m = startSong(song(), COUNT_IN, 0.75, c.snd, at ? Math.max(0.05, (at - Date.now()) / 1000) : 0.15);
  P = { song: song(), acts: c.acts.map(d => cast(d)[0]), fx: c.fx, k: 0, say: c.say, bg: c.bg, clock: m.clock, stop: m.stop }; $('play').disabled = $('playAll').disabled = true; $('stop').disabled = false; D.hideMe(true);
}
export function stop(done) {
  if (!P) return; P.stop(done); P = null; led.say = ''; setTheme('經典'); $('play').disabled = $('playAll').disabled = false; $('stop').disabled = true; [...$('timeline').children].forEach(c => c.classList.remove('now')); D.lamps(-1);
  dancers.forEach((d, i) => { d.size = 1; d.setFx(0, 0, 0); walk[i] = { a: [d.x, d.z], b: [d.x, d.z], t: 0, d: 1 }; }); if (D.S.tab === 'teach') D.hideMe(false);
}
export const playHere = () => play(0);
let lost = false; export const centerOnce = () => { if (lost) { lost = false; CO.center(); } }; // 離開合舞後第一次打開編輯器：把積木捲回看得到的地方
export const hide = () => { dancers.forEach(d => { d.visible = false; }); };
const spot = (w, s) => { const u = Math.max(0, Math.min(1, (s - w.t) / w.d)), k = u * u * (3 - 2 * u); return { x: w.a[0] + (w.b[0] - w.a[0]) * k, z: w.a[1] + (w.b[1] - w.a[1]) * k, yaw: 0 }; };
export function frame(dt, time) {
  const wide = dancers.length > 1 ? 1 : 0; if (Math.abs(wide - V.wide) > 0.002) { V.wide += (wide - V.wide) * (1 - Math.exp(-dt * 4)); placeCam(); } if (V.close > 0.002) { V.close *= Math.exp(-dt * 5); placeCam(); }
  let beatF = 0, pulse = 0; focus.x = 0;
  if (P) {
    const t = P.clock(), sg = P.song, spb = 60 / sg.bpm; beatF = t / spb; const b = Math.floor(beatF), ph = beatF - b, tick = beatF * RULES.TPB, sp = [];
    pulse = Math.exp(-ph * 5); P.acts.forEach((a, i) => { const d = dancers[i], o = actorAt(a, t); if (!d) return; d.visible = o.visible; Object.assign(d, { x: o.x, z: o.z, yaw: o.yaw, size: o.size }); d.setFx(o.c, o.b, o.g); d.apply(dt, o.pose, o.legs, o.gest); sp.push(o); });
    const c = Math.min(sp.length - 1, flowOf(L.doc)[Math.max(0, Math.min(ROOM.SEGS - 1, Math.floor(beatF / 8)))].c); FORM_.radar(sp.length > 1 ? [sp[c], ...sp.filter((_, i) => i !== c)] : null);
    led.say = sayAt({ say: P.say }, tick); setTheme(themeAt({ bg: P.bg }, tick)); while (P.k < P.fx.length && P.fx[P.k].t <= tick) fireFx(P.fx[P.k++].k);
    const cells = $('timeline').children; for (let i = 0; i < cells.length; i++) cells[i].classList.toggle('now', i === b); D.lamps(ph < 0.5 ? ((b % 4) + 4) % 4 : -1);
    if (beatF > sg.beats + 1) stop(true);
  } else if (team) {
    FORM_.radar(null); const form = D.S.tab === 'form' ? FORM_.places(time) : null, to = team.places[seg] || [];
    dancers.forEach((d, i) => {
      let o = form && form[i], legs = o && o.legs; if (!o) { const b = [to[i][0] * STAGE.UNIT, -to[i][1] * STAGE.UNIT]; let w = walk[i]; if (!w) w = walk[i] = { a: b, b, t: 0, d: 1 }; else if (Math.hypot(w.b[0] - b[0], w.b[1] - b[1]) > 1e-4) { const p = spot(w, time); w = walk[i] = { a: [p.x, p.z], b, t: time, d: Math.max(0.9, Math.hypot(p.x - b[0], p.z - b[1]) / STAGE.WALK) }; } const f = s => spot(w, s), g = gait(f, time); o = f(time); legs = g.w > 0.3 ? g.legs : footwork('still', 0); } else walk[i] = { a: [o.x, o.z], b: [o.x, o.z], t: 0, d: 1 };
      d.visible = true; Object.assign(d, { x: o.x, z: o.z, yaw: 0, size: 1 }); d.setFx(0, 0, 0); d.apply(dt, REST, legs, RELAX);
    });
  }
  tickStage(dt, time, { pulse, beatF, playing: !!P });
}
export function tab(t) { sendAt(); if (t === 'code') setTimeout(peers, 400); else CO.peers([]); if (t === 'teach' && !P) hide(); drawFlow(); }

/* ---------------- 版本、邀請 ---------------- */
function showVers(list) {
  const box = $('vrList'); if (!list.length) { box.textContent = '還沒有舊版本。編一陣子後，系統會自動留版本。'; return; }
  box.replaceChildren(...list.map(v => { const r = document.createElement('div'), d = new Date(v.t), same = d.toDateString() === new Date().toDateString(), b = document.createElement('b'), s = document.createElement('span'), g = document.createElement('button'); r.className = 'vr'; b.textContent = `${same ? '' : `${d.getMonth() + 1}/${d.getDate()} `}${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; s.textContent = v.who || ''; g.className = 'btn ghost'; g.textContent = '換回這一版'; g.onclick = () => { CO.capture(); L.flush(); L.send({ t: 'back', v: v.id }); $('verDlg').close(); }; r.append(b, s, g); return r; }));
}
async function invite() {
  const url = `${location.origin}/#team=${code}`; $('ivCode').textContent = code; $('ivQr').replaceChildren(); $('invDlg').showModal();
  try { const { default: qr } = await import('https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/+esm'), q = qr(0, 'M'); q.addData(url); q.make(); const n = q.getModuleCount(); let s = ''; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) s += `M${x} ${y}h1v1h-1z`; $('ivQr').innerHTML = `<svg viewBox="-3 -3 ${n + 6} ${n + 6}" role="img" aria-label="加入這一組的 QR code"><rect x="-3" y="-3" width="${n + 6}" height="${n + 6}" fill="#fff"/><path d="${s}" fill="#07090d"/></svg>`; } catch { /* 沒有 QR code 還是可以輸入代碼 */ }
}

export function init(o) {
  D = o; $('lbNew').onclick = create; $('lbForm').onsubmit = e => { e.preventDefault(); enter($('lbCode').value); }; $('lbLast').onclick = () => enter(D.store.get('dance.room.v1', ''));
  $('playAll').onclick = () => { if (!L.up) return play(0); if (CO.bound()) CO.capture(); L.flush(); L.send({ t: 'play' }); }; $('rmCode').onclick = invite; $('ivOk').onclick = () => $('invDlg').close();
  $('rmVer').onclick = () => { if (!L.up) return toast('現在沒有網路，等連上再試。'); if (CO.bound()) CO.capture(); L.flush(); $('vrList').textContent = ''; $('verDlg').showModal(); L.send({ t: 'vers' }); }; $('vrMark').onclick = () => L.send({ t: 'mark' }); $('vrOk').onclick = () => $('verDlg').close(); $('rmOut').onclick = () => { leave(); location.hash = 'team'; };
  $('segs').onclick = e => { const b = e.target.closest('[data-s]'); if (!b) return; seg = +b.dataset.s; drawFlow(); sendAt(); };
  const edit = p => { const c = flowOf(L.doc)[seg]; put([[`s:${seg}`, { ...c, ...p }]]); }; $('flMid').onclick = e => { const b = e.target.closest('[data-c]'); if (b) edit({ c: +b.dataset.c }); }; $('flKind').onclick = e => { const b = e.target.closest('[data-k]'); if (b) edit({ k: b.dataset.k }); }; $('flForms').onclick = e => { const b = e.target.closest('[data-f]'); if (b) edit({ f: b.dataset.f }); };
  $('flTeam').onchange = e => { const v = e.target.value.trim(); put([['w', v || null]]); }; $('flLess').onclick = () => put([['n', Math.max(1, countOf(L.doc) - 1)]]); $('flMore').onclick = () => put([['n', Math.min(ROOM.MECHS, countOf(L.doc) + 1)]]);
  const back = ses.get('dance.in'); if (back && /^#(teach|code|form|flow|tune)$/.test(location.hash)) join(back, D.store.get('dance.nick.v1', '') || '同學').catch(() => { ses.set('dance.in', null); location.hash = 'team'; });
}
export const state = () => ({ L, page, seg, team, P, code, dancers, CO });
