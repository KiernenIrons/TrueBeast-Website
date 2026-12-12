/**
 * Merch drops on Discord (used by shop.js, set up from Admin → Store → Drops).
 *
 * - A "Drops" role people opt into with the 🔔 button on a pinned message in
 *   the drops channel (customId prefix `drop:`; pressing again removes it).
 * - When a drop is released (countdown or Release now), a post goes out
 *   automatically, pinging the role, so a forgotten announcement can't happen.
 *   The admin can write their own message when scheduling; otherwise a default.
 * - Optional teaser post (no ping) when a drop is scheduled / marked coming soon.
 * - "Announce on Discord" for any product, any time.
 *
 * State: /data/drops-discord.json { channelId, roleId, optInMessageId, pingOnRelease }.
 * The role is created non-mentionable so members can't ping it themselves; if
 * the bot lacks Mention All Roles it flips mentionable on for the one post.
 */

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const {
    ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, ChannelType, PermissionFlagsBits,
} = require('discord.js');

const DATA_DIR = process.env.RECORDINGS_DIR || (fs.existsSync('/data') ? '/data' : path.join(__dirname, 'data'));
const FILE = path.join(DATA_DIR, 'drops-discord.json');
const SITE = 'https://truebeast.io';
const ORANGE = 0xfb7c37;

let client = null;
let cfg = { channelId: '', roleId: '', optInMessageId: '', pingOnRelease: true };
const loaded = (async () => {
    try { cfg = { ...cfg, ...JSON.parse(await fsp.readFile(FILE, 'utf8')) }; }
    catch (e) { if (e.code !== 'ENOENT') console.error('[Drops] could not read config:', e.message); }
})();

async function save() {
    await fsp.mkdir(DATA_DIR, { recursive: true });
    await fsp.writeFile(FILE + '.tmp', JSON.stringify(cfg, null, 2));
    await fsp.rename(FILE + '.tmp', FILE);
}

function setDropsClient(c) { client = c; }
const guild = () => client?.guilds.cache.first() || null;

function needGuild() {
    const g = guild();
    if (!g) throw new Error('The Discord bot isn\'t online yet. Try again in a minute.');
    return g;
}

async function getChannel() {
    if (!cfg.channelId) return null;
    const g = guild();
    return g?.channels.cache.get(cfg.channelId) || await g?.channels.fetch(cfg.channelId).catch(() => null) || null;
}

async function ensureRole() {
    const g = needGuild();
    let role = cfg.roleId ? g.roles.cache.get(cfg.roleId) || await g.roles.fetch(cfg.roleId).catch(() => null) : null;
    if (!role) role = g.roles.cache.find(r => r.name === 'Drops') || null;
    if (!role) {
        role = await g.roles.create({ name: 'Drops', color: ORANGE, mentionable: false, reason: 'Merch drop notifications (opt-in)' });
    }
    if (cfg.roleId !== role.id) { cfg.roleId = role.id; await save(); }
    return role;
}

function optInUrl() {
    const g = guild();
    return g && cfg.channelId && cfg.optInMessageId ? `https://discord.com/channels/${g.id}/${cfg.channelId}/${cfg.optInMessageId}` : '';
}

// ---------------------------------------------------------------------------
// Admin panel
// ---------------------------------------------------------------------------

async function info() {
    await loaded;
    const g = guild();
    if (!g) return { online: false };
    const channels = g.channels.cache
        .filter(c => c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement)
        .sort((a, b) => (a.parent?.position ?? -1) - (b.parent?.position ?? -1) || a.position - b.position)
        .map(c => ({ id: c.id, name: c.name, category: c.parent?.name || '' }));
    const role = cfg.roleId ? g.roles.cache.get(cfg.roleId) : null;
    let members = null;
    if (role) {
        await g.members.fetch().catch(() => {});
        members = role.members.size;
    }
    const channel = await getChannel();
    let optInLive = false;
    if (channel && cfg.optInMessageId) optInLive = !!await channel.messages.fetch(cfg.optInMessageId).catch(() => null);
    return {
        online: true, channels,
        channelId: channel ? cfg.channelId : '',
        roleName: role?.name || null, members,
        optInPosted: optInLive, optInUrl: optInLive ? optInUrl() : '',
        pingOnRelease: cfg.pingOnRelease !== false,
    };
}

async function configure(body) {
    await loaded;
    const g = needGuild();
    if (body.createChannel) {
        const ch = await g.channels.create({
            name: 'drops', type: ChannelType.GuildText,
            topic: 'New TrueBeast merch drops. Press 🔔 to get pinged when something drops.',
            permissionOverwrites: [{ id: g.roles.everyone.id, deny: [PermissionFlagsBits.SendMessages, PermissionFlagsBits.CreatePublicThreads, PermissionFlagsBits.CreatePrivateThreads] }],
            reason: 'Merch drops channel',
        });
        cfg.channelId = ch.id;
        cfg.optInMessageId = '';
    } else if (typeof body.channelId === 'string' && body.channelId !== cfg.channelId) {
        const ch = g.channels.cache.get(body.channelId);
        if (!ch || !ch.isTextBased()) throw new Error('Pick a text channel.');
        cfg.channelId = ch.id;
        cfg.optInMessageId = '';
    }
    if (typeof body.pingOnRelease === 'boolean') cfg.pingOnRelease = body.pingOnRelease;
    await save();
    if (body.postOptIn || body.createChannel) await postOptIn();
    return info();
}

