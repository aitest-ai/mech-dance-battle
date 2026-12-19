// 內嵌的 Scratch 編輯器：只建立一次；加上「舞蹈」積木，只留下編舞用得到的積木分類。
// 做法和 Scratch 機甲研究所的 js/scratch.js 相同，不修改上游的編輯器原始碼。
const ed = { vm: null, ready: null, host: null, store: null, onChange: null };
export const editor = ed;

const COLOR = { color1: '#d63f7d', color2: '#b02f64', color3: '#8f2450' };
const FEET = ['律動', '踏步', '定格'];
const num = v => ({ type: 'number', defaultValue: v });

// 舞蹈擴充積木。按綠旗時不會真的跳舞（跳舞由 compile.js 一口氣算完），所以這裡只回傳示範用的數值
class DanceExtension {
  getInfo() {
    return {
      id: 'dance', name: '舞蹈', ...COLOR,
      blocks: [
        { opcode: 'whenMusic', blockType: 'hat', text: '當音樂開始', isEdgeActivated: false },
        '---',
        { opcode: 'pose', blockType: 'command', text: '擺出舞步 [STEP]', arguments: { STEP: num(1) } },
        { opcode: 'wait', blockType: 'command', text: '等待 [BEATS] 拍', arguments: { BEATS: num(1) } },
        { opcode: 'hit', blockType: 'command', text: '在第 [BEAT] 拍擺好舞步 [STEP]', arguments: { BEAT: num(1), STEP: num(1) } },
        { opcode: 'feet', blockType: 'command', text: '腳步換成 [KIND]', arguments: { KIND: { type: 'string', menu: 'FEET', defaultValue: '踏步' } } },
        '---',
        { opcode: 'beat', blockType: 'reporter', text: '現在第幾拍' },
        { opcode: 'beats', blockType: 'reporter', text: '這首歌的拍數' },
        { opcode: 'bpm', blockType: 'reporter', text: '每分鐘幾拍' },
        { opcode: 'steps', blockType: 'reporter', text: '舞步數量' },
      ],
      menus: { FEET: { acceptReporters: false, items: FEET } },
    };
  }
  whenMusic() { return false; }
  pose() {} wait() {} hit() {} feet() {}
  beat() { return 1; } beats() { return ed.song ? ed.song.beats : 16; } bpm() { return ed.song ? ed.song.bpm : 100; } steps() { return ed.steps || 0; }
}

// 只留下編舞用得到的積木
const ALLOW = { events: ['event_whenbroadcastreceived', 'event_broadcast', 'event_broadcastandwait'] };
const KEEP = new Set(['dance', 'events', 'control', 'operators', 'variables', 'myBlocks']);
const DROP_BLOCKS = new Set(['control_wait_until', 'control_start_as_clone', 'control_create_clone_of', 'control_delete_this_clone']);
function filterToolbox(xml) {
  if (!xml || xml.includes('data-dance-filtered')) return null;
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  const root = doc.documentElement; if (!root || root.nodeName === 'parsererror') return null;
  let dance = null;
  [...root.children].forEach(c => {
    if (c.nodeName !== 'category') return;
    const id = c.getAttribute('toolboxitemid') || c.getAttribute('id') || '';
    if (id === 'dance') dance = c;
    if (!KEEP.has(id)) { c.remove(); return; }
    const allow = ALLOW[id];
    [...c.children].forEach(b => {
      if (b.nodeName !== 'block') return;
      const t = b.getAttribute('type');
      if ((allow && !allow.includes(t)) || DROP_BLOCKS.has(t)) b.remove();
    });
    if (allow) { let prevSep = true; [...c.children].forEach(b => { const sep = b.nodeName === 'sep' || b.nodeName === 'label'; if (sep && prevSep) b.remove(); prevSep = sep; }); }
  });
  if (dance) root.insertBefore(dance, root.firstChild);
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
      try { const em = vm.extensionManager, sn = em._registerInternalExtension(new DanceExtension()); em._loadedExtensions.set('dance', sn); } catch (e) { console.error('dance extension', e); }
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
  pj.extensions = Array.from(new Set([...(pj.extensions || []), 'dance']));
  await ed.vm.loadProject(JSON.stringify(pj));
  const sp = ed.vm.runtime.targets.find(t => !t.isStage && t.isOriginal);
  if (sp) ed.vm.setEditingTarget(sp.id);
}
export const projectJSON = () => ed.vm.toJSON();
export const stopAll = () => ed.vm && ed.vm.stopAll();
