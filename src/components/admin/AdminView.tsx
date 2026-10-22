'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Icon } from '@/components/ui/Icon';
import { Pill } from '@/components/ui/Pill';
import { Skeleton } from '@/components/ui/Skeleton';
import { StateFor } from '@/components/ui/States';
import { useApiQuery } from '@/hooks/useApi';
import { demoControl } from '@/lib/api/client';
import { ENDPOINTS, ENDPOINT_NAMES } from '@/lib/api/endpoints';
import { publicConfig } from '@/lib/configuration/public';
import { PERM_LABEL, ROLES, ROLE_KEYS, hasPerm, type Permission } from '@/lib/domain/roles';
import type { IntegrationStatus } from '@/lib/domain/types';
import { ASSISTANT_SCENARIOS } from '@/data/demo/conversations';
import { useSession } from '@/providers/SessionProvider';
import { useAssistantStore } from '@/stores/assistant-store';
import { toast } from '@/stores/toast-store';
import { useUi } from '@/stores/ui-store';

const STATUS_PILL: Record<IntegrationStatus, [string, string]> = {
  NOT_CONNECTED: ['Not connected', ''],
  PLANNED: ['Planned', ''],
  DEMONSTRATION: ['Demonstration', 'warn'],
  CONNECTED: ['Connected', 'ok'],
  DEGRADED: ['Degraded', 'bad'],
};

