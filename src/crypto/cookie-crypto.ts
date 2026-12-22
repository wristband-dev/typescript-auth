import { CryptoError } from '../errors';
import { Base64 } from './base64';

const ALGORITHM = 'AES-GCM';
const HKDF_INFO = 'aes-gcm-encryption';
const KEY_LENGTH_BITS = 256;
// Distinct from typescript-session's salt so login state and session cookie keys never overlap.
const HKDF_SALT = 'wristband-login-state-v1';
const TIMESTAMP_SKEW_MS = 60_000;
const VERSION = 1;

const IV_LENGTH = 12;
const TIMESTAMP_LENGTH = 8;
const HEADER_LENGTH = 1 + TIMESTAMP_LENGTH + IV_LENGTH;
const MAX_COOKIE_SIZE_BYTES = 4096;
// version(1) + timestamp(8) + iv(12) + tag(16) + empty "{}"(2)
const MIN_COOKIE_SIZE_BYTES = 39;
const MIN_SECRET_LENGTH = 32;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function validateSecret(secret: string): void {
  if (!secret || typeof secret !== 'string') {
    throw new CryptoError('INVALID_SECRET', 'Secret must be a non-empty string');
  }
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new CryptoError('INVALID_SECRET', `Secret must be at least ${MIN_SECRET_LENGTH} characters`);
  }
}

async function deriveKey(secret: string): Promise<CryptoKey> {
  try {
    const baseKey = await crypto.subtle.importKey('raw', encoder.encode(secret), 'HKDF', false, ['deriveKey']);
    return await crypto.subtle.deriveKey(
      { name: 'HKDF', hash: 'SHA-256', salt: encoder.encode(HKDF_SALT), info: encoder.encode(HKDF_INFO) },
      baseKey,
      { name: ALGORITHM, length: KEY_LENGTH_BITS },
      false,
      ['encrypt', 'decrypt']
    );
  } catch {
    throw new CryptoError('ENCRYPTION_FAILED', 'Failed to derive encryption key from secret');
  }
}

/**
 * Encrypts JSON data into a tamper-proof, time-limited cookie value using AES-256-GCM with an HKDF-derived key.
 *
 * Binary layout (base64url encoded): `[version(1)][timestamp(8)][iv(12)][ciphertext + GCM tag(16)]`. This is the same
 * format as `@wristband/typescript-session`, with a different HKDF salt and base64url instead of base64.
 *
 * Uses only the Web Crypto API so it runs on Node.js, Deno, Bun, and edge runtimes.
 *
 * @internal
 */
export const CookieCrypto = {
  async encrypt(data: object, secret: string): Promise<string> {
    // The type excludes null, but JavaScript callers can still pass it.
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new CryptoError('ENCRYPTION_FAILED', 'Data must be a plain object');
    }
    validateSecret(secret);

    let dataBytes: Uint8Array<ArrayBuffer>;
    try {
      dataBytes = encoder.encode(JSON.stringify(data));
    } catch {
      throw new CryptoError('ENCRYPTION_FAILED', 'Data must be JSON-serializable');
    }
    if (dataBytes.length > MAX_COOKIE_SIZE_BYTES) {
      throw new CryptoError('DATA_TOO_LARGE', `Data too large: ${dataBytes.length} bytes`);
    }

    const key = await deriveKey(secret);
    const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH));
    let encrypted: ArrayBuffer;
    try {
      encrypted = await crypto.subtle.encrypt({ name: ALGORITHM, iv, tagLength: 128 }, key, dataBytes);
    } catch {
      throw new CryptoError('ENCRYPTION_FAILED', 'Failed to encrypt data');
    }

    const combined = new Uint8Array(HEADER_LENGTH + encrypted.byteLength);
    combined[0] = VERSION;
    new DataView(combined.buffer).setBigUint64(1, BigInt(Date.now()), false);
    combined.set(iv, 1 + TIMESTAMP_LENGTH);
    combined.set(new Uint8Array(encrypted), HEADER_LENGTH);

    const encodedValue = Base64.urlEncode(combined);
    if (encodedValue.length > MAX_COOKIE_SIZE_BYTES) {
      throw new CryptoError('DATA_TOO_LARGE', `Encrypted data exceeds 4KB cookie limit: ${encodedValue.length} bytes`);
    }
    return encodedValue;
  },

  /**
   * @param maxAgeSec - Max age of the encrypted value in seconds, measured from encryption time.
   * @throws {CryptoError} If the value is malformed, expired, tampered with, or encrypted with a different secret.
   */
  async decrypt<T>(encryptedValue: string, secret: string, maxAgeSec: number): Promise<T> {
    if (!encryptedValue || typeof encryptedValue !== 'string') {
      throw new CryptoError('MALFORMED_DATA', 'Encrypted value must be a non-empty string');
    }
    validateSecret(secret);
    if (typeof maxAgeSec !== 'number' || maxAgeSec <= 0) {
      throw new CryptoError('INVALID_MAX_AGE', 'maxAge must be greater than 0');
    }

    let bytes: Uint8Array;
    try {
      bytes = Base64.urlDecode(encryptedValue);
    } catch {
      throw new CryptoError('MALFORMED_DATA', 'Encrypted value is not valid base64url');
    }
    if (bytes.length > MAX_COOKIE_SIZE_BYTES) {
      throw new CryptoError('DATA_TOO_LARGE', 'Cookie exceeds 4KB limit');
    }
    if (bytes.length < MIN_COOKIE_SIZE_BYTES) {
      throw new CryptoError('MALFORMED_DATA', 'Cookie is malformed (too small)');
    }
    if (bytes[0] !== VERSION) {
      throw new CryptoError('UNSUPPORTED_VERSION', `Unsupported encryption version: ${String(bytes[0])}`);
    }

    const timestamp = Number(new DataView(bytes.buffer, bytes.byteOffset).getBigUint64(1, false));
    if (Date.now() - timestamp > maxAgeSec * 1000 + TIMESTAMP_SKEW_MS) {
      throw new CryptoError('EXPIRED', 'Cookie has expired');
    }

    const key = await deriveKey(secret);
    try {
      const decrypted = await crypto.subtle.decrypt(
        { name: ALGORITHM, iv: bytes.slice(1 + TIMESTAMP_LENGTH, HEADER_LENGTH), tagLength: 128 },
        key,
        bytes.slice(HEADER_LENGTH)
      );
      return JSON.parse(decoder.decode(decrypted)) as T;
    } catch {
      // Auth tag failure, wrong secret, corrupt data, or invalid JSON.
      throw new CryptoError('AUTH_FAILED', 'Failed to decrypt data');
    }
  },
};
