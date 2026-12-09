/**
 * Signs the bot in to Firebase so Firestore security rules can tell it apart
 * from random visitors.
 *
 * The bot talks to Firestore over REST with the public API key. That key is
 * public (it ships with the website), so on its own it proves nothing. With
 * BOT_FIREBASE_EMAIL + BOT_FIREBASE_PASSWORD set (a dedicated Firebase Auth
 * account, see firestore.rules → isBot()), this module signs in once, keeps
 * the ID token fresh, and adds `Authorization: Bearer <token>` to every
 * request to firestore.googleapis.com, from every module, by wrapping the
 * global fetch. Without those env vars it does nothing.
 *
 * Require it once, as early as possible: require('./firebase-auth');
 */

'use strict';

const FIRESTORE_HOST = 'https://firestore.googleapis.com/';
const REFRESH_MARGIN_MS = 5 * 60 * 1000; // refresh 5 minutes before expiry

if (!globalThis.__tbFirebaseAuthInstalled) {
    globalThis.__tbFirebaseAuthInstalled = true;

    const realFetch = globalThis.fetch.bind(globalThis);
    let idToken = null;
    let refreshToken = null;
    let expiresAt = 0;
    let pending = null;
    let warned = false;

    const creds = () => ({
        apiKey: process.env.FIREBASE_API_KEY,
        email: process.env.BOT_FIREBASE_EMAIL,
        password: process.env.BOT_FIREBASE_PASSWORD,
    });

    async function signIn() {
        const { apiKey, email, password } = creds();
        const res = await realFetch(
            `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${apiKey}`,
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email, password, returnSecureToken: true }),
            },
        );
        const data = await res.json();
        if (!res.ok) throw new Error(`Firebase sign-in failed: ${data?.error?.message || res.status}`);
        idToken = data.idToken;
        refreshToken = data.refreshToken;
        expiresAt = Date.now() + Number(data.expiresIn || 3600) * 1000;
    }

    async function refresh() {
        const { apiKey } = creds();
        const res = await realFetch(`https://securetoken.googleapis.com/v1/token?key=${apiKey}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(refreshToken)}`,
        });
        const data = await res.json();
        if (!res.ok) throw new Error(`Firebase token refresh failed: ${data?.error?.message || res.status}`);
        idToken = data.id_token;
        refreshToken = data.refresh_token;
        expiresAt = Date.now() + Number(data.expires_in || 3600) * 1000;
    }

    async function getToken() {
        const { apiKey, email, password } = creds();
        if (!apiKey || !email || !password) {
            if (!warned) {
                warned = true;
                console.warn('[firebase-auth] BOT_FIREBASE_EMAIL / BOT_FIREBASE_PASSWORD not set: Firestore requests are unauthenticated.');
            }
            return null;
        }
        if (idToken && Date.now() < expiresAt - REFRESH_MARGIN_MS) return idToken;
        if (!pending) {
            pending = (refreshToken ? refresh().catch(() => signIn()) : signIn())
                .then(() => console.log('[firebase-auth] Signed in to Firebase as the bot account.'))
                .finally(() => { pending = null; });
        }
        await pending;
        return idToken;
    }

    globalThis.fetch = async function fetchWithFirebaseAuth(input, init) {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input?.url;
        if (!url || !url.startsWith(FIRESTORE_HOST)) return realFetch(input, init);

        let token = null;
        try {
            token = await getToken();
        } catch (err) {
            console.error('[firebase-auth]', err.message);
        }
        if (!token) return realFetch(input, init);

        const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
        if (!headers.has('Authorization')) headers.set('Authorization', `Bearer ${token}`);
        return realFetch(input, { ...init, headers });
    };

    // Sign in at startup so the first save doesn't wait on it.
    getToken().catch((err) => console.error('[firebase-auth]', err.message));
}

module.exports = {};
