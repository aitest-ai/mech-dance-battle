// 用程式組出 Scratch 3 作品（起始作品與測試都用這個）。
//   build(b => [ b.hat([ b.repeat(4, [ b.pose(1), b.wait(1) ]) ]) ])
let n = 0;
export function build(make) {
  const blocks = {}, vars = {}, broadcasts = {};
  const id = p => `${p}_${(++n).toString(36)}`;
  const B = (opcode, o = {}) => { const k = id(opcode.split('_')[1] || 'b'); blocks[k] = { opcode, next: null, parent: null, inputs: o.inputs || {}, fields: o.fields || {}, shadow: false, topLevel: false, ...(o.mutation ? { mutation: o.mutation } : {}) }; return k; };
  const val = v => (typeof v === 'string' && blocks[v]) ? v : null;               // v 是另一塊積木的 id
  const num = (k, name, v) => { const c = val(v); if (c) { blocks[k].inputs[name] = [3, c, [4, '1']]; blocks[c].parent = k; } else blocks[k].inputs[name] = [1, [4, String(v)]]; return k; };
  const link = (parent, ids) => { let prev = parent; ids.forEach(k => { blocks[k].parent = prev; if (prev) blocks[prev].next = blocks[prev].next ?? k; prev = k; }); };
  const chain = ids => { ids.forEach((k, i) => { if (i) { blocks[ids[i - 1]].next = k; blocks[k].parent = ids[i - 1]; } }); return ids[0]; };
  const sub = (k, name, ids) => { if (ids && ids.length) { chain(ids); blocks[k].inputs[name] = [2, ids[0]]; blocks[ids[0]].parent = k; } return k; };
  let y = 40;
  const top = (k, ids, x = 40) => { Object.assign(blocks[k], { topLevel: true, x, y: x === 40 ? y : 40 }); if (x !== 40) { if (ids.length) { chain(ids); blocks[k].next = ids[0]; blocks[ids[0]].parent = k; } return k; } y += 60 + 56 * count(ids); if (ids.length) { chain(ids); blocks[k].next = ids[0]; blocks[ids[0]].parent = k; } return k; };
  const count = ids => ids.reduce((s, k) => { let c = 1; for (const i of Object.values(blocks[k].inputs)) if (i[0] === 2) { let cur = i[1]; const list = []; while (cur) { list.push(cur); cur = blocks[cur].next; } c += count(list) + 0.5; } return s + c; }, 0);
  const varRef = name => { const vid = Object.keys(vars).find(k => vars[k][0] === name) || (() => { const k = id('var'); vars[k] = [name, 0]; return k; })(); return [name, vid]; };
  const msg = name => { const mid = Object.keys(broadcasts).find(k => broadcasts[k] === name) || (() => { const k = id('msg'); broadcasts[k] = name; return k; })(); return [name, mid]; };
  const b = {
    hat: ids => top(B('dance_whenMusic'), ids),
    all: ids => top(B('dance_whenAll'), ids),
    mine: ids => top(B('dance_whenMine'), ids),
    flag: ids => top(B('event_whenflagclicked'), ids),
    when: (name, ids) => top(B('event_whenbroadcastreceived', { fields: { BROADCAST_OPTION: msg(name) } }), ids),
    hit: (beat, step) => num(num(B('dance_hit'), 'BEAT', beat), 'STEP', step),
    gest: g => num(B('dance_gest'), 'GEST', g),
    pose: step => num(B('dance_pose'), 'STEP', step),
    wait: beats => num(B('dance_wait'), 'BEATS', beats),
    waitSec: s => num(B('control_wait'), 'DURATION', s),
    feet: kind => B('dance_feet', { fields: { KIND: [kind, null] } }),
    fx: kind => B('dance_fx', { fields: { KIND: [kind, null] } }),
    def: (name, ids) => { const k = top(B('procedures_definition'), ids); const pr = B('procedures_prototype', { mutation: { tagName: 'mutation', children: [], proccode: name, argumentids: '[]', argumentnames: '[]', argumentdefaults: '[]', warp: 'false' } }); blocks[pr].shadow = true; blocks[pr].parent = k; blocks[k].inputs.custom_block = [1, pr]; return k; },
    call: name => B('procedures_call', { mutation: { tagName: 'mutation', children: [], proccode: name, argumentids: '[]', warp: 'false' } }),
    paint: ids => top(B('mechlook_whenPaint'), ids, 420),
    color: (part, hex) => { const k = B('mechlook_setColor', { fields: { PART: [part, null] } }); blocks[k].inputs.COLOR = [1, [9, hex]]; return k; },
    name: text => { const k = B('mechlook_setName'); blocks[k].inputs.TEXT = [1, [10, text]]; return k; },
    repeat: (times, ids) => sub(num(B('control_repeat'), 'TIMES', times), 'SUBSTACK', ids),
    forever: ids => sub(B('control_forever'), 'SUBSTACK', ids),
    iff: (cond, ids, els) => { const k = B(els ? 'control_if_else' : 'control_if'); blocks[k].inputs.CONDITION = [2, cond]; blocks[cond].parent = k; sub(k, 'SUBSTACK', ids); if (els) sub(k, 'SUBSTACK2', els); return k; },
    set: (name, v) => { const k = B('data_setvariableto', { fields: { VARIABLE: varRef(name) } }); const c = val(v); if (c) { blocks[k].inputs.VALUE = [3, c, [10, '0']]; blocks[c].parent = k; } else blocks[k].inputs.VALUE = [1, [10, String(v)]]; return k; },
    change: (name, v) => num(B('data_changevariableby', { fields: { VARIABLE: varRef(name) } }), 'VALUE', v),
    v: name => B('data_variable', { fields: { VARIABLE: varRef(name) } }),
    op: (opcode, a, c) => { const k = B('operator_' + opcode), [x, z] = /^(gt|lt|equals)$/.test(opcode) ? ['OPERAND1', 'OPERAND2'] : ['NUM1', 'NUM2']; num(k, x, a); num(k, z, c); return k; },
    beat: () => B('dance_beat'), beats: () => B('dance_beats'), bpm: () => B('dance_bpm'),
    broadcast: (name, wait) => { const k = B(wait ? 'event_broadcastandwait' : 'event_broadcast'); blocks[k].inputs.BROADCAST_INPUT = [1, [11, ...msg(name)]]; return k; },
    // 任何積木：n = 數字輸入、s = 文字輸入、m = 下拉選單輸入 { 輸入名: [選單積木, 欄位, 值] }、f = 欄位、c = 條件、sub = 裡面的積木
    blk: (opcode, { n: ns = {}, s = {}, m = {}, f = {}, c, sub: inner } = {}) => {
      const k = B(opcode, { fields: Object.fromEntries(Object.entries(f).map(([a, v]) => [a, [v, null]])) });
      for (const [a, v] of Object.entries(ns)) num(k, a, v); for (const [a, v] of Object.entries(s)) { const r = val(v); if (r) { blocks[k].inputs[a] = [3, r, [10, '']]; blocks[r].parent = k; } else blocks[k].inputs[a] = [1, [10, String(v)]]; }
      for (const [a, [op, fd, v]] of Object.entries(m)) { const x = B(op, { fields: { [fd]: [String(v), null] } }); blocks[x].shadow = true; blocks[x].parent = k; blocks[k].inputs[a] = [1, x]; }
      if (c) { blocks[k].inputs.CONDITION = [2, c]; blocks[c].parent = k; } return inner ? sub(k, 'SUBSTACK', inner) : k;
    },
    head: (opcode, ids, f = {}) => top(B(opcode, { fields: Object.fromEntries(Object.entries(f).map(([a, v]) => [a, [v, null]])) }), ids),
    stop: () => B('control_stop', { fields: { STOP_OPTION: ['this script', null] }, mutation: { tagName: 'mutation', children: [], hasnext: 'false' } }),
  };
  make(b);
  const BLANK = { name: '空白', bitmapResolution: 1, dataFormat: 'svg', assetId: 'cd21514d0531fdffb22204e0ec5ed84a', md5ext: 'cd21514d0531fdffb22204e0ec5ed84a.svg', rotationCenterX: 240, rotationCenterY: 180 };
  return {
    targets: [
      { isStage: true, name: 'Stage', variables: vars, lists: {}, broadcasts, blocks: {}, comments: {}, currentCostume: 0, costumes: [BLANK], sounds: [], volume: 100, layerOrder: 0, tempo: 60, videoTransparency: 50, videoState: 'off', textToSpeechLanguage: null },
      { isStage: false, name: '機甲', variables: {}, lists: {}, broadcasts: {}, blocks, comments: {}, currentCostume: 0, costumes: [{ ...BLANK, rotationCenterX: 0, rotationCenterY: 0 }], sounds: [], volume: 100, layerOrder: 1, visible: true, x: 0, y: 0, size: 100, direction: 90, draggable: false, rotationStyle: 'all around' },
    ],
    monitors: [], extensions: ['dance', 'team', 'mechlook', 'music'], meta: { semver: '3.0.0', vm: '0.2.0', agent: 'scratch-mech-lab-dance' },
  };
}

