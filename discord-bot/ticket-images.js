/**
 * Pictures attached to support tickets on truebeast.io.
 *
 * POST /api/ticket-images/<ticketId>            body = one JPEG → { name }
 * GET  /api/ticket-images/<ticketId>/<name>     the picture
 *
 * The site shrinks every picture to a JPEG before sending it (which also drops
 * photo location data), then saves the returned name on the ticket in Firestore
 * (`images` on the ticket, or on a reply). Visitors don't need an account to send a ticket, so
 * uploads are open but limited; names are random, so only people who can open
 * the ticket get the links.
 *
 * Files: /data/ticket-images/<ticketId>/<32 hex>.jpg. A sweep every 6 hours
 * removes pictures over a day old that no ticket mentions (never sent, or the
 * ticket was deleted). It only deletes when Firestore clearly answered.
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');

const FIREBASE_PROJECT = process.env.FIREBASE_PROJECT_ID;
const FIREBASE_API_KEY = process.env.FIREBASE_API_KEY;
const FS_BASE = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT}/databases/(default)/documents`;
const DATA_DIR = process.env.RECORDINGS_DIR || (fs.existsSync('/data') ? '/data' : path.join(__dirname, 'data'));
const DIR = path.join(DATA_DIR, 'ticket-images');

const MIN = 60 * 1000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_PER_TICKET = 60;
const MAX_TOTAL = 2 * 1024 * 1024 * 1024; // the volume is shared with recordings and puzzles
const PATH_RE = /^\/api\/ticket-images\/(TB-[A-Z0-9-]{4,40})(?:\/([a-f0-9]{32}\.jpg))?$/;

let totalBytes = 0;

const isTicketImagePath = p => p.startsWith('/api/ticket-images/');

function send(res, status, body) {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
}

const hits = new Map();
function tooMany(key, max, windowMs) {
    const now = Date.now();
    const list = (hits.get(key) || []).filter(t => now - t < windowMs);
    if (list.length >= max) return true;
    list.push(now);
    if (hits.size > 5000) hits.clear();
    hits.set(key, list);
    return false;
}

function readRaw(req) {
    return new Promise((resolve, reject) => {
        let size = 0; const chunks = [];
        req.on('data', c => {
            size += c.length;
            if (size <= MAX_BYTES) chunks.push(c);
            else if (size > MAX_BYTES * 3) req.destroy();
        });
        req.on('end', () => resolve(size > MAX_BYTES ? null : Buffer.concat(chunks)));
        req.on('error', reject);
        req.on('close', () => { if (!req.complete) reject(new Error('upload stopped')); });
    });
}

const isJpeg = b => b.length > 100 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

async function handleTicketImagesHttp(req, res, url) {
    const m = PATH_RE.exec(url.pathname);
    if (!m) return send(res, 404, { error: 'Not found' });
    const [, ticketId, name] = m;
    const dir = path.join(DIR, ticketId);

    if (name && req.method === 'GET') {
        const buf = await fsp.readFile(path.join(dir, name)).catch(() => null);
        if (!buf) return send(res, 404, { error: 'Not found' });
        res.writeHead(200, {
            'Content-Type': 'image/jpeg', 'Content-Length': buf.length, 'Cache-Control': 'private, max-age=86400',
            'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex', 'Content-Security-Policy': "default-src 'none'",
        });
        return res.end(buf);
    }
    if (name || req.method !== 'POST') return send(res, 405, { error: 'Not allowed' });

    const ip = req.headers['fly-client-ip'] || req.socket.remoteAddress;
    if (tooMany('m:' + ip, 20, MIN) || tooMany('d:' + ip, 150, DAY)) {
        return send(res, 429, { error: 'Too many pictures at once. Wait a minute and try again.' });
    }
    const body = await readRaw(req);
    if (!body) return send(res, 413, { error: 'That picture is too big.' });
    if (!isJpeg(body)) return send(res, 415, { error: 'That file isn\'t a picture.' });
    if (totalBytes + body.length > MAX_TOTAL) {
        console.error('[TicketImages] storage limit reached');
        return send(res, 507, { error: 'Pictures can\'t be added right now.' });
    }
    const existing = await fsp.readdir(dir).catch(() => []);
    if (existing.length >= MAX_PER_TICKET) return send(res, 409, { error: 'This ticket already has the most pictures it can hold.' });

    const file = crypto.randomBytes(16).toString('hex') + '.jpg';
    await fsp.mkdir(dir, { recursive: true });
    await fsp.writeFile(path.join(dir, file), body);
    totalBytes += body.length;
    return send(res, 200, { name: file });
}

/** The ticket as text, '' if it definitely doesn't exist, null if we couldn't tell. */
async function ticketText(id) {
    const r = await fetch(`${FS_BASE}/tickets/${encodeURIComponent(id)}?key=${FIREBASE_API_KEY}`).catch(() => null);
    if (r?.status === 404) {
        const e = await r.json().catch(() => null);
        return e?.error?.status === 'NOT_FOUND' && /document/i.test(e.error.message || '') ? '' : null;
    }
    return r?.ok ? r.text().catch(() => null) : null;
}

async function sweep() {
    let total = 0, removed = 0;
    for (const id of await fsp.readdir(DIR).catch(() => [])) {
        const dir = path.join(DIR, id);
        const files = [];
        for (const f of await fsp.readdir(dir).catch(() => [])) {
            const st = await fsp.stat(path.join(dir, f)).catch(() => null);
            if (st) files.push({ f, size: st.size, old: Date.now() - st.mtimeMs > DAY });
        }
        const text = files.some(x => x.old) ? await ticketText(id) : null;
        for (const x of files) {
            if (x.old && text !== null && !text.includes(x.f)) {
                await fsp.unlink(path.join(dir, x.f)).catch(() => {});
                removed++;
            } else total += x.size;
        }
        await fsp.rmdir(dir).catch(() => {}); // only works when empty
    }
    totalBytes = total;
    if (removed) console.log(`[TicketImages] removed ${removed} unused picture(s)`);
}

function startTicketImages() {
    const run = () => sweep().catch(e => console.error('[TicketImages] sweep failed:', e.message));
    run();
    setInterval(run, 6 * HOUR).unref();
}

module.exports = { isTicketImagePath, handleTicketImagesHttp, startTicketImages, sweep };
