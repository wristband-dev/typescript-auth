<div align="center">
  <a href="https://wristband.dev">
    <picture>
      <img src="https://assets.wristband.dev/images/email_branding_logo_v1.png" alt="Wristband" width="297" height="64">
    </picture>
  </a>
  <p align="center">
    Enterprise-ready auth that is secure by default, truly multi-tenant, and ungated for small businesses.
  </p>
  <p align="center">
    <b>
      <a href="https://wristband.dev">Website</a> •
      <a href="https://docs.wristband.dev/">Documentation</a>
    </b>
  </p>
</div>

<br/>

---

<br/>

# Wristband Multi-Tenant Authentication SDK for TypeScript

[![npm package](https://img.shields.io/badge/npm%20i-typescript--auth-brightgreen)](https://www.npmjs.com/package/@wristband/typescript-auth)
[![License](https://img.shields.io/github/license/wristband-dev/typescript-auth)](https://github.com/wristband-dev/typescript-auth/blob/main/LICENSE)

Framework-agnostic authentication for multi-tenant TypeScript applications using OAuth 2.1 and OpenID Connect. It implements the Authorization Code flow with PKCE, token refresh, and logout for any server that hands you either Node.js request/response objects or Web Standard `Request`/`Response` objects: Express, Fastify, Koa, NestJS, Next.js, Hono, SvelteKit, Astro, React Router, Nuxt, Cloudflare Workers, Deno, Bun, and more.

- **Zero runtime dependencies.** Uses only Web APIs (`fetch`, Web Crypto).
- **One method, two platforms.** Each method has a Node signature and a Web signature, checked by TypeScript.
- **ESM and CommonJS**, with type declarations for both.

> **💡 Using Express or Next.js?**
>
> [@wristband/express-auth](https://github.com/wristband-dev/express-auth) and [@wristband/nextjs-auth](https://github.com/wristband-dev/nextjs-auth) add framework-specific session and route protection helpers. This package is the framework-agnostic core.

<br>

## Table of Contents

- [Requirements](#requirements)
- [Installation](#installation)
- [Usage](#usage)
  - [1) Initialize the SDK](#1-initialize-the-sdk)
  - [2) Add Auth Endpoints](#2-add-auth-endpoints)
  - [3) Keep Access Tokens Fresh](#3-keep-access-tokens-fresh)
- [Node.js vs. Web Signatures](#nodejs-vs-web-signatures)
- [Framework Examples](#framework-examples)
- [Auth Configuration Options](#auth-configuration-options)
- [Auth API](#auth-api)
  - [login()](#login)
  - [callback()](#callback)
  - [logout()](#logout)
  - [refreshTokenIfExpired()](#refreshtokenifexpired)
  - [getLoginUrl()](#getloginurl)
- [Return URL Validation](#return-url-validation)
- [Login State Cookies](#login-state-cookies)
- [Errors](#errors)
- [Development](#development)
- [Questions](#questions)

<br>

## Requirements

- Node.js >= 22.0.0 (npm >= 10.5.1), or a Web Standard runtime with `fetch` and `crypto.subtle` (Deno, Bun, Cloudflare Workers, Vercel Edge).
- A Wristband application and a **Backend Server** OAuth2 client. See the [Backend Server Integration Pattern](https://docs.wristband.dev/docs/backend-server-integration).

<br>

## Installation

```sh
npm install @wristband/typescript-auth
```

<br>

## Usage

### 1) Initialize the SDK

Create one instance and reuse it across requests.

```typescript
// src/wristband.ts
import { createWristbandAuth } from '@wristband/typescript-auth';

export const wristbandAuth = createWristbandAuth({
  clientId: process.env.WRISTBAND_CLIENT_ID!,
  clientSecret: process.env.WRISTBAND_CLIENT_SECRET!,
  wristbandApplicationVanityDomain: 'auth.yourapp.io',
});
```

With auto-configuration (the default), `loginUrl`, `redirectUri`, and the other application settings are fetched from Wristband the first time an auth method is called, then cached. Values you pass explicitly always take precedence. See [Auth Configuration Options](#auth-configuration-options).

To fetch the configuration at startup instead, so a misconfiguration fails fast, use `discoverWristbandAuth()`. It takes the same options and requires auto-configuration (otherwise it throws a `WristbandError` with code `auto_configure_disabled`):

```typescript
export const wristbandAuth = await discoverWristbandAuth({
  clientId: process.env.WRISTBAND_CLIENT_ID!,
  clientSecret: process.env.WRISTBAND_CLIENT_SECRET!,
  wristbandApplicationVanityDomain: 'auth.yourapp.io',
});
```

> **⚠️ Cloudflare Workers and other edge runtimes:** `discoverWristbandAuth()` makes a network request, and Cloudflare Workers don't allow network requests at module scope (the Worker fails to start with "Disallowed operation called within global scope"). Use `createWristbandAuth()` at module scope there; it fetches the configuration on the first request. Local dev servers such as `vite dev` may not enforce this rule, so test with `wrangler dev` too.

> **⚠️ Secure cookies on localhost:** login state cookies are `Secure` by default. Most browsers send them to `http://localhost`, but Safari does not. Set `dangerouslyDisableSecureCookies: true` only for local development.

### 2) Add Auth Endpoints

Your application needs three endpoints. The examples use Express (Node signature) and a Web Standard handler (Web signature); see [Framework Examples](#framework-examples) for others.

**Login Endpoint**

```typescript
// Node (Express)
app.get('/auth/login', async (req, res) => {
  res.redirect(await wristbandAuth.login(req, res));
});

// Web (Next.js App Router, SvelteKit, Hono, Workers, ...)
export const GET = (request: Request) => wristbandAuth.login(request);
```

**Callback Endpoint**

```typescript
// Node (Express)
app.get('/auth/callback', async (req, res) => {
  const result = await wristbandAuth.callback(req, res);
  if (result.type === 'redirect_required') {
    return res.redirect(result.redirectUrl);
  }

  // Create your application session from result.callbackData (tokens, userinfo, tenant).
  req.session.user = result.callbackData.userinfo;
  res.redirect(result.callbackData.returnUrl ?? '/');
});

// Web
export async function GET(request: Request) {
  const result = await wristbandAuth.callback(request, (req, callbackData) => {
    return callbackData.returnUrl ?? '/';
  });
  if (result.type === 'redirect_required') {
    return result.response;
  }

  // Create your session, then add its cookie to the ready-made redirect response.
  const sessionCookie = await createSessionCookie(result.callbackData);
  result.response.headers.append('Set-Cookie', sessionCookie);
  return result.response;
}
```

**Logout Endpoint**

```typescript
// Node (Express)
app.get('/auth/logout', async (req, res) => {
  const { refreshToken, tenantName } = req.session;
  req.session.destroy();
  res.redirect(await wristbandAuth.logout(req, res, { refreshToken, tenantName }));
});

// Web
export async function GET(request: Request) {
  const session = await getSession(request);
  const response = await wristbandAuth.logout(request, {
    refreshToken: session.refreshToken,
    tenantName: session.tenantName,
  });
  response.headers.append('Set-Cookie', clearSessionCookie());
  return response;
}
```

### 3) Keep Access Tokens Fresh

Call `refreshTokenIfExpired()` wherever you read the session (for example, in your auth middleware) before calling Wristband or your own APIs with the access token.

```typescript
const tokenData = await wristbandAuth.refreshTokenIfExpired(session.refreshToken, session.expiresAt);
if (tokenData) {
  session.accessToken = tokenData.accessToken;
  session.refreshToken = tokenData.refreshToken;
  session.expiresAt = tokenData.expiresAt;
}
```

<br>

## Node.js vs. Web Signatures

Each request-handling method has two signatures, declared as TypeScript overloads:

| | Node.js | Web Standard |
|---|---|---|
| Arguments | `(req, res, config?)` | `(request, config?)` |
| Request | `http.IncomingMessage` or anything with `headers` and `url` (Express, Fastify `request.raw`, Koa `ctx.req`, Next.js Pages Router) | `Request` (or a subclass such as `NextRequest`) |
| Cookies and headers | Written to `res` (existing `Set-Cookie` values are kept) | Included in the returned `Response` |
| `login()` / `logout()` return | The URL to redirect to | A 302 `Response` |
| `callback()` | `(req, res)` → `NodeCallbackResult` | `(request, resolveRedirectUrl)` → `WebCallbackResult` |

The editor shows the matching signature once the first argument is filled in, and mismatches fail at compile time:

```typescript
wristbandAuth.login(request, res); // error: a Web Request does not take a response
wristbandAuth.login(req);          // error: a Node request requires a response
```

The SDK also detects the platform at runtime, so JavaScript callers get a `TypeError` instead of undefined behavior.

Every response the SDK writes or returns includes `Cache-Control: no-store` and `Pragma: no-cache`.

<br>

## Framework Examples

```typescript
// Fastify: pass the raw Node objects
fastify.get('/auth/login', async (request, reply) => reply.redirect(await wristbandAuth.login(request.raw, reply.raw)));

// Koa
router.get('/auth/login', async (ctx) => ctx.redirect(await wristbandAuth.login(ctx.req, ctx.res)));

// Next.js Pages Router (pages/api/auth/login.ts)
export default async function handler(req, res) {
  res.redirect(302, await wristbandAuth.login(req, res));
}

// Hono: pass the underlying Request
app.get('/auth/login', (c) => wristbandAuth.login(c.req.raw));

// SvelteKit (src/routes/auth/login/+server.ts) and Astro (src/pages/auth/login.ts)
export const GET = ({ request }) => wristbandAuth.login(request);

// React Router framework mode
export const loader = ({ request }) => wristbandAuth.login(request);

// Cloudflare Workers, Deno.serve, Bun.serve
export default {
  fetch(request: Request) {
    const { pathname } = new URL(request.url);
    if (pathname === '/auth/login') return wristbandAuth.login(request);
    return new Response('Not Found', { status: 404 });
  },
};
```

hapi and AdonisJS overwrite headers written to the raw Node response. Call the Node signature, then copy the headers from the raw response onto the framework's response.

<br>

## Auth Configuration Options

| Option | Type | Required | Auto-configurable | Description |
|---|---|---|---|---|
| clientId | string | Yes | No | The client ID of your Wristband OAuth2 client. |
| clientSecret | string | Yes | No | The client secret of your Wristband OAuth2 client. |
| wristbandApplicationVanityDomain | string | Yes | No | The vanity domain of your Wristband application. |
| applicationAuthorizationRequestsEnabled | boolean | No | Yes | When no tenant can be resolved during login, redirect to the Authorize Endpoint on the application vanity domain (Wristband handles tenant discovery). Defaults to `true`. When `false`, redirect to the application-level login page instead. |
| autoConfigureEnabled | boolean | No | No | Fetch unset values from the Wristband SDK Auto-Configuration Endpoint. Defaults to `true`. When `false`, `loginUrl` and `redirectUri` are required. |
| customApplicationLoginPageUrl | string | No | Yes | Your self-hosted application login (tenant discovery) page. An absolute URL, or a path on your app such as `/discover`. |
| dangerouslyDisableSecureCookies | boolean | No | No | Omit the `Secure` cookie attribute. Local development only. Defaults to `false`. |
| isApplicationCustomDomainActive | boolean | No | Yes | Whether your application uses an application-level custom domain (changes the tenant domain separator from `-` to `.`). Defaults to `false`. |
| loginStateSecret | string | No | No | A secret of at least 32 characters used to encrypt login state cookies. Defaults to `clientSecret`, so it is required when your client secret is shorter than 32 characters. |
| loginUrl | string | Only if auto-configure is off | Yes | Your Login Endpoint URL: absolute, or a path such as `/auth/login` (the SDK only redirects browsers to it). To use tenant subdomains, include `{tenant_name}` exactly once as the leftmost hostname label, e.g. `https://{tenant_name}.yourapp.io/auth/login`. The root domain (`yourapp.io`) and the non-tenant login URL (`https://yourapp.io/auth/login`) are derived from it. |
| redirectUri | string | Only if auto-configure is off | Yes | Your Callback Endpoint URL (absolute). Must contain `{tenant_name}` if and only if `loginUrl` does. |
| scopes | string[] | No | No | Defaults to `['openid', 'offline_access', 'email']`. |
| tokenExpirationBuffer | number | No | No | Seconds subtracted from the access token lifetime so tokens refresh early. Defaults to `60`. |
| trustProxyHeaders | boolean | No | No | Read the request host from the first `X-Forwarded-Host` value. Defaults to `false`. Only enable behind a reverse proxy that sets or overwrites that header. |

<br>

## Auth API

### login()

```typescript
login(req: NodeRequest, res: NodeResponse, config?: LoginConfig): Promise<string>;
login(request: Request, config?: LoginConfig): Promise<Response>;
```

Builds the redirect to Wristband and stores the login state (PKCE verifier, state, return URL, custom state) in an encrypted cookie.

| LoginConfig | Type | Description |
|---|---|---|
| customState | `Record<string, unknown>` | JSON-serializable data returned in `callbackData.customState`. |
| defaultTenantCustomDomain | string | Used when no `tenant_custom_domain` query parameter is present. |
| defaultTenantName | string | Used when no tenant subdomain or `tenant_name` query parameter is present. |
| returnUrl | string | Where to send the user after login. Takes precedence over the `return_url` query parameter. Validated in `callback()`. |

Supported query parameters: `tenant_name`, `tenant_custom_domain`, `return_url`, `login_hint`, `idp_hint`. Duplicates throw a `TypeError`.

Tenant names must be a valid DNS label (letters, digits, and inner hyphens) and tenant custom domains a valid hostname. Other values are ignored, as if they were not provided, so a crafted link like `?tenant_name=evil.com%23` can't redirect users away from Wristband. The same rule applies to `LoginConfig` and `LogoutConfig` values.

**Which domain is used for the Authorize URL** (first match wins):

1. `tenant_custom_domain` query parameter, if Wristband confirms it is a verified custom domain of your application
2. Tenant subdomain (when `loginUrl` has `{tenant_name}`), otherwise the `tenant_name` query parameter
3. `defaultTenantCustomDomain`
4. `defaultTenantName`
5. No tenant: the application-level Authorize Endpoint (default), or the application-level login page when `applicationAuthorizationRequestsEnabled` is `false`. In the login page case no cookie is set, and the return URL is passed as `state` (if 512 characters or fewer).

### callback()

```typescript
callback(req: NodeRequest, res: NodeResponse): Promise<NodeCallbackResult>;
callback<R extends Request>(request: R, resolveRedirectUrl: (request: R, data: CallbackData) => string | Promise<string>): Promise<WebCallbackResult>;
```

Validates the login state, exchanges the authorization code for tokens, and fetches userinfo. The login state cookie is cleared on every outcome. On Node this includes errors: the cookie deletion and no-cache headers are written to `res` before the error is thrown.

- **Node:** `{ type: 'completed', callbackData }` or `{ type: 'redirect_required', reason, redirectUrl }`. Redirect to `redirectUrl` (your Login Endpoint) when required.
- **Web:** both outcomes include a ready-made 302 `response`. On `completed`, it redirects to the URL returned by `resolveRedirectUrl` (an absolute URL or a path resolved against the request origin). `resolveRedirectUrl` is not called when a redirect is required.

| CallbackFailureReason | Meaning |
|---|---|
| `missing_login_state` | No login state cookie (expired, or a bookmarked callback URL). |
| `invalid_login_state` | The cookie could not be decrypted (tampered, expired, different secret) or its state did not match. |
| `login_required` | Wristband returned `login_required`. |
| `invalid_grant` | The authorization code was invalid, expired, or already used. |

| CallbackData | Type | Description |
|---|---|---|
| accessToken, idToken | string | Tokens from Wristband. |
| refreshToken | string \| undefined | Present when the `offline_access` scope was requested. |
| expiresAt | number | Access token expiry in ms since the epoch, minus `tokenExpirationBuffer`. |
| expiresIn | number | Seconds until `expiresAt`. |
| tenantName | string | The user's tenant name, for building login and logout URLs. See the note below. |
| tenantCustomDomain | string \| undefined | The verified tenant custom domain, if one was used. |
| returnUrl | string \| undefined | The validated return URL: a path such as `/settings`, or an absolute URL. See [Return URL Validation](#return-url-validation). |
| customState | object \| undefined | From `login()`. |
| userinfo | UserInfo | Claims from the Wristband UserInfo Endpoint (`userId`, `tenantId`, `applicationId`, `identityProviderName`, plus scope-dependent profile, email, phone, roles, and custom claims). |

> **⚠️ Authorize with `userinfo.tenantId`, not `tenantName`.** `tenantName` and `tenantCustomDomain` come from the callback request, which passes through the user's browser. Use them for routing only.

Wristband errors other than `login_required` throw a `WristbandError` with the OAuth error code.

### logout()

```typescript
logout(req: NodeRequest, res: NodeResponse, config?: LogoutConfig): Promise<string>;
logout(request: Request, config?: LogoutConfig): Promise<Response>;
```

Revokes the refresh token (failures don't block logout) and redirects to the Wristband Logout Endpoint. Destroy your own session before redirecting.

| LogoutConfig | Type | Description |
|---|---|---|
| refreshToken | string | Revoked before redirecting. |
| tenantName | string | The user's tenant (recommended: store it in your session at callback). |
| tenantCustomDomain | string | The user's tenant custom domain, if any. |
| redirectUrl | string | Where Wristband sends the user after logout. |
| state | string | Appended as `state` to the redirect URL. Max 512 characters. |

**Which domain is used** (first match wins): `tenantCustomDomain` config → `tenantName` config → verified `tenant_custom_domain` query parameter → tenant subdomain or `tenant_name` query parameter. When no tenant can be resolved, the user is sent to `redirectUrl` if set, otherwise to your Login Endpoint (application-level authorization requests enabled) or the application-level login page.

### refreshTokenIfExpired()

```typescript
refreshTokenIfExpired(refreshToken: string, expiresAt: number): Promise<TokenData | null>;
```

Returns `null` while the access token is still valid. Otherwise returns new `TokenData` (`accessToken`, `idToken`, `refreshToken`, `expiresAt`, `expiresIn`). Throws a `WristbandError` with code `invalid_refresh_token` when Wristband rejects the refresh token (the user must log in again), or `unexpected_error` after transient failures are retried.

### getLoginUrl()

```typescript
getLoginUrl(): Promise<string>;
```

Returns your Login Endpoint URL from `loginUrl` or, with auto-configuration, from Wristband. It may contain the `{tenant_name}` placeholder, or be a path such as `/auth/login`. Useful in your own middleware, for example to redirect unauthenticated page requests to login.

<br>

## Return URL Validation

Return URLs from `return_url` or `LoginConfig.returnUrl` are stored at login and validated in `callback()` before they reach `callbackData.returnUrl`, which prevents open redirects. A return URL is kept only when:

- it resolves (relative paths against the request origin) to the same protocol as the request, and
- its hostname is the request's hostname, or your root domain when using tenant subdomains.

When using tenant subdomains with application-level authorization requests enabled, a return URL on the bare root domain (`https://yourapp.io/settings`) is rewritten to the tenant's subdomain (`https://acme.yourapp.io/settings`). Invalid values are dropped silently, so always have a default destination. Valid values are returned as they were given, so a relative path stays relative and the browser resolves it against your public origin, even behind a reverse proxy.

<br>

## Login State Cookies

- Named `login#{state}#{createdAt}`, `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` (unless disabled), 1 hour `Max-Age`.
- At most 3 at a time (for concurrent logins in multiple tabs); the oldest is removed.
- Scoped to `.{rootDomain}` when using tenant subdomains with application-level authorization requests enabled, since login and callback can run on different subdomains.
- Encrypted with AES-256-GCM using `loginStateSecret` (or `clientSecret`).

<br>

## Errors

| Error | When |
|---|---|
| `WristbandError` | Wristband or configuration errors. Fields: `code`, `errorDescription`, `originalError`. Codes include `invalid_refresh_token`, `unexpected_error`, `missing_tenant_name`, `missing_tenant_subdomain`, `sdk_configuration_failed`, `sdk_configuration_invalid`, `auto_configure_disabled` (from `discoverWristbandAuth()`), and OAuth error codes returned by Wristband. |
| `TypeError` | Invalid configuration or arguments: duplicate query parameters, oversized or non-serializable `customState`, an invalid `resolveRedirectUrl`, or an unsupported request object. |

Every other failure, including network errors and invalid responses from Wristband, is reported as a `WristbandError` with code `unexpected_error` and the cause in `originalError`. `instanceof WristbandError` works even when your code and an adapter load different builds (ESM and CommonJS) of this package.

Calls to Wristband are retried up to 3 times on network errors and 5xx responses.

<br>

## Development

Requires Node.js 22+.

```sh
npm install
npm test                 # unit and flow tests (every flow runs on both Node and Web)
npm run test:coverage
npm run lint             # ESLint + TypeScript
npm run build            # dist/ (ESM, CJS, type declarations)
node tests/runtime/smoke.js   # smoke test the build (also runs on Deno and Bun)
```

<br>

## Questions

Reach out to the Wristband team at <support@wristband.dev> for any questions regarding this SDK.
