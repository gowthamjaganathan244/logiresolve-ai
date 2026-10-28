/**
 * Serves the Lambda handlers over HTTP on localhost with an in-memory repository seeded from the
 * demo fixtures. Lets you run the Next.js app in live mode against the real backend code without AWS:
 *   npm run local-api                      (port 4010)
 *   NEXT_PUBLIC_APP_MODE=live LOGIRESOLVE_API_BASE_URL=http://localhost:4010 npm run dev   (in the repo root)
 * Tokens are not accepted locally (anonymous/public view only); use the deployed API for signed-in tests.
 */
import { createServer } from 'node:http';
import { MemoryRepository } from '../core/memory-repository';
import { localDispatch, toEvent } from '../core/local-router';
import { buildSeed } from './fixtures';

const port = Number(process.env.PORT ?? 4010);
const dispatch = localDispatch({
  repo: MemoryRepository.from(buildSeed()),
  verifier: { verify: async () => Promise.reject(new Error('Local API accepts anonymous requests only')) },
  now: () => Date.now(),
});
createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const headers = Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k, Array.isArray(v) ? v.join(',') : (v ?? '')]));
  const r = await dispatch(
    toEvent(
      req.method ?? 'GET',
      req.url ?? '/',
      headers,
      chunks.length ? Buffer.concat(chunks).toString('utf8') : undefined,
      req.socket.remoteAddress,
    ),
  );
  res.writeHead(r.statusCode, r.headers as Record<string, string>);
  res.end(r.body);
}).listen(port, () => console.log(`LogiResolve local API on http://localhost:${port} (in-memory, not AWS)`));
