import type { IncomingMessage, ServerResponse } from 'http';

import {
  BaseAdapter,
  LoginCookieOptions,
  parseCookieHeader,
  parseQueryParamFromUrl,
  serializeClearCookie,
  serializeLoginCookie,
} from './base';

interface NodeRequestLike extends IncomingMessage {
  query?: Record<string, unknown>;
}

/**
 * Node.js IncomingMessage/ServerResponse adapter.
 *
 * Reads Express-style `req.query` when present (node-mocks-http often has an empty `url`
 * and a parsed `query` object).
 *
 * @internal
 */
export class NodeAdapter extends BaseAdapter {
  declare protected request: NodeRequestLike;
  declare protected response: ServerResponse | undefined;

  getHost(): string | undefined {
    const host = this.request.headers.host;
    if (Array.isArray(host)) {
      return host[0] as string;
    }
    return host;
  }

  getHeader(name: string): string | string[] | undefined {
    const value = this.request.headers[name.toLowerCase()];
    if (value === undefined) {
      return undefined;
    }
    return value;
  }

  getQueryParam(name: string): unknown {
    const query = this.request.query;
    if (query && typeof query === 'object') {
      return query[name];
    }
    return parseQueryParamFromUrl(this.request.url ?? '', name);
  }

  getCookies(): Record<string, string> {
    const cookieHeader = this.request.headers.cookie;
    const header = Array.isArray(cookieHeader) ? cookieHeader.join('; ') : cookieHeader;
    return parseCookieHeader(header);
  }

  setHeader(name: string, value: string): void {
    if (!this.canWrite()) {
      return;
    }
    this.response?.setHeader(name, value);
  }

  setCookie(name: string, value: string, options: LoginCookieOptions): void {
    this.appendSetCookie(serializeLoginCookie(name, value, options));
  }

  clearCookie(name: string, dangerouslyDisableSecureCookies: boolean): void {
    this.appendSetCookie(serializeClearCookie(name, dangerouslyDisableSecureCookies));
  }

  canWrite(): boolean {
    return this.response !== undefined && typeof this.response.setHeader === 'function';
  }

  private appendSetCookie(cookieString: string): void {
    if (!this.canWrite()) {
      return;
    }

    const response = this.response as ServerResponse;
    const existingCookies = response.getHeader('Set-Cookie');

    if (!existingCookies) {
      response.setHeader('Set-Cookie', cookieString);
    } else if (Array.isArray(existingCookies)) {
      response.setHeader('Set-Cookie', [...existingCookies.map(String), cookieString]);
    } else {
      response.setHeader('Set-Cookie', [existingCookies.toString(), cookieString]);
    }
  }
}
