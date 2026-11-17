// @vitest-environment node
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CognitoError, forgotPassword } from '@/lib/auth/cognito';
import { POST } from '@/app/api/auth/[action]/route';

vi.mock('@/lib/configuration/public', () => ({ publicConfig: { appMode: 'live' } }));
vi.mock('@/lib/auth/cognito', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/auth/cognito')>()),
  forgotPassword: vi.fn(),
}));

beforeEach(() => {
  vi.stubEnv('COGNITO_USER_POOL_ID', 'ap-southeast-2_Test');
  vi.stubEnv('COGNITO_CLIENT_ID', 'test-client');
  vi.stubEnv('SESSION_SECRET', 'test-session-secret-0123456789abcdef');
});
afterEach(() => { vi.unstubAllEnvs(); vi.resetAllMocks(); });

const call = () => POST(new NextRequest('http://localhost:3000/api/auth/forgot', {
  method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'logiresolve' },
  body: JSON.stringify({ email: 'customer@example.test' }),
}), { params: Promise.resolve({ action: 'forgot' }) });

it('reports a Cognito outage instead of claiming a reset code was sent', async () => {
  vi.mocked(forgotPassword).mockRejectedValue(new CognitoError('NetworkError', 'unreachable'));
  const res = await call();
  expect(res.status).toBe(503);
  expect(await res.json()).toMatchObject({ ok: false, message: 'Sign-in is unavailable right now. Try again shortly.' });
});

it('does not disclose whether an account exists or its email can receive recovery codes', async () => {
  vi.mocked(forgotPassword).mockRejectedValue(new CognitoError('UserNotFoundException', 'not found'));
  const unknown = await call();
  vi.mocked(forgotPassword).mockRejectedValue(new CognitoError('InvalidParameterException', 'email not verified'));
  const unverified = await call();
  vi.mocked(forgotPassword).mockResolvedValue('masked');
  const success = await call();
  expect(unknown.status).toBe(200);
  expect(unverified.status).toBe(200);
  expect(await unknown.json()).toEqual(await success.json());
  expect(await unverified.json()).toEqual({ ok: true, step: 'code-sent', message: 'If that email has an account eligible for recovery, a reset code will be sent.' });
});
