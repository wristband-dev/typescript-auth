import type { CallbackData, LoginConfig, LogoutConfig, NodeResponse, WristbandAuth } from '../../src';

export type Platform = 'node' | 'web';
export const PLATFORMS: Platform[] = ['node', 'web'];

export interface RequestOptions {
  /** Absolute URL as seen by the browser, e.g. `https://app.example.com/auth/login?tenant_name=acme`. */
  url: string;
  headers?: Record<string, string>;
  cookies?: Record<string, string>;
}

/** Minimal Node response that records headers like `http.ServerResponse`. */
export class MockNodeResponse implements NodeResponse {
  readonly headers = new Map<string, number | string | string[]>();

  getHeader(name: string) {
    return this.headers.get(name.toLowerCase());
  }

  setHeader(name: string, value: number | string | readonly string[]) {
    this.headers.set(name.toLowerCase(), typeof value === 'object' ? [...value] : value);
    return this;
  }

  getSetCookies(): string[] {
    const value = this.headers.get('set-cookie');
    return value === undefined ? [] : Array.isArray(value) ? value : [String(value)];
  }
}

function cookieHeader(cookies: Record<string, string> = {}): string | undefined {
  const entries = Object.entries(cookies);
  return entries.length ? entries.map(([name, value]) => `${name}=${value}`).join('; ') : undefined;
}

export function createNodeRequest({ url, headers = {}, cookies }: RequestOptions) {
  const parsed = new URL(url);
  const cookie = cookieHeader(cookies);
  return {
    method: 'GET',
    url: `${parsed.pathname}${parsed.search}`,
    headers: {
      host: parsed.host,
      ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])),
      ...(cookie ? { cookie } : {}),
    },
    socket: { encrypted: parsed.protocol === 'https:' },
  };
}

export function createWebRequest({ url, headers = {}, cookies }: RequestOptions): Request {
  const cookie = cookieHeader(cookies);
  const requestHeaders = new Headers(headers);
  requestHeaders.set('host', new URL(url).host);
  if (cookie) {
    requestHeaders.set('cookie', cookie);
  }
  return new Request(url, { headers: requestHeaders });
}

/** Platform-neutral view of an auth redirect, so one assertion covers both platforms. */
export interface RedirectOutcome {
  location: string;
  setCookies: string[];
  cacheControl: string | undefined;
  pragma: string | undefined;
  status?: number;
}

function fromWebResponse(response: Response): RedirectOutcome {
  return {
    location: response.headers.get('location') ?? '',
    setCookies: response.headers.getSetCookie(),
    cacheControl: response.headers.get('cache-control') ?? undefined,
    pragma: response.headers.get('pragma') ?? undefined,
    status: response.status,
  };
}

function fromNodeResponse(location: string, res: MockNodeResponse): RedirectOutcome {
  return {
    location,
    setCookies: res.getSetCookies(),
    cacheControl: res.getHeader('cache-control') as string | undefined,
    pragma: res.getHeader('pragma') as string | undefined,
  };
}

export async function runLogin(
  auth: WristbandAuth,
  platform: Platform,
  request: RequestOptions,
  config?: LoginConfig
): Promise<RedirectOutcome> {
  if (platform === 'node') {
    const res = new MockNodeResponse();
    const location = await auth.login(createNodeRequest(request), res, config);
    return fromNodeResponse(location, res);
  }
  return fromWebResponse(await auth.login(createWebRequest(request), config));
}

export async function runLogout(
  auth: WristbandAuth,
  platform: Platform,
  request: RequestOptions,
  config?: LogoutConfig
): Promise<RedirectOutcome> {
  if (platform === 'node') {
    const res = new MockNodeResponse();
    const location = await auth.logout(createNodeRequest(request), res, config);
    return fromNodeResponse(location, res);
  }
  return fromWebResponse(await auth.logout(createWebRequest(request), config));
}

export type CallbackOutcome = RedirectOutcome &
  ({ type: 'completed'; callbackData: CallbackData } | { type: 'redirect_required'; reason: string });

/**
 * Runs the callback on either platform. On Node, a completed callback has no location (the app redirects itself),
 * so `location` is the URL returned by `resolveRedirectUrl` to keep the outcomes comparable.
 */
export async function runCallback(
  auth: WristbandAuth,
  platform: Platform,
  request: RequestOptions,
  resolveRedirectUrl: (request: Request, data: CallbackData) => string | Promise<string> = () => '/home'
): Promise<CallbackOutcome> {
  if (platform === 'node') {
    const res = new MockNodeResponse();
    const result = await auth.callback(createNodeRequest(request), res);
    if (result.type === 'completed') {
      return {
        ...fromNodeResponse('', res),
        type: 'completed',
        callbackData: result.callbackData,
      };
    }
    return { ...fromNodeResponse(result.redirectUrl, res), type: 'redirect_required', reason: result.reason };
  }

  const result = await auth.callback(createWebRequest(request), resolveRedirectUrl);
  const outcome = fromWebResponse(result.response);
  return result.type === 'completed'
    ? { ...outcome, type: 'completed', callbackData: result.callbackData }
    : { ...outcome, type: 'redirect_required', reason: result.reason };
}

/** Parses `name=value; Attr; Attr=value` into a name, value, and lowercase attribute map. */
export function parseSetCookie(setCookie: string) {
  const [pair = '', ...attributes] = setCookie.split(';').map((part) => part.trim());
  const separator = pair.indexOf('=');
  return {
    name: pair.slice(0, separator),
    value: pair.slice(separator + 1),
    attributes: Object.fromEntries(
      attributes.map((attribute) => {
        const [key = '', value = ''] = attribute.split('=');
        return [key.toLowerCase(), value];
      })
    ) as Record<string, string>,
  };
}

/** Logs in on the given platform and returns the request options a matching callback request needs. */
export async function loginForCallback(
  auth: WristbandAuth,
  platform: Platform,
  loginRequest: RequestOptions,
  callbackBaseUrl: string,
  config?: LoginConfig
): Promise<{ callbackRequest: RequestOptions; state: string; cookieName: string; login: RedirectOutcome }> {
  const login = await runLogin(auth, platform, loginRequest, config);
  const state = new URL(login.location).searchParams.get('state') ?? '';
  const newCookie = login.setCookies.map(parseSetCookie).find((cookie) => cookie.attributes['max-age'] !== '0');
  if (!newCookie) {
    throw new Error('Login did not set a login state cookie');
  }
  const callbackUrl = new URL(callbackBaseUrl);
  callbackUrl.searchParams.set('state', state);
  callbackUrl.searchParams.set('code', 'auth-code');
  return {
    callbackRequest: { url: callbackUrl.toString(), cookies: { [newCookie.name]: newCookie.value } },
    state,
    cookieName: newCookie.name,
    login,
  };
}
