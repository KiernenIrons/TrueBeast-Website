/**
 * Live drop countdowns on Discord (Admin → Store → Drops & banner → "Post a live countdown").
 *
 * One card per drop: the items releasing at the same time. The bot posts a
 * Components v2 card with a picture of the site's countdown (blurred photos,
 * DAYS / HRS / MIN), redrawn and swapped in every minute, plus a Discord
 * timestamp (<t:..:R>) that ticks live in everyone's client. Members press
 * 🔔 Remind me to get a DM when it drops. At release the same message turns
 * into "Out now" with the real photos, prices and a Shop button, and everyone
 * who asked is DM'd. Cancelled drops turn into "called off".
 * shop.js drives it: countdownTick(drops) every 15s.
 *
 * State: /data/drop-countdowns.json
 *   { [id]: { productIds, channelId, messageId, remind: [userId], shown, done, createdAt } }
 * customId prefix `dcd:`.
 */

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const {
    ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, ContainerBuilder, TextDisplayBuilder,
    MediaGalleryBuilder, MediaGalleryItemBuilder, SeparatorBuilder, MessageFlags, AttachmentBuilder, Routes,
} = require('discord.js');
const { createCanvas, loadImage, GlobalFonts } = require('@napi-rs/canvas');

for (const w of ['Bold', 'SemiBold']) {
    try { GlobalFonts.registerFromPath(path.join(__dirname, 'fonts', `BarlowCondensed-${w}.ttf`), `Barlow ${w}`); } catch { /* system font */ }
}

const DATA_DIR = process.env.RECORDINGS_DIR || (fs.existsSync('/data') ? '/data' : path.join(__dirname, 'data'));
const FILE = path.join(DATA_DIR, 'drop-countdowns.json');
const SITE = 'https://truebeast.io';
const ORANGE = 0xfb7c37;
const V2 = MessageFlags.IsComponentsV2;
const MIN = 60 * 1000;

let client = null;
let st = {};
const loaded = (async () => {
    try { st = JSON.parse(await fsp.readFile(FILE, 'utf8')); }
    catch (e) { if (e.code !== 'ENOENT') console.error('[Countdown] could not read state:', e.message); }
})();
let saving = Promise.resolve();
function save() {
    saving = saving.then(async () => {
        await fsp.mkdir(DATA_DIR, { recursive: true });
        await fsp.writeFile(FILE + '.tmp', JSON.stringify(st, null, 1));
        await fsp.rename(FILE + '.tmp', FILE);
    }).catch(e => console.error('[Countdown] save failed:', e.message));
    return saving;
}

function setCountdownClient(c) {
    client = c;
    // Announcements Kiernen designs (Admin → Announcements) can carry the live picture: spot them when the bot sends or edits one.
    c.on('messageCreate', m => { watchMessage(m).catch(() => {}); });
    c.on('messageUpdate', (_, m) => { watchMessage(m).catch(() => {}); });
    // Say so when Discord makes the bot wait on message edits (this is what froze the countdowns once).
    c.rest.on('rateLimited', (info) => {
        if (/\/channels\/\d+\/messages\/\d+/.test(info.route || info.url || '')) {
            console.warn(`[Countdown] Discord rate limit on ${info.method} ${info.route || info.url}: wait ${Math.round((info.timeToReset ?? info.retryAfter ?? 0) / 1000)}s (limit ${info.limit}, global ${!!info.global}, scope ${info.scope || ''})`);
        }
    });
}
const guild = () => client?.guilds.cache.first() || null;

function money(amount, currency) {
    if (!amount) return '';
    try { return new Intl.NumberFormat('en-IE', { style: 'currency', currency: currency || 'EUR' }).format(Number(amount)); }
    catch { return `${amount} ${currency || ''}`.trim(); }
}

/** Where a countdown stands, from its items' drops. */
function view(entry, drops) {
    const items = entry.productIds.map(id => drops[id]).filter(Boolean);
    const waiting = items.filter(d => d.status === 'scheduled');
    const out = items.filter(d => d.status === 'released');
    const times = waiting.map(d => d.releaseAt).filter(Boolean).sort();
    const state = waiting.length ? 'scheduled' : out.length ? 'released' : 'cancelled';
    // "Coming soon" (no date) items keep their names secret, like on the site.
    const secret = state === 'scheduled' && !times.length;
    return { items, waiting, out, state, releaseAt: times[0] || null, secret };
}

