/** Endpoint implementations grouped by Lambda function. Pure wiring of core modules; no AWS SDK here. */
import { createInvestigation } from './investigations';
import type { Impls } from './http';
import { audienceFor, caseRef, loadShipment, shipmentView } from './shipments';

export const shipmentsImpls: Impls = {
  async getShipment({ shipmentId }, { caller, deps }) {
    const s = await loadShipment(deps.repo, shipmentId);
    const audience = audienceFor(caller, s);
    const [cases, feed, customer] = await Promise.all([
      deps.repo.listCasesForShipment(s.shipmentId),
      deps.repo.getDepotFeed(s.depot),
      audience === 'staff' ? deps.repo.getCustomer(s.customerId) : Promise.resolve(null),
    ]);
    return shipmentView(s, cases, feed, audience, deps.now(), customer ?? undefined);
  },
  async getTrackingEvents({ shipmentId }, { deps }) {
    const s = await loadShipment(deps.repo, shipmentId);
    return deps.repo.listEvents(s.shipmentId);
  },
  async getCasesForShipment({ shipmentId }, { deps }) {
    const s = await loadShipment(deps.repo, shipmentId);
    return (await deps.repo.listCasesForShipment(s.shipmentId)).map(caseRef);
  },
};

export const casesImpls: Impls = { createInvestigation };

/** The health endpoint isn't in the client registry (it is infrastructure, not a screen API). */
export async function health(deps: Pick<import('./http').Deps, 'repo'>) {
  const t0 = Date.now();
  let result: 'ok' | 'error' = 'ok';
  try {
    await deps.repo.ping();
  } catch {
    result = 'error';
  }
  return {
    status: result === 'ok' ? 'ok' : 'degraded',
    mode: deps.repo.store === 'dynamodb' ? 'live' : 'local',
    region: process.env.AWS_REGION ?? 'local',
    checks: { [deps.repo.store]: result },
    latencyMs: Date.now() - t0,
    time: new Date().toISOString(),
  };
}
