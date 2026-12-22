// 合舞的積木共編：把 Scratch 編輯器和共用的表接起來。只換掉有變的那幾疊積木，不會整個畫面重畫，也不影響自己的復原。
// 不修改上游編輯器：從畫面元件找到工作區（workspace）再操作。規則見 docs/SPEC.md 第 8.3 節。
import { editor as ed } from './editor.js';
import { blocksOf, cleanBlock, normalize, stackKey } from './roomdoc.js';

let SB = null, ws = null, link = null, H = null, base = [], baseV = new Map(), page = 0, timer = 0, applyT = 0, waitFrom = 0, sel = '', hold = '', deco = [];
const todo = new Set();
export const COLORS = ['#52f6ff', '#ffb020', '#ff4fa3', '#5dff8a', '#c35cff', '#ffe14d', '#ff7a2e', '#7fb0ff', '#ffffff', '#a8b3c2'];
function find() {
  let n = document.querySelector('#scratchHost .blocklySvg');
  while (n) { const k = Object.keys(n).find(k => /^__react(Fiber|InternalInstance|Container)/.test(k)); if (k) for (let f = n[k]; f; f = f.return) { const s = f.stateNode; if (s && s.ScratchBlocks && s.workspace) { SB = s.ScratchBlocks; return s.workspace; } } n = n.parentElement; } return null;
}
const sprite = i => ed.vm.runtime.targets.find(t => t.isOriginal && !t.isStage && t.sprite.name === `機甲 ${i + 1}`), owner = t => (t ? sprite(t - 1) : ed.vm.runtime.getTargetForStage());
const snapB = i => { const o = new Map(), t = sprite(i); if (t) for (const [id, b] of Object.entries(t.blocks._blocks)) { const c = cleanBlock(b, id); if (c) o.set(id, JSON.stringify(c)); } return o; };
const snapV = () => { const o = new Map(); for (let t = 0; t < 5; t++) { const g = owner(t); if (g) for (const v of Object.values(g.variables)) o.set(`v:${t}:${v.id}`, JSON.stringify({ name: v.name, type: v.type })); } return o; };
const snapAll = () => { base = [0, 1, 2, 3].map(snapB); baseV = snapV(); };

export function bind(l, hooks) { link = l; H = hooks; todo.clear(); ws = find(); if (!ws) throw new Error('找不到編輯區'); ws.addChangeListener(onEvent); snapAll(); }
export function unbind() { if (ws) { undeco(); ws.removeChangeListener(onEvent); } clearTimeout(timer); clearTimeout(applyT); link = ws = null; sel = hold = ''; }
export const bound = () => !!ws;
export const center = () => { const w = find(); if (w && w.scrollCenter) w.scrollCenter(); };
export const local = () => { if (!link) return; clearTimeout(timer); timer = setTimeout(capture, 140); };
function onEvent(e) {
  if (e.type === 'drag') { hold = e.isStart && e.blockId ? e.blockId : ''; H.at(); if (!e.isStart) local(); return; }
  if (e.type === 'selected') { sel = e.newElementId || ''; H.at(); return; }
  if (!e.isUiEvent) local();
}
export const mine = () => ({ sel, hold });

/* ---------------- 自己改的 → 送出去 ---------------- */
export function capture() {
  clearTimeout(timer); if (!link || !ws) return; if (ws.isDragging()) return local(); const out = [], redo = [];
  const diff = (cur, old, key) => { for (const [k, v] of cur) if (old.get(k) !== v) { if (old.has(k) && !link.doc.has(key(k))) redo.push(key(k)); else out.push([key(k), JSON.parse(v)]); } for (const k of old.keys()) if (!cur.has(k)) out.push([key(k), null]); }; // 別人已經刪掉的那塊：不再送，跟著刪
  const v = snapV(); diff(v, baseV, k => k); baseV = v; [0, 1, 2, 3].forEach(i => { const c = snapB(i); diff(c, base[i], k => `b:${i}:${k}`); base[i] = c; });
  if (out.length) { link.put(out); H.changed(out.map(x => x[0])); } if (redo.length) remote(redo);
}

