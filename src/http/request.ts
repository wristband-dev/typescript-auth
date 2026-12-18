import type { NodeRequest, RequestOrigin } from '../types';
import { parseCookieHeader } from './cookies';

/**
 * Platform-neutral view of an incoming request. The auth flows only read requests through this interface.
 *
 * @internal
 */
export interface HttpRequest {
  /** The request object the application passed in, handed to `AuthConfig.resolveRequestOrigin`. */
  readonly raw: NodeRequest | Request;
  /** All values of a query parameter, in order. */
  getQueryParams(name: string): string[];
  /** A header value. Multiple values are joined with `,`. */
  getHeader(name: string): string | undefined;
  getCookies(): Record<string, string>;
  /** The protocol of the connection that reached this server, ignoring proxy headers. */
  getConnectionProtocol(): 'http' | 'https';
  /** The host to use when there is no `Host` header (HTTP/2 `:authority`, or the Web request URL's host). */
  getFallbackHost(): string;
}

// Only used to parse the relative Node request URL; the base never leaks into results.
const PLACEHOLDER_ORIGIN = 'http://localhost';

/**
 * Node `IncomingMessage` has `headers` as a plain object (no `headers.get`). Node is checked first because
 * node-mocks-http and some Express 5 setups also expose `headers.get` alongside a `socket`.
 *
 * @internal
 */
export function isNodeRequest(value: unknown): value is NodeRequest {
  if (typeof value !== 'object' || value === null || !('headers' in value)) {
    return false;
  }
  const headers: unknown = value.headers;
  if (typeof headers !== 'object' || headers === null) {
    return false;
  }
  return typeof (headers as { get?: unknown }).get !== 'function' || 'socket' in value;
}

/**
 * Web Standard `Request` has `headers.get()` and a string `url`, and no Node socket.
 *
 * @internal
 */
export function isWebRequest(value: unknown): value is Request {
  if (typeof value !== 'object' || value === null || 'socket' in value) {
    return false;
  }
  const candidate = value as { headers?: { get?: unknown }; url?: unknown };
  return typeof candidate.headers?.get === 'function' && typeof candidate.url === 'string';
}

/**
 * Uses `req.query` when a framework has already parsed it (Express, Next.js Pages Router), since rewrites can put
 * params there that aren't in `req.url`, as nextjs-auth v5's Pages Router does. Otherwise parses `req.url`.
 */
function getNodeQueryParams(request: NodeRequest, searchParams: URLSearchParams, name: string): string[] {
  const query = (request as { query?: unknown }).query;
  if (!query || typeof query !== 'object') {
    return searchParams.getAll(name);
  }
  const value = (query as Record<string, unknown>)[name];
  if (value === undefined) {
    return [];
  }
  if (typeof value === 'string') {
    return [value];
  }
  if (Array.isArray(value) && value.every((item) => typeof item === 'string')) {
    return value;
  }
  // A nested value from a parser like qs (e.g. `?tenant_name[a]=b`) is never valid for these params.
  throw new TypeError(`Invalid [${name}] query parameter`);
}

/** @internal */
export function fromNodeRequest(request: NodeRequest): HttpRequest {
  const searchParams = new URL(request.url ?? '/', PLACEHOLDER_ORIGIN).searchParams;
  return {
    raw: request,
    getQueryParams: (name) => getNodeQueryParams(request, searchParams, name),
    getHeader: (name) => {
      const value = request.headers[name.toLowerCase()];
      return Array.isArray(value) ? value.join(',') : value;
    },
    getCookies: () => {
      const cookie = request.headers.cookie;
      return parseCookieHeader(Array.isArray(cookie) ? cookie.join('; ') : cookie);
    },
    getConnectionProtocol: () => {
      // Plain HTTP sockets leave `encrypted` undefined; TLS sockets set it to true.
      const socket = (request as { socket?: { encrypted?: boolean } | null }).socket;
      return socket?.encrypted ? 'https' : 'http';
    },
    getFallbackHost: () => {
      // HTTP/2 requests carry the host in the :authority pseudo-header instead of Host.
      const authority = request.headers[':authority'];
      return typeof authority === 'string' ? authority : '';
    },
  };
}

