import type { AuthConfig } from '../../src';
import { CLIENT_ID, CLIENT_SECRET, VANITY_DOMAIN } from './mock-wristband';

/** Manual config (auto-configure disabled) using the `tenant_name` query param. */
export function queryParamConfig(overrides: Partial<AuthConfig> = {}): AuthConfig {
  return {
    autoConfigureEnabled: false,
    clientId: CLIENT_ID,
    clientSecret: CLIENT_SECRET,
    loginUrl: 'https://app.example.com/auth/login',
    redirectUri: 'https://app.example.com/auth/callback',
    wristbandApplicationVanityDomain: VANITY_DOMAIN,
    ...overrides,
  };
}

/** Manual config (auto-configure disabled) using tenant subdomains under `app.example.com`. */
export function subdomainConfig(overrides: Partial<AuthConfig> = {}): AuthConfig {
  return queryParamConfig({
    loginUrl: 'https://{tenant_name}.app.example.com/auth/login',
    redirectUri: 'https://{tenant_name}.app.example.com/auth/callback',
    ...overrides,
  });
}
