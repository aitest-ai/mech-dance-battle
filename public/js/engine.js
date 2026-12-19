// Scratch 機甲研究所：積木編譯、直譯器與對戰規則（瀏覽器與 Node 共用，沒有外部相依）
// 對戰結果格式和 3D 播放器相同：{ rounds:[{start,max_hp,turns:[{p:[..],orb,got}],winner,by}], winner, wins, avg_steps }

export const RULES = {
  CELLS: 10,            // 場地 0～10 格
  START: [2, 8],
  HP: 12,
  EN_START: 2,
  EN_MAX: 6,
  SLASH_DMG: 3, SLASH_RANGE: 1,
  LASER_DMG: 2, LASER_RANGE: 6, LASER_COST: 2,
  SHIELD_COST: 1, RECOIL: 1,
  CHARGE_GAIN: 2, CHARGE_WEAK: 1,
  ORB_GAIN: 3, ORB_EVERY: 6,
  MAX_TURNS: 30, ROUNDS_TO_WIN: 2, MAX_ROUNDS: 3,
  STEP_LIMIT: 400,
};
export const ACT_NAME = { forward: '前進', back: '後退', punch: '揮劍', laser: '雷射', shield: '護盾', charge: '充能', idle: '待機' };
const ACT_BY_NAME = Object.fromEntries(Object.entries(ACT_NAME).map(([k, v]) => [v, k]));
const ACTION_OPS = { mech_forward: 'forward', mech_back: 'back', mech_slash: 'punch', mech_laser: 'laser', mech_shield: 'shield', mech_charge: 'charge' };

/* ---------------- 亂數（固定種子） ---------------- */
export function rng(seed) { // mulberry32
  let a = (seed >>> 0) ^ 0x9e3779b9;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/* ---------------- Scratch 的值轉換規則 ---------------- */
const isWS = v => typeof v === 'string' && v.trim() === '';
export function toNum(v) {
  if (typeof v === 'number') return Number.isNaN(v) ? 0 : v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  const n = Number(v); return Number.isNaN(n) ? 0 : n;
}
export function toBool(v) {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'string') { const s = v.toLowerCase(); return !(s === '' || s === '0' || s === 'false'); }
  return Boolean(v);
}
const toStr = v => typeof v === 'number' ? (Number.isInteger(v) ? String(v) : String(Math.round(v * 1e10) / 1e10)) : String(v);
export function compare(a, b) {
  let n1 = Number(a), n2 = Number(b);
  if (n1 === 0 && isWS(a)) n1 = NaN; else if (n2 === 0 && isWS(b)) n2 = NaN;
  if (Number.isNaN(n1) || Number.isNaN(n2)) { const s1 = String(a).toLowerCase(), s2 = String(b).toLowerCase(); return s1 < s2 ? -1 : s1 > s2 ? 1 : 0; }
  return n1 - n2;
}

/* ---------------- 把 Scratch 作品編譯成精簡的程式樹 ---------------- */
// 只保留可以執行的部分；對手只拿得到這份程式樹，看不到原本的積木排列
const NOOP_CATS = ['motion_', 'looks_', 'sound_', 'pen_', 'music_', 'videoSensing_', 'text2speech_', 'translate_'];
const CAT_NAME = { motion_: '動作', looks_: '外觀', sound_: '音效', pen_: '畫筆', music_: '音樂', event_: '事件', sensing_: '偵測' };
export const HAT = { turn: 'mech_whenTurn', start: 'mech_whenStart', paint: 'mech_whenPaint' };

