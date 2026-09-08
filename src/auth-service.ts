import {
  createWristbandJwtValidator,
  WristbandJwtValidator,
  WristbandJwtValidatorConfig,
} from '@wristband/typescript-jwt';

import { BaseAdapter, createAdapter } from './adapters';
import { LOGIN_REQUIRED_ERROR, TENANT_PLACEHOLDER_REGEX } from './utils/constants';
import {
  clearOldestLoginStateCookie,
  createLoginState,
  createLoginStateCookie,
  decryptLoginState,
  encryptLoginState,
  getAndClearLoginStateCookie,
  getOAuthAuthorizeUrl,
  isExpired,
  resolveTenantCustomDomainParam,
  resolveTenantName,
} from './utils';
import { WristbandService } from './wristband-service';
import {
  AuthConfig,
  AuthMiddlewareConfig,
  AuthSession,
  AuthStrategy,
  AuthStrategyResult,
  CallbackData,
  CallbackResult,
  LoginConfig,
  LoginState,
  LogoutConfig,
  NormalizedAuthMiddlewareConfig,
  TokenData,
  UserInfo,
  WristbandTokenResponse,
} from './types';
import { FetchError, InvalidGrantError, WristbandError } from './error';
import { ConfigResolver } from './config-resolver';
import { isValidCsrf, normalizeAuthMiddlewareConfig } from './utils/middleware';

/**
 * Core service class that handles Wristband authentication operations.
 *
 * @internal
 */
export class AuthService {
  private wristbandService: WristbandService;
  private configResolver: ConfigResolver;
  private jwtValidator?: WristbandJwtValidator;

  constructor(authConfig: AuthConfig) {
    this.configResolver = new ConfigResolver(authConfig);
    this.wristbandService = new WristbandService(
      this.configResolver.getWristbandApplicationVanityDomain(),
      this.configResolver.getClientId(),
      this.configResolver.getClientSecret()
    );
  }

  async preloadConfig(): Promise<void> {
    if (!this.configResolver.getAutoConfigureEnabled()) {
      throw new WristbandError(
        'Cannot preload configs when autoConfigureEnabled is false. Use createWristbandAuth() instead.'
      );
    }
    await this.configResolver.preloadSdkConfig();
  }

  private async resolveValidTenantCustomDomain(tenantCustomDomain: string): Promise<string> {
    if (!tenantCustomDomain) {
      return '';
    }

    const isValid = await this.wristbandService.validateTenantCustomDomain(tenantCustomDomain);
    return isValid ? tenantCustomDomain : '';
  }

  async login(request: unknown, response?: unknown, config: LoginConfig = {}): Promise<string> {
    const adapter = createAdapter(request, response);
    adapter.setHeader('Cache-Control', 'no-store');
    adapter.setHeader('Pragma', 'no-cache');

    const clientId = this.configResolver.getClientId();
    const customApplicationLoginPageUrl = await this.configResolver.getCustomApplicationLoginPageUrl();
    const dangerouslyDisableSecureCookies = this.configResolver.getDangerouslyDisableSecureCookies();
    const isApplicationCustomDomainActive = await this.configResolver.getIsApplicationCustomDomainActive();
    const loginStateSecret = this.configResolver.getLoginStateSecret();
    const parseTenantFromRootDomain = await this.configResolver.getParseTenantFromRootDomain();
    const redirectUri = await this.configResolver.getRedirectUri();
    const scopes = this.configResolver.getScopes();
    const wristbandApplicationVanityDomain = this.configResolver.getWristbandApplicationVanityDomain();

    const tenantCustomDomain: string = await this.resolveValidTenantCustomDomain(
      resolveTenantCustomDomainParam(request)
    );
    const tenantName: string = resolveTenantName(request, parseTenantFromRootDomain);
    const defaultTenantCustomDomain: string = config.defaultTenantCustomDomain ?? '';
    const defaultTenantName: string = config.defaultTenantName ?? '';

    if (!tenantCustomDomain && !tenantName && !defaultTenantCustomDomain && !defaultTenantName) {
      const apploginUrl = customApplicationLoginPageUrl || `https://${wristbandApplicationVanityDomain}/login`;
      return `${apploginUrl}?client_id=${clientId}`;
    }

    const customState =
      !!config.customState && !!Object.keys(config.customState).length ? config.customState : undefined;
    const loginState: LoginState = createLoginState(request, redirectUri, { customState, returnUrl: config.returnUrl });

    clearOldestLoginStateCookie(request, response, dangerouslyDisableSecureCookies);
    const encryptedLoginState: string = await encryptLoginState(loginState, loginStateSecret);
    createLoginStateCookie(request, response, loginState.state, encryptedLoginState, dangerouslyDisableSecureCookies);

    return getOAuthAuthorizeUrl(request, {
      wristbandApplicationVanityDomain,
      isApplicationCustomDomainActive,
      clientId,
      redirectUri,
      state: loginState.state,
      codeVerifier: loginState.codeVerifier,
      scopes,
      tenantCustomDomain,
      tenantName,
      defaultTenantCustomDomain,
      defaultTenantName,
    });
  }

