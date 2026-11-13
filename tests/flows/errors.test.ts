import { afterEach, describe, expect, it, vi } from 'vitest';

import { createWristbandAuth, WristbandError } from '../../src';
import { InvalidGrantError } from '../../src/errors';
import { queryParamConfig } from '../helpers/config';
import { fetchCallsTo, mockWristband } from '../helpers/mock-wristband';
import { loginForCallback, PLATFORMS, runCallback, runLogin, runLogout } from '../helpers/platform';

describe('WristbandError', () => {
  it('recognizes errors created by another copy of the package', () => {
    // A second copy (e.g. the CJS build) has its own class but brands instances with the same global symbol.
    const foreign = Object.assign(new Error('x'), { code: 'invalid_grant' });
    Object.defineProperty(foreign, Symbol.for('@wristband/typescript-auth/WristbandError'), { value: true });

    expect(foreign instanceof WristbandError).toBe(true);
    expect(new Error('x') instanceof WristbandError).toBe(false);
    expect((null as unknown as object) instanceof WristbandError).toBe(false);
  });

  it('keeps subclass checks precise', () => {
    expect(new InvalidGrantError('x') instanceof WristbandError).toBe(true);
    expect(new InvalidGrantError('x') instanceof InvalidGrantError).toBe(true);
    expect(new WristbandError('other') instanceof InvalidGrantError).toBe(false);
  });
});

describe.each(PLATFORMS)('internal errors are not exposed [%s]', (platform) => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('wraps a failed tenant custom domain validation in WristbandError', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    const { callbackRequest } = await loginForCallback(
      createWristbandAuth(queryParamConfig()),
      platform,
      { url: 'https://app.example.com/auth/login?tenant_name=acme' },
      'https://app.example.com/auth/callback?tenant_name=acme&tenant_custom_domain=auth.acme.com'
    );
    const fetchMock = mockWristband({ validate: { status: 503 } });
    const auth = createWristbandAuth(queryParamConfig());

    const outcomes = [
      runLogin(auth, platform, {
        url: 'https://app.example.com/auth/login?tenant_name=acme&tenant_custom_domain=auth.acme.com',
      }),
      runCallback(auth, platform, callbackRequest),
      runLogout(auth, platform, {
        url: 'https://app.example.com/auth/logout?tenant_name=acme&tenant_custom_domain=auth.acme.com',
      }),
    ].map((outcome) => outcome.then(() => undefined).catch((e: unknown) => e));
    await vi.runAllTimersAsync();

    for (const error of await Promise.all(outcomes)) {
      expect(error).toBeInstanceOf(WristbandError);
      expect(error).toMatchObject({ code: 'unexpected_error' });
    }
    // 3 attempts each for login, callback and logout.
    expect(fetchCallsTo(fetchMock, '/custom-domains/validate')).toHaveLength(9);
  });

  it('wraps a userinfo failure in WristbandError', async () => {
    mockWristband();
    const auth = createWristbandAuth(queryParamConfig());
    const { callbackRequest } = await loginForCallback(
      auth,
      platform,
      { url: 'https://app.example.com/auth/login?tenant_name=acme' },
      'https://app.example.com/auth/callback?tenant_name=acme'
    );
    mockWristband({ userinfo: { status: 200, body: { sub: 'missing-other-claims' } } });

    const error: unknown = await runCallback(auth, platform, callbackRequest).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(WristbandError);
    expect(error).toMatchObject({ code: 'unexpected_error', errorDescription: 'Failed to fetch userinfo' });
    expect((error as WristbandError).originalError).toBeInstanceOf(TypeError);
  });
});
