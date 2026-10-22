'use client';
import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { call, type CallOptions } from '@/lib/api/client';
import type { Params, Response } from '@/lib/api/contracts';
import type { EndpointName } from '@/lib/api/endpoints';
import { unwrap, type ApiResult } from '@/lib/api/result';

/** Reference data that commands never change. */
const STATIC = new Set<string>(['listStaff', 'getIntegrations']);

export const queryKey = <N extends EndpointName>(name: N, params?: Params<N>) => [name, params ?? {}] as const;

export function useApiQuery<N extends EndpointName>(
  name: N,
  params: Params<N>,
  opts: {
    enabled?: boolean;
    refetchInterval?: number | false | ((data: Response<N> | undefined) => number | false);
    keepPrevious?: boolean;
  } = {},
) {
  return useQuery({
    queryKey: queryKey(name, params),
    queryFn: async ({ signal }) => unwrap(await call(name, params, { signal })),
    enabled: opts.enabled ?? true,
    refetchInterval:
      typeof opts.refetchInterval === 'function'
        ? (q) => (opts.refetchInterval as (d: Response<N> | undefined) => number | false)(q.state.data)
        : opts.refetchInterval,
    placeholderData: opts.keepPrevious ? keepPreviousData : undefined,
  });
}

/** After any successful command, refetch every dynamic query so all screens reconcile to the new state. */
export const invalidateDynamic = (qc: QueryClient) => qc.invalidateQueries({ predicate: (q) => !STATIC.has(String(q.queryKey[0])) });

/**
 * Run a command. Resolves to the ApiResult (never throws) so the caller can show inline errors,
 * timeouts and simulated/confirmed provenance.
 */
export function useCommand<N extends EndpointName>(name: N) {
  const qc = useQueryClient();
  const m = useMutation<ApiResult<Response<N>>, never, { params: Params<N>; opts?: CallOptions }>({
    mutationFn: ({ params, opts }) => call(name, params, opts),
    onSuccess: (r) => {
      if (r.ok) void invalidateDynamic(qc);
    },
  });
  return { run: (params: Params<N>, opts?: CallOptions) => m.mutateAsync({ params, opts }), pending: m.isPending };
}
