// 合舞共編的後端（Cloudflare Worker「mech-dance-room」＋ Durable Object，一組一個）。規格見 docs/SPEC.md 第 9.1 節。
// 整組作品是一張「鍵 → 值」的表；伺服器只管先後順序、存檔、版本和廣播，不看內容。沒有帳號，也不收影像。
import { DurableObject } from 'cloudflare:workers';

const MAX_VAL = 24000, MAX_KEYS = 6000, MAX_MSG = 900000, MAX_MEM = 10, KEEP_DAYS = 60, SNAP_MS = 180000, SNAP_MAX = 40, DEAD_MAX = 1500;
const KEY = /^(n|[pg]:[0-7]|f:[0-3]|s:[0-7]|o|w|t:[0-3]:(\d|1[0-2])|b:[0-3]:[^\u0000-\u001f]{1,60}|v:[0-4]:[^\u0000-\u001f]{1,80})$/;
const secOf = k => (k[0] === 'b' ? k.slice(0, 3) : k[0] === 'v' ? 'v' : k[0] === 'p' || k[0] === 'g' ? 'p' : 'm'); // 一個區塊存成一列，少寫幾列
const OKHOST = h => /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(h) || h === 'mech-dance-battle.vercel.app' || /^mech-dance-battle-[a-z0-9-]+\.vercel\.app$/.test(h);
const name = s => [...String(s ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim()].slice(0, 6).join('') || '同學';

export default {
  async fetch(req, env) {
    const u = new URL(req.url), from = req.headers.get('Origin') || ''; let ok = false; try { ok = OKHOST(new URL(from).host); } catch { /* 沒有來源就擋 */ }
    if (!ok) return new Response('forbidden', { status: 403 });
    const head = { 'Access-Control-Allow-Origin': from, Vary: 'Origin', 'Cache-Control': 'no-store' }, json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...head, 'Content-Type': 'application/json' } });
    if (env.LIMIT) { const r = await env.LIMIT.limit({ key: req.headers.get('CF-Connecting-IP') || 'x' }); if (!r.success) return json({ ok: false, why: 'busy' }, 429); }
    if (u.pathname === '/new' && req.method === 'POST') {
      for (let i = 0; i < 8; i++) { const code = String(100000 + crypto.getRandomValues(new Uint32Array(1))[0] % 900000); if (await env.ROOM.get(env.ROOM.idFromName(code)).claim()) return json({ ok: true, code }); }
      return json({ ok: false, why: 'full' }, 503);
    }
    const m = u.pathname.match(/^\/(has|ws|doc)\/(\d{6})$/); if (!m) return json({ ok: false }, 404);
    const room = env.ROOM.get(env.ROOM.idFromName(m[2]));
    if (m[1] === 'has') return json({ ok: await room.has() });
    if (m[1] === 'doc') { const doc = await room.peek(); return json(doc ? { ok: true, doc } : { ok: false }); } // 老師收小組作品
    if (req.headers.get('Upgrade') !== 'websocket') return json({ ok: false }, 426);
    return room.fetch(req);
  },
};

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env); this.db = ctx.storage.sql; this.secs = null; this.who = new Set(); this.rate = new Map();
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }
  // 沒開過的代碼不建表，才不會被亂猜的人塞滿空房間
  async has() { return (await this.ctx.storage.get('open')) === 1; }
  async peek() { if (!(await this.has())) return null; this.load(); return this.doc(); }
  async claim() { if (await this.has()) return false; this.db.exec('CREATE TABLE IF NOT EXISTS sec(k TEXT PRIMARY KEY, v TEXT)'); this.db.exec('CREATE TABLE IF NOT EXISTS ver(id INTEGER PRIMARY KEY, t INTEGER, who TEXT, data TEXT)'); await this.ctx.storage.put('open', 1); await this.renew(true); return true; }
  async renew(force) { const now = Date.now(); if (!force) { this.exp ??= await this.ctx.storage.getAlarm(); if (this.exp && this.exp - now > (KEEP_DAYS - 1) * 864e5) return; } this.exp = now + KEEP_DAYS * 864e5; await this.ctx.storage.setAlarm(this.exp); }
  async alarm() { for (const w of this.ctx.getWebSockets()) w.close(4004, 'expired'); await this.ctx.storage.deleteAlarm(); await this.ctx.storage.deleteAll(); this.secs = null; }

  load() {
    if (this.secs) return; this.secs = new Map(); this.seq = 0; this.epoch = 0;
    for (const r of this.db.exec('SELECT k, v FROM sec')) { const o = JSON.parse(r.v); if (r.k === '_') { this.epoch = o.epoch; this.seq = Math.max(this.seq, o.epoch); continue; } this.secs.set(r.k, { q: o.q, a: new Map(o.a), d: new Map(o.d) }); this.seq = Math.max(this.seq, o.q); }
    const v = [...this.db.exec('SELECT t FROM ver ORDER BY id DESC LIMIT 1')][0]; this.snapAt = v ? v.t : 0;
  }
  sec(k) { let s = this.secs.get(k); if (!s) this.secs.set(k, s = { q: 0, a: new Map(), d: new Map() }); return s; }
  save(k) { const s = this.secs.get(k); while (s.d.size > DEAD_MAX) s.d.delete(s.d.keys().next().value); this.db.exec('INSERT OR REPLACE INTO sec(k, v) VALUES(?, ?)', k, JSON.stringify({ q: s.q, a: [...s.a], d: [...s.d] })); }
  doc() { const o = []; for (const s of this.secs.values()) o.push(...s.a); return o; }
  size() { let n = 0; for (const s of this.secs.values()) n += s.a.size; return n; }
  snap(who) { if (!this.size()) return; const now = Date.now(); this.db.exec('INSERT INTO ver(t, who, data) VALUES(?, ?, ?)', now, who, JSON.stringify(this.doc())); this.snapAt = now; this.db.exec('DELETE FROM ver WHERE id <= (SELECT id FROM ver ORDER BY id DESC LIMIT 1 OFFSET ?)', SNAP_MAX); }

  async fetch(req) {
    const p = new WebSocketPair(), [client, ws] = Object.values(p), q = new URL(req.url).searchParams, all = this.ctx.getWebSockets();
    if (!(await this.has())) { this.ctx.acceptWebSocket(ws); ws.send('{"t":"bye","why":"none"}'); return new Response(null, { status: 101, webSocket: client }); }
    const cid = (q.get('cid') || '').replace(/[^a-z0-9]/gi, '').slice(0, 24) || crypto.randomUUID().slice(0, 8), same = all.filter(w => w.deserializeAttachment()?.cid === cid);
    for (const w of same) { w.serializeAttachment(null); try { w.close(4001, 'moved'); } catch { /* 已經斷了 */ } } // 同一台重新連線：換掉舊的那條
    const live = this.members(); if (live.length >= MAX_MEM) { this.ctx.acceptWebSocket(ws); ws.send('{"t":"bye","why":"full"}'); return new Response(null, { status: 101, webSocket: client }); }
    this.load(); const used = new Set(live.map(m => m.color)); let color = same.length ? this.lastColor?.[cid] : null; if (color == null || used.has(color)) { color = 0; while (used.has(color)) color++; } (this.lastColor ||= {})[cid] = color;
    const id = crypto.randomUUID().slice(0, 6); this.ctx.acceptWebSocket(ws); ws.serializeAttachment({ id, cid, name: name(q.get('name')), color, page: '', sel: '', hold: '' });
    ws.send(JSON.stringify({ t: 'hi', id, seq: this.seq, doc: this.doc(), now: Date.now() })); this.tellMembers();
    return new Response(null, { status: 101, webSocket: client });
  }
  members() { return this.ctx.getWebSockets().map(w => w.deserializeAttachment()).filter(Boolean).map(({ cid, ...m }) => m); }
  tell(o, not) { const s = JSON.stringify(o); for (const w of this.ctx.getWebSockets()) if (w !== not && w.deserializeAttachment()) try { w.send(s); } catch { /* 正在斷線 */ } }
  tellMembers() { this.tell({ t: 'mem', list: this.members() }); }

  async webSocketMessage(ws, raw) {
    const me = ws.deserializeAttachment(); if (!me || typeof raw !== 'string' || raw.length > MAX_MSG) return;
    const now = Date.now(), r = this.rate.get(me.id) || { n: 0, t: now }; if (now - r.t > 1000) { r.n = 0; r.t = now; } if (++r.n > 60) return ws.close(4008, 'fast'); this.rate.set(me.id, r);
    let o; try { o = JSON.parse(raw); } catch { return; } if (!o) return; this.load();
    if (o.t === 'set') return this.set(ws, me, o);
    if (o.t === 'at') { const s = v => String(v ?? '').slice(0, 60); const next = { ...me, page: s(o.page).slice(0, 8), sel: s(o.sel), hold: s(o.hold) }; ws.serializeAttachment(next); return this.tell({ t: 'at', id: me.id, page: next.page, sel: next.sel, hold: next.hold }, ws); }
    if (o.t === 'clock') return ws.send(JSON.stringify({ t: 'clock', c: o.c, s: now }));
    if (o.t === 'play') return this.tell({ t: 'play', at: now + 1500, by: me.id });
    if (o.t === 'stop') return this.tell({ t: 'stop', by: me.id });
    if (o.t === 'mark') { this.snap(me.name); return this.sendVers(ws); }
    if (o.t === 'vers') return this.sendVers(ws);
    if (o.t === 'back') return this.back(me, o.v | 0);
  }
  sendVers(ws) { ws.send(JSON.stringify({ t: 'vers', list: [...this.db.exec('SELECT id, t, who FROM ver ORDER BY id DESC')] })); }
  async set(ws, me, o) {
    const now = Date.now(), seen = +o.seen || 0, dead = [], out = [], val = [], dirty = new Set(), list = Array.isArray(o.m) ? o.m.slice(0, MAX_KEYS) : []; let n = this.size(); const seq = this.seq + 1;
    const good = list.filter(e => Array.isArray(e) && typeof e[0] === 'string' && KEY.test(e[0]) && (e[1] === null || (e[1] !== undefined && JSON.stringify(e[1]).length <= MAX_VAL)));
    for (const e of list) if (!good.includes(e) && Array.isArray(e)) dead.push(String(e[0]));
    if (seen < this.epoch) dead.push(...good.map(e => e[0])); // 整份換回舊版本之後才到的修改，不算
    else {
      if (good.length && now - this.snapAt > SNAP_MS) this.snap([...this.who].join('、')), this.who.clear(); // 每隔幾分鐘，改之前先留一版
      for (let [k, v] of good) {
        const sk = secOf(k), s = this.sec(sk);
        if (v && Array.isArray(v.x)) { if (!/^t:\d:(\d|1[01])$/.test(k)) { dead.push(k); continue; } v = ((s.a.get(k) | 0) | v.x[0]) & ~v.x[1] & 65535; val.push([k, v]); } // 音樂的一列：開哪幾格、關哪幾格，照順序套用
        if (v === null) { if (s.a.delete(k)) n--; s.d.delete(k); s.d.set(k, seq); } else { if (s.d.get(k) > seen) { dead.push(k); continue; } if (!s.a.has(k)) { if (n >= MAX_KEYS) { dead.push(k); continue; } n++; } s.a.set(k, v); s.d.delete(k); } // 別人已經刪掉、我還不知道 → 刪除為準
        s.q = seq; dirty.add(sk); out.push([k, v]);
      }
    }
    if (out.length) { this.seq = seq; for (const k of dirty) this.save(k); this.who.add(me.name); this.tell({ t: 'set', m: out, seq, by: me.id }, ws); await this.renew(); }
    ws.send(JSON.stringify({ t: 'ack', id: o.id, seq: this.seq, dead, val }));
  }
  back(me, id) {
    const v = [...this.db.exec('SELECT data FROM ver WHERE id = ?', id)][0]; if (!v) return; this.snap(me.name); // 換回去之前，現在的樣子也留一版
    this.seq++; this.epoch = this.seq; for (const k of this.secs.keys()) this.secs.set(k, { q: this.seq, a: new Map(), d: new Map() });
    const doc = JSON.parse(v.data); for (const [k, val] of doc) { const s = this.sec(secOf(k)); s.q = this.seq; s.a.set(k, val); }
    this.ctx.storage.transactionSync(() => { for (const k of this.secs.keys()) this.save(k); this.db.exec("INSERT OR REPLACE INTO sec(k, v) VALUES('_', ?)", JSON.stringify({ epoch: this.epoch })); });
    this.tell({ t: 'doc', seq: this.seq, doc, by: me.id });
  }
  bye(ws) { const me = ws.deserializeAttachment(); if (me) { this.rate.delete(me.id); ws.serializeAttachment(null); this.tellMembers(); } }
  webSocketClose(ws, code) { this.bye(ws); try { ws.close(code === 1005 || code === 1006 ? 1000 : code); } catch { /* 已經關了 */ } }
  webSocketError(ws) { this.bye(ws); }
}
