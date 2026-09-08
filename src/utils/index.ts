import { defaults, seal, unseal } from 'iron-webcrypto';
import * as crypto from 'uncrypto';

import { LOGIN_STATE_COOKIE_PREFIX, LOGIN_STATE_COOKIE_SEPARATOR } from './constants';
import { LoginState, LoginStateMapConfig } from '../types';
import { BaseAdapter, createAdapter } from '../adapters';

function toAdapter(requestOrAdapter: unknown, response?: unknown): BaseAdapter {
  if (requestOrAdapter instanceof BaseAdapter) {
    return requestOrAdapter;
  }
  return createAdapter(requestOrAdapter, response);
}

export function encodeBase64(input: string): string {
  const encoder = new TextEncoder();
  const data = encoder.encode(input);
  let binary = '';
  data.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary);
}

export function parseTenantSubdomain(request: unknown, parseTenantFromRootDomain: string): string {
  const host = toAdapter(request).getHost();

  if (!host) {
    return '';
  }

  const hostname = host.split(':')[0];

  return hostname.substring(hostname.indexOf('.') + 1) === parseTenantFromRootDomain
    ? hostname.substring(0, hostname.indexOf('.'))
    : '';
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}

export function base64URLEncode(str: string): string {
  return str.replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}

/**
 * Generate a URL-safe random string using Web Crypto.
 */
export function generateRandomString(length: number): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

async function sha256Base64Url(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return bytesToBase64Url(new Uint8Array(digest));
}

export async function encryptLoginState(loginState: LoginState, loginStateSecret: string): Promise<string> {
  // @ts-expect-error - iron-webcrypto v1 seal typing
  const encryptedLoginState: string = await seal(crypto, loginState, loginStateSecret, defaults);

  if (encryptedLoginState.length > 4096) {
    throw new TypeError(
      'Login state cookie exceeds 4kB in size. Ensure your [customState] and [returnUrl] values are a reasonable size.'
    );
  }

  return encryptedLoginState;
}

export async function decryptLoginState(loginStateCookie: string, loginStateSecret: string): Promise<LoginState> {
  // @ts-expect-error - iron-webcrypto v1 unseal typing
  const loginState: unknown = await unseal(crypto, loginStateCookie, loginStateSecret, defaults);
  return loginState as LoginState;
}

export function getAndClearLoginStateCookie(
  request: unknown,
  response: unknown,
  dangerouslyDisableSecureCookies: boolean
): string {
  const adapter = toAdapter(request, response);
  const state = adapter.getQueryParam('state');
  const paramState = state ? String(state) : '';
  const cookies = adapter.getCookies();

  const matchingLoginCookieNames = Object.keys(cookies).filter((cookieName) => {
    return cookieName.startsWith(`${LOGIN_STATE_COOKIE_PREFIX}${paramState}${LOGIN_STATE_COOKIE_SEPARATOR}`);
  });

  let loginStateCookie = '';

  if (matchingLoginCookieNames.length > 0) {
    const cookieName = matchingLoginCookieNames[0];
    loginStateCookie = cookies[cookieName];
    adapter.clearCookie(cookieName, dangerouslyDisableSecureCookies);
  }

  return loginStateCookie;
}

export function resolveTenantName(request: unknown, parseTenantFromRootDomain: string): string {
  if (parseTenantFromRootDomain) {
    return parseTenantSubdomain(request, parseTenantFromRootDomain) || '';
  }

  const tenantNameParam = toAdapter(request).getQueryParam('tenant_name');

  if (!!tenantNameParam && typeof tenantNameParam !== 'string') {
    throw new TypeError('More than one [tenant_name] query parameter was encountered');
  }

  return typeof tenantNameParam === 'string' ? tenantNameParam : '';
}

export function resolveTenantCustomDomainParam(request: unknown): string {
  const tenantCustomDomainParam = toAdapter(request).getQueryParam('tenant_custom_domain');

  if (!!tenantCustomDomainParam && typeof tenantCustomDomainParam !== 'string') {
    throw new TypeError('More than one [tenant_custom_domain] query parameter was encountered');
  }

  return typeof tenantCustomDomainParam === 'string' ? tenantCustomDomainParam : '';
}

