/**
 * Represents a structured error from the Wristband SDK.
 *
 * Wraps an error code, an optional description, and optionally the original underlying Error.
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
