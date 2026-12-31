import { useState, useRef, useEffect, useId, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  Headset,
  CheckCircle,
  Send,
  ArrowLeft,
  ExternalLink,
  Heart,
  Clock,
  Wrench,
  ChevronDown,
} from 'lucide-react';
import PageLayout from '@/components/layout/PageLayout';
import SupportTabs from '@/components/support/SupportTabs';
import { SITE_CONFIG } from '@/config';
import { seoFor } from '@/lib/seo';
import { FirebaseDB } from '@/lib/firebase';
import { useAuth } from '@/contexts/AuthContext';
import { track } from '@/lib/analytics';
import { useTicketImages } from '@/lib/ticketImages';
import { TicketImagePicker } from '@/components/support/TicketImages';
import { ticketEmail, quote, rows, ticketUrl, adminTicketsUrl } from '@/lib/ticketEmail';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface TicketFormData {
  name: string;
  email: string;
  discord: string;
  priority: 'low' | 'medium' | 'high';
  category: string;
  subject: string;
  description: string;
  deviceInfo: string;
}

interface Ticket extends TicketFormData {
  id: string;
  status: 'open';
  createdAt: string;
  updatedAt: string;
  responses: never[];
  images?: string[];
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const PRIORITY_OPTIONS = [
  { value: 'low', label: 'Low - General Question' },
  { value: 'medium', label: 'Medium - Need Help Soon' },
  { value: 'high', label: 'High - Urgent Issue' },
] as const;

const CATEGORY_OPTIONS = [
  { value: 'general', label: 'General Support' },
  { value: 'pc-build', label: 'PC Build Help' },
  { value: 'software', label: 'Software Issues' },
  { value: 'networking', label: 'Networking/WiFi' },
  { value: 'peripherals', label: 'Peripherals' },
  { value: 'streaming', label: 'Streaming Setup' },
  { value: 'gaming', label: 'Gaming Performance' },
  { value: 'other', label: 'Other' },
] as const;

const INPUT_CLASSES =
  'w-full glass rounded-xl px-4 py-3 text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-green-500/50 bg-transparent';

// Shared with what search engines see: edit them in src/data/seo.json.
const FAQ_ITEMS = seoFor('/tech-support')?.faq ?? [];

// ---------------------------------------------------------------------------
// Reusable Form Components
// ---------------------------------------------------------------------------

// Each field's label is tied to its control (htmlFor + id), and the hint is the
// control's description, so screen readers don't fall back to the placeholder.
function FormField({
  id,
  label,
  hint,
  required,
  asLabel = true,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  required?: boolean;
  /** false for controls that aren't form inputs (the custom dropdowns): they point at the label with aria-labelledby. */
  asLabel?: boolean;
  children: ReactNode;
}) {
  const Tag = asLabel ? 'label' : 'span';
  return (
    <div className="flex flex-col gap-2">
      <Tag id={`${id}-label`} {...(asLabel ? { htmlFor: id } : {})} className="text-sm font-medium text-gray-300">
        {label}
        {required && <span className="text-green-400 ml-1" aria-hidden="true">*</span>}
      </Tag>
      {children}
      {hint && <p id={`${id}-hint`} className="text-xs text-gray-500">{hint}</p>}
    </div>
  );
}

function TextInput({
  label,
  hint,
  required,
  ...props
}: {
  label: string;
  hint?: string;
  required?: boolean;
} & React.InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return (
    <FormField id={id} label={label} hint={hint} required={required}>
      <input id={id} className={INPUT_CLASSES} required={required} aria-describedby={hint ? `${id}-hint` : undefined} {...props} />
    </FormField>
  );
}

function SelectInput({
  label,
  hint,
  required,
  options,
  value,
  onChange,
}: {
  label: string;
  hint?: string;
  required?: boolean;
  options: readonly { value: string; label: string }[];
  value?: string;
  onChange?: (e: { target: { value: string } }) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const selected = options.find((o) => o.value === value) || options[0];

  useEffect(() => {
    function handler(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const id = useId();
  return (
    <FormField id={id} label={label} hint={hint} required={required} asLabel={false}>
      <div ref={ref} className="relative" onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); } }}>
        <button
          type="button"
          id={id}
          aria-labelledby={`${id}-label ${id}`}
          aria-haspopup="listbox"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className={INPUT_CLASSES + ' text-left flex items-center justify-between cursor-pointer'}
        >
          <span>{selected?.label}</span>
          <ChevronDown className={`w-4 h-4 text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
        {open && (
          <div role="listbox" aria-labelledby={`${id}-label`} className="absolute z-50 top-full left-0 right-0 mt-1 glass-strong rounded-xl border border-white/10 overflow-hidden shadow-2xl max-h-60 overflow-y-auto">
            {options.map((opt) => (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={opt.value === value}
                onClick={() => {
                  onChange?.({ target: { value: opt.value } });
                  setOpen(false);
                }}
                className={`w-full text-left px-4 py-3 text-sm transition-colors cursor-pointer ${
                  opt.value === value
                    ? 'text-green-400 bg-green-500/10'
                    : 'text-white hover:bg-white/5'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}
      </div>
    </FormField>
  );
}

function TextAreaInput({
  label,
  hint,
  required,
  ...props
}: {
  label: string;
  hint?: string;
  required?: boolean;
} & React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const id = useId();
  return (
    <FormField id={id} label={label} hint={hint} required={required}>
      <textarea id={id} className={`${INPUT_CLASSES} resize-none`} required={required} aria-describedby={hint ? `${id}-hint` : undefined} {...props} />
    </FormField>
  );
}

// ---------------------------------------------------------------------------
// Ticket Form
// ---------------------------------------------------------------------------

function TicketForm() {
  const [formData, setFormData] = useState<TicketFormData>({
    name: '',
    email: '',
    discord: '',
    priority: 'medium',
    category: 'general',
    subject: '',
    description: '',
    deviceInfo: '',
  });

  const [submitting, setSubmitting] = useState(false);
  const [submittedId, setSubmittedId] = useState<string | null>(null);
  const pictures = useTicketImages();
  // Kept if a picture upload fails, so trying again reuses the same ticket.
  const pendingId = useRef<string | null>(null);
  const { user } = useAuth();

  // Signed in: fill in name and email so the ticket lands on their account.
  useEffect(() => {
    if (!user) return;
    setFormData((prev) => ({
      ...prev,
      name: prev.name || user.displayName || '',
      email: prev.email || user.email || '',
    }));
  }, [user]);

  // ---- helpers ----

  function update<K extends keyof TicketFormData>(key: K, value: TicketFormData[K]) {
    setFormData((prev) => ({ ...prev, [key]: value }));
  }

  function resetForm() {
    setFormData({
      name: '',
      email: '',
      discord: '',
      priority: 'medium',
      category: 'general',
      subject: '',
      description: '',
      deviceInfo: '',
    });
    setSubmittedId(null);
    pictures.clear();
    pendingId.current = null;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting || pictures.adding) return;
    setSubmitting(true);

    // Random, unguessable ID: anyone with it can open the ticket page, so it
    // must not be derivable from the time it was sent (see firestore.rules).
    const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    const ticketId = pendingId.current ?? 'TB-' + Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');
    pendingId.current = ticketId;

    const images = await pictures.upload(ticketId);
    if (!images) { setSubmitting(false); return; }
    const now = new Date().toISOString();

    const ticket: Ticket = {
      ...formData,
      id: ticketId,
      status: 'open',
      createdAt: now,
      updatedAt: now,
      responses: [],
      ...(images.length ? { images } : {}),
      ...(user ? { uid: user.uid } : {}),
    };

    // Persist ticket ID locally
    try {
      const existing: string[] = JSON.parse(localStorage.getItem('tb_my_ticket_ids') || '[]');
      existing.unshift(ticketId);
      localStorage.setItem('tb_my_ticket_ids', JSON.stringify(existing));
    } catch {
      localStorage.setItem('tb_my_ticket_ids', JSON.stringify([ticketId]));
    }

    // Save to Firebase then send emails
    FirebaseDB.saveTicket(ticket as any)
      .then(() => {
        track('ticket_submit', { label: String(ticket.category || ''), item: String(ticket.priority || '') });
        // Send confirmation email to user
        const firstName = String(ticket.name || '').trim().split(/\s+/)[0] || 'there';
        const userHtml = ticketEmail({
          preheader: `We got your ticket ${ticketId}. We'll reply as soon as we can.`,
          heading: `Hey ${firstName}, you're in the queue`,
          intro: "Thanks for reaching out. We'll reply as soon as we can, and you'll get an email every time there's an update.",
          ticket: { id: ticketId, subject: ticket.subject, category: ticket.category, priority: ticket.priority, createdAt: now },
          stage: 1,
          blocks: [quote('Your message', ticket.description, images.length)],
          buttons: [{ label: 'View your ticket', href: ticketUrl(ticketId) }],
          buttonNote: 'Add details or screenshots there.',
        });

        const threadId = ticketId.toLowerCase().replace(/[^a-z0-9]/g, '') + '@truebeast.io';
        const emailPayload = {
          to: ticket.email,
          toName: ticket.name,
          subject: `[TrueBeast Support] Ticket ${ticketId}`,
          html: userHtml,
          senderName: SITE_CONFIG.email.senderName,
          senderEmail: SITE_CONFIG.email.senderEmail,
          threadSubject: `[TrueBeast Support] Ticket ${ticketId}`,
        };

        // Send to user
        fetch(SITE_CONFIG.email.workerUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(emailPayload),
        }).then((r) => {
          console.log('[Email] User notification:', r.status, r.ok ? 'OK' : 'FAILED');
          if (!r.ok) r.text().then((t) => console.warn('[Email] User error:', t));
        }).catch((e) => console.warn('[Email] User send error:', e));

        // Send notification to admin
        const adminHtml = ticketEmail({
          preheader: `New ticket from ${ticket.name}: ${ticket.subject}`,
          heading: 'New support ticket',
          ticket: { id: ticketId, subject: ticket.subject, category: ticket.category, priority: ticket.priority, createdAt: now },
          blocks: [rows([['From', `${ticket.name} (${ticket.email})`]]), quote('Message', ticket.description, images.length)],
          buttons: [{ label: 'Open in admin panel', href: adminTicketsUrl }],
          footerNote: 'Admin alert from the support form on truebeast.io.',
        });

        fetch(SITE_CONFIG.email.workerUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            to: SITE_CONFIG.email.adminEmail,
            toName: 'TrueBeast Admin',
            subject: `[TrueBeast Support] Ticket ${ticketId}`,
            html: adminHtml,
            senderName: SITE_CONFIG.email.senderName,
            senderEmail: SITE_CONFIG.email.senderEmail,
            threadSubject: `[TrueBeast Support] Ticket ${ticketId}`,
          }),
        }).then((r) => {
          console.log('[Email] Admin notification:', r.status, r.ok ? 'OK' : 'FAILED');
          if (!r.ok) r.text().then((t) => console.warn('[Email] Admin error:', t));
        }).catch((e) => console.warn('[Email] Admin send error:', e));

