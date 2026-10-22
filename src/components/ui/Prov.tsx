import type { ResultMeta } from '@/lib/api/result';
import { Icon } from './Icon';

/** Provenance: Simulated (demo adapter, nothing real happened) or Confirmed (live API returned success). */
export function Prov({ meta, mini }: { meta?: ResultMeta | null; mini?: boolean }) {
  if (meta && !meta.simulated)
    return (
      <span className={`prov live${mini ? ' mini' : ''}`} title={`Confirmed by ${meta.endpoint}`}>
        <Icon name="check" />
        Confirmed
      </span>
    );
  return (
    <span
      className={`prov sim${mini ? ' mini' : ''}`}
      title={`Demo adapter${meta ? ` · ${meta.endpoint}` : ''}. No AWS service was called.`}
    >
      <Icon name="flask" />
      Simulated
    </span>
  );
}