  async callback(request: unknown, response?: unknown): Promise<CallbackResult> {
    const adapter = createAdapter(request, response);
    adapter.setHeader('Cache-Control', 'no-store');
    adapter.setHeader('Pragma', 'no-cache');

    const dangerouslyDisableSecureCookies = this.configResolver.getDangerouslyDisableSecureCookies();
    const loginStateSecret = this.configResolver.getLoginStateSecret();
    const loginUrl = await this.configResolver.getLoginUrl();
    const parseTenantFromRootDomain = await this.configResolver.getParseTenantFromRootDomain();
    const tokenExpirationBuffer = this.configResolver.getTokenExpirationBuffer();

    const code = adapter.getQueryParam('code');
    const paramState = adapter.getQueryParam('state');
    const error = adapter.getQueryParam('error');
    const errorDescription = adapter.getQueryParam('error_description');
    const tenantCustomDomainParam = adapter.getQueryParam('tenant_custom_domain');

    if (!paramState || typeof paramState !== 'string') {
      throw new TypeError('Invalid query parameter [state] passed from Wristband during callback');
    }
    if (!!code && typeof code !== 'string') {
      throw new TypeError('Invalid query parameter [code] passed from Wristband during callback');
    }
    if (!!error && typeof error !== 'string') {
      throw new TypeError('Invalid query parameter [error] passed from Wristband during callback');
    }
    if (!!errorDescription && typeof errorDescription !== 'string') {
      throw new TypeError('Invalid query parameter [error_description] passed from Wristband during callback');
    }
    if (!!tenantCustomDomainParam && typeof tenantCustomDomainParam !== 'string') {
      throw new TypeError('Invalid query parameter [tenant_custom_domain] passed from Wristband during callback');
    }

    const tenantCustomDomain: string = await this.resolveValidTenantCustomDomain(
      typeof tenantCustomDomainParam === 'string' ? tenantCustomDomainParam : ''
    );

    const resolvedTenantName: string = resolveTenantName(request, parseTenantFromRootDomain);
    if (!resolvedTenantName) {
      throw new WristbandError(
        parseTenantFromRootDomain ? 'missing_tenant_subdomain' : 'missing_tenant_name',
        parseTenantFromRootDomain
          ? 'Callback request URL is missing a tenant subdomain'
          : 'Callback request is missing the [tenant_name] query parameter from Wristband'
      );
    }

    let tenantLoginUrl: string = parseTenantFromRootDomain
      ? loginUrl.replace(TENANT_PLACEHOLDER_REGEX, resolvedTenantName)
      : `${loginUrl}?tenant_name=${resolvedTenantName}`;
    if (tenantCustomDomain) {
      tenantLoginUrl = `${tenantLoginUrl}${parseTenantFromRootDomain ? '?' : '&'}tenant_custom_domain=${tenantCustomDomain}`;
    }

    const loginStateCookie: string = getAndClearLoginStateCookie(request, response, dangerouslyDisableSecureCookies);
    if (!loginStateCookie) {
      return { type: 'redirect_required', redirectUrl: tenantLoginUrl, reason: 'missing_login_state' };
    }
    const loginState: LoginState = await decryptLoginState(loginStateCookie, loginStateSecret);
    const { codeVerifier, customState, redirectUri, returnUrl, state: cookieState } = loginState;

    if (paramState !== cookieState) {
      return { type: 'redirect_required', redirectUrl: tenantLoginUrl, reason: 'invalid_login_state' };
    }
    if (typeof error === 'string' && error) {
      if (error.toLowerCase() === LOGIN_REQUIRED_ERROR) {
        return { type: 'redirect_required', redirectUrl: tenantLoginUrl, reason: 'login_required' };
      }
      throw new WristbandError(error, typeof errorDescription === 'string' ? errorDescription : undefined);
    }

    if (typeof code !== 'string' || !code) {
      throw new TypeError('Invalid query parameter [code] passed from Wristband during callback');
    }

    let tokenResponse: WristbandTokenResponse;
    try {
      tokenResponse = await this.wristbandService.getTokens(code, redirectUri, codeVerifier);
    } catch (err: unknown) {
      if (err instanceof InvalidGrantError) {
        return { type: 'redirect_required', redirectUrl: tenantLoginUrl, reason: 'invalid_grant' };
      }
      throw new WristbandError('unexpected_error', 'Unexpected error', err instanceof Error ? err : undefined);
    }

    const {
      access_token: accessToken,
      id_token: idToken,
      refresh_token: refreshToken,
      expires_in: expiresIn,
    } = tokenResponse;

    let userinfo: UserInfo;
    try {
      userinfo = await this.wristbandService.getUserInfo(accessToken);
    } catch (err: unknown) {
      throw new WristbandError('unexpected_error', 'Unexpected error', err instanceof Error ? err : undefined);
    }

    const resolvedExpiresIn = expiresIn - (tokenExpirationBuffer || 0);
    const resolvedExpiresAt = Date.now() + resolvedExpiresIn * 1000;

    const callbackData: CallbackData = {
      accessToken,
      ...(!!customState && { customState }),
      expiresAt: resolvedExpiresAt,
      expiresIn: resolvedExpiresIn,
      idToken,
      ...(!!refreshToken && { refreshToken }),
      ...(!!returnUrl && { returnUrl }),
      ...(!!tenantCustomDomain && { tenantCustomDomain }),
      tenantName: resolvedTenantName,
      userinfo,
    };

    return { type: 'completed', callbackData };
  }

