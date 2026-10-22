import { POLICIES, type PolicyDoc, type PolicyId } from '@/data/demo/policies';
import type { PolicyRef, RetrievedPassage } from './types';

export { POLICIES, type PolicyId };

export const policyDoc = (id: string): PolicyDoc => (POLICIES as Record<string, PolicyDoc>)[id] ?? POLICIES['EXC-1.0'];

export const policy = (id: PolicyId): PolicyRef => {
  const p = POLICIES[id];
  return { id, title: p.title, outcome: p.outcome, sourceLabel: `${p.source} · ${id}` };
};

/**
 * Simulated Knowledge Base retrieval: returns the policy the workflow selected plus the best
 * keyword match from the rest of the library. Scores are deterministic and labelled as demo values.
 */
export function retrievePassages(primary: PolicyId, query: string): RetrievedPassage[] {
  const q = query.toLowerCase();
  const toPassage = (id: PolicyId, score: number): RetrievedPassage => ({
    policyId: id,
    source: POLICIES[id].source,
    excerpt: POLICIES[id].excerpt,
    score: Math.round(score * 100) / 100,
  });
  const scored = (Object.keys(POLICIES) as PolicyId[])
    .filter((id) => id !== primary)
    .map((id) => [id, POLICIES[id].keywords.filter((k) => q.includes(k)).length] as const)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1]);
  const out = [toPassage(primary, 0.92)];
  const second = scored[0];
  if (second) out.push(toPassage(second[0], 0.6 + Math.min(0.25, second[1] * 0.08)));
  return out;
}
