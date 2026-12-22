// 跟跳挑戰的畫面：選一支舞 → 站在鏡頭前跟著機甲跳 → 看學得多像。計分在 follow.js，舞台在 show.js，鏡頭由 dance.js 給。
import { setCast, playQueue, clearStage, setPanel, pic, faces, esc, hush, T, C } from './show.js';
import { crowd, led, fireFx } from './stage.js';
import { FOLLOW, LEVEL_NAME, follows, level, Judge } from './follow.js';
import { drawFigure } from './figure.js';
import { audio, cheer } from './music.js';

const $ = id => document.getElementById(id);
const SAY = { great: '很準', ok: '不錯', miss: '沒跟上' }, COL = { great: '#5dff8a', ok: '#52f6ff', miss: '#8a9bb0' };
let store, cam, go, best = {}, speed = 'slow', cur = null, F = null;
// F：正在玩的這一局 { e, f, judge, figs, pose, seen, sayAt }

export const watching = () => !!F;
export const see = pose => { if (F) { F.pose = pose; F.seen = performance.now(); } };
export function init(o) { ({ store, cam, go } = o); best = store.get('dance.follow.v1', {}) || {}; speed = store.get('dance.fspeed.v1', 'slow') === 'normal' ? 'normal' : 'slow'; }
const stars = n => `<span class="stars" role="img" aria-label="${n} 顆星">${[0, 1, 2].map(i => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</span>`;
const starOf = s => (s >= 85 ? 3 : s >= 60 ? 2 : s >= 30 ? 1 : 0);
const key = e => `${e.mech}|${e.title}|${speed}`;

export function open() {
  document.body.dataset.scr = 'follow'; crowd.visible = true; clearStage(); F = null; $('fPlay').hidden = true; $('fEnd').hidden = true;
  const list = C.entries.map(e => ({ e, lv: level(e.dance) })).sort((a, b) => (b.e.id === 'me') - (a.e.id === 'me') || a.lv - b.lv); cur = cur && C.by[cur.id] ? C.by[cur.id] : list[0].e;
  const show = () => { setCast([{ e: cur, x: 0 }]); T.shotName = 'front'; T.loop = { who: [0], beats: 32, at: performance.now() / 1000 }; T.lock = 'front'; T.flat = true; T.quietFx = true; };
  const draw = () => {
    setPanel(true); $('fPanel').hidden = false;
    $('fPanel').innerHTML = `<h2>跟跳挑戰</h2><p>站在鏡頭前，跟著機甲一起跳。退後一點，讓鏡頭看得到你的兩隻手。</p>
    <div class="seg" role="group" aria-label="速度"><button data-sp="slow" aria-pressed="${speed === 'slow'}">慢速</button><button data-sp="normal" aria-pressed="${speed === 'normal'}">原速</button></div>
    <ol class="rows">${list.map(({ e, lv }) => `<li><button class="row${e.id === 'me' ? ' me' : ''}" data-id="${e.id}" aria-current="${e.id === cur.id}">${pic(e)}<span><b>${esc(e.title)}</b><small>${LEVEL_NAME[lv]}</small></span>${best[key(e)] != null ? stars(starOf(best[key(e)])) : ''}</button></li>`).join('')}</ol>
    <div class="foot"><button class="btn hot" id="fGo">開始跟跳</button><p class="msg" id="fMsg" role="status"></p></div>`; faces();
    $('fPanel').onclick = ev => { const r = ev.target.closest('[data-id]'), s = ev.target.closest('[data-sp]'); if (r) { cur = C.by[r.dataset.id]; const y = $('fPanel').scrollTop; draw(); $('fPanel').scrollTop = y; show(); } if (s) { speed = s.dataset.sp; store.set('dance.fspeed.v1', speed); draw(); } };
    $('fGo').onclick = begin;
  };
  draw(); show();
}
export function close() { F = null; $('fPlay').hidden = true; $('fEnd').hidden = true; $('fPanel').hidden = true; T.lock = null; hush(); }

