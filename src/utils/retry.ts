import { FetchError } from '../error';
import { API_RETRY_DELAY_MS, API_RETRY_DELAY_MULTIPLIER, MAX_API_RETRY_ATTEMPTS } from './constants';

/**
 * Determines whether an error from a Wristband API call is safe to retry.
 *
 * @internal
 */
function isRetryableError(error: unknown): boolean {
  if (error instanceof FetchError && error.response) {
    const { status } = error.response as { status: number };
    return status >= 500;
  }
  return true;
}

/**
 * Wraps an async Wristband API call with common retry logic.
 *
 * @internal
 */
export async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  let delayMs = API_RETRY_DELAY_MS;

  for (let attempt = 1; attempt <= MAX_API_RETRY_ATTEMPTS; attempt += 1) {
    try {
      // eslint-disable-next-line no-await-in-loop
      return await fn();
    } catch (error: unknown) {
      if (attempt === MAX_API_RETRY_ATTEMPTS || !isRetryableError(error)) {
        throw error;
      }

      // eslint-disable-next-line no-await-in-loop
      await new Promise<void>((resolve) => {
        setTimeout(resolve, delayMs);
      });
      delayMs *= API_RETRY_DELAY_MULTIPLIER;
    }
  }

  throw new Error('Unreachable: withRetry loop exited without returning or throwing');
}
