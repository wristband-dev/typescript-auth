import { createWristbandJwtValidator, WristbandJwtValidator } from '@wristband/typescript-jwt';
import { createWristbandAuth, WristbandAuth, WristbandError } from '../../src';
import { AuthConfig, AuthMiddlewareConfig, AuthStrategyResult } from '../../src/types';

jest.mock('@wristband/typescript-jwt');

describe('authenticate - Multi-Strategy', () => {
  let auth: WristbandAuth;
  let mockReq: { headers: Record<string, unknown>; session?: unknown };
  let mockSession: any;
  let mockJwtValidator: jest.Mocked<WristbandJwtValidator>;

  const authConfig: AuthConfig = {
    clientId: 'test-client-id',
    clientSecret: 'test-client-secret',
    wristbandApplicationVanityDomain: 'auth.example.com',
  };

  function authenticate(config: AuthMiddlewareConfig, req: typeof mockReq = mockReq): Promise<AuthStrategyResult> {
    return auth.authenticate(req, config, (req as any).session);
  }

  beforeEach(() => {
    mockSession = {
      isAuthenticated: false,
      save: jest.fn().mockResolvedValue(undefined),
    };

    mockReq = {
      headers: {},
      session: mockSession,
    };

    mockJwtValidator = {
      extractBearerToken: jest.fn(),
      validate: jest.fn(),
      decode: jest.fn(),
    } as any;

    (createWristbandJwtValidator as jest.Mock).mockReturnValue(mockJwtValidator);

    auth = createWristbandAuth(authConfig);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('Strategy Execution Order Verification', () => {
    it('should execute strategies in exact configured order [SESSION, JWT]', async () => {
      const config: AuthMiddlewareConfig = {
        authStrategies: ['SESSION', 'JWT'],
        sessionConfig: {
          sessionOptions: { secrets: 'test-secret' },
        },
      };

      mockSession.isAuthenticated = false;
      mockSession.save = jest.fn().mockImplementation(() => {
        return Promise.resolve();
      });

      mockReq.headers = { authorization: 'Bearer token' };
      mockJwtValidator.extractBearerToken.mockImplementation(() => {
        return 'token';
      });
      mockJwtValidator.validate.mockResolvedValue({ isValid: true, payload: { sub: 'user-123' } });

      const result = await authenticate(config);

      expect(mockJwtValidator.extractBearerToken).toHaveBeenCalled();
      expect(result).toEqual({
        authenticated: true,
        usedStrategy: 'JWT',
        jwtPayload: { sub: 'user-123' },
        jwt: 'token',
      });
    });

    it('should execute strategies in exact configured order [JWT, SESSION]', async () => {
      const config: AuthMiddlewareConfig = {
        authStrategies: ['JWT', 'SESSION'],
        sessionConfig: {
          sessionOptions: { secrets: 'test-secret' },
        },
      };

      mockReq.headers = { authorization: 'Bearer invalid-token' };
      mockJwtValidator.extractBearerToken.mockReturnValue('invalid-token');
      mockJwtValidator.validate.mockResolvedValue({ isValid: false, payload: null! });

      mockSession.isAuthenticated = true;

      const result = await authenticate(config);

      expect(mockJwtValidator.validate).toHaveBeenCalled();
      expect(mockSession.save).toHaveBeenCalled();
      expect(result).toEqual({ authenticated: true, usedStrategy: 'SESSION' });
    });

    it('should stop at first successful strategy and not try remaining ones', async () => {
      const config: AuthMiddlewareConfig = {
        authStrategies: ['SESSION', 'JWT'],
        sessionConfig: {
          sessionOptions: { secrets: 'test-secret' },
        },
      };

      mockSession.isAuthenticated = true;

      mockReq.headers = { authorization: 'Bearer valid-token' };
      mockJwtValidator.extractBearerToken.mockReturnValue('valid-token');
      mockJwtValidator.validate.mockResolvedValue({ isValid: true, payload: { sub: 'user-123' } });

      const result = await authenticate(config);

      expect(mockSession.save).toHaveBeenCalled();
      expect(mockJwtValidator.extractBearerToken).not.toHaveBeenCalled();
      expect(result).toEqual({ authenticated: true, usedStrategy: 'SESSION' });
    });
  });

  describe('Concurrent and Sequential Request Handling', () => {
    it('should handle concurrent requests with same auth instance', async () => {
      const config: AuthMiddlewareConfig = {
        authStrategies: ['JWT'],
      };

      const mockReq1 = { headers: { authorization: 'Bearer token1' } };
      const mockReq2 = { headers: { authorization: 'Bearer token2' } };

      mockJwtValidator.extractBearerToken.mockImplementation((header) => {
        if (header === 'Bearer token1') {
          return 'token1';
        }
        if (header === 'Bearer token2') {
          return 'token2';
        }
        return null as any;
      });

      mockJwtValidator.validate.mockResolvedValue({
        isValid: true,
        payload: { sub: 'user' },
      });

      const [result1, result2] = await Promise.all([authenticate(config, mockReq1), authenticate(config, mockReq2)]);

      expect(result1).toEqual({
        authenticated: true,
        usedStrategy: 'JWT',
        jwtPayload: { sub: 'user' },
        jwt: 'token1',
      });
      expect(result2).toEqual({
        authenticated: true,
        usedStrategy: 'JWT',
        jwtPayload: { sub: 'user' },
        jwt: 'token2',
      });
      expect(mockJwtValidator.validate).toHaveBeenCalledTimes(2);
    });

    it('should handle rapid sequential requests reusing JWT validator', async () => {
      const config: AuthMiddlewareConfig = {
        authStrategies: ['JWT'],
      };

      mockReq.headers = { authorization: 'Bearer token' };
      mockJwtValidator.extractBearerToken.mockReturnValue('token');
      mockJwtValidator.validate.mockResolvedValue({
        isValid: true,
        payload: { sub: 'user-123' },
      });

      for (let i = 0; i < 5; i += 1) {
        // eslint-disable-next-line no-await-in-loop
        const result = await authenticate(config);
        expect(result).toEqual({
          authenticated: true,
          usedStrategy: 'JWT',
          jwtPayload: { sub: 'user-123' },
          jwt: 'token',
        });
      }

      expect(createWristbandJwtValidator).toHaveBeenCalledTimes(1);
      expect(mockJwtValidator.validate).toHaveBeenCalledTimes(5);
    });

    it('should handle mixed SESSION and JWT requests sequentially', async () => {
      const config: AuthMiddlewareConfig = {
        authStrategies: ['SESSION', 'JWT'],
        sessionConfig: {
          sessionOptions: { secrets: 'test-secret' },
        },
      };

      mockSession.isAuthenticated = true;
      const firstResult = await authenticate(config);
      expect(firstResult).toEqual({ authenticated: true, usedStrategy: 'SESSION' });
      expect(mockSession.save).toHaveBeenCalledTimes(1);

      jest.clearAllMocks();
      mockJwtValidator.extractBearerToken.mockReturnValue('token');
      mockJwtValidator.validate.mockResolvedValue({ isValid: true, payload: { sub: 'user' } });

      mockSession.isAuthenticated = false;
      mockReq.headers = { authorization: 'Bearer token' };

      const secondResult = await authenticate(config);
      expect(secondResult).toEqual({
        authenticated: true,
        usedStrategy: 'JWT',
        jwtPayload: { sub: 'user' },
        jwt: 'token',
      });
      expect(mockJwtValidator.validate).toHaveBeenCalledTimes(1);

      jest.clearAllMocks();

      mockSession.isAuthenticated = true;
      delete mockReq.headers.authorization;

      const thirdResult = await authenticate(config);
      expect(thirdResult).toEqual({ authenticated: true, usedStrategy: 'SESSION' });
      expect(mockSession.save).toHaveBeenCalledTimes(1);
    });
  });

  describe('Failure Reason Verification', () => {
    it('should return not_authenticated in multi-strategy when both strategies fail', async () => {
      const config: AuthMiddlewareConfig = {
        authStrategies: ['SESSION', 'JWT'],
        sessionConfig: {
          sessionOptions: { secrets: 'test-secret' },
        },
      };

      mockSession.isAuthenticated = false;
      mockReq.headers = { authorization: 'Bearer invalid' };
      mockJwtValidator.extractBearerToken.mockReturnValue('invalid');
      mockJwtValidator.validate.mockResolvedValue({ isValid: false, payload: null! });

      const result = await authenticate(config);

      expect(result).toEqual({ authenticated: false, reason: 'not_authenticated' });
    });

    it('should return csrf_failed when CSRF fails', async () => {
      const config: AuthMiddlewareConfig = {
        authStrategies: ['SESSION'],
        sessionConfig: {
          sessionOptions: {
            secrets: 'test-secret',
            enableCsrfProtection: true,
          },
        },
      };

      mockSession.isAuthenticated = true;
      mockSession.csrfToken = 'valid-token';
      mockReq.headers = { 'x-csrf-token': 'wrong-token' };

      const result = await authenticate(config);

      expect(result).toEqual({ authenticated: false, reason: 'csrf_failed' });
    });

    it('should return unexpected_error when session.save throws', async () => {
      const config: AuthMiddlewareConfig = {
        authStrategies: ['SESSION'],
        sessionConfig: {
          sessionOptions: { secrets: 'test-secret' },
        },
      };

      mockSession.isAuthenticated = true;
      (mockSession.save as jest.Mock).mockRejectedValue(new Error('Database error'));

      const result = await authenticate(config);

      expect(result).toEqual({ authenticated: false, reason: 'unexpected_error' });
    });

    it('should return token_refresh_failed when refresh fails', async () => {
      const config: AuthMiddlewareConfig = {
        authStrategies: ['SESSION'],
        sessionConfig: {
          sessionOptions: { secrets: 'test-secret' },
        },
      };

      mockSession.isAuthenticated = true;
      mockSession.refreshToken = 'refresh-token';
      mockSession.expiresAt = Date.now() - 1000;

      jest
        .spyOn((auth as any).authService, 'refreshTokenIfExpired')
        .mockRejectedValue(new Error('Token refresh service unavailable'));

      const result = await authenticate(config);

      expect(result).toEqual({ authenticated: false, reason: 'token_refresh_failed' });
    });

    it('should verify failure reasons for not_authenticated, csrf_failed, and token_refresh_failed', async () => {
      const testCases: Array<{ reason: 'not_authenticated' | 'csrf_failed' | 'token_refresh_failed' }> = [
        { reason: 'not_authenticated' },
        { reason: 'csrf_failed' },
        { reason: 'token_refresh_failed' },
      ];

      const runTestCase = async (testCase: (typeof testCases)[0]): Promise<void> => {
        jest.clearAllMocks();

        mockSession = {
          isAuthenticated: false,
          save: jest.fn().mockResolvedValue(undefined),
        };
        (mockReq as any).session = mockSession;
        mockReq.headers = {};

        const config: AuthMiddlewareConfig = {
          authStrategies: ['SESSION'],
          sessionConfig: {
            sessionOptions: { secrets: 'test-secret', enableCsrfProtection: testCase.reason === 'csrf_failed' },
          },
        };

        if (testCase.reason === 'not_authenticated') {
          mockSession.isAuthenticated = false;
        } else if (testCase.reason === 'csrf_failed') {
          mockSession.isAuthenticated = true;
          mockSession.csrfToken = 'valid-token';
          mockReq.headers = { 'x-csrf-token': 'wrong-token' };
        } else if (testCase.reason === 'token_refresh_failed') {
          mockSession.isAuthenticated = true;
          mockSession.refreshToken = 'refresh-token';
          mockSession.expiresAt = Date.now() - 1000;
          jest.spyOn((auth as any).authService, 'refreshTokenIfExpired').mockRejectedValue(new Error('Refresh failed'));
        }

        const result = await authenticate(config);

        expect(result).toEqual({ authenticated: false, reason: testCase.reason });
      };

      await testCases.reduce((promise, testCase) => {
        return promise.then(() => {
          return runTestCase(testCase);
        });
      }, Promise.resolve());
    });
  });

  describe('Strategy-Specific Behavior in Multi-Strategy Context', () => {
    it('should not validate CSRF when JWT strategy succeeds', async () => {
      const config: AuthMiddlewareConfig = {
        authStrategies: ['SESSION', 'JWT'],
        sessionConfig: {
          sessionOptions: {
            secrets: 'test-secret',
            enableCsrfProtection: true,
          },
          csrfTokenHeaderName: 'x-csrf-token',
        },
      };

      mockSession.isAuthenticated = false;

      mockReq.headers = { authorization: 'Bearer valid-token' };
      mockJwtValidator.extractBearerToken.mockReturnValue('valid-token');
      mockJwtValidator.validate.mockResolvedValue({ isValid: true, payload: { sub: 'user' } });

      const result = await authenticate(config);

      expect(result).toEqual({
        authenticated: true,
        usedStrategy: 'JWT',
        jwtPayload: { sub: 'user' },
        jwt: 'valid-token',
      });
    });

    it('should not refresh tokens when JWT strategy succeeds', async () => {
      const config: AuthMiddlewareConfig = {
        authStrategies: ['SESSION', 'JWT'],
        sessionConfig: {
          sessionOptions: { secrets: 'test-secret' },
        },
      };

      mockSession.isAuthenticated = false;
      mockSession.refreshToken = 'refresh-token';
      mockSession.expiresAt = Date.now() - 1000;

      mockReq.headers = { authorization: 'Bearer valid-token' };
      mockJwtValidator.extractBearerToken.mockReturnValue('valid-token');
      mockJwtValidator.validate.mockResolvedValue({ isValid: true, payload: { sub: 'user' } });

      const refreshSpy = jest.spyOn((auth as any).authService, 'refreshTokenIfExpired');

      const result = await authenticate(config);

      expect(refreshSpy).not.toHaveBeenCalled();
      expect(result).toEqual({
        authenticated: true,
        usedStrategy: 'JWT',
        jwtPayload: { sub: 'user' },
        jwt: 'valid-token',
      });
    });

    it('should refresh tokens when SESSION strategy succeeds in multi-strategy', async () => {
      const config: AuthMiddlewareConfig = {
        authStrategies: ['SESSION', 'JWT'],
        sessionConfig: {
          sessionOptions: { secrets: 'test-secret' },
        },
      };

      mockSession.isAuthenticated = true;
      mockSession.refreshToken = 'refresh-token';
      mockSession.expiresAt = Date.now() - 1000;
      mockSession.accessToken = 'old-token';

      jest.spyOn((auth as any).authService, 'refreshTokenIfExpired').mockResolvedValue({
        accessToken: 'new-token',
        refreshToken: 'new-refresh',
        expiresAt: Date.now() + 3600000,
        expiresIn: 3600,
        idToken: 'new-id',
      });

      const result = await authenticate(config);

      expect((auth as any).authService.refreshTokenIfExpired).toHaveBeenCalled();
      expect(mockSession.accessToken).toBe('new-token');
      expect(result).toEqual({ authenticated: true, usedStrategy: 'SESSION' });
    });
  });

  describe('Edge Cases in Multi-Strategy', () => {
    it('should handle empty authStrategies array', async () => {
      const config: AuthMiddlewareConfig = {
        authStrategies: [],
      };

      await expect(authenticate(config)).rejects.toThrow('authStrategies must contain at least one strategy');
    });

    it('should handle duplicate strategies in config', async () => {
      const config: AuthMiddlewareConfig = {
        authStrategies: ['SESSION', 'SESSION'],
        sessionConfig: {
          sessionOptions: { secrets: 'test-secret' },
        },
      };

      await expect(authenticate(config)).rejects.toThrow("authStrategies contains duplicate strategy: 'SESSION'");
    });

    it('should handle invalid strategy in config', async () => {
      const config: AuthMiddlewareConfig = {
        authStrategies: ['INVALID' as any],
      };

      await expect(authenticate(config)).rejects.toThrow(
        "Invalid auth strategies: 'INVALID'. Valid strategies are: 'SESSION', 'JWT'"
      );
    });

    it('should handle JWT strategy with undefined authorization header', async () => {
      const config: AuthMiddlewareConfig = {
        authStrategies: ['JWT'],
      };

      mockReq.headers = {};

      const result = await authenticate(config);

      expect(result).toEqual({ authenticated: false, reason: 'not_authenticated' });
    });

    it('should throw WristbandError when SESSION strategy is used without a session', async () => {
      const config: AuthMiddlewareConfig = {
        authStrategies: ['SESSION'],
        sessionConfig: {
          sessionOptions: { secrets: 'test-secret' },
        },
      };

      (mockReq as any).session = undefined;

      await expect(authenticate(config)).rejects.toThrow(WristbandError);
      await expect(authenticate(config)).rejects.toMatchObject({
        code: 'session_not_configured',
      });
    });

    it('should throw WristbandError in multi-strategy when SESSION middleware is missing', async () => {
      const config: AuthMiddlewareConfig = {
        authStrategies: ['SESSION', 'JWT'],
        sessionConfig: {
          sessionOptions: { secrets: 'test-secret' },
        },
      };

      (mockReq as any).session = undefined;

      await expect(authenticate(config)).rejects.toThrow(WristbandError);
      await expect(authenticate(config)).rejects.toMatchObject({
        code: 'session_not_configured',
      });
    });
  });
});
