// 舞蹈直譯器：Scratch 作品 → DanceV1（規格見 docs/SPEC.md 第 6 節）
// 不用真的時間。直譯器有一個「虛擬拍子」，等待積木把它往後推，舞步積木讀它；整支程式一口氣跑完。
// 積木的編譯、運算、變數、清單、函式都沿用對戰的 js/engine.js（只 import，不修改）。
import { Brain, compileProject, toNum, toBool } from './engine.js';
import { RULES } from './score.js';
import { FEET_KINDS } from './feet.js';
import { TEAM, MINE, buildTeam } from './formation.js';
import { STAGE, START, COSTUMES, THEMES, SOUNDS, stateOf, foldOps } from './stagecraft.js';

export const STEP_LIMIT = 20000;   // 最多跑幾步，超過就當成停不下來
export const MAX_CUES = 2000;
export const FEET = FEET_KINDS;
export const FX = Object.freeze({ 閃光: 'flash', 煙火: 'firework', 彩帶: 'confetti', 乾冰: 'fog' });
export const ALL_OPEN = Object.freeze({ feet: true, fx: true, cap: 8 });

class SongEnd extends Error {}     // 拍子走到歌曲結尾：這一段程式正常結束
class TooLong extends Error {}     // 超過步數上限
const isStop = e => e && typeof e.kind === 'string'; // engine.js 內部的「停止」訊號（停止這個程式、停止全部）

class CloneEnd extends Error {}    // 分身被刪除
const EFFECT = { COLOR: 'c', BRIGHTNESS: 'b', GHOST: 'g' }, tk = beat => Math.round(beat * RULES.TPB * 100) / 100;
// 台上的一台機甲：主角或分身（伴舞）。每一台有自己的舞步、走位、腳步
const actor = (born = 0, s0 = START, no = 0) => ({ born, s0, no, end: null, inst: 1, cues: [], hcues: [], feet: [], ops: [], local: null });

