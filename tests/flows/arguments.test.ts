import type { IncomingMessage, ServerResponse } from 'node:http';

import { describe, expect, expectTypeOf, it } from 'vitest';

import type { NodeCallbackResult, NodeRequest, WebCallbackResult, WristbandAuth } from '../../src';
import { createWristbandAuth } from '../../src';
import { queryParamConfig } from '../helpers/config';
import { mockWristband } from '../helpers/mock-wristband';
import { createNodeRequest, createWebRequest, MockNodeResponse } from '../helpers/platform';

describe('request type detection', () => {
  it.each([null, undefined, 'https://app.example.com', {}, { headers: null }, { url: 'x' }])(
    'rejects unsupported request %o',
    async (request) => {
      const auth = createWristbandAuth(queryParamConfig());
      // @ts-expect-error - testing runtime validation for JavaScript callers
      await expect(auth.login(request)).rejects.toThrow(
        new TypeError('Unsupported request type. Expected a Web Standard Request or a Node.js IncomingMessage.')
      );
    }
  );

  it.each(['login', 'callback', 'logout'] as const)('requires a response for Node requests in %s()', async (method) => {
    mockWristband();
    const auth = createWristbandAuth(queryParamConfig());
    const request = createNodeRequest({ url: 'https://app.example.com/auth?tenant_name=acme&state=a' });
    // @ts-expect-error - testing runtime validation for JavaScript callers
    await expect(auth[method](request)).rejects.toThrow(
      new TypeError(`${method}() requires a Node.js response object when called with a Node.js request`)
    );
  });

  it('treats a request with headers.get and a socket (e.g. node-mocks-http) as Node', async () => {
    mockWristband();
    const auth = createWristbandAuth(queryParamConfig());
    const nodeRequest = createNodeRequest({ url: 'https://app.example.com/auth/login?tenant_name=acme' });
    const request = { ...nodeRequest, headers: Object.assign({ get: () => undefined }, nodeRequest.headers) };
    await expect(auth.login(request as unknown as NodeRequest, new MockNodeResponse())).resolves.toMatch(
      /^https:\/\/acme-/
    );
  });
});

describe('overload types', () => {
  // Never called: these only need to compile.
  function typeChecks(auth: WristbandAuth, request: Request, req: ReturnType<typeof createNodeRequest>) {
    const res = new MockNodeResponse();

    expectTypeOf(auth.login(req, res)).toEqualTypeOf<Promise<string>>();
    expectTypeOf(auth.login(request)).toEqualTypeOf<Promise<Response>>();
    expectTypeOf(auth.logout(req, res, { tenantName: 'a' })).toEqualTypeOf<Promise<string>>();
    expectTypeOf(auth.logout(request, { tenantName: 'a' })).toEqualTypeOf<Promise<Response>>();
    expectTypeOf(auth.callback(req, res)).toEqualTypeOf<Promise<NodeCallbackResult>>();
    expectTypeOf(
      auth.callback(request, (r, data) => {
        expectTypeOf(r).toEqualTypeOf<Request>();
        return data.returnUrl ?? '/';
      })
    ).toEqualTypeOf<Promise<WebCallbackResult>>();

    // Subclasses of Request (e.g. NextRequest) flow through to the resolver.
    class AppRequest extends Request {
      readonly appField = 1;
    }
    void auth.callback(new AppRequest('https://a'), (r) => {
      expectTypeOf(r).toEqualTypeOf<AppRequest>();
      return '/';
    });

    // Real Node.js types satisfy the structural Node types.
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- type-only stand-in
    const incoming = {} as IncomingMessage;
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- type-only stand-in
    const server = {} as ServerResponse;
    expectTypeOf(auth.login(incoming, server)).toEqualTypeOf<Promise<string>>();

    // @ts-expect-error - a Web Request does not take a response
    void auth.login(request, res);
    // @ts-expect-error - a Node request requires a response
    void auth.login(req);
    // @ts-expect-error - the Web callback requires a resolver
    void auth.callback(request);
  }

  it('compiles', () => {
    expect(typeChecks).toBeTypeOf('function');
  });
});

describe('Web responses', () => {
  it('returns a mutable 302 Response from login() and logout()', async () => {
    mockWristband();
    const auth = createWristbandAuth(queryParamConfig());
    const response = await auth.login(createWebRequest({ url: 'https://app.example.com/auth/login?tenant_name=a' }));
    expect(response.status).toBe(302);
    expect(() => {
      response.headers.append('Set-Cookie', 'x=1');
    }).not.toThrow();
    expect((await auth.logout(createWebRequest({ url: 'https://app.example.com/auth/logout' }))).status).toBe(302);
  });
});
