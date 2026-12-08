import type { AuthService } from './core/auth-service';
import type { HttpRequest } from './http/request';
import { fromNodeRequest, fromWebRequest, isNodeRequest, isWebRequest } from './http/request';
import { createWebRedirectResponse, writeNodeAuthHeaders } from './http/response';
import type {
  LoginConfig,
  LogoutConfig,
  NodeCallbackResult,
  NodeRequest,
  NodeResponse,
  RedirectUrlResolver,
  TokenData,
  WebCallbackResult,
} from './types';
import { toAbsoluteUrl } from './utils/request-url';

/**
 * Wristband authentication for Node.js and Web Standard runtimes.
 *
 * Every request-handling method has a Node signature (`req, res`), which writes cookies and headers to `res` and
 * returns data, and a Web signature (`request`), which returns a ready-made `Response`.
 */
export interface WristbandAuth {
  /**
   * Starts a login by redirecting to the Wristband Authorize Endpoint (or the application-level login page when no
   * tenant can be resolved and application-level authorization requests are disabled).
   *
   * @returns Node: the URL to redirect to. Web: a 302 `Response` with the login state cookie set.
   */
  login(req: NodeRequest, res: NodeResponse, config?: LoginConfig): Promise<string>;
  login(request: Request, config?: LoginConfig): Promise<Response>;

  /**
   * Completes a login: validates the login state, exchanges the authorization code for tokens, and fetches userinfo.
   * The login state cookie is cleared on every outcome.
   *
   * @param resolveRedirectUrl - Web only: returns where to send the user after a successful login (absolute URL or
   *   path). It is not called when a redirect to the Login Endpoint is required.
   */
  callback(req: NodeRequest, res: NodeResponse): Promise<NodeCallbackResult>;
  callback<R extends Request>(request: R, resolveRedirectUrl: RedirectUrlResolver<R>): Promise<WebCallbackResult>;

  /**
   * Revokes the refresh token (if provided) and redirects to the Wristband Logout Endpoint.
   *
   * @returns Node: the URL to redirect to. Web: a 302 `Response`.
   */
  logout(req: NodeRequest, res: NodeResponse, config?: LogoutConfig): Promise<string>;
  logout(request: Request, config?: LogoutConfig): Promise<Response>;

  /**
   * Refreshes the access token if it has expired.
   *
   * @param expiresAt - Access token expiration in milliseconds since the Unix epoch.
   * @returns New token data, or `null` if the access token has not expired.
   * @throws {WristbandError} `invalid_refresh_token` when the refresh token is rejected, or `unexpected_error`.
   */
  refreshTokenIfExpired(refreshToken: string, expiresAt: number): Promise<TokenData | null>;

  /**
   * Returns your application's Login Endpoint URL, from `AuthConfig.loginUrl` or auto-configuration. It may contain the
   * `{tenant_name}` placeholder, or be a path such as `/auth/login`. Framework integrations use it, for example, to
   * redirect unauthenticated page requests to login.
   *
   * @throws {WristbandError} `sdk_configuration_failed` or `sdk_configuration_invalid` when auto-configuration fails.
   */
  getLoginUrl(): Promise<string>;
}

type ParsedArgs<T> =
  | { platform: 'node'; request: HttpRequest; response: NodeResponse; option: T | undefined }
  | { platform: 'web'; request: HttpRequest; webRequest: Request; option: T | undefined };

function isNodeResponse(value: unknown): value is NodeResponse {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as NodeResponse).setHeader === 'function' &&
    typeof (value as NodeResponse).getHeader === 'function'
  );
}

/**
 * Detects the platform at runtime, since JavaScript callers (and casts) can bypass the overloads.
 */
function parseArgs<T>(methodName: string, first: unknown, second: unknown, third: unknown): ParsedArgs<T> {
  if (isNodeRequest(first)) {
    if (!isNodeResponse(second)) {
      throw new TypeError(`${methodName}() requires a Node.js response object when called with a Node.js request`);
    }
    return { platform: 'node', request: fromNodeRequest(first), response: second, option: third as T | undefined };
  }
  if (isWebRequest(first)) {
    return { platform: 'web', request: fromWebRequest(first), webRequest: first, option: second as T | undefined };
  }
  throw new TypeError('Unsupported request type. Expected a Web Standard Request or a Node.js IncomingMessage.');
}

