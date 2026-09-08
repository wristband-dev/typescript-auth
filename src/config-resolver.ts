import { WristbandError } from './error';
import { AuthConfig, SdkConfiguration } from './types';
import { TENANT_PLACEHOLDER_MSG, TENANT_PLACEHOLDER_REGEX } from './utils/constants';
import { WristbandService } from './wristband-service';

const DEFAULT_SCOPES = ['openid', 'offline_access', 'email'];
const DEFAULT_TOKEN_EXPIRATION_BUFFER = 60;

/**
 * Resolves static and auto-configured Wristband SDK settings.
 *
 * @internal
 */
export class ConfigResolver {
  private authConfig: AuthConfig;
  private wristbandService: WristbandService;
  private sdkConfigCache: SdkConfiguration | null = null;
  private configPromise: Promise<SdkConfiguration> | null = null;

  constructor(authConfig: AuthConfig) {
    this.authConfig = authConfig;

    this.validateRequiredAuthConfigs();

    if (!this.getAutoConfigureEnabled()) {
      this.validateStrictUrlAuthConfigs();
    } else {
      this.validatePartialUrlAuthConfigs();
    }

    this.wristbandService = new WristbandService(
      authConfig.wristbandApplicationVanityDomain,
      authConfig.clientId,
      authConfig.clientSecret
    );
  }

  async preloadSdkConfig(): Promise<void> {
    await this.loadSdkConfig();
  }

  private async loadSdkConfig(): Promise<SdkConfiguration> {
    if (this.sdkConfigCache) {
      return this.sdkConfigCache;
    }

    if (this.configPromise) {
      const result = await this.configPromise;
      return result;
    }

    try {
      this.configPromise = this.fetchSdkConfiguration();
      this.sdkConfigCache = await this.configPromise;
      this.validateAllDynamicConfigs(this.sdkConfigCache);
      return this.sdkConfigCache;
    } catch (error) {
      this.configPromise = null;
      throw error;
    }
  }

  private async fetchSdkConfiguration(): Promise<SdkConfiguration> {
    try {
      return await this.wristbandService.getSdkConfiguration();
    } catch (error) {
      const message = error instanceof Error ? error.message : undefined;
      throw new WristbandError(`Failed to fetch SDK configuration: ${message ?? 'Unknown error'}`);
    }
  }

  private validateRequiredAuthConfigs(): void {
    if (!this.authConfig.clientId?.trim()) {
      throw new TypeError('The [clientId] config must have a value.');
    }
    if (!this.authConfig.clientSecret?.trim()) {
      throw new TypeError('The [clientSecret] config must have a value.');
    }
    if (this.authConfig.loginStateSecret && this.authConfig.loginStateSecret.length < 32) {
      throw new TypeError('The [loginStateSecret] config must have a value of at least 32 characters.');
    }
    if (!this.authConfig.wristbandApplicationVanityDomain?.trim()) {
      throw new TypeError('The [wristbandApplicationVanityDomain] config must have a value.');
    }
    if (this.authConfig.tokenExpirationBuffer && this.authConfig.tokenExpirationBuffer < 0) {
      throw new TypeError('The [tokenExpirationBuffer] config must be greater than or equal to 0.');
    }
    if (this.authConfig.parseTenantFromRootDomain?.includes(':')) {
      throw new TypeError(`The [parseTenantFromRootDomain] config should not include a port.`);
    }
  }

