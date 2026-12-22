// 播放歌曲：全部用 Web Audio 合成。拍點以 AudioContext 的時間為準；聲音被瀏覽器擋住時改用電腦時鐘，畫面照樣會動。
import { scheduleSong } from './songs.js';

let actx = null, noiseBuf = null;
export function audio() {
  if (!actx) { actx = new (window.AudioContext || window.webkitAudioContext)(); noiseBuf = actx.createBuffer(1, actx.sampleRate, actx.sampleRate); const d = noiseBuf.getChannelData(0); let s = 1; for (let i = 0; i < d.length; i++) { s = (s * 16807) % 2147483647; d[i] = s / 1073741823.5 - 1; } }
  if (actx.state === 'suspended') actx.resume(); return actx;
}
// 回傳 { spb, clock(), stop(慢慢收掉？) }。clock() = 現在是歌曲的第幾秒，預備拍是負的
export function startSong(song, countIn, vol = 0.75) {
  const ctx = audio(), spb = 60 / song.bpm, out = ctx.createGain(); out.gain.value = vol; out.connect(ctx.destination);
  const t0 = ctx.currentTime + 0.15 + countIn * spb; scheduleSong(ctx, out, noiseBuf, t0, song, countIn);
  const wall0 = performance.now() / 1000 + (t0 - ctx.currentTime);
  return {
    spb, clock: () => ctx.state === 'running' ? ctx.currentTime - t0 : performance.now() / 1000 - wall0,
    stop(soft) { const n = ctx.currentTime; out.gain.cancelScheduledValues(n); out.gain.setValueAtTime(out.gain.value, n); out.gain.linearRampToValueAtTime(0, n + (soft ? 0.6 : 0.05)); setTimeout(() => out.disconnect(), 900); },
  };
}
// 觀眾歡呼：用雜訊濾成人群的聲音
export function cheer(big) {
  const ctx = audio(), t = ctx.currentTime, d = big ? 2.6 : 1.4, g = ctx.createGain(); g.connect(ctx.destination);
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(big ? 0.3 : 0.16, t + 0.25); g.gain.exponentialRampToValueAtTime(0.0008, t + d);
  for (const [f, q] of [[900, 1.2], [1700, 1.6], [2600, 2]]) { const n = ctx.createBufferSource(), b = ctx.createBiquadFilter(); n.buffer = noiseBuf; n.loop = true; n.playbackRate.value = 0.7 + f / 5000; b.type = 'bandpass'; b.frequency.value = f; b.frequency.linearRampToValueAtTime(f * 1.15, t + d * 0.4); b.Q.value = q; n.connect(b).connect(g); n.start(t); n.stop(t + d); }
}
