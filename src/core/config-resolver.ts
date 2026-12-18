import { WristbandError } from '../errors';
import type { HttpRequest, Origin, OriginResolver } from '../http/request';
import { customOrigin, directOrigin, proxyHeadersOrigin } from '../http/request';
import type { AuthConfig, SdkConfiguration } from '../types';
import {
  DEFAULT_SCOPES,
  DEFAULT_TOKEN_EXPIRATION_BUFFER_SEC,
  TENANT_PLACEHOLDER_MSG,
  TENANT_PLACEHOLDER_REGEX,
} from '../utils/constants';
import { deriveFallbackLoginUrl, deriveTenantRootDomain, isTenantPlaceholderPositionValid } from '../utils/tenant-url';
import type { WristbandService } from './wristband-service';

function isBlank(value: string | undefined): boolean {
  return !value?.trim();
}

/**
 * Throws when exactly one of the two URLs contains the `{tenant_name}` placeholder.
 */
function assertPlaceholderPairing(
  loginUrl: string,
  redirectUri: string,
  createError: (message: string) => Error,
  prefix = ''
): void {
  const loginUrlHasPlaceholder = TENANT_PLACEHOLDER_REGEX.test(loginUrl);
  const redirectUriHasPlaceholder = TENANT_PLACEHOLDER_REGEX.test(redirectUri);
  if (loginUrlHasPlaceholder && !redirectUriHasPlaceholder) {
    throw createError(
      `The ${prefix}[redirectUri] must contain the ${TENANT_PLACEHOLDER_MSG} when the ${prefix}[loginUrl] contains it.`
    );
  }
  if (!loginUrlHasPlaceholder && redirectUriHasPlaceholder) {
    throw createError(
      `The ${prefix}[redirectUri] cannot contain the ${TENANT_PLACEHOLDER_MSG} when the ${prefix}[loginUrl] does not contain it.`
    );
  }
}

/**
 * The `{tenant_name}` placeholder is not valid in a hostname, so it is swapped for a sample label before parsing.
 */
function isAbsoluteHttpUrl(url: string): boolean {
  try {
    const { protocol } = new URL(url.replace(TENANT_PLACEHOLDER_REGEX, 'tenant'));
    return protocol === 'https:' || protocol === 'http:';
  } catch {
    return false;
  }
}

/** These URLs are registered in the Wristband dashboard, so they must be absolute. */
function assertAbsoluteUrl(configName: string, url: string, createError: (message: string) => Error): void {
  if (!isAbsoluteHttpUrl(url)) {
    throw createError(`The [${configName}] must be an absolute http(s) URL.`);
  }
}

function assertPlaceholderPosition(configName: 'loginUrl' | 'redirectUri', url: string): void {
  if (!isTenantPlaceholderPositionValid(url)) {
    throw new TypeError(
      `The [${configName}] can only contain the ${TENANT_PLACEHOLDER_MSG} once, as the leftmost part of its hostname.`
    );
  }
}

/**
 * Resolves static and auto-configured SDK settings. Static configs are validated on construction. When
 * auto-configure is enabled, missing values are fetched lazily from the Wristband SDK Auto-Configuration Endpoint on
 * first use, then cached. Concurrent first calls share one request, and a failed request is retried on the next call.
 *
 * @internal
 */
export class ConfigResolver {
  private readonly authConfig: AuthConfig;
  private readonly wristbandService: WristbandService;
  private readonly originResolver: OriginResolver;
  private sdkConfigPromise: Promise<SdkConfiguration> | null = null;

  constructor(authConfig: AuthConfig, wristbandService: WristbandService) {
    this.authConfig = authConfig;
    this.wristbandService = wristbandService;

    this.validateRequiredConfigs();
    if (this.getAutoConfigureEnabled()) {
      this.validatePartialUrlConfigs();
    } else {
      this.validateStrictUrlConfigs();
    }

    const { resolveRequestOrigin } = authConfig;
    if (resolveRequestOrigin) {
      this.originResolver = customOrigin(resolveRequestOrigin);
    } else {
      this.originResolver = this.getTrustProxyHeaders() ? proxyHeadersOrigin : directOrigin;
    }
  }

  // ////////////////////////////////////
  //  STATIC CONFIGURATIONS
  // ////////////////////////////////////

  getClientId(): string {
    return this.authConfig.clientId;
  }

  getLoginStateSecret(): string {
    return this.authConfig.loginStateSecret || this.authConfig.clientSecret;
  }

  getWristbandApplicationVanityDomain(): string {
    return this.authConfig.wristbandApplicationVanityDomain;
  }

  getDangerouslyDisableSecureCookies(): boolean {
    return this.authConfig.dangerouslyDisableSecureCookies ?? false;
  }

  getScopes(): string[] {
    return this.authConfig.scopes?.length ? this.authConfig.scopes : DEFAULT_SCOPES;
  }

  getAutoConfigureEnabled(): boolean {
    return this.authConfig.autoConfigureEnabled !== false;
  }

