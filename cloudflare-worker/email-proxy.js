/**
 * TrueBeast — Cloudflare Worker: Email Proxy + Discord Proxy
 * ===========================================================
 * Routes email requests from the website to your Google Apps Script,
 * AND proxies Discord API calls so the bot token stays server-side
 * (bypassing Discord's CORS restrictions on browser requests).
 *
 * Secrets to configure in Cloudflare Worker → Settings → Variables:
 *   APPS_SCRIPT_URL    — the Web app URL from your Apps Script deployment
 *   APPS_SCRIPT_SECRET — the secret string you set in Apps Script properties
 *   DISCORD_BOT_TOKEN  — from Discord Dev Portal → Applications → [app] → Bot → Reset Token
 *   DISCORD_GUILD_ID   — your Discord Server ID (right-click server → Copy Server ID)
 *
 * See gmail-apps-script.js for email setup steps.
 *
 * Discord + Firebase routes need "Authorization: Bearer <Firebase ID token>" of a site admin
 * with the right permission (see ADMIN_ROUTES / requireAdmin below).
 *
 * Discord routes:
 *   GET  /discord/channels  — returns text channels for the configured guild
 *   GET  /discord/emojis    — returns custom emojis for the configured guild
 *   GET  /discord/roles     — returns roles for the configured guild
 *   POST /discord/send      — sends a message to a channel  { channelId, payload, reactions? }
 *   PATCH /discord/edit     — edits an existing message      { channelId, messageId, payload }
 *
 * Firebase Auth routes:
 *   GET  /firebase/users    — lists all Firebase Auth users (requires FIREBASE_SERVICE_ACCOUNT_EMAIL + FIREBASE_SERVICE_ACCOUNT_KEY)
 *   POST /firebase/delete-user — deletes a Firebase Auth user { uid }
 *   POST /firebase/disable-user — disables a Firebase Auth user { uid, disabled }
 *
 * Additional secrets for Firebase Auth management:
 *   FIREBASE_PROJECT_ID            — your Firebase project ID (e.g. "truebeast-support")
 *   FIREBASE_SERVICE_ACCOUNT_EMAIL — service account email from Firebase Console
 *   FIREBASE_SERVICE_ACCOUNT_KEY   — service account private key (PEM format)
 *
 * VIP verification secrets (add in Cloudflare Worker → Settings → Variables):
 *   FIREBASE_API_KEY               — same public web API key the bot uses for Firestore
 *   DISCORD_CLIENT_ID              — Discord app client ID (Developer Portal → OAuth2)
 *   DISCORD_CLIENT_SECRET          — Discord app OAuth2 secret
 *   VIP_STATE_SECRET               — any random string; signs the OAuth state to prevent CSRF
 *   TWITCH_CLIENT_ID               — Twitch application client ID
 *   TWITCH_CLIENT_SECRET           — Twitch application client secret
 *   TWITCH_BROADCASTER_ID          — Kiernen's numeric Twitch user ID
 *   TWITCH_BROADCASTER_REFRESH     — Broadcaster Twitch OAuth refresh token (channel:read:subscriptions scope)
 *   YOUTUBE_CLIENT_ID              — Google/YouTube OAuth client ID
 *   YOUTUBE_CLIENT_SECRET          — Google/YouTube OAuth client secret
 *   YOUTUBE_CREATOR_REFRESH        — Creator YouTube OAuth refresh token (youtube.channel-memberships.creator scope)
 *
 * Email verification (our own branded code email, replaces Firebase's):
 *   POST /verify/send  — Firebase ID token; emails a 6-digit code, returns a signed ticket
 *   POST /verify/check — { ticket, code }; marks the account's email verified
 *   POST /auth/change-email — ID token (fresh sign-in) + { newEmail }; code to the new address
 *   POST /auth/reset   — { email }; branded password reset link to truebeast.io/reset-password
 *
 * VIP routes (no auth required — browser navigations):
 *   GET  /vip/start?uid=DISCORD_USER_ID  — redirects to Discord OAuth
 *   GET  /vip/callback                   — handles OAuth callback, writes Firestore
 *   POST /vip/recheck { userId }         — re-checks Twitch/YouTube status (called by bot daily)
 */

const ALLOWED_ORIGINS = [
    'https://truebeast.io',
    'https://www.truebeast.io',
];

// ── Who is calling (admin routes) ────────────────────────────────────────────
// Every /discord/* and /firebase/* route needs a signed-in site admin with the
// right permission (Admin → Admin management). Before Dec 2026 these routes
// checked nothing: anyone could list every account, delete accounts, or post
// as the bot. The browser sends its Firebase ID token; Google checks it, then
// the admin's role is read from Firestore with their own token (the rules let
// each account read its own adminRoles doc).
const FIREBASE_WEB_KEY = 'AIzaSyClA0dmz4D3TDbhwvWmUeVinW6A18NQUUU'; // public web key, same one the site ships
const SUPER_ADMIN = 'kiernenyt@gmail.com';
const authCache = new Map(); // idToken -> { email, super, perms, until }

async function whoIs(request, env) {
    const m = /^Bearer (\S{20,4096})$/.exec(request.headers.get('Authorization') || '');
    if (!m) return null;
    const token = m[1];
    const hit = authCache.get(token);
    if (hit && hit.until > Date.now()) return hit;
    const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${FIREBASE_WEB_KEY}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken: token }),
    }).catch(() => null);
    if (!r || !r.ok) return null;
    const u = (await r.json().catch(() => ({}))).users?.[0];
    if (!u?.email || u.disabled) return null;
    const isSuper = u.email.toLowerCase() === SUPER_ADMIN;
    const perms = {};
    if (!isSuper) {
        const project = env.FIREBASE_PROJECT_ID || 'truebeast-support';
        const d = await fetch(`https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/adminRoles/${encodeURIComponent(u.email)}`, {
            headers: { Authorization: `Bearer ${token}` },
        }).catch(() => null);
        if (d && d.ok) {
            const f = (await d.json().catch(() => ({}))).fields?.permissions?.mapValue?.fields || {};
            for (const [k, v] of Object.entries(f)) perms[k] = v.booleanValue === true;
        }
    }
    const who = { email: u.email, super: isSuper, perms, until: Date.now() + 5 * 60 * 1000 };
    if (authCache.size > 300) authCache.clear();
    authCache.set(token, who);
    return who;
}

/**
 * null when allowed, otherwise the error Response.
 * keys = the permissions that may use the route ('*' = any admin permission).
 */
async function requireAdmin(request, env, corsHeaders, keys) {
    const who = await whoIs(request, env);
    if (!who) return jsonResponse({ error: 'Sign in with an admin account first.' }, 401, corsHeaders);
    if (who.super) return null;
    const ok = keys.includes('*') ? Object.values(who.perms).some(Boolean) : keys.some((k) => who.perms[k]);
    return ok ? null : jsonResponse({ error: 'Your admin account doesn\'t have access to this.' }, 403, corsHeaders);
}

