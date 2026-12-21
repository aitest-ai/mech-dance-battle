// 舞蹈直譯器：Scratch 作品 → DanceV1（規格見 docs/SPEC.md 第 6 節）
// 不用真的時間。直譯器有一個「虛擬拍子」，等待積木把它往後推，舞步積木讀它；整支程式一口氣跑完。
// 積木的編譯、運算、變數、清單、函式都沿用對戰的 js/engine.js（只 import，不修改）。
import { Brain, compileProject, toNum } from './engine.js';
import { RULES } from './score.js';

export const STEP_LIMIT = 20000;   // 最多跑幾步，超過就當成停不下來
export const MAX_CUES = 2000;
export const FEET = Object.freeze({ 律動: 'bounce', 踏步: 'step', 定格: 'still' });
export const FX = Object.freeze({ 閃光: 'flash', 煙火: 'firework', 彩帶: 'confetti', 乾冰: 'fog' });
export const ALL_OPEN = Object.freeze({ feet: true, fx: true, cap: 8 });

class SongEnd extends Error {}     // 拍子走到歌曲結尾：這一段程式正常結束
class TooLong extends Error {}     // 超過步數上限
const isStop = e => e && typeof e.kind === 'string'; // engine.js 內部的「停止」訊號（停止這個程式、停止全部）

class DanceBrain extends Brain {
  tick() { if (++this.steps > STEP_LIMIT) throw new TooLong(); }
  wait(beats) {
    if (!(beats > 0)) return;
    this.beat += beats;
    if (this.beat >= this.song.beats) throw new SongEnd();
  }
  gest(beat0, no) { // 手勢：跟舞步是分開的一軌
    const k = Math.round(toNum(no)), G = this.gslots, has = k >= 1 && k <= G.length;
    if (has && k > this.opts.cap) { this.warns.add(`手勢 ${k} 還沒有解鎖。`); return; }
    if (!has || !G[k - 1]) { this.warns.add(has ? `手勢 ${k} 還沒有記住。` : `沒有手勢 ${k}。`); return; }
    if (beat0 >= 0 && beat0 < this.song.beats && this.hcues.length < MAX_CUES) this.hcues.push({ t: Math.round(beat0 * RULES.TPB * 100) / 100, p: k - 1 });
  }
  cue(beat0, step) {
    const k = Math.round(toNum(step));
    if (k > this.opts.cap && k <= this.slots.length) { this.warns.add(`舞步 ${k} 還沒有解鎖。`); return; }
    if (!(k >= 1 && k <= this.slots.length) || !this.slots[k - 1]) { this.warns.add(k >= 1 && k <= this.slots.length ? `舞步 ${k} 還沒有記住。` : `沒有舞步 ${k}。`); return; }
    if (!(beat0 >= 0) || beat0 >= this.song.beats) { if (beat0 < 0) this.warns.add('拍子要從第 1 拍開始。'); return; }
    if (this.cues.length < MAX_CUES) this.cues.push({ t: Math.round(beat0 * RULES.TPB * 100) / 100, p: k - 1 });
  }
  run(n, fr, phase) {
    const o = n.o, I = n.i || {}, ev = k => this.ev(I[k], fr);
    switch (o) {
      case 'dance_hit': this.tick(); this.cue(toNum(ev('BEAT')) - 1, ev('STEP')); return;
      case 'dance_pose': this.tick(); this.cue(this.beat, ev('STEP')); return;
      case 'dance_gest': this.tick(); this.gest(this.beat, ev('GEST')); return;
      case 'dance_wait': this.tick(); this.wait(toNum(ev('BEATS'))); return;
      case 'control_wait': this.tick(); this.wait(toNum(ev('DURATION')) * this.song.bpm / 60); return; // 秒換成拍
      case 'dance_feet': {
        this.tick(); const f = FEET[String((n.f && n.f.KIND) ?? ev('KIND'))];
        if (!this.opts.feet) { this.warns.add('過第 2 關才能用「腳步換成」。'); return; }
        if (f && this.beat < this.song.beats) this.feet.push({ t: Math.round(this.beat * RULES.TPB * 100) / 100, f });
        return;
      }
      case 'dance_fx': {
        this.tick(); const k = FX[String((n.f && n.f.KIND) ?? ev('KIND'))];
        if (!this.opts.fx) { this.warns.add('過第 3 關才能用「特效」。'); return; }
        if (k && this.beat < this.song.beats && this.fx.length < 200) this.fx.push({ t: Math.round(this.beat * RULES.TPB * 100) / 100, k });
        return;
      }
      case 'event_broadcast': case 'event_broadcastandwait': {
        this.tick();
        const bodies = (this.ir.msgs || {})[String(ev('BROADCAST_INPUT'))] || [], b0 = this.beat; let last = b0, ended = false;
        if ((fr.depth || 0) > 20) throw new TooLong();
        for (const body of bodies) {           // 每個接收的程式都從「現在的拍子」開始，各走各的
          this.beat = b0;
          try { this.exec(body, { args: {}, depth: (fr.depth || 0) + 1 }, phase); }
          catch (e) { if (e instanceof SongEnd) ended = true; else if (!isStop(e) || this.halt) throw e; }
          last = Math.max(last, this.beat);
        }
        this.beat = o === 'event_broadcastandwait' ? last : b0;
        if (o === 'event_broadcastandwait' && ended) throw new SongEnd();
        return;
      }
    }
    return super.run(n, fr, phase);
  }
  ev(e, fr) {
    if (e && typeof e.o === 'string' && e.o.startsWith('dance_')) {
      switch (e.o) {
        case 'dance_beat': return Math.round((this.beat + 1) * 1e4) / 1e4;
        case 'dance_beats': return this.song.beats;
        case 'dance_bpm': return this.song.bpm;
        case 'dance_steps': return this.slots.filter(Boolean).length;
      }
      return 0;
    }
    return super.ev(e, fr);
  }
}

