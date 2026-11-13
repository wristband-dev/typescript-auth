import { FetchError, InvalidGrantError, WristbandError } from '../errors';
import type { HttpRequest } from '../http/request';
import { getSingleQueryParam } from '../http/request';
import type {
  CallbackData,
  CallbackFailureReason,
  LoginConfig,
  LogoutConfig,
  TokenData,
  TokenResponse,
  UserInfo,
} from '../types';
import { LOGIN_REQUIRED_ERROR, STATE_PARAM_MAX_CHAR_LENGTH, TENANT_PLACEHOLDER_REGEX } from '../utils/constants';
import type { LoginStateCookieSettings } from '../utils/login-state';
import {
  buildClearLoginStateCookie,
  buildLoginStateCookies,
  createLoginState,
  decryptLoginState,
  encryptLoginState,
  findLoginStateCookie,
} from '../utils/login-state';
import { resolveTenantName, validateReturnUrl } from '../utils/request-url';
import { toSafeDomainName, toSafeTenantName } from '../utils/tenant-url';
import {
  createAuthorizationParams,
  getAppLevelAuthorizeUrl,
  getAppLevelLoginUrl,
  getLogoutPath,
  getTenantLevelAuthorizeUrl,
  withQueryParams,
} from '../utils/wristband-urls';
import type { ConfigResolver } from './config-resolver';
import type { WristbandService } from './wristband-service';

/**
 * A redirect plus the `Set-Cookie` values to send with it.
 *
 * @internal
 */
export interface AuthRedirect {
  redirectUrl: string;
  setCookies: string[];
}

/** @internal */
export type CoreCallbackResult =
  | { type: 'completed'; callbackData: CallbackData }
  | { type: 'redirect_required'; reason: CallbackFailureReason; redirectUrl: string };

/** True when nothing was stored at login, or when the values match (DNS names are case-insensitive). */
function sameDomainName(stored: string | undefined, actual: string): boolean {
  return !stored || stored.toLowerCase() === actual.toLowerCase();
}

function toTokenData(tokenResponse: TokenResponse, tokenExpirationBuffer: number): TokenData {
  const expiresIn = tokenResponse.expires_in - tokenExpirationBuffer;
  return {
    accessToken: tokenResponse.access_token,
    expiresAt: Date.now() + expiresIn * 1000,
    expiresIn,
    idToken: tokenResponse.id_token,
    ...(tokenResponse.refresh_token ? { refreshToken: tokenResponse.refresh_token } : {}),
  };
}

/**
 * Platform-neutral implementation of the auth flows. Requests are read through {@link HttpRequest}, and results are
 * returned as data (redirect URL plus `Set-Cookie` values) for the Node or Web layer to write.
 *
 * @internal
 */
export class AuthService {
  private readonly config: ConfigResolver;
  private readonly wristbandService: WristbandService;

  constructor(configResolver: ConfigResolver, wristbandService: WristbandService) {
    this.config = configResolver;
    this.wristbandService = wristbandService;
  }