  async logout(
    request: unknown,
    response?: unknown,
    config: LogoutConfig = { tenantCustomDomain: '' }
  ): Promise<string> {
    const adapter = createAdapter(request, response);
    adapter.setHeader('Cache-Control', 'no-store');
    adapter.setHeader('Pragma', 'no-cache');

    const clientId = this.configResolver.getClientId();
    const customApplicationLoginPageUrl = await this.configResolver.getCustomApplicationLoginPageUrl();
    const isApplicationCustomDomainActive = await this.configResolver.getIsApplicationCustomDomainActive();
    const parseTenantFromRootDomain = await this.configResolver.getParseTenantFromRootDomain();
    const wristbandApplicationVanityDomain = this.configResolver.getWristbandApplicationVanityDomain();

    if (config.refreshToken) {
      try {
        await this.wristbandService.revokeRefreshToken(config.refreshToken);
      } catch {
        // No need to block logout execution if revoking fails
      }
    }

    if (config.state && config.state.length > 512) {
      throw new TypeError('The [state] logout config cannot exceed 512 characters.');
    }

    const logoutRedirectUrl: string = config.redirectUrl ? `&redirect_url=${config.redirectUrl}` : '';
    const state: string = config.state ? `&state=${config.state}` : '';
    const logoutPath: string = `/api/v1/logout?client_id=${clientId}${logoutRedirectUrl}${state}`;
    const separator = isApplicationCustomDomainActive ? '.' : '-';
    const tenantCustomDomainParam: string = await this.resolveValidTenantCustomDomain(
      resolveTenantCustomDomainParam(request)
    );
    const tenantName: string = resolveTenantName(request, parseTenantFromRootDomain);

    if (config.tenantCustomDomain) {
      return `https://${config.tenantCustomDomain}${logoutPath}`;
    }

    if (config.tenantName) {
      return `https://${config.tenantName}${separator}${wristbandApplicationVanityDomain}${logoutPath}`;
    }

    if (tenantCustomDomainParam) {
      return `https://${tenantCustomDomainParam}${logoutPath}`;
    }

    if (tenantName) {
      return `https://${tenantName}${separator}${wristbandApplicationVanityDomain}${logoutPath}`;
    }

    const appLoginUrl: string = customApplicationLoginPageUrl || `https://${wristbandApplicationVanityDomain}/login`;
    return config.redirectUrl ?? `${appLoginUrl}?client_id=${clientId}`;
  }

  async refreshTokenIfExpired(refreshToken: string, expiresAt: number): Promise<TokenData | null> {
    const tokenExpirationBuffer = this.configResolver.getTokenExpirationBuffer();

    if (!refreshToken) {
      throw new TypeError('Refresh token must be a valid string');
    }
    if (!expiresAt || expiresAt < 0) {
      throw new TypeError('The expiresAt field must be an integer greater than 0');
    }

    if (!isExpired(expiresAt)) {
      return null;
    }

    try {
      const tokenResponse = await this.wristbandService.refreshToken(refreshToken);
      const {
        access_token: accessToken,
        id_token: idToken,
        expires_in: expiresIn,
        refresh_token: responseRefreshToken,
      } = tokenResponse;

      const resolvedExpiresIn = expiresIn - (tokenExpirationBuffer || 0);
      const resolvedExpiresAt = Date.now() + resolvedExpiresIn * 1000;

      return {
        accessToken,
        idToken,
        refreshToken: responseRefreshToken,
        expiresAt: resolvedExpiresAt,
        expiresIn: resolvedExpiresIn,
      };
    } catch (error: unknown) {
      if (error instanceof InvalidGrantError) {
        throw new WristbandError('invalid_refresh_token', error.errorDescription, error);
      }

      if (
        error instanceof FetchError &&
        error.response &&
        (error.response as { status: number }).status >= 400 &&
        (error.response as { status: number }).status < 500
      ) {
        const body = error.body;
        const errorDescription =
          body && typeof body === 'object' && 'error_description' in body && typeof body.error_description === 'string'
            ? body.error_description
            : 'Invalid Refresh Token';
        throw new WristbandError('invalid_refresh_token', errorDescription, error);
      }

      throw new WristbandError('unexpected_error', 'Unexpected Error', error instanceof Error ? error : undefined);
    }
  }

