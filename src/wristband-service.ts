import { FetchError, InvalidGrantError } from './error';
import {
  SdkConfiguration,
  UserInfo,
  ValidateTenantCustomDomainResponse,
  WristbandTokenResponse,
  WristbandUserinfoResponse,
} from './types';
import { encodeBase64 } from './utils';
import { FORM_URLENCODED_MEDIA_TYPE, JSON_MEDIA_TYPE } from './utils/constants';
import { withRetry } from './utils/retry';
import { WristbandApiClient } from './wristband-api-client';

/**
 * Service class for making REST API calls to the Wristband platform.
 *
 * @internal
 */
export class WristbandService {
  private wristbandApiClient: WristbandApiClient;
  private basicAuthHeaders: HeadersInit;
  private clientId: string;

  constructor(wristbandApplicationVanityDomain: string, clientId: string, clientSecret: string) {
    if (!wristbandApplicationVanityDomain?.trim()) {
      throw new Error('Wristband application domain is required');
    }

    if (!clientId?.trim()) {
      throw new Error('Client ID is required');
    }

    if (!clientSecret?.trim()) {
      throw new Error('Client secret is required');
    }

    this.wristbandApiClient = new WristbandApiClient(wristbandApplicationVanityDomain);
    this.clientId = clientId;
    this.basicAuthHeaders = {
      'Content-Type': FORM_URLENCODED_MEDIA_TYPE,
      Accept: JSON_MEDIA_TYPE,
      Authorization: `Basic ${encodeBase64(`${clientId}:${clientSecret}`)}`,
    };
  }

  async getSdkConfiguration(): Promise<SdkConfiguration> {
    return withRetry(() => {
      return this.wristbandApiClient.get<SdkConfiguration>(`/clients/${this.clientId}/sdk-configuration`, {
        'Content-Type': JSON_MEDIA_TYPE,
        Accept: JSON_MEDIA_TYPE,
      });
    });
  }

  async getTokens(code: string, redirectUri: string, codeVerifier: string): Promise<WristbandTokenResponse> {
    if (!code?.trim()) {
      throw new Error('Authorization code is required');
    }

    if (!redirectUri?.trim()) {
      throw new Error('Redirect URI is required');
    }

    if (!codeVerifier?.trim()) {
      throw new Error('Code verifier is required');
    }

    const authData: string = [
      'grant_type=authorization_code',
      `code=${code}`,
      `redirect_uri=${encodeURIComponent(redirectUri)}`,
      `code_verifier=${encodeURIComponent(codeVerifier)}`,
    ].join('&');

    try {
      return await withRetry(() => {
        return this.wristbandApiClient.post<WristbandTokenResponse>('/oauth2/token', authData, this.basicAuthHeaders);
      });
    } catch (error) {
      if (WristbandService.hasInvalidGrantError(error)) {
        throw new InvalidGrantError(WristbandService.getErrorDescription(error) ?? 'Invalid grant');
      }
      throw error;
    }
  }

  async getUserInfo(accessToken: string): Promise<UserInfo> {
    if (!accessToken?.trim()) {
      throw new Error('Access token is required');
    }

    const userinfo = await withRetry(() => {
      return this.wristbandApiClient.get('/oauth2/userinfo', {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': JSON_MEDIA_TYPE,
        Accept: JSON_MEDIA_TYPE,
      });
    });

    WristbandService.validateUserinfoResponse(userinfo);
    return WristbandService.mapUserinfoClaims(userinfo);
  }

  async refreshToken(refreshToken: string): Promise<WristbandTokenResponse> {
    if (!refreshToken?.trim()) {
      throw new Error('Refresh token is required');
    }

    const authData: string = `grant_type=refresh_token&refresh_token=${refreshToken}`;

    try {
      return await withRetry(() => {
        return this.wristbandApiClient.post<WristbandTokenResponse>('/oauth2/token', authData, this.basicAuthHeaders);
      });
    } catch (error) {
      if (WristbandService.hasInvalidGrantError(error)) {
        throw new InvalidGrantError(WristbandService.getErrorDescription(error) ?? 'Invalid refresh token');
      }
      throw error;
    }
  }

