import type { DemoUser } from '@/lib/domain/roles';
import type { Role } from '@/lib/domain/types';

/** What the browser may know about the session: display data only, never tokens. */
export interface PublicSession {
  authenticated: boolean;
  role: Role;
  user: DemoUser;
  kind: 'demo' | 'cognito' | 'anonymous';
  /** Live customers: whether the account is linked to a customer record (custom:customer_id). */
  hasCustomerId: boolean;
  /** Live mode: from the verified ID token, for the profile menu. */
  email?: string;
  groups: string[];
  /** Live mode: roles this user's Cognito groups allow switching to. */
  allowedRoles: Role[];
}
