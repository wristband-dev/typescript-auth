import { describe, expect, it } from 'vitest';

import { createWristbandAuth, discoverWristbandAuth } from '../../src';
import { queryParamConfig } from '../helpers/config';
import {
  CLIENT_ID,
  CLIENT_SECRET,
  fetchCallsTo,
  mockWristband,
  SDK_CONFIGURATION,
  VANITY_DOMAIN,
} from '../helpers/mock-wristband';

const SDK_CONFIGURATION_PATH = `/clients/${CLIENT_ID}/sdk-configuration`;

function autoConfig() {
  return { clientId: CLIENT_ID, clientSecret: CLIENT_SECRET, wristbandApplicationVanityDomain: VANITY_DOMAIN };
}

describe('getResolvedConfig()', () => {
  it('returns the manual config values and defaults without calling Wristband', async () => {
    const fetchMock = mockWristband();
    const auth = createWristbandAuth(queryParamConfig());

    await expect(auth.getResolvedConfig()).resolves.toEqual({
      applicationAuthorizationRequestsEnabled: true,
      autoConfigureEnabled: false,
      clientId: CLIENT_ID,
      customApplicationLoginPageUrl: '',
      dangerouslyDisableSecureCookies: false,
      isApplicationCustomDomainActive: false,
      loginUrl: 'https://app.example.com/auth/login',
      redirectUri: 'https://app.example.com/auth/callback',
      scopes: ['openid', 'offline_access', 'email'],
      tokenExpirationBuffer: 60,
      trustProxyHeaders: false,
      wristbandApplicationVanityDomain: VANITY_DOMAIN,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns every manually set value', async () => {
    mockWristband();
    const auth = createWristbandAuth(
      queryParamConfig({
        applicationAuthorizationRequestsEnabled: false,
        customApplicationLoginPageUrl: 'https://app.example.com/discover',
        dangerouslyDisableSecureCookies: true,
        isApplicationCustomDomainActive: true,
        scopes: ['openid'],
        tokenExpirationBuffer: 120,
        trustProxyHeaders: true,
      })
    );

    await expect(auth.getResolvedConfig()).resolves.toMatchObject({
      applicationAuthorizationRequestsEnabled: false,
      customApplicationLoginPageUrl: 'https://app.example.com/discover',
      dangerouslyDisableSecureCookies: true,
      isApplicationCustomDomainActive: true,
      scopes: ['openid'],
      tokenExpirationBuffer: 120,
      trustProxyHeaders: true,
    });
  });

  it('leaves out clientSecret and loginStateSecret', async () => {
    mockWristband();
    const auth = createWristbandAuth(queryParamConfig({ loginStateSecret: 'login-state-secret-of-at-least-32-chars' }));

    const config = await auth.getResolvedConfig();
    expect(config).not.toHaveProperty('clientSecret');
    expect(config).not.toHaveProperty('loginStateSecret');
    expect(JSON.stringify(config)).not.toContain(CLIENT_SECRET);
    expect(JSON.stringify(config)).not.toContain('login-state-secret-of-at-least-32-chars');
  });

  it('returns the auto-configured values from one SDK configuration request', async () => {
    const fetchMock = mockWristband({
      sdkConfiguration: {
        status: 200,
        body: {
          ...SDK_CONFIGURATION,
          applicationAuthorizationRequestsEnabled: false,
          customApplicationLoginPageUrl: 'https://app.example.com/discover',
          isApplicationCustomDomainActive: true,
        },
      },
    });
    const auth = createWristbandAuth(autoConfig());

    await expect(auth.getResolvedConfig()).resolves.toMatchObject({
      applicationAuthorizationRequestsEnabled: false,
      autoConfigureEnabled: true,
      customApplicationLoginPageUrl: 'https://app.example.com/discover',
      isApplicationCustomDomainActive: true,
      loginUrl: SDK_CONFIGURATION.loginUrl,
      redirectUri: SDK_CONFIGURATION.redirectUri,
    });
    expect(fetchCallsTo(fetchMock, SDK_CONFIGURATION_PATH)).toHaveLength(1);
  });

  it('prefers manually set values over auto-configured ones', async () => {
    const fetchMock = mockWristband();
    const auth = createWristbandAuth({
      ...autoConfig(),
      loginUrl: 'https://manual.example.com/auth/login',
      redirectUri: 'https://manual.example.com/auth/callback',
    });

    await expect(auth.getResolvedConfig()).resolves.toMatchObject({
      loginUrl: 'https://manual.example.com/auth/login',
      redirectUri: 'https://manual.example.com/auth/callback',
    });
    // The other auto-configurable values still come from Wristband.
    expect(fetchCallsTo(fetchMock, SDK_CONFIGURATION_PATH)).toHaveLength(1);
  });

  it('reuses the SDK configuration fetched by discoverWristbandAuth()', async () => {
    const fetchMock = mockWristband();
    const auth = await discoverWristbandAuth(autoConfig());
    expect(fetchCallsTo(fetchMock, SDK_CONFIGURATION_PATH)).toHaveLength(1);

    await expect(auth.getResolvedConfig()).resolves.toMatchObject({ loginUrl: SDK_CONFIGURATION.loginUrl });
    expect(fetchCallsTo(fetchMock, SDK_CONFIGURATION_PATH)).toHaveLength(1);
  });

  it('rejects with a WristbandError when auto-configuration fails', async () => {
    mockWristband({ sdkConfiguration: { status: 500 } });
    const auth = createWristbandAuth(autoConfig());

    await expect(auth.getResolvedConfig()).rejects.toMatchObject({
      name: 'WristbandError',
      code: 'sdk_configuration_failed',
    });
  });

  it('returns a frozen object', async () => {
    mockWristband();
    const auth = createWristbandAuth(queryParamConfig());
    const config = await auth.getResolvedConfig();

    expect(Object.isFrozen(config)).toBe(true);
    expect(() => {
      // @ts-expect-error -- the returned config is read-only
      config.loginUrl = 'https://evil.example.com/auth/login';
    }).toThrow(TypeError);
    expect(config.loginUrl).toBe('https://app.example.com/auth/login');
  });

  it('returns a copy of the scopes, so changing it does not change the SDK', async () => {
    mockWristband();
    const auth = createWristbandAuth(queryParamConfig({ scopes: ['openid', 'email'] }));

    const config = await auth.getResolvedConfig();
    config.scopes.push('admin');

    await expect(auth.getResolvedConfig()).resolves.toMatchObject({ scopes: ['openid', 'email'] });
    const response = await auth.login(new Request('https://app.example.com/auth/login'));
    expect(new URL(response.headers.get('location')!).searchParams.get('scope')).toBe('openid email');
  });
});