/**
 * @internal
 */
export class WristbandAuthImpl implements WristbandAuth {
  private readonly authService: AuthService;
  private readonly trustProxyHeaders: boolean;

  constructor(authService: AuthService, trustProxyHeaders: boolean) {
    this.authService = authService;
    this.trustProxyHeaders = trustProxyHeaders;
  }

  login(req: NodeRequest, res: NodeResponse, config?: LoginConfig): Promise<string>;
  login(request: Request, config?: LoginConfig): Promise<Response>;
  async login(first: unknown, second?: unknown, third?: unknown): Promise<string | Response> {
    const args = parseArgs<LoginConfig>('login', first, second, third);
    if (args.platform === 'node') {
      // Like v5's Pages Router, the no-cache headers are set first, so they are on the response even if login throws.
      writeNodeAuthHeaders(args.response, []);
    }
    const { redirectUrl, setCookies } = await this.authService.login(args.request, args.option);
    if (args.platform === 'node') {
      writeNodeAuthHeaders(args.response, setCookies);
      return redirectUrl;
    }
    return createWebRedirectResponse(redirectUrl, setCookies);
  }

  callback(req: NodeRequest, res: NodeResponse): Promise<NodeCallbackResult>;
  callback<R extends Request>(request: R, resolveRedirectUrl: RedirectUrlResolver<R>): Promise<WebCallbackResult>;
  async callback(first: unknown, second: unknown): Promise<NodeCallbackResult | WebCallbackResult> {
    const args = parseArgs<RedirectUrlResolver>('callback', first, second, undefined);

    const setCookies: string[] = [];

    if (args.platform === 'node') {
      // Like v5's Pages Router, the no-cache headers and the login state cookie deletion are written even when the
      // callback throws, so a failed login doesn't leave a stale cookie behind.
      try {
        const result = await this.authService.callback(args.request, setCookies);
        return result.type === 'completed'
          ? { type: 'completed', callbackData: result.callbackData }
          : { type: 'redirect_required', reason: result.reason, redirectUrl: result.redirectUrl };
      } finally {
        writeNodeAuthHeaders(args.response, setCookies);
      }
    }

    const resolveRedirectUrl = args.option;
    if (typeof resolveRedirectUrl !== 'function') {
      throw new TypeError('resolveRedirectUrl must be a function');
    }

    const result = await this.authService.callback(args.request, setCookies);
    if (result.type === 'redirect_required') {
      return {
        type: 'redirect_required',
        reason: result.reason,
        response: createWebRedirectResponse(result.redirectUrl, setCookies),
      };
    }

    const redirectUrl = await resolveRedirectUrl(args.webRequest, result.callbackData);
    if (!redirectUrl || typeof redirectUrl !== 'string') {
      throw new TypeError('resolveRedirectUrl must return a non-empty URL');
    }
    return {
      type: 'completed',
      callbackData: result.callbackData,
      response: createWebRedirectResponse(toAbsoluteUrl(args.request, redirectUrl, this.trustProxyHeaders), setCookies),
    };
  }

  logout(req: NodeRequest, res: NodeResponse, config?: LogoutConfig): Promise<string>;
  logout(request: Request, config?: LogoutConfig): Promise<Response>;
  async logout(first: unknown, second?: unknown, third?: unknown): Promise<string | Response> {
    const args = parseArgs<LogoutConfig>('logout', first, second, third);
    if (args.platform === 'node') {
      // Set first, like login, so the no-cache headers are on the response even if logout throws.
      writeNodeAuthHeaders(args.response, []);
    }
    const redirectUrl = await this.authService.logout(args.request, args.option);
    if (args.platform === 'node') {
      return redirectUrl;
    }
    return createWebRedirectResponse(redirectUrl, []);
  }

  refreshTokenIfExpired(refreshToken: string, expiresAt: number): Promise<TokenData | null> {
    return this.authService.refreshTokenIfExpired(refreshToken, expiresAt);
  }

  getLoginUrl(): Promise<string> {
    return this.authService.getLoginUrl();
  }
}
