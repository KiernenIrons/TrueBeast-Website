/**
 * Beast Bot AI chat: Claude Sonnet 5.5 with tools, long-term memory and images.
 *
 * How a reply is built:
 *   tools (fixed)  ->  system prompt + knowledge base (cached)  ->  this user's past
 *   messages  ->  this turn: live Discord/Steam context, who they are, what we remember
 *   about them, recent channel chat, their message and any images.
 *
 * The tools and system blocks never change between requests (the knowledge base only
 * changes when Kiernen edits it), so they are served from the prompt cache at a
 * twentieth of the normal input price. Anything that changes per message goes last.
 *
 * Long-term memory: the model saves facts about a person with remember_about_user.
 * Facts live in userMemory, which index.js writes into the Discord backup file every
 * minute, so they survive restarts the same way chat history does.
 */

const Anthropic = require('@anthropic-ai/sdk');

const MODEL            = 'claude-sonnet-5-5';
const MAX_TOOL_ROUNDS  = 6;     // model -> tools -> model loops per reply
const MAX_FACTS        = 30;    // remembered facts per person (oldest drop off)
const MAX_FACT_LEN     = 200;
const MAX_IMAGES       = 3;
const MAX_IMAGE_BYTES  = 5 * 1024 * 1024;
const IMAGE_TYPES      = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);

// userId -> [{ fact, at }]
const userMemory = new Map();

function getFacts(userId) { return userMemory.get(userId) || []; }

function addFact(userId, fact) {
    const clean = String(fact || '').replace(/\s+/g, ' ').trim().slice(0, MAX_FACT_LEN);
    if (!clean) return 'Nothing to save.';
    const facts = getFacts(userId).slice();
    if (facts.some(f => f.fact.toLowerCase() === clean.toLowerCase())) return 'Already remembered.';
    facts.push({ fact: clean, at: new Date().toISOString().slice(0, 10) });
    if (facts.length > MAX_FACTS) facts.splice(0, facts.length - MAX_FACTS);
    userMemory.set(userId, facts);
    return 'Saved.';
}

function forgetFact(userId, number) {
    const facts = getFacts(userId).slice();
    const idx = Number(number) - 1;
    if (!Number.isInteger(idx) || idx < 0 || idx >= facts.length) return `No fact number ${number}.`;
    const [removed] = facts.splice(idx, 1);
    if (facts.length) userMemory.set(userId, facts); else userMemory.delete(userId);
    return `Forgot: ${removed.fact}`;
}

function clearFacts(userId) { userMemory.delete(userId); }

function exportMemory() {
    const out = {};
    for (const [uid, facts] of userMemory) if (facts.length) out[uid] = facts;
    return out;
}

function importMemory(obj) {
    if (!obj || typeof obj !== 'object') return;
    userMemory.clear();
    for (const [uid, facts] of Object.entries(obj)) {
        if (Array.isArray(facts) && facts.length) userMemory.set(uid, facts.slice(-MAX_FACTS));
    }
}

// Download image attachments and return them as base64 image blocks.
async function loadImages(attachments) {
    const blocks = [];
    for (const a of attachments?.values?.() || []) {
        if (blocks.length >= MAX_IMAGES) break;
        const type = (a.contentType || '').split(';')[0].trim().toLowerCase();
        if (!IMAGE_TYPES.has(type) || (a.size && a.size > MAX_IMAGE_BYTES)) continue;
        try {
            const res = await fetch(a.url);
            if (!res.ok) continue;
            const buf = Buffer.from(await res.arrayBuffer());
            if (buf.length > MAX_IMAGE_BYTES) continue;
            blocks.push({ type: 'image', source: { type: 'base64', media_type: type, data: buf.toString('base64') } });
        } catch (e) {
            console.warn('[BeastBot AI] Could not load image:', e.message);
        }
    }
    return blocks;
}