// 學生第一次打開看到的程式：舞步 1、2 輪流，重複 4 次（共 8 拍），後半首留給學生自己編；右邊是機甲的顏色
export const starterProject = () => build(b => {
  b.hat([b.repeat(4, [b.pose(1), b.wait(1), b.pose(2), b.wait(1)])]);
  b.paint([b.color('主裝甲', '#c9d2dc'), b.color('配色', '#d63f7d'), b.color('光芒', '#52f6ff')]);
});

/* ---------------- 範例：原本的 Scratch 積木在舞台上能做什麼 ---------------- */
const cos = (b, n) => b.blk('looks_switchcostumeto', { m: { COSTUME: ['looks_costume', 'COSTUME', `舞步 ${n}`] } }), next = b => b.blk('looks_nextcostume');
const glide = (b, s, x, y) => b.blk('motion_glidesecstoxy', { n: { SECS: s, X: x, Y: y } }), at = (b, x, y) => b.blk('motion_gotoxy', { n: { X: x, Y: y } });
const bg = (b, k) => b.blk('looks_switchbackdropto', { m: { BACKDROP: ['looks_backdrops', 'BACKDROP', k] } }), say = (b, t, s) => s ? b.blk('looks_sayforsecs', { s: { MESSAGE: t }, n: { SECS: s } }) : b.blk('looks_say', { s: { MESSAGE: t } });
const note = (b, n, d) => b.blk('music_playNoteForBeats', { m: { NOTE: ['note', 'NOTE', n] }, n: { BEATS: d } }), eff = (b, k, v) => b.blk('looks_changeeffectby', { f: { EFFECT: k }, n: { CHANGE: v } });
const form = (b, k, d = 2) => b.blk('team_form', { f: { FORM: k }, n: { BEATS: d } }), mode = (b, k) => b.blk('team_mode', { f: { MODE: k } }), num1 = (b, op, k, v) => b.blk(op, { n: { [k]: v } });
export const EXAMPLES = [
  { name: '隊形變換', make: b => {
    b.hat([num1(b, 'team_count', 'N', 4), form(b, '箭頭', 0), b.repeat(4, [next(b), b.wait(2)])]);
    b.hat([b.wait(4), form(b, '一字'), b.wait(4), form(b, '圓形'), b.wait(4), b.blk('team_spin', { n: { DEG: 360, BEATS: 6 } }), b.wait(8), form(b, 'V字')]);
    b.hat([b.wait(8), b.repeat(5, [next(b), b.wait(4)])]);
  } },
  { name: '一個接一個', make: b => {
    b.hat([num1(b, 'team_count', 'N', 6), form(b, '縱隊', 0), mode(b, '一個接一個'), b.repeat(2, [cos(b, 1), b.wait(4), cos(b, 2), b.wait(4)]), form(b, '一字', 3), b.wait(4), b.repeat(3, [cos(b, 1), b.wait(2), cos(b, 2), b.wait(2)])]);
  } },
  { name: '走位和轉圈', make: b => {
    b.hat([at(b, -120, 0), b.repeat(4, [next(b), b.wait(1)]), glide(b, 2.4, 120, 0), b.repeat(4, [next(b), b.wait(1)]), glide(b, 1.2, 0, -80), b.blk('motion_turnright', { n: { DEGREES: 360 } }), b.wait(2), cos(b, 1)]);
  } },
  { name: '分身伴舞', make: b => {
    b.hat([b.set('位置', -150), b.repeat(2, [b.blk('control_create_clone_of', { m: { CLONE_OPTION: ['control_create_clone_of_menu', 'CLONE_OPTION', '_myself_'] } }), b.change('位置', 300)]), b.broadcast('一起跳')]);
    b.head('control_start_as_clone', [glide(b, 1.2, b.v('位置'), 40)]);
    b.when('一起跳', [b.wait(4), b.forever([next(b), b.wait(1)])]);
  } },
  { name: '自己配樂', make: b => {
    b.hat([b.repeat(4, [cos(b, 1), b.wait(2), cos(b, 2), b.wait(2)])]);
    b.hat([b.blk('music_setInstrument', { m: { INSTRUMENT: ['music_menu_INSTRUMENT', 'INSTRUMENT', 17] } }), b.repeat(4, [note(b, 69, 0.5), note(b, 72, 0.5), note(b, 76, 1), note(b, 74, 0.5), note(b, 72, 0.5), note(b, 69, 1)])]);
    b.hat([b.forever([b.wait(3), b.blk('sound_play', { m: { SOUND_MENU: ['sound_sounds_menu', 'SOUND_MENU', '拍手'] } }), b.wait(1)])]);
  } },
  { name: '燈光和大螢幕', make: b => {
    b.hat([bg(b, '海洋'), say(b, '準備好了嗎', 1.2), b.repeat(4, [next(b), b.wait(1)]), bg(b, '火焰'), b.blk('looks_setsizeto', { n: { SIZE: 125 } }), say(b, '最後一段'), b.repeat(4, [next(b), b.wait(1), eff(b, 'COLOR', 50)]), b.blk('looks_setsizeto', { n: { SIZE: 100 } }), cos(b, 1)]);
    b.head('event_whenbackdropswitchesto', [b.fx('煙火')], { BACKDROP: '火焰' });
  } },
];
export const exampleProject = i => build(EXAMPLES[i].make);
