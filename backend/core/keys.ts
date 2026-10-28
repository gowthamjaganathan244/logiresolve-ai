/**
 * Single-table key design for `logiresolve-{env}-core` (see docs/BACKEND_BLUEPRINT.md §3.4).
 * Every key the backend writes is built here so the layout can't drift between handlers, the seed
 * script and tests.
 */
export const key = {
  shipment: (id: string) => ({ PK: `SHIP#${id}`, SK: 'META' }),
  event: (id: string, at: string, n: number) => ({ PK: `SHIP#${id}`, SK: `EVT#${at}#${String(n).padStart(3, '0')}` }),
  depotFeed: (depot: string) => ({ PK: `DEPOT#${depot}`, SK: 'FEED' }),
  customer: (id: string) => ({ PK: `CUST#${id}`, SK: 'PROFILE' }),
  caseMeta: (caseId: string) => ({ PK: `CASE#${caseId}`, SK: 'META' }),
  audit: (caseId: string, at: string, n: number) => ({ PK: `CASE#${caseId}`, SK: `AUDIT#${at}#${String(n).padStart(3, '0')}` }),
  /** One active case per shipment and type; enforced with attribute_not_exists in the create transaction. */
  openCaseLock: (shipmentId: string, type: string) => ({ PK: `OPENCASE#${shipmentId}#${type}`, SK: 'LOCK' }),
  caseCounter: () => ({ PK: 'COUNTER#CASE', SK: 'META' }),
  idempotency: (principal: string, endpoint: string, idemKey: string) => ({ PK: `IDEM#${principal}#${endpoint}#${idemKey}`, SK: 'META' }),
  verifyFailures: (principal: string, shipmentId: string) => ({ PK: `VERIFY#${principal}#${shipmentId}`, SK: 'META' }),
  /** Links a Cognito `sub` to a customer or staff record (ownership and display name). */
  identity: (sub: string) => ({ PK: `IDENTITY#${sub}`, SK: 'LINK' }),
  health: () => ({ PK: 'HEALTH', SK: 'META' }),
};

export const gsi = {
  /** GSI1: shipment → cases */
  shipmentCases: (shipmentId: string, openedAt: string, caseId: string) => ({
    GSI1PK: `SHIP#${shipmentId}`,
    GSI1SK: `CASE#${openedAt}#${caseId}`,
  }),
  /** GSI2 (sparse): active shipments by depot, oldest scan first */
  activeByDepot: (depot: string, lastScanAt: string) => ({ GSI2PK: `DEPOT#${depot}#ACTIVE`, GSI2SK: lastScanAt }),
  /** GSI3: case queue by status bucket, then priority, then last update */
  caseQueue: (active: boolean, priority: string, updatedAt: string) => ({
    GSI3PK: `CASES#${active ? 'ACTIVE' : 'RESOLVED'}`,
    GSI3SK: `${priority}#${updatedAt}`,
  }),
  /** GSI4 (sparse): cases by assignee */
  assignee: (staffId: string, status: string, updatedAt: string) => ({ GSI4PK: `ASSIGNEE#${staffId}`, GSI4SK: `${status}#${updatedAt}` }),
  /** GSI5: a customer's shipments */
  customerShipments: (customerId: string, shipmentId: string) => ({ GSI5PK: `CUST#${customerId}`, GSI5SK: `SHIP#${shipmentId}` }),
};

export const INDEX_NAMES = ['GSI1', 'GSI2', 'GSI3', 'GSI4', 'GSI5'] as const;
