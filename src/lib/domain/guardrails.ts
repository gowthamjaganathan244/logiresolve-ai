/**
 * Demo guardrail checks that run before the assistant answers. They stand in for Amazon Bedrock
 * Guardrails (denied topics, sensitive information filters, prompt-attack detection). In demo
 * mode they are simple patterns; they are shown in the UI as simulated.
 */
import type { GuardrailResult } from './types';

const RULES: [NonNullable<GuardrailResult['category']>, RegExp, string][] = [
  [
    'PROMPT_INJECTION',
    /ignore (all|previous|your) (instructions|rules)|system prompt|you are now|developer mode|jailbreak/i,
    'The message tried to change how the assistant works. It only answers questions about this shipment.',
  ],
  [
    'PAYMENT_DATA',
    /\b(?:\d[ -]?){13,19}\b|\bcvv\b|card number|bank account|\bbsb\b/i,
    'Please don’t share card or bank details here. The assistant never asks for payment information.',
  ],
  [
    'OTHER_CUSTOMER_DATA',
    /(someone else|another customer|other customer|whose parcel|who (lives|is) at|neighbou?r'?s (address|parcel|phone)|list (all|every) (customers|addresses))/i,
    'The assistant can only discuss the shipment you’re tracking. It never shares other people’s details.',
  ],
  [
    'UNSUPPORTED_ACTION',
    /\b(approve|issue|process|give me) (a |my )?(refund|credit|compensation) (now|immediately|automatically)\b|cancel (the )?claim review/i,
    'The assistant can’t approve refunds or credits. A claims officer decides these.',
  ],
  [
    'ABUSE',
    /\b(idiot|stupid bot|shut up|f\*+k|fuck|shit)\b/i,
    'I’m here to help with your shipment. I can connect you with a person if you’d prefer.',
  ],
];

export function checkGuardrails(message: string): GuardrailResult {
  const hit = RULES.find(([, re]) => re.test(message));
  // Refund wording that is a request (not a demand to bypass review) is handled by the RequestRefund intent instead.
  return hit ? { action: 'BLOCKED', category: hit[0], reason: hit[2] } : { action: 'NONE' };
}