  getTokenExpirationBuffer(): number {
    return this.authConfig.tokenExpirationBuffer ?? DEFAULT_TOKEN_EXPIRATION_BUFFER_SEC;
  }

  getTrustProxyHeaders(): boolean {
    return this.authConfig.trustProxyHeaders ?? false;
  }

  /**
   * Returns the host and protocol the browser used, from `resolveRequestOrigin` when set, otherwise from the request
   * headers.
   *
   * @throws {TypeError} When `resolveRequestOrigin` returns an invalid host or protocol.
   */
  getRequestOrigin(request: HttpRequest): Origin {
    return this.originResolver(request);
  }

  // ////////////////////////////////////
  //  DYNAMIC CONFIGURATIONS
  // ////////////////////////////////////

  async getApplicationAuthorizationRequestsEnabled(): Promise<boolean> {
    if (this.authConfig.applicationAuthorizationRequestsEnabled !== undefined) {
      return this.authConfig.applicationAuthorizationRequestsEnabled;
    }
    if (this.getAutoConfigureEnabled()) {
      return (await this.loadSdkConfig()).applicationAuthorizationRequestsEnabled ?? true;
    }
    return true;
  }

  async getCustomApplicationLoginPageUrl(): Promise<string> {
    if (this.authConfig.customApplicationLoginPageUrl) {
      return this.authConfig.customApplicationLoginPageUrl;
    }
    if (this.getAutoConfigureEnabled()) {
      return (await this.loadSdkConfig()).customApplicationLoginPageUrl ?? '';
    }
    return '';
  }

  async getFallbackLoginUrl(): Promise<string> {
    if (this.authConfig.loginUrl) {
      return deriveFallbackLoginUrl(this.authConfig.loginUrl);
    }
    if (this.getAutoConfigureEnabled()) {
      return (await this.loadSdkConfig()).fallbackLoginUrl ?? '';
    }
    return '';
  }

  async getIsApplicationCustomDomainActive(): Promise<boolean> {
    if (this.authConfig.isApplicationCustomDomainActive !== undefined) {
      return this.authConfig.isApplicationCustomDomainActive;
    }
    if (this.getAutoConfigureEnabled()) {
      return (await this.loadSdkConfig()).isApplicationCustomDomainActive ?? false;
    }
    return false;
  }

  async getLoginUrl(): Promise<string> {
    if (this.authConfig.loginUrl) {
      return this.authConfig.loginUrl;
    }
    // Constructor validation guarantees auto-configure is enabled here.
    return (await this.loadSdkConfig()).loginUrl;
  }

  async getRedirectUri(): Promise<string> {
    if (this.authConfig.redirectUri) {
      return this.authConfig.redirectUri;
    }
    // Constructor validation guarantees auto-configure is enabled here.
    return (await this.loadSdkConfig()).redirectUri;
  }

  /** The root domain for tenant subdomains, or `''` when tenant subdomains are not in use. */
  async getTenantRootDomain(): Promise<string> {
    if (this.authConfig.loginUrl) {
      return deriveTenantRootDomain(this.authConfig.loginUrl);
    }
    if (this.getAutoConfigureEnabled()) {
      return (await this.loadSdkConfig()).loginUrlTenantDomainSuffix ?? '';
    }
    return '';
  }

  // ////////////////////////////////////
  //  AUTO-CONFIGURATION
  // ////////////////////////////////////

  /** Fetches and validates the SDK configuration now instead of on first use. */
  async preloadSdkConfig(): Promise<void> {
    if (!this.getAutoConfigureEnabled()) {
      // A WristbandError rather than a TypeError, as in express-auth 7.0.
      throw new WristbandError(
        'auto_configure_disabled',
        'Cannot preload configs when autoConfigureEnabled is false. Use createWristbandAuth() instead.'
      );
    }
    await this.loadSdkConfig();
  }

  private async loadSdkConfig(): Promise<SdkConfiguration> {
    this.sdkConfigPromise ??= this.fetchSdkConfig().catch((error: unknown) => {
      // Reset so the next call can retry.
      this.sdkConfigPromise = null;
      throw error;
    });
    return this.sdkConfigPromise;
  }

  private async fetchSdkConfig(): Promise<SdkConfiguration> {
    let sdkConfig: SdkConfiguration;
    try {
      sdkConfig = await this.wristbandService.getSdkConfiguration();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      throw new WristbandError(
        'sdk_configuration_failed',
        `Failed to fetch SDK configuration: ${message}`,
        error instanceof Error ? error : undefined
      );
    }
    this.validateResolvedUrlConfigs(sdkConfig);
    return sdkConfig;
  }

  // ////////////////////////////////////
  //  VALIDATION
  // ////////////////////////////////////