export function createLoginState(request: unknown, redirectUri: string, config: LoginStateMapConfig = {}): LoginState {
  const returnUrlParam = toAdapter(request).getQueryParam('return_url');

  if (!!returnUrlParam && typeof returnUrlParam !== 'string') {
    throw new TypeError('More than one [return_url] query parameter was encountered');
  }

  const returnUrl = config.returnUrl ?? returnUrlParam;

  const loginStateData = {
    state: generateRandomString(32),
    codeVerifier: generateRandomString(32),
    redirectUri,
    ...(!!returnUrl && typeof returnUrl === 'string' ? { returnUrl } : {}),
    ...(!!config.customState && !!Object.keys(config.customState).length ? { customState: config.customState } : {}),
  };

  return config.customState ? { ...loginStateData, customState: config.customState } : loginStateData;
}

export function clearOldestLoginStateCookie(
  request: unknown,
  response: unknown,
  dangerouslyDisableSecureCookies: boolean
): void {
  const adapter = toAdapter(request, response);
  const cookies = adapter.getCookies();

  const allLoginCookieNames: string[] = Object.keys(cookies).filter((cookieName: string) => {
    return cookieName.startsWith(`${LOGIN_STATE_COOKIE_PREFIX}`);
  });

  if (allLoginCookieNames.length >= 3) {
    const mostRecentTimestamps: string[] = allLoginCookieNames
      .map((cookieName: string) => {
        return cookieName.split(LOGIN_STATE_COOKIE_SEPARATOR)[2];
      })
      .sort()
      .reverse()
      .slice(0, 2);

    allLoginCookieNames.forEach((cookieName: string) => {
      const timestamp: string = cookieName.split(LOGIN_STATE_COOKIE_SEPARATOR)[2];
      if (!mostRecentTimestamps.includes(timestamp)) {
        adapter.clearCookie(cookieName, dangerouslyDisableSecureCookies);
      }
    });
  }
}

export function createLoginStateCookie(
  request: unknown,
  response: unknown,
  state: string,
  encryptedLoginState: string,
  dangerouslyDisableSecureCookies: boolean
): void {
  const adapter = toAdapter(request, response);
  const cookieName = `${LOGIN_STATE_COOKIE_PREFIX}${state}${LOGIN_STATE_COOKIE_SEPARATOR}${Date.now().valueOf()}`;
  adapter.setCookie(cookieName, encryptedLoginState, { maxAge: 3600, dangerouslyDisableSecureCookies });
}

export async function getOAuthAuthorizeUrl(
  request: unknown,
  config: {
    clientId: string;
    codeVerifier: string;
    defaultTenantCustomDomain?: string;
    defaultTenantName?: string;
    redirectUri: string;
    scopes: string[];
    state: string;
    tenantCustomDomain?: string;
    tenantName?: string;
    isApplicationCustomDomainActive?: boolean;
    wristbandApplicationVanityDomain: string;
  }
): Promise<string> {
  const adapter = toAdapter(request);
  const idpHint = adapter.getQueryParam('idp_hint');
  const loginHint = adapter.getQueryParam('login_hint');

  if (!!idpHint && typeof idpHint !== 'string') {
    throw new TypeError('More than one [idp_hint] query parameter was encountered');
  }

  if (!!loginHint && typeof loginHint !== 'string') {
    throw new TypeError('More than one [login_hint] query parameter was encountered');
  }

  const codeChallenge = await sha256Base64Url(config.codeVerifier);

  const queryParams = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: 'code',
    state: config.state,
    scope: config.scopes.join(' '),
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    nonce: generateRandomString(32),
    ...(!!idpHint && typeof idpHint === 'string' ? { idp_hint: idpHint } : {}),
    ...(!!loginHint && typeof loginHint === 'string' ? { login_hint: loginHint } : {}),
  });

  const separator = config.isApplicationCustomDomainActive ? '.' : '-';

  if (config.tenantCustomDomain) {
    return `https://${config.tenantCustomDomain}/api/v1/oauth2/authorize?${queryParams.toString()}`;
  }
  if (config.tenantName) {
    return `https://${config.tenantName}${separator}${config.wristbandApplicationVanityDomain}/api/v1/oauth2/authorize?${queryParams.toString()}`;
  }
  if (config.defaultTenantCustomDomain) {
    return `https://${config.defaultTenantCustomDomain}/api/v1/oauth2/authorize?${queryParams.toString()}`;
  }
  return `https://${config.defaultTenantName}${separator}${config.wristbandApplicationVanityDomain}/api/v1/oauth2/authorize?${queryParams.toString()}`;
}

export function isExpired(expiresAt: number): boolean {
  const currentTime = Date.now().valueOf();
  return currentTime >= expiresAt;
}
