import { describe, expect, it } from 'vitest';

import { WristbandError } from '../../src/errors';
import type { Origin } from '../../src/http/request';
import { fromWebRequest } from '../../src/http/request';
import { parseTenantSubdomain, resolveTenantName, toAbsoluteUrl, validateReturnUrl } from '../../src/utils/request-url';

function request(url: string) {
  return fromWebRequest(new Request(url));
}

function origin(url: string): Origin {
  const { host, protocol } = new URL(url);
  return { host, protocol: protocol === 'https:' ? 'https' : 'http' };
}

// No request origin could be determined, e.g. a Node request with no Host header.
const noHostOrigin: Origin = { host: '', protocol: 'http' };

describe('parseTenantSubdomain', () => {
  it('returns an empty string when there is no host', () => {
    expect(parseTenantSubdomain('', 'app.example.com')).toBe('');
  });

  it('returns the subdomain of the root domain', () => {
    expect(parseTenantSubdomain('acme.app.example.com', 'app.example.com')).toBe('acme');
  });

  it('ignores the port', () => {
    expect(parseTenantSubdomain('acme.lvh.me:6001', 'lvh.me')).toBe('acme');
  });

  it.each([
    ['the root domain itself', 'app.example.com'],
    ['a different root domain', 'acme.other.com'],
    ['a nested subdomain', 'x.acme.app.example.com'],
  ])('returns an empty string for %s', (_, host) => {
    expect(parseTenantSubdomain(host, 'app.example.com')).toBe('');
  });
});

describe('resolveTenantName', () => {
  it('reads the subdomain when tenant subdomains are in use', () => {
    const url = 'https://acme.app.example.com/?tenant_name=other';
    expect(resolveTenantName(request(url), 'app.example.com', origin(url))).toBe('acme');
  });

  it('reads the subdomain from the origin, not the request URL', () => {
    const req = request('http://internal:8080/?tenant_name=other');
    expect(resolveTenantName(req, 'app.example.com', origin('https://acme.app.example.com'))).toBe('acme');
  });

  it('reads the tenant_name query param when tenant subdomains are not in use', () => {
    const url = 'https://app.example.com/?tenant_name=acme';
    expect(resolveTenantName(request(url), '', origin(url))).toBe('acme');
  });

  it('ignores a tenant_name that is not a valid DNS label', () => {
    const url = 'https://app.example.com/?tenant_name=evil.com%23';
    expect(resolveTenantName(request(url), '', origin(url))).toBe('');
  });

  it('throws when the tenant_name query param is repeated', () => {
    const url = 'https://app.example.com/?tenant_name=a&tenant_name=b';
    expect(() => resolveTenantName(request(url), '', origin(url))).toThrow(
      new TypeError('More than one [tenant_name] query parameter was encountered')
    );
  });
});

describe('toAbsoluteUrl', () => {
  it('resolves a path against the request origin', () => {
    expect(toAbsoluteUrl(origin('https://acme.app.example.com'), '/home?tab=1')).toBe(
      'https://acme.app.example.com/home?tab=1'
    );
  });

  it('returns an absolute URL unchanged', () => {
    expect(toAbsoluteUrl(origin('https://app.example.com'), 'https://other.example.com/x')).toBe(
      'https://other.example.com/x'
    );
  });

  it('throws for a path when there is no host, but still accepts an absolute URL', () => {
    expect(() => toAbsoluteUrl(noHostOrigin, '/home')).toThrow(TypeError);
    expect(toAbsoluteUrl(noHostOrigin, 'https://app.example.com/home')).toBe('https://app.example.com/home');
  });

  it('keeps the port of the origin', () => {
    expect(toAbsoluteUrl(origin('http://acme.lvh.me:6001'), '/home')).toBe('http://acme.lvh.me:6001/home');
  });
});

describe('validateReturnUrl', () => {
  const options = {
    applicationAuthorizationRequestsEnabled: false,
    rootDomain: '',
    tenantName: 'acme',
  };

  it('throws when there is no tenant name', () => {
    expect(() => validateReturnUrl(origin('https://app.example.com'), '/home', { ...options, tenantName: '' })).toThrow(
      new WristbandError('missing_tenant_name', 'Tenant name is required to validate returnUrl')
    );
  });

  it('returns undefined when there is no host to compare against', () => {
    expect(validateReturnUrl(noHostOrigin, '/home', options)).toBeUndefined();
  });

  it('returns undefined for a malformed return URL', () => {
    expect(validateReturnUrl(origin('https://app.example.com'), 'https://[bad/home', options)).toBeUndefined();
  });

  it('returns undefined when there is no return URL', () => {
    expect(validateReturnUrl(origin('https://app.example.com'), undefined, options)).toBeUndefined();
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
    expect(validateReturnUrl(origin('https://app.example.com'), returnUrl, options)).toBe(expected);
  });

  describe('with tenant subdomains', () => {
    const subdomainOptions = { ...options, rootDomain: 'app.example.com' };
    const callbackOrigin = origin('https://acme.app.example.com');

    it('allows the tenant subdomain and the root domain', () => {
      expect(validateReturnUrl(callbackOrigin, 'https://acme.app.example.com/home', subdomainOptions)).toBe(
        'https://acme.app.example.com/home'
      );
      expect(validateReturnUrl(callbackOrigin, 'https://app.example.com/home', subdomainOptions)).toBe(
        'https://app.example.com/home'
      );
    });

    it('rejects another tenant subdomain', () => {
      expect(validateReturnUrl(callbackOrigin, 'https://other.app.example.com/home', subdomainOptions)).toBeUndefined();
    });

    it('rewrites a root-domain URL to the tenant subdomain when application authorization requests are enabled', () => {
      expect(
        validateReturnUrl(callbackOrigin, 'https://app.example.com/home?tab=1', {
          ...subdomainOptions,
          applicationAuthorizationRequestsEnabled: true,
        })
      ).toBe('https://acme.app.example.com/home?tab=1');
    });
  });

  it('handles an IPv6 origin with a port', () => {
    expect(validateReturnUrl(origin('http://[::1]:3000'), 'http://[::1]:3000/home', options)).toBe(
      'http://[::1]:3000/home'
    );
  });
});
