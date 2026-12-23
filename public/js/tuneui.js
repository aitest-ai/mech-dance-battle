// 「音樂」頁：點格子做鼓和旋律、選和弦、把段落排成一首歌。邊播邊改馬上聽得到。規格見 docs/SPEC.md 第 6.4 節。
import { TUNE, DRUMS, NOTES, VOICES, CHORDS, BACKS, presetList, cleanTune, tuneSong } from './tune.js';
import { loopTune, tapTune } from './music.js';
import { setMine } from './songs.js';

const $ = id => document.getElementById(id), AZ = 'ABCD', TONE = ['#ff6b8b', '#ffb020', '#52f6ff', '#c35cff'];
let D = null, solo = null, pat = 0, loop = null, whole = false, preset = 0, before = null, paint = null, saveT = 0;
const doc = () => (D.room() ? D.roomDoc() : solo), opt = () => doc().get('o') || cleanTune('o', {}), cell = r => doc().get(`t:${pat}:${r}`) || 0, chord = () => doc().get(`t:${pat}:12`) || { a: '沒有', b: '沒有', s: 0 };
const segsN = () => (D.room() ? 8 : opt().n), cur = () => tuneSong(doc(), D.room());

// 改了什麼：合舞就送出去給大家，自己練習就存在這台電腦
function put(list) {
  if (D.room()) return D.roomPut(list); for (const [k, v] of list) solo.set(k, v); setMine(tuneSong(solo)); clearTimeout(saveT); saveT = setTimeout(() => D.store.set('dance.tune.v1', [...solo]), 300);
  draw(); if (list.some(x => x[0] === 'o')) D.soloChanged();
}
const setO = p => put([['o', { ...opt(), ...p }]]);

function stop() { if (!loop) return; loop.stop(); loop = null; draw(); document.querySelectorAll('#tnGrid .on2').forEach(e => e.classList.remove('on2')); }
function start(all) { const same = loop && whole === all; stop(); if (same) return; whole = all; D.quiet(); loop = loopTune(cur, () => (whole ? [0, segsN() * 16, null] : [0, 16, pat])); draw(); head(); }
function head() { if (!loop) return; const s = loop.step(), k = s < 0 ? -1 : s % 16, sg = Math.floor(s / 16), show = !whole || opt().ord[sg] === pat; document.querySelectorAll('#tnGrid [data-k]').forEach(e => e.classList.toggle('on2', show && +e.dataset.k === k)); document.querySelectorAll('#tnOrd button').forEach((e, i) => e.classList.toggle('on2', whole && i === sg)); requestAnimationFrame(head); }

