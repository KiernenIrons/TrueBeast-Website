/**
 * TrueBeast Deck relay (truebeast-deck worker).
 *
 * One Durable Object per deck (= one PC's board). Everything connects OUT to it over
 * WebSockets, so there are no IPs, ports or Bluetooth:
 *   - role "pc":     truebeast.io/deck open on the PC (editor, pairing code, OBS + sounds)
 *   - role "helper": the TrueBeast Deck helper app (keys, volume, mic, apps, OBS)
 *   - role "device": a paired phone / tablet / browser (truebeast.io/d)
 * A device sends {t:'press', id}; the relay looks the button up in the saved board and
 * hands the action to whoever can run it (cloud for Twitch/Discord, the helper, or the
 * PC tab), then routes the result back as {t:'ack'}.
 *
 * The Directory object maps short pairing codes and signed-in accounts to decks, and
 * holds helpers that are waiting to be linked.
 */
import { DurableObject } from 'cloudflare:workers';

const FIREBASE_WEB_KEY = 'AIzaSyClA0dmz4D3TDbhwvWmUeVinW6A18NQUUU';
const ORIGINS = [/^https:\/\/(www\.)?truebeast\.io$/, /^http:\/\/localhost(:\d+)?$/, /^http:\/\/127\.0\.0\.1(:\d+)?$/];
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const PAIR_TTL = 10 * 60 * 1000;
const MAX_BOARD = 400 * 1024;

const HELPER_KINDS = new Set(['keys', 'text', 'media', 'mic', 'url', 'app']);
const CLOUD_KINDS = new Set(['twitch.clip', 'twitch.marker', 'twitch.ad', 'twitch.chat', 'discord.webhook']);

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

function rand(n, alphabet = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789') {
  const bytes = crypto.getRandomValues(new Uint8Array(n));
  let s = '';
  for (const b of bytes) s += alphabet[b % alphabet.length];
  return s;
}
async function sha(s) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function cors(req) {
  const o = req.headers.get('Origin') || '';
  return {
    'Access-Control-Allow-Origin': ORIGINS.some((r) => r.test(o)) ? o : 'https://truebeast.io',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}
function json(req, data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...cors(req) } });
}
const isId = (s, n = 40) => typeof s === 'string' && /^[A-Za-z0-9_-]+$/.test(s) && s.length <= n;
const clip = (s, n) => String(s ?? '').slice(0, n);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function firebaseUid(req) {
  const m = (req.headers.get('Authorization') || '').match(/^Bearer (.+)$/);
  if (!m) return null;
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${FIREBASE_WEB_KEY}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken: m[1] }),
  }).catch(() => null);
  if (!r || !r.ok) return null;
  const d = await r.json().catch(() => null);
  return d?.users?.[0]?.localId || null;
}

function findButton(board, id) {
  for (const p of board?.pages || []) for (const b of p.buttons || []) if (b && b.id === id) return b;
  return null;
}

