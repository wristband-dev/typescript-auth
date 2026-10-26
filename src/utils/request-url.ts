import { WristbandError } from '../errors';
import type { HttpRequest } from '../http/request';
import { getRequestHost, getRequestProtocol, getSingleQueryParam } from '../http/request';
import { toSafeTenantName } from './tenant-url';

/**
 * Returns the tenant subdomain when the request host is `{tenant}.{rootDomain}`, otherwise `''`.
 *
 * @internal
 */
export function parseTenantSubdomain(request: HttpRequest, rootDomain: string, trustProxyHeaders: boolean): string {
  const host = getRequestHost(request, trustProxyHeaders);
  if (!host) {
    return '';
  }
  // Hostnames are case-insensitive; the root domain is already lowercase because it was parsed with URL.
  const hostname = (host.split(':')[0] ?? '').toLowerCase();
  const dotIndex = hostname.indexOf('.');
  return dotIndex > 0 && hostname.substring(dotIndex + 1) === rootDomain ? hostname.substring(0, dotIndex) : '';
}

/**
 * Resolves the tenant name from the subdomain when tenant subdomains are in use, otherwise from the `tenant_name`
 * query parameter. Values that are not a valid DNS label are ignored.
 *
 * @internal
 */
export function resolveTenantName(request: HttpRequest, rootDomain: string, trustProxyHeaders: boolean): string {
  return toSafeTenantName(
    rootDomain
      ? parseTenantSubdomain(request, rootDomain, trustProxyHeaders)
      : getSingleQueryParam(request, 'tenant_name')
  );
}

/**
 * Converts a URL or path to an absolute URL, resolved against the request origin.
 *
 * @throws {TypeError} When the URL is relative and the request origin cannot be determined.
 * @internal
 */
export function toAbsoluteUrl(request: HttpRequest, url: string, trustProxyHeaders: boolean): string {
  const host = getRequestHost(request, trustProxyHeaders);
  const origin = host ? `${getRequestProtocol(request)}://${host}` : undefined;
  return new URL(url, origin).toString();
}

/**
 * Validates the return URL stored at login, preventing open redirects. Relative URLs are resolved against the request
 * origin. The protocol must match the request's, and the hostname must be the request hostname or the tenant root
 * domain. When application-level authorization requests are enabled, a root-domain URL is rewritten to the tenant's
 * subdomain.
 *
 * Returns the return URL as stored (relative paths stay relative), the rewritten absolute URL, or `undefined` if it is
 * missing, malformed, or not allowed.
 *
 * @internal
 */
export function validateReturnUrl(
  request: HttpRequest,
  returnUrl: string | undefined,
  options: {
    applicationAuthorizationRequestsEnabled: boolean;
    rootDomain: string;
    tenantName: string;
    trustProxyHeaders: boolean;
  }
): string | undefined {
  const { applicationAuthorizationRequestsEnabled, rootDomain, tenantName, trustProxyHeaders } = options;
  if (!tenantName) {
    throw new WristbandError('missing_tenant_name', 'Tenant name is required to validate returnUrl');
  }
  if (!returnUrl) {
    return undefined;
  }

  const host = getRequestHost(request, trustProxyHeaders);
  if (!host) {
    return undefined;
  }

  try {
    const protocol = getRequestProtocol(request);
    // Parsed with URL rather than split on ':' so IPv6 hosts and ports are handled correctly.
    const requestUrl = new URL(`${protocol}://${host}`);
    const url = new URL(returnUrl, requestUrl);

    if (url.protocol !== `${protocol}:` || (url.hostname !== rootDomain && url.hostname !== requestUrl.hostname)) {
      return undefined;
    }
    if (rootDomain && applicationAuthorizationRequestsEnabled && url.hostname === rootDomain) {
      url.hostname = `${tenantName}.${url.hostname}`;
      return url.toString();
    }
    // Otherwise keep the original value, as nextjs-auth v5 does. A relative path stays relative so the browser resolves
    // it against the public origin, which can differ from the host this server sees behind a reverse proxy.
    return returnUrl;
  } catch {
    return undefined;
  }
}
