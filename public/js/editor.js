// 內嵌的 Scratch 編輯器：只建立一次；加上「舞蹈」積木，只留下編舞用得到的積木分類。
// 做法和 Scratch 機甲研究所的 js/scratch.js 相同，不修改上游的編輯器原始碼。
import { FEET_KINDS } from './feet.js';
import { FORMS, MINE, MODES } from './formation.js';
import { COSTUMES, THEMES, SOUNDS } from './stagecraft.js';
const ed = { vm: null, ready: null, host: null, store: null, onChange: null };
export const editor = ed;

const COLOR = { color1: '#d63f7d', color2: '#b02f64', color3: '#8f2450' };
const FEET = Object.keys(FEET_KINDS);
const FX = ['閃光', '煙火', '彩帶', '乾冰'];
const PARTS = ['主裝甲', '配色', '飾條', '骨架', '光芒', '眼睛'];
const num = v => ({ type: 'number', defaultValue: v });

// 舞蹈擴充積木。按綠旗時不會真的跳舞（跳舞由 compile.js 一口氣算完），所以這裡只回傳示範用的數值
class DanceExtension {
  getInfo() {
    return {
      id: 'dance', name: '舞蹈', ...COLOR,
      blocks: [
        { opcode: 'whenMusic', blockType: 'hat', text: '當音樂開始', isEdgeActivated: false },
        { opcode: 'whenAll', blockType: 'hat', text: '當大家一起跳', isEdgeActivated: false },
        { opcode: 'whenMine', blockType: 'hat', text: '當輪到我', isEdgeActivated: false },
        '---',
        { opcode: 'pose', blockType: 'command', text: '擺出舞步 [STEP]', arguments: { STEP: num(1) } },
        { opcode: 'gest', blockType: 'command', text: '擺出手勢 [GEST]', arguments: { GEST: num(1) } },
        { opcode: 'wait', blockType: 'command', text: '等待 [BEATS] 拍', arguments: { BEATS: num(1) } },
        { opcode: 'hit', blockType: 'command', text: '在第 [BEAT] 拍擺好舞步 [STEP]', arguments: { BEAT: num(1), STEP: num(1) } },
        { opcode: 'feet', blockType: 'command', text: '腳步換成 [KIND]', arguments: { KIND: { type: 'string', menu: 'FEET', defaultValue: '踏步' } } },
        { opcode: 'fx', blockType: 'command', text: '特效 [KIND]', arguments: { KIND: { type: 'string', menu: 'FX', defaultValue: '煙火' } } },
        '---',
        { opcode: 'beat', blockType: 'reporter', text: '現在第幾拍' },
        { opcode: 'beats', blockType: 'reporter', text: '這首歌的拍數' },
        { opcode: 'part', blockType: 'reporter', text: '這一段有幾拍' },
        { opcode: 'bpm', blockType: 'reporter', text: '每分鐘幾拍' },
        { opcode: 'steps', blockType: 'reporter', text: '舞步數量' },
      ],
      menus: { FEET: { acceptReporters: false, items: FEET }, FX: { acceptReporters: false, items: FX } },
    };
  }
  whenMusic() { return false; } whenAll() { return false; } whenMine() { return false; } part() { return 8; }
  pose() {} gest() {} wait() {} hit() {} feet() {} fx() {}
  beat() { return 1; } beats() { return ed.song ? ed.song.beats : 16; } bpm() { return ed.song ? ed.song.bpm : 100; } steps() { return ed.steps || 0; }
}

// 隊形積木：計算在 formation.js
class TeamExtension {
  getInfo() {
    return {
      id: 'team', name: '隊形', color1: '#0f9f86', color2: '#0b8570', color3: '#08695a',
      blocks: [
        { opcode: 'count', blockType: 'command', text: '伴舞人數設為 [N]', arguments: { N: num(4) } },
        { opcode: 'form', blockType: 'command', text: '隊形換成 [FORM] 花 [BEATS] 拍', arguments: { FORM: { type: 'string', menu: 'FORM', defaultValue: '箭頭' }, BEATS: num(2) } },
        { opcode: 'mode', blockType: 'command', text: '伴舞跟著跳 [MODE]', arguments: { MODE: { type: 'string', menu: 'MODE', defaultValue: '一個接一個' } } },
        '---',
        { opcode: 'go', blockType: 'command', text: '整隊走到 x: [X] y: [Y] 花 [BEATS] 拍', arguments: { X: num(0), Y: num(0), BEATS: num(2) } },
        { opcode: 'spin', blockType: 'command', text: '整隊繞圈 [DEG] 度 花 [BEATS] 拍', arguments: { DEG: num(180), BEATS: num(4) } },
        { opcode: 'gap', blockType: 'command', text: '隊形間距設為 [GAP] %', arguments: { GAP: num(120) } },
      ],
      menus: { FORM: { acceptReporters: false, items: [...FORMS, ...MINE] }, MODE: { acceptReporters: false, items: MODES } },
    };
  }
  count() {} form() {} mode() {} go() {} spin() {} gap() {}
}

