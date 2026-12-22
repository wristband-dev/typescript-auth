import { describe, expect, it, vi } from 'vitest';

import { WristbandService } from '../../src/core/wristband-service';
import { FetchError, InvalidGrantError } from '../../src/errors';
import { CLIENT_ID, CLIENT_SECRET, fetchCallsTo, mockWristband, VANITY_DOMAIN } from '../helpers/mock-wristband';

const service = () => new WristbandService(VANITY_DOMAIN, CLIENT_ID, CLIENT_SECRET);

describe('WristbandService', () => {
  it('sends token requests with Basic auth and a URL-encoded body', async () => {
    const fetchMock = mockWristband();
    await service().getTokens('c+d', 'https://app.example.com/cb', 'verifier');

    const [url, init] = fetchCallsTo(fetchMock, '/oauth2/token')[0]!;
    expect(url).toBe(`https://${VANITY_DOMAIN}/api/v1/oauth2/token`);
    expect(init!.method).toBe('POST');
    expect((init!.headers as Record<string, string>).Authorization).toBe(
      `Basic ${btoa(`${CLIENT_ID}:${CLIENT_SECRET}`)}`
    );
    expect(init!.body).toBe(
      'grant_type=authorization_code&code=c%2Bd&redirect_uri=https%3A%2F%2Fapp.example.com%2Fcb&code_verifier=verifier'
    );
  });

  it('maps invalid_grant responses to InvalidGrantError', async () => {
    mockWristband({ token: { status: 400, body: { error: 'invalid_grant' } } });
    const error: unknown = await service()
      .getTokens('c', 'https://a', 'v')
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(InvalidGrantError);
    expect(error).toMatchObject({ code: 'invalid_grant', errorDescription: 'Invalid grant' });
  });

  it('keeps non-JSON error bodies as text and does not retry 4xx', async () => {
    const fetchMock = mockWristband({ token: { status: 400, body: '<html>Bad</html>' } });
    const error: unknown = await service()
      .refreshToken('rt')
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(FetchError);
    expect((error as FetchError).body).toBe('<html>Bad</html>');
    expect(fetchCallsTo(fetchMock, '/oauth2/token')).toHaveLength(1);
  });

  it('retries network errors', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);

    const promise = service().revokeRefreshToken('rt');
    await vi.runAllTimersAsync();
    await expect(promise).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it.each(['getTokens', 'getUserinfo', 'refreshToken', 'revokeRefreshToken', 'validateTenantCustomDomain'] as const)(
    '%s() rejects blank arguments',
    async (method) => {
      const call = service()[method] as (...args: string[]) => Promise<unknown>;
      await expect(call.call(service(), ' ', 'x', 'x')).rejects.toThrow(TypeError);
    }
  );

  it('rejects blank redirect URIs and code verifiers', async () => {
    await expect(service().getTokens('c', '', 'v')).rejects.toThrow('Redirect URI is required');
    await expect(service().getTokens('c', 'r', '')).rejects.toThrow('Code verifier is required');
  });

  describe('getUserinfo()', () => {
    it('maps all claims', async () => {
      mockWristband({
        userinfo: {
          status: 200,
          body: {
            sub: 'u',
            tnt_id: 't',
            app_id: 'a',
            idp_name: 'idp',
            name: 'Full',
            given_name: 'Given',
            family_name: 'Family',
            middle_name: 'Middle',
            nickname: 'Nick',
            preferred_username: 'pref',
            picture: 'https://p',
            gender: 'x',
            birthdate: '2000-01-01',
            zoneinfo: 'UTC',
            locale: 'en-US',
            updated_at: 123,
            email: 'e@x.com',
            email_verified: false,
            phone_number: '+1',
            phone_number_verified: true,
            roles: [null, 'bad', { id: 'r', name: 'n', displayName: 'Camel' }],
            custom_claims: 'not-an-object',
          },
        },
      });
      await expect(service().getUserinfo('at')).resolves.toEqual({
        userId: 'u',
        tenantId: 't',
        applicationId: 'a',
        identityProviderName: 'idp',
        fullName: 'Full',
        givenName: 'Given',
        familyName: 'Family',
        middleName: 'Middle',
        nickname: 'Nick',
        displayName: 'pref',
        pictureUrl: 'https://p',
        gender: 'x',
        birthdate: '2000-01-01',
        timeZone: 'UTC',
        locale: 'en-US',
        updatedAt: 123,
        email: 'e@x.com',
        emailVerified: false,
        phoneNumber: '+1',
        phoneNumberVerified: true,
        roles: [{ id: 'r', name: 'n', displayName: 'Camel' }],
        customClaims: undefined,
      });
    });

    it.each([
      [[], 'Invalid userinfo response: expected object'],
      [{ tnt_id: 't', app_id: 'a', idp_name: 'i' }, 'Invalid userinfo response: missing sub claim'],
      [{ sub: 's', app_id: 'a', idp_name: 'i' }, 'Invalid userinfo response: missing tnt_id claim'],
      [{ sub: 's', tnt_id: 't', idp_name: 'i' }, 'Invalid userinfo response: missing app_id claim'],
      [{ sub: 's', tnt_id: 't', app_id: 'a', idp_name: 1 }, 'Invalid userinfo response: missing idp_name claim'],
    ])('rejects invalid responses (%o)', async (body, message) => {
      mockWristband({ userinfo: { status: 200, body } });
      await expect(service().getUserinfo('at')).rejects.toThrow(new TypeError(message));
    });
  });
});

describe('WristbandApiClient status handling', () => {
  it('treats a 4xx/5xx status as an error even if a mocked response claims ok', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue({
        ok: true,
        status: 400,
        text: () => Promise.resolve(JSON.stringify({ error: 'invalid_grant' })),
      } as Response)
    );
    await expect(service().refreshToken('rt')).rejects.toBeInstanceOf(InvalidGrantError);
  });
});
