import { FetchError } from '../errors';
import { API_RETRY_DELAY_MS, API_RETRY_DELAY_MULTIPLIER, MAX_API_RETRY_ATTEMPTS } from './constants';

/**
 * 4xx responses are never retried since retrying won't change the outcome. 5xx responses and any other error
 * (e.g. network failures) are treated as transient.
 */
function isRetryableError(error: unknown): boolean {
  return error instanceof FetchError ? error.response.status >= 500 : true;
}

/**
 * Calls `fn`, retrying transient failures up to {@link MAX_API_RETRY_ATTEMPTS} times with exponential backoff.
 * The original error from the last attempt is re-thrown unchanged.
 *
 * @internal
 */
export async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  let delayMs = API_RETRY_DELAY_MS;

  for (let attempt = 1; ; attempt += 1) {
    try {
      return await fn();
    } catch (error: unknown) {
      if (attempt >= MAX_API_RETRY_ATTEMPTS || !isRetryableError(error)) {
        throw error;
      }
      await new Promise<void>((resolve) => setTimeout(resolve, delayMs));
      delayMs *= API_RETRY_DELAY_MULTIPLIER;
    }
  }
}
