import { NextResponse } from 'next/server';
import { publicConfig } from '@/lib/configuration/public';

export const dynamic = 'force-dynamic';

/** Liveness for load balancers and Playwright. Reports the mode only; never claims AWS connectivity. */
export function GET() {
  return NextResponse.json({ status: 'ok', mode: publicConfig.appMode, awsConnected: false }, { headers: { 'cache-control': 'no-store' } });
}
