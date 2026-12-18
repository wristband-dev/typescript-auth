// Runtime smoke test for the built bundle. Runs unchanged on Node.js, Deno, and Bun:
//   node tests/runtime/smoke.js | deno run tests/runtime/smoke.js | bun tests/runtime/smoke.js
// It runs login → callback → logout through the Web Standard signature with a stubbed fetch, which also exercises
// login state encryption with the runtime's Web Crypto implementation.
import { createWristbandAuth, WristbandError } from '../../dist/index.js';

const WRISTBAND_RESPONSES = {
  '/oauth2/token': { access_token: 'at', expires_in: 1800, id_token: 'it', refresh_token: 'rt', token_type: 'bearer' },
  '/oauth2/userinfo': { sub: 'user-1', tnt_id: 'tenant-1', app_id: 'app-1', idp_name: 'Wristband' },
};

globalThis.fetch = (input) => {
  const path = Object.keys(WRISTBAND_RESPONSES).find((suffix) => String(input).endsWith(suffix));
  return Promise.resolve(new Response(JSON.stringify(path ? WRISTBAND_RESPONSES[path] : {}), { status: 200 }));
};

const auth = createWristbandAuth({
  autoConfigureEnabled: false,
  clientId: 'client-id',
  clientSecret: 'client-secret-that-is-at-least-32-chars',
  loginUrl: 'https://{tenant_name}.app.example.com/auth/login',
  redirectUri: 'https://{tenant_name}.app.example.com/auth/callback',
  wristbandApplicationVanityDomain: 'auth.example.com',
});

function assert(condition, message) {
  if (!condition) {
    throw new Error(`Smoke test failed: ${message}`);
  }
}

const login = await auth.login(new Request('https://acme.app.example.com/auth/login?return_url=%2Fhome'));
const authorizeUrl = new URL(login.headers.get('location'));
assert(login.status === 302, 'login status');
assert(authorizeUrl.host === 'acme-auth.example.com', 'login location');

const loginStateCookie = login.headers.get('set-cookie').split(';')[0];
assert(loginStateCookie.startsWith('login#'), 'login state cookie');

const callbackUrl = `https://acme.app.example.com/auth/callback?state=${authorizeUrl.searchParams.get('state')}&code=c`;
const callback = await auth.callback(new Request(callbackUrl, { headers: { cookie: loginStateCookie } }), (_, data) => {
  return data.returnUrl ?? '/';
});
assert(callback.type === 'completed', `callback type (${callback.type}: ${callback.reason})`);
assert(callback.callbackData.userinfo.userId === 'user-1', 'callback userinfo');
assert(callback.response.headers.get('location') === 'https://acme.app.example.com/home', 'callback redirect');

const logout = await auth.logout(new Request('https://acme.app.example.com/auth/logout'));
assert(logout.headers.get('location').startsWith('https://acme-auth.example.com/api/v1/logout?'), 'logout location');

assert(typeof WristbandError === 'function', 'WristbandError export');
console.log('✅ Smoke test passed');
