import { FetchError } from '../errors';

/**
 * Minimal fetch wrapper for the Wristband API. Non-2xx responses throw a {@link FetchError}.
 *
 * @internal
 */
export class WristbandApiClient {
  private readonly baseUrl: string;

  constructor(wristbandApplicationVanityDomain: string) {
    this.baseUrl = `https://${wristbandApplicationVanityDomain}/api/v1`;
  }

  async get<T>(endpoint: string, headers: HeadersInit): Promise<T> {
    return this.request<T>(endpoint, { method: 'GET', headers });
  }

  async post<T>(endpoint: string, body: string, headers: HeadersInit): Promise<T> {
    return this.request<T>(endpoint, { method: 'POST', headers, body });
  }

  private async request<T>(endpoint: string, init: RequestInit): Promise<T> {
    const response = await fetch(`${this.baseUrl}${endpoint}`, init);

    if (response.status === 204) {
      return undefined as T;
    }

    const text = await response.text();
    let body: unknown;
    try {
      body = text ? JSON.parse(text) : undefined;
    } catch {
      // A non-JSON body (e.g. an HTML error page from a proxy) falls back to raw text so status-based handling still
      // applies, rather than surfacing as a SyntaxError that the retry logic would treat as transient.
      body = text;
    }

    // Judged by status, like nextjs-auth v5, rather than `ok`, so hand-built Response mocks behave the same way.
    if (response.status >= 400) {
      throw new FetchError(response, body);
    }
    return body as T;
  }
}