  async revokeRefreshToken(refreshToken: string): Promise<void> {
    if (!refreshToken?.trim()) {
      throw new Error('Refresh token is required');
    }

    await withRetry(() => {
      return this.wristbandApiClient.post<void>('/oauth2/revoke', `token=${refreshToken}`, this.basicAuthHeaders);
    });
  }

  async validateTenantCustomDomain(tenantCustomDomain: string): Promise<boolean> {
    if (!tenantCustomDomain?.trim()) {
      throw new Error('Tenant custom domain is required');
    }

    const response = await withRetry(() => {
      return this.wristbandApiClient.post<ValidateTenantCustomDomainResponse>(
        '/custom-domains/validate',
        JSON.stringify({ tenantCustomDomain }),
        { 'Content-Type': JSON_MEDIA_TYPE, Accept: JSON_MEDIA_TYPE }
      );
    });

    return response.valid;
  }

  private static hasInvalidGrantError(error: unknown): boolean {
    if (error instanceof FetchError) {
      const data = error.body;
      return (
        !!data &&
        typeof data === 'object' &&
        'error' in data &&
        (data as Record<string, unknown>).error === 'invalid_grant'
      );
    }
    return false;
  }

  private static getErrorDescription(error: unknown): string | undefined {
    if (error instanceof FetchError) {
      const data = error.body;
      if (data && typeof data === 'object' && 'error_description' in data) {
        return (data as Record<string, unknown>).error_description as string;
      }
    }
    return undefined;
  }

  private static validateUserinfoResponse(data: unknown): asserts data is WristbandUserinfoResponse {
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new TypeError('Invalid userinfo response: expected object');
    }

    const record = data as Record<string, unknown>;

    if (!record.sub || typeof record.sub !== 'string') {
      throw new TypeError('Invalid userinfo response: missing sub claim');
    }
    if (!record.tnt_id || typeof record.tnt_id !== 'string') {
      throw new TypeError('Invalid userinfo response: missing tnt_id claim');
    }
    if (!record.app_id || typeof record.app_id !== 'string') {
      throw new TypeError('Invalid userinfo response: missing app_id claim');
    }
    if (!record.idp_name || typeof record.idp_name !== 'string') {
      throw new TypeError('Invalid userinfo response: missing idp_name claim');
    }
  }

  private static mapUserinfoClaims(userinfo: WristbandUserinfoResponse): UserInfo {
    /* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call */
    return {
      userId: userinfo.sub,
      tenantId: userinfo.tnt_id,
      applicationId: userinfo.app_id,
      identityProviderName: userinfo.idp_name,
      fullName: userinfo.name ?? undefined,
      givenName: userinfo.given_name ?? undefined,
      familyName: userinfo.family_name ?? undefined,
      middleName: userinfo.middle_name ?? undefined,
      nickname: userinfo.nickname ?? undefined,
      displayName: userinfo.preferred_username ?? undefined,
      pictureUrl: userinfo.picture ?? undefined,
      gender: userinfo.gender ?? undefined,
      birthdate: userinfo.birthdate ?? undefined,
      timeZone: userinfo.zoneinfo ?? undefined,
      locale: userinfo.locale ?? undefined,
      updatedAt: userinfo.updated_at ?? undefined,
      email: userinfo.email ?? undefined,
      emailVerified: userinfo.email_verified ?? undefined,
      phoneNumber: userinfo.phone_number ?? undefined,
      phoneNumberVerified: userinfo.phone_number_verified ?? undefined,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      roles: userinfo.roles?.map((role: any) => {
        return {
          id: role.id,
          name: role.name,
          displayName: role.display_name || role.displayName,
        };
      }),
      customClaims: userinfo.custom_claims,
    };
    /* eslint-enable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call */
  }
}
