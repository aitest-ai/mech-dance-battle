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
    op: (opcode, a, c) => { const k = B('operator_' + opcode), [x, z] = /gt|lt|equals/.test(opcode) ? ['OPERAND1', 'OPERAND2'] : ['NUM1', 'NUM2']; num(k, x, a); num(k, z, c); return k; },
    beat: () => B('dance_beat'), beats: () => B('dance_beats'), bpm: () => B('dance_bpm'),
    broadcast: (name, wait) => { const k = B(wait ? 'event_broadcastandwait' : 'event_broadcast'); blocks[k].inputs.BROADCAST_INPUT = [1, [11, ...msg(name)]]; return k; },
    stop: () => B('control_stop', { fields: { STOP_OPTION: ['this script', null] }, mutation: { tagName: 'mutation', children: [], hasnext: 'false' } }),
  };
  make(b);
  const BLANK = { name: '空白', bitmapResolution: 1, dataFormat: 'svg', assetId: 'cd21514d0531fdffb22204e0ec5ed84a', md5ext: 'cd21514d0531fdffb22204e0ec5ed84a.svg', rotationCenterX: 240, rotationCenterY: 180 };
  return {
    targets: [
      { isStage: true, name: 'Stage', variables: vars, lists: {}, broadcasts, blocks: {}, comments: {}, currentCostume: 0, costumes: [BLANK], sounds: [], volume: 100, layerOrder: 0, tempo: 60, videoTransparency: 50, videoState: 'off', textToSpeechLanguage: null },
      { isStage: false, name: '機甲', variables: {}, lists: {}, broadcasts: {}, blocks, comments: {}, currentCostume: 0, costumes: [{ ...BLANK, rotationCenterX: 0, rotationCenterY: 0 }], sounds: [], volume: 100, layerOrder: 1, visible: true, x: 0, y: 0, size: 100, direction: 90, draggable: false, rotationStyle: 'all around' },
    ],
    monitors: [], extensions: ['dance', 'mechlook'], meta: { semver: '3.0.0', vm: '0.2.0', agent: 'scratch-mech-lab-dance' },
  };
}

// 學生第一次打開看到的程式：舞步 1、2 輪流，重複 4 次（共 8 拍），後半首留給學生自己編；右邊是機甲的顏色
export const starterProject = () => build(b => {
  b.hat([b.repeat(4, [b.pose(1), b.wait(1), b.pose(2), b.wait(1)])]);
  b.paint([b.color('主裝甲', '#c9d2dc'), b.color('配色', '#d63f7d'), b.color('光芒', '#52f6ff')]);
});
