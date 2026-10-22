'use client';
import { ROLES, ROLE_KEYS } from '@/lib/domain/roles';
import { useSession } from '@/providers/SessionProvider';
import { Modal } from '@/components/ui/Modal';

export function RoleGrid({ onPick }: { onPick?: () => void }) {
  const { role, setRole } = useSession();
  return (
    <div className="role-grid">
      {ROLE_KEYS.map((k) => (
        <button
          key={k}
          type="button"
          className="role-opt"
          aria-pressed={k === role}
          onClick={() => {
            onPick?.();
            setRole(k);
          }}
        >
          <b>{ROLES[k].label}</b>
          <span>{ROLES[k].user.name}</span>
        </button>
      ))}
    </div>
  );
}

export function SignInModal({ onClose }: { onClose: () => void }) {
  return (
    <Modal onClose={onClose} labelledBy="signin-h">
      <div className="mb">
        <h2 id="signin-h" style={{ fontSize: 16, fontWeight: 600 }}>
          Sign in (demo)
        </h2>
        <p className="muted">Cognito isn’t connected. Choose a role to see what each person can do.</p>
        <RoleGrid onPick={onClose} />
      </div>
      <div className="mf">
        <button className="btn" type="button" onClick={onClose}>
          Close
        </button>
      </div>
    </Modal>
  );
}
