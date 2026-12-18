import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createWristbandAuth, WristbandError } from '../../src';
import { FetchError } from '../../src/errors';
import { queryParamConfig, subdomainConfig } from '../helpers/config';
import { fetchCallsTo, mockWristband, TOKEN_RESPONSE } from '../helpers/mock-wristband';
import {
  createNodeRequest,
  createWebRequest,
  loginForCallback,
  MockNodeResponse,
  parseSetCookie,
  PLATFORMS,
  runCallback,
} from '../helpers/platform';

const LOGIN_URL = 'https://app.example.com/auth/login';
const CALLBACK_URL = 'https://app.example.com/auth/callback?tenant_name=acme';

describe.each(PLATFORMS)('callback() [%s]', (platform) => {
  beforeEach(() => {
    mockWristband({ validCustomDomains: ['auth.acme.com'] });
  });

  it('completes and returns callback data, clearing the login state cookie', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    const auth = createWristbandAuth(queryParamConfig());
    const { callbackRequest, cookieName } = await loginForCallback(
      auth,
      platform,
      { url: `${LOGIN_URL}?tenant_name=acme` },
      CALLBACK_URL,
      { customState: { plan: 'pro' } }
    );

    const result = await runCallback(auth, platform, callbackRequest);

    expect(result.type).toBe('completed');
    if (result.type !== 'completed') {
      return;
    }
    expect(result.callbackData).toEqual({
      accessToken: 'access-token',
      customState: { plan: 'pro' },
      expiresAt: 1_000_000 + (1800 - 60) * 1000,
      expiresIn: 1800 - 60,
      idToken: 'id-token',
      refreshToken: 'refresh-token',
      tenantName: 'acme',
      userinfo: {
        userId: 'user-1',
        tenantId: 'tenant-1',
        applicationId: 'app-1',
        identityProviderName: 'Wristband',
        email: 'user@example.com',
        emailVerified: true,
        roles: [{ id: 'role-1', name: 'app:app:admin', displayName: 'Admin' }],
        customClaims: { plan: 'pro' },
        fullName: undefined,
        givenName: undefined,
        familyName: undefined,
        middleName: undefined,
        nickname: undefined,
        displayName: undefined,
        pictureUrl: undefined,
        gender: undefined,
        birthdate: undefined,
        timeZone: undefined,
        locale: undefined,
        updatedAt: undefined,
        phoneNumber: undefined,
        phoneNumberVerified: undefined,
      },
    });
    expect(result.cacheControl).toBe('no-store');
    expect(result.pragma).toBe('no-cache');

    const [cleared] = result.setCookies.map(parseSetCookie);
    expect(result.setCookies).toHaveLength(1);
    expect(cleared!.name).toBe(cookieName);
    expect(cleared!.value).toBe('');
    expect(cleared!.attributes['max-age']).toBe('0');
    expect(cleared!.attributes).not.toHaveProperty('expires');
  });

  it('applies tokenExpirationBuffer and includes a verified tenant custom domain', async () => {
    const auth = createWristbandAuth(queryParamConfig({ tokenExpirationBuffer: 0 }));
    const { callbackRequest } = await loginForCallback(
      auth,
      platform,
      { url: `${LOGIN_URL}?tenant_name=acme` },
      `${CALLBACK_URL}&tenant_custom_domain=auth.acme.com`
    );
    const result = await runCallback(auth, platform, callbackRequest);
    expect(result.type === 'completed' && result.callbackData).toMatchObject({
      expiresIn: 1800,
      tenantCustomDomain: 'auth.acme.com',
    });
  });

  describe('redirect_required', () => {
    it('returns missing_login_state with the tenant login URL when there is no cookie', async () => {
      const auth = createWristbandAuth(queryParamConfig());
      const result = await runCallback(auth, platform, { url: `${CALLBACK_URL}&state=abc&code=xyz` });
      expect(result).toMatchObject({
        type: 'redirect_required',
        reason: 'missing_login_state',
        location: `${LOGIN_URL}?tenant_name=acme`,
        setCookies: [],
      });
    });

    it('includes a verified tenant_custom_domain in the login URL and builds it with URL encoding', async () => {
      const auth = createWristbandAuth(queryParamConfig({ loginUrl: `${LOGIN_URL}?src=a` }));
      const result = await runCallback(auth, platform, {
        url: 'https://app.example.com/auth/callback?tenant_name=acme&state=abc&tenant_custom_domain=auth.acme.com',
      });
      expect(result.location).toBe(`${LOGIN_URL}?src=a&tenant_name=acme&tenant_custom_domain=auth.acme.com`);
    });

    it('uses the tenant subdomain login URL when tenant subdomains are in use', async () => {
      const auth = createWristbandAuth(subdomainConfig());
      const result = await runCallback(auth, platform, {
        url: 'https://acme.app.example.com/auth/callback?state=abc',
      });
      expect(result.location).toBe('https://acme.app.example.com/auth/login');
    });

    it('returns invalid_login_state and clears a cookie that cannot be decrypted', async () => {
      const auth = createWristbandAuth(queryParamConfig());
      const result = await runCallback(auth, platform, {
        url: `${CALLBACK_URL}&state=abc&code=xyz`,
        cookies: { 'login#abc#1': 'tampered' },
      });
      expect(result).toMatchObject({ type: 'redirect_required', reason: 'invalid_login_state' });
      expect(parseSetCookie(result.setCookies[0]!).name).toBe('login#abc#1');
    });

    it('returns invalid_login_state when the cookie was encrypted with a different secret', async () => {
      const loginAuth = createWristbandAuth(
        queryParamConfig({ loginStateSecret: 'secret-one-that-is-at-least-32-characters' })
      );
      const { callbackRequest } = await loginForCallback(
        loginAuth,
        platform,
        { url: `${LOGIN_URL}?tenant_name=acme` },
        CALLBACK_URL
      );
      const callbackAuth = createWristbandAuth(
        queryParamConfig({ loginStateSecret: 'secret-two-that-is-at-least-32-characters' })
      );
      const result = await runCallback(callbackAuth, platform, callbackRequest);
      expect(result).toMatchObject({ type: 'redirect_required', reason: 'invalid_login_state' });
    });

    it('returns invalid_login_state when the decrypted state does not match the state param', async () => {
      const auth = createWristbandAuth(queryParamConfig());
      const { callbackRequest, cookieName } = await loginForCallback(
        auth,
        platform,
        { url: `${LOGIN_URL}?tenant_name=acme` },
        CALLBACK_URL
      );
      const cookieValue = callbackRequest.cookies![cookieName]!;
      const result = await runCallback(auth, platform, {
        url: `${CALLBACK_URL}&state=other&code=xyz`,
        cookies: { 'login#other#1': cookieValue },
      });
      expect(result).toMatchObject({ type: 'redirect_required', reason: 'invalid_login_state' });
    });

    it('returns login_required for a login_required error', async () => {
      const auth = createWristbandAuth(queryParamConfig());
      const { callbackRequest } = await loginForCallback(
        auth,
        platform,
        { url: `${LOGIN_URL}?tenant_name=acme` },
        `${CALLBACK_URL}&error=LOGIN_REQUIRED`
      );
      const url = new URL(callbackRequest.url);
      url.searchParams.delete('code');
      const result = await runCallback(auth, platform, { ...callbackRequest, url: url.toString() });
      expect(result).toMatchObject({ type: 'redirect_required', reason: 'login_required' });
    });

    it('returns invalid_grant when the token exchange is rejected', async () => {
      mockWristband({ token: { status: 400, body: { error: 'invalid_grant', error_description: 'expired' } } });
      const auth = createWristbandAuth(queryParamConfig());
      const { callbackRequest } = await loginForCallback(
        auth,
        platform,
        { url: `${LOGIN_URL}?tenant_name=acme` },
        CALLBACK_URL
      );
      const result = await runCallback(auth, platform, callbackRequest);
      expect(result).toMatchObject({ type: 'redirect_required', reason: 'invalid_grant' });
      expect(result.setCookies).toHaveLength(1);
    });
  });

  describe('errors', () => {
    it('throws a WristbandError for other Wristband errors', async () => {
      const auth = createWristbandAuth(queryParamConfig());
      const { callbackRequest } = await loginForCallback(
        auth,
        platform,
        { url: `${LOGIN_URL}?tenant_name=acme` },
        `${CALLBACK_URL}&error=access_denied&error_description=Denied`
      );
      const error: unknown = await runCallback(auth, platform, callbackRequest).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(WristbandError);
      expect(error).toMatchObject({ code: 'access_denied', errorDescription: 'Denied' });
    });

    async function callbackError(options: Parameters<typeof mockWristband>[0]) {
      const fetchMock = mockWristband(options);
      const auth = createWristbandAuth(queryParamConfig());
      const { callbackRequest } = await loginForCallback(
        auth,
        platform,
        { url: `${LOGIN_URL}?tenant_name=acme` },
        CALLBACK_URL
      );
      const error: unknown = await runCallback(auth, platform, callbackRequest).catch((e: unknown) => e);
      return { error, fetchMock };
    }

    it('throws unexpected_error when the token exchange fails with a non-grant error', async () => {
      const { error, fetchMock } = await callbackError({ token: { status: 401, body: { error: 'invalid_client' } } });

      expect(error).toBeInstanceOf(WristbandError);
      expect(error).toMatchObject({
        name: 'WristbandError',
        code: 'unexpected_error',
        message: 'Failed to exchange authorization code for tokens',
        errorDescription: 'Failed to exchange authorization code for tokens',
      });
      const { originalError } = error as WristbandError;
      expect(originalError).toBeInstanceOf(FetchError);
      expect((originalError as FetchError).response.status).toBe(401);
      // A 4xx response is not retried, and userinfo is never called.
      expect(fetchCallsTo(fetchMock, '/oauth2/token')).toHaveLength(1);
      expect(fetchCallsTo(fetchMock, '/oauth2/userinfo')).toHaveLength(0);
    });

    it('throws unexpected_error with the last 5xx response when the token exchange keeps failing', async () => {
      const { error, fetchMock } = await callbackError({ token: { status: 503 } });

      expect(error).toMatchObject({
        code: 'unexpected_error',
        errorDescription: 'Failed to exchange authorization code for tokens',
      });
      expect(((error as WristbandError).originalError as FetchError).response.status).toBe(503);
      expect(fetchCallsTo(fetchMock, '/oauth2/token')).toHaveLength(3);
    });

    it('throws unexpected_error when the userinfo request fails', async () => {
      const { error, fetchMock } = await callbackError({ userinfo: { status: 403, body: { error: 'forbidden' } } });

      expect(error).toBeInstanceOf(WristbandError);
      expect(error).toMatchObject({
        name: 'WristbandError',
        code: 'unexpected_error',
        message: 'Failed to fetch userinfo',
        errorDescription: 'Failed to fetch userinfo',
      });
      const { originalError } = error as WristbandError;
      expect(originalError).toBeInstanceOf(FetchError);
      expect((originalError as FetchError).response.status).toBe(403);
      expect(fetchCallsTo(fetchMock, '/oauth2/userinfo')).toHaveLength(1);
    });

    it('throws unexpected_error when the userinfo response is missing a required claim', async () => {
      const { error } = await callbackError({ userinfo: { status: 200, body: { sub: 'user-1' } } });

      expect(error).toMatchObject({ code: 'unexpected_error', errorDescription: 'Failed to fetch userinfo' });
      expect((error as WristbandError).originalError).toBeInstanceOf(TypeError);
    });

    it.each([
      ['missing state', `${CALLBACK_URL}&code=x`, '[state]'],
      ['duplicate state', `${CALLBACK_URL}&state=a&state=b`, '[state]'],
      ['duplicate code', `${CALLBACK_URL}&state=a&code=1&code=2`, '[code]'],
      ['duplicate error', `${CALLBACK_URL}&state=a&error=1&error=2`, '[error]'],
      [
        'duplicate error_description',
        `${CALLBACK_URL}&state=a&error_description=1&error_description=2`,
        '[error_description]',
      ],
      [
        'duplicate tenant_custom_domain',
        `${CALLBACK_URL}&state=a&tenant_custom_domain=1&tenant_custom_domain=2`,
        '[tenant_custom_domain]',
      ],
    ])('throws a TypeError for %s', async (_, url, param) => {
      const auth = createWristbandAuth(queryParamConfig());
      await expect(runCallback(auth, platform, { url })).rejects.toThrow(
        new TypeError(`Invalid query parameter ${param} passed from Wristband during callback`)
      );
    });

    it('throws a TypeError when there is no code and no error', async () => {
      const auth = createWristbandAuth(queryParamConfig());
      const { callbackRequest } = await loginForCallback(
        auth,
        platform,
        { url: `${LOGIN_URL}?tenant_name=acme` },
        CALLBACK_URL
      );
      const url = new URL(callbackRequest.url);
      url.searchParams.delete('code');
      await expect(runCallback(auth, platform, { ...callbackRequest, url: url.toString() })).rejects.toThrow(
        'Invalid query parameter [code] passed from Wristband during callback'
      );
    });

    it('throws missing_tenant_name when the tenant_name param is absent', async () => {
      const auth = createWristbandAuth(queryParamConfig());
      await expect(
        runCallback(auth, platform, { url: 'https://app.example.com/auth/callback?state=a' })
      ).rejects.toMatchObject({ code: 'missing_tenant_name' });
    });

    it('throws missing_tenant_subdomain when the host has no tenant subdomain', async () => {
      const auth = createWristbandAuth(subdomainConfig());
      await expect(
        runCallback(auth, platform, { url: 'https://app.example.com/auth/callback?state=a' })
      ).rejects.toMatchObject({ code: 'missing_tenant_subdomain' });
    });
  });

  describe('return URL validation', () => {
    async function callbackReturnUrl(
      config: Parameters<typeof queryParamConfig>[0],
      loginUrl: string,
      callbackUrl: string,
      returnUrl: string,
      headers: Record<string, string> = {}
    ): Promise<string | undefined> {
      const useSubdomains = config?.loginUrl?.includes('{tenant_name}');
      const auth = createWristbandAuth(useSubdomains ? subdomainConfig(config) : queryParamConfig(config));
      const { callbackRequest } = await loginForCallback(auth, platform, { url: loginUrl }, callbackUrl, {
        returnUrl,
      });
      const result = await runCallback(auth, platform, { ...callbackRequest, headers });
      return result.type === 'completed' ? result.callbackData.returnUrl : 'not-completed';
    }

    it.each([
      ['a relative path, kept relative (as in v5)', '/settings?tab=1', '/settings?tab=1'],
      ['an absolute URL on the request host', 'https://app.example.com/a', 'https://app.example.com/a'],
      ['an external host', 'https://evil.example/a', undefined],
      ['a protocol-relative external host', '//evil.example/a', undefined],
      ['a backslash external host', '/\\evil.example', undefined],
      ['an http downgrade', 'http://app.example.com/a', undefined],
      ['a javascript: URL', 'javascript:alert(1)', undefined],
    ])('query param mode: %s', async (_, returnUrl, expected) => {
      await expect(callbackReturnUrl({}, `${LOGIN_URL}?tenant_name=acme`, CALLBACK_URL, returnUrl)).resolves.toBe(
        expected
      );
    });

    it.each([
      ['the tenant host', 'https://acme.app.example.com/a', 'https://acme.app.example.com/a'],
      [
        'the root domain, rewritten to the tenant subdomain',
        'https://app.example.com/a?b=1',
        'https://acme.app.example.com/a?b=1',
      ],
      ['another tenant subdomain', 'https://globex.app.example.com/a', undefined],
    ])('subdomain mode: %s', async (_, returnUrl, expected) => {
      await expect(
        callbackReturnUrl(
          { loginUrl: 'https://{tenant_name}.app.example.com/auth/login' },
          'https://acme.app.example.com/auth/login',
          'https://acme.app.example.com/auth/callback',
          returnUrl
        )
      ).resolves.toBe(expected);
    });

    it('keeps a root-domain URL unchanged when app-level requests are disabled', async () => {
      await expect(
        callbackReturnUrl(
          {
            loginUrl: 'https://{tenant_name}.app.example.com/auth/login',
            applicationAuthorizationRequestsEnabled: false,
          },
          'https://acme.app.example.com/auth/login',
          'https://acme.app.example.com/auth/callback',
          'https://app.example.com/a'
        )
      ).resolves.toBe('https://app.example.com/a');
    });

    it('keeps a relative path relative behind a proxy that rewrites the Host header', async () => {
      // e.g. nginx's default: Host is the upstream, the public host is only in X-Forwarded-Host.
      const auth = createWristbandAuth(queryParamConfig());
      const { callbackRequest } = await loginForCallback(
        auth,
        platform,
        { url: `${LOGIN_URL}?tenant_name=acme` },
        'http://localhost:3000/auth/callback?tenant_name=acme',
        { returnUrl: '/settings' }
      );
      const result = await runCallback(auth, platform, {
        ...callbackRequest,
        headers: { 'x-forwarded-host': 'app.example.com', 'x-forwarded-proto': 'https' },
      });
      expect(result.type === 'completed' && result.callbackData.returnUrl).toBe('/settings');
    });

    it('uses X-Forwarded-Proto to determine the request protocol', async () => {
      await expect(
        callbackReturnUrl(
          {},
          `${LOGIN_URL}?tenant_name=acme`,
          CALLBACK_URL.replace('https', 'http'),
          'https://app.example.com/a',
          {
            'x-forwarded-proto': 'https',
          }
        )
      ).resolves.toBe('https://app.example.com/a');
    });

    it('validates against X-Forwarded-Host only when trustProxyHeaders is enabled', async () => {
      const callbackUrl = 'https://internal/auth/callback?tenant_name=acme';
      const returnUrl = 'https://app.example.com/a';
      const headers = { 'x-forwarded-host': 'app.example.com' };
      await expect(
        callbackReturnUrl({}, `${LOGIN_URL}?tenant_name=acme`, callbackUrl, returnUrl, headers)
      ).resolves.toBe(undefined);
      await expect(
        callbackReturnUrl({ trustProxyHeaders: true }, `${LOGIN_URL}?tenant_name=acme`, callbackUrl, returnUrl, headers)
      ).resolves.toBe(returnUrl);
    });
  });
});