// project：Scratch 作品（字串或物件）；slots：舞步格（PoseV1 或 null 的陣列）；song：{ bpm, beats }
// opts：解鎖了哪些東西 { feet, fx, cap }（cap = 能用到舞步幾），沒給就全部打開
// 回傳 { dance, error, warns, steps, concepts, hats, ir, look, slotOf }。error 有值時 dance 是 null。
// 「機甲外觀」積木（mechlook_*）和 Scratch 機甲研究所的上色積木（mech_set*）完全一樣，改名後交給 engine.js 的 paint() 處理。
// gslots：手勢格（手勢或 null 的陣列）
export function runProject(project, slots, song, opts = ALL_OPEN, gslots = []) {
  let ir;
  try {
    const text = (typeof project === 'string' ? project : JSON.stringify(project)).replaceAll('"dance_whenMusic"', '"event_whenflagclicked"').replaceAll('"mechlook_', '"mech_');
    ir = compileProject(text);
  } catch (e) { return { dance: null, error: '程式讀不出來，請重新整理網頁再試一次。', warns: [], steps: 0 }; }
  const hats = (ir.start || []).length, concepts = ir.stats && ir.stats.concepts;
  let look = null;
  if ((ir.paint || []).length) { try { const r = new Brain(ir, 1).paint(); if (r && r.look && Object.keys(r.look).length) look = r.look; } catch { /* 上色失敗就用預設外觀 */ } }
  if (!hats) return { dance: null, error: '要先放一個「當音樂開始」積木，機甲才知道從哪裡開始跳。', warns: [], steps: 0, hats, concepts, ir, look };
  const b = new DanceBrain(ir, 1);
  Object.assign(b, { song, slots, opts: { ...ALL_OPEN, ...opts }, gslots, hcues: [], cues: [], feet: [], fx: [], warns: new Set(), mem: {}, lmem: {}, steps: 0, halt: false, ctx: null });
  for (const [id, v] of Object.entries(ir.vars || {})) b.mem[id] = v.init;
  for (const [id, v] of Object.entries(ir.lists || {})) b.lmem[id] = v.init.slice();
  let timeout = false, error = null;
  for (const script of ir.start) {
    b.beat = 0;
    try { b.exec(script, { args: {} }, 'start'); }
    catch (e) {
      if (e instanceof TooLong) { timeout = true; break; }
      if (!(e instanceof SongEnd) && !isStop(e)) { error = '程式出錯了：' + (e && e.message || e); break; }
    }
    if (b.halt) break;
  }
  if (error) return { dance: null, error, warns: [...b.warns], steps: b.steps, hats, concepts, ir, look };
  if (timeout) b.warns.add('程式停不下來，被強制停止。「重複無限次」裡面要有「等待」積木。');
  // 沒用到的空格子拿掉，舞步重新編號（存檔與評分用的 poses 不能有空位）
  const map = new Map(), poses = [];
  slots.forEach((p, i) => { if (p) { map.set(i, poses.length); poses.push(p); } });
  const gmap = new Map(), gests = []; gslots.forEach((g, i) => { if (g) { gmap.set(i, gests.length); gests.push(g); } });
  const hcues = b.hcues.map(c => ({ t: c.t, p: gmap.get(c.p) })).sort((x, y) => x.t - y.t);
  const cues = b.cues.map(c => ({ t: c.t, p: map.get(c.p) })).sort((x, y) => x.t - y.t);
  const dance = { v: 1, bpm: song.bpm, beats: song.beats, poses, cues, feet: b.feet.sort((x, y) => x.t - y.t), fx: b.fx.sort((x, y) => x.t - y.t) };
  if (hcues.length) { dance.gests = gests; dance.hcues = hcues; }
  if (song.id) dance.song = song.id;
  if (look) dance.look = look;
  if (timeout) dance.timeout = true;
  return { dance, error: null, warns: [...b.warns], steps: b.steps, hats, concepts, ir, look, slotOf: [...map.keys()], gslotOf: [...gmap.keys()] };
}
