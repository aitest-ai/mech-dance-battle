// 合舞的連線：自己改的馬上生效並送出去，別人改的照伺服器的順序套進來；斷線時照樣能改，連回來再補送。
// 沒有用到畫面，Node 也能測。規格見 docs/SPEC.md 第 9.1 節。
import { cleanVal } from './roomdoc.js';

export const HOST = globalThis.location && /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? 'http://127.0.0.1:8787' : 'https://mech-dance-room.yanglabkh.workers.dev';
export const api = async (path, opt) => { const r = await fetch(HOST + path, opt); return r.json(); };

export class Link {
  // on：{ doc(整份換掉), set(改了哪些鍵), mem(), play(at), stop(), vers(list), state(連線狀態), gone(原因) }
  constructor({ code, name, cid, on, host = HOST, headers, pend = null }) {
    Object.assign(this, { code, name, cid, on, host, headers, doc: new Map(), seq: 0, mine: new Map(), fly: new Map(), nextId: 1, queue: new Map(), srv: new Map(), members: [], me: null, up: false, off: 0, dead: false, tries: 0 });
    this.lost = pend ? { m: new Map(pend.m), seen: pend.seen } : null; this.open();
    this.net = e => { if (this.dead) return; if (e.type === 'offline') this.up && this.lose(0); else if (!this.up) { this.tries = 0; this.open(); } }; if (globalThis.window) { addEventListener('offline', this.net); addEventListener('online', this.net); }
  }
  open() {
    if (this.dead) return; clearTimeout(this.timer); this.drop(); const url = `${this.host.replace(/^http/, 'ws')}/ws/${this.code}?cid=${encodeURIComponent(this.cid)}&name=${encodeURIComponent(this.name)}`;
    const ws = this.ws = this.headers ? new WebSocket(url, { headers: this.headers }) : new WebSocket(url); this.heard = Date.now();
    ws.onmessage = e => { if (ws === this.ws) this.heard = Date.now(), this.asked = 0, e.data !== 'pong' && this.got(JSON.parse(e.data)); }; ws.onerror = () => {};
    ws.onclose = e => { if (ws === this.ws) this.lose(e.code); };
    // 沒有回音就當作斷了，不等瀏覽器慢慢發現：連線中最多等 9 秒；連上之後，送出東西 8 秒沒有回應就算斷線
    this.beat = setInterval(() => { const now = Date.now(); if (this.up ? this.asked && now - this.asked > 8000 : now - this.heard > 9000) return this.lose(0); if (this.up && Date.now() - (this.pinged || 0) > 20000) { this.pinged = now; this.asked ||= now; try { ws.send('ping'); } catch { /* 等下一次檢查 */ } } }, 1500);
  }
  // 放掉現在這條線，還沒確認的修改先收好
  drop() { clearInterval(this.beat); const ws = this.ws; this.ws = null; this.up = false; this.asked = 0; this.stash(); if (ws) { ws.onclose = ws.onmessage = null; try { ws.close(); } catch { /* 已經斷了 */ } } }
  lose(code) {
    this.drop(); if (code === 4001 || code === 4004) { this.dead = true; return this.on.gone && this.on.gone(code === 4001 ? 'moved' : 'none'); } if (this.dead) return;
    if (this.on.state) this.on.state(false); clearTimeout(this.timer); this.timer = setTimeout(() => this.open(), Math.min(8000, 600 * 1.7 ** this.tries++) * (0.7 + Math.random() * 0.6));
  }
  // 斷線時：還沒確認收到的修改全部收好，連回來再送
  stash() { const m = this.lost ? this.lost.m : new Map(), seen = this.lost ? this.lost.seen : this.seq; for (const f of this.fly.values()) for (const [k, v] of f) Link.add(m, k, v); for (const [k, v] of this.queue) Link.add(m, k, v); this.fly.clear(); this.queue.clear(); if (m.size) this.lost = { m, seen }; }
  pending() { const m = new Map(this.lost ? this.lost.m : []); for (const f of this.fly.values()) for (const [k, v] of f) Link.add(m, k, v); for (const [k, v] of this.queue) Link.add(m, k, v); return m.size ? { m: [...m], seen: this.lost ? this.lost.seen : this.seq } : null; }
  send(o) { if (this.up && this.ws.readyState !== 1) return this.lose(0); if (this.up) try { if (o.t === 'set') this.asked ||= Date.now(); this.ws.send(JSON.stringify(o)); } catch { /* 等重新連線 */ } }
  // 改東西：list = [[鍵, 值或 null], …]。先改自己的，稍後一起送
  // 音樂的一列是 16 個格子，很多人會同時點同一列：只送「開了哪幾格、關了哪幾格」{ x:[開, 關] }，由後端照順序套用。
  // srv ＝ 後端目前的樣子；畫面上看到的 ＝ srv 再套上自己還沒確認的修改
  static row = k => /^t:[0-3]:(\d|1[01])$/.test(k);
  static op = v => !!v && Array.isArray(v.x); // 積木也有 x（座標），所以要看是不是陣列
  static add(map, k, v) { const o = map.get(k); map.set(k, Link.op(v) && Link.op(o) ? { x: [(o.x[0] & ~v.x[1]) | v.x[0], (o.x[1] & ~v.x[0]) | v.x[1]] } : v); }
  view(k) { let v = this.srv.get(k) || 0; const on = m => { const o = m && m.get(k); if (Link.op(o)) v = (v | o.x[0]) & ~o.x[1]; }; on(this.lost && this.lost.m); for (const f of this.fly.values()) on(f); on(this.queue); this.doc.set(k, v); }
  put(list) {
    for (const [k, raw] of list) { const v = cleanVal(k, raw); if (v === null && raw !== null) continue;
      if (Link.row(k) && v !== null) { const now = this.doc.get(k) || 0, op = { x: [v & ~now, now & ~v] }; if (v === now) continue; this.doc.set(k, v); if (this.up) Link.add(this.queue, k, op); else { this.lost ||= { m: new Map(), seen: this.seq }; Link.add(this.lost.m, k, op); } continue; }
      if (v === null) this.doc.delete(k); else this.doc.set(k, v); if (!this.up) { this.lost ||= { m: new Map(), seen: this.seq }; this.lost.m.set(k, v); } else { this.queue.set(k, v); this.mine.set(k, Infinity); } }
    if (this.up && !this.qt) this.qt = setTimeout(() => this.flush(), 60);
  }
  flush(seen = this.seq) { clearTimeout(this.qt); this.qt = 0; if (!this.up || !this.queue.size) return; const id = this.nextId++, m = [...this.queue]; this.queue.clear(); this.fly.set(id, new Map(m)); this.send({ t: 'set', id, m, seen }); }
  load(doc) { this.doc = new Map(); for (const [k, v] of doc) { const c = cleanVal(k, v); if (c !== null) this.doc.set(k, c); } this.srv = new Map([...this.doc].filter(([k]) => Link.row(k))); }
  got(o) {
    if (o.t === 'bye') { this.close(); return this.on.gone && this.on.gone(o.why); }
    if (o.t === 'hi') {
      const first = !this.me; this.up = true; this.tries = 0; this.me = o.id; this.seq = o.seq; this.mine.clear(); this.load(o.doc); this.off = o.now - Date.now(); this.best = Infinity; for (let i = 0; i < 4; i++) setTimeout(() => this.send({ t: 'clock', c: Date.now() }), 200 + i * 350);
      const L = this.lost; this.lost = null; if (L) { for (const [k, v] of L.m) { if (Link.op(v)) { this.queue.set(k, v); this.view(k); continue; } if (v === null) this.doc.delete(k); else this.doc.set(k, v); this.queue.set(k, v); this.mine.set(k, Infinity); } this.flush(L.seen); }
      this.on.doc({ first, empty: !o.doc.length }); this.on.state && this.on.state(true); return;
    }
    if (o.t === 'ack') {
      const f = this.fly.get(o.id); this.fly.delete(o.id); if (!f) return; const val = [...(o.val || [])]; for (const [k, v] of val) { this.srv.set(k, v); this.view(k); } if (val.length) this.on.set(val.map(e => e[0])); for (const k of [...f.keys()]) if (Link.row(k)) f.delete(k); const dead = new Set(o.dead), gone = []; const busy = k => this.queue.has(k) || [...this.fly.values()].some(x => x.has(k));
      for (const k of f.keys()) { if (busy(k)) continue; this.mine.set(k, o.seq); if (dead.has(k)) { this.mine.delete(k); if (this.doc.delete(k)) gone.push(k); } } this.seq = Math.max(this.seq, o.seq); if (gone.length) this.on.set(gone); return; // 別人已經刪掉的：跟著刪掉
    }
    if (o.t === 'set') { const ch = []; this.seq = Math.max(this.seq, o.seq); for (const [k, raw] of o.m) { if (Link.row(k)) { this.srv.set(k, raw | 0); this.view(k); ch.push(k); continue; } if ((this.mine.get(k) || 0) > o.seq) continue; const v = cleanVal(k, raw); if (v === null) this.doc.delete(k); else this.doc.set(k, v); ch.push(k); } if (ch.length) this.on.set(ch, o.by); return; } // 我比較晚改的那一格，留我的
    if (o.t === 'doc') { this.seq = o.seq; this.mine.clear(); this.queue.clear(); this.fly.clear(); this.load(o.doc); return this.on.doc({ by: o.by, back: true }); }
    if (o.t === 'mem') { this.members = o.list; return this.on.mem(); }
    if (o.t === 'at') { const m = this.members.find(x => x.id === o.id); if (m) { Object.assign(m, { page: o.page, sel: o.sel, hold: o.hold }); this.on.mem(m); } return; }
    if (o.t === 'clock') { const n = Date.now(), rtt = n - o.c; if (rtt < this.best) { this.best = rtt; this.off = o.s + rtt / 2 - n; } return; }
    if (o.t === 'play') return this.on.play(o.at - this.off, o.by); if (o.t === 'stop') return this.on.stop(o.by); if (o.t === 'vers') return this.on.vers(o.list);
  }
  close() { this.dead = true; if (globalThis.window) { removeEventListener('offline', this.net); removeEventListener('online', this.net); } clearTimeout(this.timer); this.drop(); }
}
