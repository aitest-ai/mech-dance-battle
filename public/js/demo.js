// 示範選手：16 台機甲和牠們的舞。還沒有登入和真的班級以前，用這些作品讓比賽流程可以從頭走到尾。
// 每支舞都是一般的 DanceV1（比賽曲 32 拍），分數由 score.js 照同一套規則算出來，沒有另外給分。
import { normItem } from './clip.js';
import { RULES } from './score.js';
import { buildTeam } from './formation.js';

const mir = v => [-v[0], v[1], v[2]];
const P = (la, lb, ra, rb, lean = 0, head = 0) => ({ la, lb, ra, rb, lean, head });
const both = (a, b, lean, head) => P(a, b, mir(a), mir(b), lean, head);
const flip = p => P(mir(p.ra), mir(p.rb), mir(p.la), mir(p.lb), -p.lean, -p.head);
const DOWN = [-0.15, -0.98, 0.05], DOWN2 = [-0.05, -0.95, 0.3];
const clip = (n, f) => ({ clip: n, k: Array.from({ length: n * 4 + 1 }, (_, i) => f(i / 4)) });
const S = Math.sin, C = Math.cos, PI = Math.PI;
const dab = P([-0.88, 0.46, 0.05], [-0.86, 0.5, 0], [0.55, 0.1, 0.83], [-0.72, 0.55, 0.42], -10, -18);
const disco = P([-0.72, -0.62, -0.2], [0.66, -0.62, 0.4], [0.55, 0.83, 0.1], [0.5, 0.86, 0.1], 10, 8);
const robot = P([-1, 0, 0.05], [0, -1, 0.1], [1, 0, 0.05], [0, 1, 0.1], 0, 6);
const bow = P([-0.95, 0.1, 0.25], [-0.95, 0.1, 0.25], [0.8, 0.05, -0.2], [-0.8, 0.05, 0.6], -6, -10);
const slash = P([-0.6, 0.75, 0.2], [-0.5, 0.8, 0.3], [0.6, -0.7, 0.2], [0.7, -0.65, 0.2], -8, -6);
export const MOVES = {
  V: both([-0.6, 0.8, 0.1], [-0.5, 0.86, 0.1]), T: both([-1, 0, 0], [-1, 0, 0]), M: both([-1, 0.05, 0], [0.12, 0.98, 0.1]), O: both([-0.75, 0.62, 0.1], [0.62, 0.78, 0.1]),
  H: both([-0.72, -0.62, -0.2], [0.66, -0.62, 0.4]), X: both([-0.42, -0.72, 0.5], [0.8, 0.3, 0.5]), F: both([-0.2, -0.05, 0.98], [-0.1, 0.05, 0.99]), W: both([-0.8, -0.5, 0.2], [-0.75, 0.62, 0.2]),
  B: both(DOWN, DOWN2), D: dab, d: flip(dab), S: disco, s: flip(disco), R: robot, r: flip(robot), A: bow, a: flip(bow), L: slash, l: flip(slash),
  // 會動的（2 拍）：左右揮手、手臂波浪、拉弓、划船、直升機
  1: clip(2, b => { const w = 0.55 * S(b * PI * 2); return both([-0.72, 0.62, 0.2], [-0.2 + w, 0.92, 0.2], 5 * S(b * PI), 0); }),
  2: clip(2, b => { const f = k => 0.5 * S(b * PI - k); return P([-0.95, f(0), 0.1], [-0.9, f(0.9), 0.15], [0.95, f(2.6), 0.1], [0.9, f(1.8), 0.15], 6 * S(b * PI), 6 * S(b * PI - 1)); }),
  3: clip(2, b => { const w = 0.5 + 0.5 * C(b * PI * 2); return both([-0.9, 0.1 + 0.6 * w, 0.2], [0.5 - 0.3 * w, 0.2 + 0.8 * w, 0.5 - 0.3 * w]); }),
  4: clip(2, b => { const x = S(b * PI); return P([-0.6 + 0.5 * x, -0.2, 0.75], [0.7 * x, 0.35, 0.8], [0.6 + 0.5 * x, -0.2, 0.75], [0.7 * x, 0.35, 0.8], 9 * x, 5 * x); }),
  5: clip(2, b => { const u = b * PI; return P([-0.75, 0.62 * C(u), 0.2 + 0.4 * S(u)], [-0.6, 0.75 * C(u), 0.2 + 0.4 * S(u)], [0.75, -0.62 * C(u), 0.2 + 0.4 * S(u)], [0.6, -0.75 * C(u), 0.2 + 0.4 * S(u)], 6 * C(u), 0); }),
};
const hd = (c, s = 0, a = [0, 1, 0], n = [0, 0, 1]) => ({ c, s, a, n }), two = (c, s, a, n) => ({ l: hd(c, s, a, n), r: hd(c, s, a && mir(a), n) });
export const GESTS = { o: two([0, 0, 0, 0, 0], 1), c: two([1, 1, 1, 1, 1]), y: two([1, 0, 0, 1, 1], 1), g: two([0, 1, 1, 1, 1], 0, [-0.94, 0.34, 0]), i: two([1, 0, 1, 1, 1]), k: two([1, 0, 1, 1, 0], 0.5) };

