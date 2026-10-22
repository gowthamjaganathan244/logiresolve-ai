import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { publicConfig } from '@/lib/configuration/public';
import { demoBackend } from '@/lib/server/demo/backend';
import { csrfProblem } from '@/lib/server/http';
import { clock } from '@/lib/utilities/time';

export const dynamic = 'force-dynamic';

/** Demo controls: fault injection and reset. Disabled entirely outside demo mode. */
const body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('reset') }),
  z.object({ action: z.literal('sim'), mode: z.enum(['none', 'error', 'timeout', 'actions-timeout', 'actions-error']) }),
]);

const state = () => ({ appMode: publicConfig.appMode, simMode: demoBackend.simMode, now: clock.now(), cases: demoBackend.db.cases.length });

export function GET() {
  if (publicConfig.appMode !== 'demo') return NextResponse.json({ appMode: publicConfig.appMode }, { status: 404 });
  return NextResponse.json(state(), { headers: { 'cache-control': 'no-store' } });
}

export async function POST(req: NextRequest) {
  if (publicConfig.appMode !== 'demo') return NextResponse.json({ message: 'Demo controls are disabled.' }, { status: 404 });
  const csrf = csrfProblem(req);
  if (csrf) return NextResponse.json({ message: csrf }, { status: 403 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ message: 'Invalid demo action.' }, { status: 400 });
  if (parsed.data.action === 'reset') demoBackend.reset();
  else demoBackend.setSimMode(parsed.data.mode);
  return NextResponse.json(state());
}