  async login(request: HttpRequest, loginConfig: LoginConfig = {}): Promise<AuthRedirect> {
    const applicationAuthorizationRequestsEnabled = await this.config.getApplicationAuthorizationRequestsEnabled();
    const clientId = this.config.getClientId();
    const redirectUri = await this.config.getRedirectUri();
    const rootDomain = await this.config.getTenantRootDomain();
    const trustProxyHeaders = this.config.getTrustProxyHeaders();
    const vanityDomain = this.config.getWristbandApplicationVanityDomain();

    // Read and validate all query params up front so duplicates fail before any side effects.
    const tenantCustomDomainParam = getSingleQueryParam(request, 'tenant_custom_domain');
    const tenantName = resolveTenantName(request, rootDomain, trustProxyHeaders);
    const loginHint = getSingleQueryParam(request, 'login_hint');
    const idpHint = getSingleQueryParam(request, 'idp_hint');
    // The LoginConfig return URL takes priority. It is validated later, in callback().
    const returnUrlParam = getSingleQueryParam(request, 'return_url');
    const returnUrl = loginConfig.returnUrl || returnUrlParam || undefined;

    // An unverified tenant custom domain is skipped so resolution falls through to the next precedence.
    const tenantCustomDomain = await this.resolveValidTenantCustomDomain(tenantCustomDomainParam);
    const defaultTenantCustomDomain = toSafeDomainName(loginConfig.defaultTenantCustomDomain);
    const defaultTenantName = toSafeTenantName(loginConfig.defaultTenantName);
    const hasTenant = !!(tenantCustomDomain || tenantName || defaultTenantCustomDomain || defaultTenantName);

    // Without a tenant and with app-level authorization requests disabled, send the user to the app-level login
    // page. No login state cookie is needed.
    if (!hasTenant && !applicationAuthorizationRequestsEnabled) {
      const customApplicationLoginPageUrl = await this.config.getCustomApplicationLoginPageUrl();
      return {
        redirectUrl: getAppLevelLoginUrl(vanityDomain, clientId, { customApplicationLoginPageUrl, returnUrl }),
        setCookies: [],
      };
    }

    // Remember which tenant the Authorize URL targets (same precedence as getTenantLevelAuthorizeUrl), so the callback
    // can reject a tenant that was swapped in the callback URL. Application-level logins have no tenant yet.
    const boundTenant = tenantCustomDomain
      ? { tenantCustomDomain }
      : tenantName
        ? { tenantName }
        : defaultTenantCustomDomain
          ? { tenantCustomDomain: defaultTenantCustomDomain }
          : { tenantName: defaultTenantName };
    const loginState = createLoginState(redirectUri, {
      customState: loginConfig.customState,
      returnUrl,
      ...boundTenant,
    });
    const encryptedLoginState = await encryptLoginState(loginState, this.config.getLoginStateSecret());
    const setCookies = buildLoginStateCookies(
      request.getCookies(),
      loginState.state,
      encryptedLoginState,
      this.getCookieSettings(applicationAuthorizationRequestsEnabled, rootDomain)
    );

    const params = await createAuthorizationParams({
      clientId,
      codeVerifier: loginState.codeVerifier,
      idpHint,
      loginHint,
      redirectUri,
      scopes: this.config.getScopes(),
      state: loginState.state,
    });

    if (!hasTenant) {
      return { redirectUrl: getAppLevelAuthorizeUrl(vanityDomain, params), setCookies };
    }

    const isApplicationCustomDomainActive = await this.config.getIsApplicationCustomDomainActive();
    const redirectUrl = getTenantLevelAuthorizeUrl(vanityDomain, params, {
      defaultTenantCustomDomain,
      defaultTenantName,
      isApplicationCustomDomainActive,
      tenantCustomDomain,
      tenantName,
    });
    return { redirectUrl, setCookies };
  }

