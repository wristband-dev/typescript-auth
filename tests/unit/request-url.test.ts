import { describe, expect, it } from 'vitest';

import { WristbandError } from '../../src/errors';
import { fromNodeRequest, fromWebRequest } from '../../src/http/request';
import { parseTenantSubdomain, resolveTenantName, toAbsoluteUrl, validateReturnUrl } from '../../src/utils/request-url';

function request(url: string, headers: Record<string, string> = {}) {
  return fromWebRequest(new Request(url, { headers }));
}

// A Node request with no Host header, so no request origin can be determined.
const noHostRequest = () => fromNodeRequest({ url: '/', headers: {} });

describe('parseTenantSubdomain', () => {
  it('returns an empty string when there is no host', () => {
    expect(parseTenantSubdomain(noHostRequest(), 'app.example.com', false)).toBe('');
  });

  it('returns the subdomain of the root domain', () => {
    expect(parseTenantSubdomain(request('https://acme.app.example.com/'), 'app.example.com', false)).toBe('acme');
  });

  it('ignores the port', () => {
    expect(parseTenantSubdomain(request('http://acme.lvh.me:6001/'), 'lvh.me', false)).toBe('acme');
  });

  it.each([
    ['the root domain itself', 'https://app.example.com/'],
    ['a different root domain', 'https://acme.other.com/'],
    ['a nested subdomain', 'https://x.acme.app.example.com/'],
  ])('returns an empty string for %s', (_, url) => {
    expect(parseTenantSubdomain(request(url), 'app.example.com', false)).toBe('');
  });

  it('uses X-Forwarded-Host only when proxy headers are trusted', () => {
    const proxied = request('http://internal:8080/', { 'x-forwarded-host': 'acme.app.example.com' });
    expect(parseTenantSubdomain(proxied, 'app.example.com', true)).toBe('acme');
    expect(parseTenantSubdomain(proxied, 'app.example.com', false)).toBe('');
  });
});

describe('resolveTenantName', () => {
  it('reads the subdomain when tenant subdomains are in use', () => {
    const req = request('https://acme.app.example.com/?tenant_name=other');
    expect(resolveTenantName(req, 'app.example.com', false)).toBe('acme');
  });

  it('reads the tenant_name query param when tenant subdomains are not in use', () => {
    expect(resolveTenantName(request('https://app.example.com/?tenant_name=acme'), '', false)).toBe('acme');
  });

  it('ignores a tenant_name that is not a valid DNS label', () => {
    expect(resolveTenantName(request('https://app.example.com/?tenant_name=evil.com%23'), '', false)).toBe('');
  });

  it('throws when the tenant_name query param is repeated', () => {
    expect(() => resolveTenantName(request('https://app.example.com/?tenant_name=a&tenant_name=b'), '', false)).toThrow(
      new TypeError('More than one [tenant_name] query parameter was encountered')
    );
  });
});

describe('toAbsoluteUrl', () => {
  it('resolves a path against the request origin', () => {
    expect(toAbsoluteUrl(request('https://acme.app.example.com/auth/callback'), '/home?tab=1', false)).toBe(
      'https://acme.app.example.com/home?tab=1'
    );
  });

  it('returns an absolute URL unchanged', () => {
    expect(toAbsoluteUrl(request('https://app.example.com/'), 'https://other.example.com/x', false)).toBe(
      'https://other.example.com/x'
    );
  });

  it('throws for a path when there is no host, but still accepts an absolute URL', () => {
    expect(() => toAbsoluteUrl(noHostRequest(), '/home', false)).toThrow(TypeError);
    expect(toAbsoluteUrl(noHostRequest(), 'https://app.example.com/home', false)).toBe('https://app.example.com/home');
  });

  it('uses the forwarded host and protocol behind a trusted proxy', () => {
    const proxied = request('http://internal:8080/', {
      'x-forwarded-host': 'acme.app.example.com',
      'x-forwarded-proto': 'https',
    });
    expect(toAbsoluteUrl(proxied, '/home', true)).toBe('https://acme.app.example.com/home');
  });
});

describe('validateReturnUrl', () => {
  const options = {
    applicationAuthorizationRequestsEnabled: false,
    rootDomain: '',
    tenantName: 'acme',
    trustProxyHeaders: false,
  };

  it('throws when there is no tenant name', () => {
    expect(() =>
      validateReturnUrl(request('https://app.example.com/'), '/home', { ...options, tenantName: '' })
    ).toThrow(new WristbandError('missing_tenant_name', 'Tenant name is required to validate returnUrl'));
  });

  it('returns undefined when there is no host to compare against', () => {
    expect(validateReturnUrl(noHostRequest(), '/home', options)).toBeUndefined();
  });

  it('returns undefined for a malformed return URL', () => {
    expect(validateReturnUrl(request('https://app.example.com/'), 'https://[bad/home', options)).toBeUndefined();
  });

  it('returns undefined when there is no return URL', () => {
    expect(validateReturnUrl(request('https://app.example.com/'), undefined, options)).toBeUndefined();
  });

  it.each([
    ['a relative path, kept relative', '/settings?tab=1', '/settings?tab=1'],
    ['a URL on the request host', 'https://app.example.com/settings', 'https://app.example.com/settings'],
    ['another host', 'https://evil.example/settings', undefined],
    ['a protocol-relative URL to another host', '//evil.example/settings', undefined],
    ['a backslash trick to another host', '/\\evil.example/settings', undefined],
    ['a protocol downgrade', 'http://app.example.com/settings', undefined],
    ['a javascript URL', 'javascript:alert(1)', undefined],
  ])('handles %s', (_, returnUrl, expected) => {
    expect(validateReturnUrl(request('https://app.example.com/auth/callback'), returnUrl, options)).toBe(expected);
  });

  describe('with tenant subdomains', () => {
    const subdomainOptions = { ...options, rootDomain: 'app.example.com' };
    const callbackRequest = request('https://acme.app.example.com/auth/callback');

    it('allows the tenant subdomain and the root domain', () => {
      expect(validateReturnUrl(callbackRequest, 'https://acme.app.example.com/home', subdomainOptions)).toBe(
        'https://acme.app.example.com/home'
      );
      expect(validateReturnUrl(callbackRequest, 'https://app.example.com/home', subdomainOptions)).toBe(
        'https://app.example.com/home'
      );
    });

    it('rejects another tenant subdomain', () => {
      expect(
        validateReturnUrl(callbackRequest, 'https://other.app.example.com/home', subdomainOptions)
      ).toBeUndefined();
    });

    it('rewrites a root-domain URL to the tenant subdomain when application authorization requests are enabled', () => {
      expect(
        validateReturnUrl(callbackRequest, 'https://app.example.com/home?tab=1', {
          ...subdomainOptions,
          applicationAuthorizationRequestsEnabled: true,
        })
      ).toBe('https://acme.app.example.com/home?tab=1');
    });
  });

  it('uses the forwarded host and protocol behind a trusted proxy', () => {
    const proxied = request('http://internal:8080/auth/callback', {
      'x-forwarded-host': 'app.example.com',
      'x-forwarded-proto': 'https',
    });
    expect(validateReturnUrl(proxied, 'https://app.example.com/home', { ...options, trustProxyHeaders: true })).toBe(
      'https://app.example.com/home'
    );
  });
});
