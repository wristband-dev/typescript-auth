import { describe, expect, it } from 'vitest';

import { parseCookieHeader } from '../../src/http/cookies';
import { parseTenantSubdomain } from '../../src/utils/request-url';
import {
  directOrigin,
  fromNodeRequest,
  fromWebRequest,
  isNodeRequest,
  isWebRequest,
  proxyHeadersOrigin,
} from '../../src/http/request';
import { createNodeRequest, createWebRequest } from '../helpers/platform';

describe('parseCookieHeader', () => {
  it('parses cookies, decoding values and keeping the first of duplicate names', () => {
    expect(parseCookieHeader('a=1; b=x%20y; c=has=equals; a=2; flag; =novalue')).toEqual({
      a: '1',
      b: 'x y',
      c: 'has=equals',
    });
  });

  it('keeps malformed percent-encoding as-is instead of throwing', () => {
    expect(parseCookieHeader('bad=%E0%A4%A; good=1')).toEqual({ bad: '%E0%A4%A', good: '1' });
  });

  it('returns an empty object for a missing header', () => {
    expect(parseCookieHeader(undefined)).toEqual({});
  });
});

describe('platform detection', () => {
  it('detects Node and Web requests', () => {
    const nodeRequest = createNodeRequest({ url: 'https://a.com/' });
    const webRequest = createWebRequest({ url: 'https://a.com/' });
    expect([isNodeRequest(nodeRequest), isWebRequest(nodeRequest)]).toEqual([true, false]);
    expect([isNodeRequest(webRequest), isWebRequest(webRequest)]).toEqual([false, true]);
  });
});

describe('Node request adapter', () => {
  it('reads query params, joined headers, cookie arrays, and the TLS socket', () => {
    const request = fromNodeRequest({
      url: '/cb?a=1&a=2',
      headers: { 'x-forwarded-host': ['one.com', 'two.com'], cookie: ['a=1', 'b=2'] },
      socket: { encrypted: true },
    } as never);
    expect(request.getQueryParams('a')).toEqual(['1', '2']);
    expect(request.getHeader('X-Forwarded-Host')).toBe('one.com,two.com');
    expect(request.getCookies()).toEqual({ a: '1', b: '2' });
    expect(request.getConnectionProtocol()).toBe('https');
  });

  it('handles a missing url and a plain HTTP socket', () => {
    const request = fromNodeRequest({ headers: {} });
    expect(request.getQueryParams('a')).toEqual([]);
    expect(request.getConnectionProtocol()).toBe('http');
    expect(directOrigin(request).host).toBe('');
  });
});

describe('Web request adapter', () => {
  it('falls back to the request URL host when there is no Host header', () => {
    const request = fromWebRequest(new Request('https://app.example.com:8443/cb'));
    expect(directOrigin(request)).toEqual({ host: 'app.example.com:8443', protocol: 'https' });
  });

  it('prefers the Host header over the request URL', () => {
    const request = fromWebRequest(new Request('http://localhost:3000/cb', { headers: { host: 'app.example.com' } }));
    expect(directOrigin(request)).toEqual({ host: 'app.example.com', protocol: 'http' });
  });
});

describe('request protocol', () => {
  it.each([
    ['HTTPS, http', 'https'],
    ['ftp', 'http'],
  ])('uses X-Forwarded-Proto %j when it is http or https', (forwardedProto, expected) => {
    const request = fromWebRequest(new Request('http://a.com/', { headers: { 'x-forwarded-proto': forwardedProto } }));
    expect(directOrigin(request).protocol).toBe(expected);
    expect(proxyHeadersOrigin(request).protocol).toBe(expected);
  });

  it('falls back to the connection protocol when X-Forwarded-Proto is missing', () => {
    const request = fromNodeRequest({ url: '/', headers: { host: 'a.com' }, socket: { encrypted: true } } as never);
    expect(directOrigin(request).protocol).toBe('https');
    expect(proxyHeadersOrigin(request).protocol).toBe('https');
  });
});

describe('request host', () => {
  const proxied = () =>
    fromWebRequest(
      new Request('http://internal:8080/', {
        headers: { host: 'internal:8080', 'x-forwarded-host': 'acme.app.example.com, proxy.local' },
      })
    );

  it('ignores X-Forwarded-Host by default', () => {
    expect(directOrigin(proxied()).host).toBe('internal:8080');
  });

  it('uses the first X-Forwarded-Host value when proxy headers are trusted', () => {
    expect(proxyHeadersOrigin(proxied()).host).toBe('acme.app.example.com');
  });

  it('falls back to the Host header, then the request URL, when proxy headers are trusted', () => {
    const withHost = fromNodeRequest({ url: '/', headers: { host: 'app.example.com', 'x-forwarded-host': '' } });
    expect(proxyHeadersOrigin(withHost).host).toBe('app.example.com');
    expect(proxyHeadersOrigin(fromWebRequest(new Request('http://localhost:3000/cb'))).host).toBe('localhost:3000');
  });
});

describe('host resolution edge cases', () => {
  it('uses the HTTP/2 :authority pseudo-header when there is no Host header', () => {
    const request = fromNodeRequest({ url: '/', headers: { ':authority': 'acme.app.example.com' } });
    expect(directOrigin(request).host).toBe('acme.app.example.com');
  });

  it('falls back to a localhost Web request URL', () => {
    expect(directOrigin(fromWebRequest(new Request('http://localhost:3000/cb'))).host).toBe('localhost:3000');
  });

  it('matches tenant subdomains case-insensitively', () => {
    expect(parseTenantSubdomain('ACME.App.Example.COM:8080', 'app.example.com')).toBe('acme');
  });

  it('stores cookies named like Object.prototype members', () => {
    const cookies = parseCookieHeader('__proto__=a; constructor=b; toString=c');
    expect(Object.entries(cookies)).toEqual([
      ['__proto__', 'a'],
      ['constructor', 'b'],
      ['toString', 'c'],
    ]);
  });
});

describe('Node query params', () => {
  it('prefers req.query when a framework has parsed it, like the Next.js Pages Router', () => {
    const request = fromNodeRequest({
      url: '/auth/login',
      headers: {},
      query: { tenant_name: 'acme', login_hint: ['a', 'b'] },
    } as never);
    expect(request.getQueryParams('tenant_name')).toEqual(['acme']);
    expect(request.getQueryParams('login_hint')).toEqual(['a', 'b']);
    expect(request.getQueryParams('missing')).toEqual([]);
  });

  it('rejects nested values from parsers like qs', () => {
    const request = fromNodeRequest({ url: '/', headers: {}, query: { tenant_name: { a: 'b' } } } as never);
    expect(() => request.getQueryParams('tenant_name')).toThrow(new TypeError('Invalid [tenant_name] query parameter'));
  });

  it('falls back to req.url when there is no parsed query', () => {
    const request = fromNodeRequest({ url: '/auth/login?tenant_name=acme', headers: {} });
    expect(request.getQueryParams('tenant_name')).toEqual(['acme']);
  });
});
