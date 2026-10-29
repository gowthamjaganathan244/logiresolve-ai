'use client';
/**
 * Top-right profile menu for live mode: who is signed in (from the verified Cognito ID token), the
 * role their Cognito group grants, and Sign out (revokes the refresh token, clears the session,
 * returns to /login). Demo mode uses the demo role picker instead.
 */
import { useEffect, useId, useRef, useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import { ROLES } from '@/lib/domain/roles';
import { useSession } from '@/providers/SessionProvider';

export function ProfileMenu({ dark = false }: { dark?: boolean }) {
  const { user, role, email, groups, allowedRoles, switchRole, signOut } = useSession();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="profile" ref={ref}>
      <button
        type="button"
        className={`btn btn-sm profile-btn${dark ? ' btn-ghost' : ''}`}
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="avatar sm" aria-hidden="true">
          {user.initials}
        </span>
        <span className="hide-sm">{user.name}</span>
        <span className="sr">, account menu</span>
      </button>
      {open && (
        <div className="profile-panel glass" id={panelId}>
          <div className="profile-who">
            <span className="avatar lg" aria-hidden="true">
              {user.initials}
            </span>
            <span className="profile-id">
              <strong>{user.name}</strong>
              {email && <span className="muted">{email}</span>}
            </span>
          </div>
          <div className="profile-row">
            <span className="muted">Signed in as</span>
            <span className="pill accent plain">{ROLES[role].label}</span>
          </div>
          {allowedRoles.length > 1 && (
            <div role="group" aria-label="Switch role" className="profile-roles">
              <div className="profile-label">Switch role</div>
              {allowedRoles.map((r) => (
                <button
                  key={r}
                  type="button"
                  className="profile-item"
                  aria-pressed={r === role}
                  disabled={busy || r === role}
                  onClick={async () => {
                    setBusy(true);
                    setErr(null);
                    const e = await switchRole(r);
                    if (e) {
                      setErr(e);
                      setBusy(false);
                    }
                  }}
                >
                  <span>{ROLES[r].label}</span>
                  {r === role && <Icon name="check" />}
                </button>
              ))}
              {err && (
                <p className="error-text" role="alert" style={{ fontSize: 12 }}>
                  {err}
                </p>
              )}
            </div>
          )}
          <details className="profile-details">
            <summary>Account details</summary>
            <p className="faint">
              {groups.length ? `Cognito groups: ${groups.join(', ')}` : 'No LogiResolve group: customer access only.'} Roles come from these
              groups and are checked on the server.
            </p>
          </details>
          <button
            type="button"
            className="profile-item profile-signout"
            disabled={busy}
            aria-busy={busy}
            onClick={() => {
              setBusy(true);
              void signOut();
            }}
          >
            <span>{busy ? 'Signing out…' : 'Sign out'}</span>
            <Icon name="arrowR" />
          </button>
        </div>
      )}
    </div>
  );
}
