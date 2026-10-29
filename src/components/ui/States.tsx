'use client';
import type { ReactNode } from 'react';
import { ApiException, type ApiError } from '@/lib/api/result';
import { ROLES, ROLE_KEYS } from '@/lib/domain/roles';
import { isDemoMode } from '@/lib/configuration/public';
import { useSession } from '@/providers/SessionProvider';
import { Icon, type IconName } from './Icon';

export function EmptyState({ title, body, action, icon = 'search' }: { title: string; body: string; action?: ReactNode; icon?: IconName }) {
  return (
    <div className="state">
      <div className="ico">
        <Icon name={icon} className="icon-lg" />
      </div>
      <h3>{title}</h3>
      <p>{body}</p>
      {action}
    </div>
  );
}

const Retry = ({ onRetry }: { onRetry?: () => void }) =>
  onRetry ? (
    <button className="btn btn-sm" onClick={onRetry}>
      <Icon name="redo" />
      Try again
    </button>
  ) : null;

export function ErrorState({ title, body, onRetry }: { title: string; body: string; onRetry?: () => void }) {
  return (
    <div className="state err" role="alert">
      <div className="ico">
        <Icon name="alert" className="icon-lg" />
      </div>
      <h3>{title}</h3>
      <p>{body}</p>
      <Retry onRetry={onRetry} />
    </div>
  );
}

export function TimeoutState({ body, onRetry }: { body: string; onRetry?: () => void }) {
  return (
    <div className="state err" role="alert">
      <div className="ico">
        <Icon name="hourglass" className="icon-lg" />
      </div>
      <h3>The request timed out</h3>
      <p>{body} Nothing was changed.</p>
      <Retry onRetry={onRetry} />
    </div>
  );
}

export function RoleButtons() {
  const { role, setRole } = useSession();
  return (
    <div className="row" style={{ justifyContent: 'center' }}>
      {ROLE_KEYS.map((k) => (
        <button key={k} className={`btn btn-sm${k === role ? ' btn-primary' : ''}`} onClick={() => setRole(k)}>
          {ROLES[k].label}
        </button>
      ))}
    </div>
  );
}

export function DeniedState({ body, roles = true }: { body: string; roles?: boolean }) {
  return (
    <div className="state denied" role="alert">
      <div className="ico">
        <Icon name="lock" className="icon-lg" />
      </div>
      <h3>You don’t have access</h3>
      <p>{body}</p>
      {roles && isDemoMode() && (
        <>
          <p className="faint" style={{ fontSize: 12 }}>
            Demo: view as another role
          </p>
          <RoleButtons />
        </>
      )}
    </div>
  );
}

const toApiError = (e: unknown): ApiError =>
  e instanceof ApiException ? e.error : { code: 'UNAVAILABLE', message: (e as Error)?.message || 'Something went wrong.', retryable: true };

/** Maps an API error to the matching state, as the prototype's StateFor did. */
export function StateFor({ error, what = 'this page', onRetry }: { error: unknown; what?: string; onRetry?: () => void }) {
  const e = toApiError(error);
  if (e.code === 'FORBIDDEN') return <DeniedState body={e.message} />;
  if (e.code === 'UNAUTHENTICATED') return <DeniedState body={e.message} />;
  if (e.code === 'TIMEOUT') return <TimeoutState body={e.message} onRetry={onRetry} />;
  if (e.code === 'NOT_CONFIGURED') return <EmptyState icon="lock" title="Not connected" body={e.message} />;
  if (e.code === 'NOT_FOUND')
    return (
      <div className="state">
        <div className="ico">
          <Icon name="search" className="icon-lg" />
        </div>
        <h3>Not found</h3>
        <p>{e.message}</p>
      </div>
    );
  return <ErrorState title={`Couldn’t load ${what}`} body={e.message} onRetry={onRetry} />;
}
export const errorCode = (e: unknown) => toApiError(e).code;
