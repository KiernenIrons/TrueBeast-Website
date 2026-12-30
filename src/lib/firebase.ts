/**
 * TrueBeast Website -- Firebase Database Abstraction
 * ==================================================
 * Provides a single API for reading/writing ticket data.
 *
 * MODES:
 *   Firebase mode  -- when SITE_CONFIG.firebase.apiKey is configured.
 *                    Tickets are stored in Firestore (cross-device, persistent).
 *   Fallback mode  -- when Firebase is NOT yet configured, or Firestore is
 *                    unreachable (e.g. database not created yet, rules blocking,
 *                    or network issue). Tickets are stored in localStorage so
 *                    the form always completes successfully.
 *
 * Uses the modular Firebase SDK (v10+).
 */

import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app';
import {
  getFirestore,
  doc,
  setDoc,
  getDoc,
  getDocs,
  updateDoc,
  deleteDoc,
  collection,
  query,
  where,
  orderBy,
  limit,
  addDoc,
  onSnapshot,
  type Firestore,
} from 'firebase/firestore';
import {
  getAuth,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  GoogleAuthProvider,
  signInWithPopup,
  verifyPasswordResetCode,
  confirmPasswordReset,
  updateProfile,
  updatePassword,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  deleteUser,
  EmailAuthProvider,
  onAuthStateChanged as firebaseOnAuthStateChanged,
  type Auth,
  type User,
  type UserCredential,
  type Unsubscribe,
} from 'firebase/auth';
import {
  getStorage,
  ref,
  uploadBytes,
  getDownloadURL,
  listAll,
  deleteObject,
  type FirebaseStorage,
} from 'firebase/storage';
import { SITE_CONFIG } from '@/config';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface TicketResponse {
  from: string;
  message: string;
  createdAt: string;
  /** Names of attached pictures (src/lib/ticketImages.ts). */
  images?: string[];
}

export interface Ticket {
  id: string;
  name: string;
  email: string;
  subject: string;
  category: string;
  description: string;
  status: string;
  priority: string;
  responses: TicketResponse[];
  createdAt: string;
  updatedAt?: string;
  [key: string]: unknown;
}

export interface Review {
  id: string;
  name: string;
  /** 0 to 5 in half steps. Missing on some early reviews (left before the form asked for one). */
  rating?: number | null;
  text: string;
  status: string;
  createdAt: string;
  updatedAt?: string;
  [key: string]: unknown;
}

export interface WebhookBackup {
  id: string;
  name: string;
  webhookUrl: string;
  embeds: unknown[];
  createdAt: string;
  updatedAt: string;
  [key: string]: unknown;
}

export interface CardSaveRecord {
  id: string;
  name: string;
  createdAt: string;
  title: string; subtitle: string; bodyText: string;
  gradientFrom: string; gradientTo: string;
  gradientFromAlpha: number; gradientToAlpha: number;
  textBgOpacity: number;
  imageUrl: string; imagePosition: string;
  logoUrl: string; featuredImageUrl: string;
  textAlign: string; cardHeight: string;
  componentsJson: string;
  reactions: string[];
  [key: string]: unknown;
}

export interface Announcement {
  id: string;
  title: string;
  body: string;
  createdAt: string;
  [key: string]: unknown;
}

export interface AdminRole {
  id: string;
  email: string;
  role: string;
  createdAt: string;
  [key: string]: unknown;
}

export interface AnalyticsEvent {
  type: string;
  page: string;
  referrer: string | null;
  sessionId: string;
  ts: string;
  ua: string;
  [key: string]: unknown;
}

export interface GiveawayEntry {
  id: string;           // Auto-generated doc ID
  giveawayId: string;   // Matches Giveaway.id slug from config
  discord: string;      // Discord username (unique per giveaway)
  enteredAt: string;    // ISO timestamp
}

export interface AnnouncementHistoryRecord {
  id: string;
  ts: number;
  channelId: string;
  channelName: string;
  messageId?: string;
  state: unknown;
  [key: string]: unknown;
}

export interface AnnouncementTemplateRecord {
  id: string;
  label: string;
  desc: string;
  emoji: string;
  accentColor: string;
  showAccent: boolean;
  spoilerContainer: boolean;
  blocks: unknown[];
  createdAt: string;
  [key: string]: unknown;
}

export interface DiscordCard {
  id: string;
  title: string;
  subtitle: string;
  bodyText: string;
  gradientFrom: string;
  gradientTo: string;
  gradientFromAlpha: number;
  gradientToAlpha: number;
  textBgOpacity: number;
  imageUrl: string;
  imagePosition: 'left' | 'right' | 'background' | 'none';
  logoUrl: string;
  featuredImageUrl: string;
  textAlign: 'left' | 'center';
  cardHeight: 'auto' | 'compact' | 'standard' | 'tall' | 'banner';
  componentsJson: string;
  reactions: string[];
  channelId: string;
  status: 'pending' | 'sent' | 'failed';
  createdAt: string;
  [key: string]: unknown;
}

// A saved, unsent announcement (Admin -> Announcements -> Drafts). Lives in the
// announceDrafts collection (kind: 'v2draft'); the state is a JSON string so
// Firestore never sees nested arrays.
export interface AnnouncementDraftRecord {
  id: string;
  kind: 'v2draft';
  name: string;
  channelId: string;
  stateJson: string;
  updatedAt: string;
  updatedBy: string;
  testedAt?: string;
  /** Scheduled send (the bot's announce-scheduler.js sends it at this ISO time). */
  scheduledAt?: string;
  /** The finished Discord message body and formatted reactions, built when scheduled. */
  payloadJson?: string;
  reactionsJson?: string;
  /** '' waiting, 'sending', 'failed' (set by the bot). */
  schedStatus?: '' | 'sending' | 'failed';
  schedError?: string;
  /** Repeating: a RepeatRule (src/lib/repeat.ts) as JSON; the bot moves scheduledAt on after each send. */
  repeatJson?: string;
  lastSentAt?: string;
  sentCount?: number;
}