  private validateStrictUrlAuthConfigs(): void {
    if (!this.authConfig.loginUrl?.trim()) {
      throw new TypeError('The [loginUrl] config must have a value when auto-configure is disabled.');
    }
    if (!this.authConfig.redirectUri?.trim()) {
      throw new TypeError('The [redirectUri] config must have a value when auto-configure is disabled.');
    }

    if (this.authConfig.parseTenantFromRootDomain) {
      if (!TENANT_PLACEHOLDER_REGEX.test(this.authConfig.loginUrl)) {
        throw new TypeError(
          `The [loginUrl] must contain the ${TENANT_PLACEHOLDER_MSG} when using the [parseTenantFromRootDomain] config.`
        );
      }
      if (!TENANT_PLACEHOLDER_REGEX.test(this.authConfig.redirectUri)) {
        throw new TypeError(
          `The [redirectUri] must contain the ${TENANT_PLACEHOLDER_MSG} when using the [parseTenantFromRootDomain] config.`
        );
      }
    } else {
      if (TENANT_PLACEHOLDER_REGEX.test(this.authConfig.loginUrl)) {
        throw new TypeError(
          `The [loginUrl] cannot contain the ${TENANT_PLACEHOLDER_MSG} when the [parseTenantFromRootDomain] is absent.`
        );
      }
      if (TENANT_PLACEHOLDER_REGEX.test(this.authConfig.redirectUri)) {
        throw new TypeError(
          `The [redirectUri] cannot contain the ${TENANT_PLACEHOLDER_MSG} when the [parseTenantFromRootDomain] is absent.`
        );
      }
    }
  }

  private validatePartialUrlAuthConfigs(): void {
    if (this.authConfig.loginUrl) {
      if (this.authConfig.parseTenantFromRootDomain && !TENANT_PLACEHOLDER_REGEX.test(this.authConfig.loginUrl)) {
        throw new TypeError(
          `The [loginUrl] must contain the ${TENANT_PLACEHOLDER_MSG} when using the [parseTenantFromRootDomain] config.`
        );
      }
      if (!this.authConfig.parseTenantFromRootDomain && TENANT_PLACEHOLDER_REGEX.test(this.authConfig.loginUrl)) {
        throw new TypeError(
          `The [loginUrl] cannot contain the ${TENANT_PLACEHOLDER_MSG} when the [parseTenantFromRootDomain] is absent.`
        );
      }
    }

    if (this.authConfig.redirectUri) {
      if (this.authConfig.parseTenantFromRootDomain && !TENANT_PLACEHOLDER_REGEX.test(this.authConfig.redirectUri)) {
        throw new TypeError(
          `The [redirectUri] must contain the ${TENANT_PLACEHOLDER_MSG} when using the [parseTenantFromRootDomain] config.`
        );
      }
      if (!this.authConfig.parseTenantFromRootDomain && TENANT_PLACEHOLDER_REGEX.test(this.authConfig.redirectUri)) {
        throw new TypeError(
          `The [redirectUri] cannot contain the ${TENANT_PLACEHOLDER_MSG} when the [parseTenantFromRootDomain] is absent.`
        );
      }
    }
  }

  private validateAllDynamicConfigs(sdkConfiguration: SdkConfiguration): void {
    // Empty strings should fall through to auto-configured values.
    /* eslint-disable @typescript-eslint/prefer-nullish-coalescing */
    const loginUrl = this.authConfig.loginUrl || sdkConfiguration.loginUrl || '';
    const redirectUri = this.authConfig.redirectUri || sdkConfiguration.redirectUri || '';
    const parseTenantFromRootDomain =
      this.authConfig.parseTenantFromRootDomain || sdkConfiguration.loginUrlTenantDomainSuffix || '';
    /* eslint-enable @typescript-eslint/prefer-nullish-coalescing */

    if (!loginUrl) {
      throw new WristbandError('SDK configuration response missing required field: loginUrl');
    }
    if (!redirectUri) {
      throw new WristbandError(
        'The [redirectUri] could not be resolved. Provide it explicitly in your SDK config or ensure your Wristband OAuth2 Client has a single redirect URI configured.'
      );
    }

    if (parseTenantFromRootDomain) {
      if (!TENANT_PLACEHOLDER_REGEX.test(loginUrl)) {
        throw new WristbandError(
          `The resolved [loginUrl] must contain the ${TENANT_PLACEHOLDER_MSG} when using [parseTenantFromRootDomain].`
        );
      }
      if (!TENANT_PLACEHOLDER_REGEX.test(redirectUri)) {
        throw new WristbandError(
          `The resolved [redirectUri] must contain the ${TENANT_PLACEHOLDER_MSG} when using [parseTenantFromRootDomain].`
        );
      }
    } else {
      if (TENANT_PLACEHOLDER_REGEX.test(loginUrl)) {
        throw new WristbandError(
          `The resolved [loginUrl] cannot contain the ${TENANT_PLACEHOLDER_MSG} when [parseTenantFromRootDomain] is absent.`
        );
      }
      if (TENANT_PLACEHOLDER_REGEX.test(redirectUri)) {
        throw new WristbandError(
          `The resolved [redirectUri] cannot contain the ${TENANT_PLACEHOLDER_MSG} when [parseTenantFromRootDomain] is absent.`
        );
      }
    }
  }