function grid() {
  const names = [...NOTES, ...DRUMS], rows = [4, 5, 6, 7, 8, 9, 10, 11, 0, 1, 2, 3]; // 旋律在上面、鼓在下面
  $('tnGrid').innerHTML = rows.map((r, y) => `<span class="rn${r === 0 ? ' d0' : ''}">${names[y]}</span>` + Array.from({ length: 16 }, (_, k) => `<button class="gc${k % 2 ? '' : ' bt'}${k % 8 === 0 ? ' br' : ''}" data-r="${r}" data-k="${k}" style="--c:${r < 4 ? TONE[r] : '#5dff8a'}" aria-label="${names[y]}，第 ${k / 2 + 1} 拍"></button>`).join('')).join('') + '<span class="rn"></span>' + Array.from({ length: 16 }, (_, k) => `<i class="gn">${k % 2 ? '' : k / 2 + 1}</i>`).join('');
}
const chips = (id, list, on, f) => { $(id).replaceChildren(...list.map((t, i) => { const b = document.createElement('button'); b.className = 'chip'; b.textContent = t; b.setAttribute('aria-pressed', on(t, i)); b.onclick = () => f(t, i); return b; })); };
export function draw() {
  if (!D || $('tune').hidden) return; const o = opt(), c = chord(), n = segsN();
  document.querySelectorAll('#tnGrid .gc').forEach(e => e.setAttribute('aria-pressed', !!((cell(+e.dataset.r) >> +e.dataset.k) & 1)));
  chips('tnPat', [...AZ].map(x => `段落 ${x}`), (_, i) => i === pat, (_, i) => { pat = i; draw(); }); chips('tnA', Object.keys(CHORDS), t => t === c.a, t => put([[`t:${pat}:12`, { ...c, a: t }]])); chips('tnB', Object.keys(CHORDS), t => t === c.b, t => put([[`t:${pat}:12`, { ...c, b: t }]])); chips('tnS', BACKS, (_, i) => i === c.s, (_, i) => put([[`t:${pat}:12`, { ...c, s: i }]]));
  chips('tnV', VOICES, (_, i) => i === o.i, (_, i) => { setO({ i }); tapTune(cur(), 6); }); $('tnBpm').textContent = o.bpm; $('tnSlow').disabled = o.bpm <= TUNE.BPM[0]; $('tnFast').disabled = o.bpm >= TUNE.BPM[1];
  $('tnOrd').replaceChildren(...Array.from({ length: n }, (_, i) => { const b = document.createElement('button'), v = o.ord[i]; b.innerHTML = `<small>${i * 8 + 1}～${i * 8 + 8} 拍</small><b>${v < 0 ? '安靜' : AZ[v]}</b>`; b.dataset.v = v; b.style.setProperty('--c', v < 0 ? '#7f93ab' : TONE[v]); b.onclick = () => { const ord = o.ord.slice(); ord[i] = v >= 3 ? -1 : v + 1; setO({ ord }); }; return b; }));
  $('tnLen').hidden = D.room(); chips('tnLen', ['16 拍', '32 拍', '64 拍'], (_, i) => [2, 4, 8][i] === o.n, (_, i) => setO({ n: [2, 4, 8][i] }));
  $('tnOne').textContent = loop && !whole ? '停止' : `聽段落 ${AZ[pat]}`; $('tnAll').textContent = loop && whole ? '停止' : '聽整首'; const use = D.using(); $('tnUse').textContent = use ? '換回原本的歌' : '用這首歌跳舞'; $('tnUse').className = `btn ${use ? 'ghost' : 'hot'}`; $('tnBack').hidden = !before;
}
export function open() { if (!$('tnGrid').children.length) grid(); draw(); }
export function close() { stop(); before = null; }
export const refresh = () => { if (!$('tune').hidden) draw(); };
export const soloList = () => [...solo];

export function init(o) {
  D = o; solo = new Map(); const old = D.store.get('dance.tune.v1', null); for (const [k, v] of presetList(0)) solo.set(k, v); if (Array.isArray(old)) for (const e of old) { if (!Array.isArray(e) || !/^(o|t:[0-3]:(\d|1[0-2]))$/.test(e[0])) continue; const c = cleanTune(e[0], e[1]); if (c !== null) solo.set(e[0], c); } setMine(tuneSong(solo));
  const at = e => { const b = document.elementFromPoint(e.clientX, e.clientY); return b && b.classList.contains('gc') ? b : null; }, set = b => { const r = +b.dataset.r, k = +b.dataset.k, v = cell(r), w = paint.v ? v | (1 << k) : v & ~(1 << k); if (w === v) return; if (paint.v && !loop) tapTune(cur(), r); put([[`t:${pat}:${r}`, w]]); };
  const G = $('tnGrid'); G.onpointerdown = e => { const b = at(e); if (!b) return; e.preventDefault(); paint = { v: !((cell(+b.dataset.r) >> +b.dataset.k) & 1) }; try { G.setPointerCapture(e.pointerId); } catch { /* 沒關係 */ } set(b); }; G.onpointermove = e => { if (!paint) return; const b = at(e); if (b) set(b); }; G.onpointerup = G.onpointercancel = () => { paint = null; };
  G.onkeydown = e => { const b = e.target.closest('.gc'); if (b && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); paint = { v: b.getAttribute('aria-pressed') !== 'true' }; set(b); paint = null; } };
  $('tnOne').onclick = () => start(false); $('tnAll').onclick = () => start(true); $('tnSlow').onclick = () => setO({ bpm: opt().bpm - 5 }); $('tnFast').onclick = () => setO({ bpm: opt().bpm + 5 }); $('tnUse').onclick = () => { D.use(!D.using()); draw(); };
  $('tnClr').onclick = () => { before ||= [...doc()].filter(x => /^[ot]/.test(x[0])); put(Array.from({ length: 12 }, (_, r) => [`t:${pat}:${r}`, 0])); };
  $('tnEx').onclick = () => { before ||= [...doc()].filter(x => /^[ot]/.test(x[0])); preset++; const on = opt().on, n = opt().n; put(presetList(preset).map(([k, v]) => (k === 'o' ? [k, { ...v, on, n }] : [k, v]))); }; $('tnBack').onclick = () => { const b = before; before = null; put(b); };
}
