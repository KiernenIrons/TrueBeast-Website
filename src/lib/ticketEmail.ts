/**
 * Ticket emails (Kiernen picked "C · Ticket Stub" with A's glow, Dec 2026;
 * canvas: https://claude.ai/artifact/PGmSoYeBBroJfWzAyguXh2).
 *
 * One builder for all five: submitted, support replied, resolved (to the
 * customer) and new ticket / customer replied (to the admin). Email-safe HTML:
 * tables + inline styles only. The glow + logo at the top is an IMAGE
 * (public/assets/email/header.jpg) because Gmail and Outlook drop CSS
 * gradients; it fades into the same dark colour as the page, so it blends.
 * Every value that came from a visitor is escaped with esc().
 */
import { SITE_CONFIG } from '@/config';
import { imageNames } from '@/lib/ticketImages';

const SITE = SITE_CONFIG.siteUrl || 'https://truebeast.io';
const ORANGE = '#fb7c37';
const DISPLAY = "'Barlow Condensed','Arial Narrow',Arial,Helvetica,sans-serif";
const BODY = "Inter,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export function esc(v: unknown): string {
  return String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export interface EmailTicket {
  id: string;
  subject?: string;
  category?: string;
  priority?: string;
  createdAt?: string;
  name?: string;
  email?: string;
}

interface Button { label: string; href: string; secondary?: boolean }

export interface TicketEmailOptions {
  /** Hidden preview line shown in the inbox list. */
  preheader: string;
  heading: string;
  /** Plain text under the heading (escaped). */
  intro?: string;
  ticket: EmailTicket;
  /** 1 Received, 2 We reply, 3 Sorted. Leave out for admin emails. */
  stage?: 1 | 2 | 3;
  /** Extra blocks (already-built HTML from quote()/thread()/row()). */
  blocks?: string[];
  buttons?: Button[];
  buttonNote?: string;
  /** Small print at the bottom. */
  footerNote?: string;
}