function jsonResponse(data, status, corsHeaders) {
    return new Response(JSON.stringify(data), {
        status: status || 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
}

async function handleDiscordChannels(env, corsHeaders) {
    if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_GUILD_ID) {
        return jsonResponse({ error: 'DISCORD_BOT_TOKEN or DISCORD_GUILD_ID not set in Worker secrets' }, 500, corsHeaders);
    }
    const res = await fetch(`https://discord.com/api/v10/guilds/${env.DISCORD_GUILD_ID}/channels`, {
        headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
    });
    const data = await res.json();
    return jsonResponse(data, res.status, corsHeaders);
}

async function handleDiscordEmojis(env, corsHeaders) {
    if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_GUILD_ID) {
        return jsonResponse({ error: 'DISCORD_BOT_TOKEN or DISCORD_GUILD_ID not set in Worker secrets' }, 500, corsHeaders);
    }
    const res = await fetch(`https://discord.com/api/v10/guilds/${env.DISCORD_GUILD_ID}/emojis`, {
        headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
    });
    const data = await res.json();
    return jsonResponse(data, res.status, corsHeaders);
}

async function handleDiscordRoles(env, corsHeaders) {
    if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_GUILD_ID) {
        return jsonResponse({ error: 'DISCORD_BOT_TOKEN or DISCORD_GUILD_ID not set in Worker secrets' }, 500, corsHeaders);
    }
    const res = await fetch(`https://discord.com/api/v10/guilds/${env.DISCORD_GUILD_ID}/roles`, {
        headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
    });
    const data = await res.json();
    return jsonResponse(data, res.status, corsHeaders);
}

async function handleDiscordThreads(env, corsHeaders) {
    if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_GUILD_ID) {
        return jsonResponse({ error: 'DISCORD_BOT_TOKEN or DISCORD_GUILD_ID not set in Worker secrets' }, 500, corsHeaders);
    }
    const res = await fetch(`https://discord.com/api/v10/guilds/${env.DISCORD_GUILD_ID}/threads/active`, {
        headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
    });
    const data = await res.json();
    return jsonResponse(data, res.status, corsHeaders);
}

async function handleDiscordMembers(env, corsHeaders) {
    if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_GUILD_ID) {
        return jsonResponse({ error: 'DISCORD_BOT_TOKEN or DISCORD_GUILD_ID not set in Worker secrets' }, 500, corsHeaders);
    }
    const res = await fetch(`https://discord.com/api/v10/guilds/${env.DISCORD_GUILD_ID}/members?limit=1000`, {
        headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
    });
    const data = await res.json();
    return jsonResponse(data, res.status, corsHeaders);
}

async function handleDiscordReact(request, env, corsHeaders) {
    if (!env.DISCORD_BOT_TOKEN) {
        return jsonResponse({ error: 'DISCORD_BOT_TOKEN not set in Worker secrets' }, 500, corsHeaders);
    }
    let body;
    try { body = await request.json(); } catch { return jsonResponse({ error: 'Invalid JSON body' }, 400, corsHeaders); }
    const { channelId, messageId, reactions } = body;
    if (!channelId || !messageId || !Array.isArray(reactions)) {
        return jsonResponse({ error: 'channelId, messageId, and reactions required', received: { channelId, messageId, reactionsType: typeof reactions } }, 400, corsHeaders);
    }
    const results = [];
    for (let i = 0; i < reactions.length; i++) {
        const emoji = reactions[i];
        if (i > 0) await new Promise(r => setTimeout(r, 1100));
        const url = `https://discord.com/api/v10/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent(emoji)}/@me`;
        let r = await fetch(url, { method: 'PUT', headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` } });
        for (let retry = 0; retry < 5 && r.status === 429; retry++) {
            const retryBody = await r.json().catch(() => ({}));
            const retryAfter = Math.ceil((retryBody.retry_after || 2) * 1000);
            await new Promise(resolve => setTimeout(resolve, retryAfter + 500));
            r = await fetch(url, { method: 'PUT', headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` } });
        }
        const body204 = r.status === 204 ? null : await r.json().catch(() => null);
        results.push({ emoji, encodedEmoji: encodeURIComponent(emoji), status: r.status, ok: r.ok, discordResponse: body204 });
    }
    const errors = results.filter(r => !r.ok);
    return jsonResponse({ ok: true, results, errors }, 200, corsHeaders);
}

async function handleDiscordSend(request, env, corsHeaders) {
    if (!env.DISCORD_BOT_TOKEN) {
        return jsonResponse({ error: 'DISCORD_BOT_TOKEN not set in Worker secrets' }, 500, corsHeaders);
    }
    let body;
    try { body = await request.json(); } catch { return jsonResponse({ error: 'Invalid JSON body' }, 400, corsHeaders); }
    const { channelId, payload, reactions } = body;
    if (!channelId || !payload) {
        return jsonResponse({ error: 'Request must include channelId and payload' }, 400, corsHeaders);
    }
    const res = await fetch(`https://discord.com/api/v10/channels/${channelId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
        body: JSON.stringify(payload),
    });
    const data = await res.json();

    // After successful send, add reactions if requested, collect results
    const reactionResults = [];
    if (res.ok && data.id && Array.isArray(reactions) && reactions.length) {
        for (let i = 0; i < reactions.length; i++) {
            const emoji = reactions[i];
            if (i > 0) await new Promise(r => setTimeout(r, 1100));
            const url = 'https://discord.com/api/v10/channels/' + channelId + '/messages/' + data.id + '/reactions/' + encodeURIComponent(emoji) + '/@me';
            let rRes = await fetch(url, { method: 'PUT', headers: { Authorization: 'Bot ' + env.DISCORD_BOT_TOKEN } });
            // Retry up to 5 times on rate limit
            for (let retry = 0; retry < 5 && rRes.status === 429; retry++) {
                const retryBody = await rRes.json().catch(() => ({}));
                const retryAfter = Math.ceil((retryBody.retry_after || 2) * 1000);
                await new Promise(r => setTimeout(r, retryAfter + 500));
                rRes = await fetch(url, { method: 'PUT', headers: { Authorization: 'Bot ' + env.DISCORD_BOT_TOKEN } });
            }
            const rBody = rRes.status === 204 ? null : await rRes.json().catch(() => null);
            reactionResults.push({ emoji, encodedEmoji: encodeURIComponent(emoji), status: rRes.status, ok: rRes.ok, discordResponse: rBody });
        }
    }
    const reactionErrors = reactionResults.filter(r => !r.ok);
    const responseData = Object.assign({}, data, {
        _debug: { payloadComponentsCount: (payload.components || []).length, reactionsAttempted: reactions ? reactions.length : 0, reactionResults },
        _reactionErrors: reactionErrors.length ? reactionErrors : undefined,
    });
    return jsonResponse(responseData, res.status, corsHeaders);
}

async function handleDiscordEdit(request, env, corsHeaders) {
    if (!env.DISCORD_BOT_TOKEN) {
        return jsonResponse({ error: 'DISCORD_BOT_TOKEN not set in Worker secrets' }, 500, corsHeaders);
    }
    let body;
    try { body = await request.json(); } catch { return jsonResponse({ error: 'Invalid JSON body' }, 400, corsHeaders); }
    const { channelId, messageId, payload } = body;
    if (!channelId || !messageId || !payload) {
        return jsonResponse({ error: 'channelId, messageId, and payload are required' }, 400, corsHeaders);
    }
    const res = await fetch(`https://discord.com/api/v10/channels/${channelId}/messages/${messageId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
        body: JSON.stringify(payload),
    });
    const data = await res.json();
    return jsonResponse(data, res.status, corsHeaders);
}

