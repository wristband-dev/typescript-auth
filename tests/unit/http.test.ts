import { describe, expect, it } from 'vitest';

import { parseCookieHeader } from '../../src/http/cookies';
import {
  fromNodeRequest,
  fromWebRequest,
  getRequestHost,
  getRequestProtocol,
  isNodeRequest,
  isWebRequest,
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
    expect(getRequestHost(request, false)).toBe('');
  });
});

describe('Web request adapter', () => {
  it('falls back to the request URL host when there is no Host header', () => {
    const request = fromWebRequest(new Request('https://app.example.com:8443/cb'));
    expect(getRequestHost(request, false)).toBe('app.example.com:8443');
    expect(getRequestProtocol(request)).toBe('https');
  });

  it('prefers the Host header over the request URL', () => {
    const request = fromWebRequest(new Request('http://localhost:3000/cb', { headers: { host: 'app.example.com' } }));
    expect(getRequestHost(request, false)).toBe('app.example.com');
    expect(getRequestProtocol(request)).toBe('http');
  });
});

describe('getRequestProtocol', () => {
  it.each([
    ['HTTPS, http', 'https'],
    ['ftp', 'http'],
  ])('uses X-Forwarded-Proto %j when it is http or https', (forwardedProto, expected) => {
    const request = fromWebRequest(new Request('http://a.com/', { headers: { 'x-forwarded-proto': forwardedProto } }));
    expect(getRequestProtocol(request)).toBe(expected);
  });
});