// 機甲外觀積木：和 Scratch 機甲研究所的上色積木一樣（compile.js 會把 mechlook_ 改名成 mech_ 交給 engine.js）
class LookExtension {
  getInfo() {
    const onoff = { type: 'string', menu: 'ONOFF', defaultValue: '裝上' };
    return {
      id: 'mechlook', name: '機甲外觀', color1: '#7a5cf0', color2: '#6347d0', color3: '#4c36a8',
      blocks: [
        { opcode: 'whenPaint', blockType: 'hat', text: '當機甲上色', isEdgeActivated: false },
        { opcode: 'setColor', blockType: 'command', text: '把 [PART] 設成 [COLOR]', arguments: { PART: { type: 'string', menu: 'PART', defaultValue: '主裝甲' }, COLOR: { type: 'color', defaultValue: '#d63f7d' } } },
        { opcode: 'setAntenna', blockType: 'command', text: '天線換成 [KIND]', arguments: { KIND: { type: 'string', menu: 'ANT', defaultValue: 'V' } } },
        { opcode: 'setShoulder', blockType: 'command', text: '肩甲大小設為 [SIZE] %', arguments: { SIZE: { type: 'number', defaultValue: 110 } } },
        { opcode: 'setWings', blockType: 'command', text: '背翼 [ONOFF]', arguments: { ONOFF: { type: 'string', menu: 'WING', defaultValue: '展開' } } },
        { opcode: 'setFinish', blockType: 'command', text: '塗裝質感 [KIND]', arguments: { KIND: { type: 'string', menu: 'FIN', defaultValue: '金屬' } } },
        { opcode: 'setSpikes', blockType: 'command', text: '肩上尖刺 [ONOFF]', arguments: { ONOFF: onoff } },
        { opcode: 'setVisor', blockType: 'command', text: '護目鏡 [ONOFF]', arguments: { ONOFF: onoff } },
        { opcode: 'setName', blockType: 'command', text: '機甲名字叫 [TEXT]', arguments: { TEXT: { type: 'string', defaultValue: '閃電號' } } },
      ],
      menus: {
        PART: { acceptReporters: false, items: PARTS }, ANT: { acceptReporters: false, items: ['V', '單角', '無'] },
        WING: { acceptReporters: false, items: ['展開', '收起'] }, FIN: { acceptReporters: false, items: ['亮面', '霧面', '金屬'] },
        ONOFF: { acceptReporters: false, items: ['裝上', '拿掉'] },
      },
    };
  }
  whenPaint() { return false; }
  setColor() {} setAntenna() {} setShoulder() {} setWings() {} setFinish() {} setSpikes() {} setVisor() {} setName() {}
}

// 只留下編舞用得到的積木
// 原本的 Scratch 積木只留「在舞台上真的有作用」的（compile.js 都有做）
const pre = (p, list) => list.split(' ').map(x => p + x);
const ALLOW = {
  events: pre('event_', 'whenflagclicked whenbackdropswitchesto whenbroadcastreceived broadcast broadcastandwait'),
  motion: pre('motion_', 'movesteps turnright turnleft goto gotoxy glideto glidesecstoxy pointindirection changexby setx changeyby sety ifonedgebounce xposition yposition direction'),
  looks: pre('looks_', 'sayforsecs say switchcostumeto nextcostume switchbackdropto nextbackdrop changesizeby setsizeto changeeffectby seteffectto cleargraphiceffects show hide costumenumbername backdropnumbername size'),
  sound: pre('sound_', 'playuntildone play'), sensing: pre('sensing_', 'timer resettimer'),
  music: pre('music_', 'playDrumForBeats restForBeats playNoteForBeats setInstrument'),
};
const KEEP = new Set(['dance', 'team', 'mechlook', 'motion', 'looks', 'sound', 'events', 'control', 'sensing', 'operators', 'variables', 'myBlocks', 'music']);
const DROP_BLOCKS = new Set(), ROOM_CAT = new Set(['team', 'motion']), ROOM_BLOCKS = new Set(['control_start_as_clone', 'control_create_clone_of', 'control_delete_this_clone']), ONLY_ROOM = new Set(['dance_whenAll', 'dance_whenMine', 'dance_part']); // 合舞時走位看流程，沒有伴舞和分身
function filterToolbox(xml) {
  if (!xml || xml.includes('data-dance-filtered')) return null;
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  const root = doc.documentElement; if (!root || root.nodeName === 'parsererror') return null;
  let dance = null, team = null;
  [...root.children].forEach(c => {
    if (c.nodeName !== 'category') return;
    const id = c.getAttribute('toolboxitemid') || c.getAttribute('id') || '';
    if (id === 'dance') dance = c; if (id === 'team' && !ed.room) team = c;
    if (!KEEP.has(id) || (ed.room && ROOM_CAT.has(id))) { c.remove(); return; }
    const allow = ALLOW[id];
    [...c.children].forEach(b => {
      if (b.nodeName !== 'block') return;
      const t = b.getAttribute('type');
      if ((allow && !allow.includes(t)) || DROP_BLOCKS.has(t) || (ed.room ? ROOM_BLOCKS : ONLY_ROOM).has(t)) b.remove();
    });
    if (allow) { let prevSep = true; [...c.children].forEach(b => { const sep = b.nodeName === 'sep' || b.nodeName === 'label'; if (sep && prevSep) b.remove(); prevSep = sep; }); }
  });
  // 下拉選單預設選第一個，比較好懂
  const def = { looks_costume: COSTUMES[0], looks_backdrops: THEMES[1], sound_sounds_menu: SOUNDS[0] }; doc.querySelectorAll('shadow').forEach(e => { const v = def[e.getAttribute('type')], f = e.querySelector('field'); if (v && f) f.textContent = v; });
  doc.querySelectorAll('block[type=looks_say] field[name=TEXT],block[type=looks_sayforsecs] field[name=TEXT]').forEach(f => { f.textContent = '大家好'; });
  if (team) root.insertBefore(team, root.firstChild); if (dance) root.insertBefore(dance, root.firstChild);
  root.setAttribute('data-dance-filtered', '1');
  return new XMLSerializer().serializeToString(doc);
}

