import { createAdapter } from '../adapters';

/**
 * Parses cookies from a request. Test and internal helper.
 *
 * @internal
 */
export function parseCookies(request: unknown): Record<string, string> {
  return createAdapter(request).getCookies();
}

/**
 * Sets a login-state-style cookie. Max-Age is seconds.
 *
 * @internal
 */
export function setCookie(
  response: unknown,
  name: string,
  value: string,
  options: {
    maxAge?: number;
    dangerouslyDisableSecureCookies?: boolean;
  } = {}
): void {
  const dummyRequest = { method: 'GET', url: '/', headers: {} };
  const { maxAge = 3600, dangerouslyDisableSecureCookies = false } = options;
  createAdapter(dummyRequest, response).setCookie(name, value, { maxAge, dangerouslyDisableSecureCookies });
}

/**
 * Clears a cookie by setting Max-Age to 0.
 *
 * @internal
 */
export function clearCookie(response: unknown, cookieName: string, dangerouslyDisableSecureCookies = false): void {
  const dummyRequest = { method: 'GET', url: '/', headers: {} };
  createAdapter(dummyRequest, response).clearCookie(cookieName, dangerouslyDisableSecureCookies);
}
