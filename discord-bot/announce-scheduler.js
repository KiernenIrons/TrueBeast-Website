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
