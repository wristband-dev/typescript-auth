import {
  BaseAdapter,
  LoginCookieOptions,
  parseCookieHeader,
  parseQueryParamFromUrl,
  serializeClearCookie,
  serializeLoginCookie,
} from './base';

/**
 * Web Standard Request/Response adapter.
 *
 * @internal
 */
export class WebStandardAdapter extends BaseAdapter {
  declare protected request: Request;
  declare protected response: Response | undefined;

  getHost(): string | undefined {
    const headerHost = this.request.headers.get('host');
    if (headerHost) {
      return headerHost;
    }

    try {
      return new URL(this.request.url).host;
    } catch {
      return undefined;
    }
  }

  getHeader(name: string): string | string[] | undefined {
    const value = this.request.headers.get(name);
    return value ?? undefined;
  }

  getQueryParam(name: string): unknown {
    return parseQueryParamFromUrl(this.request.url, name);
  }

  getCookies(): Record<string, string> {
    return parseCookieHeader(this.request.headers.get('cookie') ?? undefined);
  }

  setHeader(name: string, value: string): void {
    if (!this.canWrite()) {
      return;
    }
    this.response?.headers.set(name, value);
  }

  setCookie(name: string, value: string, options: LoginCookieOptions): void {
    if (!this.canWrite()) {
      return;
    }
    this.response?.headers.append('set-cookie', serializeLoginCookie(name, value, options));
  }

  clearCookie(name: string, dangerouslyDisableSecureCookies: boolean): void {
    if (!this.canWrite()) {
      return;
    }
    this.response?.headers.append('set-cookie', serializeClearCookie(name, dangerouslyDisableSecureCookies));
  }

  canWrite(): boolean {
    return this.response !== undefined && typeof this.response.headers?.set === 'function';
  }
}
