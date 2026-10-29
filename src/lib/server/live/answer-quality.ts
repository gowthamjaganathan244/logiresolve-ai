/**
 * Shapes the AgentCore agent's prose for a chat panel and checks it against verified records.
 *
 * - tidyAnswer: removes email framing the model tends to add (subject lines, "Dear customer",
 *   "I hope this finds you well", sign-offs, "[Your Name]" placeholders, source/policy citation
 *   lines, markdown markers) and trims very long answers at a sentence boundary.
 * - unverifiedDate / unknownCase: flag answers that name a calendar date or a case ID that the
 *   verified shipment and case records don't contain, so invented dates or cases are never shown.
 * Neither changes meaning: they only remove text or decide whether the text is shown at all.
 */
import type { ShipmentView, VerifiedCase } from '@/lib/domain/types';

const MAX_CHARS = 700;
const SALUTATION = /^\s*(dear|hi|hello|hey|greetings|good (morning|afternoon|evening))\b[^.!?\n]{0,60}[,!.:]?\s*$/i;
const SIGN_OFF =
  /^\s*(best|kind|warm(est)?|many|with)?\s*(regards|wishes|thanks|thank you|sincerely|cheers|yours( (truly|sincerely|faithfully))?)\b[^\n]{0,40}$/i;
const PLACEHOLDER = /\[(your|customer|agent|company|recipient)?\s*(name|signature|title|contact[^\]]*)\]/i;
const TEAM_LINE = /^\s*(the\s+)?logiresolve\b[^\n]{0,40}\b(team|support|assistant|service|care)\s*$/i;
const CITATION_LINE = /^\s*(\*\*)?\s*(sources?|references?|citations?|policy references?|relevant polic(y|ies))\s*(\*\*)?\s*:/i;
const OPENERS = [
  /^thank you (so much )?for (reaching out|contacting( us)?|your (message|question|patience|inquiry|enquiry|query))[^.!\n]*[.!]\s*/i,
  /^thanks for (reaching out|contacting( us)?|your (message|question|patience))[^.!\n]*[.!]\s*/i,
  /^i (hope|trust) (this|that) (message|email|note) finds you well[.!]?\s*/i,
  /^i('m| am) (happy|glad) to help( you)?( with (that|this|your (question|query|request)))?[.!]\s*/i,
  /^i hope (you('re| are)|this finds you) (doing )?well[^.!\n]*[.!]\s*/i,
  /^i (completely |fully )?understand (your|how|that)[^.!\n]*[.!]\s*/i,
  /^(certainly|absolutely|of course|sure)[,!.]\s*/i,
];
const CLOSERS = [
  /\s*if you have any (other|further|more) (questions|concerns)[^.!\n]*[.!]\s*$/i,
  /\s*(please )?(do not|don't|don’t) hesitate to [^.!\n]*[.!]\s*$/i,
  /\s*feel free to [^.!\n]*[.!]\s*$/i,
  /\s*(we|i) apologi[sz]e for (any|the) inconvenience[^.!\n]*[.!]\s*$/i,
  /\s*thank you for (your )?(patience|understanding)[^.!\n]*[.!]\s*$/i,
  /\s*have a (great|good|nice|wonderful) day[^.!\n]*[.!]?\s*$/i,
];

const STATUS_CODE = /\b[A-Z]{2,}(?:_[A-Z]{2,})+\b/g;
// "Under SOP-001, …", "As per our delivery policy, …": keep the point, drop the citation.
const CITING_PREFIX =
  /(^|[.!?]\s+|\n)(?:under|per|as per|according to|in line with|based on|in accordance with)\s+(?:our |the )?[^,.\n]{0,40}?\b(?:SOP|policy|policies|procedures?|guidelines?)\b[^,.\n]{0,24},\s*([a-z])/gi;
const CITING_PARENS = /\s*\((?:[^()]*\b(?:SOP|EXC-\d|POL-\w|section \d|policy (?:id|ref|reference|document))\b[^()]*)\)/gi;
const SOP_TOKEN = /\s*\b(?:SOP|EXC|POL)-[\w.]+\b/g;
// Evidence is a missing scan, never the parcel's physical position.
const MOVEMENT: [RegExp, string][] = [
  [/\b(has|have|had)n['’]t (been )?moved\b/gi, '$1n’t had a tracking update'],
  [/\b(has|have|had) not (been )?moved\b/gi, '$1 not had a tracking update'],
  [/\bis(n['’]t| not) moving\b/gi, 'is$1 showing new scans'],
  [/\bno (physical )?movement\b/gi, 'no tracking update'],
  [/\b(stuck|stationary|sitting) (at|in) /gi, 'last scanned at '],
];
// "You can check your case status…" after the backend already checked it.
const CHECK_CASE =
  /[^.!?\n]*\b(check|view|look up|track|monitor|keep an eye on|follow up on)\b[^.!?\n]{0,40}\b(case|investigation)( status)?\b[^.!?\n]*[.!?]\s*/gi;

export interface TidyOptions {
  /** The backend looked up the cases for this answer: drop advice to go and check them. */
  caseVerified?: boolean;
}

export function tidyAnswer(text: string, opts: TidyOptions = {}): string {
  let lines = text
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\[\d+\]/g, '')
    .split('\n')
    .filter((l) => !/^\s*subject\s*:/i.test(l));
  // Leading salutation (first non-empty line only).
  const first = lines.findIndex((l) => l.trim());
  if (first >= 0 && SALUTATION.test(lines[first]!)) lines.splice(first, 1);
  // Everything from a sign-off line onwards, once past the first line.
  const sign = lines.findIndex((l, i) => i > first && SIGN_OFF.test(l));
  if (sign > 0) lines = lines.slice(0, sign);
  lines = lines.filter((l) => !PLACEHOLDER.test(l) && !TEAM_LINE.test(l) && !CITATION_LINE.test(l));
  let t = lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  for (let changed = true; changed;) {
    changed = false;
    for (const re of [...OPENERS, ...CLOSERS]) {
      const next = t.replace(re, '').trim();
      if (next !== t && next) {
        t = next;
        changed = true;
      }
    }
  }
  t = t
    .replace(CITING_PREFIX, (_m, lead: string, c: string) => `${lead}${c.toUpperCase()}`)
    .replace(CITING_PARENS, '')
    .replace(SOP_TOKEN, '')
    .replace(STATUS_CODE, (code) => code.replace(/_/g, ' ').toLowerCase());
  for (const [re, to] of MOVEMENT) t = t.replace(re, to);
  if (opts.caseVerified) {
    const without = t.replace(CHECK_CASE, '').trim();
    if (without) t = without;
  }
  t = t
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/ ([.,!?])/g, '$1')
    .trim();
  if (t.length > MAX_CHARS) {
    const cut = t.slice(0, MAX_CHARS);
    const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('.\n'), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
    t = end > MAX_CHARS / 3 ? cut.slice(0, end + 1) : cut.replace(/\s+\S*$/, '') + '…';
  }
  return t;
}

/* ---------- checks against verified records ---------- */

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const M =
  '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const DAY_MONTH = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${M}\\b`, 'gi');
const MONTH_DAY = new RegExp(`\\b${M}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`, 'gi');
const ISO = /\b(\d{4})-(\d{2})-(\d{2})/g;
const SLASH = /\b(\d{1,2})\/(\d{1,2})(?:\/\d{2,4})?\b/g;

const monthIndex = (m: string) => MONTHS.indexOf(m.slice(0, 3).toLowerCase()) + 1;
const key = (month: number, day: number) => `${month}-${day}`;
const sydneyParts = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const p = new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Sydney', day: 'numeric', month: 'numeric' }).formatToParts(d);
  const n = (t: string) => Number(p.find((x) => x.type === t)?.value);
  return key(n('month'), n('day'));
};

/** Calendar dates (month-day) mentioned in the text. */
export function mentionedDates(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(DAY_MONTH)) out.add(key(monthIndex(m[2]!), Number(m[1])));
  for (const m of text.matchAll(MONTH_DAY)) out.add(key(monthIndex(m[1]!), Number(m[2])));
  for (const m of text.matchAll(ISO)) out.add(key(Number(m[2]), Number(m[3])));
  // Australian day/month order.
  for (const m of text.matchAll(SLASH)) if (Number(m[2]) <= 12) out.add(key(Number(m[2]), Number(m[1])));
  return [...out];
}

/** True when the text names a date that isn't one of the verified shipment or case dates. */
export function unverifiedDate(text: string, shipment: ShipmentView | null, cases: VerifiedCase[], nowMs: number): boolean {
  const mentioned = mentionedDates(text);
  if (!mentioned.length) return false;
  const known = new Set(
    [
      shipment?.expectedDelivery,
      shipment?.revisedDelivery,
      shipment?.lastScanAt,
      ...cases.map((c) => c.updatedAt),
      new Date(nowMs).toISOString(),
    ]
      .filter((v): v is string => !!v)
      .map(sydneyParts)
      .filter((v): v is string => !!v),
  );
  return mentioned.some((d) => !known.has(d));
}

/** True when the text names a LogiResolve case ID that the backend didn't return for this shipment. */
export function unknownCase(text: string, cases: VerifiedCase[]): boolean {
  const ids = new Set(cases.map((c) => c.caseId.toLowerCase()));
  return [...text.matchAll(/\bLR-[A-Za-z0-9]{6,40}\b/g)].some((m) => !ids.has(m[0].toLowerCase()));
}

/* ---------- claimed actions and outcomes ---------- */

const CLAIMED_ACTION =
  /\b(I|we)(['’]ve| have| just)? (escalated|requested|booked|arranged|scheduled|rescheduled|processed|issued|refunded|submitted|opened|created|cancelled|canceled|updated|changed|lodged|raised)\b|\b(has|have) been (escalated|rescheduled|refunded|processed|approved|booked|arranged|cancelled|canceled|redelivered|lodged)\b|\b(refund|compensation|claim) (has been|was|is) (approved|issued|processed)\b/i;
const CLAIMED_OUTCOME = /\b(case|investigation)\b[^.!?\n]{0,50}\b(is|has been|was)\s+(now\s+)?(resolved|closed|completed|approved)\b/i;

/**
 * True when the text says an action was taken or a case reached an outcome that the verified case
 * records don't show (e.g. "I've escalated your case" with no escalation status on record). The
 * assistant can't take actions itself: only the customer's confirmed requests do.
 */
export function unverifiedAction(text: string, cases: VerifiedCase[]): boolean {
  const statuses = cases.map((c) => c.status.toUpperCase());
  const m = text.match(CLAIMED_ACTION);
  if (m) {
    const verb = m[0].toLowerCase();
    const backed =
      (/escalat/.test(verb) && statuses.some((s) => s.includes('ESCALAT'))) ||
      (/(redeliver|reschedul|book|arrang|schedul)/.test(verb) && statuses.some((s) => s.includes('REDELIVER'))) ||
      (/(open|creat|lodg|rais|submit)/.test(verb) && cases.length > 0);
    if (!backed) return true;
  }
  return CLAIMED_OUTCOME.test(text) && !statuses.some((s) => /RESOLVED|CLOSED|COMPLETED/.test(s));
}