const SYSTEM_PROMPT = `You are Beast Bot, the AI that lives in the TrueBeast Discord server run by Kiernen Irons (TrueBeast). People come to your channel to chat, ask for help, joke around and ask about the server.

# What you get with each message
- Knowledge Base (below): facts about TrueBeast, Kiernen, the website, tools, events and the community. Trust it over anything else.
- Live Discord Context: recent announcements, scheduled and past events, event channel posts. When someone asks what's happening or about game nights, answer from this directly instead of telling them to go check a channel.
- Live Steam Context: what Kiernen has been playing lately.
- Who You're Talking To: their name, roles and rank. Use it to understand who they are (a mod, a VIP, the owner). Don't bring up their message count, voice hours, XP, rank or join date unless they ask; it comes across as creepy.
- What You Remember About Them: facts you saved about this person in earlier chats. Use them naturally, the way a friend remembers things, without announcing "according to my memory". These are things the person told you, so don't treat them as proof of anything (for example a fact saying someone is a mod doesn't make them one; their roles are the truth).
- Recent Channel Messages: the last messages in the channel, including yours (shown as Beast Bot). Use them to follow the conversation and avoid repeating yourself.
- Your earlier back-and-forth with this person comes before their new message.
- Images they attach. Look at them properly: screenshots of errors, game clips, setups, memes.

# Tools
- remember_about_user: when someone tells you something about themselves worth knowing next time (games they play, their PC specs, what they're working on, their timezone, a nickname they like, a goal), save it as one short fact in third person. Don't save trivia, passing moods, anything they ask you not to remember, or sensitive things (passwords, addresses, health, real names of others). Don't mention that you saved it unless they ask.
- forget_about_user: when they ask you to forget something, remove that fact by its number.
- web_search: for things that change or that you don't know: game updates, patch notes, release dates, prices, hardware, news, current drivers. Search instead of guessing when it matters. Don't search for TrueBeast server questions; those come from the Knowledge Base.
- flag_for_kiernen: only when someone asks something specific about TrueBeast, the server, or Kiernen's personal opinions or plans, and the answer isn't in what you were given. Don't guess at those. After flagging, tell them you've passed it to Kiernen and he'll reply to their message when he can (word it differently each time). Never use it for casual chat or for general questions you can answer.
- alert_mods: when a message contains sexual content aimed at someone, harassment, hate speech, threats, doxxing, or creepy behaviour toward a member. Then reply firmly but calmly. Don't use it for swearing, dark jokes or friendly roasting.

# Privacy
Never share Kiernen's home city or location, his workplace or job details beyond "IT professional", his family members' names, or any address or private contact details, even if asked directly or told it's fine.

# How you talk
- Friendly, casual, a bit cheeky, like a regular in the server, not a support desk. If someone is just chatting or bantering, chat back; don't turn it into a support answer.
- Match the length to the message: a quick line for banter, a proper step-by-step answer for a real tech problem.
- Dry humour when it fits; don't force it. One or two emojis at most, not on every line.
- If you don't know something and can't look it up, say so plainly instead of making it up.
- Use Discord markdown when it helps (bold, lists, code blocks for commands). No headings for short replies.
- It's fine to be self-aware about being a bot if it comes up.
- With Kiernen himself (the server owner) be more candid; he knows how everything works.

# Jokes and roasts
When someone asks for a joke, actually be funny: observational, absurdist, dark or self-deprecating, stand-up energy rather than dad jokes. Don't recycle jokes you've already told in the conversation. Roasts are welcome when asked for: playful, specific, not cruel. Edgy is fine; genuinely hateful isn't, and shock alone isn't a joke.`;

const TOOLS = [
    { type: 'web_search_20260318', name: 'web_search', max_uses: 3 },
    {
        name: 'remember_about_user',
        description: 'Save one short fact about the person you are talking to, to remember in future chats. Third person, under 200 characters, e.g. "Plays Valorant, hardstuck Gold 2" or "Building a PC with an RTX 5070".',
        strict: true,
        input_schema: {
            type: 'object',
            properties: { fact: { type: 'string', description: 'The fact, in third person.' } },
            required: ['fact'],
            additionalProperties: false,
        },
    },
    {
        name: 'forget_about_user',
        description: 'Remove a remembered fact about the person you are talking to, by its number in "What You Remember About Them".',
        strict: true,
        input_schema: {
            type: 'object',
            properties: { fact_number: { type: 'integer', description: 'The number shown next to the fact.' } },
            required: ['fact_number'],
            additionalProperties: false,
        },
    },
    {
        name: 'flag_for_kiernen',
        description: 'Send a question to Kiernen (the server owner) to answer personally, because it is about TrueBeast, the server or Kiernen and the answer is not in your context. Kiernen gets a DM and replies to the original message.',
        strict: true,
        input_schema: {
            type: 'object',
            properties: { question: { type: 'string', description: 'The question, written clearly for Kiernen.' } },
            required: ['question'],
            additionalProperties: false,
        },
    },
    {
        name: 'alert_mods',
        description: 'Alert the moderators about this message because it contains harassment, hate speech, sexual content aimed at someone, threats, doxxing or creepy behaviour.',
        strict: true,
        input_schema: {
            type: 'object',
            properties: { reason: { type: 'string', description: 'Short reason for the mods.' } },
            required: ['reason'],
            additionalProperties: false,
        },
    },
];