// ── The picture ──────────────────────────────────────────────────────────────
const W = 1200, H = 630;
const imgCache = new Map();
async function photo(url) {
    if (!url) return null;
    if (imgCache.has(url)) return imgCache.get(url);
    let im = null;
    try {
        const u = new URL(url); u.searchParams.set('width', '96'); // Shopify resizes; a blur needs very little
        const r = await fetch(u.toString(), { signal: AbortSignal.timeout(8000) });
        if (r.ok) im = await loadImage(Buffer.from(await r.arrayBuffer()));
    } catch { /* plain background */ }
    if (imgCache.size > 40) imgCache.clear();
    imgCache.set(url, im);
    return im;
}

function parts(ms) {
    const mins = Math.max(0, Math.ceil(ms / MIN)); // the last minute shows 00 00 01, never 00 00 00 before it's out
    return { d: Math.floor(mins / 1440), h: Math.floor(mins / 60) % 24, m: mins % 60 };
}

function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

async function photoLarge(url) {
    if (!url) return null;
    const k = `L:${url}`;
    if (imgCache.has(k)) return imgCache.get(k);
    let im = null;
    try {
        const u = new URL(url); u.searchParams.set('width', '600');
        const r = await fetch(u.toString(), { signal: AbortSignal.timeout(8000) });
        if (r.ok) im = await loadImage(Buffer.from(await r.arrayBuffer()));
    } catch { /* skip */ }
    if (imgCache.size > 40) imgCache.clear();
    imgCache.set(k, im);
    return im;
}

/** After release: the real photos side by side under an OUT NOW pill. */
async function renderOutNow(images) {
    const c = createCanvas(W, H);
    const ctx = c.getContext('2d');
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#3a1420'); bg.addColorStop(0.5, '#2a1030'); bg.addColorStop(1, '#1b1019');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
    const ims = (await Promise.all(images.slice(0, 4).map(photoLarge))).filter(Boolean);
    const top = 150, bottom = 520, pad = 40, gap = 24;
    if (ims.length) {
        const cw = (W - pad * 2 - gap * (ims.length - 1)) / ims.length, ch = bottom - top;
        ims.forEach((im, i) => {
            const x = pad + i * (cw + gap);
            ctx.save();
            roundRect(ctx, x, top, cw, ch, 22); ctx.clip();
            ctx.fillStyle = '#ffffff'; ctx.fillRect(x, top, cw, ch);
            const k = Math.min(cw / im.width, ch / im.height);
            ctx.drawImage(im, x + (cw - im.width * k) / 2, top + (ch - im.height * k) / 2, im.width * k, im.height * k);
            ctx.restore();
        });
    }
    ctx.textAlign = 'center';
    ctx.font = '40px "Barlow Bold"';
    ctx.letterSpacing = '4px';
    const pill = 'OUT NOW';
    const pw = ctx.measureText(pill).width + 80, ph = 70, px = (W - pw) / 2, py = 45;
    roundRect(ctx, px, py, pw, ph, ph / 2);
    ctx.fillStyle = '#fb7c37'; ctx.fill();
    ctx.fillStyle = '#1b1019';
    ctx.fillText(pill, W / 2 + 2, py + 50);
    ctx.letterSpacing = '3px';
    ctx.font = '30px "Barlow SemiBold"';
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.fillText('TRUEBEAST.IO/MERCH', W / 2, 580);
    return c.encode('jpeg', 88);
}

/** Hours view, for Announcement channels (Discord lets the bot edit a message there only a few times an hour). */
function hoursLeft(ms) {
    const hrs = Math.max(0, Math.floor(ms / (60 * MIN)));
    return { d: Math.floor(hrs / 24), h: hrs % 24, under: ms > 0 && ms < 60 * MIN };
}

