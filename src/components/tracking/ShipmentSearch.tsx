'use client';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Icon } from '@/components/ui/Icon';
import { trackSchema } from '@/lib/validation/forms';

type Values = z.input<typeof trackSchema>;
const SAMPLES: [string, string][] = [
  ['AU938472', 'delayed'],
  ['AU938702', 'missed delivery'],
  ['AU938790', 'damaged'],
  ['AU938744', 'address issue'],
];

export function ShipmentSearch({ samples = false }: { samples?: boolean }) {
  const router = useRouter();
  const { register, handleSubmit, setValue, setFocus, formState } = useForm<Values, unknown, z.output<typeof trackSchema>>({
    resolver: zodResolver(trackSchema),
    defaultValues: { id: '' },
    shouldFocusError: true,
  });
  const err = formState.errors.id?.message;
  return (
    <>
      <form className="search" role="search" noValidate onSubmit={handleSubmit((v) => router.push(`/track/${v.id}`))}>
        <label htmlFor="track-id" className="sr">
          Tracking number
        </label>
        <input
          id="track-id"
          placeholder="e.g. AU938472"
          autoComplete="off"
          spellCheck={false}
          aria-describedby="track-err"
          aria-invalid={!!err}
          maxLength={20}
          {...register('id')}
        />
        <button className="btn btn-primary btn-lg" type="submit">
          <Icon name="search" />
          Track
        </button>
      </form>
      <p id="track-err" className="error-text" aria-live="polite" style={{ marginTop: 8, minHeight: 18 }}>
        {err}
      </p>
      {samples && (
        <p className="search-hint">
          Try{' '}
          {SAMPLES.map(([id, label], i) => (
            <span key={id}>
              <button
                type="button"
                className="chipbtn"
                onClick={() => {
                  setValue('id', id);
                  setFocus('id');
                }}
              >
                {id}
              </button>{' '}
              {label}
              {i < SAMPLES.length - 2 ? ', ' : i === SAMPLES.length - 2 ? ' or ' : ''}
            </span>
          ))}
        </p>
      )}
    </>
  );
}