describe('callback() [web only]', () => {
  beforeEach(() => {
    mockWristband();
  });

  async function webLogin() {
    const auth = createWristbandAuth(queryParamConfig());
    const { callbackRequest } = await loginForCallback(
      auth,
      'web',
      { url: `${LOGIN_URL}?tenant_name=acme` },
      CALLBACK_URL,
      {
        returnUrl: '/dashboard',
      }
    );
    return { auth, request: createWebRequest(callbackRequest) };
  }

  it('redirects to the URL from resolveRedirectUrl, resolving paths against the request origin', async () => {
    const { auth, request } = await webLogin();
    const resolver = vi.fn((_request: Request, data: { returnUrl?: string }) => data.returnUrl ?? '/home');

    const result = await auth.callback(request, resolver);

    expect(resolver).toHaveBeenCalledWith(request, expect.objectContaining({ tenantName: 'acme' }));
    expect(result.response.status).toBe(302);
    expect(result.response.headers.get('location')).toBe('https://app.example.com/dashboard');
  });

  it('accepts an async resolver and an absolute URL', async () => {
    const { auth, request } = await webLogin();
    const result = await auth.callback(request, () => Promise.resolve('https://other.example.com/welcome'));
    expect(result.response.headers.get('location')).toBe('https://other.example.com/welcome');
  });

  it('lets the application append cookies to the returned response', async () => {
    const { auth, request } = await webLogin();
    const { response } = await auth.callback(request, () => '/home');
    response.headers.append('Set-Cookie', 'session=abc; Path=/');
    expect(response.headers.getSetCookie()).toHaveLength(2);
  });

  it('does not call the resolver when a redirect is required', async () => {
    const auth = createWristbandAuth(queryParamConfig());
    const resolver = vi.fn(() => '/home');
    const result = await auth.callback(createWebRequest({ url: `${CALLBACK_URL}&state=abc` }), resolver);
    expect(result.type).toBe('redirect_required');
    expect(result.response.headers.get('location')).toBe(`${LOGIN_URL}?tenant_name=acme`);
    expect(resolver).not.toHaveBeenCalled();
  });

  it('throws when resolveRedirectUrl is not a function, before doing any work', async () => {
    const auth = createWristbandAuth(queryParamConfig());
    const fetchMock = mockWristband();
    // @ts-expect-error - testing runtime validation for JavaScript callers
    await expect(auth.callback(createWebRequest({ url: CALLBACK_URL }), '/home')).rejects.toThrow(
      new TypeError('resolveRedirectUrl must be a function')
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('throws when resolveRedirectUrl returns an empty value', async () => {
    const { auth, request } = await webLogin();
    await expect(auth.callback(request, () => '')).rejects.toThrow(
      new TypeError('resolveRedirectUrl must return a non-empty URL')
    );
  });
});

describe('callback() [node only]', () => {
  describe('when the callback throws', () => {
    async function nodeCallbackThatThrows(options: Parameters<typeof mockWristband>[0], callbackUrl: string) {
      mockWristband();
      const auth = createWristbandAuth(queryParamConfig());
      const { callbackRequest, cookieName } = await loginForCallback(
        auth,
        'node',
        { url: `${LOGIN_URL}?tenant_name=acme` },
        callbackUrl
      );
      mockWristband(options);
      const res = new MockNodeResponse();
      const error: unknown = await auth
        .callback(createNodeRequest(callbackRequest), res)
        .then(() => undefined)
        .catch((e: unknown) => e);
      return { error, res, cookieName };
    }

    it.each([
      [
        'Wristband returns an error other than login_required',
        {},
        `${CALLBACK_URL}&error=access_denied`,
        'access_denied',
      ],
      [
        'the token exchange fails',
        { token: { status: 401, body: { error: 'invalid_client' } } },
        CALLBACK_URL,
        'unexpected_error',
      ],
      [
        'the userinfo request fails',
        { userinfo: { status: 403, body: { error: 'forbidden' } } },
        CALLBACK_URL,
        'unexpected_error',
      ],
      [
        'Wristband cannot validate the tenant custom domain',
        { validate: { status: 503 } },
        `${CALLBACK_URL}&tenant_custom_domain=auth.acme.com`,
        'unexpected_error',
      ],
    ])(
      'still clears the login state cookie and sets no-cache headers when %s',
      async (_, options, callbackUrl, code) => {
        const { error, res, cookieName } = await nodeCallbackThatThrows(options, callbackUrl);

        expect(error).toBeInstanceOf(Error);
        if (code) {
          expect(error).toMatchObject({ code });
        }
        const [cleared] = res.getSetCookies().map(parseSetCookie);
        expect(cleared).toMatchObject({ name: cookieName, value: '', attributes: { 'max-age': '0' } });
        expect(res.getHeader('cache-control')).toBe('no-store');
        expect(res.getHeader('pragma')).toBe('no-cache');
      }
    );

    it('sets no-cache headers even when the error happens before the cookie is found', async () => {
      mockWristband();
      const auth = createWristbandAuth(queryParamConfig());
      const res = new MockNodeResponse();
      await expect(auth.callback(createNodeRequest({ url: CALLBACK_URL }), res)).rejects.toThrow(TypeError);
      expect(res.getSetCookies()).toEqual([]);
      expect(res.getHeader('cache-control')).toBe('no-store');
    });
  });

  it('returns redirectUrl but no response for redirect_required', async () => {
    mockWristband();
    const auth = createWristbandAuth(queryParamConfig());
    const result = await auth.callback(createNodeRequest({ url: `${CALLBACK_URL}&state=abc` }), new MockNodeResponse());
    expect(result).toEqual({
      type: 'redirect_required',
      reason: 'missing_login_state',
      redirectUrl: `${LOGIN_URL}?tenant_name=acme`,
    });
  });

  it('exposes TOKEN_RESPONSE fields on callbackData', async () => {
    mockWristband();
    const auth = createWristbandAuth(queryParamConfig());
    const { callbackRequest } = await loginForCallback(
      auth,
      'node',
      { url: `${LOGIN_URL}?tenant_name=acme` },
      CALLBACK_URL
    );
    const result = await auth.callback(createNodeRequest(callbackRequest), new MockNodeResponse());
    expect(result.type === 'completed' && result.callbackData.accessToken).toBe(TOKEN_RESPONSE.access_token);
  });
});