async function renderCountdown(images, releaseAt, coarse = false) {
    const c = createCanvas(W, H);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#120a11';
    ctx.fillRect(0, 0, W, H);

    // Photos side by side, drawn tiny then stretched (smooth = blur): shapes and colours, no details.
    const ims = (await Promise.all(images.slice(0, 4).map(photo))).filter(Boolean);
    if (ims.length) {
        const small = createCanvas(48, 25);
        const s = small.getContext('2d');
        s.fillStyle = '#120a11'; s.fillRect(0, 0, 48, 25);
        const cw = 48 / ims.length;
        ims.forEach((im, i) => {
            const k = Math.max(cw / im.width, 25 / im.height);
            const w = im.width * k, h = im.height * k;
            s.drawImage(im, i * cw + (cw - w) / 2, (25 - h) / 2, w, h);
        });
        const tiny = createCanvas(16, 9);
        tiny.getContext('2d').drawImage(small, 0, 0, 16, 9);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(tiny, -60, -40, W + 120, H + 80);
    }
    const g = ctx.createRadialGradient(W / 2, H / 2, 80, W / 2, H / 2, W * 0.7);
    g.addColorStop(0, 'rgba(10,6,12,0.5)');
    g.addColorStop(1, 'rgba(10,6,12,0.85)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    ctx.textAlign = 'center';
    const pill = releaseAt ? 'DROPS IN' : 'COMING SOON';
    ctx.font = '34px "Barlow Bold"';
    ctx.letterSpacing = '3px';
    const pw = ctx.measureText(pill).width + 100, ph = 64, px = (W - pw) / 2, py = 112;
    roundRect(ctx, px, py, pw, ph, ph / 2);
    ctx.fillStyle = '#fb7c37';
    ctx.fill();
    const lx = px + 34, ly = py + ph / 2; // padlock
    ctx.strokeStyle = '#1b1019'; ctx.lineWidth = 3.5;
    roundRect(ctx, lx - 11, ly - 3, 22, 17, 3); ctx.stroke();
    ctx.beginPath(); ctx.arc(lx, ly - 4, 7, Math.PI, 0); ctx.stroke();
    ctx.fillStyle = '#1b1019';
    ctx.fillText(pill, px + pw / 2 + 18, py + 45);

    const coarseLeft = coarse && releaseAt ? hoursLeft(new Date(releaseAt).getTime() - Date.now()) : null;
    if (coarseLeft?.under) {
        ctx.letterSpacing = '2px';
        ctx.fillStyle = '#ffffff';
        ctx.font = '150px "Barlow Bold"';
        ctx.fillText('UNDER 1 HOUR', W / 2, 380);
    } else if (coarseLeft) {
        const gap = 360, x0 = W / 2 - gap / 2;
        [[coarseLeft.d, 'DAYS'], [coarseLeft.h, 'HRS']].forEach(([v, label], i) => {
            const x = x0 + i * gap;
            ctx.letterSpacing = '0px';
            ctx.fillStyle = '#ffffff';
            ctx.font = '210px "Barlow Bold"';
            ctx.fillText(String(v).padStart(2, '0'), x, 400);
            ctx.font = '34px "Barlow SemiBold"';
            ctx.letterSpacing = '4px';
            ctx.fillStyle = '#d6c9d3';
            ctx.fillText(label, x, 462);
        });
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        ctx.beginPath(); ctx.arc(W / 2, 285, 9, 0, Math.PI * 2); ctx.arc(W / 2, 345, 9, 0, Math.PI * 2); ctx.fill();
    } else if (releaseAt) {
        const { d, h, m } = parts(new Date(releaseAt).getTime() - Date.now());
        const gap = 300, x0 = W / 2 - gap;
        [[d, 'DAYS'], [h, 'HRS'], [m, 'MIN']].forEach(([v, label], i) => {
            const x = x0 + i * gap;
            ctx.letterSpacing = '0px';
            ctx.fillStyle = '#ffffff';
            ctx.font = '210px "Barlow Bold"';
            ctx.fillText(String(v).padStart(2, '0'), x, 400);
            ctx.font = '34px "Barlow SemiBold"';
            ctx.letterSpacing = '4px';
            ctx.fillStyle = '#d6c9d3';
            ctx.fillText(label, x, 462);
        });
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        for (const x of [x0 + gap / 2, x0 + gap * 1.5]) {
            ctx.beginPath(); ctx.arc(x, 285, 9, 0, Math.PI * 2); ctx.arc(x, 345, 9, 0, Math.PI * 2); ctx.fill();
        }
    } else {
        ctx.letterSpacing = '2px';
        ctx.fillStyle = '#ffffff';
        ctx.font = '150px "Barlow Bold"';
        ctx.fillText('STAY TUNED', W / 2, 380);
    }
    ctx.letterSpacing = '3px';
    ctx.font = '30px "Barlow SemiBold"';
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.fillText('TRUEBEAST.IO/MERCH', W / 2, 565);
    return c.encode('jpeg', 88);
}

// ── The message ──────────────────────────────────────────────────────────────
const td = s => new TextDisplayBuilder().setContent(s);
const shopUrl = items => items.length === 1 ? `${SITE}/merch/${items[0].handle}` : `${SITE}/merch`;
const priceOf = d => d.price ? ` · ${money(d.price, d.currency)}${d.compareAt ? ` ~~${money(d.compareAt, d.currency)}~~` : ''}` : '';

async function buildMessage(id, entry, drops) {
    const v = view(entry, drops);
    const c = new ContainerBuilder().setAccentColor(ORANGE);
    const files = [];

    if (v.state === 'released') {
        const head = v.out.length === 1 ? `## 🛍️ Out now: ${v.out[0].title}` : '## 🛍️ The drop is live!';
        const one = v.out[0];
        const list = v.out.length > 1
            ? '\n' + v.out.map(d => `- [**${d.title}**](${SITE}/merch/${d.handle})${priceOf(d)}`).join('\n')
            : one.price ? `\n**${money(one.price, one.currency)}**${one.compareAt ? ` ~~${money(one.compareAt, one.currency)}~~` : ''}` : '';
        c.addTextDisplayComponents(td(`${head}\nIt just dropped. Go get it before it's gone!${list}`.slice(0, 3900)));
        const pics = v.out.filter(d => d.image).slice(0, 10);
        if (pics.length) c.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(...pics.map(d => new MediaGalleryItemBuilder().setURL(d.image).setDescription(d.title.slice(0, 1000)))));
        c.addActionRowComponents(new ActionRowBuilder().addComponents(
            new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(v.out.length === 1 ? 'Buy now' : 'Shop the drop').setEmoji('🛒').setURL(shopUrl(v.out))));
        return { components: [c], files };
    }
    if (v.state === 'cancelled') {
        c.addTextDisplayComponents(td('## This drop has been called off\nKeep an eye on the store for what\'s next.'));
        c.addActionRowComponents(new ActionRowBuilder().addComponents(
            new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('See the store').setURL(`${SITE}/merch`)));
        return { components: [c], files };
    }

    const name = `countdown-${crypto.randomBytes(3).toString('hex')}.jpg`; // new name each time: Discord never shows a cached old picture
    files.push(new AttachmentBuilder(await renderCountdown(v.waiting.map(d => d.image).filter(Boolean), v.releaseAt), { name }));
    const t = v.releaseAt ? Math.floor(new Date(v.releaseAt).getTime() / 1000) : null;
    const head = v.secret ? '## 👀 Something new is coming'
        : v.waiting.length === 1 ? `## 🔒 New drop: ${v.waiting[0].title}` : `## 🔒 New drop: ${v.waiting.length} new pieces`;
    const when = t ? `Drops **<t:${t}:R>** · <t:${t}:F> (your time)` : 'Date coming soon.';
    const list = !v.secret && v.waiting.length > 1 ? '\n' + v.waiting.map(d => `- ${d.title}`).join('\n') : '';
    c.addTextDisplayComponents(td(`${head}\n${when}${list}`.slice(0, 3900)));
    c.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(`attachment://${name}`)));
    c.addSeparatorComponents(new SeparatorBuilder().setDivider(false));
    c.addTextDisplayComponents(td('-# Press 🔔 Remind me and the bot DMs you the moment it drops.'));
    const n = entry.remind?.length || 0;
    c.addActionRowComponents(new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`dcd:remind:${id}`).setStyle(ButtonStyle.Primary).setEmoji('🔔').setLabel(n ? `Remind me (${n} waiting)` : 'Remind me'),
        new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(v.secret ? 'See the store' : 'See the teaser').setURL(v.secret ? `${SITE}/merch` : shopUrl(v.waiting))));
    return { components: [c], files };
}

