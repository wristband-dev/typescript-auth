import { beforeEach, describe, expect, it } from 'vitest';

import { createWristbandAuth } from '../../src';
import { CookieCrypto } from '../../src/crypto/cookie-crypto';
import { queryParamConfig, subdomainConfig } from '../helpers/config';
import { CLIENT_SECRET, mockWristband } from '../helpers/mock-wristband';
import { loginForCallback, parseSetCookie, PLATFORMS, runCallback } from '../helpers/platform';

const LOGIN_URL = 'https://app.example.com/auth/login';
const CALLBACK_URL = 'https://app.example.com/auth/callback';

// The callback URL passes through the user's browser, so a user of one tenant could edit it to claim another tenant.
describe.each(PLATFORMS)('callback() tenant must match the login [%s]', (platform) => {
  beforeEach(() => {
    mockWristband({ validCustomDomains: ['auth.acme.com', 'auth.globex.com'] });
  });

  async function callbackAfterLogin(
    config: Parameters<typeof queryParamConfig>[0],
    loginUrl: string,
    callbackUrl: string,
    loginConfig?: Parameters<typeof loginForCallback>[4]
  ) {
    const useSubdomains = config?.loginUrl?.includes('{tenant_name}');
    const auth = createWristbandAuth(useSubdomains ? subdomainConfig(config) : queryParamConfig(config));
    const { callbackRequest, cookieName } = await loginForCallback(
      auth,
      platform,
      { url: loginUrl },
      callbackUrl,
      loginConfig
    );
    return { result: await runCallback(auth, platform, callbackRequest), cookieName };
  }

  it('rejects a callback whose tenant_name was changed', async () => {
    const { result, cookieName } = await callbackAfterLogin(
      {},
      `${LOGIN_URL}?tenant_name=acme`,
      `${CALLBACK_URL}?tenant_name=globex`
    );
    expect(result).toMatchObject({
      type: 'redirect_required',
      reason: 'invalid_login_state',
      location: `${LOGIN_URL}?tenant_name=globex`,
    });
    expect(parseSetCookie(result.setCookies[0]!)).toMatchObject({ name: cookieName, attributes: { 'max-age': '0' } });
  });

  it('accepts the same tenant name in a different case', async () => {
    const { result } = await callbackAfterLogin(
      {},
      `${LOGIN_URL}?tenant_name=Acme`,
      `${CALLBACK_URL}?tenant_name=acme`
    );
    expect(result.type).toBe('completed');
  });

  it('binds a LoginConfig defaultTenantName', async () => {
    const { result } = await callbackAfterLogin({}, LOGIN_URL, `${CALLBACK_URL}?tenant_name=globex`, {
      defaultTenantName: 'acme',
    });
    expect(result).toMatchObject({ type: 'redirect_required', reason: 'invalid_login_state' });
  });

  it('rejects a callback on another tenant subdomain when the login cookie is shared across subdomains', async () => {
    const { result } = await callbackAfterLogin(
      { loginUrl: 'https://{tenant_name}.app.example.com/auth/login' },
      'https://acme.app.example.com/auth/login',
      'https://globex.app.example.com/auth/callback'
    );
    expect(result).toMatchObject({ type: 'redirect_required', reason: 'invalid_login_state' });
  });

  it('rejects a callback whose tenant_custom_domain was changed', async () => {
    const { result } = await callbackAfterLogin(
      {},
      `${LOGIN_URL}?tenant_custom_domain=auth.acme.com`,
      `${CALLBACK_URL}?tenant_name=acme&tenant_custom_domain=auth.globex.com`
    );
    expect(result).toMatchObject({ type: 'redirect_required', reason: 'invalid_login_state' });
  });

  it('accepts a custom domain login whose callback has the same custom domain or none', async () => {
    const same = await callbackAfterLogin(
      {},
      `${LOGIN_URL}?tenant_custom_domain=auth.acme.com`,
      `${CALLBACK_URL}?tenant_name=acme&tenant_custom_domain=AUTH.acme.com`
    );
    expect(same.result.type).toBe('completed');

    const none = await callbackAfterLogin(
      {},
      `${LOGIN_URL}?tenant_custom_domain=auth.acme.com`,
      `${CALLBACK_URL}?tenant_name=acme`
    );
    expect(none.result.type).toBe('completed');
  });

  it('cannot check application-level logins, where the user picks the tenant at Wristband', async () => {
    const { result } = await callbackAfterLogin({}, LOGIN_URL, `${CALLBACK_URL}?tenant_name=globex`);
    expect(result.type === 'completed' && result.callbackData.tenantName).toBe('globex');
  });

  it('accepts login state cookies created before the tenant was stored', async () => {
    const auth = createWristbandAuth(queryParamConfig());
    const legacyLoginState = { state: 'legacy-state', codeVerifier: 'v'.repeat(43), redirectUri: CALLBACK_URL };
    const cookieValue = await CookieCrypto.encrypt(legacyLoginState, CLIENT_SECRET);
    const result = await runCallback(auth, platform, {
      url: `${CALLBACK_URL}?tenant_name=acme&state=legacy-state&code=c`,
      cookies: { 'login#legacy-state#1': cookieValue },
    });
    expect(result.type).toBe('completed');
  });
});