/* ---------------- 別人改的 → 套進來 ---------------- */
export function remote(keys) { if (!ws) return; for (const k of keys) if (k[0] === 'b' || k[0] === 'v') todo.add(k); if (todo.size && !applyT) applyT = setTimeout(apply, 40); }
export const remoteAll = () => { if (!ws) return; capture(); for (let i = 0; i < 4; i++) todo.add(`b:${i}:`); for (const k of [...link.doc.keys(), ...baseV.keys()]) if (k[0] === 'v') todo.add(k); if (!applyT) applyT = setTimeout(apply, 0); };
function apply() {
  applyT = 0; if (!ws || !todo.size) return; const here = [...todo].some(k => k[0] === 'v' || +k[2] === page), now = Date.now(); waitFrom ||= now;
  if (here && ws.isDragging()) { applyT = setTimeout(apply, 120); return; } // 正在拖積木、正在打字：等他放手再換
  if (here && ((SB.WidgetDiv.isVisible && SB.WidgetDiv.isVisible()) || (SB.DropDownDiv && SB.DropDownDiv.isVisible && SB.DropDownDiv.isVisible()))) { if (now - waitFrom < 8000) { applyT = setTimeout(apply, 150); return; } SB.hideChaff(); }
  waitFrom = 0; capture(); const keys = [...todo]; todo.clear(); undeco(); SB.Events.disable();
  try { const vs = keys.filter(k => k[0] === 'v'); if (vs.length) vars(vs); for (let i = 0; i < 4; i++) if (keys.some(k => k.startsWith(`b:${i}:`))) blocks(i); } catch (e) { console.warn('套用別人的修改', e); ed.vm.emitWorkspaceUpdate(); } finally { SB.Events.enable(); }
  snapAll(); if (sel && !ws.getBlockById(sel)) sel = ''; H.painted(); ed.vm.runtime.emitProjectChanged();
}
function vars(keys) {
  const map = ws.getVariableMap ? ws.getVariableMap() : ws;
  for (const k of keys) {
    const t = +k[2], id = k.slice(4), g = owner(t), v = link.doc.get(k); if (!g) continue; const cur = g.variables[id], shown = t === 0 || t === page + 1, w = map.getVariableById(id);
    if (!v) { if (cur) delete g.variables[id]; if (w) (ws.getVariableMap ? map.deleteVariable(w) : ws.deleteVariableById(id)); continue; }
    if (!cur) g.createVariable(id, v.name, v.type); else cur.name = v.name; if (!shown) continue; if (!w) map.createVariable(v.name, v.type, id, t > 0); else if (w.name !== v.name) map.renameVariableById ? map.renameVariableById(id, v.name) : map.renameVariable(w, v.name);
  }
  if (ws.refreshToolboxSelection) ws.refreshToolboxSelection(); else if (ws.refreshToolboxSelection_) ws.refreshToolboxSelection_();
}
function blocks(i) {
  const t = sprite(i), now = {}; for (const [id, v] of snapB(i)) now[id] = JSON.parse(v); const old = normalize(now), next = blocksOf(link.doc, i), tops = B => Object.keys(B).filter(k => B[k].topLevel), make = [], move = [];
  if (i === page) { const keep = new Set(); for (const r of tops(next)) { const o = old[r]; if (o && o.topLevel && ws.getBlockById(r) && stackKey(old, r) === stackKey(next, r)) { keep.add(r); if (o.x !== next[r].x || o.y !== next[r].y) move.push(r); } else make.push(r); } for (const b of ws.getTopBlocks(false)) if (!keep.has(b.id)) b.dispose(false); }
  const B = t.blocks; B._blocks = JSON.parse(JSON.stringify(next)); B._scripts = tops(next); B.resetCache();
  if (i !== page) return; const P = SB.utils.Coordinate || (SB.utils.xml && null);
  for (const r of move) { const b = ws.getBlockById(r), a = b.getRelativeToSurfaceXY(); b.moveBy(next[r].x - a.x, next[r].y - a.y); }
  if (make.length) { const text = `<xml xmlns="http://www.w3.org/1999/xhtml">${make.map(r => B.blockToXML(r, {})).join('')}</xml>`, toDom = (SB.utils && SB.utils.xml && SB.utils.xml.textToDom) || SB.Xml.textToDom; SB.Xml.domToWorkspace(toDom(text), ws); }
}

/* ---------------- 分頁：每台機甲一頁 ---------------- */
export function show(i) { if (ws) capture(); page = i; sel = hold = ''; const t = ed.vm && sprite(i); if (t && ed.vm.editingTarget !== t) ed.vm.setEditingTarget(t.id); }

/* ---------------- 看得到別人在動哪一塊 ---------------- */
function undeco() { if (!SB) return; SB.Events.disable(); for (const d of deco) { if (d.path) { d.path.style.stroke = ''; d.path.style.strokeWidth = ''; } if (d.tag) d.tag.remove(); for (const id of d.lock || []) { const b = ws && ws.getBlockById(id); if (b) { b.setMovable(true); b.setDeletable(true); } } } deco = []; SB.Events.enable(); }
export function peers(list) { // list：同一頁的其他人 { name, color, sel, hold }
  if (!ws) return; if (ws.isDragging()) return void setTimeout(() => H && H.painted(), 200); undeco(); SB.Events.disable();
  for (const m of list) {
    const b = ws.getBlockById(m.hold || m.sel); if (!b) continue; const c = COLORS[m.color % 10], path = (b.pathObject && b.pathObject.svgPath) || b.svgPath_, d = { path }; deco.push(d); if (path) { path.style.stroke = c; path.style.strokeWidth = '4px'; }
    const root = b.getSvgRoot(), NS = 'http://www.w3.org/2000/svg', g = d.tag = document.createElementNS(NS, 'g'), w = [...m.name].length * 14 + 14, r = document.createElementNS(NS, 'rect'), x = document.createElementNS(NS, 'text'); g.setAttribute('class', 'peerTag'); g.setAttribute('transform', `translate(0 ${-24})`); r.setAttribute('width', w); r.setAttribute('height', 21); r.setAttribute('fill', c); x.setAttribute('x', 7); x.setAttribute('y', 15.5); x.textContent = m.name; g.append(r, x); root.append(g);
    if (m.hold) { d.lock = []; for (const k of b.getDescendants(false)) if (!k.isShadow() && k.isMovable()) { k.setMovable(false); k.setDeletable(false); d.lock.push(k.id); } } // 別人正在拖：先鎖住，放手就解開
  }
  SB.Events.enable();
}
