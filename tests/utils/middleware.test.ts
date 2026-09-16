import { createAdapter } from '../../src/adapters';
import { isValidCsrf, normalizeAuthMiddlewareConfig } from '../../src/utils/middleware';
import { AuthMiddlewareConfig } from '../../src/types';

describe('Middleware Utils', () => {
  describe('normalizeAuthMiddlewareConfig', () => {
    describe('validation - authStrategies', () => {
      it('should throw when authStrategies is empty array', () => {
        const config: AuthMiddlewareConfig = { authStrategies: [] };

        expect(() => normalizeAuthMiddlewareConfig(config)).toThrow(
          'authStrategies must contain at least one strategy'
        );
      });

      it('should throw when authStrategies is undefined', () => {
        const config = {} as AuthMiddlewareConfig;

        expect(() => normalizeAuthMiddlewareConfig(config)).toThrow(
          'authStrategies must contain at least one strategy'
        );
      });

      it('should throw when authStrategies contains invalid strategy', () => {
        const config: AuthMiddlewareConfig = { authStrategies: ['INVALID' as any] };

        expect(() => normalizeAuthMiddlewareConfig(config)).toThrow(
          "Invalid auth strategies: 'INVALID'. Valid strategies are: 'SESSION', 'JWT'"
        );
      });

      it('should throw when authStrategies contains multiple invalid strategies', () => {
        const config: AuthMiddlewareConfig = {
          authStrategies: ['INVALID1' as any, 'SESSION', 'INVALID2' as any],
          sessionConfig: { sessionOptions: { secrets: 'test' } },
        };

        expect(() => normalizeAuthMiddlewareConfig(config)).toThrow(
          "Invalid auth strategies: 'INVALID1', 'INVALID2'. Valid strategies are: 'SESSION', 'JWT'"
        );
      });

      it('should throw when authStrategies contains duplicate SESSION', () => {
        const config: AuthMiddlewareConfig = {
          authStrategies: ['SESSION', 'SESSION'],
          sessionConfig: { sessionOptions: { secrets: 'test' } },
        };

        expect(() => normalizeAuthMiddlewareConfig(config)).toThrow(
          "authStrategies contains duplicate strategy: 'SESSION'"
        );
      });

      it('should throw when authStrategies contains duplicate JWT', () => {
        const config: AuthMiddlewareConfig = { authStrategies: ['JWT', 'JWT'] };

        expect(() => normalizeAuthMiddlewareConfig(config)).toThrow(
          "authStrategies contains duplicate strategy: 'JWT'"
        );
      });

      it('should throw when SESSION strategy is used without sessionConfig', () => {
        const config: AuthMiddlewareConfig = { authStrategies: ['SESSION'] };

        expect(() => normalizeAuthMiddlewareConfig(config)).toThrow(
          'sessionConfig is required when using SESSION strategy'
        );
      });

      it('should throw when SESSION strategy is used without sessionOptions', () => {
        const config: AuthMiddlewareConfig = { authStrategies: ['SESSION'], sessionConfig: {} as any };

        expect(() => normalizeAuthMiddlewareConfig(config)).toThrow(
          'sessionConfig.sessionOptions is required when using SESSION strategy'
        );
      });
    });

    describe('normalization - SESSION only', () => {
      it('should normalize SESSION config with all fields provided', () => {
        const config: AuthMiddlewareConfig = {
          authStrategies: ['SESSION'],
          sessionConfig: {
            sessionOptions: { secrets: 'test-secret', enableCsrfProtection: true },
            csrfTokenHeaderName: 'x-custom-csrf',
          },
        };

        const result = normalizeAuthMiddlewareConfig(config);

        expect(result).toEqual({
          authStrategies: ['SESSION'],
          sessionConfig: {
            sessionOptions: { secrets: 'test-secret', enableCsrfProtection: true },
            csrfTokenHeaderName: 'x-custom-csrf',
          },
          jwtConfig: { jwksCacheMaxSize: undefined, jwksCacheTtl: undefined },
        });
      });

      it('should apply default csrfTokenHeaderName when not provided', () => {
        const config: AuthMiddlewareConfig = {
          authStrategies: ['SESSION'],
          sessionConfig: { sessionOptions: { secrets: 'test-secret' } },
        };

        const result = normalizeAuthMiddlewareConfig(config);

        expect(result.sessionConfig.csrfTokenHeaderName).toBe('x-csrf-token');
      });

      it('should preserve full sessionOptions object', () => {
        const sessionOptions = {
          secrets: 'test-secret',
          cookieName: 'my-session',
          maxAge: 3600000,
          enableCsrfProtection: true,
          secure: true,
          httpOnly: true,
          sameSite: 'strict' as const,
        };
        const config: AuthMiddlewareConfig = { authStrategies: ['SESSION'], sessionConfig: { sessionOptions } };

        const result = normalizeAuthMiddlewareConfig(config);

        expect(result.sessionConfig.sessionOptions).toEqual(sessionOptions);
      });
    });

    describe('normalization - JWT only', () => {
      it('should normalize JWT config with no jwtConfig provided', () => {
        const config: AuthMiddlewareConfig = { authStrategies: ['JWT'] };

        const result = normalizeAuthMiddlewareConfig(config);

        expect(result).toEqual({
          authStrategies: ['JWT'],
          sessionConfig: { sessionOptions: undefined, csrfTokenHeaderName: 'x-csrf-token' },
          jwtConfig: { jwksCacheMaxSize: undefined, jwksCacheTtl: undefined },
        });
      });

      it('should normalize JWT config with jwksCacheMaxSize', () => {
        const config: AuthMiddlewareConfig = { authStrategies: ['JWT'], jwtConfig: { jwksCacheMaxSize: 50 } };

        const result = normalizeAuthMiddlewareConfig(config);

        expect(result.jwtConfig).toEqual({ jwksCacheMaxSize: 50, jwksCacheTtl: undefined });
      });

      it('should normalize JWT config with jwksCacheTtl', () => {
        const config: AuthMiddlewareConfig = { authStrategies: ['JWT'], jwtConfig: { jwksCacheTtl: 60000 } };

        const result = normalizeAuthMiddlewareConfig(config);

        expect(result.jwtConfig).toEqual({ jwksCacheMaxSize: undefined, jwksCacheTtl: 60000 });
      });

      it('should normalize JWT config with both jwks settings', () => {
        const config: AuthMiddlewareConfig = {
          authStrategies: ['JWT'],
          jwtConfig: { jwksCacheMaxSize: 100, jwksCacheTtl: 120000 },
        };

        const result = normalizeAuthMiddlewareConfig(config);

        expect(result.jwtConfig).toEqual({ jwksCacheMaxSize: 100, jwksCacheTtl: 120000 });
      });
    });

    describe('normalization - Multi-strategy', () => {
      it('should normalize SESSION then JWT config', () => {
        const config: AuthMiddlewareConfig = {
          authStrategies: ['SESSION', 'JWT'],
          sessionConfig: { sessionOptions: { secrets: 'test-secret' }, csrfTokenHeaderName: 'x-custom-csrf' },
          jwtConfig: { jwksCacheMaxSize: 30 },
        };

        const result = normalizeAuthMiddlewareConfig(config);

        expect(result).toEqual({
          authStrategies: ['SESSION', 'JWT'],
          sessionConfig: { sessionOptions: { secrets: 'test-secret' }, csrfTokenHeaderName: 'x-custom-csrf' },
          jwtConfig: { jwksCacheMaxSize: 30, jwksCacheTtl: undefined },
        });
      });

      it('should normalize JWT then SESSION config', () => {
        const config: AuthMiddlewareConfig = {
          authStrategies: ['JWT', 'SESSION'],
          sessionConfig: { sessionOptions: { secrets: 'test-secret' } },
          jwtConfig: { jwksCacheTtl: 90000 },
        };

        const result = normalizeAuthMiddlewareConfig(config);

        expect(result).toEqual({
          authStrategies: ['JWT', 'SESSION'],
          sessionConfig: { sessionOptions: { secrets: 'test-secret' }, csrfTokenHeaderName: 'x-csrf-token' },
          jwtConfig: { jwksCacheMaxSize: undefined, jwksCacheTtl: 90000 },
        });
      });
    });

    describe('edge cases', () => {
      it('should handle sessionOptions with undefined as explicit value', () => {
        const config: AuthMiddlewareConfig = {
          authStrategies: ['JWT'],
          sessionConfig: { sessionOptions: undefined as any },
        };

        const result = normalizeAuthMiddlewareConfig(config);

        expect(result.sessionConfig.sessionOptions).toBeUndefined();
      });

      it('should handle empty jwtConfig object', () => {
        const config: AuthMiddlewareConfig = { authStrategies: ['JWT'], jwtConfig: {} };

        const result = normalizeAuthMiddlewareConfig(config);

        expect(result.jwtConfig).toEqual({ jwksCacheMaxSize: undefined, jwksCacheTtl: undefined });
      });

      it('should preserve an explicit jwksCacheMaxSize of 0', () => {
        const config: AuthMiddlewareConfig = { authStrategies: ['JWT'], jwtConfig: { jwksCacheMaxSize: 0 } };

        const result = normalizeAuthMiddlewareConfig(config);

        // Defaults are applied with nullish coalescing, so an explicit 0 is honored rather than dropped.
        expect(result.jwtConfig.jwksCacheMaxSize).toBe(0);
      });

      it('should preserve an explicit jwksCacheTtl of 0', () => {
        const config: AuthMiddlewareConfig = { authStrategies: ['JWT'], jwtConfig: { jwksCacheTtl: 0 } };

        const result = normalizeAuthMiddlewareConfig(config);

        expect(result.jwtConfig.jwksCacheTtl).toBe(0);
      });
    });
  });

  describe('isValidCsrf', () => {
    const nodeAdapter = (headers: Record<string, unknown>) =>
      createAdapter({ method: 'GET', url: '/api/protected', headers });

    it('should return false when csrfToken is undefined', () => {
      const adapter = nodeAdapter({ 'x-csrf-token': 'header-token' });

      expect(isValidCsrf(adapter, undefined, 'x-csrf-token')).toBe(false);
    });

    it('should return false when csrfToken is empty string', () => {
      const adapter = nodeAdapter({ 'x-csrf-token': 'header-token' });

      expect(isValidCsrf(adapter, '', 'x-csrf-token')).toBe(false);
    });

    it('should return false when header is missing', () => {
      const adapter = nodeAdapter({});

      expect(isValidCsrf(adapter, 'session-token', 'x-csrf-token')).toBe(false);
    });

    it('should return false when header value is not a string', () => {
      const adapter = nodeAdapter({ 'x-csrf-token': ['array-value'] });

      expect(isValidCsrf(adapter, 'session-token', 'x-csrf-token')).toBe(false);
    });

    it('should return false when header value is undefined', () => {
      const adapter = nodeAdapter({ 'x-csrf-token': undefined });

      expect(isValidCsrf(adapter, 'session-token', 'x-csrf-token')).toBe(false);
    });

    it('should return false when tokens do not match', () => {
      const adapter = nodeAdapter({ 'x-csrf-token': 'different-token' });

      expect(isValidCsrf(adapter, 'session-token', 'x-csrf-token')).toBe(false);
    });

    it('should return true when tokens match exactly', () => {
      const token = 'matching-token';
      const adapter = nodeAdapter({ 'x-csrf-token': token });

      expect(isValidCsrf(adapter, token, 'x-csrf-token')).toBe(true);
    });

    it('should be case-sensitive for token values', () => {
      const adapter = nodeAdapter({ 'x-csrf-token': 'Token' });

      expect(isValidCsrf(adapter, 'token', 'x-csrf-token')).toBe(false);
    });

    it('should work with custom header name', () => {
      const token = 'custom-token';
      const adapter = nodeAdapter({ 'x-custom-csrf-header': token });

      expect(isValidCsrf(adapter, token, 'x-custom-csrf-header')).toBe(true);
    });

    it('should match the configured header name case-insensitively', () => {
      const token = 'my-token';
      // Node lowercases incoming header names, so a mixed-case csrfTokenHeaderName must still resolve.
      const adapter = nodeAdapter({ 'x-csrf-token': token });

      expect(isValidCsrf(adapter, token, 'X-CSRF-TOKEN')).toBe(true);
    });

    it('should not find a header stored under a non-lowercase key', () => {
      const token = 'my-token';
      // Real Node requests never produce this shape; the adapter only looks up the lowercase key.
      const adapter = nodeAdapter({ 'X-CSRF-TOKEN': token });

      expect(isValidCsrf(adapter, token, 'x-csrf-token')).toBe(false);
    });

    it('should handle tokens with special characters', () => {
      const token = 'token-with-special!@#$%^&*()_+={}[]|:;<>?,./~`';
      const adapter = nodeAdapter({ 'x-csrf-token': token });

      expect(isValidCsrf(adapter, token, 'x-csrf-token')).toBe(true);
    });

    it('should handle very long token strings', () => {
      const token = 'a'.repeat(10000);
      const adapter = nodeAdapter({ 'x-csrf-token': token });

      expect(isValidCsrf(adapter, token, 'x-csrf-token')).toBe(true);
    });

    it('should return false for whitespace-only differences', () => {
      const adapter = nodeAdapter({ 'x-csrf-token': 'token ' });

      expect(isValidCsrf(adapter, 'token', 'x-csrf-token')).toBe(false);
    });

    it('should validate against a Web Standard Request', () => {
      const token = 'web-token';
      const request = new Request('https://app.example.com/api/protected', { headers: { 'x-csrf-token': token } });
      const adapter = createAdapter(request);

      expect(isValidCsrf(adapter, token, 'x-csrf-token')).toBe(true);
      expect(isValidCsrf(adapter, 'other', 'x-csrf-token')).toBe(false);
    });
  });
});