  /**
   * @param setCookies - Receives the `Set-Cookie` value that clears the login state cookie as soon as the cookie is
   *   found, so callers can still send it when this method throws.
   */
  async callback(request: HttpRequest, setCookies: string[] = []): Promise<CoreCallbackResult> {
    const applicationAuthorizationRequestsEnabled = await this.config.getApplicationAuthorizationRequestsEnabled();
    const loginUrl = await this.config.getLoginUrl();
    const rootDomain = await this.config.getTenantRootDomain();
    const trustProxyHeaders = this.config.getTrustProxyHeaders();

    // Safety checks: Wristband should never send malformed query params.
    const invalidParam = (name: string): string =>
      `Invalid query parameter [${name}] passed from Wristband during callback`;
    const stateParams = request.getQueryParams('state');
    const paramState = stateParams[0];
    if (stateParams.length !== 1 || !paramState) {
      throw new TypeError(invalidParam('state'));
    }
    const code = getSingleQueryParam(request, 'code', invalidParam('code'));
    const error = getSingleQueryParam(request, 'error', invalidParam('error'));
    const errorDescription = getSingleQueryParam(request, 'error_description', invalidParam('error_description'));
    const tenantCustomDomainParam = getSingleQueryParam(
      request,
      'tenant_custom_domain',
      invalidParam('tenant_custom_domain')
    );

    // The login state cookie, if present, is cleared on every outcome, including errors thrown below.
    const loginStateCookie = findLoginStateCookie(request.getCookies(), paramState);
    if (loginStateCookie) {
      setCookies.push(
        buildClearLoginStateCookie(
          loginStateCookie.name,
          this.getCookieSettings(applicationAuthorizationRequestsEnabled, rootDomain)
        )
      );
    }

    const tenantCustomDomain = await this.resolveValidTenantCustomDomain(tenantCustomDomainParam);
    const tenantName = resolveTenantName(request, rootDomain, trustProxyHeaders);
    if (!tenantName) {
      throw rootDomain
        ? new WristbandError('missing_tenant_subdomain', 'Callback request URL is missing a tenant subdomain')
        : new WristbandError(
            'missing_tenant_name',
            'Callback request is missing the [tenant_name] query parameter from Wristband'
          );
    }

    const tenantLoginUrl = withQueryParams(
      rootDomain ? loginUrl.replace(TENANT_PLACEHOLDER_REGEX, tenantName) : loginUrl,
      {
        tenant_name: rootDomain ? undefined : tenantName,
        tenant_custom_domain: tenantCustomDomain,
      }
    );

    const redirectRequired = (reason: CallbackFailureReason): CoreCallbackResult => ({
      type: 'redirect_required',
      reason,
      redirectUrl: tenantLoginUrl,
    });

    if (!loginStateCookie) {
      return redirectRequired('missing_login_state');
    }
    const loginState = await decryptLoginState(loginStateCookie.value, this.config.getLoginStateSecret());
    if (loginState?.state !== paramState) {
      return redirectRequired('invalid_login_state');
    }
    // The callback URL passes through the user's browser, so its tenant must match the one the login was sent to.
    // Cookies from application-level logins, or from before this check existed, have no tenant to compare.
    if (
      !sameDomainName(loginState.tenantName, tenantName) ||
      (!!tenantCustomDomain && !sameDomainName(loginState.tenantCustomDomain, tenantCustomDomain))
    ) {
      return redirectRequired('invalid_login_state');
    }

    if (error) {
      if (error.toLowerCase() === LOGIN_REQUIRED_ERROR) {
        return redirectRequired('login_required');
      }
      throw new WristbandError(error, errorDescription);
    }
    if (!code) {
      throw new TypeError(invalidParam('code'));
    }

    let tokenResponse: TokenResponse;
    try {
      tokenResponse = await this.wristbandService.getTokens(code, loginState.redirectUri, loginState.codeVerifier);
    } catch (err: unknown) {
      if (err instanceof InvalidGrantError) {
        return redirectRequired('invalid_grant');
      }
      throw new WristbandError('unexpected_error', 'Unexpected error', err instanceof Error ? err : undefined);
    }

    let userinfo: UserInfo;
    try {
      userinfo = await this.wristbandService.getUserinfo(tokenResponse.access_token);
    } catch (err: unknown) {
      throw new WristbandError('unexpected_error', 'Failed to fetch userinfo', err instanceof Error ? err : undefined);
    }
    const returnUrl = validateReturnUrl(request, loginState.returnUrl, {
      applicationAuthorizationRequestsEnabled,
      rootDomain,
      tenantName,
      trustProxyHeaders,
    });

    const callbackData: CallbackData = {
      ...toTokenData(tokenResponse, this.config.getTokenExpirationBuffer()),
      ...(loginState.customState ? { customState: loginState.customState } : {}),
      ...(returnUrl ? { returnUrl } : {}),
      ...(tenantCustomDomain ? { tenantCustomDomain } : {}),
      tenantName,
      userinfo,
    };
    return { type: 'completed', callbackData };
  }

  async logout(request: HttpRequest, logoutConfig: LogoutConfig = {}): Promise<string> {
    if (logoutConfig.state && logoutConfig.state.length > STATE_PARAM_MAX_CHAR_LENGTH) {
      throw new TypeError(`The [state] logout config cannot exceed ${STATE_PARAM_MAX_CHAR_LENGTH} characters.`);
    }

    const clientId = this.config.getClientId();
    const rootDomain = await this.config.getTenantRootDomain();
    const trustProxyHeaders = this.config.getTrustProxyHeaders();
    const vanityDomain = this.config.getWristbandApplicationVanityDomain();
    const tenantCustomDomainParam = getSingleQueryParam(request, 'tenant_custom_domain');
    const tenantName = resolveTenantName(request, rootDomain, trustProxyHeaders);

    if (logoutConfig.refreshToken) {
      try {
        await this.wristbandService.revokeRefreshToken(logoutConfig.refreshToken);
      } catch {
        // Revocation failure must not block logout, but leave a trace (same message as nextjs-auth v5) so a revocation
        // that always fails, e.g. from a wrong client secret, doesn't go unnoticed.
        // eslint-disable-next-line no-console
        console.debug('Revoking the refresh token failed during logout');
      }
    }

    const logoutPath = getLogoutPath(clientId, logoutConfig.redirectUrl, logoutConfig.state);
    const separator = (await this.config.getIsApplicationCustomDomainActive()) ? '.' : '-';
    const tenantLogoutUrl = (name: string): string => `https://${name}${separator}${vanityDomain}${logoutPath}`;

    // Domain precedence. LogoutConfig values usually come from the session, so they are checked like request input.
    // 1) LogoutConfig tenant custom domain
    const configTenantCustomDomain = toSafeDomainName(logoutConfig.tenantCustomDomain);
    if (configTenantCustomDomain) {
      return `https://${configTenantCustomDomain}${logoutPath}`;
    }
    // 2) LogoutConfig tenant name
    const configTenantName = toSafeTenantName(logoutConfig.tenantName);
    if (configTenantName) {
      return tenantLogoutUrl(configTenantName);
    }
    // 3) Verified tenant_custom_domain query param
    const tenantCustomDomain = await this.resolveValidTenantCustomDomain(tenantCustomDomainParam);
    if (tenantCustomDomain) {
      return `https://${tenantCustomDomain}${logoutPath}`;
    }
    // 4) Tenant subdomain, or tenant_name query param
    if (tenantName) {
      return tenantLogoutUrl(tenantName);
    }
    // 5) LogoutConfig redirect URL, when the tenant cannot be resolved
    if (logoutConfig.redirectUrl) {
      return logoutConfig.redirectUrl;
    }
    // 6) App-level Login Endpoint, to start a new app-level authorization request. Skipped when tenant subdomains are
    //    in use and no fallback login URL is available.
    if (await this.config.getApplicationAuthorizationRequestsEnabled()) {
      const loginUrl = await this.config.getLoginUrl();
      const appLoginUrl = TENANT_PLACEHOLDER_REGEX.test(loginUrl) ? await this.config.getFallbackLoginUrl() : loginUrl;
      if (appLoginUrl) {
        return appLoginUrl;
      }
    }
    // 7) Custom or Wristband-hosted application-level login page
    return getAppLevelLoginUrl(vanityDomain, clientId, {
      customApplicationLoginPageUrl: await this.config.getCustomApplicationLoginPageUrl(),
    });
  }