/** @internal */
export function fromWebRequest(request: Request): HttpRequest {
  // A Web Request's url is always absolute.
  const url = new URL(request.url);
  return {
    raw: request,
    getQueryParams: (name) => url.searchParams.getAll(name),
    getHeader: (name) => request.headers.get(name) ?? undefined,
    getCookies: () => parseCookieHeader(request.headers.get('cookie') ?? undefined),
    getConnectionProtocol: () => (url.protocol === 'https:' ? 'https' : 'http'),
    getFallbackHost: () => url.host,
  };
}

/**
 * Returns the single value of a query parameter, or `''` when absent.
 *
 * @throws {TypeError} When the parameter appears more than once.
 * @internal
 */
export function getSingleQueryParam(request: HttpRequest, name: string, message?: string): string {
  const values = request.getQueryParams(name);
  if (values.length > 1) {
    throw new TypeError(message ?? `More than one [${name}] query parameter was encountered`);
  }
  return values[0] ?? '';
}

/**
 * The host the browser used, including any port, and its protocol. `host` is `''` when it can't be determined.
 *
 * @internal
 */
export interface Origin {
  host: string;
  protocol: 'http' | 'https';
}

/**
 * Determines the {@link Origin} of a request. One is chosen per SDK instance, from `resolveRequestOrigin` and
 * `trustProxyHeaders`.
 *
 * @internal
 */
export type OriginResolver = (request: HttpRequest) => Origin;

/**
 * Returns the first value of a comma-separated header, trimmed. Each proxy in a chain appends its own value to
 * headers like `X-Forwarded-Host`, so the first value is the one closest to the browser.
 *
 * @returns `undefined` when the header is missing. An empty string when the first value is empty.
 */
function getFirstHeaderValue(request: HttpRequest, name: string): string | undefined {
  return request.getHeader(name)?.split(',')[0]?.trim();
}

/**
 * TLS often terminates at a proxy, so the first `X-Forwarded-Proto` value (`http` or `https` only) takes precedence
 * over the connection protocol. The protocol is only used to validate return URLs and to build absolute redirect
 * URLs, never for access-control decisions.
 */
function getProtocol(request: HttpRequest): 'http' | 'https' {
  const forwardedProto = getFirstHeaderValue(request, 'x-forwarded-proto')?.toLowerCase();
  if (forwardedProto === 'http' || forwardedProto === 'https') {
    return forwardedProto;
  }
  return request.getConnectionProtocol();
}

/**
 * The default. The host comes from the `Host` header; Web runtimes without one fall back to the request URL's host.
 *
 * @internal
 */
export const directOrigin: OriginResolver = (request) => ({
  host: request.getHeader('host') || request.getFallbackHost(),
  protocol: getProtocol(request),
});

/**
 * Used when `trustProxyHeaders` is enabled. The first `X-Forwarded-Host` value takes precedence over the `Host` header.
 *
 * @internal
 */
export const proxyHeadersOrigin: OriginResolver = (request) => ({
  host: getFirstHeaderValue(request, 'x-forwarded-host') || request.getHeader('host') || request.getFallbackHost(),
  protocol: getProtocol(request),
});

// A host is a hostname with an optional port, so it can't contain a path, query, fragment, credentials or whitespace.
const INVALID_HOST_CHARS = /[\s/?#@\\]/;

/**
 * Used when `resolveRequestOrigin` is set. Passes the application's own request object to it and validates the result.
 *
 * @throws {TypeError} When it returns an invalid host or a protocol other than `http` or `https`.
 * @internal
 */
export function customOrigin(resolveRequestOrigin: (request: NodeRequest | Request) => RequestOrigin): OriginResolver {
  return (request) => {
    // Typed as unknown because the application's function can return anything at runtime.
    const origin: unknown = resolveRequestOrigin(request.raw);
    const { host, protocol } = (typeof origin === 'object' && origin !== null ? origin : {}) as Partial<RequestOrigin>;
    if (typeof host !== 'string' || !host || INVALID_HOST_CHARS.test(host)) {
      throw new TypeError('The [resolveRequestOrigin] config must return a [host] with a hostname and optional port.');
    }
    if (protocol !== 'http' && protocol !== 'https') {
      throw new TypeError('The [resolveRequestOrigin] config must return a [protocol] of "http" or "https".');
    }
    return { host, protocol };
  };
}
