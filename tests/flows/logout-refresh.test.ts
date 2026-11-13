import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createWristbandAuth, WristbandError } from '../../src';
import { queryParamConfig, subdomainConfig } from '../helpers/config';
import {
  CLIENT_ID,
  CLIENT_SECRET,
  fetchCallsTo,
  mockWristband,
  SDK_CONFIGURATION,
  VANITY_DOMAIN,
} from '../helpers/mock-wristband';
import { PLATFORMS, runLogout } from '../helpers/platform';

const APP_URL = 'https://app.example.com/auth/logout';

describe.each(PLATFORMS)('logout() [%s]', (platform) => {
  let fetchMock: ReturnType<typeof mockWristband>;

  beforeEach(() => {
    fetchMock = mockWristband({ validCustomDomains: ['auth.acme.com'] });
  });

  const logoutUrl = (host: string, query = `client_id=${CLIENT_ID}`) => `https://${host}/api/v1/logout?${query}`;

  it.each([
    [
      'LogoutConfig tenantCustomDomain',
      `${APP_URL}?tenant_name=q`,
      { tenantCustomDomain: 'cfg.acme.com', tenantName: 'cfg' },
      'cfg.acme.com',
    ],
    [
      'LogoutConfig tenantName',
      `${APP_URL}?tenant_name=q&tenant_custom_domain=auth.acme.com`,
      { tenantName: 'cfg' },
      `cfg-${VANITY_DOMAIN}`,
    ],
    [
      'verified tenant_custom_domain param',
      `${APP_URL}?tenant_name=q&tenant_custom_domain=auth.acme.com`,
      {},
      'auth.acme.com',
    ],
    ['tenant_name param', `${APP_URL}?tenant_name=q&tenant_custom_domain=evil.example`, {}, `q-${VANITY_DOMAIN}`],
  ])('uses %s first', async (_, url, config, host) => {
    const auth = createWristbandAuth(queryParamConfig());
    const { location, cacheControl, pragma, setCookies } = await runLogout(auth, platform, { url }, config);
    expect(location).toBe(logoutUrl(host));
    expect(cacheControl).toBe('no-store');
    expect(pragma).toBe('no-cache');
    expect(setCookies).toEqual([]);
  });

  it('uses the tenant subdomain when tenant subdomains are in use', async () => {
    const auth = createWristbandAuth(subdomainConfig({ isApplicationCustomDomainActive: true }));
    const { location } = await runLogout(auth, platform, { url: 'https://acme.app.example.com/auth/logout' });
    expect(location).toBe(logoutUrl(`acme.${VANITY_DOMAIN}`));
  });

  it('URL-encodes redirect_url and state', async () => {
    const auth = createWristbandAuth(queryParamConfig());
    const { location } = await runLogout(
      auth,
      platform,
      { url: `${APP_URL}?tenant_name=acme` },
      { redirectUrl: 'https://app.example.com/bye?x=1&y=2', state: 'a b&c' }
    );
    const params = new URL(location).searchParams;
    expect(params.get('redirect_url')).toBe('https://app.example.com/bye?x=1&y=2');
    expect(params.get('state')).toBe('a b&c');
  });

  describe('when the tenant cannot be resolved', () => {
    it('redirects to LogoutConfig.redirectUrl', async () => {
      const auth = createWristbandAuth(queryParamConfig());
      const { location } = await runLogout(
        auth,
        platform,
        { url: APP_URL },
        { redirectUrl: 'https://app.example.com/bye' }
      );
      expect(location).toBe('https://app.example.com/bye');
    });

    it('redirects to the loginUrl when app-level requests are enabled', async () => {
      const auth = createWristbandAuth(queryParamConfig());
      const { location } = await runLogout(auth, platform, { url: APP_URL });
      expect(location).toBe('https://app.example.com/auth/login');
    });

    it('redirects to the fallback login URL when loginUrl has a tenant placeholder', async () => {
      const auth = createWristbandAuth(subdomainConfig());
      const { location } = await runLogout(auth, platform, { url: 'https://app.example.com/auth/logout' });
      expect(location).toBe('https://app.example.com/auth/login');
    });

    it('redirects to the fallback login URL from the SDK configuration', async () => {
      mockWristband({
        sdkConfiguration: {
          status: 200,
          body: {
            ...SDK_CONFIGURATION,
            loginUrl: 'https://{tenant_name}.app.example.com/auth/login',
            redirectUri: 'https://{tenant_name}.app.example.com/auth/callback',
            loginUrlTenantDomainSuffix: 'app.example.com',
            fallbackLoginUrl: 'https://app.example.com/auth/login',
          },
        },
      });
      const auth = createWristbandAuth({
        clientId: CLIENT_ID,
        clientSecret: CLIENT_SECRET,
        wristbandApplicationVanityDomain: VANITY_DOMAIN,
      });
      const { location } = await runLogout(auth, platform, { url: 'https://app.example.com/auth/logout' });
      expect(location).toBe('https://app.example.com/auth/login');
    });

    it('redirects to the application login page when app-level requests are disabled', async () => {
      const auth = createWristbandAuth(queryParamConfig({ applicationAuthorizationRequestsEnabled: false }));
      const { location } = await runLogout(auth, platform, { url: APP_URL });
      expect(location).toBe(`https://${VANITY_DOMAIN}/login?client_id=${CLIENT_ID}`);
    });
  });

  it('revokes the refresh token, and does not block logout when revocation fails', async () => {
    const auth = createWristbandAuth(queryParamConfig());
    await runLogout(auth, platform, { url: `${APP_URL}?tenant_name=acme` }, { refreshToken: 'rt' });
    expect(fetchCallsTo(fetchMock, '/oauth2/revoke')).toHaveLength(1);
    expect(fetchCallsTo(fetchMock, '/oauth2/revoke')[0]![1]!.body as string).toBe('token=rt');

    mockWristband({ revoke: { status: 400, body: { error: 'invalid_request' } } });
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    const { location } = await runLogout(
      auth,
      platform,
      { url: `${APP_URL}?tenant_name=acme` },
      { refreshToken: 'rt' }
    );
    expect(location).toBe(logoutUrl(`acme-${VANITY_DOMAIN}`));
    expect(debug).toHaveBeenCalledWith('Revoking the refresh token failed during logout');
  });

  it('throws a TypeError when state exceeds 512 characters, before revoking', async () => {
    const auth = createWristbandAuth(queryParamConfig());
    await expect(
      runLogout(auth, platform, { url: APP_URL }, { state: 'x'.repeat(513), refreshToken: 'rt' })
    ).rejects.toThrow(new TypeError('The [state] logout config cannot exceed 512 characters.'));
    expect(fetchCallsTo(fetchMock, '/oauth2/revoke')).toHaveLength(0);
  });
});