        setSubmitting(false);
        setSubmittedId(ticketId);
      })
      .catch((err) => {
        console.warn('Ticket save failed:', err);
        setSubmitting(false);
        setSubmittedId(ticketId);
      });
  }

  // ---- success state ----

  if (submittedId) {
    return (
      <div className="glass-strong rounded-3xl p-8 sm:p-12 text-center space-y-6">
        <div className="flex justify-center">
          <CheckCircle className="w-16 h-16 text-green-400" />
        </div>

        <h2 className="text-2xl sm:text-3xl font-bold text-white">Ticket Submitted!</h2>

        <p className="font-mono text-lg text-green-400">{submittedId}</p>

        <p className="text-gray-400">
          Your ticket ID is <span className="font-mono text-green-400">{submittedId}</span>. Save
          this for your records.
        </p>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-4 pt-4">
          <button
            onClick={resetForm}
            className="glass rounded-xl px-6 py-3 text-white font-medium flex items-center gap-2 hover:bg-white/10 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            Submit Another
          </button>
          <a
            href={`/ticket?id=${submittedId}`}
            className="glass-strong rounded-xl px-6 py-3 text-green-400 font-semibold flex items-center gap-2 hover:bg-white/10 transition-colors"
          >
            View Ticket
            <ExternalLink className="w-4 h-4" />
          </a>
        </div>

        {SITE_CONFIG.donationUrl && (
          <a
            href={SITE_CONFIG.donationUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 text-yellow-400 hover:text-yellow-300 transition-colors text-sm mt-4"
          >
            <Heart className="w-4 h-4" />
            Support the Channel
          </a>
        )}
      </div>
    );
  }

  // ---- form ----

  return (
    <form onSubmit={handleSubmit} onPaste={pictures.onPaste} className="glass-strong rounded-3xl p-8 sm:p-12 space-y-6">
      {/* Row: Name + Email */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
        <TextInput
          label="Name"
          required
          type="text"
          placeholder="Your name"
          name="name"
          autoComplete="name"
          value={formData.name}
          onChange={(e) => update('name', e.target.value)}
        />
        <TextInput
          label="Email"
          required
          type="email"
          placeholder="your@email.com"
          name="email"
          autoComplete="email"
          value={formData.email}
          onChange={(e) => update('email', e.target.value)}
        />
      </div>

      {/* Discord */}
      <TextInput
        label="Discord"
        hint="Optional - helps us reach you faster"
        type="text"
        placeholder="Username#1234"
        value={formData.discord}
        onChange={(e) => update('discord', e.target.value)}
      />

      {/* Row: Priority + Category */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
        <SelectInput
          label="Priority"
          required
          options={PRIORITY_OPTIONS}
          value={formData.priority}
          onChange={(e) => update('priority', e.target.value as TicketFormData['priority'])}
        />
        <SelectInput
          label="Category"
          required
          options={CATEGORY_OPTIONS}
          value={formData.category}
          onChange={(e) => update('category', e.target.value)}
        />
      </div>

      {/* Subject */}
      <TextInput
        label="Subject"
        required
        type="text"
        placeholder="Brief summary of your issue"
        value={formData.subject}
        onChange={(e) => update('subject', e.target.value)}
      />

      {/* Description */}
      <TextAreaInput
        label="Description"
        required
        rows={6}
        placeholder="Describe your issue in detail. What happened? What have you tried?"
        value={formData.description}
        onChange={(e) => update('description', e.target.value)}
      />

      {/* Device / Setup Info */}
      <TextAreaInput
        label="Device/Setup Info"
        hint="Optional - include anything that might help us diagnose the issue"
        rows={3}
        placeholder="PC specs, OS version, software versions, etc."
        value={formData.deviceInfo}
        onChange={(e) => update('deviceInfo', e.target.value)}
      />

      {/* Pictures */}
      <div className="flex flex-col gap-2">
        <p className="text-sm font-medium text-gray-300">Pictures</p>
        <TicketImagePicker state={pictures} disabled={submitting} />
        <p className="text-xs text-gray-500">Optional - screenshots or photos of the problem</p>
      </div>

      {/* Submit */}
      <div className="pt-4">
        <button
          type="submit"
          disabled={submitting || pictures.adding}
          className="glass-strong rounded-xl px-8 py-4 font-semibold text-green-400 flex items-center gap-2 hover:bg-white/10 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <Send className="w-5 h-5" />
          {submitting ? 'Submitting...' : 'Submit Ticket'}
        </button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function TechSupport() {

  const [openFaq, setOpenFaq] = useState<number | null>(null);

  function toggleFaq(index: number) {
    setOpenFaq((prev) => (prev === index ? null : index));
  }

  return (
    <PageLayout title="Free Tech Support | TrueBeast" gradientVariant="green" faq={false}>
      <section className="py-10 sm:py-16 lg:py-24">
        <div className="max-w-[72rem] mx-auto px-4 sm:px-6 space-y-12 sm:space-y-16">

          {/* ---------------------------------------------------------------- */}
          {/* A. Hero + Sub-nav tabs                                            */}
          {/* ---------------------------------------------------------------- */}
          <div className="text-center space-y-6">
            <span className="inline-flex items-center gap-2 glass rounded-full px-4 py-1.5 text-sm text-green-400">
              <Headset className="w-4 h-4" />
              100% free · No catch
            </span>

            <h1 className="text-4xl sm:text-5xl font-bold font-display text-white">
              Free Tech <span className="text-gradient">Support</span>
            </h1>

            <p className="text-gray-400 max-w-[36rem] mx-auto leading-relaxed">
              Submit a ticket and I'll get back to you within 24 - 48 hours. PC builds, networking,
              streaming, gaming performance - you name it. It's free, with no hidden fees.
            </p>

            {/* Tab bar */}
            <SupportTabs />
          </div>

          {/* ---------------------------------------------------------------- */}
          {/* B. Info strip                                                     */}
          {/* ---------------------------------------------------------------- */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {/* Response Time */}
            <div className="glass rounded-2xl p-5 flex flex-col gap-3">
              <div className="flex items-center gap-2 text-green-400">
                <Clock className="w-5 h-5 flex-shrink-0" />
                <span className="font-semibold text-sm">Response Time</span>
              </div>
              <p className="text-white font-bold text-lg leading-tight">24 - 48 hours</p>
              <p className="text-gray-400 text-sm">Mon - Fri, faster for urgent issues</p>
            </div>

            {/* Free Service */}
            <div className="glass rounded-2xl p-5 flex flex-col gap-3">
              <div className="flex items-center gap-2 text-green-400">
                <Heart className="w-5 h-5 flex-shrink-0" />
                <span className="font-semibold text-sm">Free Service</span>
              </div>
              <p className="text-white font-bold text-lg leading-tight">Completely free</p>
              <p className="text-gray-400 text-sm">No catches, no subscriptions</p>
            </div>

            {/* What's Covered */}
            <div className="glass rounded-2xl p-5 flex flex-col gap-3">
              <div className="flex items-center gap-2 text-green-400">
                <Wrench className="w-5 h-5 flex-shrink-0" />
                <span className="font-semibold text-sm">What's Covered</span>
              </div>
              <p className="text-white font-bold text-lg leading-tight">PC builds, networking</p>
              <p className="text-gray-400 text-sm">Streaming, gaming, software</p>
            </div>
          </div>

          {/* ---------------------------------------------------------------- */}
          {/* C. Ticket Form                                                    */}
          {/* ---------------------------------------------------------------- */}
          <TicketForm />

          {/* ---------------------------------------------------------------- */}
          {/* E. FAQ Accordion                                                  */}
          {/* ---------------------------------------------------------------- */}
          <div className="space-y-4">
            <h2 id="faq" className="scroll-mt-24 text-2xl font-bold font-display text-white">Common Questions</h2>

            <div className="space-y-2">
              {FAQ_ITEMS.map((item, i) => {
                const isOpen = openFaq === i;
                return (
                  <div key={i} className="glass rounded-2xl overflow-hidden">
                    <button
                      type="button"
                      onClick={() => toggleFaq(i)}
                      className="w-full flex items-center justify-between px-6 py-4 text-left group"
                    >
                      <span className="font-medium text-white group-hover:text-green-400 transition-colors pr-4">
                        {item.q}
                      </span>
                      <ChevronDown
                        className={`w-5 h-5 flex-shrink-0 text-gray-400 transition-transform duration-300 ${
                          isOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    <div
                      className={`transition-all duration-300 overflow-hidden ${
                        isOpen ? 'max-h-[400px]' : 'max-h-0'
                      }`}
                    >
                      <p className="px-6 pb-5 text-gray-400 text-sm leading-relaxed">{item.a}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

        </div>
      </section>
    </PageLayout>
  );
}
