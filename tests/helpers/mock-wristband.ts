import { vi } from 'vitest';

export const VANITY_DOMAIN = 'auth.example.com';
export const CLIENT_ID = 'client-id';
export const CLIENT_SECRET = 'client-secret-that-is-at-least-32-chars';

export const TOKEN_RESPONSE = {
  access_token: 'access-token',
  expires_in: 1800,
  id_token: 'id-token',
  refresh_token: 'refresh-token',
  token_type: 'bearer',
};

export const USERINFO_RESPONSE = {
  sub: 'user-1',
  tnt_id: 'tenant-1',
  app_id: 'app-1',
  idp_name: 'Wristband',
  email: 'user@example.com',
  email_verified: true,
  roles: [{ id: 'role-1', name: 'app:app:admin', display_name: 'Admin' }],
  custom_claims: { plan: 'pro' },
};

export const SDK_CONFIGURATION = {
  applicationAuthorizationRequestsEnabled: true,
  customApplicationLoginPageUrl: null,
  fallbackLoginUrl: null,
  isApplicationCustomDomainActive: false,
  loginUrl: 'https://app.example.com/auth/login',
  loginUrlTenantDomainSuffix: null,
  redirectUri: 'https://app.example.com/auth/callback',
};

export interface MockResponse {
  status: number;
  body?: unknown;
}

export interface WristbandMockOptions {
  sdkConfiguration?: MockResponse;
  token?: MockResponse | MockResponse[];
  userinfo?: MockResponse;
  revoke?: MockResponse;
  /** Tenant custom domains that validate as verified. */
  validCustomDomains?: string[];
  /** Overrides the custom domain validation response (e.g. to simulate an outage). */
  validate?: MockResponse;
}

function toResponse({ status, body }: MockResponse): Response {
  if (status === 204) {
    return new Response(null, { status });
  }
  const text = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body);
  return new Response(text, { status, headers: { 'Content-Type': 'application/json' } });
}

/**
 * Stubs `fetch` with a router for the Wristband endpoints the SDK calls. Returns the mock so tests can inspect calls.
 */
export function mockWristband(options: WristbandMockOptions = {}) {
  const tokenResponses = Array.isArray(options.token)
    ? [...options.token]
    : [options.token ?? { status: 200, body: TOKEN_RESPONSE }];

  const route = (url: URL, init?: RequestInit): Response => {
    const path = url.pathname;

    if (path.endsWith('/sdk-configuration')) {
      return toResponse(options.sdkConfiguration ?? { status: 200, body: SDK_CONFIGURATION });
    }
    if (path.endsWith('/oauth2/token')) {
      const next = tokenResponses.length > 1 ? tokenResponses.shift() : tokenResponses[0];
      return toResponse(next!);
    }
    if (path.endsWith('/oauth2/userinfo')) {
      return toResponse(options.userinfo ?? { status: 200, body: USERINFO_RESPONSE });
    }
    if (path.endsWith('/oauth2/revoke')) {
      return toResponse(options.revoke ?? { status: 200 });
    }
    if (path.endsWith('/custom-domains/validate')) {
      if (options.validate) {
        return toResponse(options.validate);
      }
      const { tenantCustomDomain } = JSON.parse(init?.body as string) as { tenantCustomDomain: string };
      return toResponse({
        status: 200,
        body: { valid: (options.validCustomDomains ?? []).includes(tenantCustomDomain) },
      });
    }
    return toResponse({ status: 404, body: { error: 'not_found' } });
  };

  const fetchMock = vi.fn((input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
    return Promise.resolve(route(url, init));
  });

  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

export function fetchCallsTo(fetchMock: ReturnType<typeof mockWristband>, pathSuffix: string) {
  return fetchMock.mock.calls.filter(([input]) => {
    const url = typeof input === 'string' || input instanceof URL ? input.toString() : input.url;
    return url.includes(pathSuffix);
  });
}
