// Shared across copies of this package (ESM and CJS builds, or duplicate installs) via the global symbol registry.
const WRISTBAND_ERROR_BRAND = Symbol.for('@wristband/typescript-auth/WristbandError');

/**
 * Represents a structured error from the Wristband SDK.
 *
 * Wraps an error code, an optional description, and optionally the original underlying Error. `instanceof
 * WristbandError` also recognizes errors created by another copy of this package, such as the CommonJS build when your
 * code imports the ES module build.
 */
export class WristbandError extends Error {
  /** A short error code or identifier. */
  readonly code: string;
  /** An optional human-readable description of the error. */
  readonly errorDescription?: string;
  /** The original Error instance that triggered this WristbandError, if any. */
  readonly originalError?: Error;

  constructor(code: string, errorDescription?: string, originalError?: Error) {
    super(errorDescription || code);
    this.name = 'WristbandError';
    this.code = code;
    this.errorDescription = errorDescription;
    this.originalError = originalError;
    Object.defineProperty(this, WRISTBAND_ERROR_BRAND, { value: true });
  }

  static override [Symbol.hasInstance](value: unknown): boolean {
    // Subclasses keep the default prototype check, so `instanceof InvalidGrantError` stays precise.
    if (this !== WristbandError) {
      return Function.prototype[Symbol.hasInstance].call(this, value);
    }
    return typeof value === 'object' && value !== null && WRISTBAND_ERROR_BRAND in value;
  }
}

/**
 * Represents an OAuth2 `invalid_grant` error returned by the Wristband Token Endpoint.
 *
 * @internal
 */
export class InvalidGrantError extends WristbandError {
  constructor(errorDescription?: string) {
    super('invalid_grant', errorDescription ?? '');
    this.name = 'InvalidGrantError';
  }
}

/**
 * Represents a non-2xx response from a Wristband API call.
 *
 * @internal
 */
export class FetchError extends Error {
  /** The raw Response object returned from the fetch request. */
  readonly response: Response;
  /** The parsed response body (JSON when possible, otherwise raw text). */
  readonly body: unknown;

  constructor(response: Response, body: unknown) {
    super('Fetch Error');
    this.name = 'FetchError';
    this.response = response;
    this.body = body;
  }
}

/**
 * Error codes for login state cookie encryption and decryption failures.
 *
 * @internal
 */
export type CryptoErrorCode =
  | 'INVALID_SECRET'
  | 'INVALID_MAX_AGE'
  | 'DATA_TOO_LARGE'
  | 'MALFORMED_DATA'
  | 'UNSUPPORTED_VERSION'
  | 'EXPIRED'
  | 'AUTH_FAILED'
  | 'ENCRYPTION_FAILED';

/**
 * Error type for login state cookie encryption and decryption failures.
 *
 * @internal
 */
export class CryptoError extends Error {
  readonly code: CryptoErrorCode;

  constructor(code: CryptoErrorCode, message?: string) {
    super(message ?? code);
    this.name = 'CryptoError';
    this.code = code;
  }
}