// bars：一小節 8 格（每格半拍），英文字母或數字 = 舞步，- = 繼續。hands：同樣的寫法排手勢。feet、fx：小節編號 → 名稱
function dance(spec) {
  const poses = [], gests = [], idx = {}, gi = {}, cues = [], hcues = [], half = RULES.TPB / 2;
  const put = (text, table, list, map, out, kind) => [...text.replace(/ /g, '')].forEach((ch, i) => { if (ch === '-') return; if (!(ch in map)) { map[ch] = list.length; list.push(normItem(kind, table[ch])); } out.push({ t: i * half + (spec.off || 0) * (i % 3), p: map[ch] }); });
  put(spec.bars, MOVES, poses, idx, cues, 'body'); if (spec.hands) put(spec.hands, GESTS, gests, gi, hcues, 'hand');
  const at = (o, key) => Object.entries(o || {}).map(([b, k]) => ({ t: (b - 1) * 4 * RULES.TPB, [key]: k })).sort((a, b) => a.t - b.t);
  const d = { v: 1, song: 'contest', bpm: 100, beats: 32, poses, cues, feet: at(spec.feet, 'f'), fx: at(spec.fx, 'k'), look: { ...spec.look, name: spec.mech } };
  if (hcues.length) { d.gests = gests; d.hcues = hcues; }
  return d;
}
const L = (armor, accent, trim, glow, more) => ({ armor, accent, trim, glow, saber: glow, ...more });
const LIST = [
  { mech: '雷霆阿寶', title: '打雷也要跳', look: L('#e8ebf0', '#f2b705', '#1d2430', '#ffe14d', { finish: '亮面', antenna: '單角', spikes: true }), bars: 'M-O-M-O- S---s--- M-O-M-O- D---d--- 5---5--- S---s--- M-O-M-O- D---V---', hands: 'c------- i------- c------- o------- ', feet: { 1: 'step', 2: 'tap', 5: 'side', 7: 'step' }, fx: { 1: 'fog', 5: 'flash', 8: 'firework' } },
  { mech: '深海鯨', title: '海浪來了', look: L('#23455e', '#1f9bd6', '#d9e6ee', '#35d6ff', { finish: '金屬', shoulder: 1.2 }), bars: '2---2--- 4---T--- 2---2--- 4---V--- 5---1--- O---H--- 2---2--- 4---X---', hands: '-------- -------- -------- o------- ', feet: { 1: 'bounce', 3: 'side', 5: 'heel' }, fx: { 1: 'fog', 6: 'fog' } },
  { mech: '番茄一號', title: '番茄炒蛋', look: L('#c93a32', '#f3e9d8', '#2f8f5b', '#5dff8a', { antenna: '無', finish: '亮面' }), bars: 'H-W-H-W- O---M--- H-W-H-W- R---r--- F-B-F-B- O---M--- H-W-H-W- V-------', feet: { 1: 'tap', 4: 'heel', 5: 'step' }, fx: { 8: 'confetti' } },
  { mech: '夜貓騎士', title: '午夜散步', look: L('#1c1f2b', '#7a4be0', '#c9ccd6', '#c35cff', { finish: '霧面', visor: true }), bars: 'S---s--- X---a--- S---s--- X---A--- L-l-L-l- 4---1--- S---s--- X-------', hands: '-------- c------- -------- c------- k------- ', feet: { 1: 'heel', 5: 'lunge', 7: 'heel' }, fx: { 1: 'fog', 5: 'flash' } },
  { mech: '薄荷機兵', title: '機器人的早晨', look: L('#dfeee6', '#36b58a', '#29323a', '#7dffd0', { finish: '霧面', shoulder: 0.9 }), bars: 'R-r-R-r- M-T-M-T- R-r-R-r- F---B--- R-r-R-r- M-T-M-T- 3---3--- R---B---', feet: { 1: 'step', 4: 'still', 5: 'step', 7: 'kick' }, fx: { 7: 'flash' } },
  { mech: '紅豆湯圓', title: '甜的節奏', look: L('#f3d9de', '#8e2436', '#f6efe4', '#ff8fb0', { finish: '亮面', antenna: '無', wings: false }), bars: 'W---H--- W---H--- 1---1--- O---B--- W---H--- W---H--- 1---1--- O-------', hands: '-------- -------- o------- y------- ', feet: { 1: 'side', 3: 'tap', 5: 'side' }, fx: { 3: 'confetti' } },
  { mech: '砂糖風暴', title: '一百拍的夏天', look: L('#fff4d6', '#ff7a2e', '#24507a', '#ffb020', { finish: '亮面', spikes: true, wings: false }), bars: 'V-H-V-H- 5---5--- T-B-T-B- 3---3--- V-H-V-H- 5---5--- D-B-d-B- V---X---', feet: { 1: 'kick', 2: 'side', 3: 'kick', 7: 'lunge' }, fx: { 2: 'flash', 8: 'firework' } },
  { mech: '黑糖彈珠', title: '轉不停', look: L('#3a2c26', '#d08a45', '#f1e2c6', '#ffa040', { finish: '金屬' }), bars: '5---5--- 5---5--- S-s-S-s- 5---5--- 5---5--- S-s-S-s- 5---5--- T-------', feet: { 1: 'heel', 3: 'tap', 4: 'heel' }, fx: { 3: 'flash', 6: 'flash' } },
  { mech: '北極星', title: '慢慢發光', look: L('#cfd8e6', '#28406e', '#e9c46a', '#9fe8ff', { finish: '金屬', antenna: '單角', visor: true }), bars: 'B------- W---V--- B------- W---V--- 2---2--- M---T--- 2---V--- X-------', feet: { 1: 'still', 3: 'bounce', 5: 'side' }, fx: { 4: 'firework', 8: 'fog' } },
  { mech: '阿吉仔', title: '廟口開場', look: L('#b3282d', '#e8b72c', '#1f6d4a', '#ffd84d', { finish: '亮面', shoulder: 1.3, spikes: true }), bars: 'L---l--- L-l-L-l- F-M-F-M- A---a--- L---l--- L-l-L-l- F-M-F-M- L---B---', hands: '-------- -------- c------- ', feet: { 1: 'lunge', 3: 'step', 5: 'lunge', 7: 'step' }, fx: { 1: 'fog', 8: 'firework' } },
  { mech: '方塊先生', title: '左邊右邊', look: L('#8f98a5', '#4b5563', '#e5e7eb', '#e8ebf0', { finish: '霧面', wings: false, antenna: '無' }), bars: 'S-s-S-s- S-s-S-s- S-s-S-s- S-s-S-s- S-s-S-s- S-s-S-s- S-s-S-s- S-s-S-s-', feet: { 1: 'step' } },
  { mech: '閃電豆花', title: '太快了啦', look: L('#f5f1e6', '#2b6cd4', '#ffe14d', '#ffe14d', { finish: '亮面' }), bars: 'VBVBVBVB T---T--- VBVBVBVB H---H--- VBVBVBVB T---T--- VBVBVBVB V-------', feet: { 1: 'kick' }, fx: { 1: 'flash', 3: 'flash', 5: 'flash' } },
  { mech: '綠茶半糖', title: '差一點就對拍', look: L('#cfe0b8', '#5c8a3a', '#3b3326', '#b8ff6a', { finish: '霧面', shoulder: 0.85 }), off: 5, bars: 'M---O--- W---H--- M---O--- T---B--- 1---1--- M---O--- W---H--- V-------', feet: { 1: 'tap', 5: 'side' } },
  { mech: '石頭哥', title: '定格高手', look: L('#6d6a63', '#3f3d39', '#b8a77c', '#ffcf7a', { finish: '霧面', shoulder: 1.3 }), bars: 'M------- -------- R------- -------- X------- -------- D------- --------', feet: { 1: 'still' }, fx: { 7: 'flash' } },
  { mech: '新手小白', title: '第一次編舞', look: L('#e9edf2', '#8fb8e8', '#5a6b80', '#a8dcff', { finish: '亮面', antenna: '無' }), bars: 'V-B-V-B- V-B-V-B- -------- V-B-V-B- V-B-V-B- -------- -------- --------', feet: { 1: 'bounce' } },
  { mech: '珍珠奶茶', title: '搖一搖再喝', look: L('#d9b38c', '#4a2f23', '#f7efe2', '#ffd9a0', { finish: '亮面', wings: false }), bars: '4---4--- 1---1--- 4---4--- X---H--- 4---4--- 1---1--- 3---3--- O---B---', hands: '-------- g------- -------- -------- -------- g------- ', feet: { 1: 'side', 3: 'tap', 5: 'side' }, fx: { 7: 'confetti' } },
];
// 幾位選手示範走位、伴舞、燈光和大螢幕。拍子從 1 算起
const B = b => (b - 1) * RULES.TPB, mv = (...l) => l.map(([b, x, y, d, r]) => ({ t: B(b), ...(d ? { d: d * RULES.TPB } : {}), x, y, r: r ?? 180 }));
// 隊形：[第幾拍, 事件, 值, 花幾拍]。算法和學生的隊形積木一樣
const squad = (d, ev) => { const r = buildTeam(ev.map(([b, k, v, n]) => ({ t: B(b), k, v, ...(n ? { d: n * RULES.TPB } : {}) })), d, d.poses, d.gests, 32), o = { crew: r.crew, poses: r.poses, mv: r.ops.map(p => ({ t: p.t, ...(p.d ? { d: p.d } : {}), x: p.v, y: p.w, r: 180, ...(p.l ? { l: 1 } : {}) })) }; if (r.gests.length) o.gests = r.gests; return o; };
const STAGING = {
  雷霆阿寶: d => ({ bg: [{ t: 0, k: '霓虹' }], say: [{ t: 0, s: '要打雷囉' }, { t: B(5), s: '' }], ...squad(d, [[1, 'n', 4], [1, 'form', '箭頭'], [9, 'form', '一字', 2], [9, 'mode', '左右相反'], [17, 'form', '圓形', 2], [17, 'mode', '一起'], [20, 'spin', 360, 5], [27, 'form', 'V字', 2]]) }),
  薄荷機兵: d => squad(d, [[1, 'n', 5], [1, 'form', '縱隊'], [1, 'mode', '一個接一個'], [13, 'form', '兩排', 2], [13, 'mode', '一起'], [25, 'form', '一字', 2], [25, 'mode', '一個接一個']]),
  深海鯨: () => ({ bg: [{ t: 0, k: '海洋' }], mv: mv([1, -150, 0], [9, 0, -60, 4], [17, 150, 0, 4], [25, 0, -40, 4]) }),
  砂糖風暴: () => ({ bg: [{ t: 0, k: '火焰' }], mv: mv([9, -140, 0, 2], [15, 140, 0, 3], [23, 0, 0, 2], [31, 0, -60, 1.5, 540]) }),
  北極星: () => ({ bg: [{ t: 0, k: '黑白' }, { t: B(17), k: '海洋' }], say: [{ t: B(17), s: '發光' }], ef: [{ t: 0, c: 0, b: -45, g: 0 }, { t: B(17), c: 0, b: 0, g: 0 }], sz: [{ t: B(17), v: 115 }] }),
  阿吉仔: () => ({ bg: [{ t: 0, k: '火焰' }], say: [{ t: 0, s: '廟口開場' }, { t: B(9), s: '' }], mv: mv([5, -110, -40, 2], [13, 110, -40, 3], [21, 0, 0, 2]) }),
};
export const DEMO_ENTRIES = LIST.map((s, i) => { const d = dance(s); return { id: 'd' + (i + 1), mech: s.mech, title: s.title, dance: { ...d, ...(STAGING[s.mech] ? STAGING[s.mech](d) : {}) } }; });