describe('refreshTokenIfExpired()', () => {
  beforeEach(() => {
    vi.spyOn(Date, 'now').mockReturnValue(10_000_000);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns null when the token has not expired', async () => {
    const fetchMock = mockWristband();
    const auth = createWristbandAuth(queryParamConfig());
    await expect(auth.refreshTokenIfExpired('rt', 10_000_001)).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([10_000_000, 0])('refreshes a token that expired at %j', async (expiresAt) => {
    const fetchMock = mockWristband();
    const auth = createWristbandAuth(queryParamConfig());
    await expect(auth.refreshTokenIfExpired('rt', expiresAt)).resolves.toEqual({
      accessToken: 'access-token',
      expiresAt: 10_000_000 + 1740 * 1000,
      expiresIn: 1740,
      idToken: 'id-token',
      refreshToken: 'refresh-token',
    });
    expect(fetchCallsTo(fetchMock, '/oauth2/token')[0]![1]!.body as string).toBe(
      'grant_type=refresh_token&refresh_token=rt'
    );
  });

  it.each([
    ['', 1, 'Refresh token must be a valid string'],
    ['rt', -1, 'The expiresAt field must be an integer greater than or equal to 0'],
    ['rt', undefined, 'The expiresAt field must be an integer greater than or equal to 0'],
    ['rt', null, 'The expiresAt field must be an integer greater than or equal to 0'],
  ])('throws a TypeError for invalid arguments (%j, %j)', async (refreshToken, expiresAt, message) => {
    const auth = createWristbandAuth(queryParamConfig());
    await expect(auth.refreshTokenIfExpired(refreshToken, expiresAt as unknown as number)).rejects.toThrow(
      new TypeError(message)
    );
  });

  it.each([
    [{ status: 400, body: { error: 'invalid_grant', error_description: 'Revoked' } }, 'Revoked'],
    [{ status: 401, body: { error: 'invalid_client', error_description: 'Bad client' } }, 'Bad client'],
    [{ status: 403, body: 'Forbidden' }, 'Invalid Refresh Token'],
  ])('throws invalid_refresh_token for 4xx responses (%o)', async (token, description) => {
    mockWristband({ token });
    const auth = createWristbandAuth(queryParamConfig());
    const error: unknown = await auth.refreshTokenIfExpired('rt', 1).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(WristbandError);
    expect(error).toMatchObject({ code: 'invalid_refresh_token', errorDescription: description });
  });

  it('retries 5xx responses and succeeds', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    const fetchMock = mockWristband({
      token: [
        { status: 503 },
        { status: 502 },
        { status: 200, body: { access_token: 'new', expires_in: 100, id_token: 'id', token_type: 'bearer' } },
      ],
    });
    const auth = createWristbandAuth(queryParamConfig());

    const promise = auth.refreshTokenIfExpired('rt', 1);
    await vi.runAllTimersAsync();

    await expect(promise).resolves.toMatchObject({ accessToken: 'new' });
    expect(fetchCallsTo(fetchMock, '/oauth2/token')).toHaveLength(3);
  });

  it('throws unexpected_error after exhausting retries', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    const fetchMock = mockWristband({ token: { status: 500 } });
    const auth = createWristbandAuth(queryParamConfig());

    const promise = auth.refreshTokenIfExpired('rt', 1).catch((e: unknown) => e);
    await vi.runAllTimersAsync();

    await expect(promise).resolves.toMatchObject({ code: 'unexpected_error' });
    expect(fetchCallsTo(fetchMock, '/oauth2/token')).toHaveLength(3);
  });
});

describe('getLoginUrl()', () => {
  it('returns the configured loginUrl without calling Wristband', async () => {
    const fetchMock = mockWristband();
    const auth = createWristbandAuth(subdomainConfig());
    await expect(auth.getLoginUrl()).resolves.toBe('https://{tenant_name}.app.example.com/auth/login');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns the auto-configured loginUrl', async () => {
    mockWristband();
    const auth = createWristbandAuth({
      clientId: CLIENT_ID,
      clientSecret: CLIENT_SECRET,
      wristbandApplicationVanityDomain: VANITY_DOMAIN,
    });
    await expect(auth.getLoginUrl()).resolves.toBe(SDK_CONFIGURATION.loginUrl);
  });
});
