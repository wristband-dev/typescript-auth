import { beforeEach, describe, expect, it } from 'vitest';

import { createWristbandAuth } from '../../src';
import { queryParamConfig, subdomainConfig } from '../helpers/config';
import { CLIENT_ID, fetchCallsTo, mockWristband, VANITY_DOMAIN } from '../helpers/mock-wristband';
import { PLATFORMS, runCallback, runLogin, runLogout } from '../helpers/platform';

// Each of these would otherwise turn `https://${tenant}-${vanityDomain}/...` into a URL on another host.
const HOSTILE_TENANT_NAMES = [
  'evil.com%23',
  'evil.com%2F',
  'evil.com%3F',
  'evil.com%5C',
  'evil.com%40',
  'a.b',
  '-acme',
  'acme-',
];
const HOSTILE_DOMAINS = ['evil.com/x', 'evil.com#', 'user@evil.com', 'evil.com:443', 'evil', '.evil.com'];

describe.each(PLATFORMS)('untrusted tenant input [%s]', (platform) => {
  let fetchMock: ReturnType<typeof mockWristband>;

  beforeEach(() => {
    fetchMock = mockWristband({ validCustomDomains: HOSTILE_DOMAINS });
  });

  it.each(HOSTILE_TENANT_NAMES)(
    'login() ignores tenant_name=%s and uses the app-level Authorize Endpoint',
    async (value) => {
      const auth = createWristbandAuth(queryParamConfig());
      const { location } = await runLogin(auth, platform, {
        url: `https://app.example.com/auth/login?tenant_name=${value}`,
      });
      expect(new URL(location).host).toBe(VANITY_DOMAIN);
    }
  );

  it.each(HOSTILE_TENANT_NAMES)('logout() ignores tenant_name=%s', async (value) => {
    const auth = createWristbandAuth(queryParamConfig());
    const { location } = await runLogout(auth, platform, {
      url: `https://app.example.com/auth/logout?tenant_name=${value}`,
    });
    expect(location).toBe('https://app.example.com/auth/login');
  });

  it.each(HOSTILE_DOMAINS)('ignores tenant_custom_domain=%s without calling Wristband', async (value) => {
    const auth = createWristbandAuth(queryParamConfig());
    const { location } = await runLogin(auth, platform, {
      url: `https://app.example.com/auth/login?tenant_name=acme&tenant_custom_domain=${encodeURIComponent(value)}`,
    });
    expect(new URL(location).host).toBe(`acme-${VANITY_DOMAIN}`);
    expect(fetchCallsTo(fetchMock, '/custom-domains/validate')).toHaveLength(0);
  });

  it('ignores invalid LoginConfig defaults', async () => {
    const auth = createWristbandAuth(queryParamConfig());
    const { location } = await runLogin(
      auth,
      platform,
      { url: 'https://app.example.com/auth/login' },
      { defaultTenantCustomDomain: 'evil.com/x', defaultTenantName: 'evil.com#' }
    );
    expect(new URL(location).host).toBe(VANITY_DOMAIN);
  });

  it('ignores invalid LogoutConfig tenant values, which usually come from the session', async () => {
    const auth = createWristbandAuth(queryParamConfig());
    const { location } = await runLogout(
      auth,
      platform,
      { url: 'https://app.example.com/auth/logout?tenant_name=acme' },
      { tenantCustomDomain: 'evil.com/x', tenantName: 'evil.com#' }
    );
    expect(location).toBe(`https://acme-${VANITY_DOMAIN}/api/v1/logout?client_id=${CLIENT_ID}`);
  });

  it('callback() treats an invalid tenant_name as missing', async () => {
    const auth = createWristbandAuth(queryParamConfig());
    await expect(
      runCallback(auth, platform, { url: 'https://app.example.com/auth/callback?state=abc&tenant_name=evil.com%23' })
    ).rejects.toMatchObject({ code: 'missing_tenant_name' });
  });

  it('accepts valid tenant names with digits and inner hyphens, in any case', async () => {
    const auth = createWristbandAuth(subdomainConfig());
    const { location } = await runLogin(auth, platform, { url: 'https://Acme-2.app.example.com/auth/login' });
    expect(new URL(location).host).toBe(`acme-2-${VANITY_DOMAIN}`);
  });
});
