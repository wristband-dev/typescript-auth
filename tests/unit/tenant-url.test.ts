import { describe, expect, it } from 'vitest';

import {
  deriveFallbackLoginUrl,
  deriveTenantRootDomain,
  isTenantPlaceholderPositionValid,
  toSafeDomainName,
  toSafeTenantName,
} from '../../src/utils/tenant-url';

describe('deriveFallbackLoginUrl', () => {
  it('removes the leading {tenant_name} label', () => {
    expect(deriveFallbackLoginUrl('https://{tenant_name}.app.example.com/auth/login')).toBe(
      'https://app.example.com/auth/login'
    );
  });

  it('keeps the port, path, and query', () => {
    expect(deriveFallbackLoginUrl('http://{tenant_name}.lvh.me:6001/auth/login?src=sdk')).toBe(
      'http://lvh.me:6001/auth/login?src=sdk'
    );
  });

  it.each(['https://app.example.com/auth/login', ''])('returns an empty string for %j', (loginUrl) => {
    expect(deriveFallbackLoginUrl(loginUrl)).toBe('');
  });
});

describe('deriveTenantRootDomain', () => {
  it('returns the hostname without the tenant label or port', () => {
    expect(deriveTenantRootDomain('https://{tenant_name}.app.example.com:3000/auth/login')).toBe('app.example.com');
  });

  it('lowercases the root domain', () => {
    expect(deriveTenantRootDomain('https://{tenant_name}.App.Example.COM/auth/login')).toBe('app.example.com');
  });

  it('returns an empty string when the login URL has no placeholder', () => {
    expect(deriveTenantRootDomain('https://app.example.com/auth/login')).toBe('');
  });
});

describe('isTenantPlaceholderPositionValid', () => {
  it.each([
    'https://app.example.com/auth/login',
    'https://{tenant_name}.app.example.com/auth/login',
    'http://{tenant_name}.lvh.me:6001/auth/login',
  ])('accepts %s', (url) => {
    expect(isTenantPlaceholderPositionValid(url)).toBe(true);
  });

  it.each([
    'https://app.{tenant_name}.example.com/auth/login',
    'https://app.example.com/{tenant_name}/login',
    'https://{tenant_name}.{tenant_name}.example.com/auth/login',
    'https://{tenant_name}.app.example.com/{tenant_name}',
    'https://{tenant_name}-app.example.com/auth/login',
  ])('rejects %s', (url) => {
    expect(isTenantPlaceholderPositionValid(url)).toBe(false);
  });
});

describe('toSafeTenantName', () => {
  it.each(['acme', 'ACME', 'acme-corp', 'a', '1acme', 'a'.repeat(63)])('keeps %j', (value) => {
    expect(toSafeTenantName(value)).toBe(value);
  });

  it.each([
    undefined,
    '',
    'a'.repeat(64),
    '-acme',
    'acme-',
    'acme.com',
    'evil.com#',
    'acme corp',
    'acme_corp',
    'acme/x',
    'acme:443',
  ])('rejects %j', (value) => {
    expect(toSafeTenantName(value)).toBe('');
  });
});

describe('toSafeDomainName', () => {
  it.each(['acme.com', 'auth.acme.com', 'AUTH.Acme.COM', 'a-b.c-d.example.co.uk'])('keeps %j', (value) => {
    expect(toSafeDomainName(value)).toBe(value);
  });

  it.each([
    undefined,
    '',
    'acme',
    'acme.com:443',
    'acme.com/path',
    'user@acme.com',
    'acme.com#',
    '.acme.com',
    'acme.com.',
    'acme..com',
    '-acme.com',
    'acme_x.com',
    `${'a'.repeat(64)}.com`,
  ])('rejects %j', (value) => {
    expect(toSafeDomainName(value)).toBe('');
  });
});