// ── Firebase Auth Management ──────────────────────────────────────────────

async function getGoogleAccessToken(env) {
    const email = env.FIREBASE_SERVICE_ACCOUNT_EMAIL;
    const key = env.FIREBASE_SERVICE_ACCOUNT_KEY;
    if (!email || !key) return null;

    // Build JWT
    const header = btoa(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).replace(/=/g, '');
    const now = Math.floor(Date.now() / 1000);
    const payload = btoa(JSON.stringify({
        iss: email,
        scope: 'https://www.googleapis.com/auth/identitytoolkit https://www.googleapis.com/auth/firebase',
        aud: 'https://oauth2.googleapis.com/token',
        iat: now,
        exp: now + 3600,
    })).replace(/=/g, '');

    // Sign JWT with RSA private key
    const pemContents = key.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\n|\r/g, '');
    const binaryKey = Uint8Array.from(atob(pemContents), c => c.charCodeAt(0));
    const cryptoKey = await crypto.subtle.importKey('pkcs8', binaryKey, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
    const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', cryptoKey, new TextEncoder().encode(header + '.' + payload));
    const sig = btoa(String.fromCharCode(...new Uint8Array(signature))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');

    const jwt = header + '.' + payload + '.' + sig;

    // Exchange JWT for access token
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=${jwt}`,
    });
    const tokenData = await tokenRes.json();
    return tokenData.access_token || null;
}

async function handleFirebaseListUsers(env, corsHeaders) {
    const projectId = env.FIREBASE_PROJECT_ID;
    if (!projectId) return jsonResponse({ error: 'FIREBASE_PROJECT_ID not set' }, 500, corsHeaders);

    const token = await getGoogleAccessToken(env);
    if (!token) return jsonResponse({ error: 'Could not get access token. Check FIREBASE_SERVICE_ACCOUNT_EMAIL and FIREBASE_SERVICE_ACCOUNT_KEY.' }, 500, corsHeaders);

    // Use Identity Toolkit API to list all users
    const allUsers = [];
    let nextPageToken = '';
    do {
        const url = `https://identitytoolkit.googleapis.com/v1/projects/${projectId}/accounts:batchGet?maxResults=500${nextPageToken ? '&nextPageToken=' + nextPageToken : ''}`;
        const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
        const data = await res.json();
        if (data.error) return jsonResponse({ error: data.error.message }, data.error.code || 500, corsHeaders);
        if (data.users) allUsers.push(...data.users);
        nextPageToken = data.nextPageToken || '';
    } while (nextPageToken);

    // Map to a clean format
    const users = allUsers.map(u => ({
        uid: u.localId,
        email: u.email || null,
        displayName: u.displayName || null,
        photoUrl: u.photoUrl || null,
        disabled: u.disabled || false,
        createdAt: u.createdAt ? new Date(parseInt(u.createdAt)).toISOString() : null,
        lastSignedIn: u.lastLoginAt ? new Date(parseInt(u.lastLoginAt)).toISOString() : null,
        providers: (u.providerUserInfo || []).map(p => p.providerId),
    }));

    return jsonResponse(users, 200, corsHeaders);
}

async function handleFirebaseDeleteUser(request, env, corsHeaders) {
    const projectId = env.FIREBASE_PROJECT_ID;
    if (!projectId) return jsonResponse({ error: 'FIREBASE_PROJECT_ID not set' }, 500, corsHeaders);

    let body;
    try { body = await request.json(); } catch { return jsonResponse({ error: 'Invalid JSON' }, 400, corsHeaders); }
    if (!body.uid) return jsonResponse({ error: 'uid required' }, 400, corsHeaders);

    const token = await getGoogleAccessToken(env);
    if (!token) return jsonResponse({ error: 'Auth token failed' }, 500, corsHeaders);

    const res = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${projectId}/accounts:delete`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ localId: [body.uid] }),
    });
    const data = await res.json();
    return jsonResponse(data, res.status, corsHeaders);
}

async function handleFirebaseDisableUser(request, env, corsHeaders) {
    const projectId = env.FIREBASE_PROJECT_ID;
    if (!projectId) return jsonResponse({ error: 'FIREBASE_PROJECT_ID not set' }, 500, corsHeaders);

    let body;
    try { body = await request.json(); } catch { return jsonResponse({ error: 'Invalid JSON' }, 400, corsHeaders); }
    if (!body.uid) return jsonResponse({ error: 'uid required' }, 400, corsHeaders);

    const token = await getGoogleAccessToken(env);
    if (!token) return jsonResponse({ error: 'Auth token failed' }, 500, corsHeaders);

    const res = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${projectId}/accounts:update`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ localId: body.uid, disableUser: body.disabled !== false }),
    });
    const data = await res.json();
    return jsonResponse(data, res.status, corsHeaders);
}

// ── VIP Verification System ───────────────────────────────────────────────────
//
// Required Worker secrets:
//   FIREBASE_API_KEY              — same public key the bot uses for Firestore REST
//   DISCORD_CLIENT_ID             — Discord application client ID (Developer Portal)
//   DISCORD_CLIENT_SECRET         — Discord OAuth2 secret (Developer Portal)
//   VIP_STATE_SECRET              — any random string; signs the OAuth state param
//   TWITCH_CLIENT_ID              — Twitch application client ID
//   TWITCH_CLIENT_SECRET          — Twitch application client secret
//   TWITCH_BROADCASTER_ID         — Kiernen's numeric Twitch user ID
//   TWITCH_BROADCASTER_REFRESH    — Broadcaster OAuth refresh token (channel:read:subscriptions scope)
//   YOUTUBE_CLIENT_ID             — YouTube/GCP OAuth client ID
//   YOUTUBE_CLIENT_SECRET         — YouTube/GCP OAuth client secret
//   YOUTUBE_CREATOR_REFRESH       — Creator OAuth refresh token (youtube.channel-memberships.creator scope)

async function hmacSign(message, secret) {
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
    return btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}

async function firestoreGetVipWorker(userId, env) {
    const url = `https://firestore.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/databases/(default)/documents/vipUsers/${userId}?key=${env.FIREBASE_API_KEY}`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = await res.json();
    if (!data.fields) return null;
    const result = {};
    for (const [k, v] of Object.entries(data.fields)) {
        result[k] = v.integerValue !== undefined ? Number(v.integerValue) : (v.stringValue || '');
    }
    return result;
}

