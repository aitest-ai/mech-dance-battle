// 五關學習階梯：學會一個程式概念就解鎖一樣東西（規格見 docs/SPEC.md 第 6 節）。
// 每一關在「試跳」跳完後檢查。純函式，Node 也能跑。
import { RULES } from './score.js';

// passed：已經過了幾關（0～5）
export const unlocks = passed => ({ slots: passed >= 4 ? 8 : passed >= 1 ? 4 : 2, feet: passed >= 2, fx: passed >= 3, songs: passed >= 5 });
export const slotUnlockLevel = i => (i < 2 ? 0 : i < 4 ? 1 : 4);

// 走過程式樹（compile.js 回傳的 ir）裡的每一個節點，包含積木裡面的運算式
function walk(ir, fn) {
  const seen = new Set();
  const visit = n => {
    if (!n || typeof n !== 'object' || seen.has(n)) return; seen.add(n);
    if (Array.isArray(n)) return n.forEach(visit);
    fn(n);
    if (n.i) Object.values(n.i).forEach(visit);
    if (n.s1) visit(n.s1); if (n.s2) visit(n.s2);
  };
  visit(ir.start); Object.values(ir.procs || {}).forEach(p => visit(p.body)); Object.values(ir.msgs || {}).forEach(visit);
}
const has = (n, test) => { let f = false; walk({ start: [n] }, x => { if (test(x)) f = true; }); return f; };
const count = (ir, op) => { let k = 0; walk(ir, n => { if (n.o === op) k++; }); return k; };
const DANCE_OPS = new Set(['dance_pose', 'dance_hit', 'dance_gest', 'dance_wait']);

export const LEVELS = [
  {
    n: 1, name: '順序', goal: '把練習曲的 16 拍排滿，每一個舞步都要準時。', reward: '舞步格多了兩個',
    check({ compiled, result, songId }) {
      if (songId !== 'practice') return '這一關要用練習曲。';
      const cues = compiled.dance.cues;
      for (let b = 0; b < 16; b++) if (!cues.some(c => c.t === b * RULES.TPB)) return `第 ${b + 1} 拍還沒有舞步。`;
      if (new Set(cues.map(c => c.p)).size < 2) return '至少要用兩個不同的舞步。';
      if (!result.detail.moves.every(m => m.s >= 1)) return '有舞步沒有準時，看看時間軸上不是綠色的格子。';
      return null;
    },
  },
  {
    n: 2, name: '重複', goal: '用「重複」積木，跳出有重複、也有變化的舞。', reward: '可以用「腳步換成」積木了',
    check({ compiled, result }) {
      const ops = compiled.ir.stats.ops;
      if (!ops.control_repeat && !ops.control_forever && !ops.control_repeat_until) return '要用「重複」積木。';
      if (result.struct < 12) return '編排結構要 12 分以上：讓一段舞重複，再加一段不一樣的。';
      return null;
    },
  },
  {
    n: 3, name: '函式', goal: '做一個自己的積木當副歌，至少用兩次。', reward: '可以用「特效」積木了',
    check({ compiled }) {
      const ir = compiled.ir, procs = Object.values(ir.procs || {});
      if (!procs.length) return '到「函式積木」做一個自己的積木。';
      if (!procs.some(p => has(p.body, n => DANCE_OPS.has(n.o)))) return '自己做的積木裡面要有舞步。';
      if (count(ir, 'procedures_call') < 2) return '自己做的積木要用兩次以上。';
      return null;
    },
  },
  {
    n: 4, name: '變數', goal: '用變數來決定第幾拍、擺哪個舞步或等幾拍。', reward: '舞步格增加到 8 個',
    check({ compiled }) {
      const ir = compiled.ir;
      if (!count(ir, 'data_setvariableto') && !count(ir, 'data_changevariableby')) return '要用「變數」積木。';
      let used = false;
      walk(ir, n => { if (DANCE_OPS.has(n.o) && Object.values(n.i || {}).some(e => e && has(e, x => 'var' in x))) used = true; });
      if (!used) return '把變數放進舞步積木的數字裡。';
      return null;
    },
  },
  {
    n: 5, name: '如果', goal: '用「如果」和「現在第幾拍」，讓後半首跳得跟前半首不一樣。', reward: '所有歌曲都可以選了',
    check({ compiled, result }) {
      const ifs = []; walk(compiled.ir, n => { if (n.o === 'control_if' || n.o === 'control_if_else') ifs.push(n); });
      if (!ifs.length) return '要用「如果」積木。';
      if (!ifs.some(n => n.i && n.i.CONDITION && has(n.i.CONDITION, x => x.o === 'dance_beat'))) return '「如果」的條件裡要用「現在第幾拍」。';
      const bars = result.detail.bars, half = Math.floor(bars.length / 2);
      if (!bars.slice(half).some(b => !bars.slice(0, half).includes(b))) return '後半首要跳得跟前半首不一樣。';
      return null;
    },
  },
];

// level：要檢查第幾關（1～5）。回傳 { ok, why }
export function checkLevel(level, ctx) {
  const L = LEVELS[level - 1]; if (!L) return { ok: false, why: '' };
  const c = ctx.compiled;
  if (!c || c.error || !c.dance) return { ok: false, why: c && c.error || '' };
  if (c.dance.timeout) return { ok: false, why: '程式停不下來，先把它修好。' };
  if (!c.dance.cues.length && !(c.dance.hcues || []).length) return { ok: false, why: '程式裡還沒有排到任何舞步。' };
  const why = L.check(ctx);
  return { ok: !why, why: why || '' };
}