/** What the card shows right now; the message is only edited when this changes. */
function shownKey(entry, drops) {
    const v = view(entry, drops);
    if (v.state !== 'scheduled') return `end:${v.state}:${v.out.map(d => d.productId).join(',')}`;
    const p = v.releaseAt ? parts(new Date(v.releaseAt).getTime() - Date.now()) : null;
    return [v.releaseAt || 'soon', p ? `${p.d}:${p.h}:${p.m}` : '', v.waiting.map(d => `${d.title}|${d.image}`).join(','), entry.remind?.length || 0].join('|');
}

async function fetchMessage(entry) {
    const ch = await client.channels.fetch(entry.channelId).catch(() => null);
    if (!ch?.isTextBased()) return { ch: null, msg: null };
    const msg = await ch.messages.fetch(entry.messageId).catch(() => null);
    return { ch, msg };
}

async function remindEveryone(entry, drops) {
    const ids = [...new Set(entry.remind || [])];
    entry.remind = [];
    await save();
    const v = view(entry, drops);
    const what = v.out.length === 1 ? `**${v.out[0].title}** just dropped!` : 'The TrueBeast merch drop is live!';
    for (const id of ids) {
        try {
            const u = await client.users.fetch(id);
            await u.send({
                content: `🛍️ ${what} You asked for a heads-up, so here it is.`,
                components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(v.out.length === 1 ? 'Buy now' : 'Shop the drop').setEmoji('🛒').setURL(shopUrl(v.out)))],
            });
        } catch { /* DMs closed */ }
        await new Promise(r => setTimeout(r, 300));
    }
    console.log(`[Countdown] Reminded ${ids.length} people`);
}

