/**
 * Scheduled announcements (Admin → Announcements → Schedule).
 *
 * The site saves a scheduled announcement as a draft in Firestore
 * `announceDrafts` (kind 'v2draft') with extra fields:
 *   scheduledAt   ISO time to send at
 *   payloadJson   the finished Discord message body (built by the site, same as
 *                 what "Send to channel" posts through the worker)
 *   reactionsJson the auto reactions, already formatted
 *   schedStatus   '' (waiting) | 'sending' | 'failed'
 *   schedError    why it failed
 * Every 20 seconds this sends the ones that are due, adds the reactions, saves
 * a History entry (announcementHistoryV2) and deletes the draft, just like a
 * normal send from the admin panel. If the bot was down at the time, it sends
 * as soon as it's back.
 */

const { Routes } = require('discord.js');

const FIREBASE_PROJECT = process.env.FIREBASE_PROJECT_ID;
const FIREBASE_API_KEY = process.env.FIREBASE_API_KEY;
const FS_BASE = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT}/databases/(default)/documents`;

let client = null;
let running = false;

// ── Repeats (same as src/lib/repeat.ts: keep in step) ────────────────────────
// repeatJson = { freq: 'daily'|'weekly'|'monthly', days: [0-6, Sun=0], every: 1|2, time: 'HH:MM', tz, anchor: ISO }
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
function tzParts(ms, tz) {
    const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', weekday: 'short' });
    const o = {};
    for (const p of f.formatToParts(new Date(ms))) o[p.type] = p.value;
    return { y: +o.year, m: +o.month, d: +o.day, h: +o.hour % 24, mi: +o.minute, wd: DAY_NAMES.indexOf(o.weekday) };
}
function zoned(y, m, d, h, mi, tz) {
    const want = Date.UTC(y, m - 1, d, h, mi);
    let guess = want;
    for (let i = 0; i < 3; i++) { const p = tzParts(guess, tz); guess += want - Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi); }
    // A time skipped by the clocks going forward lands an hour early: send it just after the change instead.
    const p = tzParts(guess, tz);
    if (Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi) < want) guess += 3600000;
    return guess;
}
const dayNum = (y, m, d) => Math.floor(Date.UTC(y, m - 1, d) / 86400000);
function nextRun(rule, afterMs) {
    const [hh, mm] = String(rule.time || '').split(':').map(Number);
    if (!Number.isFinite(hh) || !Number.isFinite(mm) || !rule.tz) return null;
    const a = tzParts(new Date(rule.anchor).getTime(), rule.tz);
    const anchorDay = dayNum(a.y, a.m, a.d);
    const anchorMonday = anchorDay - ((a.wd + 6) % 7);
    const start = tzParts(afterMs, rule.tz);
    let day = dayNum(start.y, start.m, start.d);
    for (let i = 0; i < 800; i++, day++) {
        const dt = new Date(day * 86400000);
        const y = dt.getUTCFullYear(), m = dt.getUTCMonth() + 1, d = dt.getUTCDate(), wd = dt.getUTCDay();
        let ok = false;
        if (rule.freq === 'daily') ok = true;
        else if (rule.freq === 'weekly') {
            const week = Math.floor((day - anchorMonday) / 7);
            ok = (rule.days || []).includes(wd) && ((rule.every || 1) === 1 || ((week % 2) + 2) % 2 === 0);
        } else if (rule.freq === 'monthly') {
            ok = d === Math.min(a.d, new Date(Date.UTC(y, m, 0)).getUTCDate());
        }
        if (!ok) continue;
        const at = zoned(y, m, d, hh, mm, rule.tz);
        if (at > afterMs) return at;
    }
    return null;
}

// ── Firestore REST value conversion ──────────────────────────────────────────
function toValue(v) {
    if (v === null || v === undefined) return { nullValue: null };
    if (typeof v === 'boolean') return { booleanValue: v };
    if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
    if (typeof v === 'string') return { stringValue: v };
    if (Array.isArray(v)) return { arrayValue: { values: v.map(toValue) } };
    if (typeof v === 'object') return { mapValue: { fields: toFields(v) } };
    return { stringValue: String(v) };
}
function toFields(obj) {
    const out = {};
    for (const [k, v] of Object.entries(obj)) if (v !== undefined) out[k] = toValue(v);
    return out;
}
function fromValue(v) {
    if (!v) return null;
    if ('stringValue' in v) return v.stringValue;
    if ('integerValue' in v) return Number(v.integerValue);
    if ('doubleValue' in v) return v.doubleValue;
    if ('booleanValue' in v) return v.booleanValue;
    if ('nullValue' in v) return null;
    if ('timestampValue' in v) return v.timestampValue;
    if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromValue);
    if ('mapValue' in v) return fromFields(v.mapValue.fields || {});
    return null;
}
function fromFields(f) {
    const out = {};
    for (const [k, v] of Object.entries(f || {})) out[k] = fromValue(v);
    return out;
}

async function patchFields(id, fields) {
    const mask = Object.keys(fields).map(k => `updateMask.fieldPaths=${k}`).join('&');
    const res = await fetch(`${FS_BASE}/announceDrafts/${id}?${mask}&key=${FIREBASE_API_KEY}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: toFields(fields) }),
    });
    if (!res.ok) throw new Error(`Firestore ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

async function scheduledDrafts() {
    const res = await fetch(`${FS_BASE}:runQuery?key=${FIREBASE_API_KEY}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ structuredQuery: {
            from: [{ collectionId: 'announceDrafts' }],
            where: { fieldFilter: { field: { fieldPath: 'kind' }, op: 'EQUAL', value: { stringValue: 'v2draft' } } },
        } }),
    });
    if (!res.ok) throw new Error(`Firestore query ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const rows = await res.json();
    return rows.filter(r => r.document).map(r => ({ id: r.document.name.split('/').pop(), ...fromFields(r.document.fields) }))
        .filter(d => d.scheduledAt && d.payloadJson);
}

function describe(err) {
    const raw = err?.rawError;
    if (raw?.message) return `${raw.message}${raw.errors ? ` (${JSON.stringify(raw.errors).slice(0, 300)})` : ''}`;
    return err?.message || String(err);
}

async function sendOne(d) {
    await patchFields(d.id, { schedStatus: 'sending', schedError: '' });
    let msg;
    try {
        msg = await client.rest.post(Routes.channelMessages(d.channelId), { body: JSON.parse(d.payloadJson) });
    } catch (e) {
        const why = describe(e);
        console.error(`[Announce] scheduled "${d.name}" failed:`, why);
        await patchFields(d.id, { schedStatus: 'failed', schedError: why }).catch(() => {});
        return;
    }
    let reactions = [];
    try { reactions = JSON.parse(d.reactionsJson || '[]'); } catch { /* none */ }
    for (const emoji of reactions) {
        try { await client.rest.put(Routes.channelMessageOwnReaction(d.channelId, msg.id, encodeURIComponent(emoji))); }
        catch (e) { console.error(`[Announce] reaction ${emoji} failed:`, describe(e)); }
    }
    let state = null;
    try { state = JSON.parse(d.stateJson); } catch { /* keep null */ }
    const channelName = client.channels.cache.get(d.channelId)?.name || d.channelId;
    const histId = `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
    const entry = { id: histId, ts: Date.now(), channelId: d.channelId, channelName, messageId: msg.id, state, scheduled: true };
    await fetch(`${FS_BASE}/announcementHistoryV2/${histId}?key=${FIREBASE_API_KEY}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: toFields(entry) }),
    }).catch(e => console.error('[Announce] history save failed:', e.message));
    // Repeating: move it to its next date. One-off: it's done, delete the draft.
    let rule = null;
    try { rule = d.repeatJson ? JSON.parse(d.repeatJson) : null; } catch { /* treat as one-off */ }
    const next = rule ? nextRun(rule, Math.max(Date.now(), new Date(d.scheduledAt).getTime())) : null;
    if (next) {
        await patchFields(d.id, { scheduledAt: new Date(next).toISOString(), schedStatus: '', schedError: '', lastSentAt: new Date().toISOString(), sentCount: (Number(d.sentCount) || 0) + 1 })
            .catch(e => console.error('[Announce] reschedule failed:', e.message));
        console.log(`[Announce] sent repeating "${d.name}" to #${channelName}; next ${new Date(next).toISOString()}`);
        return;
    }
    await fetch(`${FS_BASE}/announceDrafts/${d.id}?key=${FIREBASE_API_KEY}`, { method: 'DELETE' })
        .catch(e => console.error('[Announce] draft delete failed:', e.message));
    console.log(`[Announce] sent scheduled "${d.name}" to #${channelName}`);
}

async function tick(firstRun) {
    if (running || !client?.isReady()) return;
    running = true;
    try {
        const now = Date.now();
        for (const d of await scheduledDrafts()) {
            // Cut off mid-send by a restart: we can't tell whether Discord got it,
            // so don't risk posting it twice. Show it as failed instead.
            if (d.schedStatus === 'sending') {
                if (firstRun) await patchFields(d.id, { schedStatus: 'failed', schedError: 'The bot restarted while sending this. Check the channel before sending it again.' }).catch(() => {});
                continue;
            }
            if (d.schedStatus === 'failed') continue;
            if (new Date(d.scheduledAt).getTime() > now) continue;
            await sendOne(d).catch(e => console.error('[Announce] send error:', e.message));
        }
    } catch (e) {
        console.error('[Announce] scheduler:', e.message);
    } finally { running = false; }
}

function startAnnounceScheduler(discordClient) {
    if (client) return;
    client = discordClient;
    tick(true);
    setInterval(() => tick(false), 20 * 1000);
    console.log('[Announce] scheduler running');
}

module.exports = { startAnnounceScheduler };
