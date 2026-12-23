// 曲目：全部用 Web Audio 在瀏覽器裡直接合成，沒有音檔、沒有授權問題。
// 拍點完全由 AudioContext 的時間決定，所以評分用的拍子和聽到的音樂一定對得上。
// free：一開始就能選；其他曲目要過第 5 關（見 levels.js）。
import { tuneStep } from './tune.js';

export const SONGS = [
  { id: 'practice', name: '練習曲', bpm: 100, beats: 16, style: 'groove', free: true },
  { id: 'contest', name: '比賽曲', bpm: 100, beats: 32, style: 'groove', free: true },
  { id: 'slow', name: '慢慢搖', bpm: 84, beats: 32, style: 'slow' },
  { id: 'fast', name: '加速跑', bpm: 120, beats: 32, style: 'fast' },
  { id: 'final', name: '決賽長版', bpm: 100, beats: 64, style: 'final' },
];
// 自己做的歌（tune.js）：內容變了就換掉這一首
export const setMine = s => { const i = SONGS.findIndex(x => x.id === 'mine'); if (i < 0) SONGS.push(s); else SONGS[i] = s; };
export const songById = id => SONGS.find(s => s.id === id) || SONGS[0];

// 和弦進行（每小節換一個）：Am、F、C、G
const CHORDS = [[220, 261.6, 329.6], [174.6, 220, 261.6], [261.6, 329.6, 392], [196, 246.9, 293.7]];
const ROOTS = [55, 43.65, 65.41, 49];

export function voices(actx, out, noiseBuf) {
  const tone = (t, f0, f1, dur, vol, type = 'sine') => {
    const o = actx.createOscillator(), g = actx.createGain(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.005); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(out); o.start(t); o.stop(t + dur + 0.02);
  };
  const pad = (t, f, dur, vol) => { // 慢慢淡入淡出的和弦墊底
    const o = actx.createOscillator(), g = actx.createGain(); o.type = 'triangle'; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + dur * 0.25); g.gain.linearRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(out); o.start(t); o.stop(t + dur + 0.02);
  };
  const noise = (t, dur, vol, freq, q = 1, type = 'highpass') => {
    const n = actx.createBufferSource(), f = actx.createBiquadFilter(), g = actx.createGain(); n.buffer = noiseBuf;
    f.type = type; f.frequency.value = freq; f.Q.value = q; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    n.connect(f).connect(g).connect(out); n.start(t); n.stop(t + dur + 0.02);
  };
  return { tone, pad, noise };
}

export function scheduleSong(actx, out, noiseBuf, t0, song, countIn) {
  const V = voices(actx, out, noiseBuf), { tone, pad, noise } = V;
  const kick = (t, v = 0.9) => tone(t, 150, 45, 0.22, v);
  const snare = (t, v = 0.45) => { noise(t, 0.16, v, 1800, 0.8, 'bandpass'); tone(t, 220, 160, 0.08, v * 0.55, 'triangle'); };
  const hat = (t, v = 0.16, open = false) => noise(t, open ? 0.14 : 0.04, v, 7000);

  const spb = 60 / song.bpm, bars = Math.ceil(song.beats / 4);
  for (let i = 0; i < countIn; i++) tone(t0 + (i - countIn) * spb, 1400, 1200, 0.06, 0.22, 'square'); // 預備拍
  if (song.style === 'tune') { for (let k = 0; k < song.beats * 2; k++) tuneStep(V, song, k, t0 + k * spb / 2, spb); const e = t0 + song.beats * spb; kick(e); noise(e, 0.8, 0.3, 5000); return bars; }
  for (let b = 0; b < song.beats; b++) {
    const t = t0 + b * spb, bar = Math.floor(b / 4), inBar = b % 4, ch = CHORDS[bar % 4], root = ROOTS[bar % 4];
    if (song.style === 'groove') {
      kick(t); if (b % 2) snare(t); hat(t); hat(t + spb / 2, 0.22);
      tone(t, root, root, spb * 0.45, 0.35, 'sawtooth'); tone(t + spb * 0.75, root * 2, root * 2, spb * 0.2, 0.18, 'sawtooth');
      if (bar >= 4) { const k = (b * 2) % 3; tone(t, ch[k] * 2, ch[k] * 2, spb * 0.4, 0.08, 'square'); tone(t + spb / 2, ch[(k + 1) % 3] * 2, ch[(k + 1) % 3] * 2, spb * 0.4, 0.08, 'square'); }
    } else if (song.style === 'slow') {
      if (inBar === 0) { kick(t); ch.forEach(f => pad(t, f, spb * 4, 0.06)); tone(t, root, root, spb * 3.6, 0.3, 'sine'); }
      if (inBar === 2) snare(t, 0.4);
      if (inBar === 3) kick(t + spb / 2, 0.6);
      hat(t, 0.1); hat(t + spb / 2, 0.08);
      if (bar % 2 === 1) tone(t, ch[inBar % 3] * 2, ch[inBar % 3] * 2, spb * 0.8, 0.07, 'triangle');
    } else if (song.style === 'fast') {
      kick(t); hat(t + spb / 2, 0.2, true); if (b % 2) snare(t, 0.4);
      tone(t, root * 2, root * 2, spb * 0.3, 0.3, 'sawtooth');
      for (let k = 0; k < 4; k++) { const f = ch[k % 3] * (k === 3 ? 4 : 2); tone(t + k * spb / 4, f, f, spb * 0.2, 0.05, 'square'); }
    } else { // final：前奏 → 律動 → 副歌 → 間奏 → 最後的副歌
      const sec = bar < 2 ? 'intro' : bar < 6 ? 'verse' : bar < 10 ? 'drop' : bar < 12 ? 'break' : 'drop';
      if (inBar === 0 && (sec === 'intro' || sec === 'break')) ch.forEach(f => pad(t, f, spb * 4, 0.07));
      if (sec === 'intro') { hat(t, 0.1); if (inBar === 3) snare(t + spb / 2, 0.2); }
      if (sec === 'break') { if (inBar === 0) kick(t); hat(t + spb / 2, 0.1); }
      if (sec === 'verse' || sec === 'drop') {
        kick(t); if (b % 2) snare(t); hat(t); hat(t + spb / 2, 0.22, sec === 'drop');
        tone(t, root, root, spb * 0.45, 0.35, 'sawtooth'); tone(t + spb * 0.75, root * 2, root * 2, spb * 0.2, 0.18, 'sawtooth');
      }
      if (sec === 'drop') { const k = (b * 2) % 3; tone(t, ch[k] * 2, ch[k] * 2, spb * 0.4, 0.09, 'square'); tone(t + spb / 2, ch[(k + 1) % 3] * 2, ch[(k + 1) % 3] * 2, spb * 0.4, 0.09, 'square'); }
    }
    if (inBar === 0 && bar > 0 && bar % 4 === 0 && song.style !== 'slow') noise(t, 0.5, 0.12, 4000); // 每四小節一個鈸
  }
  const tEnd = t0 + song.beats * spb;
  kick(tEnd); noise(tEnd, 0.8, 0.3, 5000); CHORDS[0].forEach(f => pad(tEnd, f, 1.6, 0.07));
  return bars;
}
