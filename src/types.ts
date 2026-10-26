// ====================================================== //
// =================== PUBLIC TYPES ===================== //
// ====================================================== //

/**
 * Configuration for the Wristband auth SDK.
 */
export interface AuthConfig {
  /**
   * Whether application-level authorization requests are enabled. Defaults to `true`. When enabled, login and
   * logout requests where neither a tenant name nor a tenant custom domain can be resolved are sent to the Wristband
   * Authorize Endpoint on the application vanity domain.
   */
  applicationAuthorizationRequestsEnabled?: boolean;
  /**
   * Whether to fetch missing configuration values from the Wristband SDK Auto-Configuration Endpoint. Defaults to
   * `true`. Manually provided values always take precedence.
   */
  autoConfigureEnabled?: boolean;
  /** The client ID for the application. */
  clientId: string;
  /** The client secret for the application. */
  clientSecret: string;
  /** Custom application login (tenant discovery) page URL, when self-hosting that UI. */
  customApplicationLoginPageUrl?: string;
  /** Omits the `Secure` cookie attribute. Only use this for local development over plain HTTP. */
  dangerouslyDisableSecureCookies?: boolean;
  /** Whether an application-level custom domain is active in your Wristband application. */
  isApplicationCustomDomainActive?: boolean;
  /** A secret (32 or more characters) used to encrypt login state cookies. Defaults to `clientSecret`. */
  loginStateSecret?: string;
  /**
   * The URL of your application's Login Endpoint. If it contains the `{tenant_name}` placeholder (as the leftmost
   * hostname label), tenant subdomains are enabled and the root domain is derived from this URL.
   */
  loginUrl?: string;
  /** The URL of your application's Callback Endpoint. Must contain `{tenant_name}` if and only if `loginUrl` does. */
  redirectUri?: string;
  /** OAuth2 scopes to request. Defaults to `['openid', 'offline_access', 'email']`. */
  scopes?: string[];
  /** Seconds subtracted from the access token's lifetime so it is treated as expired early. Defaults to `60`. */
  tokenExpirationBuffer?: number;
  /**
   * Whether to trust the `X-Forwarded-Host` header when determining the request host. Defaults to `false`. Only
   * enable this when your application runs behind a reverse proxy that sets or overwrites `X-Forwarded-Host`.
   */
  trustProxyHeaders?: boolean;
  /** The vanity domain of the Wristband application. */
  wristbandApplicationVanityDomain: string;
}

/**
 * Configuration for `login()`.
 */
export interface LoginConfig {
  /** Custom state data (JSON-serializable) stored in the login state cookie and returned in the callback data. */
  customState?: Record<string, unknown>;
  /** Tenant custom domain to use when one cannot be resolved from the `tenant_custom_domain` query parameter. */
  defaultTenantCustomDomain?: string;
  /** Tenant name to use when one cannot be resolved from the subdomain or the `tenant_name` query parameter. */
  defaultTenantName?: string;
  /**
   * The URL to return to after authentication. Takes precedence over the `return_url` query parameter. It is
   * validated in `callback()`, and an invalid value is left out of the callback data.
   */
  returnUrl?: string;
}

/**
 * Configuration for `logout()`.
 */
export interface LogoutConfig {
  /** URL that the Wristband Logout Endpoint redirects to after logout. */
  redirectUrl?: string;
  /** The refresh token to revoke. */
  refreshToken?: string;
  /** Value (max 512 characters) appended as the `state` query parameter to the logout redirect URL. */
  state?: string;
  /** The tenant custom domain of the user's tenant, if applicable. */
  tenantCustomDomain?: string;
  /** The name of the user's tenant. */
  tenantName?: string;
}

/**
 * Why the callback requires a redirect to the Login Endpoint.
 *
 * - `missing_login_state`: No login state cookie was found (expired, or a bookmarked callback URL).
 * - `invalid_login_state`: The login state cookie could not be decrypted or its state did not match.
 * - `login_required`: Wristband returned a `login_required` error.
 * - `invalid_grant`: The authorization code was invalid, expired, or already used.
 */
export type CallbackFailureReason = 'missing_login_state' | 'invalid_login_state' | 'login_required' | 'invalid_grant';

/**
 * The outcome of a callback: `completed` when callback data is available, or `redirect_required`.
 */
export type CallbackResultType = 'completed' | 'redirect_required';

/**
 * Token data returned after authentication or a token refresh.
 */
export interface TokenData {
  /** The access token. */
  accessToken: string;
  /** Absolute expiration time of the access token in milliseconds since the Unix epoch. */
  expiresAt: number;
  /** Seconds from now until the access token is treated as expired. */
  expiresIn: number;
  /** The ID token. */
  idToken: string;
  /** The refresh token. */
  refreshToken?: string;
}

/**
 * A role assigned to a user.
 */
