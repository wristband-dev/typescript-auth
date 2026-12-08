import { beforeEach, describe, expect, it } from 'vitest';

import { createWristbandAuth } from '../../src';
import { CookieCrypto } from '../../src/crypto/cookie-crypto';
import { queryParamConfig, subdomainConfig } from '../helpers/config';
import { CLIENT_ID, CLIENT_SECRET, fetchCallsTo, mockWristband, VANITY_DOMAIN } from '../helpers/mock-wristband';
import { createNodeRequest, MockNodeResponse, parseSetCookie, PLATFORMS, runLogin } from '../helpers/platform';

describe.each(PLATFORMS)('login() [%s]', (platform) => {
  let fetchMock: ReturnType<typeof mockWristband>;

  beforeEach(() => {
    fetchMock = mockWristband({ validCustomDomains: ['auth.acme.com'] });
  });

  describe('tenant resolution', () => {
    it('uses the tenant_name query param for the tenant-level Authorize Endpoint', async () => {
      const auth = createWristbandAuth(queryParamConfig());
      const { location } = await runLogin(auth, platform, {
        url: 'https://app.example.com/auth/login?tenant_name=acme',
      });

      const url = new URL(location);
      expect(url.origin).toBe(`https://acme-${VANITY_DOMAIN}`);
      expect(url.pathname).toBe('/api/v1/oauth2/authorize');
      expect(Object.fromEntries(url.searchParams)).toMatchObject({
        client_id: CLIENT_ID,
        redirect_uri: 'https://app.example.com/auth/callback',
        response_type: 'code',
        scope: 'openid offline_access email',
        code_challenge_method: 'S256',
      });
      expect(url.searchParams.get('state')).toMatch(/^[\w-]{43}$/);
      expect(url.searchParams.get('code_challenge')).toMatch(/^[\w-]{43}$/);
      expect(url.searchParams.get('nonce')).toMatch(/^[\w-]{43}$/);
    });

    it('uses the "." separator when an application custom domain is active', async () => {
      const auth = createWristbandAuth(queryParamConfig({ isApplicationCustomDomainActive: true }));
      const { location } = await runLogin(auth, platform, {
        url: 'https://app.example.com/auth/login?tenant_name=acme',
      });
      expect(new URL(location).host).toBe(`acme.${VANITY_DOMAIN}`);
    });

    it('parses the tenant from the subdomain when loginUrl has the {tenant_name} placeholder', async () => {
      const auth = createWristbandAuth(subdomainConfig());
      const { location } = await runLogin(auth, platform, {
        url: 'https://acme.app.example.com/auth/login?tenant_name=ignored',
      });
      expect(new URL(location).host).toBe(`acme-${VANITY_DOMAIN}`);
    });

    it('only trusts X-Forwarded-Host when trustProxyHeaders is enabled', async () => {
      const request = {
        url: 'http://internal:3000/auth/login',
        headers: { 'x-forwarded-host': 'globex.app.example.com, proxy.local' },
      };

      const untrusted = await runLogin(createWristbandAuth(subdomainConfig()), platform, request);
      expect(new URL(untrusted.location).host).toBe(VANITY_DOMAIN);

      const trusted = await runLogin(
        createWristbandAuth(subdomainConfig({ trustProxyHeaders: true })),
        platform,
        request
      );
      expect(new URL(trusted.location).host).toBe(`globex-${VANITY_DOMAIN}`);
    });

    it('prefers a verified tenant_custom_domain over the tenant name', async () => {
      const auth = createWristbandAuth(queryParamConfig());
      const { location } = await runLogin(auth, platform, {
        url: 'https://app.example.com/auth/login?tenant_name=acme&tenant_custom_domain=auth.acme.com',
      });
      expect(new URL(location).host).toBe('auth.acme.com');
      expect(fetchCallsTo(fetchMock, '/custom-domains/validate')).toHaveLength(1);
    });

    it('skips an unverified tenant_custom_domain and falls through to the tenant name', async () => {
      const auth = createWristbandAuth(queryParamConfig());
      const { location } = await runLogin(auth, platform, {
        url: 'https://app.example.com/auth/login?tenant_name=acme&tenant_custom_domain=evil.example',
      });
      expect(new URL(location).host).toBe(`acme-${VANITY_DOMAIN}`);
    });

    it.each([
      [{ defaultTenantCustomDomain: 'default.acme.com', defaultTenantName: 'acme' }, 'default.acme.com'],
      [{ defaultTenantName: 'acme' }, `acme-${VANITY_DOMAIN}`],
    ])('falls back to the LoginConfig defaults (%o)', async (config, expectedHost) => {
      const auth = createWristbandAuth(queryParamConfig());
      const { location } = await runLogin(auth, platform, { url: 'https://app.example.com/auth/login' }, config);
      expect(new URL(location).host).toBe(expectedHost);
    });
  });

  describe('no resolvable tenant', () => {
    it('uses the app-level Authorize Endpoint with a login state cookie by default', async () => {
      const auth = createWristbandAuth(queryParamConfig());
      const { location, setCookies } = await runLogin(auth, platform, { url: 'https://app.example.com/auth/login' });
      expect(location.startsWith(`https://${VANITY_DOMAIN}/api/v1/oauth2/authorize?`)).toBe(true);
      expect(setCookies).toHaveLength(1);
    });

    it('uses the app-level login page with the return URL as state when app-level requests are disabled', async () => {
      const auth = createWristbandAuth(queryParamConfig({ applicationAuthorizationRequestsEnabled: false }));
      const { location, setCookies } = await runLogin(auth, platform, {
        url: 'https://app.example.com/auth/login?return_url=%2Fsettings%3Ftab%3D1',
      });
      const url = new URL(location);
      expect(`${url.origin}${url.pathname}`).toBe(`https://${VANITY_DOMAIN}/login`);
      expect(url.searchParams.get('client_id')).toBe(CLIENT_ID);
      expect(url.searchParams.get('state')).toBe('/settings?tab=1');
      expect(setCookies).toEqual([]);
    });

    it('uses a custom application login page and omits a return URL longer than 512 characters', async () => {
      const auth = createWristbandAuth(
        queryParamConfig({
          applicationAuthorizationRequestsEnabled: false,
          customApplicationLoginPageUrl: 'https://app.example.com/discover?src=sdk',
        })
      );
      const { location } = await runLogin(
        auth,
        platform,
        { url: 'https://app.example.com/auth/login' },
        { returnUrl: `/${'a'.repeat(512)}` }
      );
      const url = new URL(location);
      expect(`${url.origin}${url.pathname}`).toBe('https://app.example.com/discover');
      expect(url.searchParams.get('src')).toBe('sdk');
      expect(url.searchParams.has('state')).toBe(false);
    });
  });

  describe('authorization params', () => {
    it('forwards login_hint and idp_hint and uses custom scopes', async () => {
      const auth = createWristbandAuth(queryParamConfig({ scopes: ['openid', 'roles'] }));
      const { location } = await runLogin(auth, platform, {
        url: 'https://app.example.com/auth/login?tenant_name=acme&login_hint=a%40b.com&idp_hint=google',
      });
      const params = new URL(location).searchParams;
      expect(params.get('login_hint')).toBe('a@b.com');
      expect(params.get('idp_hint')).toBe('google');
      expect(params.get('scope')).toBe('openid roles');
    });

    it.each(['tenant_name', 'tenant_custom_domain', 'login_hint', 'idp_hint', 'return_url'])(
      'throws a TypeError for duplicate %s query params',
      async (name) => {
        const auth = createWristbandAuth(queryParamConfig());
        await expect(
          runLogin(auth, platform, { url: `https://app.example.com/auth/login?${name}=a&${name}=b` })
        ).rejects.toThrow(new TypeError(`More than one [${name}] query parameter was encountered`));
      }
    );
  });

  describe('login state cookie', () => {
    it('stores the encrypted login state with secure cookie attributes and no-cache headers', async () => {
      const auth = createWristbandAuth(queryParamConfig());
      const { location, setCookies, cacheControl, pragma } = await runLogin(
        auth,
        platform,
        { url: 'https://app.example.com/auth/login?tenant_name=acme&return_url=%2Fdashboard' },
        { customState: { plan: 'pro' } }
      );

      expect(cacheControl).toBe('no-store');
      expect(pragma).toBe('no-cache');
      expect(setCookies).toHaveLength(1);

      const cookie = parseSetCookie(setCookies[0]!);
      const state = new URL(location).searchParams.get('state');
      expect(cookie.name).toMatch(new RegExp(`^login#${state}#\\d+$`));
      expect(cookie.attributes).toEqual({ path: '/', httponly: '', samesite: 'Lax', 'max-age': '3600', secure: '' });

      const loginState = await CookieCrypto.decrypt<Record<string, unknown>>(cookie.value, CLIENT_SECRET, 3600);
      expect(loginState).toMatchObject({
        state,
        redirectUri: 'https://app.example.com/auth/callback',
        returnUrl: '/dashboard',
        customState: { plan: 'pro' },
      });
    });

    it('prefers LoginConfig.returnUrl over the return_url query param', async () => {
      const auth = createWristbandAuth(queryParamConfig());
      const { setCookies } = await runLogin(
        auth,
        platform,
        { url: 'https://app.example.com/auth/login?tenant_name=acme&return_url=%2Fquery' },
        { returnUrl: '/config' }
      );
      const loginState = await CookieCrypto.decrypt<{ returnUrl: string }>(
        parseSetCookie(setCookies[0]!).value,
        CLIENT_SECRET,
        3600
      );
      expect(loginState.returnUrl).toBe('/config');
    });

    it('uses loginStateSecret when provided and omits Secure when secure cookies are disabled', async () => {
      const loginStateSecret = 'another-secret-that-is-at-least-32-characters';
      const auth = createWristbandAuth(queryParamConfig({ loginStateSecret, dangerouslyDisableSecureCookies: true }));
      const { setCookies } = await runLogin(auth, platform, {
        url: 'http://app.example.com/auth/login?tenant_name=acme',
      });
      const cookie = parseSetCookie(setCookies[0]!);
      expect(cookie.attributes).not.toHaveProperty('secure');
      await expect(CookieCrypto.decrypt(cookie.value, loginStateSecret, 3600)).resolves.toBeTruthy();
    });

    it('sets the root domain on the cookie when using tenant subdomains with app-level requests enabled', async () => {
      const auth = createWristbandAuth(subdomainConfig());
      const { setCookies } = await runLogin(auth, platform, { url: 'https://app.example.com/auth/login' });
      expect(parseSetCookie(setCookies[0]!).attributes.domain).toBe('.app.example.com');
    });

    it('does not set a cookie domain when app-level requests are disabled', async () => {
      const auth = createWristbandAuth(subdomainConfig({ applicationAuthorizationRequestsEnabled: false }));
      const { setCookies } = await runLogin(auth, platform, { url: 'https://acme.app.example.com/auth/login' });
      expect(parseSetCookie(setCookies[0]!).attributes).not.toHaveProperty('domain');
    });

    it('evicts the oldest cookie when the max of 3 login state cookies already exist', async () => {
      const auth = createWristbandAuth(queryParamConfig());
      const { setCookies } = await runLogin(auth, platform, {
        url: 'https://app.example.com/auth/login?tenant_name=acme',
        cookies: { 'login#c#300': 'x', 'login#a#100': 'x', 'login#b#200': 'x', other: 'keep' },
      });

      expect(setCookies).toHaveLength(2);
      const [evicted, created] = setCookies.map(parseSetCookie);
      expect([evicted!.name, evicted!.attributes['max-age']]).toEqual(['login#a#100', '0']);
      expect(created!.attributes['max-age']).toBe('3600');
    });

    it('throws a TypeError when customState makes the cookie too large', async () => {
      const auth = createWristbandAuth(queryParamConfig());
      await expect(
        runLogin(
          auth,
          platform,
          { url: 'https://app.example.com/auth/login?tenant_name=acme' },
          { customState: { blob: 'x'.repeat(5000) } }
        )
      ).rejects.toThrow(/exceeds 4kB/);
    });

    it('throws a TypeError when customState is not JSON-serializable', async () => {
      const auth = createWristbandAuth(queryParamConfig());
      await expect(
        runLogin(
          auth,
          platform,
          { url: 'https://app.example.com/auth/login?tenant_name=acme' },
          { customState: { big: 1n } }
        )
      ).rejects.toThrow('The [customState] value must be JSON-serializable.');
    });
  });

  describe('auto-configuration', () => {
    it('fetches the SDK configuration once and reuses it', async () => {
      const auth = createWristbandAuth({
        clientId: CLIENT_ID,
        clientSecret: CLIENT_SECRET,
        wristbandApplicationVanityDomain: VANITY_DOMAIN,
      });
      await runLogin(auth, platform, { url: 'https://app.example.com/auth/login?tenant_name=acme' });
      const { location } = await runLogin(auth, platform, {
        url: 'https://app.example.com/auth/login?tenant_name=acme',
      });
      expect(new URL(location).searchParams.get('redirect_uri')).toBe('https://app.example.com/auth/callback');
      expect(fetchCallsTo(fetchMock, '/sdk-configuration')).toHaveLength(1);
    });
  });
});