export function compileProject(project) {
  const pj = typeof project === 'string' ? JSON.parse(project) : project;
  const vars = {}, lists = {}, procs = {}, scripts = { turn: [], start: [], paint: [] }, msgs = {}, notes = [];
  const targets = (pj.targets || []).slice().sort((a, b) => (b.isStage ? 1 : 0) - (a.isStage ? 1 : 0));
  for (const t of targets) {
    for (const [id, v] of Object.entries(t.variables || {})) vars[id] = { name: String(v[0]), init: v[1] };
    for (const [id, v] of Object.entries(t.lists || {})) lists[id] = { name: String(v[0]), init: Array.isArray(v[1]) ? v[1].slice(0, 200) : [] };
  }
  const nameToVar = {}; Object.entries(vars).forEach(([id, v]) => { nameToVar[v.name] = nameToVar[v.name] || id; });
  const nameToList = {}; Object.entries(lists).forEach(([id, v]) => { nameToList[v.name] = nameToList[v.name] || id; });
  for (const t of targets) {
    const B = t.blocks || {};
    const get = id => (typeof id === 'string' && B[id] && !Array.isArray(B[id])) ? B[id] : null;
    const field = (b, f) => b.fields && b.fields[f] ? b.fields[f] : null;
    const varId = (fv, map) => fv ? (fv[1] && (map === nameToVar ? vars : lists)[fv[1]] ? fv[1] : map[fv[0]] || fv[1] || fv[0]) : null;
    const prim = p => {
      if (!Array.isArray(p)) return { v: '' };
      const [k, val, id] = p;
      if (k === 12) return { var: (id && vars[id]) ? id : (nameToVar[val] || id) };
      if (k === 13) return { listAll: (id && lists[id]) ? id : (nameToList[val] || id) };
      if (k >= 4 && k <= 8) return { v: val === '' ? '' : (isFinite(Number(val)) ? Number(val) : val) };
      return { v: val };
    };
    const input = (b, name, depth) => {
      const i = b.inputs && b.inputs[name];
      if (!i) return null;
      const v = i[1];
      if (Array.isArray(v)) return prim(v);
      const blk = get(v);
      if (!blk) return Array.isArray(i[2]) ? prim(i[2]) : null;
      return expr(v, depth + 1);
    };
    const menuVal = (b, name) => {
      const i = b.inputs && b.inputs[name]; if (!i) return null;
      if (Array.isArray(i[1])) return prim(i[1]);
      const blk = get(i[1]);
      if (blk && blk.shadow && blk.fields) { const f = Object.values(blk.fields)[0]; return { v: f ? f[0] : '' }; }
      return blk ? expr(i[1], 1) : null;
    };
    function expr(id, depth = 0) {
      const b = get(id); if (!b || depth > 60) return { v: '' };
      const o = b.opcode;
      if (b.shadow && b.fields) {
        if (o === 'math_number' || o === 'math_whole_number' || o === 'math_positive_number' || o === 'math_integer' || o === 'math_angle') { const n = field(b, 'NUM')[0]; return { v: isFinite(Number(n)) && n !== '' ? Number(n) : n }; }
        if (o === 'text') return { v: field(b, 'TEXT')[0] };
        if (o === 'colour_picker') return { v: field(b, 'COLOUR')[0] };
        const f = Object.values(b.fields)[0]; return { v: f ? f[0] : '' };
      }
      if (o === 'data_variable') return { var: varId(field(b, 'VARIABLE'), nameToVar) };
      if (o === 'data_listcontents') return { listAll: varId(field(b, 'LIST'), nameToList) };
      if (o === 'argument_reporter_string_number' || o === 'argument_reporter_boolean') return { arg: field(b, 'VALUE')[0], bool: o === 'argument_reporter_boolean' };
      const n = { o };
      const ins = {};
      for (const k of Object.keys(b.inputs || {})) {
        if (k.startsWith('SUBSTACK')) continue;
        ins[k] = o.startsWith('mech_') ? (menuVal(b, k) || { v: '' }) : (input(b, k, depth) || { v: '' });
      }
      const fs = {};
      for (const [k, v] of Object.entries(b.fields || {})) fs[k] = (k === 'VARIABLE') ? varId(v, nameToVar) : (k === 'LIST') ? varId(v, nameToList) : v[0];
      if (Object.keys(fs).length) n.f = fs;
      // 機甲積木的下拉選單是欄位：當成輸入值，直譯器統一用輸入讀
      if (o.startsWith('mech_')) for (const [k, v] of Object.entries(b.fields || {})) ins[k] = { v: v[0] };
      if (Object.keys(ins).length) n.i = ins;
      if (b.mutation && o === 'procedures_call') { n.proc = b.mutation.proccode; n.args = safeJSON(b.mutation.argumentids, []); }
      return n;
    }
    function stack(id, depth = 0) {
      const out = []; let cur = id, g = 0;
      while (cur && g++ < 2000) {
        const b = get(cur); if (!b) break;
        const n = expr(cur, depth);
        if (b.inputs && b.inputs.SUBSTACK) n.s1 = stack(b.inputs.SUBSTACK[1], depth + 1);
        if (b.inputs && b.inputs.SUBSTACK2) n.s2 = stack(b.inputs.SUBSTACK2[1], depth + 1);
        out.push(n); cur = b.next;
      }
      return out;
    }
    for (const [id, b] of Object.entries(B)) {
      if (!b || Array.isArray(b) || !b.topLevel) continue;
      const pos = [t.isStage ? -1 : 0, +b.y || 0, +b.x || 0];
      if (b.opcode === HAT.turn) scripts.turn.push({ pos, body: stack(b.next) });
      else if (b.opcode === HAT.start || b.opcode === 'event_whenflagclicked') scripts.start.push({ pos, body: stack(b.next) });
      else if (b.opcode === 'event_whenbroadcastreceived') { const m = String((field(b, 'BROADCAST_OPTION') || [''])[0]); (msgs[m] = msgs[m] || []).push({ pos, body: stack(b.next) }); }
      else if (b.opcode === HAT.paint) scripts.paint.push({ pos, body: stack(b.next) });
      else if (b.opcode === 'procedures_definition') {
        const proto = get(b.inputs && b.inputs.custom_block && b.inputs.custom_block[1]);
        if (!proto || !proto.mutation) continue;
        procs[proto.mutation.proccode] = { ids: safeJSON(proto.mutation.argumentids, []), names: safeJSON(proto.mutation.argumentnames, []), body: stack(b.next) };
      } else if (b.opcode && /^event_when/.test(b.opcode)) notes.push('這個「事件」積木在機甲裡不會被觸發，請改用「當回合開始」或「當綠旗被點擊」');
    }
  }
  for (const k of Object.keys(scripts)) scripts[k] = scripts[k].sort((a, b) => a.pos[0] - b.pos[0] || a.pos[1] - b.pos[1] || a.pos[2] - b.pos[2]).map(s => s.body);
  const order = a => a.sort((x, y) => x.pos[0] - y.pos[0] || x.pos[1] - y.pos[1] || x.pos[2] - y.pos[2]).map(z => z.body);
  for (const k of Object.keys(msgs)) msgs[k] = order(msgs[k]);
  const ir = { v: 1, vars, lists, procs, msgs, turn: scripts.turn, start: scripts.start, paint: scripts.paint };
  ir.stats = blockStats(ir);
  ir.notes = [...new Set(notes)];
  return ir;
}
function safeJSON(s, d) { try { return typeof s === 'string' ? JSON.parse(s) : (s || d); } catch (e) { return d; } }