// ── Driven by shop.js ────────────────────────────────────────────────────────
// A Discord call that never comes back (discord.js quietly waits out rate limits, however
// long) once froze every countdown, so each call gets a time limit and the loop a watchdog.
let busy = false;
let busySince = 0;
const API_TIMEOUT = 20 * 1000;
function timed(p, what) {
    let t;
    return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(Object.assign(new Error(`${what} took over ${API_TIMEOUT / 1000}s`), { timedOut: true })), API_TIMEOUT); })])
        .finally(() => clearTimeout(t));
}
async function countdownTick(drops) {
    if (!client?.isReady()) return;
    if (busy && Date.now() - busySince < 3 * MIN) return;
    if (busy) console.error('[Countdown] previous update stuck for 3+ minutes; starting a fresh one');
    busy = true;
    busySince = Date.now();
    try {
        await loaded;
        for (const [id, entry] of Object.entries(st)) {
            if (entry.done) continue;
            try {
                const key = shownKey(entry, drops);
                if (entry.shown === key) continue;
                const { msg } = await fetchMessage(entry);
                if (!msg) { entry.done = true; await save(); continue; } // deleted by hand: stop
                const wasCounting = !entry.shown.startsWith('end:');
                await timed(msg.edit({ ...(await buildMessage(id, entry, drops)), attachments: [] }), 'Editing the countdown card');
                entry.shown = key;
                if (key.startsWith('end:')) {
                    entry.done = true;
                    if (wasCounting && key.startsWith('end:released') && entry.remind?.length) remindEveryone(entry, drops).catch(e => console.error('[Countdown] reminders:', e.message));
                }
                await save();
            } catch (e) { console.error('[Countdown]', id, e.message); }
        }
        await refreshLive(drops).catch(e => console.error('[Countdown] live:', e.message));
    } finally { busy = false; }
}

// ── Admin (shop.js routes) ───────────────────────────────────────────────────
async function countdownChannels() {
    const g = guild();
    if (!g) return { online: false, channels: [] };
    const channels = g.channels.cache
        .filter(c => c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement)
        .sort((a, b) => (a.parent?.position ?? -1) - (b.parent?.position ?? -1) || a.position - b.position)
        .map(c => ({ id: c.id, name: c.name, category: c.parent?.name || '' }));
    return { online: true, channels };
}

/** Live countdowns, for the admin list. */
async function countdownList() {
    await loaded;
    const g = guild();
    return Object.entries(st).filter(([, e]) => !e.done).map(([id, e]) => ({
        id, productIds: e.productIds, channelId: e.channelId, waiting: e.remind?.length || 0,
        url: g ? `https://discord.com/channels/${g.id}/${e.channelId}/${e.messageId}` : '',
    }));
}

async function postCountdown(productIds, channelId, drops) {
    await loaded;
    const g = guild();
    if (!g) throw new Error('The Discord bot isn\'t online yet. Try again in a minute.');
    const ids = [...new Set(productIds)].filter(id => drops[id]?.status === 'scheduled');
    if (!ids.length) throw new Error('Pick at least one scheduled drop.');
    const ch = g.channels.cache.get(channelId);
    if (!ch?.isTextBased()) throw new Error('Pick a text channel.');
    // Re-posting the same items replaces their old card and keeps the people already waiting.
    const remind = new Set();
    for (const [oid, e] of Object.entries(st)) {
        if (e.done || !e.productIds.some(p => ids.includes(p))) continue;
        (e.remind || []).forEach(u => remind.add(u));
        const { msg } = await fetchMessage(e);
        if (msg) await msg.delete().catch(() => {});
        delete st[oid];
    }
    const id = crypto.randomBytes(5).toString('hex');
    const entry = { productIds: ids, channelId: ch.id, messageId: '', remind: [...remind], shown: '', done: false, createdAt: new Date().toISOString() };
    const msg = await ch.send({ ...(await buildMessage(id, entry, drops)), flags: V2 });
    entry.messageId = msg.id;
    entry.shown = shownKey(entry, drops);
    st[id] = entry;
    await save();
    return countdownList();
}

async function removeCountdown(id) {
    await loaded;
    const e = st[id];
    if (!e) return countdownList();
    if (!e.done) { const { msg } = await fetchMessage(e); if (msg) await msg.delete().catch(() => {}); }
    delete st[id];
    await save();
    return countdownList();
}

