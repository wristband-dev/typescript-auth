// Runtime smoke test for the built bundle. Runs unchanged on Node.js, Deno, and Bun:
//   node tests/runtime/smoke.js | deno run tests/runtime/smoke.js | bun tests/runtime/smoke.js
// It exercises login() and logout() through the Web Standard signature with a stubbed fetch.
import { createWristbandAuth, WristbandError } from '../../dist/index.js';

globalThis.fetch = () => Promise.resolve(new Response(JSON.stringify({ valid: true }), { status: 200 }));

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

const login = await auth.login(new Request('https://acme.app.example.com/auth/login'));
assert(login.status === 302, 'login status');
assert(
  login.headers.get('location').startsWith('https://acme-auth.example.com/api/v1/oauth2/authorize?'),
  'login location'
);
assert(login.headers.get('set-cookie').startsWith('login#'), 'login state cookie');

const logout = await auth.logout(new Request('https://acme.app.example.com/auth/logout'));
assert(logout.headers.get('location').startsWith('https://acme-auth.example.com/api/v1/logout?'), 'logout location');

assert(typeof WristbandError === 'function', 'WristbandError export');
console.log('✅ Smoke test passed');