// 作品摘要：用了哪些種類的積木、共幾塊（給教師後台與版本比較）
export function blockStats(ir) {
  const c = { total: 0, ops: {} };
  const walk = n => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) return n.forEach(walk);
    if (n.o) { c.total++; c.ops[n.o] = (c.ops[n.o] || 0) + 1; }
    if (n.i) Object.values(n.i).forEach(walk);
    if (n.s1) walk(n.s1); if (n.s2) walk(n.s2);
  };
  walk(ir.turn); walk(ir.start); Object.values(ir.procs || {}).forEach(p => walk(p.body)); Object.values(ir.msgs || {}).forEach(walk);
  const has = re => Object.keys(c.ops).some(k => re.test(k));
  c.concepts = { 順序: c.total > 0, 重複: has(/^control_(repeat|forever|repeat_until)/), 如果: has(/^control_if$/), 如果否則: has(/^control_if_else/), 條件組合: has(/^operator_(and|or|not)/), 變數: has(/^data_(set|change)variable/), 清單: has(/^data_.*list/), 自訂積木: has(/^procedures_call/), 廣播: has(/^event_broadcast/) };
  c.hats = { turn: (ir.turn || []).length, start: (ir.start || []).length };
  return c;
}

/* ---------------- 直譯器 ---------------- */
class Stop extends Error { constructor(kind) { super(kind); this.kind = kind; } }

