import { AuthMiddlewareConfig, AuthStrategy, NormalizedAuthMiddlewareConfig } from '../types';
import { BaseAdapter } from '../adapters';

const DEFAULT_CSRF_HEADER_NAME: string = 'x-csrf-token';
const VALID_AUTH_STRATEGIES = new Set<AuthStrategy>(['SESSION', 'JWT']);

/**
 * Validates authentication middleware configuration.
 */
function validateAuthMiddlewareConfig(config: AuthMiddlewareConfig): void {
  if (!config.authStrategies || config.authStrategies.length === 0) {
    throw new TypeError('authStrategies must contain at least one strategy');
  }

  const seen = new Set<AuthStrategy>();
  const invalidStrategies: string[] = [];

  config.authStrategies.forEach((strategy) => {
    if (!VALID_AUTH_STRATEGIES.has(strategy)) {
      invalidStrategies.push(strategy);
      return;
    }

    if (seen.has(strategy)) {
      throw new TypeError(`authStrategies contains duplicate strategy: '${strategy}'`);
    }

    seen.add(strategy);
  });

  if (invalidStrategies.length > 0) {
    throw new TypeError(
      `Invalid auth strategies: '${invalidStrategies.join("', '")}'. Valid strategies are: 'SESSION', 'JWT'`
    );
  }

  if (config.authStrategies.includes('SESSION')) {
    if (!config.sessionConfig) {
      throw new TypeError('sessionConfig is required when using SESSION strategy');
    }
    if (!config.sessionConfig?.sessionOptions) {
      throw new TypeError('sessionConfig.sessionOptions is required when using SESSION strategy');
    }
  }
}

/**
 * Normalizes authentication middleware configuration by applying default values for optional fields.
 *
 * Exported so Express `createAuthMiddleware` can fail fast at construction time.
 *
 * @internal
 */
export function normalizeAuthMiddlewareConfig(config: AuthMiddlewareConfig): NormalizedAuthMiddlewareConfig {
  validateAuthMiddlewareConfig(config);

  return {
    authStrategies: config.authStrategies,
    sessionConfig: {
      sessionOptions: config.sessionConfig?.sessionOptions ?? undefined,
      csrfTokenHeaderName: config.sessionConfig?.csrfTokenHeaderName ?? DEFAULT_CSRF_HEADER_NAME,
    },
    jwtConfig: {
      jwksCacheMaxSize: config.jwtConfig?.jwksCacheMaxSize ?? undefined,
      jwksCacheTtl: config.jwtConfig?.jwksCacheTtl ?? undefined,
    },
  };
}

/**
 * Validates the CSRF token for API requests.
 *
 * @internal
 */
export function isValidCsrf(adapter: BaseAdapter, csrfToken: string | undefined, csrfHeaderName: string): boolean {
  if (!csrfToken) {
    return false;
  }

  const headerValue = adapter.getHeader(csrfHeaderName);
  if (typeof headerValue !== 'string') {
    return false;
  }

  return csrfToken === headerValue;
}
