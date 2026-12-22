import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { NodeRequest, RequestOrigin } from '../../src';
import { createWristbandAuth } from '../../src';
import { customOrigin, fromNodeRequest, fromWebRequest } from '../../src/http/request';
import { queryParamConfig, subdomainConfig } from '../helpers/config';
import { mockWristband, VANITY_DOMAIN } from '../helpers/mock-wristband';
import {
  createNodeRequest,
  createWebRequest,
  loginForCallback,
  MockNodeResponse,
  PLATFORMS,
  runCallback,
  runLogin,
  runLogout,
} from '../helpers/platform';

const HOST_ERROR = new TypeError(
  'The [resolveRequestOrigin] config must return a [host] with a hostname and optional port.'
);
const PROTOCOL_ERROR = new TypeError(
  'The [resolveRequestOrigin] config must return a [protocol] of "http" or "https".'
);

// Spoofed headers a client could send. The SDK must ignore all of them when resolveRequestOrigin is set.
const SPOOFED_HEADERS = { 'x-forwarded-host': 'evil.app.example.com', 'x-forwarded-proto': 'http' };

// The internal URL a request has behind a proxy. Its host is never the public one.
const INTERNAL_LOGIN_URL = 'http://internal:3000/auth/login';

describe('customOrigin', () => {
  const webRequest = () => fromWebRequest(new Request('http://internal:3000/'));

  it('passes the original request object and returns the host and protocol', () => {
    const resolver = vi.fn(() => ({ host: 'acme.app.example.com', protocol: 'https' }));
    const nodeRequest = { url: '/', headers: {} };
    const rawWebRequest = new Request('http://internal:3000/');

    expect(customOrigin(resolver)(fromNodeRequest(nodeRequest))).toEqual({
      host: 'acme.app.example.com',
      protocol: 'https',
    });
    expect(customOrigin(resolver)(fromWebRequest(rawWebRequest))).toEqual({
      host: 'acme.app.example.com',
      protocol: 'https',
    });
    expect(resolver.mock.calls).toEqual([[nodeRequest], [rawWebRequest]]);
  });

  it('only returns the host and protocol', () => {
    const resolver = () => ({ host: 'app.example.com', protocol: 'http', extra: 'ignored' });
    expect(customOrigin(resolver)(webRequest())).toEqual({ host: 'app.example.com', protocol: 'http' });
  });

  it.each(['app.example.com:8443', 'localhost:3000', '[::1]:3000', '10.0.0.5'])('accepts the host %j', (host) => {
    expect(customOrigin(() => ({ host, protocol: 'https' }))(webRequest()).host).toBe(host);
  });

  it.each([
    ['an empty host', ''],
    ['a host with a space', 'app example.com'],
    ['a host with a path', 'evil.com/app.example.com'],
    ['a host with a query', 'evil.com?app.example.com'],
    ['a host with a fragment', 'evil.com#app.example.com'],
    ['a host with credentials', 'user@evil.com'],
    ['a host with a backslash', 'evil.com\\app.example.com'],
    ['a non-string host', 123],
    ['a missing host', undefined],
  ])('throws for %s', (_, host) => {
    const resolver = () => ({ host, protocol: 'https' }) as unknown as RequestOrigin;
    expect(() => customOrigin(resolver)(webRequest())).toThrow(HOST_ERROR);
  });

  it.each([
    ['a trailing colon', 'https:'],
    ['uppercase', 'HTTPS'],
    ['another protocol', 'ftp'],
    ['an empty protocol', ''],
    ['a missing protocol', undefined],
  ])('throws for a protocol with %s', (_, protocol) => {
    const resolver = () => ({ host: 'app.example.com', protocol }) as unknown as RequestOrigin;
    expect(() => customOrigin(resolver)(webRequest())).toThrow(PROTOCOL_ERROR);
  });

  it.each([
    ['undefined', undefined],
    ['null', null],
    ['a string', 'https://app.example.com'],
  ])('throws when it returns %s', (_, value) => {
    const resolver = () => value as unknown as RequestOrigin;
    expect(() => customOrigin(resolver)(webRequest())).toThrow(HOST_ERROR);
  });

  it('lets errors from the function through unchanged', () => {
    const error = new Error('no host');
    const resolver = () => {
      throw error;
    };
    expect(() => customOrigin(resolver)(webRequest())).toThrow(error);
  });
});

describe('resolveRequestOrigin config validation', () => {
  const resolver = () => ({ host: 'app.example.com', protocol: 'https' });

  it('throws when it is not a function', () => {
    expect(() =>
      createWristbandAuth(
        queryParamConfig({ resolveRequestOrigin: 'app.example.com' as unknown as () => RequestOrigin })
      )
    ).toThrow(new TypeError('The [resolveRequestOrigin] config must be a function.'));
  });

  it('throws when combined with trustProxyHeaders', () => {
    expect(() =>
      createWristbandAuth(queryParamConfig({ resolveRequestOrigin: resolver, trustProxyHeaders: true }))
    ).toThrow(new TypeError('The [resolveRequestOrigin] and [trustProxyHeaders] configs cannot be used together.'));
  });

  it('allows trustProxyHeaders set to false', () => {
    expect(() =>
      createWristbandAuth(queryParamConfig({ resolveRequestOrigin: resolver, trustProxyHeaders: false }))
    ).not.toThrow();
  });

  it('is not returned by getResolvedConfig()', async () => {
    mockWristband();
    const auth = createWristbandAuth(queryParamConfig({ resolveRequestOrigin: resolver }));
    expect(await auth.getResolvedConfig()).not.toHaveProperty('resolveRequestOrigin');
  });
});