// ── The live picture inside your own announcements ───────────────────────────
// An announcement made in Admin → Announcements can include the picture at
// https://truebeast-beast-bot.fly.dev/api/countdown/at-<unix>.jpg (unix = the drop's release time).
// Discord fetches a picture once per address, so each minute the bot edits the
// message to point at ?m=<new> and Discord fetches the fresh one. At release the
// picture becomes OUT NOW with the real photos, and Remind me buttons
// (custom_id dcd:remind:at-<unix>) DM everyone who pressed them.
const SELF = process.env.PUBLIC_URL || 'https://truebeast-beast-bot.fly.dev';
const LIVE_FILE = path.join(DATA_DIR, 'drop-countdown-live.json');
const LIVE_RE = /\/api\/countdown\/(at-\d{9,11})\.jpg/;
let lv = { messages: {}, keys: {} }; // messages: { [messageId]: { channelId, key, shown, done } }, keys: { [key]: { remind: [], state } }
const lvLoaded = (async () => {
    try { lv = { messages: {}, keys: {}, ...JSON.parse(await fsp.readFile(LIVE_FILE, 'utf8')) }; }
    catch (e) { if (e.code !== 'ENOENT') console.error('[Countdown] could not read live state:', e.message); }
})();
let lvSaving = Promise.resolve();
function saveLive() {
    lvSaving = lvSaving.then(async () => {
        await fsp.mkdir(DATA_DIR, { recursive: true });
        await fsp.writeFile(LIVE_FILE + '.tmp', JSON.stringify(lv, null, 1));
        await fsp.rename(LIVE_FILE + '.tmp', LIVE_FILE);
    }).catch(e => console.error('[Countdown] live save failed:', e.message));
    return lvSaving;
}

/** The drops releasing at a key's time and where they stand. */
function keyView(key, drops) {
    const t = Number(String(key).slice(3)) * 1000;
    const items = Object.values(drops).filter(d => d.releaseAt && Math.floor(new Date(d.releaseAt).getTime() / 1000) * 1000 === t);
    const waiting = items.filter(d => d.status === 'scheduled');
    const out = items.filter(d => d.status === 'released');
    const state = waiting.length ? 'scheduled' : out.length ? 'released' : 'none';
    return { t, items, waiting, out, state };
}
/** What the picture shows right now. coarse = hours view (Announcement channels). */
function keyShown(key, drops, coarse = false) {
    const v = keyView(key, drops);
    if (v.state !== 'scheduled') return `end:${v.state}`;
    const imgs = v.waiting.map(d => d.image).join(',');
    if (coarse) {
        const c = hoursLeft(v.t - Date.now());
        return `h|${c.under ? 'under' : `${c.d}:${c.h}`}|${imgs}`;
    }
    const p = parts(v.t - Date.now());
    return `${p.d}:${p.h}:${p.m}|${imgs}`;
}

const rendered = new Map(); // key|coarse -> { shown, buf }
async function renderKey(key, drops, coarse = false) {
    const shown = keyShown(key, drops, coarse);
    const ck = `${key}|${coarse ? 'h' : 'm'}`;
    const hit = rendered.get(ck);
    if (hit?.shown === shown) return hit.buf;
    const v = keyView(key, drops);
    let buf;
    if (v.state === 'released') buf = await renderOutNow(v.out.map(d => d.image).filter(Boolean));
    else if (v.state === 'scheduled') buf = await renderCountdown(v.waiting.map(d => d.image).filter(Boolean), new Date(v.t).toISOString(), coarse);
    else buf = await renderCountdown([], v.t > Date.now() ? new Date(v.t).toISOString() : null, coarse);
    if (rendered.size > 30) rendered.clear();
    rendered.set(ck, { shown, buf });
    return buf;
}