// ---------------------------------------------------------------------------
// Worker entry
// ---------------------------------------------------------------------------

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors(req) });
    const url = new URL(req.url);
    const p = url.pathname;
    const dir = env.DIR.get(env.DIR.idFromName('dir'));
    const deck = (id) => env.DECK.get(env.DECK.idFromName(id));

    try {
      if (p === '/ws') {
        const id = url.searchParams.get('deck');
        if (!isId(id)) return new Response('bad deck', { status: 400 });
        return deck(id).fetch(req);
      }
      if (p === '/ws/helper-pending') return dir.fetch(req);

      if (p === '/api/new' && req.method === 'POST') {
        const body = await req.json().catch(() => ({}));
        const id = rand(14), key = rand(32);
        await deck(id).init(await sha(key), clip(body.name, 40) || 'My PC', id);
        return json(req, { deck: id, key });
      }

      // What a phone sees before pairing ("Control KIERNEN-PC?").
      if (p === '/api/peek' && req.method === 'POST') {
        const b = await req.json().catch(() => ({}));
        let id = b.deck, secret = b.secret;
        if (b.code) { const r = await dir.resolve(String(b.code)); if (!r) return json(req, { error: 'That code has expired or is wrong. Check the code on your PC.' }, 404); id = r.deck; secret = r.secret; }
        if (!isId(id)) return json(req, { error: 'Bad link.' }, 400);
        const r = await deck(id).peek(String(secret || ''));
        return r ? json(req, { ...r, deck: id, secret }) : json(req, { error: 'This pairing link has expired. Scan the new code on your PC.' }, 404);
      }

      if (p === '/api/pair' && req.method === 'POST') {
        const b = await req.json().catch(() => ({}));
        if (!isId(b.deck)) return json(req, { error: 'Bad link.' }, 400);
        const r = await deck(b.deck).pair(String(b.secret || ''), clip(b.name, 40) || 'Device');
        return r ? json(req, r) : json(req, { error: 'This pairing link has expired. Scan the new code on your PC.' }, 403);
      }

      // The helper app opens truebeast.io/deck#helper=<hid>.<hs>; that page calls this.
      if (p === '/api/helper/link' && req.method === 'POST') {
        const b = await req.json().catch(() => ({}));
        if (!isId(b.deck) || !(await deck(b.deck).checkKey(String(b.key || '')))) return json(req, { error: 'Not your deck.' }, 403);
        const ok = await dir.linkHelper(String(b.hid || ''), String(b.hs || ''), b.deck, String(b.key));
        return ok ? json(req, { ok: true }) : json(req, { error: 'The helper isn\'t waiting any more. Open it again from the tray.' }, 404);
      }

      // Signed-in accounts: keep the board when you move PC.
      if (p === '/api/mine' && req.method === 'POST') {
        const uid = await firebaseUid(req);
        if (!uid) return json(req, { error: 'Sign in first.' }, 401);
        const b = await req.json().catch(() => ({}));
        if (b.deck) {
          if (!isId(b.deck) || !(await deck(b.deck).checkKey(String(b.key || '')))) return json(req, { error: 'Not your deck.' }, 403);
          await dir.setMine(uid, { deck: b.deck, key: String(b.key) });
          return json(req, { ok: true });
        }
        return json(req, { mine: await dir.getMine(uid) });
      }

      if (p === '/api/twitch' && req.method === 'POST') {
        const b = await req.json().catch(() => ({}));
        if (!isId(b.deck)) return json(req, { error: 'Bad deck.' }, 400);
        const r = await deck(b.deck).setTwitch(String(b.key || ''), String(b.token || ''));
        return json(req, r, r.error ? 400 : 200);
      }

      if (p === '/' || p === '/health') return json(req, { ok: true, service: 'truebeast-deck' });
      return json(req, { error: 'Not found' }, 404);
    } catch (e) {
      return json(req, { error: e?.message || 'Server error' }, 500);
    }
  },
};

// ---------------------------------------------------------------------------
// Directory: pairing codes, accounts, helpers waiting to be linked
// ---------------------------------------------------------------------------

