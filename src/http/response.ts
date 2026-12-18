import type { NodeResponse } from '../types';
import { NO_CACHE_HEADERS } from '../utils/constants';

/**
 * Appends `Set-Cookie` values to a Node response without discarding values already set by the application, and sets
 * the no-cache headers.
 *
 * @internal
 */
export function writeNodeAuthHeaders(response: NodeResponse, setCookies: readonly string[]): void {
  for (const [name, value] of Object.entries(NO_CACHE_HEADERS)) {
    response.setHeader(name, value);
  }
  if (setCookies.length === 0) {
    return;
  }

  const existing = response.getHeader('Set-Cookie');
  const existingValues = existing === undefined ? [] : Array.isArray(existing) ? existing : [String(existing)];
  response.setHeader('Set-Cookie', [...existingValues, ...setCookies]);
}

/**
 * Creates a 302 redirect `Response` with the no-cache headers and the given `Set-Cookie` values.
 *
 * Built manually instead of with `Response.redirect()`, whose headers are immutable, so applications and session
 * SDKs can append their own cookies to it.
 *
 * @internal
 */
export function createWebRedirectResponse(location: string, setCookies: readonly string[]): Response {
  const headers = new Headers({ ...NO_CACHE_HEADERS, Location: location });
  for (const cookie of setCookies) {
    headers.append('Set-Cookie', cookie);
  }
  return new Response(null, { status: 302, headers });
}