describe('login() [node only]', () => {
  it('appends to Set-Cookie headers the application already set', async () => {
    mockWristband();
    const auth = createWristbandAuth(queryParamConfig());
    const res = new MockNodeResponse();
    res.setHeader('Set-Cookie', 'app=1; Path=/');

    await auth.login(createNodeRequest({ url: 'https://app.example.com/auth/login?tenant_name=acme' }), res);

    const setCookies = res.getSetCookies();
    expect(setCookies[0]).toBe('app=1; Path=/');
    expect(setCookies).toHaveLength(2);
  });
});

describe('login() and logout() [node] no-cache headers on errors', () => {
  it('sets the no-cache headers when login throws', async () => {
    mockWristband();
    const auth = createWristbandAuth(queryParamConfig());
    const res = new MockNodeResponse();
    const req = createNodeRequest({ url: 'https://app.example.com/auth/login?tenant_name=a&tenant_name=b' });

    await expect(auth.login(req, res)).rejects.toThrow(TypeError);
    expect(res.getHeader('cache-control')).toBe('no-store');
    expect(res.getHeader('pragma')).toBe('no-cache');
    expect(res.getSetCookies()).toEqual([]);
  });

  it('sets the no-cache headers when logout throws', async () => {
    mockWristband();
    const auth = createWristbandAuth(queryParamConfig());
    const res = new MockNodeResponse();
    const req = createNodeRequest({ url: 'https://app.example.com/auth/logout' });

    await expect(auth.logout(req, res, { state: 'x'.repeat(513) })).rejects.toThrow(TypeError);
    expect(res.getHeader('cache-control')).toBe('no-store');
    expect(res.getHeader('pragma')).toBe('no-cache');
  });
});