  /**
   * Evaluate SESSION and/or JWT authentication for a request.
   *
   * `session_not_configured` is thrown as WristbandError (not returned as a failure reason).
   */
  async authenticate(
    request: unknown,
    config: AuthMiddlewareConfig,
    session?: AuthSession
  ): Promise<AuthStrategyResult> {
    const normalizedConfig = normalizeAuthMiddlewareConfig(config);
    const adapter = createAdapter(request);

    let result: AuthStrategyResult = { authenticated: false, reason: 'not_authenticated' };

    for (let i = 0; i < normalizedConfig.authStrategies.length; i += 1) {
      const strategy = normalizedConfig.authStrategies[i];

      if (strategy === 'SESSION' && (!session || typeof session.save !== 'function')) {
        throw new WristbandError(
          'session_not_configured',
          'The Wristband session middleware must be used before any auth middleware.'
        );
      }

      // eslint-disable-next-line no-await-in-loop
      result = await this.tryAuthStrategy(adapter, strategy, normalizedConfig, session);

      if (result.authenticated) {
        break;
      }
    }

    return result;
  }

  private async tryAuthStrategy(
    adapter: BaseAdapter,
    strategy: AuthStrategy,
    config: NormalizedAuthMiddlewareConfig,
    session?: AuthSession
  ): Promise<AuthStrategyResult> {
    if (strategy === 'SESSION') {
      const { sessionOptions, csrfTokenHeaderName } = config.sessionConfig;
      const currentSession = session as AuthSession;

      try {
        const { csrfToken, expiresAt, isAuthenticated, refreshToken } = currentSession;

        if (!isAuthenticated) {
          return { authenticated: false, reason: 'not_authenticated' };
        }

        if (sessionOptions?.enableCsrfProtection && !isValidCsrf(adapter, csrfToken, csrfTokenHeaderName)) {
          return { authenticated: false, reason: 'csrf_failed' };
        }

        if (refreshToken && expiresAt !== undefined) {
          try {
            const tokenData = await this.refreshTokenIfExpired(refreshToken, expiresAt);
            if (tokenData) {
              currentSession.accessToken = tokenData.accessToken;
              currentSession.expiresAt = tokenData.expiresAt;
              currentSession.refreshToken = tokenData.refreshToken;
            }
          } catch {
            return { authenticated: false, reason: 'token_refresh_failed' };
          }
        }

        await currentSession.save();
        return { authenticated: true, usedStrategy: 'SESSION' };
      } catch {
        return { authenticated: false, reason: 'unexpected_error' };
      }
    }

    if (strategy === 'JWT') {
      try {
        const jwtValidator = this.getJwtValidator(config.jwtConfig);
        const authorizationHeader = adapter.getHeader('authorization');

        let bearerToken: string;
        try {
          bearerToken = jwtValidator.extractBearerToken(authorizationHeader);
        } catch {
          return { authenticated: false, reason: 'not_authenticated' };
        }

        if (!bearerToken) {
          return { authenticated: false, reason: 'not_authenticated' };
        }

        const validationResult = await jwtValidator.validate(bearerToken);
        const { isValid, payload } = validationResult;
        if (!isValid || !payload) {
          return { authenticated: false, reason: 'not_authenticated' };
        }

        return { authenticated: true, usedStrategy: 'JWT', jwtPayload: payload, jwt: bearerToken };
      } catch {
        return { authenticated: false, reason: 'unexpected_error' };
      }
    }

    return { authenticated: false, reason: 'unexpected_error' };
  }

  private getJwtValidator(
    jwtConfig: Pick<WristbandJwtValidatorConfig, 'jwksCacheMaxSize' | 'jwksCacheTtl'>
  ): WristbandJwtValidator {
    if (!this.jwtValidator) {
      const wristbandApplicationVanityDomain = this.configResolver.getWristbandApplicationVanityDomain();
      this.jwtValidator = createWristbandJwtValidator({
        wristbandApplicationVanityDomain,
        jwksCacheMaxSize: jwtConfig?.jwksCacheMaxSize,
        jwksCacheTtl: jwtConfig?.jwksCacheTtl,
      });
    }
    return this.jwtValidator;
  }
}