export class Directory extends DurableObject {
  async putCode(code, deck, secret, exp, old) {
    if (old) await this.ctx.storage.delete('code:' + old);
    await this.ctx.storage.put('code:' + code, { deck, secret, exp });
  }
  async resolve(code) {
    code = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length !== 6) return null;
    const r = await this.ctx.storage.get('code:' + code);
    if (!r) return null;
    if (r.exp < Date.now()) { await this.ctx.storage.delete('code:' + code); return null; }
    return r;
  }
  async setMine(uid, v) { await this.ctx.storage.put('uid:' + uid, v); }
  async getMine(uid) { return (await this.ctx.storage.get('uid:' + uid)) || null; }

  async fetch(req) {
    const url = new URL(req.url);
    const hid = url.searchParams.get('hid'), hs = url.searchParams.get('hs');
    if (!isId(hid) || !isId(hs, 64) || req.headers.get('Upgrade') !== 'websocket') return new Response('bad', { status: 400 });
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server, ['h:' + hid]);
    server.serializeAttachment({ hs: await sha(hs) });
    return new Response(null, { status: 101, webSocket: client });
  }
  async linkHelper(hid, hs, deck, key) {
    if (!isId(hid)) return false;
    const want = await sha(hs);
    for (const ws of this.ctx.getWebSockets('h:' + hid)) {
      if (ws.deserializeAttachment()?.hs !== want) continue;
      ws.send(JSON.stringify({ t: 'linked', deck, key }));
      return true;
    }
    return false;
  }
  webSocketMessage() {}
  webSocketClose(ws) { try { ws.close(); } catch {} }
}

// ---------------------------------------------------------------------------
// Deck: one board, its devices and live connections
// ---------------------------------------------------------------------------