// ---------------------------------------------------------------------------
// Internal state
// ---------------------------------------------------------------------------

let _app: FirebaseApp | null = null;
let _db: Firestore | null = null;
let _auth: Auth | null = null;
let _storage: FirebaseStorage | null = null;

const TIMEOUT_MS = 8000;

function _isConfigured(): boolean {
  return !!(
    SITE_CONFIG.firebase &&
    SITE_CONFIG.firebase.apiKey &&
    SITE_CONFIG.firebase.apiKey !== 'PASTE_YOUR_FIREBASE_API_KEY'
  );
}

function _ensureApp(): void {
  if (_app) return;
  if (!_isConfigured()) return;
  _app = getApps().length ? getApp() : initializeApp(SITE_CONFIG.firebase);
  _db = getFirestore(_app);
  _auth = getAuth(_app);
  _storage = getStorage(_app);
}

/** Returns the Firestore instance (or null if not configured). Exported for analytics. */
export function getFirestoreDb(): Firestore | null {
  _ensureApp();
  return _db;
}

/** Returns the Firebase app (or null if not configured). Exported for analytics. */
export function getFirebaseApp(): FirebaseApp | null {
  _ensureApp();
  return _app;
}

/** Returns the Firebase Storage instance (or null if not configured). */
export function getFirebaseStorage(): FirebaseStorage | null {
  _ensureApp();
  return _storage;
}

/**
 * Wraps a promise with a timeout so it always resolves/rejects
 * within the given ms instead of hanging indefinitely.
 */
function _withTimeout<T>(promise: Promise<T>, ms: number = TIMEOUT_MS): Promise<T> {
  const timeout = new Promise<never>((_, reject) =>
    setTimeout(
      () =>
        reject(
          new Error(
            'Firestore timeout - check that your database is created and Security Rules are published',
          ),
        ),
      ms,
    ),
  );
  return Promise.race([promise, timeout]);
}

// ---------------------------------------------------------------------------
// localStorage helpers (always available as fallback)
// ---------------------------------------------------------------------------

function _lsSave(ticket: Ticket): Ticket {
  const existing: Ticket[] = JSON.parse(localStorage.getItem('tb_tickets') || '[]');
  localStorage.setItem('tb_tickets', JSON.stringify([ticket, ...existing]));
  return ticket;
}

function _lsGet(id: string): Ticket | null {
  const tickets: Ticket[] = JSON.parse(localStorage.getItem('tb_tickets') || '[]');
  return tickets.find((t) => t.id.toLowerCase() === id.toLowerCase()) || null;
}

function _lsGetAll(): Ticket[] {
  const tickets: Ticket[] = JSON.parse(localStorage.getItem('tb_tickets') || '[]');
  return tickets.sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
}

function _lsUpdate(id: string, payload: Partial<Ticket>): Ticket | null {
  const tickets: Ticket[] = JSON.parse(localStorage.getItem('tb_tickets') || '[]');
  const updated = tickets.map((t) => (t.id === id ? { ...t, ...payload } : t));
  localStorage.setItem('tb_tickets', JSON.stringify(updated));
  return updated.find((t) => t.id === id) || null;
}

function _lsDelete(id: string): void {
  const tickets: Ticket[] = JSON.parse(localStorage.getItem('tb_tickets') || '[]');
  localStorage.setItem('tb_tickets', JSON.stringify(tickets.filter((t) => t.id !== id)));
}

// Review localStorage fallbacks

function _lsGetAllReviews(): Review[] {
  const reviews: Review[] = JSON.parse(localStorage.getItem('tb_reviews') || '[]');
  return reviews.sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
}

function _lsUpdateReview(id: string, payload: Partial<Review>): Review | null {
  const reviews: Review[] = JSON.parse(localStorage.getItem('tb_reviews') || '[]');
  const updated = reviews.map((r) => (r.id === id ? { ...r, ...payload } : r));
  localStorage.setItem('tb_reviews', JSON.stringify(updated));
  return updated.find((r) => r.id === id) || null;
}

function _lsDeleteReview(id: string): void {
  const reviews: Review[] = JSON.parse(localStorage.getItem('tb_reviews') || '[]');
  localStorage.setItem('tb_reviews', JSON.stringify(reviews.filter((r) => r.id !== id)));
}

// Giveaway entry localStorage fallbacks

const LS_GIVEAWAY_ENTRIES = 'tb_giveaway_entries';

function _lsGetGiveawayEntries(giveawayId: string): GiveawayEntry[] {
  const all: GiveawayEntry[] = JSON.parse(localStorage.getItem(LS_GIVEAWAY_ENTRIES) || '[]');
  return all.filter((e) => e.giveawayId === giveawayId);
}

function _lsSaveGiveawayEntry(entry: GiveawayEntry): GiveawayEntry {
  const all: GiveawayEntry[] = JSON.parse(localStorage.getItem(LS_GIVEAWAY_ENTRIES) || '[]');
  all.push(entry);
  localStorage.setItem(LS_GIVEAWAY_ENTRIES, JSON.stringify(all));
  return entry;
}

function _lsHasEnteredGiveaway(giveawayId: string, discord: string): boolean {
  const entries = _lsGetGiveawayEntries(giveawayId);
  return entries.some((e) => e.discord.toLowerCase() === discord.toLowerCase());
}

// ---------------------------------------------------------------------------
// Public API -- FirebaseDB
// ---------------------------------------------------------------------------

/**
 * fetch() to the Cloudflare worker's admin routes (/discord/*, /firebase/*) with the
 * signed-in admin's Firebase ID token: the worker checks it and their admin permissions.
 */
export async function workerFetch(path: string, init: RequestInit = {}): Promise<Response> {
  _ensureApp();
  const base = SITE_CONFIG.email.workerUrl.replace(/\/+$/, '');
  const token = await _auth?.currentUser?.getIdToken().catch(() => null);
  const headers = new Headers(init.headers);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  return fetch(base + path, { ...init, headers });
}

