import { PlatformDetector, WebStandardAdapter } from '../../src/adapters';

describe('WebStandardAdapter and PlatformDetector', () => {
  describe('PlatformDetector.isWebRequest', () => {
    test('classifies as Web when headers.get is a function, url is a string, and there is no socket', () => {
      const req = {
        method: 'GET',
        url: 'https://app.example.com/login',
        headers: {
          get(name: string): string | null {
            return name === 'host' ? 'app.example.com' : null;
          },
        },
      };

      expect(PlatformDetector.isWebRequest(req)).toBe(true);
      expect(PlatformDetector.isNodeRequest(req)).toBe(false);
    });

    test('classifies a native Request as Web', () => {
      const req = new Request('https://tenant.example.com/callback?code=abc', {
        method: 'GET',
        headers: { host: 'tenant.example.com' },
      });

      expect(PlatformDetector.isWebRequest(req)).toBe(true);
      expect(PlatformDetector.isNodeRequest(req)).toBe(false);
    });

    test('does not classify as Web when socket is present even if headers.get exists', () => {
      const req = {
        method: 'GET',
        url: 'https://app.example.com/login',
        headers: {
          get(): null {
            return null;
          },
        },
        socket: {},
      };

      expect(PlatformDetector.isWebRequest(req)).toBe(false);
      expect(PlatformDetector.isNodeRequest(req)).toBe(true);
    });
  });

  describe('WebStandardAdapter', () => {
    test('reads query params from the request URL', () => {
      const req = new Request('https://app.example.com/callback?code=abc&state=xyz', {
        method: 'GET',
        headers: { host: 'app.example.com' },
      });
      const adapter = new WebStandardAdapter(req);

      expect(adapter.getQueryParam('code')).toBe('abc');
      expect(adapter.getQueryParam('state')).toBe('xyz');
      expect(adapter.getHost()).toBe('app.example.com');
    });

    test('parses cookies from the Cookie header', () => {
      const req = new Request('https://app.example.com/', {
        headers: { cookie: 'sessionId=abc123; token=xyz' },
      });
      const adapter = new WebStandardAdapter(req);

      expect(adapter.getCookies()).toEqual({ sessionId: 'abc123', token: 'xyz' });
    });

    test('sets cookie Max-Age in seconds, not milliseconds', () => {
      const req = new Request('https://app.example.com/');
      const appended: string[] = [];
      const res = {
        headers: {
          set(): undefined {
            return undefined;
          },
          append(_name: string, value: string): void {
            appended.push(value);
          },
        },
      };

      const adapter = new WebStandardAdapter(req, res);
      adapter.setCookie('sessionId', 'abc123', { maxAge: 3600, dangerouslyDisableSecureCookies: false });

      expect(appended).toHaveLength(1);
      expect(appended[0]).toContain('Max-Age=3600');
      expect(appended[0]).not.toContain('Max-Age=3600000');
    });
  });
});