async function firestoreSetVipWorker(userId, data, env) {
    const url = `https://firestore.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/databases/(default)/documents/vipUsers/${userId}?key=${env.FIREBASE_API_KEY}`;
    const fields = {};
    for (const [k, v] of Object.entries(data)) {
        if (typeof v === 'number') fields[k] = { integerValue: String(v) };
        else fields[k] = { stringValue: String(v) };
    }
    const res = await fetch(url, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields }),
    });
    return res.ok;
}

async function refreshOAuthToken(refreshToken, clientId, clientSecret, tokenUrl) {
    const res = await fetch(tokenUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken, client_id: clientId, client_secret: clientSecret }),
    });
    const data = await res.json();
    return data.access_token || null;
}

async function checkTwitchSubscription(twitchUserId, env) {
    if (!env.TWITCH_BROADCASTER_REFRESH || !env.TWITCH_CLIENT_ID || !env.TWITCH_CLIENT_SECRET || !env.TWITCH_BROADCASTER_ID) {
        return { active: false, tier: 0 };
    }
    const token = await refreshOAuthToken(env.TWITCH_BROADCASTER_REFRESH, env.TWITCH_CLIENT_ID, env.TWITCH_CLIENT_SECRET, 'https://id.twitch.tv/oauth2/token');
    if (!token) return { active: false, tier: 0 };

    const res  = await fetch(`https://api.twitch.tv/helix/subscriptions?broadcaster_id=${env.TWITCH_BROADCASTER_ID}&user_id=${twitchUserId}`, {
        headers: { Authorization: `Bearer ${token}`, 'Client-Id': env.TWITCH_CLIENT_ID },
    });
    const data = await res.json();
    if (!data.data || data.data.length === 0) return { active: false, tier: 0 };
    const tierStr = data.data[0].tier || '1000'; // "1000", "2000", "3000"
    return { active: true, tier: Math.min(3, Math.round(Number(tierStr) / 1000)) };
}

async function checkYoutubeMembership(youtubeChannelId, env) {
    if (!env.YOUTUBE_CREATOR_REFRESH || !env.YOUTUBE_CLIENT_ID || !env.YOUTUBE_CLIENT_SECRET) {
        return { active: false, tier: 0 };
    }
    const token = await refreshOAuthToken(env.YOUTUBE_CREATOR_REFRESH, env.YOUTUBE_CLIENT_ID, env.YOUTUBE_CLIENT_SECRET, 'https://oauth2.googleapis.com/token');
    if (!token) return { active: false, tier: 0 };

    // Get all membership levels to build a tier map (cheapest first = Tier 1)
    const levelsRes  = await fetch('https://www.googleapis.com/youtube/v3/membershipsLevels?part=snippet', {
        headers: { Authorization: `Bearer ${token}` },
    });
    const levelsData = await levelsRes.json();
    const levels     = (levelsData.items || []).map((l, i) => ({ id: l.id, name: l.snippet?.levelDetails?.displayName, index: i }));

    // Check if this channel ID is a member
    const membersRes  = await fetch(`https://www.googleapis.com/youtube/v3/members?part=snippet&filterByMemberChannelId=${youtubeChannelId}`, {
        headers: { Authorization: `Bearer ${token}` },
    });
    const membersData = await membersRes.json();
    const member      = (membersData.items || [])[0];
    if (!member) return { active: false, tier: 0 };

    const levelName  = member.snippet?.membershipsDetails?.membershipsDuration?.memberLevelName || '';
    const levelEntry = levels.find(l => l.name === levelName);
    const tier       = levelEntry ? Math.min(3, levelEntry.index + 1) : 1; // default Tier 1 if level unknown
    return { active: true, tier };
}

function vipHtmlPage(title, message, isSuccess) {
    return new Response(`<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} — TrueBeast VIP</title>
<style>body{font-family:sans-serif;background:#1a1a2e;color:#eee;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0}
.card{background:#16213e;border-radius:12px;padding:2rem 2.5rem;text-align:center;max-width:480px;box-shadow:0 4px 24px #0004}
h1{color:${isSuccess ? '#f4c430' : '#ff6b6b'};margin-top:0}p{line-height:1.6}
a{color:#a78bfa;text-decoration:none;font-weight:600}a:hover{text-decoration:underline}</style>
</head>
<body><div class="card"><h1>${isSuccess ? '💎' : '❌'} ${title}</h1><p>${message}</p>
<p><a href="https://truebeast.io">← Back to TrueBeast.io</a></p></div></body></html>`, {
        headers: { 'Content-Type': 'text/html;charset=UTF-8' },
    });
}

async function handleVipStart(request, env) {
    const uid = new URL(request.url).searchParams.get('uid');
    if (!uid || !/^\d{17,20}$/.test(uid)) {
        return vipHtmlPage('Invalid Link', 'This verification link is invalid. Run <code>/vip</code> in Discord to get a fresh one.', false);
    }
    if (!env.DISCORD_CLIENT_ID || !env.VIP_STATE_SECRET) {
        return vipHtmlPage('Not Configured', 'VIP verification is not yet configured. Check back later!', false);
    }

    const state       = `${uid}.${await hmacSign(uid, env.VIP_STATE_SECRET)}`;
    const callbackUrl = new URL(request.url).origin + '/vip/callback';
    const oauthUrl    = `https://discord.com/api/oauth2/authorize?client_id=${encodeURIComponent(env.DISCORD_CLIENT_ID)}&redirect_uri=${encodeURIComponent(callbackUrl)}&response_type=code&scope=identify+connections&state=${encodeURIComponent(state)}`;
    return Response.redirect(oauthUrl, 302);
}