export interface OrderAccount { uid: string; name: string; photo: string; verified: boolean; google: boolean; createdAt: string | null }

export const FirebaseDB = {
  /**
   * Returns true if Firebase is configured and the SDK is loaded.
   */
  isConfigured(): boolean {
    return _isConfigured();
  },

  // -----------------------------------------------------------------------
  // Tickets
  // -----------------------------------------------------------------------

  async saveTicket(ticket: Ticket): Promise<Ticket> {
    _ensureApp();
    if (_isConfigured() && _db) {
      try {
        await _withTimeout(setDoc(doc(_db, 'tickets', ticket.id), ticket));
        return ticket;
      } catch (err) {
        console.warn('FirebaseDB.saveTicket fell back to localStorage:', (err as Error).message);
      }
    }
    return _lsSave(ticket);
  },

  async getTicket(id: string): Promise<Ticket | null> {
    _ensureApp();
    if (_isConfigured() && _db) {
      try {
        const snap = await _withTimeout(getDoc(doc(_db, 'tickets', id)));
        return snap.exists() ? ({ id: snap.id, ...snap.data() } as Ticket) : null;
      } catch (err) {
        console.warn('FirebaseDB.getTicket fell back to localStorage:', (err as Error).message);
      }
    }
    return _lsGet(id);
  },

  async getAllTickets(): Promise<Ticket[]> {
    _ensureApp();
    if (_isConfigured() && _db) {
      try {
        const q = query(collection(_db, 'tickets'), orderBy('createdAt', 'desc'));
        const snap = await _withTimeout(getDocs(q));
        return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Ticket);
      } catch (err) {
        console.warn('FirebaseDB.getAllTickets fell back to localStorage:', (err as Error).message);
      }
    }
    return _lsGetAll();
  },

  async updateTicket(id: string, updates: Partial<Ticket>): Promise<Ticket | null> {
    _ensureApp();
    const payload = { ...updates, updatedAt: new Date().toISOString() };
    if (_isConfigured() && _db) {
      try {
        await _withTimeout(updateDoc(doc(_db, 'tickets', id), payload));
        return this.getTicket(id);
      } catch (err) {
        console.warn('FirebaseDB.updateTicket fell back to localStorage:', (err as Error).message);
      }
    }
    return _lsUpdate(id, payload);
  },

  async deleteTicket(id: string): Promise<void> {
    _ensureApp();
    if (_isConfigured() && _db) {
      try {
        await _withTimeout(deleteDoc(doc(_db, 'tickets', id)));
        return;
      } catch (err) {
        console.warn('FirebaseDB.deleteTicket fell back to localStorage:', (err as Error).message);
      }
    }
    _lsDelete(id);
  },

  // -----------------------------------------------------------------------
  // Reviews
  // -----------------------------------------------------------------------

  /** Throws if the review can't reach Firestore: a copy kept only in the visitor's browser never reaches the admin. */
  async saveReview(review: Review): Promise<Review> {
    _ensureApp();
    if (!_isConfigured() || !_db) throw new Error('Reviews are unavailable right now.');
    await _withTimeout(setDoc(doc(_db, 'reviews', review.id), review));
    return review;
  },

  /** Approved reviews, newest first (for the public pages). */
  async getApprovedReviews(max = 6): Promise<Review[]> {
    _ensureApp();
    if (!_isConfigured() || !_db) return [];
    const snap = await _withTimeout(getDocs(query(collection(_db, 'reviews'), where('status', '==', 'approved'))));
    return snap.docs
      .map((d) => ({ ...d.data(), id: d.id }) as Review)
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
      .slice(0, max);
  },

  async getAllReviews(): Promise<Review[]> {
    _ensureApp();
    if (_isConfigured() && _db) {
      try {
        const q = query(collection(_db, 'reviews'), orderBy('createdAt', 'desc'));
        const snap = await _withTimeout(getDocs(q));
        return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Review);
      } catch (err) {
        console.warn('FirebaseDB.getAllReviews fell back to localStorage:', (err as Error).message);
      }
    }
    return _lsGetAllReviews();
  },

  async updateReview(id: string, updates: Partial<Review>): Promise<Review | null> {
    _ensureApp();
    const payload = { ...updates, updatedAt: new Date().toISOString() };
    if (_isConfigured() && _db) {
      try {
        await _withTimeout(updateDoc(doc(_db, 'reviews', id), payload));
        const snap = await getDoc(doc(_db, 'reviews', id));
        return snap.exists() ? ({ id: snap.id, ...snap.data() } as Review) : null;
      } catch (err) {
        console.warn('FirebaseDB.updateReview fell back to localStorage:', (err as Error).message);
      }
    }
    return _lsUpdateReview(id, payload);
  },

  async deleteReview(id: string): Promise<void> {
    _ensureApp();
    if (_isConfigured() && _db) {
      try {
        await _withTimeout(deleteDoc(doc(_db, 'reviews', id)));
        return;
      } catch (err) {
        console.warn('FirebaseDB.deleteReview fell back to localStorage:', (err as Error).message);
      }
    }
    _lsDeleteReview(id);
  },

  // -----------------------------------------------------------------------
  // Giveaway Entries
  // -----------------------------------------------------------------------

  async enterGiveaway(giveawayId: string, discord: string): Promise<{ success: boolean; alreadyEntered?: boolean }> {
    const normalizedDiscord = discord.trim();
    if (!normalizedDiscord) return { success: false };

    _ensureApp();

    if (_isConfigured() && _db) {
      try {
        // Check for existing entry by this Discord user in this giveaway
        const q = query(
          collection(_db, 'giveaway_entries'),
          where('giveawayId', '==', giveawayId),
          where('discord', '==', normalizedDiscord.toLowerCase()),
        );
        const existing = await _withTimeout(getDocs(q));
        if (!existing.empty) {
          return { success: false, alreadyEntered: true };
        }

        const entry: GiveawayEntry = {
          id: `ge-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          giveawayId,
          discord: normalizedDiscord,
          enteredAt: new Date().toISOString(),
        };
        await _withTimeout(setDoc(doc(_db, 'giveaway_entries', entry.id), entry));
        return { success: true };
      } catch (err) {
        console.warn('FirebaseDB.enterGiveaway fell back to localStorage:', (err as Error).message);
      }
    }

    // localStorage fallback
    if (_lsHasEnteredGiveaway(giveawayId, normalizedDiscord)) {
      return { success: false, alreadyEntered: true };
    }
    _lsSaveGiveawayEntry({
      id: `ge-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      giveawayId,
      discord: normalizedDiscord,
      enteredAt: new Date().toISOString(),
    });
    return { success: true };
  },

  async getGiveawayEntries(giveawayId: string): Promise<GiveawayEntry[]> {
    _ensureApp();
    if (_isConfigured() && _db) {
      try {
        const q = query(
          collection(_db, 'giveaway_entries'),
          where('giveawayId', '==', giveawayId),
          orderBy('enteredAt', 'desc'),
        );
        const snap = await _withTimeout(getDocs(q));
        return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as GiveawayEntry);
      } catch (err) {
        console.warn('FirebaseDB.getGiveawayEntries fell back to localStorage:', (err as Error).message);
      }
    }
    return _lsGetGiveawayEntries(giveawayId);
  },

  async getGiveawayEntryCount(giveawayId: string): Promise<number> {
    const entries = await this.getGiveawayEntries(giveawayId);
    return entries.length;
  },

  // -----------------------------------------------------------------------
  // Webhook Backups (Discord embed builder -- admin only)
  // -----------------------------------------------------------------------

  async saveWebhookBackup(backup: Omit<WebhookBackup, 'id' | 'createdAt' | 'updatedAt'>): Promise<WebhookBackup> {
    _ensureApp();
    if (!_isConfigured() || !_db) throw new Error('Firebase not configured');
    const id = 'wb-' + Date.now();
    const document = JSON.parse(JSON.stringify({
      ...backup,
      id,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })) as WebhookBackup;
    await _withTimeout(setDoc(doc(_db, 'webhookBackups', id), document));
    return document;
  },

  async getAllWebhookBackups(): Promise<WebhookBackup[]> {
    _ensureApp();
    if (!_isConfigured() || !_db) return [];
    const q = query(collection(_db, 'webhookBackups'), orderBy('createdAt', 'desc'));
    const snap = await _withTimeout(getDocs(q));
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as WebhookBackup);
  },

  async updateWebhookBackup(id: string, updates: Partial<WebhookBackup>): Promise<void> {
    _ensureApp();
    if (!_isConfigured() || !_db) return;
    // JSON round-trip strips undefined values at any nesting depth (Firestore rejects them)
    const payload = JSON.parse(JSON.stringify({ ...updates, updatedAt: new Date().toISOString() }));
    await _withTimeout(updateDoc(doc(_db, 'webhookBackups', id), payload));
  },

  async deleteWebhookBackup(id: string): Promise<void> {
    _ensureApp();
    if (!_isConfigured() || !_db) return;
    await _withTimeout(deleteDoc(doc(_db, 'webhookBackups', id)));
  },

  // -----------------------------------------------------------------------
  // Card Saves (Discord Cards tab — persistent named design saves)
  // -----------------------------------------------------------------------

  async saveCardSave(save: Omit<CardSaveRecord, 'id' | 'createdAt'>): Promise<CardSaveRecord> {
    _ensureApp();
    if (!_isConfigured() || !_db) throw new Error('Firebase not configured');
    const id = 'cs-' + Date.now();
    const document = { ...save, id, createdAt: new Date().toISOString() } as CardSaveRecord;
    await _withTimeout(setDoc(doc(_db, 'cardSaves', id), document));
    return document;
  },

  async getAllCardSaves(): Promise<CardSaveRecord[]> {
    _ensureApp();
    if (!_isConfigured() || !_db) return [];
    const q = query(collection(_db, 'cardSaves'), orderBy('createdAt', 'desc'));
    const snap = await _withTimeout(getDocs(q));
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as CardSaveRecord);
  },

  async deleteCardSave(id: string): Promise<void> {
    _ensureApp();
    if (!_isConfigured() || !_db) return;
    await _withTimeout(deleteDoc(doc(_db, 'cardSaves', id)));
  },

  // -----------------------------------------------------------------------
  // Announcement History & Custom Templates (Admin — shared across browsers)
  // -----------------------------------------------------------------------

  async saveAnnouncementHistoryEntry(kind: 'v1' | 'v2', entry: AnnouncementHistoryRecord): Promise<void> {
    _ensureApp();
    if (!_isConfigured() || !_db) return;
    const col = kind === 'v1' ? 'announcementHistoryV1' : 'announcementHistoryV2';
    const document = JSON.parse(JSON.stringify(entry));
    await _withTimeout(setDoc(doc(_db, col, entry.id), document));
  },

  async getAnnouncementHistory(kind: 'v1' | 'v2'): Promise<AnnouncementHistoryRecord[]> {
    _ensureApp();
    if (!_isConfigured() || !_db) return [];
    try {
      const col = kind === 'v1' ? 'announcementHistoryV1' : 'announcementHistoryV2';
      const q = query(collection(_db, col), orderBy('ts', 'desc'), limit(20));
      const snap = await _withTimeout(getDocs(q));
      return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as AnnouncementHistoryRecord);
    } catch (err) {
      console.warn('FirebaseDB.getAnnouncementHistory error:', (err as Error).message);
      return [];
    }
  },

  async deleteAnnouncementHistoryEntry(kind: 'v1' | 'v2', id: string): Promise<void> {
    _ensureApp();
    if (!_isConfigured() || !_db) return;
    const col = kind === 'v1' ? 'announcementHistoryV1' : 'announcementHistoryV2';
    await _withTimeout(deleteDoc(doc(_db, col, id)));
  },

  async clearAnnouncementHistory(kind: 'v1' | 'v2'): Promise<void> {
    _ensureApp();
    if (!_isConfigured() || !_db) return;
    const col = kind === 'v1' ? 'announcementHistoryV1' : 'announcementHistoryV2';
    const snap = await _withTimeout(getDocs(collection(_db, col)));
    await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
  },

  async saveAnnouncementTemplate(tpl: AnnouncementTemplateRecord): Promise<void> {
    _ensureApp();
    if (!_isConfigured() || !_db) return;
    const document = JSON.parse(JSON.stringify(tpl));
    await _withTimeout(setDoc(doc(_db, 'announcementTemplatesV2', tpl.id), document));
  },

  async getAnnouncementTemplates(): Promise<AnnouncementTemplateRecord[]> {
    _ensureApp();
    if (!_isConfigured() || !_db) return [];
    try {
      const q = query(collection(_db, 'announcementTemplatesV2'), orderBy('createdAt', 'asc'));
      const snap = await _withTimeout(getDocs(q));
      return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as AnnouncementTemplateRecord);
    } catch (err) {
      console.warn('FirebaseDB.getAnnouncementTemplates error:', (err as Error).message);
      return [];
    }
  },

  async deleteAnnouncementTemplate(id: string): Promise<void> {
    _ensureApp();
    if (!_isConfigured() || !_db) return;
    await _withTimeout(deleteDoc(doc(_db, 'announcementTemplatesV2', id)));
  },

  async saveFormConfig(formId: string, config: unknown): Promise<void> {
    _ensureApp();
    if (!_isConfigured() || !_db) return;
    await _withTimeout(setDoc(doc(_db, 'botConfig', `annform_${formId}`), {
      configJson: JSON.stringify(config),
      updatedAt: new Date().toISOString(),
    }));
  },

  async saveRolePickers(pickers: unknown[]): Promise<void> {
    _ensureApp();
    if (!_isConfigured() || !_db) return;
    await _withTimeout(setDoc(doc(_db, 'botConfig', 'rolePickers'), {
      configJson: JSON.stringify(pickers),
      updatedAt: new Date().toISOString(),
    }));
  },

  async loadRolePickers(): Promise<unknown[]> {
    _ensureApp();
    if (!_isConfigured() || !_db) return [];
    const snap = await _withTimeout(getDoc(doc(_db, 'botConfig', 'rolePickers')));
    if (!snap.exists()) return [];
    try { return JSON.parse(snap.data().configJson ?? '[]'); } catch { return []; }
  },

  // -----------------------------------------------------------------------
  // Announcement select-menu configs (Components v2 dropdowns)
  // Stored in `botConfig` — the only collection the Discord bot can read —
  // so it can resolve a menu's options when someone picks one, long after
  // the announcement was sent. `{ merge: true }` so re-saving the config on
  // an edit never wipes the `responses` map the bot writes back into the
  // same doc.
  // -----------------------------------------------------------------------

  async saveAnnounceSelectConfig(blockId: string, cfg: Record<string, unknown>): Promise<void> {
    _ensureApp();
    if (!_isConfigured() || !_db) return;
    await _withTimeout(setDoc(doc(_db, 'botConfig', `announceSelect_${blockId}`), {
      config: JSON.stringify(cfg),
      updatedAt: new Date().toISOString(),
    }, { merge: true }));
  },

  async getAnnounceSelectResponses(blockId: string): Promise<Record<string, { optionId: string; label: string; ts: number }>> {
    _ensureApp();
    if (!_isConfigured() || !_db) return {};
    try {
      const snap = await _withTimeout(getDoc(doc(_db, 'botConfig', `announceSelect_${blockId}`)));
      const raw = snap.data()?.responses;
      return raw ? JSON.parse(raw) : {};
    } catch (err) {
      console.warn('FirebaseDB.getAnnounceSelectResponses error:', (err as Error).message);
      return {};
    }
  },

  // -----------------------------------------------------------------------
  // Announcements (public-read for homepage latest announcement)
  // -----------------------------------------------------------------------

  async saveAnnouncement(announcement: Omit<Announcement, 'id' | 'createdAt'>): Promise<Announcement> {
    _ensureApp();
    if (!_isConfigured() || !_db) throw new Error('Firebase not configured');
    const id = 'ann-' + Date.now();
    const document = {
      ...announcement,
      id,
      createdAt: new Date().toISOString(),
    } as Announcement;
    await _withTimeout(setDoc(doc(_db, 'announcements', id), document));
    return document;
  },

  // -----------------------------------------------------------------------
  // Discord Cards (canvas card queue — bot polls and posts)
  // -----------------------------------------------------------------------

  async saveDiscordCard(card: Omit<DiscordCard, 'id' | 'createdAt' | 'status'>): Promise<DiscordCard> {
    _ensureApp();
    if (!_isConfigured() || !_db) throw new Error('Firebase not configured');
    const id = 'dc-' + Date.now();
    const document = {
      ...card,
      id,
      status: 'pending' as const,
      createdAt: new Date().toISOString(),
    } as DiscordCard;
    await _withTimeout(setDoc(doc(_db, 'discordCards', id), document));
    return document;
  },

  // -----------------------------------------------------------------------
  // Announcement drafts (saved from the Announcements tab, sent to #testing
  // first, then to the real channel)
  // -----------------------------------------------------------------------

  async getAnnouncementDrafts(): Promise<AnnouncementDraftRecord[]> {
    _ensureApp();
    if (!_isConfigured() || !_db) return [];
    try {
      const snap = await _withTimeout(getDocs(query(collection(_db, 'announceDrafts'), where('kind', '==', 'v2draft'))));
      return snap.docs
        .map((d) => ({ ...(d.data() as AnnouncementDraftRecord), id: d.id }))
        .sort((x, y) => y.updatedAt.localeCompare(x.updatedAt));
    } catch (err) {
      console.warn('FirebaseDB.getAnnouncementDrafts error:', (err as Error).message);
      return [];
    }
  },

  async saveAnnouncementDraft(d: AnnouncementDraftRecord): Promise<void> {
    _ensureApp();
    if (!_isConfigured() || !_db) throw new Error('Firebase not configured');
    await _withTimeout(setDoc(doc(_db, 'announceDrafts', d.id), JSON.parse(JSON.stringify(d))));
  },

  async deleteAnnouncementDraft(id: string): Promise<void> {
    _ensureApp();
    if (!_isConfigured() || !_db) return;
    await _withTimeout(deleteDoc(doc(_db, 'announceDrafts', id)));
  },
  async getLatestAnnouncement(): Promise<Announcement | null> {
    _ensureApp();
    if (!_isConfigured() || !_db) return null;
    try {
      const q = query(collection(_db, 'announcements'), orderBy('createdAt', 'desc'), limit(1));
      const snap = await _withTimeout(getDocs(q));
      if (snap.empty) return null;
      const d = snap.docs[0];
      return { id: d.id, ...d.data() } as Announcement;
    } catch (err) {
      console.warn('FirebaseDB.getLatestAnnouncement error:', (err as Error).message);
      return null;
    }
  },

  // -----------------------------------------------------------------------
  // Analytics Events (admin read)
  // -----------------------------------------------------------------------

  async getAnalyticsEvents(options?: {
    startDate?: string;
    limit?: number;
  }): Promise<AnalyticsEvent[]> {
    _ensureApp();
    if (!_isConfigured() || !_db) return [];
    try {
      const constraints: any[] = [orderBy('ts', 'desc')];
      if (options?.startDate) {
        constraints.unshift(where('ts', '>=', options.startDate));
      }
      if (options?.limit) {
        constraints.push(limit(options.limit));
      }
      const q = query(collection(_db, 'analytics'), ...constraints);
      const snap = await _withTimeout(getDocs(q), 15000);
      return snap.docs.map((d) => ({ id: d.id, ...d.data() } as unknown as AnalyticsEvent));
    } catch (err) {
      console.warn('FirebaseDB.getAnalyticsEvents error:', (err as Error).message);
      return [];
    }
  },

  // -----------------------------------------------------------------------
  // Admin Roles (RBAC)
  // -----------------------------------------------------------------------

  // -----------------------------------------------------------------------
  // User Management (list users from Firestore collections)
  // -----------------------------------------------------------------------

  async getAllUsers(): Promise<{ uid: string; email: string | null; displayName: string | null; disabled: boolean; createdAt: string | null; lastSignedIn: string | null; providers: string[] }[]> {
    // Fetch from Cloudflare Worker which uses Firebase Auth Admin API
    try {
      const res = await workerFetch('/firebase/users');
      const data = await res.json();
      if (Array.isArray(data)) return data;
      console.warn('getAllUsers error:', data?.error);
      return [];
    } catch (err) {
      console.warn('getAllUsers fetch failed:', err);
      return [];
    }
  },

  /** Admin → Store → Recent orders: which of these order emails have a TrueBeast
   * account (name, photo: the site photo if they set one, else Google's). */
  async accountsByEmail(emails: string[]): Promise<Record<string, OrderAccount>> {
    const res = await workerFetch('/firebase/accounts-by-email', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ emails }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.error || 'Couldn\'t look up accounts.');
    const out = data as Record<string, OrderAccount>;
    if (_db) {
      await Promise.all(Object.values(out).map(async (a) => {
        try {
          const snap = await getDoc(doc(_db!, 'userProfiles', a.uid));
          const p = snap.exists() ? snap.data().photo : undefined;
          if (typeof p === 'string') a.photo = p; // '' = they removed it
        } catch { /* keep the auth photo */ }
      }));
    }
    return out;
  },

  async deleteAuthUser(uid: string): Promise<boolean> {
    try {
      const res = await workerFetch('/firebase/delete-user', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uid }),
      });
      return res.ok;
    } catch { return false; }
  },

  async disableAuthUser(uid: string, disabled: boolean): Promise<boolean> {
    try {
      const res = await workerFetch('/firebase/disable-user', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uid, disabled }),
      });
      return res.ok;
    } catch { return false; }
  },

  async cleanupLeaderboard(validUids: string[]): Promise<number> {
    _ensureApp();
    if (!_isConfigured() || !_db) return 0;
    const validSet = new Set(validUids);
    let removed = 0;
    // Check leaderboard
    try {
      const snap = await getDocs(collection(_db, 'clout-clicker-leaderboard'));
      for (const d of snap.docs) {
        if (!validSet.has(d.id)) {
          await deleteDoc(doc(_db, 'clout-clicker-leaderboard', d.id));
          removed++;
        }
      }
    } catch (err) { console.warn('Leaderboard cleanup error:', err); }
    // Check saves
    try {
      const snap = await getDocs(collection(_db, 'clout-clicker-saves'));
      for (const d of snap.docs) {
        if (!validSet.has(d.id)) {
          await deleteDoc(doc(_db, 'clout-clicker-saves', d.id));
          removed++;
        }
      }
    } catch (err) { console.warn('Saves cleanup error:', err); }
    // Check peak
    try {
      const snap = await getDocs(collection(_db, 'clout-clicker-peak'));
      for (const d of snap.docs) {
        if (!validSet.has(d.id)) {
          await deleteDoc(doc(_db, 'clout-clicker-peak', d.id));
          removed++;
        }
      }
    } catch (err) { console.warn('Peak cleanup error:', err); }
    return removed;
  },

  async deleteUserData(uid: string): Promise<void> {
    _ensureApp();
    if (!_isConfigured() || !_db) return;
    const collections = ['clout-clicker-saves', 'clout-clicker-leaderboard', 'clout-clicker-peak', 'userStreaks', 'taskCompletions'];
    for (const col of collections) {
      try { await deleteDoc(doc(_db, col, uid)); } catch { /* doc may not exist */ }
    }
  },

  // -----------------------------------------------------------------------
  // Admin Roles (RBAC)
  // -----------------------------------------------------------------------

  async getAdminRole(email: string): Promise<AdminRole | null> {
    _ensureApp();
    if (!_isConfigured() || !_db) return null;
    try {
      const snap = await _withTimeout(getDoc(doc(_db, 'adminRoles', email)));
      return snap.exists() ? (snap.data() as AdminRole) : null;
    } catch (err) {
      console.warn('FirebaseDB.getAdminRole error:', (err as Error).message);
      return null;
    }
  },

  async getAllAdminRoles(): Promise<AdminRole[]> {
    _ensureApp();
    if (!_isConfigured() || !_db) return [];
    const q = query(collection(_db, 'adminRoles'), orderBy('createdAt', 'asc'));
    const snap = await _withTimeout(getDocs(q));
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as AdminRole);
  },

  async setAdminRole(email: string, data: Partial<AdminRole>): Promise<void> {
    _ensureApp();
    if (!_isConfigured() || !_db) throw new Error('Firebase not configured');
    await _withTimeout(setDoc(doc(_db, 'adminRoles', email), data, { merge: true }));
  },

  async deleteAdminRole(email: string): Promise<void> {
    _ensureApp();
    if (!_isConfigured() || !_db) throw new Error('Firebase not configured');
    await _withTimeout(deleteDoc(doc(_db, 'adminRoles', email)));
  },

  // -----------------------------------------------------------------------
  // Image Storage (admin uploads for embed icons/images)
  // -----------------------------------------------------------------------

  async uploadImage(file: File, path?: string): Promise<string> {
    _ensureApp();
    if (!_isConfigured() || !_storage) throw new Error('Firebase not configured');
    const fileName = path || `admin-uploads/${Date.now()}-${file.name}`;
    const storageRef = ref(_storage, fileName);
    // Longer timeout than the default (uploads legitimately take longer than
    // a Firestore read/write) but still bounded -- without this, a misconfigured
    // or not-yet-enabled Storage bucket hangs the calling UI forever instead
    // of surfacing a catchable error.
    await _withTimeout(uploadBytes(storageRef, file), 30000);
    return _withTimeout(getDownloadURL(storageRef), 30000);
  },

  async listImages(folder?: string): Promise<{ name: string; url: string; fullPath: string }[]> {
    _ensureApp();
    if (!_isConfigured() || !_storage) return [];
    const folderRef = ref(_storage, folder || 'admin-uploads');
    try {
      const result = await listAll(folderRef);
      const items = await Promise.all(
        result.items.map(async (item) => ({
          name: item.name,
          fullPath: item.fullPath,
          url: await getDownloadURL(item),
        }))
      );
      return items;
    } catch (err) {
      console.warn('FirebaseDB.listImages error:', (err as Error).message);
      return [];
    }
  },

  async deleteImage(fullPath: string): Promise<void> {
    _ensureApp();
    if (!_isConfigured() || !_storage) return;
    const imageRef = ref(_storage, fullPath);
    await deleteObject(imageRef);
  },

  // -----------------------------------------------------------------------
  // Admin Authentication
  // -----------------------------------------------------------------------

  async adminSignIn(email: string, password: string): Promise<UserCredential> {
    _ensureApp();
    if (!_isConfigured() || !_auth) {
      throw new Error(
        'Firebase is not configured yet. See js/config.js for setup instructions.',
      );
    }
    return signInWithEmailAndPassword(_auth, email, password);
  },

  async adminRegister(email: string, password: string): Promise<UserCredential> {
    _ensureApp();
    if (!_isConfigured() || !_auth) {
      throw new Error('Firebase is not configured.');
    }
    const cred = await createUserWithEmailAndPassword(_auth, email, password);
    // A verified email lets tickets sent before signing up show on the account.
    // Our own branded code email (verifyEmail.ts), not Firebase's.
    import('@/lib/verifyEmail').then((m) => m.sendVerifyCode(cred.user)).catch(() => {});
    return cred;
  },

  async googleSignIn(): Promise<UserCredential> {
    _ensureApp();
    if (!_isConfigured() || !_auth) throw new Error('Firebase is not configured.');
    return signInWithPopup(_auth, new GoogleAuthProvider());
  },

  async sendPasswordReset(email: string): Promise<void> {
    _ensureApp();
    if (!_isConfigured() || !_auth) throw new Error('Firebase is not configured.');
    // Our own TrueBeast-branded email (email worker /auth/reset), not Firebase's.
    const r = await fetch(`${SITE_CONFIG.email.workerUrl.replace(/\/+$/, '')}/auth/reset`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }),
    }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    if (!r || !r.ok) throw new Error(j.error || 'Couldn\'t send the email right now. Try again in a minute.');
  },

  /** The email a reset link (/reset-password?oobCode=…) is for; throws if it's used or expired. */
  async checkResetCode(code: string): Promise<string> {
    _ensureApp();
    if (!_isConfigured() || !_auth) throw new Error('Firebase is not configured.');
    return verifyPasswordResetCode(_auth, code);
  },

  async finishReset(code: string, newPassword: string): Promise<void> {
    _ensureApp();
    if (!_isConfigured() || !_auth) throw new Error('Firebase is not configured.');
    await confirmPasswordReset(_auth, code, newPassword);
  },

  async setDisplayName(name: string): Promise<void> {
    _ensureApp();
    if (!_auth?.currentUser) return;
    await updateProfile(_auth.currentUser, { displayName: name });
  },

  // -----------------------------------------------------------------------
  // Account settings (Account page)
  // -----------------------------------------------------------------------

  /** True when the signed-in account has an email + password sign-in. */
  hasPassword(user: User | null): boolean {
    return !!user?.providerData.some((p) => p.providerId === 'password');
  },

  /** Re-check the current password; Firebase wants a fresh sign-in before
   * changing the email or password. */
  async _reauth(currentPassword: string): Promise<User> {
    _ensureApp();
    const u = _auth?.currentUser;
    if (!u || !u.email) throw new Error('Not signed in.');
    await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email, currentPassword));
    return u;
  },

  async changePassword(currentPassword: string, newPassword: string): Promise<void> {
    const u = await this._reauth(currentPassword);
    await updatePassword(u, newPassword);
  },

  /** Emails a 6-digit code (+ one-tap link) to the new address, from our
   * email worker. The email only changes once the code is checked
   * (checkVerifyCode in verifyEmail.ts). Returns the ticket for that check. */
  async changeEmail(currentPassword: string, newEmail: string): Promise<string> {
    const u = await this._reauth(currentPassword);
    const token = await u.getIdToken(true);
    const r = await fetch(`${SITE_CONFIG.email.workerUrl.replace(/\/+$/, '')}/auth/change-email`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ newEmail }),
    }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    if (!r || !r.ok || !j.ticket) throw new Error(j.error || 'Couldn\'t send the email right now. Try again in a minute.');
    return j.ticket as string;
  },

  /** Deletes the signed-in account for good, after a fresh sign-in (password,
   * or a Google popup for Google accounts). Removes the user's own docs first
   * (profile photo, Clout Clicker saves) while the rules still let them.
   * Support tickets are kept (admins need the history); they just aren't
   * linked to an account anymore. */
  async deleteAccount(currentPassword?: string): Promise<void> {
    _ensureApp();
    const u = _auth?.currentUser;
    if (!u) throw new Error('Not signed in.');
    if (this.hasPassword(u)) {
      if (!currentPassword) throw new Error('Enter your password to confirm.');
      await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email!, currentPassword));
    } else {
      await reauthenticateWithPopup(u, new GoogleAuthProvider());
    }
    if (_db) {
      const db = _db;
      const backups = await getDocs(collection(db, 'clout-clicker-saves', u.uid, 'backups')).catch(() => null);
      await Promise.allSettled([
        ...(backups?.docs.map((d) => deleteDoc(d.ref)) ?? []),
        ...['userProfiles', 'clout-clicker-saves', 'clout-clicker-peak', 'clout-clicker-leaderboard'].map((c) => deleteDoc(doc(db, c, u.uid))),
      ]);
    }
    await deleteUser(u);
  },

  async resendVerification(): Promise<void> {
    _ensureApp();
    if (_auth?.currentUser) await (await import('@/lib/verifyEmail')).sendVerifyCode(_auth.currentUser);
  },

  /** Profile photo: a small JPEG data URL in userProfiles/{uid}, or null to
   * remove it. Kept in Firestore (not Storage) so firestore.rules covers it. */
  async saveProfilePhoto(photo: string | null): Promise<void> {
    _ensureApp();
    const u = _auth?.currentUser;
    if (!u || !_db) throw new Error('Not signed in.');
    await _withTimeout(setDoc(doc(_db, 'userProfiles', u.uid), { photo, updatedAt: new Date().toISOString() }));
  },

  /** Live profile doc. failed=true when the listener died (e.g. rules
   * refused it); the caller can subscribe again later. */
  watchProfile(uid: string, cb: (profile: { photo: string | null } | null, failed?: boolean) => void): Unsubscribe {
    _ensureApp();
    if (!_db) { cb(null); return () => {}; }
    return onSnapshot(
      doc(_db, 'userProfiles', uid),
      (snap) => {
        // Offline/cached "no doc yet" isn't an answer: wait for the server.
        if (snap.metadata.fromCache && !snap.exists()) return;
        cb(snap.exists() ? { photo: (snap.data().photo as string | null) ?? null } : null);
      },
      () => cb(null, true),
    );
  },

  /**
   * Tickets that belong to a signed-in user: ones submitted while signed in
   * (tagged with their uid) plus ones sent from the same email before they
   * had an account. Each query fails quietly if Firestore rules refuse it.
   */
  async getTicketsForUser(uid: string, email: string | null): Promise<Ticket[]> {
    _ensureApp();
    if (!_isConfigured() || !_db) return [];
    const db = _db;
    const run = async (field: string, value: string) => {
      try {
        const snap = await _withTimeout(getDocs(query(collection(db, 'tickets'), where(field, '==', value))));
        return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Ticket);
      } catch (err) {
        console.warn(`FirebaseDB.getTicketsForUser(${field}) failed:`, (err as Error).message);
        return [];
      }
    };
    const lists = await Promise.all([run('uid', uid), email ? run('email', email) : Promise.resolve([])]);
    const byId = new Map<string, Ticket>();
    for (const t of lists.flat()) byId.set(t.id, t);
    return [...byId.values()].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  },

  async adminSignOut(): Promise<void> {
    _ensureApp();
    if (_isConfigured() && _auth) await signOut(_auth);
  },

  onAuthStateChanged(callback: (user: User | null) => void): Unsubscribe {
    _ensureApp();
    if (_isConfigured() && _auth) {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          console.warn(
            'FirebaseDB: auth state timed out - is Firebase Authentication enabled in your Firebase console?',
          );
          callback(null);
        }
      }, 6000);

      try {
        const unsubscribe = firebaseOnAuthStateChanged(_auth, (u) => {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
          }
          callback(u);
        });
        return unsubscribe;
      } catch (err) {
        console.warn(
          'FirebaseDB: firebase.auth() error:',
          (err as Error).message,
          '\n-> Go to Firebase Console -> Build -> Authentication -> Get started -> enable Email/Password',
        );
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          callback(null);
        }
      }
    } else {
      callback(null);
    }
    return () => {};
  },
};

export default FirebaseDB;
