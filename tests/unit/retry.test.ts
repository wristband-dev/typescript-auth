import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FetchError } from '../../src/errors';
import { withRetry } from '../../src/utils/retry';

function fetchError(status: number): FetchError {
  return new FetchError(new Response(null, { status }), null);
}

describe('withRetry', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns the result without retrying when the first attempt succeeds', async () => {
    const fn = vi.fn().mockResolvedValue('ok');
    await expect(withRetry(fn)).resolves.toBe('ok');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('retries a 5xx response and returns the later result', async () => {
    const fn = vi.fn().mockRejectedValueOnce(fetchError(503)).mockResolvedValue('ok');
    const result = withRetry(fn);
    await vi.runAllTimersAsync();
    await expect(result).resolves.toBe('ok');
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('retries a network error', async () => {
    const fn = vi.fn().mockRejectedValueOnce(new TypeError('fetch failed')).mockResolvedValue('ok');
    const result = withRetry(fn);
    await vi.runAllTimersAsync();
    await expect(result).resolves.toBe('ok');
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it.each([400, 401, 404, 499])('does not retry a %i response', async (status) => {
    const error = fetchError(status);
    const fn = vi.fn().mockRejectedValue(error);
    await expect(withRetry(fn)).rejects.toBe(error);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('makes 3 attempts in total, then re-throws the last error unchanged', async () => {
    const lastError = fetchError(502);
    const fn = vi
      .fn()
      .mockRejectedValueOnce(fetchError(500))
      .mockRejectedValueOnce(fetchError(503))
      .mockRejectedValueOnce(lastError);
    const result = withRetry(fn);
    const assertion = expect(result).rejects.toBe(lastError);
    await vi.runAllTimersAsync();
    await assertion;
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it('waits 100ms before the first retry and 200ms before the second', async () => {
    const fn = vi.fn().mockRejectedValue(fetchError(500));
    const result = withRetry(fn);
    const assertion = expect(result).rejects.toBeInstanceOf(FetchError);

    await vi.advanceTimersByTimeAsync(0);
    expect(fn).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(99);
    expect(fn).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fn).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(199);
    expect(fn).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(fn).toHaveBeenCalledTimes(3);

    await assertion;
  });
});
