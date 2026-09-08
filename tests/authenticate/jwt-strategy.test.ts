import { createWristbandJwtValidator, WristbandJwtValidator } from '@wristband/typescript-jwt';
import { createWristbandAuth, WristbandAuth } from '../../src';
import { AuthConfig, AuthMiddlewareConfig, AuthStrategyResult } from '../../src/types';

jest.mock('@wristband/typescript-jwt');

describe('authenticate - JWT Strategy', () => {
  let auth: WristbandAuth;
  let mockReq: { headers: Record<string, unknown>; session?: unknown };
  let mockJwtValidator: jest.Mocked<WristbandJwtValidator>;

  const authConfig: AuthConfig = {
    clientId: 'test-client-id',
    clientSecret: 'test-client-secret',
    wristbandApplicationVanityDomain: 'auth.example.com',
  };

  const jwtConfig: AuthMiddlewareConfig = {
    authStrategies: ['JWT'],
  };

  function authenticate(
    config: AuthMiddlewareConfig = jwtConfig,
    req: typeof mockReq = mockReq
  ): Promise<AuthStrategyResult> {
    return auth.authenticate(req, config, (req as any).session);
  }

  beforeEach(() => {
    mockReq = {
      headers: {},
      session: undefined,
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

  describe('authenticate - JWT only', () => {
    it('should authenticate successfully with valid JWT', async () => {
      const mockPayload = {
        sub: 'user-123',
        tnt_id: 'tenant-456',
        app_id: 'app-789',
        idp_name: 'Wristband',
        exp: Math.floor(Date.now() / 1000) + 3600,
      };

      mockReq.headers = { authorization: 'Bearer valid-token' };
      (auth as any).authService.jwtValidator = mockJwtValidator;
      mockJwtValidator.extractBearerToken.mockReturnValue('valid-token');
      mockJwtValidator.validate.mockResolvedValue({ isValid: true, payload: mockPayload });

      const result = await authenticate();

      expect(mockJwtValidator.extractBearerToken).toHaveBeenCalledWith('Bearer valid-token');
      expect(mockJwtValidator.validate).toHaveBeenCalledWith('valid-token');
      expect((mockReq as any).auth).toBeUndefined();
      expect(result).toEqual({
        authenticated: true,
        usedStrategy: 'JWT',
        jwtPayload: mockPayload,
        jwt: 'valid-token',
      });
    });

    it('should return not_authenticated when Authorization header is missing', async () => {
      mockReq.headers = {};
      (auth as any).authService.jwtValidator = mockJwtValidator;
      mockJwtValidator.extractBearerToken.mockReturnValue(null!);

      const result = await authenticate();

      expect(mockJwtValidator.extractBearerToken).toHaveBeenCalledWith(undefined);
      expect(result).toEqual({ authenticated: false, reason: 'not_authenticated' });
    });

    it('should return not_authenticated when Authorization header is not a string', async () => {
      mockReq.headers = { authorization: ['Bearer token'] as any };
      (auth as any).authService.jwtValidator = mockJwtValidator;
      mockJwtValidator.extractBearerToken.mockReturnValue(null!);

      const result = await authenticate();

      expect(result).toEqual({ authenticated: false, reason: 'not_authenticated' });
    });

    it('should return not_authenticated when bearer token cannot be extracted', async () => {
      mockReq.headers = { authorization: 'InvalidFormat token' };
      (auth as any).authService.jwtValidator = mockJwtValidator;
      mockJwtValidator.extractBearerToken.mockReturnValue(null!);

      const result = await authenticate();

      expect(mockJwtValidator.extractBearerToken).toHaveBeenCalledWith('InvalidFormat token');
      expect(result).toEqual({ authenticated: false, reason: 'not_authenticated' });
    });

    it('should return not_authenticated when JWT validation fails', async () => {
      mockReq.headers = { authorization: 'Bearer invalid-token' };
      (auth as any).authService.jwtValidator = mockJwtValidator;
      mockJwtValidator.extractBearerToken.mockReturnValue('invalid-token');
      mockJwtValidator.validate.mockResolvedValue({ isValid: false, payload: null! });

      const result = await authenticate();

      expect(mockJwtValidator.validate).toHaveBeenCalledWith('invalid-token');
      expect(result).toEqual({ authenticated: false, reason: 'not_authenticated' });
    });

    it('should return unexpected_error when JWT validation throws unexpected error', async () => {
      mockReq.headers = { authorization: 'Bearer valid-token' };
      (auth as any).authService.jwtValidator = mockJwtValidator;
      mockJwtValidator.extractBearerToken.mockReturnValue('valid-token');
      mockJwtValidator.validate.mockRejectedValue(new Error('Network error'));

      const result = await authenticate();

      expect(result).toEqual({ authenticated: false, reason: 'unexpected_error' });
    });

    it('should return full JWT payload on success', async () => {
      const mockPayload = {
        sub: 'user-123',
        tnt_id: 'tenant-456',
        app_id: 'app-789',
        idp_name: 'Wristband',
        email: 'user@example.com',
        roles: ['admin', 'user'],
        custom_claim: 'custom_value',
        exp: Math.floor(Date.now() / 1000) + 3600,
        iat: Math.floor(Date.now() / 1000),
      };

      mockReq.headers = { authorization: 'Bearer valid-token' };
      (auth as any).authService.jwtValidator = mockJwtValidator;
      mockJwtValidator.extractBearerToken.mockReturnValue('valid-token');
      mockJwtValidator.validate.mockResolvedValue({ isValid: true, payload: mockPayload });

      const result = await authenticate();

      expect(result).toEqual({
        authenticated: true,
        usedStrategy: 'JWT',
        jwtPayload: mockPayload,
        jwt: 'valid-token',
      });
    });

    it('should handle JWT with custom jwksCacheMaxSize', async () => {
      const customConfig: AuthMiddlewareConfig = {
        authStrategies: ['JWT'],
        jwtConfig: {
          jwksCacheMaxSize: 50,
        },
      };

      const mockPayload = { sub: 'user-123', tnt_id: 'tenant-456' };
      mockReq.headers = { authorization: 'Bearer valid-token' };

      (auth as any).authService.jwtValidator = mockJwtValidator;
      mockJwtValidator.extractBearerToken.mockReturnValue('valid-token');
      mockJwtValidator.validate.mockResolvedValue({ isValid: true, payload: mockPayload });

      const result = await authenticate(customConfig);

      expect(result).toEqual({
        authenticated: true,
        usedStrategy: 'JWT',
        jwtPayload: mockPayload,
        jwt: 'valid-token',
      });
    });

    it('should handle JWT with custom jwksCacheTtl', async () => {
      const customConfig: AuthMiddlewareConfig = {
        authStrategies: ['JWT'],
        jwtConfig: {
          jwksCacheTtl: 60000,
        },
      };

      const mockPayload = { sub: 'user-123', tnt_id: 'tenant-456' };
      mockReq.headers = { authorization: 'Bearer valid-token' };

      (auth as any).authService.jwtValidator = mockJwtValidator;
      mockJwtValidator.extractBearerToken.mockReturnValue('valid-token');
      mockJwtValidator.validate.mockResolvedValue({ isValid: true, payload: mockPayload });

      const result = await authenticate(customConfig);

      expect(result).toEqual({
        authenticated: true,
        usedStrategy: 'JWT',
        jwtPayload: mockPayload,
        jwt: 'valid-token',
      });
    });

    it('should not mutate req.auth when JWT authentication fails', async () => {
      mockReq.headers = {};
      (auth as any).authService.jwtValidator = mockJwtValidator;
      mockJwtValidator.extractBearerToken.mockReturnValue(null!);

      const result = await authenticate();

      expect((mockReq as any).auth).toBeUndefined();
      expect(result).toEqual({ authenticated: false, reason: 'not_authenticated' });
    });
  });

  describe('JWT Authentication for Multiple Protected Routes', () => {
    it('should authenticate successfully for different API endpoints', async () => {
      const mockPayload = { sub: 'user-123', tnt_id: 'tenant-456' };
      mockReq.headers = { authorization: 'Bearer valid-token' };
      (auth as any).authService.jwtValidator = mockJwtValidator;
      mockJwtValidator.extractBearerToken.mockReturnValue('valid-token');
      mockJwtValidator.validate.mockResolvedValue({ isValid: true, payload: mockPayload });

      const firstResult = await authenticate();
      expect(firstResult).toEqual({
        authenticated: true,
        usedStrategy: 'JWT',
        jwtPayload: mockPayload,
        jwt: 'valid-token',
      });

      jest.clearAllMocks();
      mockJwtValidator.extractBearerToken.mockReturnValue('valid-token');
      mockJwtValidator.validate.mockResolvedValue({ isValid: true, payload: mockPayload });

      const secondResult = await authenticate();
      expect(secondResult).toEqual({
        authenticated: true,
        usedStrategy: 'JWT',
        jwtPayload: mockPayload,
        jwt: 'valid-token',
      });
    });

    it('should handle concurrent requests with same JWT', async () => {
      const mockPayload = { sub: 'user-123', tnt_id: 'tenant-456' };
      const mockReq2 = { ...mockReq };

      mockReq.headers = { authorization: 'Bearer token1' };
      (mockReq2 as any).headers = { authorization: 'Bearer token1' };

      (auth as any).authService.jwtValidator = mockJwtValidator;
      mockJwtValidator.extractBearerToken.mockReturnValue('token1');
      mockJwtValidator.validate.mockResolvedValue({ isValid: true, payload: mockPayload });

      const [result1, result2] = await Promise.all([
        authenticate(jwtConfig, mockReq),
        authenticate(jwtConfig, mockReq2),
      ]);

      expect(result1).toEqual({
        authenticated: true,
        usedStrategy: 'JWT',
        jwtPayload: mockPayload,
        jwt: 'token1',
      });
      expect(result2).toEqual({
        authenticated: true,
        usedStrategy: 'JWT',
        jwtPayload: mockPayload,
        jwt: 'token1',
      });
    });
  });

  describe('JWT with different Authorization header formats', () => {
    it('should handle lowercase "bearer" prefix', async () => {
      const mockPayload = { sub: 'user-123' };
      mockReq.headers = { authorization: 'bearer lowercase-token' };
      (auth as any).authService.jwtValidator = mockJwtValidator;
      mockJwtValidator.extractBearerToken.mockReturnValue('lowercase-token');
      mockJwtValidator.validate.mockResolvedValue({ isValid: true, payload: mockPayload });

      const result = await authenticate({ authStrategies: ['JWT'] });

      expect(mockJwtValidator.extractBearerToken).toHaveBeenCalledWith('bearer lowercase-token');
      expect(result).toEqual({
        authenticated: true,
        usedStrategy: 'JWT',
        jwtPayload: mockPayload,
        jwt: 'lowercase-token',
      });
    });

    it('should handle Authorization header with extra whitespace', async () => {
      const mockPayload = { sub: 'user-123' };
      mockReq.headers = { authorization: '  Bearer   token-with-spaces  ' };
      (auth as any).authService.jwtValidator = mockJwtValidator;
      mockJwtValidator.extractBearerToken.mockReturnValue('token-with-spaces');
      mockJwtValidator.validate.mockResolvedValue({
        isValid: true,
        payload: mockPayload,
      });

      const result = await authenticate({ authStrategies: ['JWT'] });

      expect(result).toEqual({
        authenticated: true,
        usedStrategy: 'JWT',
        jwtPayload: mockPayload,
        jwt: 'token-with-spaces',
      });
    });
  });

  describe('getJwtValidator - lazy initialization', () => {
    it('should create JWT validator on first call', () => {
      const validatorConfig = {
        jwksCacheMaxSize: 30,
        jwksCacheTtl: 90000,
      };

      expect((auth as any).authService.jwtValidator).toBeUndefined();

      const validator = (auth as any).authService.getJwtValidator(validatorConfig);

      expect(validator).toBeDefined();
      expect((auth as any).authService.jwtValidator).toBe(validator);
      expect(createWristbandJwtValidator).toHaveBeenCalledWith({
        wristbandApplicationVanityDomain: 'auth.example.com',
        jwksCacheMaxSize: 30,
        jwksCacheTtl: 90000,
      });
    });

    it('should reuse existing JWT validator on subsequent calls', () => {
      const validatorConfig = {
        jwksCacheMaxSize: 30,
      };

      const firstValidator = (auth as any).authService.getJwtValidator(validatorConfig);
      const secondValidator = (auth as any).authService.getJwtValidator(validatorConfig);

      expect(firstValidator).toBe(secondValidator);
      expect(createWristbandJwtValidator).toHaveBeenCalledTimes(1);
    });

    it('should create validator with default config when no jwtConfig provided', () => {
      const validatorConfig = {};

      const validator = (auth as any).authService.getJwtValidator(validatorConfig);

      expect(validator).toBeDefined();
      expect(createWristbandJwtValidator).toHaveBeenCalledWith({
        wristbandApplicationVanityDomain: 'auth.example.com',
        jwksCacheMaxSize: undefined,
        jwksCacheTtl: undefined,
      });
    });

    it('should create validator with wristbandApplicationVanityDomain from config', () => {
      const validatorConfig = {
        jwksCacheMaxSize: 20,
      };

      (auth as any).authService.getJwtValidator(validatorConfig);

      expect(createWristbandJwtValidator).toHaveBeenCalledWith({
        wristbandApplicationVanityDomain: 'auth.example.com',
        jwksCacheMaxSize: 20,
        jwksCacheTtl: undefined,
      });
      expect((auth as any).authService.jwtValidator).toBeDefined();
    });
  });
});