export interface UserInfoRole {
  /** Globally unique ID of the role. */
  id: string;
  /** The role name (e.g. `app:app-name:admin`). */
  name: string;
  /** The human-readable display name for the role. */
  displayName: string;
}

/**
 * Claims from the Wristband UserInfo Endpoint, mapped to Wristband User entity field names. Optional fields depend
 * on the requested scopes (`profile`, `email`, `phone`, `roles`).
 */
export interface UserInfo {
  userId: string;
  tenantId: string;
  applicationId: string;
  identityProviderName: string;
  fullName?: string;
  givenName?: string;
  familyName?: string;
  middleName?: string;
  nickname?: string;
  displayName?: string;
  pictureUrl?: string;
  gender?: string;
  birthdate?: string;
  timeZone?: string;
  locale?: string;
  updatedAt?: number;
  email?: string;
  emailVerified?: boolean;
  phoneNumber?: string;
  phoneNumberVerified?: boolean;
  roles?: UserInfoRole[];
  customClaims?: Record<string, unknown>;
}

/**
 * Data from a completed callback, used to create the application session.
 */
export interface CallbackData extends TokenData {
  /** Custom state passed to `login()`. */
  customState?: Record<string, unknown>;
  /**
   * The validated return URL, as given at login (a relative path stays relative), or rewritten to the tenant subdomain
   * when it pointed at the root domain. Absent when none was provided or it failed validation.
   */
  returnUrl?: string;
  /** The tenant custom domain of the user's tenant, if any. */
  tenantCustomDomain?: string;
  /**
   * The name of the user's tenant, for building login and logout URLs. It comes from the callback request; when the
   * login targeted a specific tenant, a callback for a different tenant is rejected. For application-level logins it
   * can't be checked, so authorize access with `userinfo.tenantId` (or the access token's tenant claim), not this.
   */
  tenantName: string;
  /** Claims from the Wristband UserInfo Endpoint. */
  userinfo: UserInfo;
}

/**
 * Result of `callback()` for Node.js requests. Cookies and cache headers are written to the response object.
 */
export type NodeCallbackResult =
  | { type: 'completed'; callbackData: CallbackData; reason?: never; redirectUrl?: never }
  | { type: 'redirect_required'; callbackData?: never; reason: CallbackFailureReason; redirectUrl: string };

/**
 * Result of `callback()` for Web Standard requests. `response` is a ready-made redirect with the login state cookie
 * already cleared: to the resolved post-login URL when `completed`, or to the Login Endpoint when
 * `redirect_required`.
 */
export type WebCallbackResult =
  | { type: 'completed'; callbackData: CallbackData; reason?: never; response: Response }
  | { type: 'redirect_required'; callbackData?: never; reason: CallbackFailureReason; response: Response };

/**
 * Resolves where to send the user after a successful Web callback. May return an absolute URL or a path, which is
 * resolved against the request's origin.
 */
export type RedirectUrlResolver<R extends Request = Request> = (
  request: R,
  callbackData: CallbackData
) => string | Promise<string>;

/**
 * The parts of a Node.js `http.IncomingMessage` the SDK reads. Express, Fastify (`request.raw`), Koa (`ctx.req`),
 * NestJS, and Next.js Pages Router requests all satisfy it. Query parameters come from `req.query` when the framework
 * has parsed it, otherwise from `req.url`.
 */
export interface NodeRequest {
  readonly headers: Readonly<Record<string, string | string[] | undefined>>;
  readonly url?: string | undefined;
}

/**
 * The parts of a Node.js `http.ServerResponse` the SDK writes to.
 */
export interface NodeResponse {
  getHeader(name: string): number | string | string[] | undefined;
  setHeader(name: string, value: number | string | readonly string[]): unknown;
}

// ====================================================== //
// ================== INTERNAL TYPES ==================== //
// ====================================================== //

/** @internal */
export interface SdkConfiguration {
  applicationAuthorizationRequestsEnabled?: boolean | null;
  customApplicationLoginPageUrl: string | null;
  fallbackLoginUrl: string | null;
  isApplicationCustomDomainActive?: boolean | null;
  loginUrl: string;
  loginUrlTenantDomainSuffix: string | null;
  redirectUri: string;
}

/** @internal */
export interface LoginState {
  codeVerifier: string;
  customState?: Record<string, unknown>;
  redirectUri: string;
  returnUrl?: string;
  state: string;
  /** The tenant custom domain the login was sent to, so the callback can't claim a different one. */
  tenantCustomDomain?: string;
  /** The tenant name the login was sent to, so the callback can't claim a different one. */
  tenantName?: string;
}

/** @internal */
export interface TokenResponse {
  access_token: string;
  expires_in: number;
  id_token: string;
  refresh_token?: string;
  token_type: string;
}

/** @internal */
export interface WristbandUserinfoResponse {
  sub: string;
  tnt_id: string;
  app_id: string;
  idp_name: string;
  [claim: string]: unknown;
}
