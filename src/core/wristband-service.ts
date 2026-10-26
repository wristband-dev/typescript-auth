import { Base64 } from '../crypto/base64';
import { FetchError, InvalidGrantError } from '../errors';
import type { SdkConfiguration, TokenResponse, UserInfo, UserInfoRole, WristbandUserinfoResponse } from '../types';
import { FORM_URLENCODED_MEDIA_TYPE, JSON_MEDIA_TYPE } from '../utils/constants';
import { withRetry } from '../utils/retry';
import { WristbandApiClient } from './wristband-api-client';

const JSON_HEADERS = { 'Content-Type': JSON_MEDIA_TYPE, Accept: JSON_MEDIA_TYPE };

function requireValue(value: string, name: string): void {
  if (!value.trim()) {
    throw new TypeError(`${name} is required`);
  }
}

function getErrorBodyField(error: unknown, field: string): unknown {
  if (error instanceof FetchError && !!error.body && typeof error.body === 'object' && field in error.body) {
    return (error.body as Record<string, unknown>)[field];
  }
  return undefined;
}

function toInvalidGrantError(error: unknown): unknown {
  if (getErrorBodyField(error, 'error') !== 'invalid_grant') {
    return error;
  }
  const description = getErrorBodyField(error, 'error_description');
  return new InvalidGrantError(typeof description === 'string' ? description : 'Invalid grant');
}

const optionalString = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);
const optionalNumber = (value: unknown): number | undefined => (typeof value === 'number' ? value : undefined);
const optionalBoolean = (value: unknown): boolean | undefined => (typeof value === 'boolean' ? value : undefined);

function validateUserinfoResponse(data: unknown): asserts data is WristbandUserinfoResponse {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new TypeError('Invalid userinfo response: expected object');
  }
  const record = data as Record<string, unknown>;
  for (const claim of ['sub', 'tnt_id', 'app_id', 'idp_name']) {
    if (!record[claim] || typeof record[claim] !== 'string') {
      throw new TypeError(`Invalid userinfo response: missing ${claim} claim`);
    }
  }
}

function mapRoles(roles: unknown): UserInfoRole[] | undefined {
  if (!Array.isArray(roles)) {
    return undefined;
  }
  return roles
    .filter((role): role is Record<string, unknown> => !!role && typeof role === 'object')
    .map((role) => ({
      id: role.id as string,
      name: role.name as string,
      displayName: (role.display_name ?? role.displayName) as string,
    }));
}

function mapUserinfoClaims(userinfo: WristbandUserinfoResponse): UserInfo {
  return {
    userId: userinfo.sub,
    tenantId: userinfo.tnt_id,
    applicationId: userinfo.app_id,
    identityProviderName: userinfo.idp_name,
    fullName: optionalString(userinfo.name),
    givenName: optionalString(userinfo.given_name),
    familyName: optionalString(userinfo.family_name),
    middleName: optionalString(userinfo.middle_name),
    nickname: optionalString(userinfo.nickname),
    displayName: optionalString(userinfo.preferred_username),
    pictureUrl: optionalString(userinfo.picture),
    gender: optionalString(userinfo.gender),
    birthdate: optionalString(userinfo.birthdate),
    timeZone: optionalString(userinfo.zoneinfo),
    locale: optionalString(userinfo.locale),
    updatedAt: optionalNumber(userinfo.updated_at),
    email: optionalString(userinfo.email),
    emailVerified: optionalBoolean(userinfo.email_verified),
    phoneNumber: optionalString(userinfo.phone_number),
    phoneNumberVerified: optionalBoolean(userinfo.phone_number_verified),
    roles: mapRoles(userinfo.roles),
    customClaims:
      userinfo.custom_claims && typeof userinfo.custom_claims === 'object'
        ? (userinfo.custom_claims as Record<string, unknown>)
        : undefined,
  };
}

/**
 * Wristband API calls. Every call is retried on transient failures (5xx, network errors) via {@link withRetry}.
 *
 * @internal
 */
export class WristbandService {
  private readonly apiClient: WristbandApiClient;
  private readonly basicAuthHeaders: HeadersInit;
  private readonly clientId: string;

  constructor(wristbandApplicationVanityDomain: string, clientId: string, clientSecret: string) {
    this.apiClient = new WristbandApiClient(wristbandApplicationVanityDomain);
    this.basicAuthHeaders = {
      'Content-Type': FORM_URLENCODED_MEDIA_TYPE,
      Accept: JSON_MEDIA_TYPE,
      Authorization: `Basic ${Base64.encodeStr(`${clientId}:${clientSecret}`)}`,
    };
    this.clientId = clientId;
  }

  async getSdkConfiguration(): Promise<SdkConfiguration> {
    return withRetry(() =>
      this.apiClient.get<SdkConfiguration>(
        `/clients/${encodeURIComponent(this.clientId)}/sdk-configuration`,
        JSON_HEADERS
      )
    );
  }

  /** @throws {InvalidGrantError} When the authorization code is invalid, expired, or already used. */
  async getTokens(code: string, redirectUri: string, codeVerifier: string): Promise<TokenResponse> {
    requireValue(code, 'Authorization code');
    requireValue(redirectUri, 'Redirect URI');
    requireValue(codeVerifier, 'Code verifier');

    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      code_verifier: codeVerifier,
    }).toString();

    try {
      return await withRetry(() => this.apiClient.post<TokenResponse>('/oauth2/token', body, this.basicAuthHeaders));
    } catch (error) {
      throw toInvalidGrantError(error);
    }
  }

  async getUserinfo(accessToken: string): Promise<UserInfo> {
    requireValue(accessToken, 'Access token');

    const userinfo = await withRetry(() =>
      this.apiClient.get<unknown>('/oauth2/userinfo', { ...JSON_HEADERS, Authorization: `Bearer ${accessToken}` })
    );
    validateUserinfoResponse(userinfo);
    return mapUserinfoClaims(userinfo);
  }

  /** @throws {InvalidGrantError} When the refresh token is invalid, expired, or revoked. */
  async refreshToken(refreshToken: string): Promise<TokenResponse> {
    requireValue(refreshToken, 'Refresh token');

    const body = new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken }).toString();
    try {
      return await withRetry(() => this.apiClient.post<TokenResponse>('/oauth2/token', body, this.basicAuthHeaders));
    } catch (error) {
      throw toInvalidGrantError(error);
    }
  }

  async revokeRefreshToken(refreshToken: string): Promise<void> {
    requireValue(refreshToken, 'Refresh token');

    const body = new URLSearchParams({ token: refreshToken }).toString();
    await withRetry(() => this.apiClient.post<undefined>('/oauth2/revoke', body, this.basicAuthHeaders));
  }

  /** Resolves `true` when the tenant custom domain is verified and belongs to this Wristband application. */
  async validateTenantCustomDomain(tenantCustomDomain: string): Promise<boolean> {
    requireValue(tenantCustomDomain, 'Tenant custom domain');

    const response = await withRetry(() =>
      this.apiClient.post<{ valid: boolean }>(
        '/custom-domains/validate',
        JSON.stringify({ tenantCustomDomain }),
        JSON_HEADERS
      )
    );
    return response.valid;
  }
}
