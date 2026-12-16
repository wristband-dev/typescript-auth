import { describe, expect, it } from 'vitest';

import {
  createAuthorizationParams,
  getAppLevelAuthorizeUrl,
  getAppLevelLoginUrl,
  getLogoutPath,
  getTenantLevelAuthorizeUrl,
  withQueryParams,
} from '../../src/utils/wristband-urls';

const VANITY_DOMAIN = 'app-tenant.us.wristband.dev';

const authorizationConfig = {
  clientId: 'client-id',
  // RFC 7636 Appendix B example verifier and its S256 challenge.
  codeVerifier: 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk',
  idpHint: '',
  loginHint: '',
  redirectUri: 'https://app.example.com/auth/callback',
  scopes: ['openid', 'offline_access', 'email'],
  state: 'state-value',
};

describe('createAuthorizationParams', () => {
  it('builds the PKCE S256 authorization params', async () => {
    const params = await createAuthorizationParams(authorizationConfig);
    expect(params.get('client_id')).toBe('client-id');
    expect(params.get('redirect_uri')).toBe('https://app.example.com/auth/callback');
    expect(params.get('response_type')).toBe('code');
    expect(params.get('state')).toBe('state-value');
    expect(params.get('scope')).toBe('openid offline_access email');
    expect(params.get('code_challenge')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
    expect(params.get('code_challenge_method')).toBe('S256');
    expect(params.get('nonce')).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('omits login_hint and idp_hint when they are empty', async () => {
    const params = await createAuthorizationParams(authorizationConfig);
    expect(params.has('login_hint')).toBe(false);
    expect(params.has('idp_hint')).toBe(false);
  });

  it('includes login_hint and idp_hint when they are set', async () => {
    const params = await createAuthorizationParams({
      ...authorizationConfig,
      loginHint: 'user@example.com',
      idpHint: 'google',
    });
    expect(params.get('login_hint')).toBe('user@example.com');
    expect(params.get('idp_hint')).toBe('google');
  });

  it('generates a new nonce for each call', async () => {
    const first = await createAuthorizationParams(authorizationConfig);
    const second = await createAuthorizationParams(authorizationConfig);
    expect(first.get('nonce')).not.toBe(second.get('nonce'));
  });
});

describe('getAppLevelAuthorizeUrl', () => {
  it('builds the application-level Authorize Endpoint URL', () => {
    const params = new URLSearchParams({ client_id: 'client-id', state: 'abc' });
    expect(getAppLevelAuthorizeUrl(VANITY_DOMAIN, params)).toBe(
      `https://${VANITY_DOMAIN}/api/v1/oauth2/authorize?client_id=client-id&state=abc`
    );
  });
});

describe('getTenantLevelAuthorizeUrl', () => {
  const params = new URLSearchParams({ client_id: 'client-id' });
  const noTenant = {
    defaultTenantCustomDomain: '',
    defaultTenantName: '',
    isApplicationCustomDomainActive: false,
    tenantCustomDomain: '',
    tenantName: '',
  };

  it.each([
    [
      'the tenant_custom_domain param first',
      {
        tenantCustomDomain: 'auth.acme.com',
        tenantName: 'acme',
        defaultTenantCustomDomain: 'auth.default.com',
        defaultTenantName: 'default',
      },
      'auth.acme.com',
    ],
    [
      'the tenant name second',
      { tenantName: 'acme', defaultTenantCustomDomain: 'auth.default.com', defaultTenantName: 'default' },
      `acme-${VANITY_DOMAIN}`,
    ],
    [
      'the default tenant custom domain third',
      { defaultTenantCustomDomain: 'auth.default.com', defaultTenantName: 'default' },
      'auth.default.com',
    ],
    ['the default tenant name last', { defaultTenantName: 'default' }, `default-${VANITY_DOMAIN}`],
  ])('uses %s', (_, options, host) => {
    expect(getTenantLevelAuthorizeUrl(VANITY_DOMAIN, params, { ...noTenant, ...options })).toBe(
      `https://${host}/api/v1/oauth2/authorize?client_id=client-id`
    );
  });

  it('separates the tenant name with a dot when the application custom domain is active', () => {
    expect(
      getTenantLevelAuthorizeUrl('auth.example.com', params, {
        ...noTenant,
        isApplicationCustomDomainActive: true,
        tenantName: 'acme',
      })
    ).toBe('https://acme.auth.example.com/api/v1/oauth2/authorize?client_id=client-id');
  });
});

describe('getAppLevelLoginUrl', () => {
  it('uses the Wristband-hosted login page by default', () => {
    expect(getAppLevelLoginUrl(VANITY_DOMAIN, 'client-id', { customApplicationLoginPageUrl: '' })).toBe(
      `https://${VANITY_DOMAIN}/login?client_id=client-id`
    );
  });

  it('uses the custom application login page and keeps its existing query', () => {
    expect(
      getAppLevelLoginUrl(VANITY_DOMAIN, 'client-id', {
        customApplicationLoginPageUrl: 'https://app.example.com/discover?src=sdk',
      })
    ).toBe('https://app.example.com/discover?src=sdk&client_id=client-id');
  });

  it('passes the return URL as state', () => {
    expect(
      getAppLevelLoginUrl(VANITY_DOMAIN, 'client-id', {
        customApplicationLoginPageUrl: '',
        returnUrl: 'https://app.example.com/home?tab=1',
      })
    ).toBe(`https://${VANITY_DOMAIN}/login?client_id=client-id&state=https%3A%2F%2Fapp.example.com%2Fhome%3Ftab%3D1`);
  });

  it('keeps a return URL of exactly 512 characters', () => {
    const returnUrl = `https://app.example.com/${'a'.repeat(512 - 24)}`;
    expect(returnUrl).toHaveLength(512);
    const url = new URL(
      getAppLevelLoginUrl(VANITY_DOMAIN, 'client-id', { customApplicationLoginPageUrl: '', returnUrl })
    );
    expect(url.searchParams.get('state')).toBe(returnUrl);
  });

  it('drops a return URL longer than 512 characters', () => {
    const returnUrl = `https://app.example.com/${'a'.repeat(512 - 23)}`;
    expect(returnUrl).toHaveLength(513);
    expect(getAppLevelLoginUrl(VANITY_DOMAIN, 'client-id', { customApplicationLoginPageUrl: '', returnUrl })).toBe(
      `https://${VANITY_DOMAIN}/login?client_id=client-id`
    );
  });
});

describe('withQueryParams', () => {
  it('adds params and keeps the existing query and hash', () => {
    expect(withQueryParams('https://app.example.com/auth/login?src=sdk#top', { tenant_name: 'acme' })).toBe(
      'https://app.example.com/auth/login?src=sdk&tenant_name=acme#top'
    );
  });

  it('skips params with no value', () => {
    expect(
      withQueryParams('https://app.example.com/auth/login', {
        tenant_name: 'acme',
        tenant_custom_domain: undefined,
        state: '',
      })
    ).toBe('https://app.example.com/auth/login?tenant_name=acme');
  });

  it('replaces a param that already exists', () => {
    expect(withQueryParams('https://app.example.com/auth/login?tenant_name=old', { tenant_name: 'acme' })).toBe(
      'https://app.example.com/auth/login?tenant_name=acme'
    );
  });

  it('encodes param values', () => {
    expect(withQueryParams('https://app.example.com/', { state: 'a b&c' })).toBe(
      'https://app.example.com/?state=a+b%26c'
    );
  });

  it('throws for a URL that is not absolute', () => {
    expect(() => withQueryParams('/auth/login', { tenant_name: 'acme' })).toThrow(TypeError);
  });
});

describe('getLogoutPath', () => {
  it('includes only the client ID by default', () => {
    expect(getLogoutPath('client-id')).toBe('/api/v1/logout?client_id=client-id');
  });

  it('includes the redirect URL and state when they are set', () => {
    expect(getLogoutPath('client-id', 'https://app.example.com/bye', 'logout-state')).toBe(
      '/api/v1/logout?client_id=client-id&redirect_url=https%3A%2F%2Fapp.example.com%2Fbye&state=logout-state'
    );
  });
});