function loadScript(src) {
  const once = k => new Promise((res, rej) => {
    if (window.GUI) return res();
    const s = document.createElement('script'); s.src = src + (k ? '?r=' + k : ''); s.onload = res; s.onerror = () => { s.remove(); rej(new Error('編輯器下載失敗')); };
    document.head.append(s);
  });
  return (async () => { let e; for (let k = 0; k < 3; k++) { try { return await once(k); } catch (x) { e = x; await new Promise(r => setTimeout(r, 1500 * (k + 1))); } } throw new Error('Scratch 編輯器下載失敗（網路不穩），請重新整理網頁'); })();
}
export function preload() { loadScript('/editor/scratch-gui-standalone.js').catch(() => {}); }

export function mount(slot) {
  if (!ed.host) { ed.host = document.createElement('div'); ed.host.id = 'scratchHost'; }
  slot.append(ed.host);
  if (ed.ready) return ed.ready;
  ed.ready = loadScript('/editor/scratch-gui-standalone.js').then(() => new Promise(resolve => {
    GUI.setAppElement(ed.host);
    const state = new GUI.EditorState({ locale: 'zh-tw' });
    ed.store = state.store;
    const root = GUI.createStandaloneRoot(state, ed.host);
    root.render({ menuBarHidden: true, canSave: false, canEditTitle: false, backpackVisible: false, onVmInit: vm => {
      ed.vm = vm; window.__vm = vm;
      for (const [id, Ext] of [['dance', DanceExtension], ['team', TeamExtension], ['mechlook', LookExtension]]) {
        try { const em = vm.extensionManager, sn = em._registerInternalExtension(new Ext()); em._loadedExtensions.set(id, sn); } catch (e) { console.error(id + ' extension', e); }
      }
      vm.on('PROJECT_CHANGED', () => ed.onChange && ed.onChange());
    } });
    state.store.subscribe(() => {
      const st = state.store.getState(), xml = st.scratchGui && st.scratchGui.toolbox && st.scratchGui.toolbox.toolboxXML;
      const f = filterToolbox(xml); if (f) state.store.dispatch({ type: 'scratch-gui/toolbox/UPDATE_TOOLBOX', toolboxXML: f });
    });
    state.store.dispatch(GUI.setProjectId(String(GUI.defaultProjectId)));
    const t = setInterval(() => { if (ed.vm && ed.vm.editingTarget) { clearInterval(t); setTimeout(resolve, 300); } }, 200);
  })).catch(e => { ed.ready = null; throw e; });
  return ed.ready;
}

export async function loadProject(json) {
  ed.vm.stopAll();
  const pj = typeof json === 'string' ? JSON.parse(json) : json;
  pj.extensions = Array.from(new Set([...(pj.extensions || []), 'dance', 'team', 'mechlook', 'music']));
  // 造型 = 舞步 1～8、背景 = 燈光、音效 = 內建的八種。圖和聲音都用 Scratch 內建的空白檔，下拉選單才會出現名字
  const pop = '83a9787d4cb6f3b7632b4ddfebf74367';
  for (const t of pj.targets || []) {
    const c = t.costumes[0]; t.costumes = (t.isStage ? THEMES : COSTUMES).map(name => ({ ...c, name })); t.currentCostume = 0;
    if (!t.isStage) t.sounds = SOUNDS.map(name => ({ name, assetId: pop, dataFormat: 'wav', format: '', rate: 44100, sampleCount: 1032, md5ext: pop + '.wav' }));
  }
  if (!ed.vm.extensionManager.isExtensionLoaded('music')) try { await ed.vm.extensionManager.loadExtensionURL('music'); } catch (e) { console.warn('音樂積木沒有載入', e); }
  await ed.vm.loadProject(JSON.stringify(pj));
  const sp = ed.vm.runtime.targets.find(t => !t.isStage && t.isOriginal);
  if (sp) ed.vm.setEditingTarget(sp.id);
}
export const projectJSON = () => ed.vm.toJSON();
export const stopAll = () => ed.vm && ed.vm.stopAll();
