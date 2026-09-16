import http from 'http';
import type { AddressInfo } from 'net';

import { createWristbandAuth, WristbandError } from '../../src';

/**
 * Runtime integration tests that bypass node-mocks-http entirely:
 *
 * - A real Node `http.Server`, so the SDK sees genuine `IncomingMessage` / `ServerResponse` objects
 *   (no pre-parsed `req.query`, real header handling).
 * - Real Web Standard `Request` / `Response` objects.
 *
 * Every request is chosen so that no call to Wristband is made.
 */

const wristbandAuth = createWristbandAuth({
  clientId: 'test-client-id',
  clientSecret: 'test-client-secret',
  wristbandApplicationVanityDomain: 'auth.example.wristband.dev',
  autoConfigureEnabled: false,
  loginUrl: 'http://localhost/auth/login',
  redirectUri: 'http://localhost/auth/callback',
  loginStateSecret: 'a'.repeat(32),
});

describe('Runtime adapters', () => {
  describe('Node http.IncomingMessage / http.ServerResponse', () => {
    let server: http.Server;
    let baseUrl: string;

    beforeAll(async () => {
      server = http.createServer(async (req, res) => {
        try {
          const path = (req.url ?? '/').split('?')[0];
          if (path === '/auth/login') {
            const authorizeUrl = await wristbandAuth.login(req, res);
            res.writeHead(302, { location: authorizeUrl });
            res.end();
          } else if (path === '/auth/callback') {
            const result = await wristbandAuth.callback(req, res);
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(JSON.stringify(result));
          } else if (path === '/auth/logout') {
            const logoutUrl = await wristbandAuth.logout(req, res, { tenantName: 'acme' });
            res.writeHead(302, { location: logoutUrl });
            res.end();
          } else if (path === '/api/jwt') {
            const result = await wristbandAuth.authenticate(req, { authStrategies: ['JWT'] });
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(JSON.stringify(result));
          } else {
            res.writeHead(404);
            res.end();
          }
        } catch (error) {
          res.writeHead(500, { 'content-type': 'application/json' });
          res.end(
            JSON.stringify({
              message: (error as Error).message,
              isWristbandError: error instanceof WristbandError,
            })
          );
        }
      });
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });

    afterAll(async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    });

    const get = (path: string, headers: Record<string, string> = {}) =>
      fetch(`${baseUrl}${path}`, { headers, redirect: 'manual' });

    test('login() parses query params from the raw URL and writes the login state cookie', async () => {
      const response = await get('/auth/login?tenant_name=acme&return_url=%2Fdashboard');

      expect(response.status).toBe(302);
      const authorizeUrl = new URL(response.headers.get('location') ?? '');
      expect(authorizeUrl.host).toBe('acme-auth.example.wristband.dev');
      expect(authorizeUrl.pathname).toBe('/api/v1/oauth2/authorize');
      expect(authorizeUrl.searchParams.get('code_challenge_method')).toBe('S256');
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(response.headers.get('pragma')).toBe('no-cache');

      const state = authorizeUrl.searchParams.get('state') ?? '';
      const loginCookie = response.headers.getSetCookie().find((cookie) => cookie.startsWith(`login#${state}#`));
      expect(loginCookie).toMatch(/; HttpOnly; Path=\/; Max-Age=3600; SameSite=Lax; Secure$/);
    });

    test('login() redirects to the application login page when no tenant is present', async () => {
      const response = await get('/auth/login');

      expect(response.headers.get('location')).toBe(
        'https://auth.example.wristband.dev/login?client_id=test-client-id'
      );
    });

    test('login() rejects duplicate tenant_name query params like Express does', async () => {
      const response = await get('/auth/login?tenant_name=a&tenant_name=b');
      const body = await response.json();

      expect(response.status).toBe(500);
      expect(body.message).toBe('More than one [tenant_name] query parameter was encountered');
    });

    test('callback() requires a redirect when the login state cookie is missing', async () => {
      const response = await get('/auth/callback?state=abc&code=xyz&tenant_name=acme');
      const body = await response.json();

      expect(body).toEqual({
        type: 'redirect_required',
        reason: 'missing_login_state',
        redirectUrl: 'http://localhost/auth/login?tenant_name=acme',
      });
    });

    test('callback() clears the login state cookie and reports login_required', async () => {
      const loginResponse = await get('/auth/login?tenant_name=acme');
      const state = new URL(loginResponse.headers.get('location') ?? '').searchParams.get('state') ?? '';
      const loginCookie = loginResponse.headers.getSetCookie().find((cookie) => cookie.startsWith('login#')) ?? '';

      const response = await get(`/auth/callback?state=${state}&error=login_required&tenant_name=acme`, {
        cookie: loginCookie.split(';')[0],
      });
      const body = await response.json();

      expect(body.type).toBe('redirect_required');
      expect(body.reason).toBe('login_required');
      const cleared = response.headers
        .getSetCookie()
        .find((cookie) => cookie.startsWith(`login#${state}#`) && cookie.includes('Max-Age=0'));
      expect(cleared).toBeDefined();
    });

    test('logout() builds the tenant logout URL', async () => {
      const response = await get('/auth/logout');

      expect(response.headers.get('location')).toBe(
        'https://acme-auth.example.wristband.dev/api/v1/logout?client_id=test-client-id'
      );
    });

    test('authenticate() with JWT reports not_authenticated for missing or non-Bearer headers', async () => {
      expect(await (await get('/api/jwt')).json()).toEqual({ authenticated: false, reason: 'not_authenticated' });
      expect(await (await get('/api/jwt', { authorization: 'Basic abc' })).json()).toEqual({
        authenticated: false,
        reason: 'not_authenticated',
      });
    });
  });

  describe('Web Standard Request / Response', () => {
    test('login() reads the tenant from the URL and appends the login state cookie to the Response', async () => {
      const request = new Request('https://app.example.com/auth/login?tenant_name=acme');
      const response = new Response(null);

      const authorizeUrl = new URL(await wristbandAuth.login(request, response));

      expect(authorizeUrl.host).toBe('acme-auth.example.wristband.dev');
      expect(response.headers.get('cache-control')).toBe('no-store');
      const state = authorizeUrl.searchParams.get('state') ?? '';
      expect(response.headers.get('set-cookie')).toMatch(
        new RegExp(`^login#${state}#\\d+=.+; HttpOnly; Path=/; Max-Age=3600; SameSite=Lax; Secure$`)
      );
    });

    test('callback() reads cookies from the Request and clears the login state cookie on the Response', async () => {
      const loginRequest = new Request('https://app.example.com/auth/login?tenant_name=acme');
      const loginResponse = new Response(null);
      const state = new URL(await wristbandAuth.login(loginRequest, loginResponse)).searchParams.get('state') ?? '';
      const loginCookie = (loginResponse.headers.get('set-cookie') ?? '').split(';')[0];

      const request = new Request(
        `https://app.example.com/auth/callback?state=${state}&error=login_required&tenant_name=acme`,
        { headers: { cookie: loginCookie } }
      );
      const response = new Response(null);

      const result = await wristbandAuth.callback(request, response);

      expect(result).toEqual({
        type: 'redirect_required',
        reason: 'login_required',
        redirectUrl: 'http://localhost/auth/login?tenant_name=acme',
      });
      expect(response.headers.get('set-cookie')).toContain('Max-Age=0');
    });

    test('authenticate() with JWT reads the Authorization header from a Request', async () => {
      const request = new Request('https://app.example.com/api/orders', { headers: { authorization: 'Basic abc' } });

      const result = await wristbandAuth.authenticate(request, { authStrategies: ['JWT'] });

      expect(result).toEqual({ authenticated: false, reason: 'not_authenticated' });
    });

    test('authenticate() with SESSION and no session throws session_not_configured', async () => {
      const request = new Request('https://app.example.com/api/orders');

      await expect(
        wristbandAuth.authenticate(request, {
          authStrategies: ['SESSION'],
          sessionConfig: { sessionOptions: { secrets: 'b'.repeat(32) } },
        })
      ).rejects.toMatchObject({ name: 'WristbandError', code: 'session_not_configured' });
    });
  });
});