describe.each(PLATFORMS)('resolveRequestOrigin [%s]', (platform) => {
  beforeEach(() => {
    mockWristband();
  });

  function originFrom(host: string, protocol = 'https') {
    return vi.fn((_request: NodeRequest | Request): RequestOrigin => ({ host, protocol }));
  }

  it('login() parses the tenant subdomain from the returned host and ignores the request headers', async () => {
    const resolveRequestOrigin = originFrom('acme.app.example.com');
    const auth = createWristbandAuth(subdomainConfig({ resolveRequestOrigin }));

    const { location } = await runLogin(auth, platform, { url: INTERNAL_LOGIN_URL, headers: SPOOFED_HEADERS });

    expect(new URL(location).host).toBe(`acme-${VANITY_DOMAIN}`);
    expect(resolveRequestOrigin).toHaveBeenCalledTimes(1);
  });

  it('receives the same request object passed to the SDK', async () => {
    const resolveRequestOrigin = originFrom('acme.app.example.com');
    const auth = createWristbandAuth(subdomainConfig({ resolveRequestOrigin }));
    const request = { url: INTERNAL_LOGIN_URL };

    if (platform === 'node') {
      const nodeRequest = createNodeRequest(request);
      await auth.login(nodeRequest, new MockNodeResponse());
      expect(resolveRequestOrigin).toHaveBeenCalledWith(nodeRequest);
    } else {
      const webRequest = createWebRequest(request);
      await auth.login(webRequest);
      expect(resolveRequestOrigin).toHaveBeenCalledWith(webRequest);
    }
  });

  it('callback() parses the tenant and validates the return URL against the returned origin', async () => {
    const resolveRequestOrigin = originFrom('acme.app.example.com');
    const auth = createWristbandAuth(subdomainConfig({ resolveRequestOrigin }));
    const { callbackRequest } = await loginForCallback(
      auth,
      platform,
      { url: INTERNAL_LOGIN_URL },
      'http://internal:3000/auth/callback',
      { returnUrl: 'https://acme.app.example.com/dashboard' }
    );
    resolveRequestOrigin.mockClear();

    const result = await runCallback(auth, platform, { ...callbackRequest, headers: SPOOFED_HEADERS });

    expect(result.type).toBe('completed');
    expect(result.type === 'completed' && result.callbackData.tenantName).toBe('acme');
    expect(result.type === 'completed' && result.callbackData.returnUrl).toBe('https://acme.app.example.com/dashboard');
    expect(resolveRequestOrigin).toHaveBeenCalledTimes(1);
  });

  it('callback() rejects a return URL on a host other than the returned one', async () => {
    const resolveRequestOrigin = originFrom('acme.app.example.com');
    const auth = createWristbandAuth(subdomainConfig({ resolveRequestOrigin }));
    const { callbackRequest } = await loginForCallback(
      auth,
      platform,
      { url: INTERNAL_LOGIN_URL },
      'http://internal:3000/auth/callback',
      { returnUrl: 'https://internal:3000/dashboard' }
    );

    const result = await runCallback(auth, platform, callbackRequest);

    expect(result.type === 'completed' && result.callbackData.returnUrl).toBeUndefined();
  });

  it('callback() rejects a return URL with a protocol other than the returned one', async () => {
    const resolveRequestOrigin = originFrom('acme.app.example.com', 'http');
    const auth = createWristbandAuth(subdomainConfig({ resolveRequestOrigin }));
    const { callbackRequest } = await loginForCallback(
      auth,
      platform,
      { url: INTERNAL_LOGIN_URL },
      'https://acme.app.example.com/auth/callback',
      { returnUrl: 'https://acme.app.example.com/dashboard' }
    );

    const result = await runCallback(auth, platform, { ...callbackRequest, headers: { 'x-forwarded-proto': 'https' } });

    expect(result.type === 'completed' && result.callbackData.returnUrl).toBeUndefined();
  });

  it('logout() parses the tenant subdomain from the returned host', async () => {
    const resolveRequestOrigin = originFrom('acme.app.example.com');
    const auth = createWristbandAuth(subdomainConfig({ resolveRequestOrigin }));

    const { location } = await runLogout(auth, platform, {
      url: 'http://internal:3000/auth/logout',
      headers: SPOOFED_HEADERS,
    });

    expect(new URL(location).host).toBe(`acme-${VANITY_DOMAIN}`);
    expect(resolveRequestOrigin).toHaveBeenCalledTimes(1);
  });

  it('login() rejects with a TypeError when the function returns an invalid origin', async () => {
    const auth = createWristbandAuth(
      queryParamConfig({ resolveRequestOrigin: originFrom('app.example.com', 'https:') })
    );
    await expect(runLogin(auth, platform, { url: `${INTERNAL_LOGIN_URL}?tenant_name=acme` })).rejects.toThrow(
      PROTOCOL_ERROR
    );
  });
});

describe('resolveRequestOrigin [web only]', () => {
  beforeEach(() => {
    mockWristband();
  });

  it('callback() builds an absolute redirect URL from the returned origin', async () => {
    const auth = createWristbandAuth(
      queryParamConfig({ resolveRequestOrigin: () => ({ host: 'app.example.com:8443', protocol: 'https' }) })
    );
    const { callbackRequest } = await loginForCallback(
      auth,
      'web',
      { url: `${INTERNAL_LOGIN_URL}?tenant_name=acme` },
      'http://internal:3000/auth/callback?tenant_name=acme'
    );

    const result = await runCallback(auth, 'web', { ...callbackRequest, headers: SPOOFED_HEADERS }, () => '/home');

    expect(result.location).toBe('https://app.example.com:8443/home');
  });
});