  private validateRequiredConfigs(): void {
    const { clientId, clientSecret, loginStateSecret, tokenExpirationBuffer, wristbandApplicationVanityDomain } =
      this.authConfig;

    if (isBlank(clientId)) {
      throw new TypeError('The [clientId] config must have a value.');
    }
    if (isBlank(clientSecret)) {
      throw new TypeError('The [clientSecret] config must have a value.');
    }
    // An empty loginStateSecret falls back to clientSecret, as in nextjs-auth v5.
    if (loginStateSecret && loginStateSecret.length < 32) {
      throw new TypeError('The [loginStateSecret] config must have a value of at least 32 characters.');
    }
    if (isBlank(wristbandApplicationVanityDomain)) {
      throw new TypeError('The [wristbandApplicationVanityDomain] config must have a value.');
    }
    if (this.authConfig.customApplicationLoginPageUrl) {
      assertAbsoluteUrl(
        'customApplicationLoginPageUrl',
        this.authConfig.customApplicationLoginPageUrl,
        (message) => new TypeError(message)
      );
    }
    if (tokenExpirationBuffer !== undefined && tokenExpirationBuffer < 0) {
      throw new TypeError('The [tokenExpirationBuffer] config must be greater than or equal to 0.');
    }
    const { resolveRequestOrigin, trustProxyHeaders } = this.authConfig;
    if (resolveRequestOrigin !== undefined && typeof resolveRequestOrigin !== 'function') {
      throw new TypeError('The [resolveRequestOrigin] config must be a function.');
    }
    if (resolveRequestOrigin && trustProxyHeaders) {
      throw new TypeError('The [resolveRequestOrigin] and [trustProxyHeaders] configs cannot be used together.');
    }
  }

  /** With auto-configure disabled, both URLs are required and must pair their placeholders. */
  private validateStrictUrlConfigs(): void {
    const { loginUrl, redirectUri } = this.authConfig;
    if (!loginUrl || isBlank(loginUrl)) {
      throw new TypeError('The [loginUrl] config must have a value when auto-configure is disabled.');
    }
    if (!redirectUri || isBlank(redirectUri)) {
      throw new TypeError('The [redirectUri] config must have a value when auto-configure is disabled.');
    }
    assertAbsoluteUrl('loginUrl', loginUrl, (message) => new TypeError(message));
    assertAbsoluteUrl('redirectUri', redirectUri, (message) => new TypeError(message));
    assertPlaceholderPosition('loginUrl', loginUrl);
    assertPlaceholderPosition('redirectUri', redirectUri);
    assertPlaceholderPairing(loginUrl, redirectUri, (message) => new TypeError(message));
  }

  /** With auto-configure enabled, only validate the URLs that were provided. */
  private validatePartialUrlConfigs(): void {
    const { loginUrl, redirectUri } = this.authConfig;
    if (loginUrl) {
      assertAbsoluteUrl('loginUrl', loginUrl, (message) => new TypeError(message));
      assertPlaceholderPosition('loginUrl', loginUrl);
    }
    if (redirectUri) {
      assertAbsoluteUrl('redirectUri', redirectUri, (message) => new TypeError(message));
      assertPlaceholderPosition('redirectUri', redirectUri);
    }
    if (loginUrl && redirectUri) {
      assertPlaceholderPairing(loginUrl, redirectUri, (message) => new TypeError(message));
    }
  }

  /**
   * Validates the final URLs once auto-configured values are available. When both URLs come from the endpoint, their
   * placeholders are trusted as-is.
   */
  private validateResolvedUrlConfigs(sdkConfig: SdkConfiguration): void {
    const loginUrl = this.authConfig.loginUrl || sdkConfig.loginUrl || '';
    const redirectUri = this.authConfig.redirectUri || sdkConfig.redirectUri || '';

    if (!loginUrl) {
      throw new WristbandError(
        'sdk_configuration_invalid',
        'SDK configuration response missing required field: loginUrl'
      );
    }
    if (!redirectUri) {
      throw new WristbandError(
        'sdk_configuration_invalid',
        'The [redirectUri] could not be resolved. Provide it explicitly in your SDK config or ensure your Wristband OAuth2 Client has a single redirect URI configured.'
      );
    }
    const invalidConfig = (message: string): Error => new WristbandError('sdk_configuration_invalid', message);
    assertAbsoluteUrl('loginUrl', loginUrl, invalidConfig);
    assertAbsoluteUrl('redirectUri', redirectUri, invalidConfig);
    if (!this.authConfig.customApplicationLoginPageUrl && sdkConfig.customApplicationLoginPageUrl) {
      assertAbsoluteUrl('customApplicationLoginPageUrl', sdkConfig.customApplicationLoginPageUrl, invalidConfig);
    }
    if (!this.authConfig.loginUrl && sdkConfig.fallbackLoginUrl) {
      assertAbsoluteUrl('fallbackLoginUrl', sdkConfig.fallbackLoginUrl, invalidConfig);
    }
    if (this.authConfig.loginUrl || this.authConfig.redirectUri) {
      assertPlaceholderPairing(
        loginUrl,
        redirectUri,
        (message) => new WristbandError('sdk_configuration_invalid', message),
        'resolved '
      );
    }
  }
}
