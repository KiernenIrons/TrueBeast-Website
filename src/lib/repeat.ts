// Repeating scheduled announcements. The same nextRun() lives in
// discord-bot/announce-scheduler.js (keep the two in step).

export interface RepeatRule {
  freq: 'daily' | 'weekly' | 'monthly';
  /** weekly: 0 = Sunday … 6 = Saturday */
  days?: number[];
  /** weekly: 1 = every week, 2 = every other week */
  every?: 1 | 2;
  /** "HH:MM" wall-clock time in tz */
  time: string;
  /** IANA time zone, e.g. Europe/Dublin */
  tz: string;
  /** ISO of the first send: anchors every-other-week and the day of the month */
  anchor: string;
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function parts(ms: number, tz: string) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', weekday: 'short' });
  const o: Record<string, string> = {};
  for (const p of f.formatToParts(new Date(ms))) o[p.type] = p.value;
  return { y: +o.year, m: +o.month, d: +o.day, h: +o.hour % 24, mi: +o.minute, wd: DAY_NAMES.indexOf(o.weekday) };
}
/** Wall-clock time in tz → UTC ms. */
function zoned(y: number, m: number, d: number, h: number, mi: number, tz: string) {
  const want = Date.UTC(y, m - 1, d, h, mi);
  let guess = want;
  for (let i = 0; i < 3; i++) {
    const p = parts(guess, tz);
    guess += want - Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi);
  }
  // A time skipped by the clocks going forward lands an hour early: send it just after the change instead.
  const p = parts(guess, tz);
  if (Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi) < want) guess += 3600000;
  return guess;
}
const dayNum = (y: number, m: number, d: number) => Math.floor(Date.UTC(y, m - 1, d) / 86400000);

/** The first send strictly after `afterMs`, or null. */
export function nextRun(rule: RepeatRule, afterMs: number): number | null {
  const [hh, mm] = rule.time.split(':').map(Number);
  const a = parts(new Date(rule.anchor).getTime(), rule.tz);
  const anchorDay = dayNum(a.y, a.m, a.d);
  const anchorMonday = anchorDay - ((a.wd + 6) % 7);
  const start = parts(afterMs, rule.tz);
  let day = dayNum(start.y, start.m, start.d);
  for (let i = 0; i < 800; i++, day++) {
    const dt = new Date(day * 86400000);
    const y = dt.getUTCFullYear(), m = dt.getUTCMonth() + 1, d = dt.getUTCDate(), wd = dt.getUTCDay();
    let ok = false;
    if (rule.freq === 'daily') ok = true;
    else if (rule.freq === 'weekly') {
      const week = Math.floor((day - anchorMonday) / 7);
      ok = (rule.days ?? []).includes(wd) && ((rule.every ?? 1) === 1 || ((week % 2) + 2) % 2 === 0);
    } else {
      const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
      ok = d === Math.min(a.d, last);
    }
    if (!ok) continue;
    const at = zoned(y, m, d, hh, mm, rule.tz);
    if (at > afterMs) return at;
  }
  return null;
}

export function describeRepeat(rule: RepeatRule) {
  const t = rule.time;
  if (rule.freq === 'daily') return `every day at ${t}`;
  if (rule.freq === 'monthly') return `every month on the ${ordinal(parts(new Date(rule.anchor).getTime(), rule.tz).d)} at ${t}`;
  const days = [...(rule.days ?? [])].sort((x, y) => ((x + 6) % 7) - ((y + 6) % 7)).map((d) => DAY_NAMES[d]);
  const list = days.length > 1 ? `${days.slice(0, -1).join(', ')} & ${days[days.length - 1]}` : days[0] ?? '?';
  return `${rule.every === 2 ? 'every other' : 'every'} ${list} at ${t}`;
}
function ordinal(n: number) {
  const s = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th';
  return `${n}${s}`;
}
