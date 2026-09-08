import type { IncomingMessage, ServerResponse } from 'http';

/**
 * Cookie options for login-state cookies.
 * Max-Age is in seconds, matching express-auth.
 *
 * @internal
 */
export type LoginCookieOptions = {
  maxAge: number;
  dangerouslyDisableSecureCookies: boolean;
};

/**
 * Internal HTTP adapter for reading requests and writing cookies/headers
 * without exposing a public HTTP context type.
 *
 * @internal
 */
export abstract class BaseAdapter {
  protected request: Request | IncomingMessage;
  protected response: Response | ServerResponse | undefined;

  constructor(request: unknown, response?: unknown) {
    this.request = request as Request | IncomingMessage;
    this.response = response as Response | ServerResponse | undefined;
  }

  abstract getHost(): string | undefined;
  abstract getHeader(name: string): string | string[] | undefined;
  abstract getQueryParam(name: string): unknown;
  abstract getCookies(): Record<string, string>;
  abstract setHeader(name: string, value: string): void;
  abstract setCookie(name: string, value: string, options: LoginCookieOptions): void;
  abstract clearCookie(name: string, dangerouslyDisableSecureCookies: boolean): void;
  abstract canWrite(): boolean;
}

/**
 * Utility class for detecting the execution platform of a request object.
 *
 * Node is preferred over Web when both could match. node-mocks-http and Express 5
 * can expose `headers.get`, so "has headers.get ⇒ Web" would misclassify mocks.
 *
 * @internal
 */
export class PlatformDetector {
  private static hasProps(obj: unknown, ...props: string[]): obj is Record<string, unknown> {
    if (typeof obj !== 'object' || obj === null) {
      return false;
    }
    return props.every((prop) => prop in obj);
  }

  /**
   * Node IncomingMessage (including Express and node-mocks-http).
   *
   * Node if `method`+`url`+`headers` and (`socket` in obj **or** `headers.get` is not a function).
   * Also treats a plain headers object (no `headers.get`) as Node so Express-style mocks work.
   */
  static isNodeRequest(obj: unknown): obj is IncomingMessage {
    if (typeof obj !== 'object' || obj === null || !('headers' in obj)) {
      return false;
    }

    const record = obj as Record<string, unknown>;
    const headers = record.headers as Record<string, unknown> | undefined;
    const hasSocket = 'socket' in record;
    const headersGetIsFn = typeof headers?.get === 'function';

    if (headersGetIsFn && !hasSocket) {
      return false;
    }

    if (headers && typeof headers === 'object' && !headersGetIsFn) {
      return true;
    }

    return typeof record.method === 'string' && (hasSocket || !headersGetIsFn);
  }

  /**
   * Web Standard Request.
   *
   * Web if `headers.get` is a function, `url` is a string, and there is no `socket`.
   */
  static isWebRequest(obj: unknown): obj is Request {
    if (!this.hasProps(obj, 'headers', 'url')) {
      return false;
    }

    if ('socket' in obj) {
      return false;
    }

    const headers = obj.headers as Record<string, unknown>;
    return typeof headers.get === 'function' && typeof obj.url === 'string';
  }
}

/**
 * Parse a Cookie header into name/value pairs.
 *
 * @internal
 */
export function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {};

  if (!cookieHeader) {
    return cookies;
  }

  cookieHeader.split(';').forEach((cookie) => {
    const parts = cookie.split('=');
    const name = parts[0].trim();
    const value = parts.slice(1).join('=').trim();
    if (name) {
      cookies[name] = decodeURIComponent(value);
    }
  });

  return cookies;
}

/**
 * Serialize a login-state cookie. Max-Age is seconds.
 *
 * @internal
 */
export function serializeLoginCookie(name: string, value: string, options: LoginCookieOptions): string {
  const { maxAge, dangerouslyDisableSecureCookies } = options;
  return `${name}=${encodeURIComponent(value)}; HttpOnly; Path=/; Max-Age=${maxAge}; SameSite=Lax${
    dangerouslyDisableSecureCookies ? '' : '; Secure'
  }`;
}

/**
 * Serialize a cookie deletion header. Max-Age is seconds (0).
 *
 * @internal
 */
export function serializeClearCookie(cookieName: string, dangerouslyDisableSecureCookies: boolean): string {
  return `${cookieName}=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax${
    dangerouslyDisableSecureCookies ? '' : '; Secure'
  }`;
}

/**
 * Parse query string values from a URL path or absolute URL.
 * Duplicate keys are returned as an array so callers can throw like Express.
 *
 * @internal
 */
export function parseQueryParamFromUrl(url: string, name: string): unknown {
  const queryString = url.includes('?') ? url.slice(url.indexOf('?') + 1) : '';
  if (!queryString) {
    return undefined;
  }

  const params = new URLSearchParams(queryString);
  const values = params.getAll(name);
  if (values.length === 0) {
    return undefined;
  }
  if (values.length === 1) {
    return values[0];
  }
  return values;
}
