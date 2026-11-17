// @vitest-environment node
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authConfig } from '@/lib/auth/config';
import { CognitoError } from '@/lib/auth/cognito';
import { writeSession } from '@/lib/auth/live-session';
import { proxy } from '@/proxy';

vi.mock('@/lib/auth/cognito', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/auth/cognito')>()),
  refresh: vi.fn(),
}));
import { refresh } from '@/lib/auth/cognito';

function request(exp: number, path = '/track/AU938472') {
  const cfg = authConfig()!;
  const token = `a.${Buffer.from(JSON.stringify({ exp })).toString('base64url')}.c`;
  const cookies = writeSession(cfg, { idToken: token, accessToken: 'access', refreshToken: 'refresh' })
    .filter((w) => w.maxAge > 0)
    .map((w) => `${w.name}=${w.value}`).join('; ');
  return new NextRequest(`http://localhost:3000${path}`, { headers: { cookie: cookies } });
}

describe('refresh failures', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_APP_MODE', 'live');
    vi.stubEnv('COGNITO_USER_POOL_ID', 'ap-southeast-2_Test');
    vi.stubEnv('COGNITO_CLIENT_ID', 'test-client');
    vi.stubEnv('SESSION_SECRET', 'test-session-secret-0123456789abcdef');
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.resetAllMocks(); });

  it('keeps an unexpired session usable when Cognito cannot be reached', async () => {
    vi.mocked(refresh).mockRejectedValue(new CognitoError('NetworkError', 'unreachable'));
    const response = await proxy(request(Math.floor(Date.now() / 1000) + 60));
    expect(response.status).toBe(200);
    expect(response.cookies.getAll()).toHaveLength(0);
    expect(response.headers.get('x-middleware-next')).toBe('1');
  });

  it('returns a retryable error without deleting the cookie when refresh is unavailable after expiry', async () => {
    vi.mocked(refresh).mockRejectedValue(new CognitoError('NetworkError', 'unreachable'));
    const response = await proxy(request(Math.floor(Date.now() / 1000) - 1, '/api/v1/shipments/AU938472'));
    expect(response.status).toBe(503);
    expect((await response.json()).error.code).toBe('UNAVAILABLE');
    expect(response.cookies.getAll()).toHaveLength(0);
  });

  it('clears a refresh token Cognito explicitly rejects and preserves the destination', async () => {
    vi.mocked(refresh).mockRejectedValue(new CognitoError('NotAuthorizedException', 'invalid'));
    const response = await proxy(request(Math.floor(Date.now() / 1000) - 1));
    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toContain('/login?next=%2Ftrack%2FAU938472&reason=expired');
    expect(response.cookies.getAll().every((cookie) => cookie.value === '')).toBe(true);
  });

  it('allows logout to clear the session without attempting a refresh', async () => {
    const response = await proxy(request(Math.floor(Date.now() / 1000) - 1, '/api/auth/logout'));
    expect(response.status).toBe(200);
    expect(refresh).not.toHaveBeenCalled();
  });

  it('does not overwrite a new login with deletion of an invalid old cookie', async () => {
    const req = new NextRequest('http://localhost:3000/api/auth/login', { headers: { cookie: 'lr_session.0=invalid' } });
    const response = await proxy(req);
    expect(response.cookies.getAll()).toHaveLength(0);
  });
});