  async getLoginUrl(): Promise<string> {
    return this.config.getLoginUrl();
  }

  async refreshTokenIfExpired(refreshToken: string, expiresAt: number): Promise<TokenData | null> {
    if (!refreshToken || typeof refreshToken !== 'string') {
      throw new TypeError('Refresh token must be a valid string');
    }
    if (!expiresAt || expiresAt < 0) {
      throw new TypeError('The expiresAt field must be an integer greater than 0');
    }
    if (Date.now() <= expiresAt) {
      return null;
    }

    // Transient failures are already retried by WristbandService.
    let tokenResponse: TokenResponse;
    try {
      tokenResponse = await this.wristbandService.refreshToken(refreshToken);
    } catch (error: unknown) {
      if (error instanceof InvalidGrantError) {
        throw new WristbandError('invalid_refresh_token', error.errorDescription, error);
      }
      // Any remaining 4xx also indicates an invalid refresh token.
      if (error instanceof FetchError && error.response.status >= 400 && error.response.status < 500) {
        const body = error.body as { error_description?: unknown } | undefined;
        const description =
          typeof body?.error_description === 'string' ? body.error_description : 'Invalid Refresh Token';
        throw new WristbandError('invalid_refresh_token', description, error);
      }
      throw new WristbandError('unexpected_error', 'Unexpected Error', error instanceof Error ? error : undefined);
    }

    // If Wristband doesn't issue a new refresh token, the current one stays valid (RFC 6749 section 6), so hand it back
    // rather than leaving callers to overwrite their stored token with undefined.
    const tokenData = toTokenData(tokenResponse, this.config.getTokenExpirationBuffer());
    return { ...tokenData, refreshToken: tokenData.refreshToken ?? refreshToken };
  }

  private async resolveValidTenantCustomDomain(tenantCustomDomain: string): Promise<string> {
    // Malformed values are skipped without asking Wristband.
    if (!toSafeDomainName(tenantCustomDomain)) {
      return '';
    }
    try {
      return (await this.wristbandService.validateTenantCustomDomain(tenantCustomDomain)) ? tenantCustomDomain : '';
    } catch (error: unknown) {
      // If Wristband can't confirm the domain (after retries), fail rather than fall through: the next domain in the
      // precedence order could be the wrong tenant or the wrong Wristband logout URL.
      throw new WristbandError('unexpected_error', 'Unexpected Error', error instanceof Error ? error : undefined);
    }
  }

  /**
   * Login state cookies use the root domain when app-level authorization requests are enabled with tenant subdomains,
   * since the callback runs on a tenant subdomain while login may run on the root domain.
   */
  private getCookieSettings(
    applicationAuthorizationRequestsEnabled: boolean,
    rootDomain: string
  ): LoginStateCookieSettings {
    return {
      domain: applicationAuthorizationRequestsEnabled && rootDomain ? `.${rootDomain}` : undefined,
      secure: !this.config.getDangerouslyDisableSecureCookies(),
    };
  }
}