async function handleVipCallback(request, env) {
    const params    = new URL(request.url).searchParams;
    const code      = params.get('code');
    const stateRaw  = params.get('state');
    const error     = params.get('error');

    if (error) return vipHtmlPage('Access Denied', 'You declined the Discord authorization. Run <code>/vip</code> and try again.', false);
    if (!code || !stateRaw) return vipHtmlPage('Bad Request', 'Missing OAuth parameters.', false);

    const [uid, sig] = stateRaw.split('.');
    if (!uid || !sig) return vipHtmlPage('Invalid State', 'Verification link is malformed. Run <code>/vip</code> for a new one.', false);

    const expectedSig = await hmacSign(uid, env.VIP_STATE_SECRET || '');
    if (sig !== expectedSig) return vipHtmlPage('Security Error', 'State signature mismatch. Run <code>/vip</code> for a fresh link.', false);

    // Exchange code for Discord access token
    const callbackUrl = new URL(request.url).origin + '/vip/callback';
    const tokenRes    = await fetch('https://discord.com/api/oauth2/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: env.DISCORD_CLIENT_ID, client_secret: env.DISCORD_CLIENT_SECRET, grant_type: 'authorization_code', code, redirect_uri: callbackUrl }),
    });
    const tokenData = await tokenRes.json();
    if (!tokenData.access_token) return vipHtmlPage('Auth Error', 'Could not exchange Discord code. Try again from Discord.', false);

    // Verify Discord user ID matches the uid from state
    const meRes  = await fetch('https://discord.com/api/v10/users/@me', { headers: { Authorization: `Bearer ${tokenData.access_token}` } });
    const meData = await meRes.json();
    if (meData.id !== uid) return vipHtmlPage('User Mismatch', 'The Discord account that authorized doesn\'t match the /vip command. Use the same account.', false);

    // Fetch connected accounts
    const connRes  = await fetch('https://discord.com/api/v10/users/@me/connections', { headers: { Authorization: `Bearer ${tokenData.access_token}` } });
    const connData = await connRes.json();
    const twitchConn  = Array.isArray(connData) ? connData.find(c => c.type === 'twitch')  : null;
    const youtubeConn = Array.isArray(connData) ? connData.find(c => c.type === 'youtube') : null;

    // Check Twitch subscription
    let twitchResult  = { active: false, tier: 0 };
    let youtubeResult = { active: false, tier: 0 };

    if (twitchConn?.id) twitchResult  = await checkTwitchSubscription(twitchConn.id, env);
    if (youtubeConn?.id) youtubeResult = await checkYoutubeMembership(youtubeConn.id, env);

    // Load existing VIP data to preserve boost status
    const existing = await firestoreGetVipWorker(uid, env);
    const boostActive = existing?.boostActive === 'true';

    const tiers     = [boostActive ? 1 : 0, twitchResult.active ? twitchResult.tier : 0, youtubeResult.active ? youtubeResult.tier : 0];
    const maxTier   = Math.max(...tiers);

    await firestoreSetVipWorker(uid, {
        boostActive:      String(boostActive),
        twitchActive:     String(twitchResult.active),
        twitchTier:       twitchResult.tier,
        twitchUserId:     twitchConn?.id || existing?.twitchUserId || '',
        youtubeActive:    String(youtubeResult.active),
        youtubeTier:      youtubeResult.tier,
        youtubeChannelId: youtubeConn?.id || existing?.youtubeChannelId || '',
        maxTier,
        verifiedAt:       new Date().toISOString(),
        lastChecked:      new Date().toISOString(),
    }, env);

    const tierLabel = ['None', 'Tier 1', 'Tier 2', 'Tier 3'];
    const lines = [
        `💜 Server Boost: ${boostActive ? '✅' : '❌'}`,
        `🟣 Twitch Sub: ${twitchResult.active ? `✅ ${tierLabel[twitchResult.tier]}` : '❌'} ${twitchConn ? '' : '(no Twitch account connected to Discord)'}`,
        `🔴 YouTube Member: ${youtubeResult.active ? `✅ ${tierLabel[youtubeResult.tier]}` : '❌'} ${youtubeConn ? '' : '(no YouTube account connected to Discord)'}`,
    ].join('<br>');

    const msg = maxTier >= 1
        ? `Your VIP status is now <strong>${tierLabel[maxTier]}</strong>! Go back to Discord and run <code>/vip</code> to pick your perk roles.<br><br>${lines}`
        : `No active VIP qualification found.<br><br>${lines}<br><br>Make sure your Twitch/YouTube accounts are connected in Discord settings, and that you're actively subscribed/membered.`;

    return vipHtmlPage(maxTier >= 1 ? 'Verified!' : 'Not Qualified', msg, maxTier >= 1);
}

async function handleVipRecheck(request, env) {
    let body;
    try { body = await request.json(); } catch { return new Response('Bad JSON', { status: 400 }); }
    const { userId } = body;
    if (!userId || !/^\d{17,20}$/.test(userId)) return new Response('Invalid userId', { status: 400 });

    const existing = await firestoreGetVipWorker(userId, env);
    if (!existing) return new Response(JSON.stringify({ changed: false, maxTier: 0 }), { headers: { 'Content-Type': 'application/json' } });

    let twitchResult  = { active: existing.twitchActive === 'true', tier: Number(existing.twitchTier) || 0 };
    let youtubeResult = { active: existing.youtubeActive === 'true', tier: Number(existing.youtubeTier) || 0 };

    if (existing.twitchUserId)     twitchResult  = await checkTwitchSubscription(existing.twitchUserId, env);
    if (existing.youtubeChannelId) youtubeResult = await checkYoutubeMembership(existing.youtubeChannelId, env);

    const boostActive = existing.boostActive === 'true';
    const tiers       = [boostActive ? 1 : 0, twitchResult.active ? twitchResult.tier : 0, youtubeResult.active ? youtubeResult.tier : 0];
    const maxTier     = Math.max(...tiers);
    const oldMaxTier  = Number(existing.maxTier) || 0;
    const changed     = maxTier !== oldMaxTier || twitchResult.active !== (existing.twitchActive === 'true') || youtubeResult.active !== (existing.youtubeActive === 'true');

    if (changed) {
        await firestoreSetVipWorker(userId, {
            ...existing,
            twitchActive:  String(twitchResult.active),
            twitchTier:    twitchResult.tier,
            youtubeActive: String(youtubeResult.active),
            youtubeTier:   youtubeResult.tier,
            maxTier,
            lastChecked:   new Date().toISOString(),
        }, env);
    }

    return new Response(JSON.stringify({ changed, maxTier, oldMaxTier }), { headers: { 'Content-Type': 'application/json' } });
}

// ── Account emails (our own, Dec 2026) ───────────────────────────────────────
// Kiernen: "customers/users shouldn't ever have to hear of Firebase". Every
// account email is TrueBeast-branded and sent from the same Gmail as the
// ticket emails, never from firebaseapp.com:
//   POST /verify/send   (ID token)            6-digit code + one-tap link to confirm the email
//   POST /auth/change-email (ID token, fresh sign-in) { newEmail }  code + link sent to the NEW address
//   POST /verify/check  { ticket, code }      confirms the email, or makes the email change
//   POST /auth/reset    { email }             password reset link to truebeast.io/reset-password
// Tickets are HMAC-signed and bind uid + email (+ new email) + expiry; the
// code is only in the email. Attempts and sends are capped per isolate.
const VERIFY_TTL = 30 * 60 * 1000;
const verifyAttempts = new Map(); // ticket nonce -> wrong tries
const verifySends = new Map();    // key -> [send times]

const b64u = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64uText = (s) => b64u(new TextEncoder().encode(s));
const fromB64uText = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)));

async function verifyHmac(env, text) {
    const secret = env.VERIFY_SECRET || env.VIP_STATE_SECRET || env.FIREBASE_SERVICE_ACCOUNT_KEY || '';
    if (!secret) throw new Error('no secret');
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('tb-verify:' + secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return b64u(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text))));
}

/** True (and counts it) if `key` may send another email: max `max` per 15 minutes. */
function sendAllowed(key, max) {
    const now = Date.now();
    const sends = (verifySends.get(key) || []).filter((t) => now - t < 15 * 60 * 1000);
    if (sends.length >= max) return false;
    sends.push(now); verifySends.set(key, sends);
    if (verifySends.size > 5000) verifySends.clear();
    return true;
}

