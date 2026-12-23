// 自己做的歌：資料格式、檢查、範例曲（純函式）和一格一格的發聲。規格見 docs/SPEC.md 第 6.4 節。
// 一首歌最多 8 段，每段 8 拍、16 格（一格半拍），從 A～D 四個段落裡挑。資料是「鍵 → 值」的表，合舞時直接共編：
//   o　　　　　　 { on 拿來跳舞, bpm, ord:[每段用哪個段落，-1 是安靜], i 旋律的聲音, n 幾段 }
//   t:<段落>:<列>　0～3 鼓、4～11 旋律（高到低）＝16 格的位元；12 ＝ 和弦 { a 前四拍, b 後四拍, s 伴奏方式 }
export const TUNE = Object.freeze({ PATS: 4, STEPS: 16, SEG: 8, BPM: [80, 140] });
export const DRUMS = ['大鼓', '小鼓', '銅鈸', '拍手'], NOTES = ['Mi', 'Re', 'Do', 'La', 'Sol', 'Mi', 'Re', 'Do'], VOICES = ['電子', '鋼琴', '鈴鐺', '長笛'];
export const CHORDS = { 開朗: [0, 4, 7], 溫柔: [-3, 0, 4], 期待: [-7, -3, 0], 有力: [-5, -1, 2], 沒有: null }, BACKS = ['長音', '跳動', '分散'];
const PITCH = [16, 14, 12, 9, 7, 4, 2, 0], hz = n => 261.63 * 2 ** (n / 12), int = (v, a, z) => Math.max(a, Math.min(z, Math.round(+v) || 0));

export function cleanTune(k, v) {
  if (k === 'o') return v && typeof v === 'object' ? { on: !!v.on, bpm: int(v.bpm, ...TUNE.BPM), ord: Array.from({ length: 8 }, (_, i) => int((v.ord || [])[i] ?? 0, -1, 3)), i: int(v.i, 0, VOICES.length - 1), n: [2, 4, 8].includes(v.n) ? v.n : 4 } : null;
  if (k.endsWith(':12')) return v && typeof v === 'object' && v.a in CHORDS && v.b in CHORDS ? { a: v.a, b: v.b, s: int(v.s, 0, 2) } : null;
  return Number.isInteger(v) ? v & 65535 : null;
}
// 表 → 可以播放的歌。room：合舞固定 8 段（64 拍）
export function tuneSong(doc, room = false) {
  const o = doc.get('o') || PRESETS[0].o, n = room ? 8 : o.n, pat = Array.from({ length: TUNE.PATS }, (_, p) => ({ r: Array.from({ length: 12 }, (_, r) => doc.get(`t:${p}:${r}`) || 0), c: doc.get(`t:${p}:12`) || { a: '沒有', b: '沒有', s: 0 } }));
  return { id: 'mine', name: room ? '我們的歌' : '自己做的歌', bpm: o.bpm, beats: n * TUNE.SEG, style: 'tune', free: true, ord: o.ord.slice(0, n), inst: o.i, pat };
}

