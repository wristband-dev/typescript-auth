import { afterEach, describe, expect, it, vi } from 'vitest';

import { Base64 } from '../../src/crypto/base64';
import { CookieCrypto } from '../../src/crypto/cookie-crypto';
import { CryptoError } from '../../src/errors';

const SECRET = 'a-secret-that-is-at-least-32-characters-long';
const OTHER_SECRET = 'another-secret-that-is-at-least-32-characters';

async function expectCryptoError(promise: Promise<unknown>, code: string) {
  const error: unknown = await promise.catch((e: unknown) => e);
  expect(error).toBeInstanceOf(CryptoError);
  expect(error).toMatchObject({ code });
}

describe('CookieCrypto', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('round-trips data as base64url with the version 1 binary layout', async () => {
    const data = { state: 'abc', nested: { n: 1 }, unicode: 'héllo ✓' };
    const encrypted = await CookieCrypto.encrypt(data, SECRET);

    expect(encrypted).toMatch(/^[A-Za-z0-9_-]+$/);
    const bytes = Base64.urlDecode(encrypted);
    expect(bytes[0]).toBe(1);
    await expect(CookieCrypto.decrypt(encrypted, SECRET, 60)).resolves.toEqual(data);
  });

  it('uses a random IV so the same input encrypts differently', async () => {
    const [a, b] = await Promise.all([CookieCrypto.encrypt({}, SECRET), CookieCrypto.encrypt({}, SECRET)]);
    expect(a).not.toBe(b);
  });

  it('rejects a value encrypted with a different secret', async () => {
    const encrypted = await CookieCrypto.encrypt({ a: 1 }, SECRET);
    await expectCryptoError(CookieCrypto.decrypt(encrypted, OTHER_SECRET, 60), 'AUTH_FAILED');
  });

  it('rejects a tampered value', async () => {
    const bytes = Base64.urlDecode(await CookieCrypto.encrypt({ a: 1 }, SECRET));
    bytes[bytes.length - 1]! ^= 1;
    await expectCryptoError(CookieCrypto.decrypt(Base64.urlEncode(bytes), SECRET, 60), 'AUTH_FAILED');
  });

  it('rejects an expired value, allowing 60 seconds of clock skew', async () => {
    vi.useFakeTimers({ now: 1_000_000_000 });
    const encrypted = await CookieCrypto.encrypt({ a: 1 }, SECRET);

    vi.setSystemTime(1_000_000_000 + 3600_000 + 60_000);
    await expect(CookieCrypto.decrypt(encrypted, SECRET, 3600)).resolves.toEqual({ a: 1 });

    vi.setSystemTime(1_000_000_000 + 3600_000 + 60_001);
    await expectCryptoError(CookieCrypto.decrypt(encrypted, SECRET, 3600), 'EXPIRED');
  });

  it.each([
    ['empty', '', 'MALFORMED_DATA'],
    ['invalid base64', '!!!', 'MALFORMED_DATA'],
    ['too small', Base64.urlEncode(new Uint8Array(38)), 'MALFORMED_DATA'],
    ['too large', Base64.urlEncode(new Uint8Array(4097)), 'DATA_TOO_LARGE'],
    ['unsupported version', Base64.urlEncode(new Uint8Array(40).fill(2)), 'UNSUPPORTED_VERSION'],
  ])('rejects %s values', async (_, value, code) => {
    await expectCryptoError(CookieCrypto.decrypt(value, SECRET, 60), code);
  });

  it('validates the secret and max age', async () => {
    await expectCryptoError(CookieCrypto.encrypt({}, 'short'), 'INVALID_SECRET');
    await expectCryptoError(CookieCrypto.decrypt('abc', '', 60), 'INVALID_SECRET');
    await expectCryptoError(CookieCrypto.decrypt('abc', SECRET, 0), 'INVALID_MAX_AGE');
  });

  it('validates the data', async () => {
    await expectCryptoError(CookieCrypto.encrypt([], SECRET), 'ENCRYPTION_FAILED');
    await expectCryptoError(CookieCrypto.encrypt({ a: 1n }, SECRET), 'ENCRYPTION_FAILED');
    await expectCryptoError(CookieCrypto.encrypt({ a: 'x'.repeat(4097) }, SECRET), 'DATA_TOO_LARGE');
    await expectCryptoError(CookieCrypto.encrypt({ a: 'x'.repeat(3100) }, SECRET), 'DATA_TOO_LARGE');
  });
});
