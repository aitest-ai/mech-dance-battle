// 播放歌曲：全部用 Web Audio 合成。拍點以 AudioContext 的時間為準；聲音被瀏覽器擋住時改用電腦時鐘，畫面照樣會動。
import { scheduleSong, voices } from './songs.js';
import { tuneStep } from './tune.js';

let actx = null, noiseBuf = null;
export function audio() {
  if (!actx) { actx = new (window.AudioContext || window.webkitAudioContext)(); noiseBuf = actx.createBuffer(1, actx.sampleRate, actx.sampleRate); const d = noiseBuf.getChannelData(0); let s = 1; for (let i = 0; i < d.length; i++) { s = (s * 16807) % 2147483647; d[i] = s / 1073741823.5 - 1; } }
  if (actx.state === 'suspended') actx.resume(); return actx;
}
// 回傳 { spb, clock(), stop(慢慢收掉？) }。clock() = 現在是歌曲的第幾秒，預備拍是負的
export function startSong(song, countIn, vol = 0.75, snd = null, delay = 0.15) {
  const ctx = audio(), spb = 60 / song.bpm, out = ctx.createGain(); out.gain.value = vol; out.connect(ctx.destination);
  const t0 = ctx.currentTime + delay + countIn * spb; scheduleSong(ctx, out, noiseBuf, t0, song, countIn);
  for (const o of snd || []) extra(ctx, out, t0 + o.t / 24 * spb, o, spb);
  const wall0 = performance.now() / 1000 + (t0 - ctx.currentTime);
  return {
    spb, clock: () => ctx.state === 'running' ? ctx.currentTime - t0 : performance.now() / 1000 - wall0,
    stop(soft) { const n = ctx.currentTime; out.gain.cancelScheduledValues(n); out.gain.setValueAtTime(out.gain.value, n); out.gain.linearRampToValueAtTime(0, n + (soft ? 0.6 : 0.05)); setTimeout(() => out.disconnect(), 900); },
  };
}
// 「音樂」頁邊播邊改：每次只先排接下來 0.2 秒，改了格子馬上聽得到。range() 回傳 [從第幾格, 到第幾格, 只播哪個段落]
export function loopTune(get, range) {
  const ctx = audio(), out = ctx.createGain(), V = voices(ctx, out, noiseBuf), q = []; out.gain.value = 0.75; out.connect(ctx.destination); let i = 0, t = ctx.currentTime + 0.08;
  const id = setInterval(() => { const s = get(), spb = 60 / s.bpm; if (t < ctx.currentTime) t = ctx.currentTime + 0.05; while (t < ctx.currentTime + 0.2) { const [a, z, p] = range(); if (i >= z - a) i = 0; tuneStep(V, p == null ? s : { ...s, ord: [p] }, a + i, t, spb); q.push([a + i, t]); if (q.length > 12) q.shift(); i++; t += spb / 2; } }, 40);
  return { step: () => { let k = -1; for (const [n, at] of q) if (at <= ctx.currentTime) k = n; return k; }, stop() { clearInterval(id); const n = ctx.currentTime; out.gain.setValueAtTime(0.75, n); out.gain.linearRampToValueAtTime(0, n + 0.05); setTimeout(() => out.disconnect(), 300); } };
}
// 點一格先聽聽看：row 是 tune.js 的列
export function tapTune(song, row) { const ctx = audio(), out = ctx.createGain(); out.gain.value = 0.75; out.connect(ctx.destination); const r = Array(12).fill(0); r[row] = 1; tuneStep(voices(ctx, out, noiseBuf), { ...song, ord: [0], pat: [{ r, c: { a: '沒有', b: '沒有', s: 0 } }] }, 0, ctx.currentTime + 0.01, 60 / song.bpm); setTimeout(() => out.disconnect(), 1500); }
// 觀眾歡呼：用雜訊濾成人群的聲音
export function cheer(big) {
  const ctx = audio(), t = ctx.currentTime, d = big ? 2.6 : 1.4, g = ctx.createGain(); g.connect(ctx.destination);
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(big ? 0.3 : 0.16, t + 0.25); g.gain.exponentialRampToValueAtTime(0.0008, t + d);
  for (const [f, q] of [[900, 1.2], [1700, 1.6], [2600, 2]]) { const n = ctx.createBufferSource(), b = ctx.createBiquadFilter(); n.buffer = noiseBuf; n.loop = true; n.playbackRate.value = 0.7 + f / 5000; b.type = 'bandpass'; b.frequency.value = f; b.frequency.linearRampToValueAtTime(f * 1.15, t + d * 0.4); b.Q.value = q; n.connect(b).connect(g); n.start(t); n.stop(t + d); }
}

