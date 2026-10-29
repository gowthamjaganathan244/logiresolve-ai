'use client';
import { Icon } from '@/components/ui/Icon';
import { Pill } from '@/components/ui/Pill';
import { useApiQuery } from '@/hooks/useApi';
import { PERM_LABEL, PERMS, ROLES, ROLE_KEYS, type Permission } from '@/lib/domain/roles';
import { ROLE_GROUP } from '@/lib/aws/identity';
import { fmt } from '@/lib/utilities/time';
import { useSession } from '@/providers/SessionProvider';

export interface LiveAdminProps {
  region: string;
  userPoolId: string;
  apiHost: string;
  /** [app endpoint, deployed AWS route or null when there is none]. */
  endpoints: [string, string | null][];
}

/**
 * Admin page in live mode. Statuses are evidence, not configuration: Cognito is "Verified" because
 * this page only renders for a session whose ID token passed signature, issuer and audience checks;
 * the staff API is "Responded" only when GET /staff/summary answered just now.
 */
export function LiveAdminView({ region, userPoolId, apiHost, endpoints }: LiveAdminProps) {
  const { email, groups, allowedRoles, role } = useSession();
  const probe = useApiQuery('getMetrics', {});
  const staffStatus = probe.data ? (
    <Pill label="Responded" tone="ok" plain />
  ) : probe.error ? (
    <Pill label="Error" tone="bad" plain />
  ) : (
    <Pill label="Checking…" tone="" plain />
  );
  const perms = Object.keys(PERM_LABEL) as Permission[];
  return (
    <>
      <div className="notice info">
        <Icon name="shield" />
        <span>
          <b>Live mode.</b> Statuses below come from checks made for this page, never from settings alone. Admin settings, policy editing
          and user management have no AWS API yet, so they aren’t shown.
        </span>
      </div>

      <div className="ops-grid an-grid">
        <section className="card">
          <div className="card-head">
            <h2>Your access</h2>
            <span className="muted" style={{ fontSize: 12 }}>
              From your verified Cognito ID token
            </span>
          </div>
          <div className="card-pad">
            <dl className="dl">
              <dt>Signed in as</dt>
              <dd>{email ?? 'Email not in token'}</dd>
              <dt>Active role</dt>
              <dd>{ROLES[role].label}</dd>
              <dt>Cognito groups</dt>
              <dd className="mono" style={{ fontSize: 12.5 }}>
                {groups.length ? groups.join(', ') : 'None'}
              </dd>
              <dt>Can switch to</dt>
              <dd>{allowedRoles.map((r) => ROLES[r].label).join(', ')}</dd>
            </dl>
          </div>
        </section>

        <section className="card">
          <div className="card-head">
            <h2>AWS connections</h2>
            <span className="muted" style={{ fontSize: 12 }}>
              {region}
            </span>
          </div>
          <div className="tbl-wrap">
            <table className="tbl static">
              <thead>
                <tr>
                  <th>Service</th>
                  <th>Evidence</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>
                    Amazon Cognito
                    <div className="mono faint" style={{ fontSize: 11.5 }}>
                      {userPoolId}
                    </div>
                  </td>
                  <td className="muted">Your ID token’s signature, issuer, audience and expiry were verified for this request.</td>
                  <td>
                    <Pill label="Verified" tone="ok" plain />
                  </td>
                </tr>
                <tr>
                  <td>
                    Staff API
                    <div className="mono faint" style={{ fontSize: 11.5 }}>
                      {apiHost}/staff/*
                    </div>
                  </td>
                  <td className="muted">
                    {probe.data?.summary
                      ? `GET /staff/summary returned ${probe.data.summary.shipments} shipments and ${probe.data.summary.cases} cases${
                          probe.data.summary.generatedAt ? ` (${fmt.dt(probe.data.summary.generatedAt)})` : ''
                        }.`
                      : probe.error
                        ? (probe.error as Error).message
                        : 'Calling GET /staff/summary…'}
                  </td>
                  <td>{staffStatus}</td>
                </tr>
                <tr>
                  <td>
                    Customer APIs and AI assistant
                    <div className="mono faint" style={{ fontSize: 11.5 }}>
                      {apiHost}
                    </div>
                  </td>
                  <td className="muted">Owner-only routes; check them with a customer account or scripts/aws/verify-live.sh.</td>
                  <td>
                    <Pill label="Not checked here" tone="" plain />
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <section className="card" style={{ marginTop: 16 }}>
        <div className="card-head">
          <h2>Roles and Cognito groups</h2>
          <span className="muted" style={{ fontSize: 12 }}>
            Checked on the server for every page and API call
          </span>
        </div>
        <div className="tbl-wrap">
          <table className="tbl static perm">
            <thead>
              <tr>
                <th>Permission</th>
                {ROLE_KEYS.map((r) => (
                  <th key={r}>
                    {ROLES[r].label}
                    <div className="mono faint" style={{ fontSize: 10.5, fontWeight: 400 }}>
                      {ROLE_GROUP[r]}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {perms.map((p) => (
                <tr key={p}>
                  <td>{PERM_LABEL[p].charAt(0).toUpperCase() + PERM_LABEL[p].slice(1)}</td>
                  {ROLE_KEYS.map((r) => (
                    <td key={r}>
                      {PERMS[r].includes(p) ? (
                        <span className="yes" aria-label="Allowed">
                          ✓
                        </span>
                      ) : (
                        <span className="faint" aria-label="Not allowed">
                          —
                        </span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card" style={{ marginTop: 16 }}>
        <div className="card-head">
          <h2>App features and AWS routes</h2>
          <span className="muted" style={{ fontSize: 12 }}>
            {endpoints.filter((e) => e[1]).length} of {endpoints.length} connected
          </span>
        </div>
        <div className="tbl-wrap">
          <table className="tbl static">
            <thead>
              <tr>
                <th>App endpoint</th>
                <th>AWS route</th>
              </tr>
            </thead>
            <tbody>
              {endpoints.map(([name, route]) => (
                <tr key={name}>
                  <td className="mono" style={{ fontSize: 12.5 }}>
                    {name}
                  </td>
                  <td className={route ? 'mono' : 'muted'} style={{ fontSize: 12.5 }}>
                    {route ?? 'No AWS API: shown as “Not connected”'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
