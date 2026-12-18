import { describe, expect, it } from 'vitest';

import { discoverWristbandAuth } from '../../src';
import { ConfigResolver } from '../../src/core/config-resolver';
import { WristbandService } from '../../src/core/wristband-service';
import type { AuthConfig } from '../../src/types';
import { queryParamConfig } from '../helpers/config';
import {
  CLIENT_ID,
  CLIENT_SECRET,
  fetchCallsTo,
  mockWristband,
  SDK_CONFIGURATION,
  VANITY_DOMAIN,
} from '../helpers/mock-wristband';

function createResolver(config: AuthConfig): ConfigResolver {
  return new ConfigResolver(config, new WristbandService(VANITY_DOMAIN, CLIENT_ID, CLIENT_SECRET));
}

const autoConfig = (overrides: Partial<AuthConfig> = {}): AuthConfig => ({
  clientId: CLIENT_ID,
  clientSecret: CLIENT_SECRET,
  wristbandApplicationVanityDomain: VANITY_DOMAIN,
  ...overrides,
});

describe('ConfigResolver', () => {
  describe('static validation', () => {
    it.each([
      [{ clientId: ' ' }, 'The [clientId] config must have a value.'],
      [{ clientSecret: '' }, 'The [clientSecret] config must have a value.'],
      [{ wristbandApplicationVanityDomain: '' }, 'The [wristbandApplicationVanityDomain] config must have a value.'],
      [{ loginStateSecret: 'short' }, 'The [loginStateSecret] config must have a value of at least 32 characters.'],
      [{ loginUrl: 'auth/login' }, 'The [loginUrl] must be an absolute http(s) URL.'],
      [{ loginUrl: '//evil.example/auth/login' }, 'The [loginUrl] must be an absolute http(s) URL.'],
      [{ redirectUri: 'app.example.com/callback' }, 'The [redirectUri] must be an absolute http(s) URL.'],
      [
        { customApplicationLoginPageUrl: 'ftp://app.example.com/login' },
        'The [customApplicationLoginPageUrl] must be an absolute http(s) URL.',
      ],
      [{ tokenExpirationBuffer: -1 }, 'The [tokenExpirationBuffer] config must be greater than or equal to 0.'],
      [{ loginUrl: '' }, 'The [loginUrl] config must have a value when auto-configure is disabled.'],
      [{ redirectUri: ' ' }, 'The [redirectUri] config must have a value when auto-configure is disabled.'],
      [
        {
          loginUrl: 'https://app.example.com/{tenant_name}/login',
          redirectUri: 'https://{tenant_name}.app.example.com/cb',
        },
        'The [loginUrl] can only contain the "{tenant_name}" placeholder once, as the leftmost part of its hostname.',
      ],
      [
        {
          loginUrl: 'https://{tenant_name}.app.example.com/login',
          redirectUri: 'https://{tenant_name}.{tenant_name}.example.com/cb',
        },
        'The [redirectUri] can only contain the "{tenant_name}" placeholder once, as the leftmost part of its hostname.',
      ],
      [
        { loginUrl: 'https://{tenant_name}.app.example.com/login' },
        'The [redirectUri] must contain the "{tenant_name}" placeholder when the [loginUrl] contains it.',
      ],
      [
        { redirectUri: 'https://{tenant_name}.app.example.com/cb' },
        'The [redirectUri] cannot contain the "{tenant_name}" placeholder when the [loginUrl] does not contain it.',
      ],
    ])('throws for invalid config %o', (overrides, message) => {
      expect(() => createResolver(queryParamConfig(overrides))).toThrow(new TypeError(message));
    });

    it('treats an empty loginStateSecret as unset and falls back to clientSecret, as in v5', () => {
      expect(createResolver(queryParamConfig({ loginStateSecret: '' })).getLoginStateSecret()).toBe(CLIENT_SECRET);
    });

    it('rejects a path for loginUrl, customApplicationLoginPageUrl, and redirectUri', () => {
      expect(() => createResolver(queryParamConfig({ loginUrl: '/auth/login' }))).toThrow(
        'The [loginUrl] must be an absolute http(s) URL.'
      );
      expect(() => createResolver(queryParamConfig({ customApplicationLoginPageUrl: '/discover' }))).toThrow(
        'The [customApplicationLoginPageUrl] must be an absolute http(s) URL.'
      );
      expect(() => createResolver(queryParamConfig({ redirectUri: '/auth/callback' }))).toThrow(
        'The [redirectUri] must be an absolute http(s) URL.'
      );
    });

    it('accepts URLs with the {tenant_name} placeholder and a port', () => {
      expect(() =>
        createResolver(
          queryParamConfig({
            loginUrl: 'http://{tenant_name}.lvh.me:6001/auth/login',
            redirectUri: 'http://{tenant_name}.lvh.me:6001/auth/callback',
          })
        )
      ).not.toThrow();
    });

    it('validates provided URLs when auto-configure is enabled', () => {
      expect(() => createResolver(autoConfig({ loginUrl: 'auth/login' }))).toThrow(
        'The [loginUrl] must be an absolute http(s) URL.'
      );
      expect(() => createResolver(autoConfig({ loginUrl: '/auth/login' }))).toThrow(
        'The [loginUrl] must be an absolute http(s) URL.'
      );
      expect(() => createResolver(autoConfig({ loginUrl: 'https://x.{tenant_name}.example.com' }))).toThrow(TypeError);
      expect(() =>
        createResolver(
          autoConfig({ loginUrl: 'https://{tenant_name}.example.com', redirectUri: 'https://example.com/cb' })
        )
      ).toThrow(TypeError);
      expect(() => createResolver(autoConfig({ redirectUri: 'https://{tenant_name}.example.com/cb' }))).not.toThrow();
    });

    it('applies defaults', async () => {
      const resolver = createResolver(queryParamConfig());
      expect(resolver.getScopes()).toEqual(['openid', 'offline_access', 'email']);
      expect(resolver.getTokenExpirationBuffer()).toBe(60);
      expect(resolver.getTrustProxyHeaders()).toBe(false);
      expect(resolver.getDangerouslyDisableSecureCookies()).toBe(false);
      expect(resolver.getLoginStateSecret()).toBe(CLIENT_SECRET);
      await expect(resolver.getApplicationAuthorizationRequestsEnabled()).resolves.toBe(true);
      await expect(resolver.getIsApplicationCustomDomainActive()).resolves.toBe(false);
      await expect(resolver.getCustomApplicationLoginPageUrl()).resolves.toBe('');
      await expect(resolver.getTenantRootDomain()).resolves.toBe('');
      await expect(resolver.getFallbackLoginUrl()).resolves.toBe('');
    });

    it('derives the root domain and fallback login URL from a placeholder loginUrl', async () => {
      const resolver = createResolver(
        queryParamConfig({
          loginUrl: 'https://{tenant_name}.app.example.com:8080/auth/login',
          redirectUri: 'https://{tenant_name}.app.example.com:8080/auth/callback',
        })
      );
      await expect(resolver.getTenantRootDomain()).resolves.toBe('app.example.com');
      await expect(resolver.getFallbackLoginUrl()).resolves.toBe('https://app.example.com:8080/auth/login');
    });
  });

  describe('auto-configuration', () => {
    it('resolves values from the SDK configuration, with manual values taking precedence', async () => {
      mockWristband({
        sdkConfiguration: {
          status: 200,
          body: {
            ...SDK_CONFIGURATION,
            applicationAuthorizationRequestsEnabled: false,
            customApplicationLoginPageUrl: 'https://custom.example.com/login',
            fallbackLoginUrl: 'https://example.com/login',
            isApplicationCustomDomainActive: true,
            loginUrl: 'https://{tenant_name}.example.com/login',
            loginUrlTenantDomainSuffix: 'example.com',
            redirectUri: 'https://{tenant_name}.example.com/callback',
          },
        },
      });
      const resolver = createResolver(autoConfig());
      await expect(resolver.getApplicationAuthorizationRequestsEnabled()).resolves.toBe(false);
      await expect(resolver.getCustomApplicationLoginPageUrl()).resolves.toBe('https://custom.example.com/login');
      await expect(resolver.getFallbackLoginUrl()).resolves.toBe('https://example.com/login');
      await expect(resolver.getIsApplicationCustomDomainActive()).resolves.toBe(true);
      await expect(resolver.getLoginUrl()).resolves.toBe('https://{tenant_name}.example.com/login');
      await expect(resolver.getRedirectUri()).resolves.toBe('https://{tenant_name}.example.com/callback');
      await expect(resolver.getTenantRootDomain()).resolves.toBe('example.com');

      const manual = createResolver(
        autoConfig({ applicationAuthorizationRequestsEnabled: true, isApplicationCustomDomainActive: false })
      );
      await expect(manual.getApplicationAuthorizationRequestsEnabled()).resolves.toBe(true);
      await expect(manual.getIsApplicationCustomDomainActive()).resolves.toBe(false);
    });

    it('defaults missing optional SDK configuration values', async () => {
      mockWristband({
        sdkConfiguration: {
          status: 200,
          body: { loginUrl: 'https://app.example.com/login', redirectUri: 'https://app.example.com/callback' },
        },
      });
      const resolver = createResolver(autoConfig());
      await expect(resolver.getApplicationAuthorizationRequestsEnabled()).resolves.toBe(true);
      await expect(resolver.getIsApplicationCustomDomainActive()).resolves.toBe(false);
      await expect(resolver.getCustomApplicationLoginPageUrl()).resolves.toBe('');
      await expect(resolver.getFallbackLoginUrl()).resolves.toBe('');
      await expect(resolver.getTenantRootDomain()).resolves.toBe('');
    });

    it('shares one request across concurrent calls', async () => {
      const fetchMock = mockWristband();
      const resolver = createResolver(autoConfig());
      await Promise.all([resolver.getLoginUrl(), resolver.getRedirectUri(), resolver.getTenantRootDomain()]);
      expect(fetchCallsTo(fetchMock, '/sdk-configuration')).toHaveLength(1);
      expect(fetchCallsTo(fetchMock, `/clients/${CLIENT_ID}/sdk-configuration`)).toHaveLength(1);
    });

    it('fetches the SDK configuration up front with discoverWristbandAuth()', async () => {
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
      const auth = await discoverWristbandAuth(autoConfig());
      expect(fetchCallsTo(fetchMock, '/sdk-configuration')).toHaveLength(1);

      await expect(auth.getResolvedConfig()).resolves.toEqual({
        applicationAuthorizationRequestsEnabled: false,
        autoConfigureEnabled: true,
        clientId: CLIENT_ID,
        customApplicationLoginPageUrl: 'https://app.example.com/discover',
        dangerouslyDisableSecureCookies: false,
        isApplicationCustomDomainActive: true,
        loginUrl: SDK_CONFIGURATION.loginUrl,
        redirectUri: SDK_CONFIGURATION.redirectUri,
        scopes: ['openid', 'offline_access', 'email'],
        tokenExpirationBuffer: 60,
        trustProxyHeaders: false,
        wristbandApplicationVanityDomain: VANITY_DOMAIN,
      });
      expect(fetchCallsTo(fetchMock, '/sdk-configuration')).toHaveLength(1);
    });

    it('fails discoverWristbandAuth() at startup when the SDK configuration is invalid or disabled', async () => {
      mockWristband({ sdkConfiguration: { status: 200, body: { ...SDK_CONFIGURATION, redirectUri: 'callback' } } });
      await expect(discoverWristbandAuth(autoConfig())).rejects.toThrow(
        'The [redirectUri] must be an absolute http(s) URL.'
      );
      await expect(discoverWristbandAuth(queryParamConfig())).rejects.toMatchObject({
        name: 'WristbandError',
        code: 'auto_configure_disabled',
        message: 'Cannot preload configs when autoConfigureEnabled is false. Use createWristbandAuth() instead.',
      });
    });

    it('wraps fetch failures and retries on the next call', async () => {
      mockWristband({ sdkConfiguration: { status: 404, body: { error: 'not_found' } } });
      const resolver = createResolver(autoConfig());
      await expect(resolver.getLoginUrl()).rejects.toMatchObject({
        code: 'sdk_configuration_failed',
        message: 'Failed to fetch SDK configuration: Fetch Error',
      });

      mockWristband();
      await expect(resolver.getLoginUrl()).resolves.toBe(SDK_CONFIGURATION.loginUrl);
    });

    it.each([
      [{}, { loginUrl: '' }, 'SDK configuration response missing required field: loginUrl'],
      [{}, { loginUrl: 'auth/login' }, 'The [loginUrl] must be an absolute http(s) URL.'],
      [{}, { redirectUri: 'callback' }, 'The [redirectUri] must be an absolute http(s) URL.'],
      [
        {},
        { customApplicationLoginPageUrl: 'discover' },
        'The [customApplicationLoginPageUrl] must be an absolute http(s) URL.',
      ],
      [{}, { fallbackLoginUrl: 'login' }, 'The [fallbackLoginUrl] must be an absolute http(s) URL.'],
      [{}, { loginUrl: '/auth/login' }, 'The [loginUrl] must be an absolute http(s) URL.'],
      [{}, { redirectUri: '/auth/callback' }, 'The [redirectUri] must be an absolute http(s) URL.'],
      [
        {},
        { customApplicationLoginPageUrl: '/discover' },
        'The [customApplicationLoginPageUrl] must be an absolute http(s) URL.',
      ],
      [{}, { fallbackLoginUrl: '/login' }, 'The [fallbackLoginUrl] must be an absolute http(s) URL.'],
      [{}, { redirectUri: '' }, /The \[redirectUri\] could not be resolved/],
      [
        { loginUrl: 'https://{tenant_name}.example.com/login' },
        {},
        'The resolved [redirectUri] must contain the "{tenant_name}" placeholder when the resolved [loginUrl] contains it.',
      ],
      [
        { redirectUri: 'https://{tenant_name}.example.com/cb' },
        {},
        'The resolved [redirectUri] cannot contain the "{tenant_name}" placeholder when the resolved [loginUrl] does not contain it.',
      ],
    ])('rejects an invalid resolved configuration (%o, %o)', async (manual, sdk, message) => {
      mockWristband({ sdkConfiguration: { status: 200, body: { ...SDK_CONFIGURATION, ...sdk } } });
      const resolver = createResolver(autoConfig(manual));
      // A getter without a manual value forces the SDK configuration to load.
      await expect(resolver.getCustomApplicationLoginPageUrl()).rejects.toThrow(message);
    });
  });
});