export class Deck extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.env = env;
    // Keep-alive pings are answered without waking the object.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  async meta() { return (await this.ctx.storage.get('meta')) || null; }

  async init(keyHash, name, id) {
    await this.ctx.storage.put('meta', { id, keyHash, name, created: Date.now() });
    await this.ctx.storage.put('devices', {});
    await this.ctx.storage.put('state', {});
  }
  async checkKey(key) {
    const m = await this.meta();
    return !!(m && key && m.keyHash === (await sha(key)));
  }
  async peek(secret) {
    const m = await this.meta(), pair = await this.ctx.storage.get('pair');
    if (!m || !pair || pair.exp < Date.now() || !secret || pair.secretHash !== (await sha(secret))) return null;
    return { pcName: m.name };
  }
  async pair(secret, name) {
    if (!(await this.peek(secret))) return null;
    const devices = (await this.ctx.storage.get('devices')) || {};
    if (Object.keys(devices).length >= 20) {
      // Drop the longest-unused one rather than refusing.
      const oldest = Object.entries(devices).sort((a, b) => (a[1].lastUsed || 0) - (b[1].lastUsed || 0))[0];
      if (oldest) delete devices[oldest[0]];
    }
    const dev = rand(12), token = rand(32);
    devices[dev] = { name, tokenHash: await sha(token), created: Date.now(), lastUsed: Date.now() };
    await this.ctx.storage.put('devices', devices);
    const m = await this.meta();
    this.broadcast({ t: 'paired', name }, 'pc');
    await this.broadcastPresence();
    return { dev, token, pcName: m.name };
  }
  async setTwitch(key, token) {
    if (!(await this.checkKey(key))) return { error: 'Not your deck.' };
    if (!token) { await this.ctx.storage.delete('twitch'); await this.broadcastPresence(); return { ok: true }; }
    const r = await fetch('https://id.twitch.tv/oauth2/validate', { headers: { Authorization: 'OAuth ' + token } });
    if (!r.ok) return { error: 'Twitch didn\'t accept that sign-in. Try again.' };
    const v = await r.json();
    await this.ctx.storage.put('twitch', { token, userId: v.user_id, login: v.login, clientId: v.client_id, scopes: v.scopes || [], exp: Date.now() + (v.expires_in || 0) * 1000 });
    await this.broadcastPresence();
    return { ok: true, login: v.login };
  }

  // ---- connections ----

  async fetch(req) {
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('expected websocket', { status: 426 });
    const url = new URL(req.url);
    const role = url.searchParams.get('role'), key = url.searchParams.get('key') || '';
    const m = await this.meta();
    if (!m) return new Response('no such deck', { status: 404 });
    let dev = null;
    if (role === 'pc' || role === 'helper') {
      if (m.keyHash !== (await sha(key))) return new Response('bad key', { status: 403 });
    } else if (role === 'device') {
      dev = url.searchParams.get('dev');
      const devices = (await this.ctx.storage.get('devices')) || {};
      if (!isId(dev) || !devices[dev] || devices[dev].tokenHash !== (await sha(key))) return new Response('unpaired', { status: 403 });
    } else return new Response('bad role', { status: 400 });

    const [client, server] = Object.values(new WebSocketPair());
    const cid = rand(10);
    this.ctx.acceptWebSocket(server, [role, 'c:' + cid, ...(dev ? ['dev:' + dev] : [])]);
    server.serializeAttachment({ role, cid, dev, caps: {}, host: url.searchParams.get('host') ? clip(url.searchParams.get('host'), 40) : '' });
    server.send(JSON.stringify({
      t: 'hello', role, cid, pcName: m.name,
      board: (await this.ctx.storage.get('board')) || null,
      state: (await this.ctx.storage.get('state')) || {},
      presence: await this.presence(),
    }));
    if (dev) this.touch(dev);
    // Presence changes for the others once this socket is counted.
    this.ctx.waitUntil(this.broadcastPresence());
    return new Response(null, { status: 101, webSocket: client });
  }

  sockets(tag) { return this.ctx.getWebSockets(tag); }
  att(ws) { return ws.deserializeAttachment() || {}; }
  send(ws, msg) { try { ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg)); } catch {} }
  broadcast(msg, tag) { const s = JSON.stringify(msg); for (const ws of this.sockets(tag)) this.send(ws, s); }

  async presence() {
    const m = await this.meta();
    const devices = (await this.ctx.storage.get('devices')) || {};
    const online = new Set(this.sockets('device').map((ws) => this.att(ws).dev));
    const helpers = this.sockets('helper').map((ws) => this.att(ws));
    const pcs = this.sockets('pc').map((ws) => this.att(ws));
    const tw = await this.ctx.storage.get('twitch');
    return {
      pcName: m?.name || 'My PC',
      pc: pcs.length,
      helper: helpers.length ? { host: helpers[0].host || '', os: helpers[0].caps?.os || '', obs: !!helpers[0].caps?.obs, version: helpers[0].caps?.version || '' } : null,
      obs: [...pcs, ...helpers].some((a) => a.caps?.obs),
      twitch: tw ? { login: tw.login, expired: tw.exp && tw.exp < Date.now() } : null,
      devices: Object.entries(devices).map(([id, d]) => ({ id, name: d.name, online: online.has(id), lastUsed: d.lastUsed })),
    };
  }
  async broadcastPresence() { this.broadcast({ t: 'presence', presence: await this.presence() }); }

  async touch(dev) {
    const devices = (await this.ctx.storage.get('devices')) || {};
    if (!devices[dev]) return;
    if (Date.now() - (devices[dev].lastUsed || 0) < 60000) return;
    devices[dev].lastUsed = Date.now();
    await this.ctx.storage.put('devices', devices);
  }

  async setState(patch) {
    const state = (await this.ctx.storage.get('state')) || {};
    for (const [k, v] of Object.entries(patch || {})) { if (v === null) delete state[k]; else state[k] = v; }
    await this.ctx.storage.put('state', state);
    this.broadcast({ t: 'state', state });
  }

  async webSocketMessage(ws, raw) {
    if (typeof raw !== 'string' || raw.length > MAX_BOARD + 4096) return;
    let msg; try { msg = JSON.parse(raw); } catch { return; }
    const a = this.att(ws);
    const role = a.role;

    switch (msg.t) {
      case 'press': {
        if (role === 'helper') return;
        const board = await this.ctx.storage.get('board');
        const btn = findButton(board, String(msg.id || ''));
        if (!btn) return this.send(ws, { t: 'ack', n: msg.n, ok: false, err: 'That button was deleted.' });
        if (a.dev) this.touch(a.dev);
        return this.run(btn.action, ws, msg.n);
      }
      case 'run': // "Test" in the editor
        if (role === 'helper') return;
        return this.run(msg.action, ws, msg.n);
      case 'board': {
        if (role === 'helper' || !msg.board || !Array.isArray(msg.board.pages)) return;
        const s = JSON.stringify(msg.board);
        if (s.length > MAX_BOARD) return this.send(ws, { t: 'error', err: 'Board is too big (too many pictures?).' });
        await this.ctx.storage.put('board', msg.board);
        this.broadcast({ t: 'board', board: msg.board, by: a.cid });
        return;
      }
      case 'caps': {
        a.caps = { ...(msg.caps || {}) };
        if (msg.host) a.host = clip(msg.host, 40);
        ws.serializeAttachment(a);
        await this.broadcastPresence();
        return;
      }
      case 'state':
        if (role === 'device') return;
        return this.setState(msg.patch);
      case 'ack': {
        if (role === 'device') return;
        const to = this.sockets('c:' + String(msg.to || ''))[0];
        if (to) this.send(to, { t: 'ack', n: msg.n, ok: !!msg.ok, err: msg.err ? clip(msg.err, 300) : undefined });
        return;
      }
      case 'code': {
        if (role !== 'pc') return;
        const old = await this.ctx.storage.get('pair');
        const secret = rand(16), code = rand(6, CODE_ALPHABET), exp = Date.now() + PAIR_TTL;
        await this.ctx.storage.put('pair', { secretHash: await sha(secret), code, exp });
        const dir = this.env.DIR.get(this.env.DIR.idFromName('dir'));
        await dir.putCode(code, (await this.meta()).id, secret, exp, old?.code);
        return this.send(ws, { t: 'code', code, secret, exp });
      }
      case 'rename': {
        if (role !== 'pc') return;
        const m = await this.meta();
        m.name = clip(msg.name, 40) || m.name;
        await this.ctx.storage.put('meta', m);
        return this.broadcastPresence();
      }
      case 'removeDevice': {
        if (role !== 'pc') return;
        const devices = (await this.ctx.storage.get('devices')) || {};
        delete devices[String(msg.dev)];
        await this.ctx.storage.put('devices', devices);
        for (const s of this.sockets('dev:' + String(msg.dev))) { this.send(s, { t: 'unpaired' }); try { s.close(4003, 'unpaired'); } catch {} }
        return this.broadcastPresence();
      }
      case 'twitchOff':
        if (role !== 'pc') return;
        await this.ctx.storage.delete('twitch');
        return this.broadcastPresence();
    }
  }

  async webSocketClose(ws) {
    const a = this.att(ws);
    try { ws.close(); } catch {}
    // Live state from a source that just left is no longer true.
    const others = this.ctx.getWebSockets().filter((s) => s !== ws).map((s) => this.att(s));
    const patch = {};
    if (a.caps?.obs && !others.some((o) => o.caps?.obs)) patch.obs = null;
    if (a.role === 'helper' && !others.some((o) => o.role === 'helper')) patch.mic = null;
    if (Object.keys(patch).length) await this.setState(patch);
    await this.broadcastPresence();
  }
  async webSocketError(ws) { await this.webSocketClose(ws); }

  // ---- running actions ----

  pick(kind) {
    const all = this.ctx.getWebSockets().filter((s) => { const r = this.att(s).role; return r === 'pc' || r === 'helper'; });
    const helper = all.find((s) => this.att(s).role === 'helper');
    const pc = all.find((s) => this.att(s).role === 'pc');
    if (HELPER_KINDS.has(kind)) return helper ? { ws: helper } : { err: 'This button needs the Deck helper running on your PC.' };
    if (kind.startsWith('obs.')) {
      const s = all.find((x) => this.att(x).role === 'helper' && this.att(x).caps?.obs) || all.find((x) => this.att(x).caps?.obs);
      return s ? { ws: s } : { err: 'OBS isn\'t connected. Open OBS (and the deck page or helper on your PC).' };
    }
    if (kind === 'sound') return pc ? { ws: pc } : { err: 'Open truebeast.io/deck on your PC to play sounds.' };
    return { err: 'Unknown button type.' };
  }

  async run(action, ws, n, depth = 0) {
    const a = this.att(ws);
    const done = (ok, err) => this.send(ws, { t: 'ack', n, ok, err });
    const kind = String(action?.kind || '');
    if (!kind || kind === 'none') return done(false, 'This button has no action yet.');
    if (kind === 'page') return done(true); // handled on the device

    if (kind === 'multi') {
      if (depth > 0) return done(false, 'Multi-step inside multi-step isn\'t allowed.');
      const steps = (action.steps || []).slice(0, 12);
      for (const st of steps) {
        if (st.delay) await sleep(Math.min(10000, Math.max(0, Number(st.delay) || 0)));
        const r = await this.runOne(st.action || {}, a);
        if (!r.ok) return done(false, r.err);
      }
      return done(true);
    }
    const r = await this.runOne(action, a, n);
    if (r.forwarded) return; // the helper / PC tab answers with its own ack
    return done(r.ok, r.err);
  }

  // Cloud actions finish here; others are forwarded. Forwarded steps of a multi-step
  // action are fire-and-forget (ok as soon as they're sent).
  async runOne(action, a, nForward) {
    const kind = String(action?.kind || '');
    if (CLOUD_KINDS.has(kind)) return this.cloud(action);
    if (kind === 'page' || kind === 'none') return { ok: true };
    const t = this.pick(kind);
    if (t.err) return { ok: false, err: t.err };
    this.send(t.ws, { t: 'do', action, n: nForward ?? null, to: a.cid });
    return { ok: true, forwarded: nForward != null };
  }

  async cloud(action) {
    try {
      if (action.kind === 'discord.webhook') {
        const url = String(action.url || '');
        if (!/^https:\/\/(canary\.|ptb\.)?(discord|discordapp)\.com\/api\/webhooks\/\d+\/[\w-]+$/.test(url)) return { ok: false, err: 'That isn\'t a Discord webhook link.' };
        const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: clip(action.text, 2000), allowed_mentions: { parse: ['users'] } }) });
        return r.ok ? { ok: true } : { ok: false, err: `Discord said ${r.status}.` };
      }
      const tw = await this.ctx.storage.get('twitch');
      if (!tw) return { ok: false, err: 'Connect Twitch on truebeast.io/deck first.' };
      const h = { Authorization: 'Bearer ' + tw.token, 'Client-Id': tw.clientId, 'Content-Type': 'application/json' };
      const call = async (path, init) => {
        const r = await fetch('https://api.twitch.tv/helix' + path, { headers: h, ...init });
        if (r.status === 401) return { ok: false, err: 'Twitch sign-in expired. Reconnect Twitch on truebeast.io/deck.' };
        if (!r.ok) { const d = await r.json().catch(() => ({})); return { ok: false, err: d.message || `Twitch said ${r.status}.` }; }
        return { ok: true };
      };
      switch (action.kind) {
        case 'twitch.clip': return call(`/clips?broadcaster_id=${tw.userId}`, { method: 'POST' });
        case 'twitch.marker': return call('/streams/markers', { method: 'POST', body: JSON.stringify({ user_id: tw.userId, description: clip(action.text, 140) || undefined }) });
        case 'twitch.ad': return call('/channels/commercial', { method: 'POST', body: JSON.stringify({ broadcaster_id: tw.userId, length: [30, 60, 90, 120, 150, 180].includes(Number(action.length)) ? Number(action.length) : 30 }) });
        case 'twitch.chat': return call('/chat/messages', { method: 'POST', body: JSON.stringify({ broadcaster_id: tw.userId, sender_id: tw.userId, message: clip(action.text, 500) }) });
      }
      return { ok: false, err: 'Unknown Twitch action.' };
    } catch (e) {
      return { ok: false, err: e?.message || 'Failed.' };
    }
  }
}