const isCountdownPath = p => p.startsWith('/api/countdown/');
async function handleCountdownHttp(req, res, url) {
    if (url.pathname === '/api/countdown/keys' && req.method === 'GET') {
        // Upcoming drop times for the announcement editor (dated drops are public on the site already).
        const body = JSON.stringify({ keys: await liveKeys() });
        res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' });
        return res.end(body);
    }
    const m = /^\/api\/countdown\/(at-\d{9,11})\.jpg$/.exec(url.pathname);
    if (!m || req.method !== 'GET') { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
    try {
        const buf = await renderKey(m[1], getDrops(), url.searchParams.get('g') === 'h');
        res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': buf.length, 'Cache-Control': 'public, max-age=30', 'Access-Control-Allow-Origin': '*' });
        res.end(buf);
    } catch (e) {
        console.error('[Countdown] render:', e.message);
        res.writeHead(500, { 'Content-Type': 'text/plain' }); res.end('Could not draw the countdown');
    }
}

/** Any message the bot sends or edits that holds the live picture gets kept up to date. */
async function watchMessage(m) {
    if (!client?.user || m.author?.id !== client.user.id || !m.guildId) return;
    const raw = JSON.stringify((m.components || []).map(c => c.toJSON?.() ?? c));
    const hit = LIVE_RE.exec(raw);
    if (!hit) return;
    if (raw.includes('"type":13')) return; // file blocks can't be re-sent by an edit; leave those alone
    await lvLoaded;
    const old = lv.messages[m.id];
    if (old && old.key === hit[1]) return;
    lv.messages[m.id] = { channelId: m.channelId, key: hit[1], shown: '', done: false, at: Date.now() };
    // Keep the list small: oldest finished ones go first.
    const ids = Object.keys(lv.messages);
    if (ids.length > 40) for (const id of ids.sort((a, b) => (lv.messages[a].at || 0) - (lv.messages[b].at || 0)).slice(0, ids.length - 40)) delete lv.messages[id];
    await saveLive();
    console.log(`[Countdown] Watching message ${m.id} (${hit[1]})`);
}

/** Received components → sendable: media objects back to just their URL, the countdown one with a fresh ?m=. */
function rewrite(node, stamp, coarse) {
    if (Array.isArray(node)) return node.map(n => rewrite(n, stamp, coarse));
    if (!node || typeof node !== 'object') return node;
    const out = {};
    for (const [k, v] of Object.entries(node)) {
        if (v === null || v === undefined) continue;
        if ((k === 'media') && v && typeof v === 'object' && v.url) {
            let u = v.url;
            if (LIVE_RE.test(u)) {
                const x = new URL(u);
                x.searchParams.set('m', stamp);
                if (coarse) x.searchParams.set('g', 'h'); else x.searchParams.delete('g');
                u = x.toString();
            }
            out[k] = { url: u };
        } else out[k] = rewrite(v, stamp, coarse);
    }
    return out;
}

/**
 * Talks to Discord directly (not through discord.js) so a rate limit comes back as an
 * answer we can act on: discord.js would silently wait it out, which froze everything.
 */
async function discord(method, route, body) {
    const r = await fetch(`https://discord.com/api/v10${route}`, {
        method, signal: AbortSignal.timeout(API_TIMEOUT),
        headers: { Authorization: `Bot ${client.token}`, 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
        const retry = r.status === 429 ? Number(j.retry_after ?? r.headers.get('retry-after') ?? 60) : 0;
        throw Object.assign(new Error(j.message || `Discord said ${r.status}`), { status: r.status, code: j.code, retryAfter: retry });
    }
    return j;
}

async function refreshLive(drops) {
    await lvLoaded;
    let changed = false;
    for (const [id, e] of Object.entries(lv.messages)) {
        if (e.done) continue;
        if (e.retryAt && Date.now() < e.retryAt) continue; // backing off after a slow or failed edit
        // Announcement channels: Discord only allows a few edits an hour, so the picture there shows days + hours.
        if (e.coarse === undefined) {
            const ch = client.channels.cache.get(e.channelId) || await client.channels.fetch(e.channelId).catch(() => null);
            e.coarse = ch?.type === ChannelType.GuildAnnouncement;
        }
        const shown = keyShown(e.key, drops, e.coarse);
        if (e.shown === shown) continue;
        try {
            const raw = await discord('GET', Routes.channelMessage(e.channelId, id));
            const stamp = crypto.createHash('sha1').update(shown).digest('hex').slice(0, 8);
            await timed(renderKey(e.key, drops, e.coarse), 'Drawing the picture'); // drawn before Discord asks for it
            await discord('PATCH', Routes.channelMessage(e.channelId, id), { components: rewrite(raw.components, stamp, e.coarse) });
            e.shown = shown;
            e.retryAt = 0;
            e.fails = 0;
            if (shown.startsWith('end:')) e.done = true;
        } catch (err) {
            if (err.status === 404 || err.code === 10008 || err.code === 10003) e.done = true; // deleted
            else if (err.status === 429) {
                // Wait exactly as long as Discord asks (plus a little), then try again.
                e.retryAt = Date.now() + (err.retryAfter + 5) * 1000;
                console.warn(`[Countdown] Discord says wait ${Math.round(err.retryAfter)}s before editing ${id} again (${err.message})`);
            } else {
                // Back off 1, 2, 4… up to 10 minutes, then keep trying: the next good edit catches it up.
                e.fails = (e.fails || 0) + 1;
                e.retryAt = Date.now() + Math.min(10, 2 ** (e.fails - 1)) * MIN;
                console.error('[Countdown] live edit', id, err.message, `(retrying in ${Math.min(10, 2 ** (e.fails - 1))} min)`);
            }
        }
        changed = true;
    }
    // Remind me DMs, once per drop time, when it goes out.
    for (const [key, k] of Object.entries(lv.keys)) {
        const v = keyView(key, drops);
        if (k.state !== v.state) {
            const wasWaiting = k.state === 'scheduled' || !k.state;
            k.state = v.state; changed = true;
            if (v.state === 'released' && wasWaiting && k.remind?.length) {
                const ids = [...new Set(k.remind)]; k.remind = [];
                remindIds(ids, v.out).catch(e2 => console.error('[Countdown] reminders:', e2.message));
            }
        }
    }
    if (changed) await saveLive();
}

async function remindIds(ids, out) {
    const what = out.length === 1 ? `**${out[0].title}** just dropped!` : 'The TrueBeast merch drop is live!';
    for (const id of ids) {
        try {
            const u = await client.users.fetch(id);
            await u.send({
                content: `🛍️ ${what} You asked for a heads-up, so here it is.`,
                components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(out.length === 1 ? 'Buy now' : 'Shop the drop').setEmoji('🛒').setURL(shopUrl(out)))],
            });
        } catch { /* DMs closed */ }
        await new Promise(r => setTimeout(r, 300));
    }
    console.log(`[Countdown] Reminded ${ids.length} people`);
}

/** For the announcement editor: the upcoming drop times and how many are waiting on each. */
async function liveKeys() {
    await lvLoaded;
    const byKey = {};
    for (const d of Object.values(getDrops())) {
        if (d.status !== 'scheduled' || !d.releaseAt) continue;
        const key = `at-${Math.floor(new Date(d.releaseAt).getTime() / 1000)}`;
        (byKey[key] ||= { key, releaseAt: d.releaseAt, titles: [], waiting: lv.keys[key]?.remind?.length || 0, image: `${SELF}/api/countdown/${key}.jpg` }).titles.push(d.title);
    }
    return Object.values(byKey).sort((a, b) => a.releaseAt.localeCompare(b.releaseAt));
}

async function handleKeyedRemind(i, key) {
    await lvLoaded;
    const v = keyView(key, getDrops());
    if (v.state === 'released') return i.reply({ content: `It's already out! ${shopUrl(v.out)}`, flags: 64 });
    if (v.state !== 'scheduled') return i.reply({ content: 'This drop isn\'t happening anymore.', flags: 64 });
    const k = (lv.keys[key] ||= { remind: [], state: 'scheduled' });
    const at = k.remind.indexOf(i.user.id);
    if (at >= 0) k.remind.splice(at, 1); else k.remind.push(i.user.id);
    await saveLive();
    return i.reply({
        content: at >= 0 ? '🔕 OK, no DM for this one. Press the button again if you change your mind.'
            : '🔔 You\'re on the list! I\'ll DM you the moment it drops (make sure DMs from server members are on). Press again to cancel.',
        flags: 64,
    });
}

// ── Button ───────────────────────────────────────────────────────────────────
const isCountdownInteraction = i => i.isButton() && i.customId.startsWith('dcd:');
let getDrops = () => ({});
function setDropsSource(fn) { getDrops = fn; }

async function handleCountdownInteraction(i) {
    await loaded;
    const ref = i.customId.split(':')[2] || '';
    if (ref.startsWith('at-')) return handleKeyedRemind(i, ref);
    const entry = st[ref];
    const v = entry ? view(entry, getDrops()) : null;
    if (!entry || entry.done || v.state !== 'scheduled') {
        return i.reply({ content: v?.state === 'released' ? `It's already out! ${shopUrl(v.out)}` : 'This drop isn\'t happening anymore.', flags: 64 });
    }
    entry.remind = entry.remind || [];
    const at = entry.remind.indexOf(i.user.id);
    if (at >= 0) entry.remind.splice(at, 1); else entry.remind.push(i.user.id);
    await save();
    // The "N waiting" count on the button catches up on the next tick (≤15s), so button spam can't spam edits.
    return i.reply({
        content: at >= 0 ? '🔕 OK, no DM for this one. Press the button again if you change your mind.'
            : '🔔 You\'re on the list! I\'ll DM you the moment it drops (make sure DMs from server members are on). Press again to cancel.',
        flags: 64,
    });
}

module.exports = {
    setCountdownClient, setDropsSource, countdownTick, countdownChannels, countdownList, postCountdown, removeCountdown,
    isCountdownInteraction, handleCountdownInteraction, renderCountdown, renderOutNow,
    isCountdownPath, handleCountdownHttp, liveKeys,
};