/* ---------------- 學生自己加的聲音：音效、節奏樂器、音階 ---------------- */
// 1～21 號樂器：波形、起音幾秒、是不是像撥弦一樣慢慢變小、音量、多疊一個泛音（倍率）
const INST = [['triangle', .005, 1, .3, 2], ['sine', .005, 1, .32, 2], ['square', .02, 0, .1, 2], ['sawtooth', .004, 1, .14, 0], ['sawtooth', .005, 0, .1, 1.005], ['sawtooth', .005, 1, .2, .5], ['triangle', .003, 1, .3, 0], ['sawtooth', .08, 0, .1, 1.004], ['sawtooth', .04, 0, .1, 0], ['square', .03, 0, .09, 0], ['sawtooth', .03, 0, .09, 2], ['sine', .05, 0, .28, 0], ['triangle', .04, 0, .24, 0], ['square', .04, 0, .09, .5], ['sine', .12, 0, .2, 1.006], ['sine', .003, 1, .32, 4], ['sine', .002, 1, .3, 3], ['triangle', .003, 1, .28, 2.4], ['sine', .002, 1, .34, 4], ['square', .005, 0, .1, 1.007], ['triangle', .2, 0, .2, 1.005]];
const DRUM = { 1: 'snare', 2: 'kick', 3: 'stick', 4: 'crash', 5: 'open', 6: 'hat', 7: 'tamb', 8: 'clap', 9: 'clave', 10: 'wood', 11: 'cow', 12: 'tri', 13: 'bongo', 14: 'conga', 15: 'shaker', 16: 'guiro', 17: 'shaker', 18: 'cuica' };
const SFX = { 拍手: 'clap', 大鼓: 'kick', 小鼓: 'snare', 哨子: 'whistle', 刮碟: 'scratch', 雷射: 'laser', 鈴鐺: 'bell' };
function extra(ctx, out, t, o, spb) {
  const tone = (f0, f1, dur, vol, type = 'sine', at = t) => { const s = ctx.createOscillator(), g = ctx.createGain(); s.type = type; s.frequency.setValueAtTime(f0, at); s.frequency.exponentialRampToValueAtTime(Math.max(1, f1), at + dur); g.gain.setValueAtTime(0.0001, at); g.gain.linearRampToValueAtTime(vol, at + 0.004); g.gain.exponentialRampToValueAtTime(0.001, at + dur); s.connect(g).connect(out); s.start(at); s.stop(at + dur + 0.02); };
  const hiss = (dur, vol, f, q = 1, type = 'bandpass', at = t, f1 = f) => { const n = ctx.createBufferSource(), b = ctx.createBiquadFilter(), g = ctx.createGain(); n.buffer = noiseBuf; n.loop = true; b.type = type; b.frequency.setValueAtTime(f, at); b.frequency.linearRampToValueAtTime(f1, at + dur); b.Q.value = q; g.gain.setValueAtTime(vol, at); g.gain.exponentialRampToValueAtTime(0.001, at + dur); n.connect(b).connect(g).connect(out); n.start(at); n.stop(at + dur + 0.02); };
  if (o.n != null) {
    const [type, att, pluck, vol, ot] = INST[(o.i || 1) - 1] || INST[0], f = 440 * 2 ** ((o.n - 69) / 12), dur = Math.max(0.08, o.d * spb);
    for (const [k, v] of ot ? [[1, vol], [ot, vol * (ot > 1.5 || ot < 0.9 ? 0.3 : 0.8)]] : [[1, vol]]) {
      const s = ctx.createOscillator(), g = ctx.createGain(); s.type = type; s.frequency.value = f * k; g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + Math.min(att, dur / 2));
      if (pluck) g.gain.exponentialRampToValueAtTime(0.001, t + Math.max(dur, 0.35)); else { g.gain.setValueAtTime(v, t + dur * 0.85); g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.03); }
      s.connect(g).connect(out); s.start(t); s.stop(t + Math.max(dur, 0.35) + 0.06);
    } return;
  }
  switch (o.dr ? DRUM[o.dr] : SFX[o.k]) {
    case 'kick': return tone(150, 42, 0.26, 0.95); case 'snare': hiss(0.18, 0.5, 1800, 0.8); return tone(220, 150, 0.09, 0.3, 'triangle');
    case 'stick': return tone(1700, 1500, 0.04, 0.3, 'square'); case 'crash': return hiss(1.1, 0.35, 6000, 0.6, 'highpass'); case 'open': return hiss(0.3, 0.3, 7500, 0.7, 'highpass'); case 'hat': return hiss(0.06, 0.3, 8000, 0.7, 'highpass');
    case 'tamb': hiss(0.16, 0.25, 9000, 1, 'highpass'); return tone(5200, 5200, 0.12, 0.05, 'square'); case 'clap': for (const d of [0, 0.012, 0.026]) hiss(d ? 0.14 : 0.02, 0.55, 1300, 1.4, 'bandpass', t + d); return;
    case 'clave': return tone(2500, 2450, 0.06, 0.4); case 'wood': return tone(900, 820, 0.07, 0.45, 'triangle'); case 'cow': tone(560, 555, 0.22, 0.16, 'square'); return tone(845, 840, 0.2, 0.12, 'square'); case 'tri': return tone(4200, 4190, 0.9, 0.14);
    case 'bongo': return tone(420, 330, 0.13, 0.5); case 'conga': return tone(260, 200, 0.22, 0.55); case 'shaker': return hiss(0.09, 0.25, 6500, 1.5); case 'guiro': for (let i = 0; i < 8; i++) hiss(0.02, 0.3, 3200, 3, 'bandpass', t + i * 0.022); return; case 'cuica': return tone(420, 760, 0.18, 0.25, 'triangle');
    case 'whistle': tone(2300, 2400, 0.32, 0.16); return hiss(0.3, 0.1, 2400, 12); case 'scratch': hiss(0.11, 0.6, 700, 4, 'bandpass', t, 3200); return hiss(0.13, 0.6, 3000, 4, 'bandpass', t + 0.12, 500);
    case 'laser': return tone(2600, 160, 0.28, 0.2, 'sawtooth'); case 'bell': tone(1320, 1318, 1.2, 0.22); return tone(3520, 3515, 0.7, 0.08);
  }
  if (o.k === '歡呼') for (const [f, q] of [[900, 1.2], [1700, 1.6], [2600, 2]]) hiss(1.3, 0.16, f, q, 'bandpass', t, f * 1.2);
}