class DanceBrain extends Brain {
  tick() { if (++this.steps > STEP_LIMIT) throw new TooLong(); }
  wait(beats) {
    if (!(beats > 0)) return;
    this.beat += beats;
    if (this.beat >= Math.min(this.song.beats, this.limit)) throw new SongEnd(); // limit：合舞時「當大家一起跳」「當輪到我」到這一段結束
  }
  gest(beat0, no) { // 手勢：跟舞步是分開的一軌
    const k = Math.round(toNum(no)), G = this.gslots, has = k >= 1 && k <= G.length;
    if (has && k > this.opts.cap) { this.warns.add(`手勢 ${k} 還沒有解鎖。`); return; }
    if (!has || !G[k - 1]) { this.warns.add(has ? `手勢 ${k} 還沒有記住。` : `沒有手勢 ${k}。`); return; }
    if (beat0 >= 0 && beat0 < this.song.beats && this.A.hcues.length < MAX_CUES) this.A.hcues.push({ t: Math.round(beat0 * RULES.TPB * 100) / 100, p: k - 1 });
  }
  cue(beat0, step) {
    const k = Math.round(toNum(step));
    if (k > this.opts.cap && k <= this.slots.length) { this.warns.add(`舞步 ${k} 還沒有解鎖。`); return; }
    if (!(k >= 1 && k <= this.slots.length) || !this.slots[k - 1]) { this.warns.add(k >= 1 && k <= this.slots.length ? `舞步 ${k} 還沒有記住。` : `沒有舞步 ${k}。`); return; }
    if (!(beat0 >= 0) || beat0 >= this.song.beats) { if (beat0 < 0) this.warns.add('拍子要從第 1 拍開始。'); return; }
    this.A.no = k; if (this.A.cues.length < MAX_CUES) this.A.cues.push({ t: Math.round(beat0 * RULES.TPB * 100) / 100, p: k - 1 });
  }
  op(k, v, w, d) { if (this.beat < this.song.beats && this.A.ops.length < MAX_CUES) this.A.ops.push({ t: tk(this.beat), k, v, w, ...(d ? { d: d * RULES.TPB } : {}) }); }
  // 隊形：先記下來，整支程式跑完再一起算（compile 最後的 buildTeam）
  team(k, v, w, d) { if (this.beat < this.song.beats && this.tev.length < 300) this.tev.push({ t: tk(this.beat), k, v, ...(w == null ? {} : { w }), ...(d ? { d: Math.max(0, d) * RULES.TPB } : {}) }); }
  state() { return stateOf(this.A.ops, this.A.s0, this.beat * RULES.TPB); }
  num(v) { const n = toNum(v); return Number.isFinite(n) ? n : 0; }
  spot(v) { const s = String(v); if (s === '_random_') return [Math.round(this.rand() * 400 - 200), Math.round(this.rand() * 280 - 140)]; this.warns.add('舞台上沒有滑鼠游標，請改用 x、y 座標。'); return null; }
  // 造型就是舞步：可以用名字、編號，或下一個
  costume(v) { const m = /^舞步\s*(\d+)$/.exec(String(v)); return m ? +m[1] : Math.round(toNum(v)); }
  nextCostume() { const n = Math.min(this.opts.cap, this.slots.length); for (let i = 1; i <= n; i++) { const k = (Math.max(0, this.A.no - 1) + i - (this.A.no ? 0 : 1)) % n + 1; if (this.slots[k - 1]) return k; } return 1; }
  theme(v) { const i = THEMES.indexOf(String(v)); if (i >= 0) return i; const n = THEMES.length; if (v === 'next backdrop') return (this.bgi + 1) % n; if (v === 'previous backdrop') return (this.bgi + n - 1) % n; if (v === 'random backdrop') return Math.floor(this.rand() * n); const k = toNum(v); return k ? ((Math.round(k) - 1) % n + n) % n : this.bgi; }
  setTheme(i, fr, phase) { this.bgi = i; if (this.beat < this.song.beats && this.bg.length < 200) this.bg.push({ t: tk(this.beat), k: THEMES[i] }); this.send('__bg:' + THEMES[i], fr, phase, false); }
  say(v) { if (this.beat < this.song.beats && this.sayList.length < 200) this.sayList.push({ t: tk(this.beat), s: (typeof v === 'number' ? String(Math.round(v * 100) / 100) : String(v ?? '')).slice(0, STAGE.SAY) }); }
  sound(o) { if (this.beat < this.song.beats && this.snd.length < STAGE.SND) this.snd.push({ t: tk(this.beat), ...o }); }
  // 廣播：主角和現在在台上的每個分身都會收到，各自從「現在的拍子」開始
  send(name, fr, phase, wait) {
    const bodies = (this.ir.msgs || {})[name] || [], b0 = this.beat, me = this.A; let last = b0, ended = false; if (!bodies.length) return;
    if ((fr.depth || 0) > 20) throw new TooLong();
    for (const A of this.cast.slice()) for (const body of bodies) {
      if (A.born > b0 || (A.end != null && A.end <= b0)) continue;
      const r = this.play(A, body, b0, fr, phase); ended = ended || r.ended; last = Math.max(last, r.beat);
    }
    this.A = me; this.beat = wait ? last : b0; if (wait && ended) throw new SongEnd();
  }
  // 用某一台機甲的身分跑一段程式。「僅適用當前角色」的變數，每個分身各有一份
  play(A, body, b0, fr, phase) {
    const me = this.A, keep = {}; this.A = A; this.beat = b0; let ended = false;
    if (A !== me) for (const id of this.localIds) { keep[id] = this.mem[id]; if (A.local) this.mem[id] = A.local[id]; }
    if (A !== me && !me.local) me.local = keep;
    try { this.exec(body, { args: {}, depth: (fr.depth || 0) + 1 }, phase); }
    catch (e) { if (e instanceof SongEnd) ended = true; else if (e instanceof CloneEnd) { /* 這個分身結束了 */ } else if (!isStop(e) || this.halt) throw e; }
    finally { if (A !== me) { A.local = Object.fromEntries(this.localIds.map(id => [id, this.mem[id]])); for (const id of this.localIds) this.mem[id] = keep[id]; } }
    const beat = this.beat; this.A = me; return { ended, beat };
  }
  clone(fr, phase) {
    if (this.beat >= this.song.beats) return; if (this.cast.length > STAGE.CREW) { this.warns.add(`最多 ${STAGE.CREW} 個分身一起跳。`); return; }
    const me = this.A, b0 = this.beat, A = actor(b0, this.state(), me.no); A.inst = me.inst; A.local = Object.fromEntries(this.localIds.map(id => [id, this.mem[id]]));
    const at = l => l.filter(c => c.t <= b0 * RULES.TPB + 1e-6).pop(), cue = at(me.cues), hc = at(me.hcues), ft = at(me.feet), t = tk(b0); // 分身一出現就跟本尊擺一樣的動作
    if (cue) A.cues.push({ t, p: cue.p }); if (hc) A.hcues.push({ t, p: hc.p }); if (ft) A.feet.push({ t, f: ft.f });
    this.cast.push(A); for (const body of (this.ir.msgs || {}).__clone || []) { if (A.end != null) break; this.play(A, body, b0, fr, phase); } this.beat = b0;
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
        if (f && this.beat < this.song.beats) this.A.feet.push({ t: Math.round(this.beat * RULES.TPB * 100) / 100, f });
        return;
      }
      case 'dance_fx': {
        this.tick(); const k = FX[String((n.f && n.f.KIND) ?? ev('KIND'))];
        if (!this.opts.fx) { this.warns.add('過第 3 關才能用「特效」。'); return; }
        if (k && this.beat < this.song.beats && this.fx.length < 200) this.fx.push({ t: Math.round(this.beat * RULES.TPB * 100) / 100, k });
        return;
      }
      case 'event_broadcast': case 'event_broadcastandwait': this.tick(); return this.send(String(ev('BROADCAST_INPUT')), fr, phase, o === 'event_broadcastandwait');
      case 'control_wait_until': { this.tick(); while (!toBool(ev('CONDITION'))) { this.tick(); this.wait(0.125); } return; }
      case 'control_create_clone_of': this.tick(); return this.clone(fr, phase);
      case 'control_delete_this_clone': this.tick(); if (this.A === this.cast[0]) return; this.A.end = this.beat; throw new CloneEnd();
      // 動作：在舞台上走位
      case 'motion_movesteps': this.tick(); return this.op('step', this.num(ev('STEPS')));
      case 'motion_turnright': this.tick(); return this.op('dr', this.num(ev('DEGREES')));
      case 'motion_turnleft': this.tick(); return this.op('dr', -this.num(ev('DEGREES')));
      case 'motion_pointindirection': this.tick(); return this.op('r', this.num(ev('DIRECTION')));
      case 'motion_gotoxy': this.tick(); return this.op('xy', this.num(ev('X')), this.num(ev('Y')));
      case 'motion_changexby': this.tick(); return this.op('dx', this.num(ev('DX')));
      case 'motion_changeyby': this.tick(); return this.op('dy', this.num(ev('DY')));
      case 'motion_setx': this.tick(); return this.op('x', this.num(ev('X')));
      case 'motion_sety': this.tick(); return this.op('y', this.num(ev('Y')));
      case 'motion_ifonedgebounce': this.tick(); return this.op('edge', 0);
      case 'motion_goto': { this.tick(); const p = this.spot(ev('TO')); if (p) this.op('xy', p[0], p[1]); return; }
      case 'motion_glidesecstoxy': case 'motion_glideto': { this.tick(); const b = Math.max(0, this.num(ev('SECS'))) * this.song.bpm / 60, p = o === 'motion_glideto' ? this.spot(ev('TO')) : [this.num(ev('X')), this.num(ev('Y'))]; if (p) this.op('xy', p[0], p[1], b); return this.wait(b); }
      // 外觀：造型 = 舞步、說出 = 大螢幕、背景 = 燈光
      case 'looks_switchcostumeto': this.tick(); return this.cue(this.beat, this.costume(ev('COSTUME')));
      case 'looks_nextcostume': this.tick(); return this.cue(this.beat, this.nextCostume());
      case 'looks_say': this.tick(); return this.say(ev('MESSAGE'));
      case 'looks_sayforsecs': { this.tick(); this.say(ev('MESSAGE')); const mine = this.sayList[this.sayList.length - 1]; this.wait(Math.max(0, this.num(ev('SECS'))) * this.song.bpm / 60); if (!this.sayList.some(x => x !== mine && x.t >= mine.t && x.t <= tk(this.beat))) this.say(''); return; }
      case 'looks_switchbackdropto': this.tick(); return this.setTheme(this.theme(ev('BACKDROP')), fr, phase);
      case 'looks_nextbackdrop': this.tick(); return this.setTheme((this.bgi + 1) % THEMES.length, fr, phase);
      case 'looks_setsizeto': this.tick(); return this.op('s', this.num(ev('SIZE')));
      case 'looks_changesizeby': this.tick(); return this.op('ds', this.num(ev('CHANGE')));
      case 'looks_seteffectto': case 'looks_changeeffectby': { this.tick(); const f = EFFECT[String(n.f && n.f.EFFECT)]; if (!f) { this.warns.add('機甲只有「顏色」「亮度」「幻影」三種效果。'); return; } return o === 'looks_seteffectto' ? this.op('e', this.num(ev('VALUE')), f) : this.op('de', this.num(ev('CHANGE')), f); }
      case 'looks_cleargraphiceffects': this.tick(); return this.op('clear', 0);
      case 'looks_hide': this.tick(); return this.op('e', 100, 'g');
      case 'looks_show': this.tick(); return this.op('e', 0, 'g');
      // 隊形
      case 'team_count': this.tick(); return this.team('n', this.num(ev('N')));
      case 'team_form': { this.tick(); const f = String((n.f && n.f.FORM) ?? ev('FORM')), i = MINE.indexOf(f); if (i >= 0 && !(this.opts.forms || [])[i]) this.warns.add(`「${f}」還沒有設計，先到「隊形」排好。`); return this.team('form', f, null, this.num(ev('BEATS'))); }
      case 'team_go': this.tick(); return this.team('go', this.num(ev('X')), this.num(ev('Y')), this.num(ev('BEATS')));
      case 'team_spin': this.tick(); return this.team('spin', Math.max(-1440, Math.min(1440, this.num(ev('DEG')))), null, Math.max(0.5, this.num(ev('BEATS'))));
      case 'team_gap': this.tick(); return this.team('gap', this.num(ev('GAP')));
      case 'team_mode': this.tick(); return this.team('mode', String((n.f && n.f.MODE) ?? ev('MODE')));
      // 音效和音樂：和歌曲一起播放
      case 'sound_play': case 'sound_playuntildone': { this.tick(); const k = String(ev('SOUND_MENU')); if (SOUNDS.includes(k)) this.sound({ k }); if (o === 'sound_playuntildone') this.wait(k === '歡呼' ? 2 : 1); return; }
      case 'music_playDrumForBeats': { this.tick(); this.sound({ dr: Math.max(1, Math.min(18, Math.round(toNum(ev('DRUM'))) || 1)) }); return this.wait(this.num(ev('BEATS'))); }
      case 'music_restForBeats': this.tick(); return this.wait(this.num(ev('BEATS')));
      case 'music_playNoteForBeats': { this.tick(); const d = this.num(ev('BEATS')); if (d > 0) this.sound({ n: Math.max(0, Math.min(130, this.num(ev('NOTE')))), d: Math.round(Math.min(16, d) * 100) / 100, i: this.A.inst }); return this.wait(d); }
      case 'music_setInstrument': this.tick(); this.A.inst = Math.max(1, Math.min(21, Math.round(toNum(ev('INSTRUMENT'))) || 1)); return;
      case 'sensing_resettimer': this.tick(); this.timer0 = this.beat; return;
    }
    return super.run(n, fr, phase);
  }
  ev(e, fr) {
    if (e && typeof e.o === 'string' && e.o.startsWith('dance_')) {
      switch (e.o) {
        case 'dance_beat': return Math.round((this.beat + 1) * 1e4) / 1e4;
        case 'dance_beats': return this.song.beats;
        case 'dance_bpm': return this.song.bpm;
        case 'dance_part': return this.part;
        case 'dance_steps': return this.slots.filter(Boolean).length;
      }
      return 0;
    }
    if (e && e.o) switch (e.o) {
      case 'motion_xposition': return Math.round(this.state().x * 100) / 100;
      case 'motion_yposition': return Math.round(this.state().y * 100) / 100;
      case 'motion_direction': { const r = ((this.state().r % 360) + 360) % 360; return Math.round((r > 180 ? r - 360 : r) * 100) / 100; }
      case 'looks_size': return Math.round(this.state().s * 100) / 100;
      case 'looks_costumenumbername': return e.f && e.f.NUMBER_NAME === 'name' ? (this.A.no ? COSTUMES[this.A.no - 1] : '') : this.A.no;
      case 'looks_backdropnumbername': return e.f && e.f.NUMBER_NAME === 'name' ? THEMES[this.bgi] : this.bgi + 1;
      case 'sensing_timer': return Math.round((this.beat - this.timer0) * 60 / this.song.bpm * 1000) / 1000;
      case 'music_getTempo': return this.song.bpm;
    }
    return super.ev(e, fr);
  }
}

