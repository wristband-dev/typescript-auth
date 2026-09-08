import httpMocks from 'node-mocks-http';
import { NodeAdapter, PlatformDetector } from '../../src/adapters';

describe('NodeAdapter and PlatformDetector', () => {
  describe('PlatformDetector.isNodeRequest', () => {
    test('classifies node-mocks-http requests as Node', () => {
      const req = httpMocks.createRequest({
        method: 'GET',
        url: '/',
        headers: { host: 'app.example.com' },
      });

      expect(PlatformDetector.isNodeRequest(req)).toBe(true);
      expect(PlatformDetector.isWebRequest(req)).toBe(false);
    });

    test('classifies { headers, method, url } as Node when headers.get is not a function', () => {
      const req = { headers: {}, method: 'GET', url: '/' };

      expect(PlatformDetector.isNodeRequest(req)).toBe(true);
      expect(PlatformDetector.isWebRequest(req)).toBe(false);
    });

    test('classifies as Node when headers.get exists if socket is present', () => {
      const req = {
        method: 'GET',
        url: '/',
        headers: {
          host: 'app.example.com',
          get(name: string): string | undefined {
            return name === 'host' ? 'app.example.com' : undefined;
          },
        },
        socket: {},
      };

      expect(PlatformDetector.isNodeRequest(req)).toBe(true);
      expect(PlatformDetector.isWebRequest(req)).toBe(false);
    });

    test('classifies node-mocks-http as Node even when headers.get is added', () => {
      const req = httpMocks.createRequest({
        method: 'GET',
        url: '/login',
        headers: { host: 'tenant.example.com' },
      });
      (req.headers as any).get = (name: string): string | undefined => {
        return (req.headers as Record<string, string | undefined>)[name.toLowerCase()];
      };

      expect(PlatformDetector.isNodeRequest(req)).toBe(true);
      expect(PlatformDetector.isWebRequest(req)).toBe(false);
    });

    test('is Node when method, url, and headers are present and headers.get is not a function', () => {
      const req = {
        method: 'POST',
        url: '/callback',
        headers: { cookie: 'a=b' },
      };

      expect(PlatformDetector.isNodeRequest(req)).toBe(true);
    });
  });

  describe('NodeAdapter', () => {
    test('reads req.query when present instead of parsing url', () => {
      const req = {
        method: 'GET',
        url: '/callback?code=from-url&state=url-state',
        headers: {},
        query: { code: 'from-query', state: 'query-state' },
      };

      const adapter = new NodeAdapter(req);

      expect(adapter.getQueryParam('code')).toBe('from-query');
      expect(adapter.getQueryParam('state')).toBe('query-state');
    });

    test('parses query params from url when req.query is absent', () => {
      const req = {
        method: 'GET',
        url: '/callback?code=from-url&state=url-state',
        headers: {},
      };

      const adapter = new NodeAdapter(req);

      expect(adapter.getQueryParam('code')).toBe('from-url');
      expect(adapter.getQueryParam('state')).toBe('url-state');
    });

    test('sets cookie Max-Age in seconds, not milliseconds', () => {
      const req = httpMocks.createRequest({ method: 'GET', url: '/' });
      const res = httpMocks.createResponse();
      const adapter = new NodeAdapter(req, res);

      adapter.setCookie('sessionId', 'abc123', { maxAge: 3600, dangerouslyDisableSecureCookies: false });

      const setCookieHeader = res.getHeader('Set-Cookie') as string;
      expect(setCookieHeader).toContain('Max-Age=3600');
      expect(setCookieHeader).not.toContain('Max-Age=3600000');
    });
  });
});