const escHtml = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const MAIL_BODY = "Inter,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const MAIL_DISPLAY = "'Barlow Condensed','Arial Narrow',Arial,Helvetica,sans-serif";

/** The shared TrueBeast email: glow header image, dark plum card, footer. */
function brandEmail({ preheader, title, intro, inner = '', button, note }) {
    const btn = button ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0"><tr><td style="background:#fb7c37;border-radius:12px;mso-padding-alt:14px 26px"><a href="${escHtml(button.href)}" style="display:inline-block;padding:14px 26px;font-family:${MAIL_BODY};font-size:15px;line-height:20px;font-weight:700;color:#1a0c08;text-decoration:none">${escHtml(button.label)}</a></td></tr></table>` : '';
    return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark">
<link href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@700&family=Inter:wght@400;600;700&display=swap" rel="stylesheet"></head>
<body style="margin:0;padding:0;background:#140b12">
<span style="display:none!important;visibility:hidden;opacity:0;height:0;width:0;overflow:hidden">${escHtml(preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#140b12"><tr><td align="center">
  <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px">
    <tr><td><img src="https://truebeast.io/assets/email/header.jpg" width="600" alt="TrueBeast" style="display:block;width:100%;max-width:600px;height:auto;border:0"></td></tr>
    <tr><td style="padding:0 20px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;background:#241520;border:1px solid #3a2433;border-radius:20px">
        <tr><td style="padding:30px">
          <h1 style="margin:0 0 12px;font-family:${MAIL_DISPLAY};font-size:38px;line-height:40px;font-weight:700;text-transform:uppercase;color:#ffffff">${escHtml(title)}</h1>
          <p style="margin:0 0 22px;font-family:${MAIL_BODY};font-size:15px;line-height:24px;color:#e6d6df">${intro}</p>
          ${inner}${btn}
          ${note ? `<p style="margin:18px 0 0;font-family:${MAIL_BODY};font-size:13px;line-height:21px;color:#b9a3b2">${note}</p>` : ''}
        </td></tr>
      </table>
    </td></tr>
    <tr><td align="center" style="padding:24px 20px 36px">
      <p style="margin:0;font-family:${MAIL_BODY};font-size:13px;color:#e6d6df"><a href="https://truebeast.io" style="color:#e6d6df;text-decoration:none">truebeast.io</a></p>
    </td></tr>
  </table>
</td></tr></table></body></html>`;
}

/** Six code boxes. Longhand font properties only: a `font:` shorthand resets
 * line-height, which left the digits sitting at the top of their boxes. */
function codeBoxes(code) {
    const cell = (d) => `<td width="46" height="58" align="center" valign="middle" style="width:46px;height:58px;padding:0;background:#1b1019;border:1px solid #5a3a4f;border-radius:12px;font-family:${MAIL_BODY};font-size:30px;line-height:58px;mso-line-height-rule:exactly;font-weight:700;color:#ffffff;text-align:center;vertical-align:middle">${d}</td>`;
    const gap = '<td width="8" style="width:8px;font-size:0;line-height:0">&nbsp;</td>';
    return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 24px;border-collapse:separate"><tr>${code.split('').map(cell).join(gap)}</tr></table>`;
}

async function sendMail(env, to, subject, html) {
    const res = await fetch(env.APPS_SCRIPT_URL, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, redirect: 'follow',
        body: JSON.stringify({ secret: env.APPS_SCRIPT_SECRET, to, senderName: 'TrueBeast', subject, html }),
    }).catch(() => null);
    const out = res ? await res.json().catch(() => ({})) : {};
    return !!(res && res.ok && !out.error);
}

/** The signed-in account behind a Bearer ID token (checked by Firebase), plus the token's claims. */
async function tokenUser(request) {
    const m = /^Bearer (\S{20,4096})$/.exec(request.headers.get('Authorization') || '');
    if (!m) return null;
    const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${FIREBASE_WEB_KEY}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken: m[1] }),
    }).catch(() => null);
    const u = r && r.ok ? (await r.json().catch(() => ({}))).users?.[0] : null;
    if (!u?.localId || !u.email || u.disabled) return null;
    let claims = {};
    try { claims = JSON.parse(fromB64uText(m[1].split('.')[1] || '')); } catch { /* lookup already vouched for it */ }
    return { u, claims };
}

async function adminAuth(env, path, body) {
    const token = await getGoogleAccessToken(env);
    if (!token) return { error: 'no token' };
    const projectId = env.FIREBASE_PROJECT_ID || 'truebeast-support';
    const r = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${projectId}/${path}`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    }).catch(() => null);
    if (!r) return { error: 'network' };
    const j = await r.json().catch(() => ({}));
    return r.ok ? j : { error: j.error?.message || `HTTP ${r.status}` };
}

/** Makes a code + signed ticket. `extra` rides in the ticket (e.g. the new email). */
async function makeTicket(env, u, extra = {}) {
    const n = crypto.getRandomValues(new Uint32Array(2));
    const code = String(n[0] % 1000000).padStart(6, '0');
    const payload = b64uText(JSON.stringify({ u: u.localId, e: u.email.toLowerCase(), x: Date.now() + VERIFY_TTL, n: n[1].toString(36), ...extra }));
    const ticket = `${payload}.${await verifyHmac(env, payload + '|' + code)}`;
    return { code, ticket, link: `https://truebeast.io/verify-email?t=${encodeURIComponent(ticket)}&c=${code}` };
}

async function handleVerifySend(request, env, corsHeaders) {
    const who = await tokenUser(request);
    if (!who) return jsonResponse({ error: 'Sign in first.' }, 401, corsHeaders);
    const { u } = who;
    if (u.emailVerified) return jsonResponse({ verified: true }, 200, corsHeaders);
    if (!sendAllowed('v:' + u.localId, 4)) return jsonResponse({ error: 'We already sent a few codes. Check your inbox (and spam), or try again in 15 minutes.' }, 429, corsHeaders);

    const { code, ticket, link } = await makeTicket(env, u);
    const ok = await sendMail(env, u.email, `Your TrueBeast code: ${code}`, brandEmail({
        preheader: `Your TrueBeast code is ${code}`,
        title: 'Confirm your email',
        intro: `Hey ${escHtml(u.displayName || 'there')}! Enter this code on <a href="https://truebeast.io" style="color:#ffb486">truebeast.io</a> to confirm it's you. Then you can see your merch orders and everything else linked to your account.`,
        inner: codeBoxes(code),
        button: { href: link, label: 'Or confirm with one tap' },
        note: 'The code works for 30 minutes. Didn\'t make a TrueBeast account? You can ignore this email.',
    }));
    if (!ok) return jsonResponse({ error: 'Couldn\'t send the email right now. Try again in a minute.' }, 502, corsHeaders);
    return jsonResponse({ sent: true, ticket, email: u.email }, 200, corsHeaders);
}

