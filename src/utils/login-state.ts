import { Base64 } from '../crypto/base64';
import { CookieCrypto } from '../crypto/cookie-crypto';
import { CryptoError, WristbandError } from '../errors';
import { serializeLoginStateCookie } from '../http/cookies';
import type { LoginState } from '../types';
import {
  LOGIN_STATE_COOKIE_MAX_AGE_SEC,
  LOGIN_STATE_COOKIE_PREFIX,
  LOGIN_STATE_COOKIE_SEPARATOR,
  MAX_LOGIN_STATE_COOKIES,
} from './constants';

const MAX_SET_COOKIE_BYTES = 4096;
const LOGIN_STATE_TOO_LARGE_MESSAGE =
  'Login state cookie exceeds 4kB in size. Ensure your [customState] and [returnUrl] values are a reasonable size.';

/** @internal */
export function generateRandomString(byteLength: number): string {
  return Base64.urlEncode(crypto.getRandomValues(new Uint8Array(byteLength)));
}

/** @internal */
export function createLoginState(
  redirectUri: string,
  config: {
    customState?: Record<string, unknown> | undefined;
    returnUrl?: string | undefined;
    tenantCustomDomain?: string | undefined;
    tenantName?: string | undefined;
  }
): LoginState {
  return {
    state: generateRandomString(32),
    codeVerifier: generateRandomString(32),
    redirectUri,
    ...(config.returnUrl ? { returnUrl: config.returnUrl } : {}),
    ...(config.customState && Object.keys(config.customState).length > 0 ? { customState: config.customState } : {}),
    ...(config.tenantCustomDomain ? { tenantCustomDomain: config.tenantCustomDomain } : {}),
    ...(config.tenantName ? { tenantName: config.tenantName } : {}),
  };
}

/** @internal */
export async function encryptLoginState(loginState: LoginState, secret: string): Promise<string> {
  try {
    return await CookieCrypto.encrypt(loginState, secret);
  } catch (error) {
    if (error instanceof CryptoError && error.code === 'DATA_TOO_LARGE') {
      throw new TypeError(LOGIN_STATE_TOO_LARGE_MESSAGE, { cause: error });
    }
    if (error instanceof CryptoError && error.message === 'Data must be JSON-serializable') {
      throw new TypeError('The [customState] value must be JSON-serializable.', { cause: error });
    }
    // loginStateSecret itself is validated at construction, so this means it was omitted and clientSecret is too short.
    // Checked here rather than at construction, like nextjs-auth v5, so apps that never call login() (e.g. JWT-only
    // APIs) keep working with any client secret.
    if (error instanceof CryptoError && error.code === 'INVALID_SECRET') {
      throw new TypeError(
        'The [loginStateSecret] config is required when the [clientSecret] is shorter than 32 characters.',
        { cause: error }
      );
    }
    throw new WristbandError(
      'unexpected_error',
      'Failed to encrypt the login state',
      error instanceof Error ? error : undefined
    );
  }
}

/**
 * Returns `null` for any crypto failure (tampered, expired, malformed, or encrypted with a different secret) so the
 * callback can redirect to login instead of failing.
 *
 * @internal
 */
export async function decryptLoginState(value: string, secret: string): Promise<LoginState | null> {
  try {
    return await CookieCrypto.decrypt<LoginState>(value, secret, LOGIN_STATE_COOKIE_MAX_AGE_SEC);
  } catch (error) {
    if (error instanceof CryptoError) {
      return null;
    }
    throw error;
  }
}

/** @internal */
export interface LoginStateCookieSettings {
  domain: string | undefined;
  secure: boolean;
}

/**
 * Cookie name format: `login#{state}#{createdAtMs}`.
 *
 * @internal
 */
export function getLoginStateCookieName(state: string, createdAtMs: number): string {
  return `${LOGIN_STATE_COOKIE_PREFIX}${state}${LOGIN_STATE_COOKIE_SEPARATOR}${createdAtMs}`;
}

/**
 * Returns the `Set-Cookie` values for a new login state cookie. If the max number of login state cookies already
 * exists, the oldest ones are deleted first to make room.
 *
 * @internal
 */
export function buildLoginStateCookies(
  existingCookies: Record<string, string>,
  state: string,
  encryptedLoginState: string,
  settings: LoginStateCookieSettings
): string[] {
  const existingLoginCookies = Object.keys(existingCookies)
    .filter((name) => name.startsWith(LOGIN_STATE_COOKIE_PREFIX))
    .map((name) => ({ name, createdAt: Number(name.split(LOGIN_STATE_COOKIE_SEPARATOR)[2]) || 0 }))
    .sort((a, b) => a.createdAt - b.createdAt);

  const evictCount = Math.max(0, existingLoginCookies.length - (MAX_LOGIN_STATE_COOKIES - 1));
  const evictions = existingLoginCookies
    .slice(0, evictCount)
    .map(({ name }) => serializeLoginStateCookie(name, '', { ...settings, maxAge: 0 }));

  const newCookie = serializeLoginStateCookie(getLoginStateCookieName(state, Date.now()), encryptedLoginState, {
    ...settings,
    maxAge: LOGIN_STATE_COOKIE_MAX_AGE_SEC,
  });

  // Browsers silently drop cookies over 4096 bytes (name, value, and attributes), which would make every callback fail
  // with missing_login_state, so fail at login instead.
  if (newCookie.length > MAX_SET_COOKIE_BYTES) {
    throw new TypeError(LOGIN_STATE_TOO_LARGE_MESSAGE);
  }

  return [...evictions, newCookie];
}

/**
 * Finds the login state cookie matching the callback's `state` query parameter.
 *
 * @internal
 */
export function findLoginStateCookie(
  cookies: Record<string, string>,
  state: string
): { name: string; value: string } | null {
  const prefix = `${LOGIN_STATE_COOKIE_PREFIX}${state}${LOGIN_STATE_COOKIE_SEPARATOR}`;
  const name = Object.keys(cookies).find((cookieName) => cookieName.startsWith(prefix));
  return name === undefined ? null : { name, value: cookies[name] ?? '' };
}

/** @internal */
export function buildClearLoginStateCookie(name: string, settings: LoginStateCookieSettings): string {
  return serializeLoginStateCookie(name, '', { ...settings, maxAge: 0 });
}