function shortDate(iso?: string) {
  const d = iso ? new Date(iso) : new Date();
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

function cap(s?: string) {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
}

/** "2 pictures attached": the pictures themselves only show on the ticket. */
export const picturesLabel = (n: number) => `${n} picture${n === 1 ? '' : 's'}`;
function attached(n: number, gap: boolean) {
  if (!n) return '';
  return `<div style="${gap ? 'margin-top:12px;' : ''}white-space:normal"><span style="display:inline-block;background:#3a2030;border:1px solid #5a3a4f;border-radius:8px;padding:6px 10px;font:600 13px ${BODY};color:${ORANGE}">&#128206; ${picturesLabel(n)} attached <span style="font-weight:400;color:#d9c6d1">(open the ticket to see ${n === 1 ? 'it' : 'them'})</span></span></div>`;
}

/** A labelled box with someone's message, and how many pictures came with it. */
export function quote(label: string, text: string, pictures = 0) {
  return `<tr><td style="padding:0 0 18px">
    <p style="margin:0 0 6px;font:600 13px ${BODY};color:#b9a3b2">${esc(label)}</p>
    <div style="background:#170d15;border-radius:12px;padding:16px 18px;font:400 14px/1.6 ${BODY};color:#d9c6d1;white-space:pre-wrap">${esc(text)}${attached(pictures, !!text)}</div>
  </td></tr>`;
}

/** Recent conversation (support in orange, the customer in lilac). */
export function thread(responses: { from?: string; text?: string; message?: string; timestamp?: string; createdAt?: string; images?: unknown }[], limit = 4, label = 'Recent conversation') {
  const recent = responses.slice(-limit);
  if (!recent.length) return '';
  const items = recent.map((r) => {
    const support = r.from === 'support';
    const who = support ? 'TrueBeast Support' : 'You';
    const colour = support ? ORANGE : '#c4a7e7';
    const when = new Date(r.timestamp || r.createdAt || '').toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    return `<div style="background:#1b1019;border:1px solid #3a2433;border-radius:12px;padding:12px 14px;margin:0 0 8px">
      <p style="margin:0 0 4px;font:600 12px ${BODY};color:${colour}">${who} <span style="color:#8f7a88;font-weight:400">· ${esc(when)}</span></p>
      <div style="font:400 14px/1.55 ${BODY};color:#d9c6d1;white-space:pre-wrap">${esc(r.text || r.message || '')}${attached(imageNames(r.images).length, !!(r.text || r.message))}</div>
    </div>`;
  }).join('');
  return `<tr><td style="padding:0 0 18px">
    <p style="margin:0 0 8px;font:600 13px ${BODY};color:#b9a3b2">${esc(label)}</p>${items}
  </td></tr>`;
}

/** Label / value lines (admin emails: who it's from, etc.). */
export function rows(pairs: [string, string][]) {
  const r = pairs.map(([k, v]) => `<tr>
    <td style="padding:6px 0;font:400 13px ${BODY};color:#b9a3b2;width:110px;vertical-align:top">${esc(k)}</td>
    <td style="padding:6px 0;font:500 14px ${BODY};color:#ffffff">${esc(v)}</td></tr>`).join('');
  return `<tr><td style="padding:0 0 18px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">${r}</table></td></tr>`;
}

function stub(t: EmailTicket) {
  const meta = [['Category', cap(t.category)], ['Priority', cap(t.priority)], ['Opened', shortDate(t.createdAt)]]
    .filter(([, v]) => v)
    .map(([k, v]) => `<td style="padding:0 12px 0 0;vertical-align:top">
      <p style="margin:0;font:600 11px ${BODY};letter-spacing:.08em;text-transform:uppercase;color:#5c2a12">${k}</p>
      <p style="margin:2px 0 0;font:700 15px ${BODY};color:#1a0c08">${esc(v)}</p></td>`).join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;background:${ORANGE};border-radius:20px">
    <tr>
      <td class="tb-stub-main" style="padding:26px 24px 26px 30px;vertical-align:middle">
        <p style="margin:0;font:700 12px ${BODY};letter-spacing:.14em;text-transform:uppercase;color:#1a0c08">Your support ticket</p>
        <p class="tb-id" style="margin:12px 0 0;white-space:nowrap;font:700 36px/1 ${DISPLAY};letter-spacing:.02em;color:#1a0c08">${esc(t.id)}</p>
        ${t.subject ? `<p style="margin:8px 0 0;font:600 14px ${BODY};color:#3d1a0a">${esc(t.subject)}</p>` : ''}
        ${meta ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:14px"><tr>${meta}</tr></table>` : ''}
      </td>
      <td class="tb-stub-side" width="118" style="width:118px;border-left:3px dashed #c45a24;text-align:center;vertical-align:middle;padding:18px 10px">
        <img src="${SITE}/assets/logos/tb.png" width="60" height="60" alt="TB" style="display:block;margin:0 auto 8px;width:60px;height:60px;border:0">
        <p style="margin:0;font:700 11px ${BODY};letter-spacing:.1em;text-transform:uppercase;color:#1a0c08">Admit one</p>
      </td>
    </tr>
  </table>`;
}

function steps(stage: 1 | 2 | 3) {
  const items: [string, string][] = [
    ['1 · Received', stage === 1 ? 'Just now' : 'Done'],
    ['2 · We reply', stage === 2 ? 'New reply' : stage > 2 ? 'Done' : "You'll get an email"],
    ['3 · Sorted', stage === 3 ? 'Resolved' : 'Ticket resolved'],
  ];
  const cells = items.map(([label, sub], i) => {
    const n = i + 1;
    const now = n === stage, done = n < stage;
    const bg = now ? '#3a2030' : '#1b1019';
    const border = now ? ORANGE : '#3a2433';
    const colour = now || done ? ORANGE : '#e6d6df';
    const subColour = now ? '#e6d6df' : '#a48d9c';
    return `<td width="33%" style="padding:${i ? '0 0 0 5px' : '0 5px 0 0'};vertical-align:top">
      <div style="background:${bg};border:1px solid ${border};border-radius:12px;padding:12px 14px">
        <p style="margin:0;font:700 12px ${BODY};color:${colour}">${done ? '✓ ' : ''}${label}</p>
        <p style="margin:4px 0 0;font:400 12px ${BODY};color:${subColour}">${sub}</p>
      </div></td>`;
  }).join('');
  return `<tr><td style="padding:0 0 20px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${cells}</tr></table></td></tr>`;
}

function buttons(list: Button[], note?: string) {
  if (!list.length) return '';
  const b = list.map((x) => x.secondary
    ? `<a href="${esc(x.href)}" style="display:inline-block;margin:0 10px 10px 0;padding:13px 24px;border:1px solid #5a3a4f;border-radius:12px;font:700 15px ${BODY};color:#f4eaf0;text-decoration:none">${esc(x.label)}</a>`
    : `<a href="${esc(x.href)}" style="display:inline-block;margin:0 10px 10px 0;padding:14px 26px;background:${ORANGE};border-radius:12px;font:700 15px ${BODY};color:#1a0c08;text-decoration:none">${esc(x.label)}</a>`).join('');
  return `<tr><td style="padding:4px 0 0">${b}${note ? `<p style="margin:2px 0 0;font:400 13px ${BODY};color:#b9a3b2">${esc(note)}</p>` : ''}</td></tr>`;
}

export function ticketEmail(o: TicketEmailOptions): string {
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark">
<link href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@700&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>
@media (max-width:620px){
  .tb-pad{padding-left:16px!important;padding-right:16px!important}
  .tb-card{padding:22px!important}
  .tb-id{font-size:23px!important}
  .tb-stub-main{padding:22px 16px 22px 20px!important}
  .tb-stub-side{width:84px!important}
  .tb-h1{font-size:32px!important}
}
</style>
</head>
<body style="margin:0;padding:0;background:#140b12">
<span style="display:none!important;visibility:hidden;opacity:0;height:0;width:0;overflow:hidden;mso-hide:all">${esc(o.preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#140b12">
<tr><td align="center" style="padding:0">
  <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px">
    <tr><td><img src="${SITE}/assets/email/header.jpg" width="600" alt="TrueBeast Support" style="display:block;width:100%;max-width:600px;height:auto;border:0"></td></tr>
    <tr><td class="tb-pad" style="padding:0 20px">${stub(o.ticket)}</td></tr>
    <tr><td class="tb-pad" style="padding:22px 20px 0">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;background:#241520;border:1px solid #3a2433;border-radius:20px">
        <tr><td class="tb-card" style="padding:30px">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
            <tr><td style="padding:0 0 ${o.intro ? '12px' : '20px'}"><h1 class="tb-h1" style="margin:0;font:700 40px/1.05 ${DISPLAY};text-transform:uppercase;color:#ffffff">${esc(o.heading)}</h1></td></tr>
            ${o.intro ? `<tr><td style="padding:0 0 20px;font:400 15px/1.6 ${BODY};color:#e6d6df">${esc(o.intro)}</td></tr>` : ''}
            ${o.stage ? steps(o.stage) : ''}
            ${(o.blocks ?? []).join('')}
            ${buttons(o.buttons ?? [], o.buttonNote)}
          </table>
        </td></tr>
      </table>
    </td></tr>
    <tr><td class="tb-pad" align="center" style="padding:24px 20px 36px">
      <p style="margin:0 0 8px;font:400 13px ${BODY};color:#e6d6df">
        <a href="${SITE}" style="color:#e6d6df;text-decoration:none">truebeast.io</a> &nbsp;·&nbsp;
        <a href="${SITE_CONFIG.social?.discord ?? 'https://discord.gg/Nk8vekY'}" style="color:#e6d6df;text-decoration:none">Discord</a> &nbsp;·&nbsp;
        <a href="${SITE_CONFIG.social?.youtube ?? 'https://youtube.com/@TrueBeast'}" style="color:#e6d6df;text-decoration:none">YouTube</a>
      </p>
      <p style="margin:0;font:400 12px/1.6 ${BODY};color:#a48d9c">${esc(o.footerNote ?? "You're getting this because you opened a support ticket at truebeast.io. Keep this email: your ticket ID is the key to your ticket.")}</p>
    </td></tr>
  </table>
</td></tr>
</table>
</body></html>`;
}

/** Link to a ticket's page. */
export const ticketUrl = (id: string) => `${SITE}/ticket?id=${encodeURIComponent(id)}`;
export const adminTicketsUrl = `${SITE}/admin#tickets`;
