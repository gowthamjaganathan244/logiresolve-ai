/**
 * Demo stand-ins for Amazon Lex V2 intent recognition and Amazon Comprehend sentiment.
 * Both are deterministic keyword rules, clearly labelled as simulated in the UI.
 */
import type { CaseType, SentimentLabel } from './types';

export const INTENTS: [string, RegExp][] = [
  ['RequestRefund', /refund|money back|compensat|reimburs/i],
  ['SpeakToAgent', /\bperson\b|human|agent|someone|call me|speak|talk to|real person/i],
  ['ReportDamage', /damag|broken|crush|smash|dent|torn/i],
  ['MissingParcel', /missing|not (been )?received|isn.t here|never (arrived|came|got)|stolen|lost|says delivered|don.t have it/i],
  ['ScheduleRedelivery', /redeliver|resched|another day|missed (the )?delivery|not home|card left|saturday/i],
  ['UpdateAddress', /address|unit\b|apartment|wrong street|postcode|move it to/i],
  ['WhereIsMyParcel', /where|status|moved|moving|late|delay|eta|on time|when|latest|update|track|stuck|hasn.t/i],
];
export const INTENT_WORKFLOW: Partial<Record<string, CaseType>> = {
  MissingParcel: 'MISSING',
  ReportDamage: 'DAMAGED',
  ScheduleRedelivery: 'REDELIVERY',
  UpdateAddress: 'ADDRESS',
};
/** Mapping from demo intent names to the production Lex V2 intent names in the AWS requirements report. */
export const LEX_INTENT_NAMES: Record<string, string> = {
  WhereIsMyParcel: 'TrackShipment / DelayedShipment',
  MissingParcel: 'MissingShipment',
  ReportDamage: 'DamagedShipment',
  ScheduleRedelivery: 'RequestRedelivery',
  UpdateAddress: 'AddressIssue',
  SpeakToAgent: 'SpeakToAgent',
  RequestRefund: 'SpeakToAgent (refund, routed to claims)',
};

export function classifyIntent(text: string) {
  const t = text || '';
  const hit = INTENTS.find(([, re]) => re.test(t));
  const tn = t.toUpperCase().match(/AU\d{6}/);
  const conf = hit ? Math.min(0.98, 0.8 + (t.length % 17) / 100) : 0.41;
  return {
    name: hit ? hit[0] : 'FallbackIntent',
    confidence: +conf.toFixed(2),
    slots: tn ? { TrackingNumber: tn[0] } : ({} as Record<string, string>),
  };
}

const NEG =
  /\b(not|never|no one|nobody|angry|frustrat\w*|ridiculous|unacceptable|worst|still|again|waited|useless|broken|damaged|missing|third time|terrible|annoy\w*|late|stuck|lost)\b/gi;
const POS = /\b(thanks|thank you|great|perfect|appreciate|good|helpful|awesome|cheers|lovely)\b/gi;
export function scoreSentiment(text: string): { score: number; label: SentimentLabel } {
  const n = (text.match(NEG) || []).length;
  const p = (text.match(POS) || []).length;
  const score = Math.max(-1, Math.min(1, (p - n) * 0.34));
  return { score: +score.toFixed(2), label: n && p ? 'MIXED' : score <= -0.3 ? 'NEGATIVE' : score >= 0.3 ? 'POSITIVE' : 'NEUTRAL' };
}
export const sentimentLabel = (score: number) =>
  (score <= -0.3 ? 'negative' : score >= 0.3 ? 'positive' : 'neutral') as 'negative' | 'neutral' | 'positive';
export const overallSentiment = (score: number): SentimentLabel => (score <= -0.3 ? 'NEGATIVE' : score >= 0.3 ? 'POSITIVE' : 'NEUTRAL');
export const humanIntent = (n: string) =>
  n.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^(\w)(.*)$/, (_, a: string, b: string) => a + b.toLowerCase());