/* ---------------- 範例曲：打開就有聲音，照著改 ---------------- */
const bits = s => [...s.replace(/ /g, '')].reduce((m, c, i) => (c === '.' ? m : m | (1 << i)), 0);
const P = (k, s, h, c, mel, a, b, st) => { const r = [k, s, h, c].map(bits).concat(Array(8).fill(0)); mel.trim().split(/\s+/).forEach((x, i) => { if (x !== '.') r[4 + +x] |= 1 << i; }); return { r, c: { a, b, s: st } }; };
export const PRESETS = [
  { o: { on: false, bpm: 100, ord: [0, 1, 0, 1, 2, 1, 0, 3], i: 0, n: 4 }, p: [
    P('x...x...x...x...', '..x...x...x...x.', 'xxxxxxxxxxxxxxxx', '................', '. . . . . . . . . . . . . . . .', '溫柔', '期待', 1),
    P('x..xx...x..xx...', '..x...x...x...x.', 'xxxxxxxxxxxxxxxx', '..x...x...x...x.', '2 . 3 4 . 3 2 . 1 . 2 3 . 4 5 .', '開朗', '有力', 1),
    P('x.......x.......', '................', '.x.x.x.x.x.x.x.x', '................', '5 . 4 . 3 . 2 . 1 . 2 . 3 . 4 .', '溫柔', '期待', 0),
    P('x...x...x...x.x.', '..x...x...x.x.x.', 'xxxxxxxxxxxxxxxx', '......x.......x.', '2 2 . 2 1 . 0 . 1 1 . 1 2 . 2 .', '開朗', '開朗', 1)] },
  { o: { on: false, bpm: 85, ord: [2, 0, 0, 1, 0, 1, 1, 2], i: 2, n: 4 }, p: [
    P('x.....x.x.......', '....x.......x...', '..x...x...x...x.', '................', '7 . 5 . 4 . 3 . 4 . . . 5 . . .', '開朗', '溫柔', 2),
    P('x.....x.x.....x.', '....x.......x...', 'x.x.x.x.x.x.x.x.', '....x.......x...', '3 . 2 . 1 . 2 . 3 . 4 . 3 . . .', '期待', '有力', 2),
    P('................', '................', '................', '................', '2 . . . 3 . . . 4 . . . 5 . . .', '溫柔', '期待', 0),
    P('x.......x.......', '....x.......x...', '..x...x...x...x.', '................', '. . . . . . . . . . . . . . . .', '開朗', '開朗', 0)] },
  { o: { on: false, bpm: 125, ord: [0, 0, 1, 1, 2, 1, 1, 3], i: 3, n: 4 }, p: [
    P('x.x.x.x.x.x.x.x.', '................', '.x.x.x.x.x.x.x.x', '..x...x...x...x.', '. . . . . . . . . . . . . . . .', '溫柔', '溫柔', 1),
    P('x.x.x.x.x.x.x.x.', '..x...x...x...x.', '.x.x.x.x.x.x.x.x', '..x...x...x...x.', '3 3 2 3 . 4 3 . 5 5 4 5 . 3 4 .', '期待', '有力', 1),
    P('x...............', '........x.x.xxxx', '................', '................', '5 4 3 2 5 4 3 2 5 4 3 1 5 4 3 0', '溫柔', '有力', 2),
    P('x.x.x.x.x.x.x...', '..x...x...x...x.', '.x.x.x.x.x.x.x..', '..x...x...x...x.', '2 . 2 1 0 . 1 . 2 . 2 1 2 . . .', '開朗', '開朗', 1)] },
];
export const presetList = i => { const x = PRESETS[i % PRESETS.length]; return [['o', x.o], ...x.p.flatMap((p, k) => [...p.r.map((v, r) => [`t:${k}:${r}`, v]), [`t:${k}:12`, p.c]])]; };

/* ---------------- 發聲：第 step 格（從整首歌的開頭算） ---------------- */
// V：songs.js 的 voices()，有 tone、pad、noise
export function tuneStep(V, song, step, t, spb) {
  const p = song.pat[song.ord[Math.floor(step / 16)]], k = step % 16; if (!p) return; const at = r => (p.r[r] >> k) & 1;
  if (at(0)) V.tone(t, 150, 45, 0.24, 0.85); if (at(1)) { V.noise(t, 0.16, 0.42, 1800, 0.8, 'bandpass'); V.tone(t, 220, 160, 0.08, 0.24, 'triangle'); }
  if (at(2)) V.noise(t, 0.05, 0.18, 7500); if (at(3)) for (const d of [0, 0.012, 0.026]) V.noise(t + d, d ? 0.13 : 0.02, 0.42, 1300, 1.4, 'bandpass');
  for (let r = 4; r < 12; r++) if (at(r)) note(V, song.inst, hz(PITCH[r - 4] + 12), t, spb);
  const half = k < 8 ? p.c.a : p.c.b, ch = CHORDS[half], j = k % 8; if (!ch) return; const f = ch.map(hz), low = hz(ch[0] < -4 ? ch[0] - 12 : ch[0] - 24);
  if (p.c.s === 0) { if (j === 0) { f.forEach(x => V.pad(t, x, spb * 4, 0.07)); V.tone(t, low, low, spb * 3.6, 0.3, 'sine'); } }
  else if (p.c.s === 1) { if (j % 2 === 0) V.tone(t, low, low, spb * 0.42, 0.3, 'sawtooth'); else f.forEach(x => V.tone(t, x, x, spb * 0.3, 0.05, 'square')); }
  else { V.tone(t, f[[0, 1, 2, 1][j % 4]], f[[0, 1, 2, 1][j % 4]], spb * 0.55, 0.13, 'triangle'); if (j === 0) V.tone(t, low, low, spb * 3.4, 0.26, 'sine'); }
}
export function note(V, inst, f, t, spb) {
  if (inst === 1) { V.tone(t, f, f, spb * 1.1, 0.22, 'triangle'); V.tone(t, f * 2, f * 2, spb * 0.5, 0.05, 'sine'); } else if (inst === 2) { V.tone(t, f, f, 1.1, 0.17); V.tone(t, f * 4, f * 4, 0.35, 0.05); }
  else if (inst === 3) V.pad(t, f, spb * 0.75, 0.17); else V.tone(t, f, f, spb * 0.42, 0.1, 'square');
}