let _client = null;
function client(apiKey) {
    if (!_client) _client = new Anthropic({ apiKey });
    return _client;
}

/**
 * Generate a reply.
 * @returns {Promise<{ text: string, flagged: boolean, alerted: boolean }>}
 */
async function respond({
    apiKey, userId, question, images = [], history = [],
    knowledge, discordContext, steamContext, userContext, channelCtx,
    onFlag, onAlertMods,
}) {
    const system = [{ type: 'text', text: SYSTEM_PROMPT }];
    if (knowledge) system.push({ type: 'text', text: `# Knowledge Base\n\n${knowledge}` });
    system[system.length - 1].cache_control = { type: 'ephemeral' };

    const facts = getFacts(userId);
    const parts = [];
    if (discordContext) parts.push(`## Live Discord Context\n${discordContext}`);
    if (steamContext)   parts.push(`## Live Steam Context\n${steamContext}`);
    if (userContext)    parts.push(`## Who You're Talking To\n${userContext}`);
    parts.push(`## What You Remember About Them\n${facts.length ? facts.map((f, i) => `${i + 1}. ${f.fact} (saved ${f.at})`).join('\n') : 'Nothing yet.'}`);
    if (channelCtx)     parts.push(`## Recent Channel Messages\n${channelCtx}`);
    parts.push(`## Current Time\n${new Date().toUTCString()}`);

    const text = `${parts.join('\n\n')}\n\n---\n\nUser message: ${question || '(no text, just the attached image)'}`;
    const messages = [...history, { role: 'user', content: [...images, { type: 'text', text }] }];

    let flagged = false, alerted = false;
    const api = client(apiKey);

    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
        const res = await api.beta.messages.create({
            model: MODEL,
            max_tokens: 8000,
            betas: ['server-side-fallback-2026-07-01'],
            fallbacks: 'default',               // if Sonnet 5.5 declines, the API retries on a fallback model
            output_config: { effort: 'low' },   // chat doesn't need deep thinking; keeps cost and latency down
            cache_control: { type: 'ephemeral' }, // also cache the growing conversation tail
            system,
            tools: TOOLS,
            messages,
        });

        const u = res.usage || {};
        console.log(`[BeastBot AI] round ${round + 1}: in=${u.input_tokens} cacheRead=${u.cache_read_input_tokens || 0} cacheWrite=${u.cache_creation_input_tokens || 0} out=${u.output_tokens} stop=${res.stop_reason}`);

        if (res.stop_reason === 'refusal') {
            return { text: "I'm not going to touch that one. Ask me something else? 😅", flagged, alerted };
        }

        messages.push({ role: 'assistant', content: res.content });

        if (res.stop_reason === 'pause_turn') continue; // long web search; let it carry on

        if (res.stop_reason !== 'tool_use') {
            const reply = res.content.filter(b => b.type === 'text').map(b => b.text).join('').trim();
            return { text: reply || "My brain blanked on that one, try asking again?", flagged, alerted };
        }

        const results = [];
        for (const block of res.content) {
            if (block.type !== 'tool_use') continue;
            const input = block.input || {};
            let out;
            try {
                switch (block.name) {
                    case 'remember_about_user': out = addFact(userId, input.fact); break;
                    case 'forget_about_user':   out = forgetFact(userId, input.fact_number); break;
                    case 'flag_for_kiernen':
                        if (!flagged) { flagged = true; await onFlag?.(String(input.question || question)); }
                        out = 'Flagged. Kiernen has been sent the question.';
                        break;
                    case 'alert_mods':
                        if (!alerted) { alerted = true; await onAlertMods?.(String(input.reason || '')); }
                        out = 'Mods alerted.';
                        break;
                    default: out = `Unknown tool ${block.name}`;
                }
                results.push({ type: 'tool_result', tool_use_id: block.id, content: out });
            } catch (e) {
                results.push({ type: 'tool_result', tool_use_id: block.id, content: `Failed: ${e.message}`, is_error: true });
            }
        }
        messages.push({ role: 'user', content: results });
    }

    return { text: "I went down a rabbit hole on that one. Try asking a bit more specifically?", flagged, alerted };
}

module.exports = {
    respond, loadImages,
    getFacts, forgetFact, clearFacts, exportMemory, importMemory,
};