export class Brain {
  // ir：compileProject 的結果；或 { npc: fn } 電腦機甲
  constructor(ir, seed) {
    this.ir = ir; this.rand = rng(seed || 1); this.err = null; this.warn = null;
  }
  resetRound(seed) {
    this.rand = rng(seed); this.mem = {}; this.lmem = {};
    const ir = this.ir; if (!ir || ir.npc) { this.npcMem = {}; return; }
    for (const [id, v] of Object.entries(ir.vars || {})) this.mem[id] = v.init;
    for (const [id, v] of Object.entries(ir.lists || {})) this.lmem[id] = v.init.slice();
    this.ctx = null; this.act = null; this.say = null; this.steps = 0;
    this.err = null;
    for (const s of ir.start || []) this.runScript(s, null, 'start');
    this.startSteps = this.steps;
  }
  // 決定這回合的動作；ctx 是這台機甲看到的戰場
  decide(ctx) {
    this.ctx = ctx; this.act = null; this.say = null; this.steps = 0; this.err = null; this.warn = null;
    if (this.ir && this.ir.npc) { const r = this.ir.npc(ctx, this.npcMem, this.rand); this.act = r.act || 'idle'; this.say = r.say || null; this.steps = 3; return this.result(); }
    this.halt = false;
    for (const s of this.ir.turn || []) { if (this.act || this.halt) break; this.runScript(s, null, 'turn'); }
    return this.result();
  }
  result() { return { act: this.act || 'idle', say: this.say, steps: this.steps, err: this.err, warn: this.warn }; }
  runScript(body, frame, phase) {
    try { this.exec(body, frame || { args: {} }, phase); }
    catch (e) {
      if (e instanceof Stop) { if (e.kind === 'limit') this.err = `程式在一回合裡跑超過 ${RULES.STEP_LIMIT} 步，被強制停下（是不是有停不下來的迴圈？）`; return; }
      this.err = '程式出錯：' + (e && e.message || e);
    }
  }
  tick() { if (++this.steps > RULES.STEP_LIMIT) throw new Stop('limit'); }
  exec(list, fr, phase) {
    for (const n of list) {
      if (this.act && phase === 'turn') throw new Stop('act');
      this.run(n, fr, phase);
    }
  }
  run(n, fr, phase) {
    this.tick();
    const o = n.o, I = n.i || {}, ev = k => this.ev(I[k], fr);
    if (ACTION_OPS[o]) { if (phase === 'turn') { this.act = ACTION_OPS[o]; throw new Stop('act'); } return; }
    switch (o) {
      case 'mech_say': this.say = toStr(ev('TEXT')).slice(0, 40); return;
      case 'control_if': if (toBool(ev('CONDITION'))) this.exec(n.s1 || [], fr, phase); return;
      case 'control_if_else': this.exec(toBool(ev('CONDITION')) ? (n.s1 || []) : (n.s2 || []), fr, phase); return;
      case 'control_repeat': { const k = Math.round(toNum(ev('TIMES'))); for (let j = 0; j < k; j++) { this.exec(n.s1 || [], fr, phase); this.tick(); } return; }
      case 'control_repeat_until': { let g = 0; while (!toBool(ev('CONDITION'))) { this.exec(n.s1 || [], fr, phase); this.tick(); if (++g > 10000) break; } return; }
      case 'control_while': { let g = 0; while (toBool(ev('CONDITION'))) { this.exec(n.s1 || [], fr, phase); this.tick(); if (++g > 10000) break; } return; }
      case 'control_forever': for (;;) { this.exec(n.s1 || [], fr, phase); this.tick(); }
      case 'control_stop': { const opt = String(n.f && n.f.STOP_OPTION || ''); if (opt === 'all') this.halt = true; throw new Stop(opt === 'other scripts in sprite' ? 'noop' : 'stop'); }
      case 'event_broadcast': case 'event_broadcastandwait': {
        const m = toStr(ev('BROADCAST_INPUT')), L = (this.ir.msgs || {})[m] || [];
        if ((fr.depth || 0) > 20) throw new Stop('limit');
        for (const body of L) { if (this.halt) break; try { this.exec(body, { args: {}, depth: (fr.depth || 0) + 1 }, phase); } catch (e) { if (!(e instanceof Stop) || (e.kind !== 'stop' && e.kind !== 'noop')) throw e; if (this.halt) throw e; } if (this.act && phase === 'turn') throw new Stop('act'); }
        return;
      }
      case 'motion_movesteps': { const k = toNum(ev('STEPS')); if (phase === 'turn' && k !== 0) { this.act = k > 0 ? 'forward' : 'back'; throw new Stop('act'); } return; }
      case 'looks_say': case 'looks_sayforsecs': case 'looks_think': case 'looks_thinkforsecs': this.say = toStr(ev('MESSAGE')).slice(0, 40); return;
      case 'control_wait': case 'control_wait_until': return;
      case 'data_setvariableto': this.mem[n.f.VARIABLE] = this.ev(I.VALUE, fr); return;
      case 'data_changevariableby': this.mem[n.f.VARIABLE] = toNum(this.mem[n.f.VARIABLE]) + toNum(ev('VALUE')); return;
      case 'data_showvariable': case 'data_hidevariable': case 'data_showlist': case 'data_hidelist': return;
      case 'data_addtolist': { const L = this.list(n); if (L.length < 200) L.push(ev('ITEM')); return; }
      case 'data_deleteoflist': { const L = this.list(n), x = ev('INDEX'); if (x === 'all') { L.length = 0; return; } const k = this.idx(x, L.length); if (k) L.splice(k - 1, 1); return; }
      case 'data_deletealloflist': this.list(n).length = 0; return;
      case 'data_insertatlist': { const L = this.list(n), k = this.idx(ev('INDEX'), L.length + 1); if (k && L.length < 200) L.splice(k - 1, 0, ev('ITEM')); return; }
      case 'data_replaceitemoflist': { const L = this.list(n), k = this.idx(ev('INDEX'), L.length); if (k) L[k - 1] = ev('ITEM'); return; }
      case 'procedures_call': {
        const p = this.ir.procs[n.proc]; if (!p) return;
        if ((fr.depth || 0) > 30) throw new Stop('limit');
        const args = {}; p.ids.forEach((id, j) => { args[p.names[j]] = this.ev((n.i || {})[id], fr); });
        try { this.exec(p.body, { args, depth: (fr.depth || 0) + 1 }, phase); } catch (e) { if (!(e instanceof Stop) || e.kind !== 'stop') throw e; }
        return;
      }
    }
    if (o && o.startsWith('mech_set')) { if (phase === 'paint') this.paintSet(n, fr); return; }
    if (o && NOOP_CATS.some(p => o.startsWith(p))) { const c = NOOP_CATS.find(p => o.startsWith(p)); this.warn = this.warn || `「${CAT_NAME[c] || c}」積木在機甲裡沒有作用`; return; }
    if (o && /^(event_|sensing_)/.test(o)) { this.warn = this.warn || `「${CAT_NAME[o.slice(0, o.indexOf('_') + 1)]}」積木在機甲裡沒有作用`; return; }
    // 其他報告積木被當成指令放：算一下就好
    this.ev(n, fr);
  }
  list(n) { const id = n.f && n.f.LIST; return this.lmem[id] || (this.lmem[id] = []); }
  idx(x, len) { if (x === 'last') return len || 0; if (x === 'random' || x === 'any') return len ? 1 + Math.floor(this.rand() * len) : 0; const k = Math.floor(toNum(x)); return k >= 1 && k <= len ? k : 0; }
  ev(e, fr) {
    if (!e) return '';
    if ('v' in e) return e.v;
    if ('var' in e) return e.var in this.mem ? this.mem[e.var] : 0;
    if ('arg' in e) return e.arg in (fr.args || {}) ? fr.args[e.arg] : (e.bool ? false : 0);
    if ('listAll' in e) { const L = this.lmem[e.listAll] || []; return L.every(x => String(x).length === 1) ? L.join('') : L.join(' '); }
    this.tick();
    const o = e.o, I = e.i || {}, a = k => this.ev(I[k], fr), C = this.ctx || {};
    switch (o) {
      case 'operator_add': return toNum(a('NUM1')) + toNum(a('NUM2'));
      case 'operator_subtract': return toNum(a('NUM1')) - toNum(a('NUM2'));
      case 'operator_multiply': return toNum(a('NUM1')) * toNum(a('NUM2'));
      case 'operator_divide': return toNum(a('NUM1')) / toNum(a('NUM2'));
      case 'operator_mod': { const n = toNum(a('NUM1')), m = toNum(a('NUM2')); let r = n % m; if (r / m < 0) r += m; return r; }
      case 'operator_round': return Math.round(toNum(a('NUM')));
      case 'operator_random': {
        const x = a('FROM'), y = a('TO'), lo = Math.min(toNum(x), toNum(y)), hi = Math.max(toNum(x), toNum(y));
        const isInt = v => typeof v === 'number' ? Number.isInteger(v) : !String(v).includes('.');
        if (isInt(x) && isInt(y)) return lo + Math.floor(this.rand() * (hi - lo + 1));
        return this.rand() * (hi - lo) + lo;
      }
      case 'operator_gt': return compare(a('OPERAND1'), a('OPERAND2')) > 0;
      case 'operator_lt': return compare(a('OPERAND1'), a('OPERAND2')) < 0;
      case 'operator_equals': return compare(a('OPERAND1'), a('OPERAND2')) === 0;
      case 'operator_and': return toBool(a('OPERAND1')) && toBool(a('OPERAND2'));
      case 'operator_or': return toBool(a('OPERAND1')) || toBool(a('OPERAND2'));
      case 'operator_not': return !toBool(a('OPERAND'));
      case 'operator_join': return toStr(a('STRING1')) + toStr(a('STRING2'));
      case 'operator_letter_of': { const s = toStr(a('STRING')), k = toNum(a('LETTER')) - 1; return k >= 0 && k < s.length ? s[k] : ''; }
      case 'operator_length': return toStr(a('STRING')).length;
      case 'operator_contains': return toStr(a('STRING1')).toLowerCase().includes(toStr(a('STRING2')).toLowerCase());
      case 'operator_mathop': {
        const n = toNum(a('NUM')), f = String(e.f && e.f.OPERATOR || '').toLowerCase();
        const r = { abs: Math.abs(n), floor: Math.floor(n), ceiling: Math.ceil(n), sqrt: Math.sqrt(n), sin: Math.sin(n * Math.PI / 180), cos: Math.cos(n * Math.PI / 180), tan: Math.tan(n * Math.PI / 180), asin: Math.asin(n) * 180 / Math.PI, acos: Math.acos(n) * 180 / Math.PI, atan: Math.atan(n) * 180 / Math.PI, ln: Math.log(n), log: Math.log10(n), 'e ^': Math.exp(n), '10 ^': Math.pow(10, n) }[f];
        return r === undefined ? 0 : r;
      }
      case 'data_itemoflist': { const L = this.list(e), k = this.idx(a('INDEX'), L.length); return k ? L[k - 1] : ''; }
      case 'data_itemnumoflist': { const L = this.list(e), x = a('ITEM'); const k = L.findIndex(y => compare(y, x) === 0); return k + 1; }
      case 'data_lengthoflist': return this.list(e).length;
      case 'data_listcontainsitem': { const L = this.list(e), x = a('ITEM'); return L.some(y => compare(y, x) === 0); }
      // 機甲偵測
      case 'mech_distance': return C.dist;
      case 'mech_myHp': return C.myHp;
      case 'mech_enemyHp': return C.enHp;
      case 'mech_myEnergy': return C.myEn;
      case 'mech_enemyEnergy': return C.enEn;
      case 'mech_enemyLast': return ACT_NAME[C.enLast] || '無';
      case 'mech_myLast': return ACT_NAME[C.myLast] || '無';
      case 'mech_turn': return C.turn;
      case 'mech_round': return C.round;
      case 'mech_myPos': case 'motion_xposition': return C.behind;
      case 'mech_enemyPos': return C.enBehind;
      case 'mech_lastTaken': return C.lastTaken || 0;
      case 'mech_lastDealt': return C.lastDealt || 0;
      case 'mech_myWins': return C.myWins || 0;
      case 'mech_enemyWins': return C.enWins || 0;
      case 'sensing_timer': return C.turn;
      case 'mech_behind': return C.behind;
      case 'mech_orbDistance': return C.orb == null ? 0 : C.orb;
      case 'mech_hasOrb': return C.orb != null;
      case 'mech_inSlash': return C.dist <= RULES.SLASH_RANGE;
      case 'mech_inLaser': return C.dist <= RULES.LASER_RANGE;
      case 'mech_enemyDid': return C.enLast === ACT_BY_NAME[toStr(a('ACT'))];
      case 'mech_enemyShielding': return false;
    }
    if (o && o.startsWith('mech_menu_')) return e.f ? Object.values(e.f)[0] : '';
    if (o && (o.startsWith('sensing_') || o.startsWith('motion_') || o.startsWith('looks_') || o.startsWith('sound_'))) { this.warn = this.warn || '有些偵測或動作積木在機甲裡沒有作用'; return 0; }
    return '';
  }
  // 外觀工坊
  paint() {
    this.look = {}; this.steps = 0; this.err = null; this.mem = {}; this.lmem = {};
    for (const [id, v] of Object.entries(this.ir.vars || {})) this.mem[id] = v.init;
    for (const [id, v] of Object.entries(this.ir.lists || {})) this.lmem[id] = v.init.slice();
    this.ctx = { dist: 6, myHp: RULES.HP, enHp: RULES.HP, myEn: RULES.EN_START, enEn: RULES.EN_START, turn: 1, round: 1, behind: 2, orb: null };
    for (const s of this.ir.paint || []) this.runScript(s, null, 'paint');
    return { look: this.look, err: this.err };
  }
  paintSet(n, fr) {
    const I = n.i || {}, a = k => this.ev(I[k], fr), L = this.look;
    const hex = v => { const s = toStr(v).trim(); return /^#[0-9a-f]{6}$/i.test(s) ? s.toLowerCase() : null; };
    switch (n.o) {
      case 'mech_setColor': { const part = PART_KEYS[toStr(a('PART'))]; const c = hex(a('COLOR')); if (part && c) L[part] = c; if (part === 'glow' && c && !L.saber) L.saber = c; return; }
      case 'mech_setAntenna': L.antenna = toStr(a('KIND')); return;
      case 'mech_setShoulder': L.shoulder = Math.max(0.8, Math.min(1.3, toNum(a('SIZE')) / 100)); return;
      case 'mech_setWings': L.wings = toStr(a('ONOFF')) !== '收起'; return;
      case 'mech_setFinish': L.finish = toStr(a('KIND')); return;
      case 'mech_setSpikes': L.spikes = toStr(a('ONOFF')) === '裝上'; return;
      case 'mech_setVisor': L.visor = toStr(a('ONOFF')) === '裝上'; return;
      case 'mech_setName': L.name = toStr(a('TEXT')).slice(0, 12); return;
    }
  }
}
export const PART_KEYS = { 主裝甲: 'armor', 配色: 'accent', 飾條: 'trim', 骨架: 'frame', 光芒: 'glow', 光劍: 'saber', 眼睛: 'eyes' };

/* ---------------- 對戰 ---------------- */
// a, b：{ ir } 或 { npc: 電腦機甲代號 }；seed：整數
export function battle(a, b, seed) {
  const R = RULES, rnd = rng(seed);
  const brains = [a, b].map((s, i) => new Brain(s.npc ? { npc: NPCS[s.npc].fn } : s.ir, seed * 7 + i));
  const rounds = []; const wins = [0, 0]; const stepsSum = [0, 0]; let turnsSum = 0;
  for (let r = 0; r < R.MAX_ROUNDS && wins[0] < R.ROUNDS_TO_WIN && wins[1] < R.ROUNDS_TO_WIN; r++) {
    const rs = 1 + Math.floor(rnd() * 1e9);
    brains.forEach((br, i) => br.resetRound(rs + i * 101));
    const P = [0, 1].map(i => ({ pos: R.START[i], hp: R.HP, en: R.EN_START, last: null }));
    const round = { start: [P[0].pos, P[1].pos], max_hp: [R.HP, R.HP], en_max: R.EN_MAX, turns: [], init_err: brains.map(br => br.err || null) };
    let orb = null; const orbR = rng(rs ^ 0x5bd1e995); const rSteps = [0, 0];
    for (let t = 1; t <= R.MAX_TURNS; t++) {
      if (orb === null && t % R.ORB_EVERY === 0) { const free = []; for (let c = 1; c < R.CELLS; c++) if (Math.round(P[0].pos) !== c && Math.round(P[1].pos) !== c) free.push(c); orb = free[Math.floor(orbR() * free.length)]; }
      const dist = Math.round(P[1].pos - P[0].pos);
      const dec = [0, 1].map(i => {
        const me = P[i], en = P[1 - i], dir = i === 0 ? 1 : -1;
        const behind = Math.round(i === 0 ? me.pos : R.CELLS - me.pos);
        const orbRel = orb === null ? null : Math.round((orb - me.pos) * dir);
        const enBehind = Math.round(i === 0 ? R.CELLS - en.pos : en.pos);
        return brains[i].decide({ dist, myHp: me.hp, enHp: en.hp, myEn: me.en, enEn: en.en, enLast: en.last, myLast: me.last, turn: t, round: r + 1, behind, enBehind, orb: orbRel, lastTaken: me.taken || 0, lastDealt: en.taken || 0, myWins: wins[i], enWins: wins[1 - i] });
      });
      const out = [0, 1].map(i => ({ act: dec[i].act, steps: dec[i].steps, err: dec[i].err || dec[i].warn || null, say: dec[i].say, dmg: 0, hit: null, note: null }));
      dec.forEach((d, i) => { rSteps[i] += d.steps; });
      // 1. 能量
      const ok = [true, true];
      [0, 1].forEach(i => {
        const a = out[i].act, p = P[i];
        if (a === 'laser') { if (p.en >= R.LASER_COST) p.en -= R.LASER_COST; else { ok[i] = false; out[i].note = '能量不足'; } }
        if (a === 'shield') { if (p.en >= R.SHIELD_COST) p.en -= R.SHIELD_COST; else { ok[i] = false; out[i].note = '能量不足'; } }
      });
      // 2. 移動（前進＝朝對手；兩台不能重疊，被擠到時各退半格；撞牆就停住）
      const mv = [0, 1].map(i => out[i].act === 'forward' ? 1 : out[i].act === 'back' ? -1 : 0);
      P[0].pos = Math.max(0, Math.min(R.CELLS, P[0].pos + mv[0]));
      P[1].pos = Math.max(0, Math.min(R.CELLS, P[1].pos - mv[1]));
      if (P[1].pos - P[0].pos < 1) {
        const need = 1 - (P[1].pos - P[0].pos);
        if (mv[0] > 0 && mv[1] > 0) { P[0].pos -= need / 2; P[1].pos += need / 2; }
        else if (mv[0] > 0) P[0].pos -= need; else P[1].pos += need;
      }
      // 3. 撿能量球
      let got = null;
      if (orb !== null) { const on = [0, 1].filter(i => Math.abs(P[i].pos - orb) < 0.6); if (on.length === 1) { got = on[0]; P[got].en = Math.min(R.EN_MAX, P[got].en + R.ORB_GAIN); orb = null; } }
      // 4. 攻擊（用移動後的距離）
      const d2 = Math.round(P[1].pos - P[0].pos);
      const shieldOn = [0, 1].map(i => out[i].act === 'shield' && ok[i]);
      const dmg = [0, 0];
      [0, 1].forEach(i => {
        const a = out[i].act, j = 1 - i;
        if (a !== 'punch' && a !== 'laser') return;
        if (!ok[i]) { out[i].hit = out[i].hit || 'miss'; return; }
        const range = a === 'punch' ? R.SLASH_RANGE : R.LASER_RANGE;
        if (d2 > range) { out[i].hit = out[i].hit || 'miss'; out[i].note = out[i].note || (a === 'punch' ? '太遠了砍不到' : '超出雷射射程'); return; }
        if (shieldOn[j]) { out[j].hit = 'blocked'; if (a === 'punch') { dmg[i] += R.RECOIL; out[i].hit = 'recoil'; out[j].hit = 'parry'; } return; }
        let k = a === 'punch' ? R.SLASH_DMG : R.LASER_DMG;
        if (out[j].act === 'charge') { k += R.CHARGE_WEAK; out[j].fx = 'crit'; }
        dmg[j] += k; if (out[j].hit !== 'recoil') out[j].hit = a === 'laser' ? 'laser' : 'punch';
      });
      [0, 1].forEach(i => { P[i].raw = P[i].hp - dmg[i]; P[i].hp = Math.max(0, P[i].raw); out[i].dmg = dmg[i]; P[i].taken = dmg[i]; });
      // 5. 充能
      [0, 1].forEach(i => { if (out[i].act === 'charge') P[i].en = Math.min(R.EN_MAX, P[i].en + R.CHARGE_GAIN); });
      [0, 1].forEach(i => { P[i].last = out[i].act; });
      round.turns.push({ p: out.map((o, i) => ({ ...o, pos: P[i].pos, hp: P[i].hp, en: P[i].en })), orb, got });
      if (P[0].hp === 0 || P[1].hp === 0) break;
    }
    // 判定這一局
    let w, by = 'ko';
    const fin = [0, 1].map(i => P[i].hp > 0 ? P[i].hp : (P[i].raw ?? 0));
    if (fin[0] !== fin[1]) { w = fin[0] > fin[1] ? 0 : 1; if (P[0].hp && P[1].hp) by = 'hp'; else if (!P[0].hp && !P[1].hp) by = 'double'; }
    else if (rSteps[0] !== rSteps[1]) { w = rSteps[0] < rSteps[1] ? 0 : 1; by = 'steps'; }
    else { w = rnd() < 0.5 ? 0 : 1; by = 'coin'; }
    round.winner = w; round.by = by; wins[w]++; rounds.push(round);
    stepsSum[0] += rSteps[0]; stepsSum[1] += rSteps[1]; turnsSum += round.turns.length;
  }
  const winner = wins[0] > wins[1] ? 0 : 1;
  return { ok: true, rounds, winner, wins, avg_steps: stepsSum.map(s => Math.round(s / Math.max(1, turnsSum) * 10) / 10) };
}

/* ---------------- 電腦機甲 ---------------- */
// fn(ctx, mem, rand) -> { act, say }
export const NPCS = {
  t1: { name: '沙包 T-1', desc: '訓練用機甲', palette: 'crimson', fn: (c, m, r) => {
    if (c.dist > 1) return { act: r() < 0.5 ? 'forward' : 'idle' };
    return { act: r() < 0.4 ? 'punch' : 'idle' };
  } },
  rush: { name: '衝鋒 阿衝', desc: '只會往前衝', palette: 'crimson', fn: (c) => {
    if (c.dist > 1) return { act: 'forward', say: c.turn === 1 ? '衝啊！' : null };
    return { act: 'punch' };
  } },
  sniper: { name: '遠鷹', desc: '保持距離用雷射', palette: 'crimson', fn: (c) => {
    if (c.dist <= 1) return { act: c.myEn >= 1 && c.enLast === 'punch' ? 'shield' : 'punch' };
    if (c.dist <= 3 && c.behind > 0) return { act: 'back' };
    if (c.myEn >= 2 && c.dist <= 6) return { act: 'laser' };
    if (c.dist > 6) return { act: 'forward' };
    return { act: 'charge' };
  } },
  shield: { name: '鐵壁 阿盾', desc: '看到攻擊就開盾', palette: 'crimson', fn: (c) => {
    if (c.dist <= 1 && (c.enLast === 'punch' || c.enLast === 'laser') && c.myEn >= 1) return { act: 'shield' };
    if (c.dist > 1 && c.enLast === 'laser' && c.myEn >= 1 && c.enEn >= 2) return { act: 'shield' };
    if (c.dist > 2 && c.myEn < 3) return { act: 'charge' };
    if (c.dist > 1) return { act: 'forward' };
    return { act: 'punch' };
  } },
  reader: { name: '讀心者', desc: '會針對你上一招', palette: 'crimson', fn: (c, m) => {
    m.seen = m.seen || {}; if (c.enLast) m.seen[c.enLast] = (m.seen[c.enLast] || 0) + 1;
    const fav = Object.entries(m.seen).sort((a, b) => b[1] - a[1])[0];
    const f = fav && fav[0];
    if (f === 'punch' && c.dist <= 2) return c.myEn >= 1 ? { act: 'shield', say: '我看穿你了' } : { act: 'back' };
    if (f === 'laser' && c.dist > 1) return { act: 'forward' };
    if (c.dist <= 1) return { act: 'punch' };
    if (c.myEn >= 2 && c.dist <= 6 && c.enLast === 'charge') return { act: 'laser' };
    if (c.myEn < 2) return { act: 'charge' };
    return { act: 'forward' };
  } },
  gale: { name: '疾風', desc: '會搶能量球', palette: 'crimson', fn: (c) => {
    if (c.orb !== null && c.orb !== 0 && Math.abs(c.orb) <= 4) return { act: c.orb > 0 ? 'forward' : 'back' };
    if (c.dist <= 1) return c.enHp <= 3 || c.myEn === 0 ? { act: 'punch' } : { act: c.enLast === 'punch' ? 'shield' : 'punch' };
    if (c.myEn >= 4 && c.dist <= 6) return { act: 'laser' };
    if (c.myEn < 2) return { act: 'charge' };
    return { act: c.dist > 3 ? 'forward' : 'laser' };
  } },
  brute: { name: '狂戰士', desc: '能量滿了就猛攻', palette: 'crimson', fn: (c) => {
    if (c.dist <= 1) return { act: 'punch' };
    if (c.myEn >= 2 && c.dist <= 4) return { act: 'laser' };
    if (c.myEn < 2 && c.dist > 3) return { act: 'charge' };
    return { act: 'forward' };
  } },
};
// 訓練場的順序；打贏一關就裝上一個零件（只有外觀，不影響能力）
export const TRAINING = [
  { npc: 't1', slot: 'sensor', part: '頭部雷達', tip: '先前進，靠近了再揮劍。把順序排好就能打贏。' },
  { npc: 'rush', slot: 'weapon', part: '光劍', tip: '阿衝跟你一樣一直往前衝。開場時距離還很遠，可以先用雷射打它一下。' },
  { npc: 'shield', slot: 'armor', part: '護甲', tip: '阿盾看到你攻擊就開盾。對手剛揮劍時，你也可以開護盾反擊。' },
  { npc: 'reader', slot: 'thrust', part: '推進器', tip: '讀心者會記住你最常用的招式。試試看用變數記下自己的狀況。' },
  { npc: 'sniper', slot: 'core', part: '核心', tip: '遠鷹會一直往後退，退到牆邊就沒地方逃了。' },
  { npc: 'gale', slot: 'energy', part: '能源', tip: '疾風會搶能量球。你也可以偵測能量球在哪裡！' },
];
// 訓練關卡要「真的贏」：至少有一局不是靠抽籤贏的
export const clearWin = res => res.winner === 0 && res.rounds.some(r => r.winner === 0 && r.by !== 'coin');