async function postOptIn() {
    const ch = await getChannel();
    if (!ch) throw new Error('Pick the drops channel first.');
    await ensureRole();
    if (cfg.optInMessageId) {
        const old = await ch.messages.fetch(cfg.optInMessageId).catch(() => null);
        if (old) await old.delete().catch(() => {});
    }
    const msg = await ch.send({
        embeds: [new EmbedBuilder()
            .setColor(ORANGE)
            .setTitle('🔔 Get pinged for merch drops')
            .setDescription('Press the button to get the **Drops** role. You\'ll be pinged here the moment new TrueBeast merch goes on sale, so you don\'t miss limited runs.\n\nPress it again any time to stop.')
            .setURL(`${SITE}/merch`)],
        components: [new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId('drop:toggle').setStyle(ButtonStyle.Primary).setEmoji('🔔').setLabel('Notify me'),
            new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('See the store').setURL(`${SITE}/merch`),
        )],
    });
    await msg.pin().catch(() => {});
    cfg.optInMessageId = msg.id;
    await save();
}

// ---------------------------------------------------------------------------
// Posts
// ---------------------------------------------------------------------------

function money(amount, currency) {
    if (!amount) return '';
    try { return new Intl.NumberFormat('en-IE', { style: 'currency', currency: currency || 'EUR' }).format(Number(amount)); }
    catch { return `${amount} ${currency || ''}`.trim(); }
}

/** kind 'release' pings the role (if on); 'teaser' never pings. */
async function post(kind, p) {
    await loaded;
    const ch = await getChannel();
    if (!ch) return { posted: false, why: 'No drops channel set (Store → Drops & banner → Discord).' };
    const url = `${SITE}/merch/${p.handle}`;
    const release = kind === 'release';
    const ping = release && cfg.pingOnRelease !== false;
    const role = ping ? await ensureRole().catch(() => null) : null;

    const when = p.releaseAt ? `<t:${Math.floor(new Date(p.releaseAt).getTime() / 1000)}:F> (<t:${Math.floor(new Date(p.releaseAt).getTime() / 1000)}:R>)` : 'Date coming soon';
    const fallback = release ? `**${p.title}** just dropped. Go get it before it's gone!` : `**${p.title}** is on the way.`;
    const embed = new EmbedBuilder()
        .setColor(ORANGE)
        .setTitle(release ? `🛍️ Out now: ${p.title}` : `👀 Coming soon: ${p.title}`)
        .setURL(url)
        .setDescription((p.note && p.note.trim()) || fallback);
    if (p.price) embed.addFields({ name: 'Price', value: money(p.price, p.currency), inline: true });
    if (!release) embed.addFields({ name: 'Drops', value: when, inline: true });
    if (p.image) release ? embed.setImage(p.image) : embed.setThumbnail(p.image);

    const buttons = [new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(release ? 'Buy now' : 'See the teaser').setURL(url)];
    if (!release) buttons.push(new ButtonBuilder().setCustomId('drop:toggle').setStyle(ButtonStyle.Secondary).setEmoji('🔔').setLabel('Ping me when it drops'));

    // Ping the role even though members can't (non-mentionable): needs Mention All Roles, or flip it for this post.
    let flipped = false;
    const me = ch.guild.members.me;
    if (role && !role.mentionable && !me?.permissionsIn(ch).has(PermissionFlagsBits.MentionEveryone)) {
        flipped = await role.setMentionable(true, 'Drop announcement').then(() => true).catch(() => false);
    }
    try {
        await ch.send({
            content: role ? `<@&${role.id}>` : undefined,
            embeds: [embed],
            components: [new ActionRowBuilder().addComponents(...buttons)],
            allowedMentions: { roles: role ? [role.id] : [] },
        });
    } finally {
        if (flipped) await role.setMentionable(false, 'Drop announcement sent').catch(() => {});
    }
    return { posted: true };
}

// ---------------------------------------------------------------------------
// Button
// ---------------------------------------------------------------------------

const isDropInteraction = i => i.isButton() && i.customId === 'drop:toggle';

async function handleDropInteraction(i) {
    const role = await ensureRole();
    const member = i.member?.roles ? i.member : await i.guild.members.fetch(i.user.id);
    if (member.roles.cache.has(role.id)) {
        await member.roles.remove(role, 'Drops opt-out');
        return i.reply({ content: '🔕 Done, you won\'t be pinged for drops anymore. Press the button again to turn it back on.', flags: 64 });
    }
    await member.roles.add(role, 'Drops opt-in');
    return i.reply({ content: '🔔 You\'re in! You\'ll be pinged the moment new merch drops. Press the button again to stop.', flags: 64 });
}

module.exports = { setDropsClient, isDropInteraction, handleDropInteraction, dropsInfo: info, configureDrops: configure, postDrop: post, dropsOptInUrl: optInUrl };
