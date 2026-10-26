import { Base64 } from '../crypto/base64';
import { STATE_PARAM_MAX_CHAR_LENGTH } from './constants';
import { generateRandomString } from './login-state';

/** @internal */
export interface AuthorizationParamsConfig {
  clientId: string;
  codeVerifier: string;
  idpHint: string;
  loginHint: string;
  redirectUri: string;
  scopes: string[];
  state: string;
}

/**
 * Builds the OAuth2 authorization request params (PKCE S256) shared by the app-level and tenant-level Authorize
 * Endpoints.
 *
 * @internal
 */
export async function createAuthorizationParams(config: AuthorizationParamsConfig): Promise<URLSearchParams> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(config.codeVerifier));
  return new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: 'code',
    state: config.state,
    scope: config.scopes.join(' '),
    code_challenge: Base64.urlEncode(new Uint8Array(digest)),
    code_challenge_method: 'S256',
    nonce: generateRandomString(32),
    ...(config.loginHint ? { login_hint: config.loginHint } : {}),
    ...(config.idpHint ? { idp_hint: config.idpHint } : {}),
  });
}

/** @internal */
export function getAppLevelAuthorizeUrl(vanityDomain: string, params: URLSearchParams): string {
  return `https://${vanityDomain}/api/v1/oauth2/authorize?${params.toString()}`;
}

/** @internal */
export interface TenantDomainOptions {
  defaultTenantCustomDomain: string;
  defaultTenantName: string;
  isApplicationCustomDomainActive: boolean;
  tenantCustomDomain: string;
  tenantName: string;
}

/**
 * Resolves the tenant-level Authorize Endpoint URL. Domain precedence:
 * 1. `tenant_custom_domain` query param
 * 2. tenant subdomain or `tenant_name` query param
 * 3. `defaultTenantCustomDomain` login config
 * 4. `defaultTenantName` login config
 *
 * @internal
 */
export function getTenantLevelAuthorizeUrl(
  vanityDomain: string,
  params: URLSearchParams,
  options: TenantDomainOptions
): string {
  const separator = options.isApplicationCustomDomainActive ? '.' : '-';
  const host =
    options.tenantCustomDomain ||
    (options.tenantName && `${options.tenantName}${separator}${vanityDomain}`) ||
    options.defaultTenantCustomDomain ||
    `${options.defaultTenantName}${separator}${vanityDomain}`;
  return `https://${host}/api/v1/oauth2/authorize?${params.toString()}`;
}

/**
 * The Wristband-hosted (or custom) application-level login page URL. The return URL, when present and within the max
 * state length, is passed as `state` so it survives tenant discovery.
 *
 * @internal
 */
export function getAppLevelLoginUrl(
  vanityDomain: string,
  clientId: string,
  options: { customApplicationLoginPageUrl: string; returnUrl?: string | undefined }
): string {
  const { customApplicationLoginPageUrl, returnUrl } = options;
  return withQueryParams(customApplicationLoginPageUrl || `https://${vanityDomain}/login`, {
    client_id: clientId,
    state: returnUrl && returnUrl.length <= STATE_PARAM_MAX_CHAR_LENGTH ? returnUrl : undefined,
  });
}

// Only used to parse relative URLs; never part of a result.
const RELATIVE_URL_BASE = 'http://relative.invalid';

/**
 * Sets query params on an absolute URL or on a path such as `/auth/login`, keeping any existing query. A path stays a
 * path, so the browser resolves it against the app's own origin. Params with no value are skipped.
 *
 * @internal
 */
export function withQueryParams(url: string, params: Record<string, string | undefined>): string {
  const parsed = new URL(url, RELATIVE_URL_BASE);
  for (const [name, value] of Object.entries(params)) {
    if (value) {
      parsed.searchParams.set(name, value);
    }
  }
  return parsed.origin === RELATIVE_URL_BASE ? `${parsed.pathname}${parsed.search}${parsed.hash}` : parsed.toString();
}

/**
 * The tenant-level Logout Endpoint path and query.
 *
 * @internal
 */
export function getLogoutPath(clientId: string, redirectUrl?: string, state?: string): string {
  const params = new URLSearchParams({ client_id: clientId });
  if (redirectUrl) {
    params.set('redirect_url', redirectUrl);
  }
  if (state) {
    params.set('state', state);
  }
  return `/api/v1/logout?${params.toString()}`;
}