async function begin() {
  const b = $('fGo'); if (b) { b.disabled = true; $('fMsg').textContent = '正在準備鏡頭。第一次會久一點。'; } audio();
  const ok = await cam.start(); if (document.body.dataset.scr !== 'follow') return;
  if (!ok) { if (b) b.disabled = false; $('fMsg').textContent = cam.error(); return; }
  const f = follows(cur.dance, FOLLOW.SPEEDS[speed]);
  $('fPanel').hidden = true; $('fEnd').hidden = true; $('fPlay').hidden = false; setPanel(false); $('fCam').classList.toggle('mirror', cam.mirror()); $('fSay').textContent = ''; $('fPts').textContent = '0'; $('fCombo').textContent = '';
  F = { e: cur, f, judge: new Judge(f.items), pose: null, seen: 0, sayAt: 0, begun: false, figs: f.items.map(it => { const c = document.createElement('canvas'); c.width = c.height = 170; drawFigure(c, it.pose, '#52f6ff'); return c; }) };
  const me = F; me.wait = performance.now(); T.loop = null; T.quietFx = false; T.shotName = 'front'; setCast([{ e: cur, x: 0 }]); led.text = [];
  $('fStop').onclick = () => { close(); open(); };
}
function start() { // 看得到人才開始倒數
  F.begun = true; const f = F.f, me = F; setCast([{ e: { ...F.e, dance: f.dance, result: f.result }, x: 0 }]); T.lock = 'front'; T.flat = true; // 跟跳時機甲留在原地，學生才好跟
  playQueue([{ who: [0], beats: 32, bpm: FOLLOW.SPEEDS[speed] }], () => { if (F === me) finish(); });
}
// 每一幀：判定、滑過來的小人、鏡頭小窗
export function tick(now) {
  if (!F) return; const cv = $('fCam'), src = cam.canvas; if (src.width) { if (cv.width !== src.width || cv.height !== src.height) { cv.width = src.width; cv.height = src.height; } cv.getContext('2d').drawImage(src, 0, 0); }
  const on = F.pose && now - F.seen < 700; cv.classList.toggle('off', !on);
  if (!F.begun) { $('fSay').textContent = on ? '' : '讓鏡頭看到你'; $('fSay').style.color = '#fff'; if (on) { F.okAt ||= now; if (now - F.okAt > 800) start(); } else F.okAt = 0; return; }
  if (!T.song || !T.seg) return; const sec = T.song.clock(), J = F.judge, m = J.tick(sec, on ? F.pose : null);
  if (m) { $('fSay').textContent = SAY[m]; $('fSay').style.color = COL[m]; F.sayAt = now; $('fPts').textContent = J.score; $('fCombo').textContent = J.combo >= 3 ? `連續 ${J.combo}` : ''; if (J.combo && J.combo % 8 === 0) { fireFx('confetti'); cheer(false); } crowd.paint(m === 'miss' ? null : COL[m]); }
  else if (now - F.sayAt > 700 && sec > 0) $('fSay').textContent = '';
  const ln = $('fLane'), W = ln.clientWidth, H = ln.clientHeight, r = Math.min(2, devicePixelRatio || 1); if (ln.width !== Math.round(W * r)) { ln.width = Math.round(W * r); ln.height = Math.round(H * r); }
  const g = ln.getContext('2d'); g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, W, H); const x0 = W * 0.2, per = Math.max(H * 0.78, W * 0.11), bf = sec / F.f.spb;
  g.strokeStyle = '#fff'; g.lineWidth = 3; g.strokeRect(x0 - H * 0.46, H * 0.04, H * 0.92, H * 0.92);
  F.f.items.forEach((it, i) => { const x = x0 + (it.beat - bf) * per; if (x > W + H || x < x0 - per * 1.2) return; const mk = J.marks[i]; g.globalAlpha = x < x0 - 6 ? Math.max(0, 1 - (x0 - x) / per) : 1; const s = H * 0.86; g.drawImage(F.figs[i], x - s / 2, H / 2 - s / 2, s, s); if (mk) { g.fillStyle = COL[mk]; g.fillRect(x - s * 0.3, H - 8, s * 0.6, 5); } g.globalAlpha = 1; });
}
function finish() {
  const J = F.judge, e = F.e, n = k => J.marks.filter(m => m === k).length, k = key(e), old = best[k], rec = old == null || J.score > old; F = null; if (rec) { best[k] = J.score; store.set('dance.follow.v1', best); }
  $('fPlay').hidden = true; T.cast.forEach(c => { c.mood = 'win'; }); T.shotName = 'front'; T.lock = null; setPanel(true); cheer(J.stars >= 2); if (J.stars >= 2) { fireFx('confetti'); fireFx('firework'); }
  const box = $('fEnd'); box.hidden = false; box.innerHTML = `<h2>${J.stars === 3 ? '幾乎一模一樣' : J.stars === 2 ? '跳得很像' : J.stars === 1 ? '抓到感覺了' : '再跟一次看看'}</h2>${stars(J.stars)}<div class="num"><b>${J.score}</b> 分</div><p>很準 ${n('great')} 次，不錯 ${n('ok')} 次，沒跟上 ${n('miss')} 次。最長連續 ${J.maxCombo} 次。${rec && old != null ? '這是你的新紀錄。' : ''}</p><div class="two"><button class="btn ghost" id="fBack">換一支舞</button><button class="btn hot" id="fAgain">再跳一次</button></div>`;
  $('fBack').onclick = () => { close(); open(); }; $('fAgain').onclick = begin;
}
export const _test = { get F() { return F; } };
