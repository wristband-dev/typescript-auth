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
  /**
   * Tells the SDK which host and protocol the browser used. Use it when your app runs behind a reverse proxy, load
   * balancer or CDN and `trustProxyHeaders` doesn't fit your setup.
   *
   * The SDK needs the browser's host and protocol to parse tenant subdomains, validate return URLs and build redirect
   * URLs. Behind a proxy, the request your app receives carries the proxy's internal host instead. `trustProxyHeaders`
   * solves this by reading `X-Forwarded-Host` from every request, which has two limits:
   * - It trusts the header from any client. Only use it when your proxy always overwrites that header.
   * - It only reads `X-Forwarded-Host` and `X-Forwarded-Proto`. Proxies that send the standard `Forwarded` header or
   *   their own headers aren't supported.
   *
   * Use this function instead to supply the values yourself. A common case is reusing what your framework already
   * determines, such as Express's `req.host` and `req.protocol` with `trust proxy` set to your proxy's addresses.
   *
   * It receives the same request object you pass to `login()`, `callback()` or `logout()`. It's called once per call.
   * When set, the SDK reads no `Host`, `X-Forwarded-Host` or `X-Forwarded-Proto` headers. Can't be combined with
   * `trustProxyHeaders`.
   */
  resolveRequestOrigin?: (request: NodeRequest | Request) => RequestOrigin;
  /** OAuth2 scopes to request. Defaults to `['openid', 'offline_access', 'email']`. */
  scopes?: string[];
  /** Seconds subtracted from the access token's lifetime so it is treated as expired early. Defaults to `60`. */
  tokenExpirationBuffer?: number;
  /**
   * Whether to trust the `X-Forwarded-Host` header when determining the request host. Defaults to `false`. Only
   * enable this when your application runs behind a reverse proxy that sets or overwrites `X-Forwarded-Host`. Can't be
   * combined with `resolveRequestOrigin`.
   */
  trustProxyHeaders?: boolean;
  /** The vanity domain of the Wristband application. */
  wristbandApplicationVanityDomain: string;
}

/**
 * The SDK configuration as resolved by the SDK, including auto-configured values. It leaves out `clientSecret` and
 * `loginStateSecret`. Returned by `WristbandAuth.getResolvedConfig()`.
 */
export type ResolvedAuthConfig = Readonly<
  Omit<Required<AuthConfig>, 'clientSecret' | 'loginStateSecret' | 'resolveRequestOrigin'>
>;

/**
 * The host and protocol the browser used. Returned by `AuthConfig.resolveRequestOrigin`.
 */
export interface RequestOrigin {
  /** The host, including any port, such as `acme.yourapp.io` or `localhost:3000`. */
  host: string;
  /** `http` or `https`. Any other value throws a `TypeError`. */
  protocol: string;
}

/**
 * Configuration for `login()`.
 */
export interface LoginConfig {
  /** Custom state data (JSON-serializable) stored in the login state cookie and returned in the callback data. */
  customState?: Record<string, unknown>;
  /**
   * Tenant custom domain to use when one cannot be resolved from the `tenant_custom_domain` query parameter. This value
   * must come from your application, not from the incoming request. The SDK doesn't validate it against your Wristband
   * application.
   */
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
  /**
   * The tenant custom domain of the user's tenant, if applicable. This value must come from your application, not from
   * the incoming request. The SDK doesn't validate it against your Wristband application.
   */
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
  /** The name of the user's tenant, for building login and logout URLs. */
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
