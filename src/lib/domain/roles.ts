import type { Role } from './types';

export type Permission =
  | 'ops.view'
  | 'ops.summary'
  | 'contacts.handle'
  | 'cases.view'
  | 'cases.note'
  | 'cases.assign'
  | 'cases.assignAny'
  | 'cases.escalate'
  | 'cases.resolve'
  | 'cases.reopen'
  | 'actions.approve'
  | 'actions.approve.high'
  | 'monitor.view'
  | 'monitor.openCase'
  | 'analytics.view'
  | 'admin.view'
  | 'demo.manage';

export interface DemoUser {
  id: string;
  name: string;
  title: string;
  initials: string;
}

export const ROLES: Record<Role, { label: string; user: DemoUser }> = {
  customer: { label: 'Customer', user: { id: 'CUST-104', name: 'Priya Raman', title: 'Customer', initials: 'PR' } },
  agent: { label: 'Support Agent', user: { id: 'AG-01', name: 'Jordan Lee', title: 'Support Agent · Parcel Support', initials: 'JL' } },
  lead: { label: 'Operations Lead', user: { id: 'LD-01', name: 'Hannah Park', title: 'Operations Lead · Sydney', initials: 'HP' } },
  admin: { label: 'Administrator', user: { id: 'AD-01', name: 'Sam Okafor', title: 'Platform Admin', initials: 'SO' } },
};
export const ROLE_KEYS = Object.keys(ROLES) as Role[];
export const isRole = (v: unknown): v is Role => typeof v === 'string' && v in ROLES;

const AGENT: Permission[] = [
  'ops.view',
  'contacts.handle',
  'cases.view',
  'cases.note',
  'cases.assign',
  'cases.escalate',
  'cases.resolve',
  'actions.approve',
  'monitor.view',
];
const LEAD: Permission[] = [
  ...AGENT,
  'ops.summary',
  'cases.assignAny',
  'cases.reopen',
  'actions.approve.high',
  'monitor.openCase',
  'analytics.view',
];
export const PERMS: Record<Role, Permission[]> = { customer: [], agent: AGENT, lead: LEAD, admin: [...LEAD, 'admin.view', 'demo.manage'] };

export const PERM_LABEL: Record<Permission, string> = {
  'ops.view': 'open the operations console',
  'ops.summary': 'view the operations summary',
  'contacts.handle': 'handle Amazon Connect contacts',
  'cases.view': 'view cases',
  'cases.note': 'update cases',
  'cases.assign': 'assign cases',
  'cases.assignAny': 'assign cases to other people',
  'cases.escalate': 'escalate cases',
  'cases.resolve': 'resolve cases',
  'cases.reopen': 'reopen resolved cases',
  'actions.approve': 'approve actions',
  'actions.approve.high': 'approve high-risk actions',
  'monitor.view': 'view shipment monitoring',
  'monitor.openCase': 'open cases from monitoring alerts',
  'analytics.view': 'view analytics',
  'admin.view': 'open admin settings',
  'demo.manage': 'manage demo scenarios',
};

export const hasPerm = (role: Role, perm?: Permission | null): boolean => !perm || PERMS[role].includes(perm);
export const isStaff = (role: Role) => role !== 'customer';

/** Route-level permissions. The server checks these before rendering a page. */
export const ROUTE_PERMS: [RegExp, Permission][] = [
  [/^\/ops\/agent$/, 'contacts.handle'],
  [/^\/ops\/monitor$/, 'monitor.view'],
  [/^\/ops\/cases(\/[^/]+)?$/, 'cases.view'],
  [/^\/ops\/analytics$/, 'analytics.view'],
  [/^\/ops\/admin$/, 'admin.view'],
  [/^\/ops$/, 'ops.view'],
];
export const permForPath = (path: string): Permission | null => ROUTE_PERMS.find(([re]) => re.test(path))?.[1] ?? null;
