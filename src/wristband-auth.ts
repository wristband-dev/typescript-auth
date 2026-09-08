import { AuthService } from './auth-service';
import {
  AuthConfig,
  AuthMiddlewareConfig,
  AuthSession,
  AuthStrategyResult,
  CallbackResult,
  LoginConfig,
  LogoutConfig,
  TokenData,
} from './types';

/**
 * WristbandAuth is a utility interface providing methods for seamless interaction with Wristband
 * for authenticating application users.
 */
export interface WristbandAuth {
  /**
   * Initiates a login request by constructing a redirect URL to Wristband.
   *
   * @param request - Node IncomingMessage/Express Request or Web Standard Request
   * @param response - Optional Node ServerResponse/Express Response or Web Standard Response
   * @param config - Additional configuration for creating an auth request to Wristband
   */
  login(request: unknown, response?: unknown, config?: LoginConfig): Promise<string>;

  /**
   * Receives incoming requests from Wristband with an authorization code.
   */
  callback(request: unknown, response?: unknown): Promise<CallbackResult>;

  /**
   * Revokes the user's refresh token and returns a redirect URL to Wristband's Logout Endpoint.
   */
  logout(request: unknown, response?: unknown, config?: LogoutConfig): Promise<string>;

  /**
   * Checks if the user's access token is expired and refreshes the token, if necessary.
   */
  refreshTokenIfExpired(refreshToken: string, expiresAt: number): Promise<TokenData | null>;

  /**
   * Evaluate SESSION and/or JWT authentication for a request.
   *
   * Framework adapters wrap this (Express middleware, Nest guards). There is no
   * `createAuthMiddleware` in this package.
   *
   * @throws {WristbandError} `session_not_configured` when SESSION strategy is used without a session
   */
  authenticate(request: unknown, config: AuthMiddlewareConfig, session?: AuthSession): Promise<AuthStrategyResult>;
}

/**
 * WristbandAuth implementation. Prefer {@link createWristbandAuth}.
 *
 * @internal
 */
export class WristbandAuthImpl implements WristbandAuth {
  private authService: AuthService;

  constructor(authConfig: AuthConfig) {
    this.authService = new AuthService(authConfig);
  }

  private async discover(): Promise<void> {
    await this.authService.preloadConfig();
  }

  static async createWithDiscovery(authConfig: AuthConfig): Promise<WristbandAuthImpl> {
    const auth = new WristbandAuthImpl(authConfig);
    await auth.discover();
    return auth;
  }

  login(request: unknown, response?: unknown, config?: LoginConfig): Promise<string> {
    return this.authService.login(request, response, config);
  }

  callback(request: unknown, response?: unknown): Promise<CallbackResult> {
    return this.authService.callback(request, response);
  }

  logout(request: unknown, response?: unknown, config?: LogoutConfig): Promise<string> {
    return this.authService.logout(request, response, config);
  }

  refreshTokenIfExpired(refreshToken: string, expiresAt: number): Promise<TokenData | null> {
    return this.authService.refreshTokenIfExpired(refreshToken, expiresAt);
  }

  authenticate(request: unknown, config: AuthMiddlewareConfig, session?: AuthSession): Promise<AuthStrategyResult> {
    return this.authService.authenticate(request, config, session);
  }
}