  public getClientId(): string {
    return this.authConfig.clientId;
  }

  public getClientSecret(): string {
    return this.authConfig.clientSecret;
  }

  public getLoginStateSecret(): string {
    return this.authConfig.loginStateSecret ?? this.authConfig.clientSecret;
  }

  public getWristbandApplicationVanityDomain(): string {
    return this.authConfig.wristbandApplicationVanityDomain;
  }

  public getDangerouslyDisableSecureCookies(): boolean {
    return this.authConfig.dangerouslyDisableSecureCookies ?? false;
  }

  public getScopes(): string[] {
    return this.authConfig.scopes?.length ? this.authConfig.scopes : DEFAULT_SCOPES;
  }

  public getAutoConfigureEnabled(): boolean {
    return this.authConfig.autoConfigureEnabled !== false;
  }

  public getTokenExpirationBuffer(): number {
    return this.authConfig.tokenExpirationBuffer ?? DEFAULT_TOKEN_EXPIRATION_BUFFER;
  }

  public async getCustomApplicationLoginPageUrl(): Promise<string> {
    if (this.authConfig.customApplicationLoginPageUrl) {
      return this.authConfig.customApplicationLoginPageUrl;
    }

    if (this.getAutoConfigureEnabled()) {
      const sdkConfig = await this.loadSdkConfig();
      return sdkConfig.customApplicationLoginPageUrl ?? '';
    }

    return '';
  }

  public async getIsApplicationCustomDomainActive(): Promise<boolean> {
    if (this.authConfig.isApplicationCustomDomainActive !== undefined) {
      return this.authConfig.isApplicationCustomDomainActive;
    }

    if (this.getAutoConfigureEnabled()) {
      const sdkConfig = await this.loadSdkConfig();
      return sdkConfig.isApplicationCustomDomainActive ?? false;
    }

    return false;
  }

  public async getLoginUrl(): Promise<string> {
    if (this.authConfig.loginUrl) {
      return this.authConfig.loginUrl;
    }

    if (this.getAutoConfigureEnabled()) {
      const sdkConfig = await this.loadSdkConfig();
      return sdkConfig.loginUrl;
    }

    throw new TypeError('The [loginUrl] config must have a value');
  }

  public async getParseTenantFromRootDomain(): Promise<string> {
    if (this.authConfig.parseTenantFromRootDomain) {
      return this.authConfig.parseTenantFromRootDomain;
    }

    if (this.getAutoConfigureEnabled()) {
      const sdkConfig = await this.loadSdkConfig();
      return sdkConfig.loginUrlTenantDomainSuffix ?? '';
    }

    return '';
  }

  public async getRedirectUri(): Promise<string> {
    if (this.authConfig.redirectUri) {
      return this.authConfig.redirectUri;
    }

    if (this.getAutoConfigureEnabled()) {
      const sdkConfig = await this.loadSdkConfig();
      return sdkConfig.redirectUri;
    }

    throw new TypeError('The [redirectUri] config must have a value');
  }
}
