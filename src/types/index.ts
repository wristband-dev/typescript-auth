import type { JWTPayload } from '@wristband/typescript-jwt';
import type { Session, SessionData, SessionOptions } from '@wristband/typescript-session';

// ==================================================== //
// ================== PUBLIC TYPES ==================== //
// ==================================================== //

/**
 * Represents the configuration for Wristband authentication.
 */
export type AuthConfig = {
  autoConfigureEnabled?: boolean;
  clientId: string;
  clientSecret: string;
  customApplicationLoginPageUrl?: string;
  dangerouslyDisableSecureCookies?: boolean;
  isApplicationCustomDomainActive?: boolean;
  loginStateSecret?: string;
  loginUrl?: string;
  parseTenantFromRootDomain?: string;
  redirectUri?: string;
  scopes?: string[];
  tokenExpirationBuffer?: number;
  wristbandApplicationVanityDomain: string;
};

/**
 * Represents the configuration for login.
 */
export type LoginConfig = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  customState?: { [key: string]: any };
  defaultTenantCustomDomain?: string;
  defaultTenantName?: string;
  returnUrl?: string;
};

/**
 * String literal type representing different possible results from the execution of the callback handler.
 */
export type CallbackResultType = 'completed' | 'redirect_required';

/**
 * Reason why callback processing failed and requires a redirect to retry authentication.
 */
export type CallbackFailureReason = 'missing_login_state' | 'invalid_login_state' | 'login_required' | 'invalid_grant';

/**
 * Represents the result of the callback execution after authentication.
 */
export type CallbackResult =
  | {
      callbackData: CallbackData;
      reason?: never;
      redirectUrl?: never;
      type: 'completed';
    }
  | {
      callbackData?: never;
      reason: CallbackFailureReason;
      redirectUrl: string;
      type: 'redirect_required';
    };

/**
 * Represents the token data received after authentication.
 */
export type TokenData = {
  accessToken: string;
  expiresAt: number;
  expiresIn: number;
  idToken: string;
  refreshToken?: string;
};

/**
 * User Info Role model representing a role assigned to a user.
 */
export interface UserInfoRole {
  id: string;
  name: string;
  displayName: string;
}

/**
 * User Info model representing claims from the Wristband UserInfo endpoint.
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
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  customClaims?: Record<string, any>;
}

/**
 * Represents the callback data received after authentication.
 */
export type CallbackData = TokenData & {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  customState?: { [key: string]: any };
  returnUrl?: string;
  tenantCustomDomain?: string;
  tenantName: string;
  userinfo: UserInfo;
};

/**
 * Represents the configuration for logout.
 */
export type LogoutConfig = {
  redirectUrl?: string;
  refreshToken?: string;
  state?: string;
  tenantCustomDomain?: string;
  tenantName?: string;
};

/**
 * Authentication strategy for Wristband auth.
 */
export type AuthStrategy = 'SESSION' | 'JWT';

/**
 * Configuration for Wristband authentication (SESSION/JWT strategies).
 */
export interface AuthMiddlewareConfig {
  authStrategies: AuthStrategy[];
  sessionConfig?: {
    sessionOptions: SessionOptions;
    csrfTokenHeaderName?: string;
  };
  jwtConfig?: {
    jwksCacheMaxSize?: number;
    jwksCacheTtl?: number;
  };
}

/**
 * Session object accepted by `authenticate()`. Compatible with `@wristband/typescript-session`.
 */
export type AuthSession = Session<SessionData> & SessionData;

// ====================================================== //
// ================== INTERNAL TYPES ==================== //
// ====================================================== //

/**
 * Configuration object containing URLs and settings discovered from the Wristband SDK Configuration Endpoint.
 *
 * @internal
 */
export type SdkConfiguration = {
  customApplicationLoginPageUrl: string | null;
  isApplicationCustomDomainActive: boolean;
  loginUrl: string;
  loginUrlTenantDomainSuffix: string | null;
  redirectUri: string;
};

/**
 * Represents the result of validating a tenant custom domain against your Wristband application.
 *
 * @internal
 */
export type ValidateTenantCustomDomainResponse = {
  valid: boolean;
};

/**
 * Represents all possible state for the current login request, which is stored in the login state cookie.
 *
 * @internal
 */
export type LoginState = {
  codeVerifier: string;
  customState?: Record<string, unknown>;
  redirectUri: string;
  returnUrl?: string;
  state: string;
};

/**
 * Represents the configuration for the map which is stored in login state cookie.
 *
 * @internal
 */
export type LoginStateMapConfig = {
  customState?: Record<string, unknown>;
  returnUrl?: string;
};

/**
 * Represents the token response received from the Wristband token endpoint.
 *
 * @internal
 */
export type WristbandTokenResponse = {
  access_token: string;
  expires_in: number;
  id_token: string;
  refresh_token?: string;
  token_type: string;
};

/**
 * Raw userinfo response from Wristband's OIDC userinfo endpoint.
 *
 * @internal
 */
export interface WristbandUserinfoResponse {
  sub: string;
  tnt_id: string;
  app_id: string;
  idp_name: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  [key: string]: any;
}

/**
 * Reason why authentication failed during authenticate() execution.
 */
export type AuthFailureReason = 'not_authenticated' | 'csrf_failed' | 'token_refresh_failed' | 'unexpected_error';

/**
 * Describes the outcome of running authentication strategies.
 */
export type AuthStrategyResult =
  | {
      authenticated: true;
      usedStrategy: 'SESSION';
      reason?: never;
      jwtPayload?: never;
      jwt?: never;
    }
  | {
      authenticated: true;
      usedStrategy: 'JWT';
      jwtPayload: JWTPayload;
      jwt: string;
      reason?: never;
    }
  | {
      authenticated: false;
      usedStrategy?: never;
      reason: AuthFailureReason;
      jwtPayload?: never;
      jwt?: never;
    };

/**
 * Normalized auth middleware configuration with all defaults applied.
 *
 * @internal
 */
export interface NormalizedAuthMiddlewareConfig {
  authStrategies: AuthStrategy[];
  sessionConfig: {
    sessionOptions?: SessionOptions;
    csrfTokenHeaderName: string;
  };
  jwtConfig: {
    jwksCacheMaxSize?: number;
    jwksCacheTtl?: number;
  };
}