export function AdminView() {
  const q = useApiQuery('getIntegrations', {});
  const staff = useApiQuery('listStaff', {});
  const { can } = useSession();
  const router = useRouter();
  const qc = useQueryClient();
  const [resetting, setResetting] = useState(false);
  if (q.error)
    return (
      <div className="card">
        <StateFor error={q.error} what="admin settings" onRetry={() => void q.refetch()} />
      </div>
    );
  if (!q.data) return <Skeleton h={300} />;
  const d = q.data;
  const perms = Object.keys(PERM_LABEL) as Permission[];
  const runScenario = (shipmentId: string, prompt: string) => {
    useAssistantStore.getState().update(shipmentId, (c) => ({ ...c, msgs: [] }));
    useUi.getState().set({ pendingIntent: prompt });
    router.push(`/track/${shipmentId}`);
  };
  const reset = async () => {
    setResetting(true);
    const r = await demoControl({ action: 'reset' });
    setResetting(false);
    if (!r.ok) return toast('Couldn’t reset the demo data.');
    useAssistantStore.getState().clear();
    await qc.resetQueries();
    toast('Demo data reset to the starting scenario');
  };
  return (
    <>
      <div className="notice warn">
        <Icon name="flask" />
        <span>
          App mode is <b>{d.mode === 'demo' ? 'demonstration' : 'live'}</b>. No AWS service is connected, so every action is simulated and
          labelled that way. A service is only shown as connected after a backend health check succeeds, never just because its settings
          exist.
        </span>
      </div>

      <section className="card" style={{ marginTop: 14 }}>
        <div className="card-head">
          <h2>AWS integrations</h2>
          <span className="muted" style={{ fontSize: 12 }}>
            Proposed region {d.region}
          </span>
        </div>
        <div className="tbl-wrap">
          <table className="tbl static">
            <thead>
              <tr>
                <th>Service</th>
                <th>Used for</th>
                <th>Configuration</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {d.items.map((i) => {
                const [label, tone] = STATUS_PILL[i.status];
                return (
                  <tr key={i.name}>
                    <td style={{ whiteSpace: 'nowrap', fontWeight: 500 }}>{i.name}</td>
                    <td>{i.area}</td>
                    <td className="muted">
                      {i.detail}
                      {i.envVars.length > 0 && (
                        <div className="mono faint" style={{ fontSize: 11.5, marginTop: 2 }}>
                          {i.envVars.join(', ')} {i.configured ? '· value set (not verified)' : '· not set'}
                        </div>
                      )}
                    </td>
                    <td>
                      <Pill label={label} tone={tone} plain />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <div className="ops-grid an-grid">
        <section className="card">
          <div className="card-head">
            <h2>Shipment policy and SLA settings</h2>
            <span className="muted" style={{ fontSize: 12 }}>
              Read-only in demo
            </span>
          </div>
          <div className="card-pad">
            <dl className="dl">
              <dt>Scan limit</dt>
              <dd>
                Express {d.policySettings.scanLimitHours.EXPRESS}h · Standard {d.policySettings.scanLimitHours.STANDARD}h (at risk from 75%)
              </dd>
              <dt>Case SLA</dt>
              <dd>
                P1 {d.policySettings.caseSlaHours.P1}h · P2 {d.policySettings.caseSlaHours.P2}h · P3 {d.policySettings.caseSlaHours.P3}h
              </dd>
              <dt>Redelivery</dt>
              <dd>One free redelivery within {d.policySettings.redeliveryWindowBusinessDays} business days</dd>
              <dt>Damage</dt>
              <dd>Report within {d.policySettings.damageReportWindowHours}h of delivery</dd>
              <dt>Approvals</dt>
              <dd>High-risk actions need an Operations Lead. Refunds are never automated.</dd>
            </dl>
            <p className="faint" style={{ fontSize: 11.5, marginTop: 10 }}>
              Thresholds come from the shared business rules. Changing them in production needs business approval (see
              docs/PROJECT_INFORMATION_NEEDED.md).
            </p>
          </div>
        </section>
        <section className="card">
          <div className="card-head">
            <h2>Carriers and depots</h2>
            <span className="muted" style={{ fontSize: 12 }}>
              {d.carriers.length} carriers
            </span>
          </div>
          <div className="card-pad stack" style={{ gap: 12 }}>
            {d.carriers.map((c) => (
              <div key={c.name}>
                <div style={{ fontWeight: 550, fontSize: 13.5 }}>{c.name}</div>
                <div className="muted" style={{ fontSize: 12.5 }}>
                  {c.depots.join(', ')}
                </div>
                <div className="faint" style={{ fontSize: 12 }}>
                  {c.feed}
                </div>
              </div>
            ))}
          </div>
        </section>
        <section className="card">
          <div className="card-head">
            <h2>Users</h2>
            <span className="muted" style={{ fontSize: 12 }}>
              Demo staff · Cognito groups in production
            </span>
          </div>
          <div className="tbl-wrap">
            <table className="tbl static">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>ID</th>
                  <th>Role</th>
                </tr>
              </thead>
              <tbody>
                {[...(staff.data ?? []), { id: 'AD-01', name: 'Sam Okafor', role: 'admin' as const }].map((s) => (
                  <tr key={s.id}>
                    <td>{s.name}</td>
                    <td className="mono" style={{ fontSize: 12.5 }}>
                      {s.id}
                    </td>
                    <td>{ROLES[s.role].label}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <section className="card">
          <div className="card-head">
            <h2>Audit and application settings</h2>
          </div>
          <div className="card-pad">
            <dl className="dl">
              <dt>Mode</dt>
              <dd>{publicConfig.appMode === 'demo' ? 'Demonstration (NEXT_PUBLIC_APP_MODE=demo)' : 'Live'}</dd>
              <dt>Environment</dt>
              <dd>{publicConfig.appEnv}</dd>
              <dt>Clock</dt>
              <dd>{publicConfig.demoClock === 'real' ? 'Real Australia/Sydney time' : 'Fixed demo clock from 18 Oct 2026, 14:41 AEDT'}</dd>
              <dt>Audit trail</dt>
              <dd>Every case change records actor, time and whether it was simulated. Request IDs are logged on the server.</dd>
              <dt>Retention</dt>
              <dd>Demo data is in memory and resets on restart. Production retention needs approval.</dd>
            </dl>
          </div>
        </section>
      </div>

      {can('demo.manage') && publicConfig.appMode === 'demo' && (
        <section className="card" style={{ marginTop: 14 }}>
          <div className="card-head">
            <h2>Demo scenarios</h2>
            <button className="btn btn-sm" type="button" onClick={() => void reset()} disabled={resetting}>
              {resetting ? <span className="spin" /> : <Icon name="redo" />}
              Reset demo data
            </button>
          </div>
          <div className="tbl-wrap">
            <table className="tbl static">
              <thead>
                <tr>
                  <th>Scenario</th>
                  <th>Shipment</th>
                  <th>Customer says</th>
                  <th>Expected</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {ASSISTANT_SCENARIOS.map((s) => (
                  <tr key={s.id}>
                    <td style={{ fontWeight: 500 }}>{s.title}</td>
                    <td className="mono" style={{ fontSize: 12.5 }}>
                      {s.shipmentId}
                    </td>
                    <td>“{s.prompt}”</td>
                    <td className="muted" style={{ fontSize: 12.5 }}>
                      {s.expect}
                    </td>
                    <td>
                      <button className="btn btn-sm" type="button" onClick={() => runScenario(s.shipmentId, s.prompt)}>
                        Run
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="card" style={{ marginTop: 14 }}>
        <div className="card-head">
          <h2>Roles and permissions</h2>
          <span className="muted" style={{ fontSize: 12 }}>
            Enforced by the API, mirrored in the UI
          </span>
        </div>
        <div className="tbl-wrap">
          <table className="tbl static perm">
            <thead>
              <tr>
                <th>Permission</th>
                {ROLE_KEYS.map((r) => (
                  <th key={r}>{ROLES[r].label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {perms.map((p) => (
                <tr key={p}>
                  <td>{PERM_LABEL[p].charAt(0).toUpperCase() + PERM_LABEL[p].slice(1)}</td>
                  {ROLE_KEYS.map((r) => (
                    <td key={r}>
                      {hasPerm(r, p) ? (
                        <span className="yes">
                          <Icon name="check" />
                          <span className="sr">Yes</span>
                        </span>
                      ) : (
                        <span className="faint">—</span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card" style={{ marginTop: 14 }}>
        <div className="card-head">
          <h2>API endpoint map</h2>
          <span className="muted" style={{ fontSize: 12 }}>
            {ENDPOINT_NAMES.length} endpoints · one registry drives the client, the demo backend and the live adapter
          </span>
        </div>
        <div className="tbl-wrap">
          <table className="tbl static">
            <thead>
              <tr>
                <th>Client method</th>
                <th>Route</th>
                <th>Permission</th>
                <th>Planned AWS target</th>
              </tr>
            </thead>
            <tbody>
              {ENDPOINT_NAMES.map((k) => {
                const e = ENDPOINTS[k];
                return (
                  <tr key={k}>
                    <td className="mono" style={{ fontSize: 12.5 }}>
                      {k}
                      {'command' in e && e.command ? (
                        <>
                          {' '}
                          <span className="tag">command</span>
                        </>
                      ) : null}
                    </td>
                    <td className="mono" style={{ fontSize: 12.5, whiteSpace: 'nowrap' }}>
                      {e.method} {e.path}
                    </td>
                    <td className="muted" style={{ fontSize: 12.5 }}>
                      {'perm' in e ? e.perm : 'customer-facing (identity checked)'}
                    </td>
                    <td className="muted" style={{ fontSize: 12.5 }}>
                      {e.aws}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card card-pad" style={{ marginTop: 14 }}>
        <h2 style={{ fontSize: 14, fontWeight: 600 }}>About this application</h2>
        <ul className="facts" style={{ marginTop: 10, fontSize: 13 }}>
          <li>All people, addresses, shipments, cases and policies are fictional. Customer contact details are masked.</li>
          <li>Icons and the LogiResolve mark are original drawings made for this project.</li>
          <li>
            Fonts: Inter and Geist Mono, both under the SIL Open Font License, loaded from Google Fonts. Apple devices use their own system
            font.
          </li>
          <li>AWS service names describe the planned integration only. Nothing here is affiliated with or endorsed by AWS.</li>
        </ul>
      </section>
    </>
  );
}