async function handleChangeEmailSend(request, env, corsHeaders) {
    const who = await tokenUser(request);
    if (!who) return jsonResponse({ error: 'Sign in first.' }, 401, corsHeaders);
    const { u, claims } = who;
    // The site re-checks the current password right before this; insist on it.
    if (!claims.auth_time || Date.now() / 1000 - claims.auth_time > 10 * 60) {
        return jsonResponse({ error: 'For safety, enter your current password again.' }, 401, corsHeaders);
    }
    if (!(u.providerUserInfo || []).some((p) => p.providerId === 'password')) {
        return jsonResponse({ error: 'You sign in with Google, so your email comes from your Google account.' }, 400, corsHeaders);
    }
    let body = {};
    try { body = await request.json(); } catch { /* empty */ }
    const ne = String(body.newEmail || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(ne) || ne.length > 200) return jsonResponse({ error: 'Enter a valid email address.' }, 400, corsHeaders);
    if (ne === u.email.toLowerCase()) return jsonResponse({ error: 'That\'s already your email.' }, 400, corsHeaders);
    const taken = await adminAuth(env, 'accounts:lookup', { email: [ne] });
    if (taken.users?.length) return jsonResponse({ error: 'That email is already used by another TrueBeast account.' }, 400, corsHeaders);
    if (!sendAllowed('c:' + u.localId, 4)) return jsonResponse({ error: 'We already sent a few codes. Check that inbox (and spam), or try again in 15 minutes.' }, 429, corsHeaders);

    const { code, ticket, link } = await makeTicket(env, u, { ne });
    const ok = await sendMail(env, ne, `Your TrueBeast code: ${code}`, brandEmail({
        preheader: `Your TrueBeast code is ${code}`,
        title: 'Confirm your new email',
        intro: `Hey ${escHtml(u.displayName || 'there')}! You asked to change your TrueBeast account email to this address. Enter this code on <a href="https://truebeast.io/account#security" style="color:#ffb486">truebeast.io</a> to finish.`,
        inner: codeBoxes(code),
        button: { href: link, label: 'Or confirm with one tap' },
        note: 'The code works for 30 minutes. Didn\'t ask for this? Ignore this email and nothing changes.',
    }));
    if (!ok) return jsonResponse({ error: 'Couldn\'t send the email right now. Try again in a minute.' }, 502, corsHeaders);
    return jsonResponse({ sent: true, ticket, email: ne }, 200, corsHeaders);
}

async function handleVerifyCheck(request, env, corsHeaders) {
    let body;
    try { body = await request.json(); } catch { return jsonResponse({ error: 'Bad request' }, 400, corsHeaders); }
    const ticket = String(body.ticket || '');
    const code = String(body.code || '').replace(/\D/g, '');
    const [payload, sig] = ticket.split('.');
    let t = null;
    try { t = JSON.parse(fromB64uText(payload || '')); } catch { /* bad */ }
    if (!t?.u || !sig) return jsonResponse({ error: 'That link or code isn\'t valid. Send a new code.' }, 400, corsHeaders);
    if (t.x < Date.now()) return jsonResponse({ error: 'That code has expired. Send a new one.' }, 400, corsHeaders);
    const tries = verifyAttempts.get(t.n) || 0;
    if (tries >= 6) return jsonResponse({ error: 'Too many wrong tries. Send a new code.' }, 429, corsHeaders);
    if (code.length !== 6 || await verifyHmac(env, payload + '|' + code) !== sig) {
        verifyAttempts.set(t.n, tries + 1);
        if (verifyAttempts.size > 5000) verifyAttempts.clear();
        return jsonResponse({ error: 'That code isn\'t right. Check the email and try again.' }, 400, corsHeaders);
    }

    // Only if the account still has the email the code was sent for.
    const look = await adminAuth(env, 'accounts:lookup', { localId: [t.u] });
    if (look.error) return jsonResponse({ error: 'Couldn\'t confirm right now. Try again in a minute.' }, 500, corsHeaders);
    const acct = look.users?.[0];
    const now = (acct?.email || '').toLowerCase();

    if (t.ne) {
        // Email change: the code went to the new address, so it's theirs.
        if (now === t.ne) { verifyAttempts.delete(t.n); return jsonResponse({ verified: true, changed: true, email: t.ne }, 200, corsHeaders); }
        if (!acct || now !== t.e) return jsonResponse({ error: 'Your account email changed since this code was sent. Start again from Account → Security.' }, 400, corsHeaders);
        const up = await adminAuth(env, 'accounts:update', { localId: t.u, email: t.ne, emailVerified: true });
        if (up.error) {
            return jsonResponse({ error: /EMAIL_EXISTS/.test(up.error) ? 'That email is already used by another TrueBeast account.' : 'Couldn\'t change it right now. Try again in a minute.' }, up.error.includes('EMAIL_EXISTS') ? 400 : 500, corsHeaders);
        }
        verifyAttempts.delete(t.n);
        // Heads-up to the old address, in case it wasn't them.
        await sendMail(env, t.e, 'Your TrueBeast email was changed', brandEmail({
            preheader: 'Your TrueBeast account now uses a new email',
            title: 'Your email was changed',
            intro: `Your TrueBeast account now signs in with <strong style="color:#ffffff">${escHtml(t.ne)}</strong> instead of this address.`,
            button: { href: 'https://truebeast.io/tech-support', label: 'Wasn\'t you? Get help' },
            note: 'If you made this change, you don\'t need to do anything.',
        })).catch(() => {});
        return jsonResponse({ verified: true, changed: true, email: t.ne }, 200, corsHeaders);
    }

    if (!acct || now !== t.e) return jsonResponse({ error: 'This code was for a different email. Send a new code.' }, 400, corsHeaders);
    if (!acct.emailVerified) {
        const up = await adminAuth(env, 'accounts:update', { localId: t.u, emailVerified: true });
        if (up.error) return jsonResponse({ error: 'Couldn\'t confirm right now. Try again in a minute.' }, 500, corsHeaders);
    }
    verifyAttempts.delete(t.n);
    return jsonResponse({ verified: true, email: t.e }, 200, corsHeaders);
}

async function handlePasswordReset(request, env, corsHeaders) {
    let body = {};
    try { body = await request.json(); } catch { /* empty */ }
    const email = String(body.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 200) return jsonResponse({ error: 'Enter a valid email address.' }, 400, corsHeaders);
    const ip = request.headers.get('CF-Connecting-IP') || 'x';
    if (!sendAllowed('ri:' + ip, 8) || !sendAllowed('re:' + email, 3)) {
        return jsonResponse({ error: 'We already sent a few reset emails. Check your inbox (and spam), or try again in 15 minutes.' }, 429, corsHeaders);
    }
    // Same answer whether or not the account exists, so this can't be used to
    // find out who has an account.
    const look = await adminAuth(env, 'accounts:lookup', { email: [email] });
    const acct = look.users?.[0];
    if (acct && !acct.disabled) {
        const gen = await adminAuth(env, 'accounts:sendOobCode', { requestType: 'PASSWORD_RESET', email, returnOobLink: true });
        let oob = '';
        try { oob = new URL(gen.oobLink).searchParams.get('oobCode') || ''; } catch { /* none */ }
        if (!oob) return jsonResponse({ error: 'Couldn\'t send the email right now. Try again in a minute.' }, 502, corsHeaders);
        const google = (acct.providerUserInfo || []).some((p) => p.providerId === 'google.com');
        const ok = await sendMail(env, acct.email, 'Reset your TrueBeast password', brandEmail({
            preheader: 'Pick a new password for your TrueBeast account',
            title: 'Reset your password',
            intro: `Hey ${escHtml(acct.displayName || 'there')}! Tap the button to pick a new password for your TrueBeast account.${google ? ' (You can also keep signing in with Google.)' : ''}`,
            button: { href: `https://truebeast.io/reset-password?oobCode=${encodeURIComponent(oob)}`, label: 'Pick a new password' },
            note: 'The link works for 1 hour. Didn\'t ask for this? Ignore this email and your password stays the same.',
        }));
        if (!ok) return jsonResponse({ error: 'Couldn\'t send the email right now. Try again in a minute.' }, 502, corsHeaders);
    }
    return jsonResponse({ sent: true }, 200, corsHeaders);
}

