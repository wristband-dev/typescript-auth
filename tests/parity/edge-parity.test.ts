/**
 * Edge cases found while differential-testing typescript-auth against @wristband/nextjs-auth v5 (App Router and Pages
 * Router handlers). Each test pins the typescript-auth behavior observed in that comparison. Comments call out where
 * typescript-auth intentionally differs from v5, including bugs fixed here that v5 still has.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { createWristbandAuth, WristbandError } from '../../src';
import { queryParamConfig, subdomainConfig } from '../helpers/config';
import { fetchCallsTo, mockWristband, VANITY_DOMAIN } from '../helpers/mock-wristband';
import { loginForCallback, parseSetCookie, PLATFORMS, runCallback, runLogin, runLogout } from '../helpers/platform';

const LOGIN_URL = 'https://app.example.com/auth/login';
const CALLBACK_URL = 'https://app.example.com/auth/callback?tenant_name=acme';

describe.each(PLATFORMS)('v5 parity edge cases [%s]', (platform) => {
  let fetchMock: ReturnType<typeof mockWristband>;

  beforeEach(() => {
    fetchMock = mockWristband({ validCustomDomains: ['auth.acme.com'] });
  });

  describe('login', () => {
    it('evicts all but the 2 newest login state cookies when more than 3 exist (v5 Pages Router behavior)', async () => {
      const auth = createWristbandAuth(queryParamConfig());
      const { setCookies } = await runLogin(auth, platform, {
        url: `${LOGIN_URL}?tenant_name=acme`,
        cookies: { 'login#d#400': 'x', 'login#b#200': 'x', 'login#a#100': 'x', 'login#c#300': 'x' },
      });

      const cleared = setCookies
        .map(parseSetCookie)
        .filter((cookie) => cookie.attributes['max-age'] === '0')
        .map((cookie) => cookie.name);
      expect(cleared.sort()).toEqual(['login#a#100', 'login#b#200']);
      expect(setCookies).toHaveLength(3);
    });

    it('evicts nothing with fewer than 3 existing login state cookies', async () => {
      const auth = createWristbandAuth(queryParamConfig());
      const { setCookies } = await runLogin(auth, platform, {
        url: `${LOGIN_URL}?tenant_name=acme`,
        cookies: { 'login#a#100': 'x', 'login#b#200': 'x' },
      });
      expect(setCookies).toHaveLength(1);
      expect(parseSetCookie(setCookies[0]!).attributes['max-age']).toBe('3600');
    });

    it('scopes evicted cookies to the root domain like the new cookie', async () => {
      const auth = createWristbandAuth(subdomainConfig());
      const { setCookies } = await runLogin(auth, platform, {
        url: 'https://acme.app.example.com/auth/login',
        cookies: { 'login#a#100': 'x', 'login#b#200': 'x', 'login#c#300': 'x' },
      });
      expect(setCookies.map((cookie) => parseSetCookie(cookie).attributes.domain)).toEqual([
        '.app.example.com',
        '.app.example.com',
      ]);
    });

    it('keeps existing query params on a custom application login page URL', async () => {
      const auth = createWristbandAuth(
        queryParamConfig({
          applicationAuthorizationRequestsEnabled: false,
          customApplicationLoginPageUrl: 'https://custom.example.com/signin?brand=x',
        })
      );
      const { location, setCookies } = await runLogin(auth, platform, { url: LOGIN_URL });

      const url = new URL(location);
      expect(url.origin + url.pathname).toBe('https://custom.example.com/signin');
      expect(Object.fromEntries(url.searchParams)).toEqual({ brand: 'x', client_id: 'client-id' });
      expect(setCookies).toEqual([]);
    });

    it('omits state on the app-level login page when return_url exceeds 512 characters', async () => {
      const auth = createWristbandAuth(queryParamConfig({ applicationAuthorizationRequestsEnabled: false }));
      const atLimit = await runLogin(auth, platform, { url: `${LOGIN_URL}?return_url=${'a'.repeat(512)}` });
      const overLimit = await runLogin(auth, platform, { url: `${LOGIN_URL}?return_url=${'a'.repeat(513)}` });
      expect(new URL(atLimit.location).searchParams.get('state')).toBe('a'.repeat(512));
      expect(new URL(overLimit.location).searchParams.has('state')).toBe(false);
    });

    it('rejects a duplicate login_hint even on the app-level login page path (v5 ignores it there)', async () => {
      const auth = createWristbandAuth(queryParamConfig({ applicationAuthorizationRequestsEnabled: false }));
      await expect(runLogin(auth, platform, { url: `${LOGIN_URL}?login_hint=a&login_hint=b` })).rejects.toThrow(
        new TypeError('More than one [login_hint] query parameter was encountered')
      );
    });

    it('ignores the subdomain of a host that is not directly under the root domain', async () => {
      const auth = createWristbandAuth(subdomainConfig());
      const { location } = await runLogin(auth, platform, { url: 'https://a.b.app.example.com/auth/login' });
      expect(new URL(location).host).toBe(VANITY_DOMAIN);
    });

    it('fails at login, like v5, when clientSecret is under 32 chars and no loginStateSecret is set', async () => {
      const auth = createWristbandAuth(queryParamConfig({ clientSecret: 'short-secret' }));
      await expect(runLogin(auth, platform, { url: `${LOGIN_URL}?tenant_name=acme` })).rejects.toThrow(
        new TypeError(
          'The [loginStateSecret] config is required when the [clientSecret] is shorter than 32 characters.'
        )
      );
    });

    it('still allows refresh and logout with a short clientSecret, so apps that never log in keep working', async () => {
      const auth = createWristbandAuth(queryParamConfig({ clientSecret: 'short-secret' }));
      await expect(auth.refreshTokenIfExpired('rt', Date.now() + 60_000)).resolves.toBeNull();
      await expect(
        runLogout(auth, platform, { url: 'https://app.example.com/auth/logout?tenant_name=acme' })
      ).resolves.toBeTruthy();
    });

    // Fixed here, still present in v5: v5 interpolates tenant_name into the Authorize URL host unvalidated, so
    // `?tenant_name=evil.com%23` redirects to https://evil.com (open redirect).
    it('only redirects to hosts under the Wristband vanity domain', async () => {
      const auth = createWristbandAuth(queryParamConfig());
      const { location } = await runLogin(auth, platform, { url: `${LOGIN_URL}?tenant_name=evil.com%23` });
      expect(new URL(location).hostname.endsWith(VANITY_DOMAIN)).toBe(true);
    });
  });

  describe('callback', () => {
    it('throws a TypeError for an empty state param (v5 Pages Router behavior)', async () => {
      const auth = createWristbandAuth(queryParamConfig());
      await expect(runCallback(auth, platform, { url: `${CALLBACK_URL}&state=&code=abc` })).rejects.toThrow(
        new TypeError('Invalid query parameter [state] passed from Wristband during callback')
      );
    });

    it('treats an empty login state cookie value as invalid and clears it (v5 App Router behavior)', async () => {
      const auth = createWristbandAuth(queryParamConfig());
      const { callbackRequest, cookieName } = await loginForCallback(
        auth,
        platform,
        { url: `${LOGIN_URL}?tenant_name=acme` },
        CALLBACK_URL
      );
      const result = await runCallback(auth, platform, { ...callbackRequest, cookies: { [cookieName]: '' } });

      expect(result.type).toBe('redirect_required');
      expect(result).toMatchObject({ reason: 'invalid_login_state' });
      expect(result.setCookies.map(parseSetCookie).map((c) => [c.name, c.attributes['max-age']])).toEqual([
        [cookieName, '0'],
      ]);
    });

    it('appends tenant_custom_domain to a loginUrl that already has a query string', async () => {
      const auth = createWristbandAuth(queryParamConfig({ loginUrl: 'https://app.example.com/auth/login?x=1' }));
      const result = await runCallback(auth, platform, {
        url: `${CALLBACK_URL}&state=s&code=abc&tenant_custom_domain=auth.acme.com`,
      });
      expect(result.type).toBe('redirect_required');
      const url = new URL(result.location);
      expect(Object.fromEntries(url.searchParams)).toEqual({
        x: '1',
        tenant_name: 'acme',
        tenant_custom_domain: 'auth.acme.com',
      });
    });

    it.each([
      ['https:\\\\evil.com/x', undefined],
      ['https://app.example.com:8443/x', 'https://app.example.com:8443/x'],
      // Returned as given, like v5; the hostname still matched case-insensitively during validation.
      ['https://APP.example.com/x', 'https://APP.example.com/x'],
    ])('validates return URL %s', async (returnUrl, expected) => {
      const auth = createWristbandAuth(queryParamConfig());
      const { callbackRequest } = await loginForCallback(
        auth,
        platform,
        { url: `${LOGIN_URL}?tenant_name=acme` },
        CALLBACK_URL,
        { returnUrl }
      );
      const result = await runCallback(auth, platform, callbackRequest);
      expect(result.type).toBe('completed');
      expect(result.type === 'completed' ? result.callbackData.returnUrl : 'n/a').toBe(expected);
    });

    it('ignores an X-Forwarded-Proto value other than http/https', async () => {
      const auth = createWristbandAuth(queryParamConfig());
      const { callbackRequest } = await loginForCallback(
        auth,
        platform,
        { url: `${LOGIN_URL}?tenant_name=acme` },
        CALLBACK_URL,
        { returnUrl: 'https://app.example.com/x' }
      );
      const result = await runCallback(auth, platform, { ...callbackRequest, headers: { 'x-forwarded-proto': 'ftp' } });
      expect(result.type === 'completed' ? result.callbackData.returnUrl : 'n/a').toBe('https://app.example.com/x');
    });
  });

  describe('logout', () => {
    it('does not validate the tenant_custom_domain param when LogoutConfig already names the tenant', async () => {
      fetchMock = mockWristband({ validCustomDomains: ['auth.acme.com'] });
      const auth = createWristbandAuth(queryParamConfig());
      const { location } = await runLogout(
        auth,
        platform,
        { url: 'https://app.example.com/auth/logout?tenant_custom_domain=auth.acme.com' },
        { tenantName: 'cfg' }
      );
      expect(new URL(location).host).toBe(`cfg-${VANITY_DOMAIN}`);
      expect(fetchCallsTo(fetchMock, '/custom-domains/validate')).toHaveLength(0);
    });

    it('keeps existing query params on a custom application login page URL', async () => {
      const auth = createWristbandAuth(
        queryParamConfig({
          applicationAuthorizationRequestsEnabled: false,
          customApplicationLoginPageUrl: 'https://custom.example.com/signin?brand=x',
        })
      );
      const { location } = await runLogout(auth, platform, { url: 'https://app.example.com/auth/logout' });
      expect(Object.fromEntries(new URL(location).searchParams)).toEqual({ brand: 'x', client_id: 'client-id' });
    });

    it('ignores empty-string state and redirectUrl', async () => {
      const auth = createWristbandAuth(queryParamConfig());
      const { location } = await runLogout(
        auth,
        platform,
        { url: 'https://app.example.com/auth/logout?tenant_name=acme' },
        { state: '', redirectUrl: '' }
      );
      expect(location).toBe(`https://acme-${VANITY_DOMAIN}/api/v1/logout?client_id=client-id`);
    });

    // Fixed here, still present in v5: same unvalidated tenant_name interpolation as login. The invalid tenant name
    // is ignored, so logout falls back to the application's own Login Endpoint.
    it('never redirects to a host taken from an invalid tenant_name', async () => {
      const auth = createWristbandAuth(queryParamConfig());
      const { location } = await runLogout(auth, platform, {
        url: 'https://app.example.com/auth/logout?tenant_name=evil.com%2F',
      });
      expect(location).toBe('https://app.example.com/auth/login');
    });
  });

  describe('auto-configure', () => {
    it('does not retry a 4xx from the SDK configuration endpoint', async () => {
      fetchMock = mockWristband({ sdkConfiguration: { status: 404 } });
      const auth = createWristbandAuth({
        clientId: 'client-id',
        clientSecret: 'client-secret-that-is-at-least-32-chars',
        wristbandApplicationVanityDomain: VANITY_DOMAIN,
      });
      const error: unknown = await runLogin(auth, platform, { url: `${LOGIN_URL}?tenant_name=acme` }).catch(
        (e: unknown) => e
      );
      expect(error).toBeInstanceOf(WristbandError);
      expect((error as WristbandError).code).toBe('sdk_configuration_failed');
      expect(fetchCallsTo(fetchMock, '/sdk-configuration')).toHaveLength(1);
    });
  });
});

describe('refreshTokenIfExpired() v5 parity edge cases', () => {
  it('rejects a non-string refresh token with a TypeError (v5 wraps it as unexpected_error)', async () => {
    mockWristband();
    const auth = createWristbandAuth(queryParamConfig());
    await expect(auth.refreshTokenIfExpired(123 as unknown as string, Date.now() - 1000)).rejects.toThrow(
      new TypeError('Refresh token must be a valid string')
    );
  });

  it('omits refreshToken when the token response has none', async () => {
    const withoutRefresh = { access_token: 'a', expires_in: 1800, id_token: 'i', token_type: 'bearer' };
    mockWristband({ token: { status: 200, body: withoutRefresh } });
    const auth = createWristbandAuth(queryParamConfig());
    const result = await auth.refreshTokenIfExpired('rt', Date.now() - 1000);
    expect(result).not.toBeNull();
    expect(Object.keys(result!)).not.toContain('refreshToken');
  });

  it('falls back to the default description when error_description is not a string', async () => {
    mockWristband({ token: { status: 400, body: { error: 'invalid_request', error_description: 42 } } });
    const auth = createWristbandAuth(queryParamConfig());
    await expect(auth.refreshTokenIfExpired('rt', Date.now() - 1000)).rejects.toMatchObject({
      code: 'invalid_refresh_token',
      errorDescription: 'Invalid Refresh Token',
    });
  });

  it('succeeds after two transient 5xx failures', async () => {
    const fetchMock = mockWristband({
      token: [
        { status: 500 },
        { status: 503 },
        { status: 200, body: { access_token: 'a', expires_in: 1800, id_token: 'i', token_type: 'bearer' } },
      ],
    });
    const auth = createWristbandAuth(queryParamConfig());
    await expect(auth.refreshTokenIfExpired('rt', Date.now() - 1000)).resolves.toMatchObject({ accessToken: 'a' });
    expect(fetchCallsTo(fetchMock, '/oauth2/token')).toHaveLength(3);
  });
});
