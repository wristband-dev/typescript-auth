import { Session } from '@wristband/typescript-session';

import { createWristbandAuth, WristbandAuth } from '../../src';
import { AuthConfig, AuthMiddlewareConfig, AuthStrategyResult, TokenData } from '../../src/types';

describe('authenticate - SESSION Strategy', () => {
  let auth: WristbandAuth;
  let mockReq: { headers: Record<string, unknown>; session?: unknown };
  let mockSession: any;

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
      csrfToken: undefined,
      refreshToken: undefined,
      expiresAt: undefined,
      accessToken: undefined,
    } as Partial<Session> & { save: jest.Mock };

    mockReq = {
      headers: {},
      session: mockSession as Session,
    };

    auth = createWristbandAuth(authConfig);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('WristbandAuth Delegation', () => {
    it('should authenticate SESSION via createWristbandAuth', async () => {
      const config: AuthMiddlewareConfig = {
        authStrategies: ['SESSION'],
        sessionConfig: {
          sessionOptions: { secrets: 'test-secret' },
        },
      };

      mockSession.isAuthenticated = true;
      const result = await authenticate(config);

      expect(result).toEqual({ authenticated: true, usedStrategy: 'SESSION' });
    });
  });

  describe('Custom Session Data Types', () => {
    it('should support custom session data types with additional fields', async () => {
      const sessionConfig: AuthMiddlewareConfig = {
        authStrategies: ['SESSION'],
        sessionConfig: {
          sessionOptions: {
            secrets: 'test-secret',
          },
        },
      };

      const customSession = {
        isAuthenticated: true,
        csrfToken: undefined,
        userId: 'user-123',
        email: 'test@example.com',
        roles: ['admin', 'user'],
        preferences: {
          theme: 'dark' as const,
          language: 'en-US',
        },
        save: jest.fn().mockResolvedValue(undefined),
      };

      (mockReq as any).session = customSession as any;

      const result = await authenticate(sessionConfig);

      expect(result).toEqual({ authenticated: true, usedStrategy: 'SESSION' });
      expect(customSession.save).toHaveBeenCalled();
      expect((mockReq as any).session.userId).toBe('user-123');
      expect((mockReq as any).session.email).toBe('test@example.com');
      expect((mockReq as any).session.roles).toEqual(['admin', 'user']);
    });

    it('should handle custom session data during token refresh', async () => {
      const sessionConfig: AuthMiddlewareConfig = {
        authStrategies: ['SESSION'],
        sessionConfig: {
          sessionOptions: {
            secrets: 'test-secret',
          },
        },
      };

      const customSession = {
        isAuthenticated: true,
        csrfToken: undefined,
        refreshToken: 'refresh-token',
        expiresAt: Date.now() - 1000,
        accessToken: 'old-token',
        userId: 'user-123',
        email: 'test@example.com',
        roles: ['admin'],
        save: jest.fn().mockResolvedValue(undefined),
      };

      (mockReq as any).session = customSession as any;

      const newTokenData: TokenData = {
        accessToken: 'new-access-token',
        refreshToken: 'new-refresh-token',
        expiresAt: Date.now() + 3600000,
        expiresIn: 3600,
        idToken: 'new-id-token',
      };

      jest.spyOn((auth as any).authService, 'refreshTokenIfExpired').mockResolvedValue(newTokenData);

      const result = await authenticate(sessionConfig);

      expect((auth as any).authService.refreshTokenIfExpired).toHaveBeenCalled();
      expect(customSession.accessToken).toBe('new-access-token');
      expect(customSession.refreshToken).toBe('new-refresh-token');
      expect((mockReq as any).session.userId).toBe('user-123');
      expect((mockReq as any).session.email).toBe('test@example.com');
      expect(result).toEqual({ authenticated: true, usedStrategy: 'SESSION' });
    });
  });

  describe('Session Strategy Failure Reasons', () => {
    it('should return not_authenticated when the session is not authenticated', async () => {
      const sessionConfig: AuthMiddlewareConfig = {
        authStrategies: ['SESSION'],
        sessionConfig: {
          sessionOptions: {
            secrets: 'test-secret',
          },
        },
      };

      mockSession.isAuthenticated = false;

      const result = await authenticate(sessionConfig);

      expect(result).toEqual({ authenticated: false, reason: 'not_authenticated' });
    });

    it('should return csrf_failed when CSRF validation fails', async () => {
      const sessionConfig: AuthMiddlewareConfig = {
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

      const result = await authenticate(sessionConfig);

      expect(result).toEqual({ authenticated: false, reason: 'csrf_failed' });
    });

    it('should return unexpected_error when session.save throws', async () => {
      const sessionConfig: AuthMiddlewareConfig = {
        authStrategies: ['SESSION'],
        sessionConfig: {
          sessionOptions: {
            secrets: 'test-secret',
          },
        },
      };

      mockSession.isAuthenticated = true;
      (mockSession.save as jest.Mock).mockRejectedValue(new Error('Database connection failed'));

      const result = await authenticate(sessionConfig);

      expect(result).toEqual({ authenticated: false, reason: 'unexpected_error' });
    });

    it('should return token_refresh_failed when token refresh fails', async () => {
      const sessionConfig: AuthMiddlewareConfig = {
        authStrategies: ['SESSION'],
        sessionConfig: {
          sessionOptions: {
            secrets: 'test-secret',
          },
        },
      };

      mockSession.isAuthenticated = true;
      mockSession.refreshToken = 'expired-refresh';
      mockSession.expiresAt = Date.now() - 1000;

      jest
        .spyOn((auth as any).authService, 'refreshTokenIfExpired')
        .mockRejectedValue(new Error('Invalid refresh token'));

      const result = await authenticate(sessionConfig);

      expect(result).toEqual({ authenticated: false, reason: 'token_refresh_failed' });
    });
  });

  describe('Session Edge Cases', () => {
    it('should handle null refreshToken explicitly', async () => {
      const sessionConfig: AuthMiddlewareConfig = {
        authStrategies: ['SESSION'],
        sessionConfig: {
          sessionOptions: {
            secrets: 'test-secret',
          },
        },
      };

      mockSession.isAuthenticated = true;
      mockSession.refreshToken = null as any;
      mockSession.expiresAt = Date.now() - 1000;

      const refreshSpy = jest.spyOn((auth as any).authService, 'refreshTokenIfExpired');

      const result = await authenticate(sessionConfig);

      expect(refreshSpy).not.toHaveBeenCalled();
      expect(result).toEqual({ authenticated: true, usedStrategy: 'SESSION' });
    });

    it('should handle empty string refreshToken', async () => {
      const sessionConfig: AuthMiddlewareConfig = {
        authStrategies: ['SESSION'],
        sessionConfig: {
          sessionOptions: {
            secrets: 'test-secret',
          },
        },
      };

      mockSession.isAuthenticated = true;
      mockSession.refreshToken = '' as any;
      mockSession.expiresAt = Date.now() - 1000;

      const refreshSpy = jest.spyOn((auth as any).authService, 'refreshTokenIfExpired');

      const result = await authenticate(sessionConfig);

      expect(refreshSpy).not.toHaveBeenCalled();
      expect(result).toEqual({ authenticated: true, usedStrategy: 'SESSION' });
    });

    it('should handle expiresAt as 0', async () => {
      const sessionConfig: AuthMiddlewareConfig = {
        authStrategies: ['SESSION'],
        sessionConfig: {
          sessionOptions: {
            secrets: 'test-secret',
          },
        },
      };

      mockSession.isAuthenticated = true;
      mockSession.refreshToken = 'refresh-token';
      mockSession.expiresAt = 0;

      const refreshSpy = jest.spyOn((auth as any).authService, 'refreshTokenIfExpired');

      await authenticate(sessionConfig);

      expect(refreshSpy).toHaveBeenCalledWith('refresh-token', 0);
    });

    it('should handle negative expiresAt', async () => {
      const sessionConfig: AuthMiddlewareConfig = {
        authStrategies: ['SESSION'],
        sessionConfig: {
          sessionOptions: {
            secrets: 'test-secret',
          },
        },
      };

      mockSession.isAuthenticated = true;
      mockSession.refreshToken = 'refresh-token';
      mockSession.expiresAt = -1000;

      jest.spyOn((auth as any).authService, 'refreshTokenIfExpired').mockResolvedValue(null);

      const result = await authenticate(sessionConfig);

      expect((auth as any).authService.refreshTokenIfExpired).toHaveBeenCalledWith('refresh-token', -1000);
      expect(result).toEqual({ authenticated: true, usedStrategy: 'SESSION' });
    });
  });

  describe('Session Save Behavior', () => {
    it('should always call session.save() for rolling expiration even without refresh', async () => {
      const sessionConfig: AuthMiddlewareConfig = {
        authStrategies: ['SESSION'],
        sessionConfig: {
          sessionOptions: {
            secrets: 'test-secret',
          },
        },
      };

      mockSession.isAuthenticated = true;
      mockSession.csrfToken = undefined;

      const result = await authenticate(sessionConfig);

      expect(mockSession.save).toHaveBeenCalled();
      expect(result).toEqual({ authenticated: true, usedStrategy: 'SESSION' });
    });

    it('should call session.save() after successful token refresh', async () => {
      const sessionConfig: AuthMiddlewareConfig = {
        authStrategies: ['SESSION'],
        sessionConfig: {
          sessionOptions: {
            secrets: 'test-secret',
          },
        },
      };

      mockSession.isAuthenticated = true;
      mockSession.refreshToken = 'refresh-token';
      mockSession.expiresAt = Date.now() - 1000;

      const newTokenData: TokenData = {
        accessToken: 'new-token',
        refreshToken: 'new-refresh',
        expiresAt: Date.now() + 3600000,
        expiresIn: 3600,
        idToken: 'new-id',
      };

      jest.spyOn((auth as any).authService, 'refreshTokenIfExpired').mockResolvedValue(newTokenData);

      const result = await authenticate(sessionConfig);

      expect(mockSession.save).toHaveBeenCalled();
      expect(result).toEqual({ authenticated: true, usedStrategy: 'SESSION' });
    });

    it('should NOT call session.save() when session is not authenticated', async () => {
      const sessionConfig: AuthMiddlewareConfig = {
        authStrategies: ['SESSION'],
        sessionConfig: {
          sessionOptions: {
            secrets: 'test-secret',
          },
        },
      };

      mockSession.isAuthenticated = false;

      const result = await authenticate(sessionConfig);

      expect(mockSession.save).not.toHaveBeenCalled();
      expect(result).toEqual({ authenticated: false, reason: 'not_authenticated' });
    });

    it('should NOT call session.save() when CSRF validation fails', async () => {
      const sessionConfig: AuthMiddlewareConfig = {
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

      const result = await authenticate(sessionConfig);

      expect(mockSession.save).not.toHaveBeenCalled();
      expect(result).toEqual({ authenticated: false, reason: 'csrf_failed' });
    });

    it('should NOT call session.save() when token refresh fails', async () => {
      const sessionConfig: AuthMiddlewareConfig = {
        authStrategies: ['SESSION'],
        sessionConfig: {
          sessionOptions: {
            secrets: 'test-secret',
          },
        },
      };

      mockSession.isAuthenticated = true;
      mockSession.refreshToken = 'expired-token';
      mockSession.expiresAt = Date.now() - 1000;

      jest.spyOn((auth as any).authService, 'refreshTokenIfExpired').mockRejectedValue(new Error('Refresh failed'));

      const result = await authenticate(sessionConfig);

      expect(mockSession.save).not.toHaveBeenCalled();
      expect(result).toEqual({ authenticated: false, reason: 'token_refresh_failed' });
    });
  });

  describe('Multiple Sequential Requests', () => {
    it('should handle multiple authenticated requests in sequence', async () => {
      const sessionConfig: AuthMiddlewareConfig = {
        authStrategies: ['SESSION'],
        sessionConfig: {
          sessionOptions: {
            secrets: 'test-secret',
          },
        },
      };

      mockSession.isAuthenticated = true;

      const firstResult = await authenticate(sessionConfig);
      expect(firstResult).toEqual({ authenticated: true, usedStrategy: 'SESSION' });
      expect(mockSession.save).toHaveBeenCalledTimes(1);

      jest.clearAllMocks();

      const secondResult = await authenticate(sessionConfig);
      expect(secondResult).toEqual({ authenticated: true, usedStrategy: 'SESSION' });
      expect(mockSession.save).toHaveBeenCalledTimes(1);
    });

    it('should handle session state changes between requests', async () => {
      const sessionConfig: AuthMiddlewareConfig = {
        authStrategies: ['SESSION'],
        sessionConfig: {
          sessionOptions: {
            secrets: 'test-secret',
          },
        },
      };

      mockSession.isAuthenticated = true;
      const firstResult = await authenticate(sessionConfig);
      expect(firstResult).toEqual({ authenticated: true, usedStrategy: 'SESSION' });

      jest.clearAllMocks();

      mockSession.isAuthenticated = false;
      const secondResult = await authenticate(sessionConfig);
      expect(secondResult).toEqual({ authenticated: false, reason: 'not_authenticated' });
    });
  });
});