export default {
    async fetch(request, env) {
        const origin = request.headers.get('Origin') || '';

        const corsHeaders = {
            'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
            'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        };

        // Handle CORS preflight
        if (request.method === 'OPTIONS') {
            return new Response(null, { status: 204, headers: corsHeaders });
        }

        const url = new URL(request.url);
        const path = url.pathname;

        // ── Admin routes: signed-in admin with the right permission only ────────
        // Discord lists (channels, roles, emojis, members) feed the editors: any admin.
        // Sending/editing as the bot: Announcements or Role pickers. Accounts: Admin management.
        const ADMIN_ROUTES = {
            '/discord/channels': ['*'], '/discord/emojis': ['*'], '/discord/roles': ['*'],
            '/discord/threads': ['*'], '/discord/members': ['*'],
            '/discord/react': ['announcementsV2'],
            '/discord/send': ['announcementsV2', 'rolePickers'],
            '/discord/edit': ['announcementsV2', 'rolePickers'],
            '/firebase/users': ['adminManagement'],
            '/firebase/delete-user': ['adminManagement'],
            '/firebase/disable-user': ['adminManagement'],
            '/firebase/accounts-by-email': ['merch'],
        };
        if (ADMIN_ROUTES[path]) {
            const denied = await requireAdmin(request, env, corsHeaders, ADMIN_ROUTES[path]);
            if (denied) return denied;
        }

        // ── Discord proxy routes ─────────────────────────────────────────────
        if (path === '/discord/channels' && request.method === 'GET') {
            return handleDiscordChannels(env, corsHeaders);
        }
        if (path === '/discord/emojis' && request.method === 'GET') {
            return handleDiscordEmojis(env, corsHeaders);
        }
        if (path === '/discord/roles' && request.method === 'GET') {
            return handleDiscordRoles(env, corsHeaders);
        }
        if (path === '/discord/threads' && request.method === 'GET') {
            return handleDiscordThreads(env, corsHeaders);
        }
        if (path === '/discord/members' && request.method === 'GET') {
            return handleDiscordMembers(env, corsHeaders);
        }
        if (path === '/discord/react' && request.method === 'POST') {
            return handleDiscordReact(request, env, corsHeaders);
        }
        if (path === '/discord/send' && request.method === 'POST') {
            return handleDiscordSend(request, env, corsHeaders);
        }
        if (path === '/discord/edit' && request.method === 'PATCH') {
            return handleDiscordEdit(request, env, corsHeaders);
        }

        // ── Firebase Auth routes ──────────────────────────────────────────────
        if (path === '/firebase/users' && request.method === 'GET') {
            return handleFirebaseListUsers(env, corsHeaders);
        }
        if (path === '/firebase/delete-user' && request.method === 'POST') {
            return handleFirebaseDeleteUser(request, env, corsHeaders);
        }
        if (path === '/firebase/accounts-by-email' && request.method === 'POST') {
            // Admin → Store → Recent orders: which order emails belong to a TrueBeast account.
            let body = {};
            try { body = await request.json(); } catch { /* empty */ }
            const emails = [...new Set((Array.isArray(body.emails) ? body.emails : []).map((e) => String(e).trim().toLowerCase()).filter(Boolean))].slice(0, 100);
            if (!emails.length) return jsonResponse({}, 200, corsHeaders);
            const look = await adminAuth(env, 'accounts:lookup', { email: emails });
            if (look.error) return jsonResponse({ error: 'Couldn\'t look up accounts.' }, 500, corsHeaders);
            const out = {};
            for (const u of look.users || []) {
                out[(u.email || '').toLowerCase()] = {
                    uid: u.localId, name: u.displayName || '', photo: u.photoUrl || '', verified: !!u.emailVerified,
                    google: (u.providerUserInfo || []).some((p) => p.providerId === 'google.com'),
                    createdAt: u.createdAt ? new Date(Number(u.createdAt)).toISOString() : null,
                };
            }
            return jsonResponse(out, 200, corsHeaders);
        }
        if (path === '/firebase/disable-user' && request.method === 'POST') {
            return handleFirebaseDisableUser(request, env, corsHeaders);
        }

        // ── VIP verification routes (no CORS restriction — browser navigations) ──
        if (path === '/vip/start' && request.method === 'GET') {
            return handleVipStart(request, env);
        }
        if (path === '/vip/callback' && request.method === 'GET') {
            return handleVipCallback(request, env);
        }
        if (path === '/verify/send' && request.method === 'POST') return handleVerifySend(request, env, corsHeaders);
        if (path === '/verify/check' && request.method === 'POST') return handleVerifyCheck(request, env, corsHeaders);
        if (path === '/auth/change-email' && request.method === 'POST') return handleChangeEmailSend(request, env, corsHeaders);
        if (path === '/auth/reset' && request.method === 'POST') return handlePasswordReset(request, env, corsHeaders);

        if (path === '/vip/recheck' && request.method === 'POST') {
            return handleVipRecheck(request, env);
        }

        // ── Email proxy (existing) ───────────────────────────────────────────
        if (request.method !== 'POST') {
            return new Response('Method not allowed', { status: 405, headers: corsHeaders });
        }

        let body;
        try {
            body = await request.json();
        } catch {
            return new Response('Bad request — expected JSON body', { status: 400, headers: corsHeaders });
        }

        const appsScriptUrl    = env.APPS_SCRIPT_URL;
        const appsScriptSecret = env.APPS_SCRIPT_SECRET;

        if (!appsScriptUrl) {
            return new Response(
                JSON.stringify({ error: 'APPS_SCRIPT_URL not configured in Worker secrets' }),
                { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
            );
        }

        // Forward to Google Apps Script (adds the shared secret server-side)
        const payload = { ...body, secret: appsScriptSecret };

        const scriptRes = await fetch(appsScriptUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
            redirect: 'follow', // Apps Script deployments redirect once
        });

        const text = await scriptRes.text();
        return new Response(text, {
            status: scriptRes.ok ? 200 : scriptRes.status,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
    },
};