// project：Scratch 作品（字串或物件）；slots：舞步格（PoseV1 或 null 的陣列）；song：{ bpm, beats }
// opts：解鎖了哪些東西 { feet, fx, cap }（cap = 能用到舞步幾）、forms 自己設計的隊形，沒給就全部打開
// 回傳 { dance, error, warns, steps, concepts, hats, ir, look, slotOf }。error 有值時 dance 是 null。
// 「機甲外觀」積木（mechlook_*）和 Scratch 機甲研究所的上色積木（mech_set*）完全一樣，改名後交給 engine.js 的 paint() 處理。
// gslots：手勢格（手勢或 null 的陣列）
export function runProject(project, slots, song, opts = ALL_OPEN, gslots = []) {
  let ir; const localIds = [];
  try {
    const pj = JSON.parse((typeof project === 'string' ? project : JSON.stringify(project)).replaceAll('"dance_whenMusic"', '"event_whenflagclicked"').replaceAll('"mechlook_', '"mech_'));
    // 「當分身產生」「當背景換成」先改寫成廣播，engine.js 才認得
    for (const t of pj.targets || []) {
      if (!t.isStage) localIds.push(...Object.keys(t.variables || {}));
      for (const b of Object.values(t.blocks || {})) {
        if (b.opcode === 'control_start_as_clone') Object.assign(b, { opcode: 'event_whenbroadcastreceived', fields: { BROADCAST_OPTION: ['__clone', null] } });
        else if (b.opcode === 'dance_whenAll' || b.opcode === 'dance_whenMine') Object.assign(b, { opcode: 'event_whenbroadcastreceived', fields: { BROADCAST_OPTION: [b.opcode === 'dance_whenAll' ? '__all' : '__mine', null] } });
        else if (b.opcode === 'event_whenbackdropswitchesto') Object.assign(b, { opcode: 'event_whenbroadcastreceived', fields: { BROADCAST_OPTION: ['__bg:' + String((b.fields.BACKDROP || [''])[0]), null] } });
      }
    }
    ir = compileProject(pj);
  } catch (e) { return { dance: null, error: '程式讀不出來，請重新整理網頁再試一次。', warns: [], steps: 0 }; }
  const calls = k => (ir.msgs || {})['__' + k] || [], hats = (ir.start || []).length + (opts.parts ? calls('all').length + calls('mine').length : 0), concepts = ir.stats && ir.stats.concepts;
  let look = null;
  if ((ir.paint || []).length) { try { const r = new Brain(ir, 1).paint(); if (r && r.look && Object.keys(r.look).length) look = r.look; } catch { /* 上色失敗就用預設外觀 */ } }
  if (!hats) return { dance: null, error: opts.parts ? '先放一個「當大家一起跳」或「當輪到我」，機甲才知道什麼時候跳。' : '要先放一個「當音樂開始」積木，機甲才知道從哪裡開始跳。', warns: [], steps: 0, hats, concepts, ir, look };
  const b = new DanceBrain(ir, 1);
  Object.assign(b, { song, slots, opts: { ...ALL_OPEN, ...opts }, gslots, localIds, fx: [], tev: [], bg: [], bgi: 0, sayList: [], snd: [], timer0: 0, limit: Infinity, part: song.beats, warns: new Set(), mem: {}, lmem: {}, steps: 0, halt: false, ctx: null });
  for (const [id, v] of Object.entries(ir.vars || {})) b.mem[id] = v.init;
  for (const [id, v] of Object.entries(ir.lists || {})) b.lmem[id] = v.init.slice();
  const lead = actor(); b.A = lead; b.cast = [lead];
  let timeout = false, error = null;
  // 合舞的每一段（opts.parts = [['all' 或 'mine', 第幾拍開始, 第幾拍結束], …]）接在「當音樂開始」後面，照時間順序跑
  const runs = [...(ir.start || []).map(s => [s, 0, Infinity]), ...(opts.parts || []).flatMap(([k, a, z]) => calls(k).map(s => [s, a, z]))];
  for (const [script, from, to] of runs) {
    b.beat = from; b.A = lead; b.limit = to; b.part = to === Infinity ? song.beats : to - from;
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
  const byT = (x, y) => x.t - y.t, part = A => { // 一台機甲的全部動作
    const o = { cues: A.cues.map(c => ({ t: c.t, p: map.get(c.p) })).sort(byT), feet: A.feet.sort(byT) }, h = A.hcues.map(c => ({ t: c.t, p: gmap.get(c.p) })).sort(byT); if (h.length) o.hcues = h;
    for (const [k, v] of Object.entries(foldOps(A.ops, A.s0))) if (v.length) o[k] = v; return o;
  };
  let team = null; const clones = b.cast.length - 1;
  if (b.tev.length) {
    const room = STAGE.CREW - Math.min(STAGE.CREW, clones), most = Math.max(0, ...b.tev.filter(e => e.k === 'n').map(e => e.v)); if (most > room) b.warns.add(`台上最多 ${STAGE.CREW} 台伴舞。`); if (!most && b.tev.some(e => e.k === 'form')) b.warns.add('先用「伴舞人數設為」，才看得到隊形。');
    const L = part(lead); team = buildTeam(b.tev, L, poses, gests, song.beats, b.opts.forms || [], room); lead.ops.push(...team.ops); poses.splice(0, poses.length, ...team.poses); gests.splice(0, gests.length, ...team.gests);
  }
  const dance = { v: 1, bpm: song.bpm, beats: song.beats, poses, ...part(lead), fx: b.fx.sort(byT) }, crew = b.cast.slice(1).map(A => ({ t: tk(A.born), ...(A.end != null ? { e: tk(A.end) } : {}), s0: A.s0, ...part(A) }));
  if (team) crew.push(...team.crew);
  if (gests.length && (dance.hcues || crew.some(c => c.hcues))) dance.gests = gests;
  if (crew.length) dance.crew = crew; for (const [k, v] of [['say', b.sayList], ['bg', b.bg], ['snd', b.snd]]) if (v.length) dance[k] = v.sort(byT);
  if (song.id) dance.song = song.id;
  if (look) dance.look = look;
  if (timeout) dance.timeout = true;
  return { dance, error: null, warns: [...b.warns], steps: b.steps, hats, concepts, ir, look, slotOf: [...map.keys()], gslotOf: [...gmap.keys()] };
}
