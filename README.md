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
      <a href="https://docs.wristband.dev/">Documentation</a> • 
      <a href="https://docs.wristband.dev/llms.txt">LLMs.txt</a>
    </b>
  </p>
</div>

<br/>

---

<br/>

# Wristband Multi-Tenant Authentication SDK for TypeScript

[![npm package](https://img.shields.io/badge/npm%20i-typescript--auth-brightgreen)](https://www.npmjs.com/package/@wristband/typescript-auth)
[![version number](https://img.shields.io/github/v/release/wristband-dev/typescript-auth?color=green&label=version)](https://github.com/wristband-dev/typescript-auth/releases)
[![Actions Status](https://github.com/wristband-dev/typescript-auth/workflows/Test/badge.svg)](https://github.com/wristband-dev/typescript-auth/actions)
[![License](https://img.shields.io/github/license/wristband-dev/typescript-auth)](https://github.com/wristband-dev/typescript-auth/blob/main/LICENSE)

Framework-agnostic authentication for multi-tenant TypeScript applications using OAuth 2.1 and OpenID Connect. It implements the Authorization Code flow with PKCE, token refresh, and logout. It works with any server that gives you either Node.js request and response objects, or Web Standard `Request` and `Response` objects. That includes Express, Fastify, Koa, NestJS, Next.js, Hono, SvelteKit, Astro, React Router, Nuxt, Cloudflare Workers, Deno, Bun, and more. It supports both CommonJS and ES Modules and includes TypeScript declaration files.

<br>

## Overview

> [!NOTE]
> This SDK is in beta. We don't expect big changes, but small API changes may land before the 1.0 release. Check the release notes when you upgrade.

This SDK provides the core authentication integration with Wristband, including:

- **Login flow** - Redirect to Wristband and handle OAuth callbacks
- **Token handling** - Refresh expired access tokens
- **Logout flow** - Token revocation and the redirect to Wristband's Logout Endpoint
- **Multi-tenancy** - Support for tenant subdomains and custom domains
- **Any framework** - Each method has a Node.js signature and a Web Standard signature, checked by TypeScript
- **Zero runtime dependencies** - Uses only Web APIs (`fetch`, Web Crypto)

This SDK doesn't include session management or route protection. Pair it with these Wristband SDKs:

- [@wristband/typescript-session](https://github.com/wristband-dev/typescript-session) for encrypted cookie-based sessions, and the Session and Token Endpoints
- [@wristband/typescript-jwt](https://github.com/wristband-dev/typescript-jwt) for protecting API routes with Bearer tokens

This SDK is for user authentication, where people log in to your application through Wristband. For machine-to-machine (M2M) authentication between backend services, use [@wristband/typescript-m2m-auth](https://github.com/wristband-dev/typescript-m2m-auth) instead.

Learn more about Wristband's authentication patterns:

- [Backend Server Integration Pattern](https://docs.wristband.dev/docs/backend-server-integration)
- [Login Workflow In Depth](https://docs.wristband.dev/docs/login-workflow)

> **💡 Learn by Example**
>
> Want to see the SDK in action? Check out our [Cloudflare Workers demo application](#wristband-multi-tenant-cloudflare-workers-demo-app). The demo showcases real-world authentication patterns and best practices.

<br>

---

<br>

## Table of Contents

- [Framework-Specific SDKs](#framework-specific-sdks)
- [Prerequisites](#prerequisites)
- [Installation](#installation)
- [Usage](#usage)
  - [1) Initialize the Auth SDK](#1-initialize-the-auth-sdk)
  - [2) Set Up Session Management](#2-set-up-session-management)
  - [3) Add Auth Endpoints](#3-add-auth-endpoints)
    - [Login Endpoint](#login-endpoint)
    - [Callback Endpoint](#callback-endpoint)
    - [Logout Endpoint](#logout-endpoint)
    - [Session Endpoint](#session-endpoint)
    - [Token Endpoint (Optional)](#token-endpoint-optional)
  - [4) Protect Your Routes](#4-protect-your-routes)
  - [5) Use Your Access Token with APIs](#5-use-your-access-token-with-apis)
- [Node.js vs. Web Signatures](#nodejs-vs-web-signatures)
- [Framework Examples](#framework-examples)
- [Auth Configuration Options](#auth-configuration-options)
  - [createWristbandAuth()](#createwristbandauth)
  - [discoverWristbandAuth()](#discoverwristbandauth)
  - [Running Behind a Reverse Proxy](#running-behind-a-reverse-proxy)
- [Auth API](#auth-api)
  - [login()](#login)
  - [callback()](#callback)
  - [logout()](#logout)
  - [refreshTokenIfExpired()](#refreshtokenifexpired)
  - [getResolvedConfig()](#getresolvedconfig)
- [Session Management](#session-management)
  - [CSRF Protection](#csrf-protection)
- [Login State Cookies](#login-state-cookies)
- [Errors](#errors)
- [Development](#development)
- [Related Wristband SDKs](#related-wristband-sdks)
- [Wristband Multi-Tenant Cloudflare Workers Demo App](#wristband-multi-tenant-cloudflare-workers-demo-app)
- [Questions](#questions)

<br/>

## Framework-Specific SDKs

Wristband also has SDKs built for specific frameworks. They add session management and route protection on top of the login, callback, and logout flows. If one exists for your framework, use it instead of this package. See [Authentication SDKs](https://docs.wristband.dev/docs/auth-sdks-github) for the full list.

<br>

## Prerequisites

Before installing, ensure you have:

- [Node.js](https://nodejs.org/en) >= 22.3.0, or a Web Standard runtime with `fetch` and `crypto.subtle` (Deno, Bun, Cloudflare Workers, Vercel Edge)
- Your preferred package manager (npm >= 10.5.1, yarn, pnpm, etc.)
- A Wristband application and a **Backend Server** OAuth2 client. See the [Backend Server Integration Pattern](https://docs.wristband.dev/docs/backend-server-integration).

<br>

## Installation

```bash
# With npm
npm install @wristband/typescript-auth

# Or with yarn
yarn add @wristband/typescript-auth

# Or with pnpm
pnpm add @wristband/typescript-auth
```

<br>

## Usage

### 1) Initialize the Auth SDK

First, create an instance of `WristbandAuth` in your project in any location of your choice (i.e. `src/wristband.ts`). Then, you can export this instance and use it across your project.

```typescript
// src/wristband.ts
import { createWristbandAuth } from '@wristband/typescript-auth';

// Wristband authentication instance for handling login, callback, and logout flows.
export const wristbandAuth = createWristbandAuth({
  clientId: "replace-me-with-your-client-id",
  clientSecret: "replace-me-with-your-client-secret",
  wristbandApplicationVanityDomain: "replace-me-with-your-vanity-domain",
});
```

> [!WARNING]
> **Disabling Secure Cookies in Local Development**
>
> By default, `WristbandAuth` creates secure cookies (for tracking login state), meaning they are only sent over HTTPS connections. Most browsers make an exception for localhost and allow secure cookies to be sent over HTTP (e.g., http://localhost). However, some browsers, such as Safari, enforce stricter rules and never send secure cookies over HTTP, even for localhost. If you need to disable the secure cookies for local development, set `dangerouslyDisableSecureCookies: true`. However, be sure to **re-enable secure cookies before deploying to production**.

> [!WARNING]
> **Serverless and Edge Runtimes**
>
> - Each cold start fetches the configuration again. To avoid that delay, set `autoConfigureEnabled` to `false` and configure the values manually.
> - Cloudflare Workers don't allow network requests at module scope, so calling `discoverWristbandAuth()` there makes the Worker fail to start with "Disallowed operation called within global scope". Use `createWristbandAuth()` at module scope instead. It fetches the configuration on the first request. Test with `wrangler dev`, since `vite dev` may not enforce this rule.

<br>

### 2) Set Up Session Management

This SDK doesn't include session management. The examples in this README use [@wristband/typescript-session](https://github.com/wristband-dev/typescript-session) for encrypted cookie-based sessions. It works with both Node.js and Web Standard requests, and it has helpers for Wristband callback data and the Session and Token Endpoints.

> [!NOTE]
> **Using a Different Session Library**
>
> If you prefer server-side sessions (Redis, databases, etc.) or want to use a different session library, you can manage sessions however you'd like. Just make sure to store the Wristband tokens in your session after authentication.

First, add your session configuration and a session helper next to your `WristbandAuth` instance.

**Express (Node.js signature):**
```typescript
// src/wristband.ts (continued)
import { getSession } from '@wristband/typescript-session';

// Session configuration used across all endpoints.
const sessionOptions = {
  secrets: 'dummyval-b5c1-463a-812c-0d8db87c0ec5', // 32+ character secret
  maxAge: 3600, // 1 hour in seconds
};

// Session middleware for encrypted cookie-based session management.
export function wristbandSession() {
  return async (req, res, next) => {
    req.session = await getSession(req, res, sessionOptions);
    next();
  };
}
```

Then apply the session middleware to your Express app:

```typescript
// src/app.ts
import express from 'express';
import { wristbandSession } from './wristband';

const app = express();

// Add Wristband session middleware.
app.use(wristbandSession());
```

**Cloudflare Workers (Web signature):**
```typescript
// src/wristband.ts (continued)
import { getSession } from '@wristband/typescript-session';

// Session configuration used across all endpoints.
const sessionOptions = {
  secrets: 'dummyval-b5c1-463a-812c-0d8db87c0ec5', // 32+ character secret
  maxAge: 3600, // 1 hour in seconds
};

// Loads the session for a request.
export function getRequestSession(request: Request) {
  return getSession(request, sessionOptions);
}
```

Then load the session at the start of each handler, and write the session cookie to the response you return:

```typescript
const session = await getRequestSession(request);
return session.saveToResponse(response); // or session.destroyToResponse(response)
```

<br>

### 3) Add Auth Endpoints

There are **four core API endpoints** your server should expose to facilitate authentication workflows in Wristband:

- Login Endpoint
- Callback Endpoint
- Logout Endpoint
- Session Endpoint

You'll need to add these endpoints to your API routes. There's also one additional endpoint you can implement depending on your authentication needs:

- Token Endpoint (optional)

> [!NOTE]
> **Example Frameworks**
>
> Each example below is shown twice: once with Express for the Node.js signature, and once with Cloudflare Workers for the Web signature. See [Framework Examples](#framework-examples) for other frameworks.

<br>

#### Login Endpoint

The goal of the Login Endpoint is to initiate an auth request by redirecting to the [Wristband Authorization Endpoint](https://docs.wristband.dev/reference/authorizev1). It will store any state tied to the auth request in a Login State Cookie, which will later be used by the Callback Endpoint. The frontend of your application should redirect to this endpoint when users need to log in to your application.

**Express (Node.js signature):**
```typescript
// src/routes/auth-routes.ts
import { wristbandAuth } from '../wristband';

// Login Endpoint - Route path can be whatever you prefer
app.get('/auth/login', async (req, res) => {
  const loginUrl = await wristbandAuth.login(req, res);
  res.redirect(loginUrl);
});
```

**Cloudflare Workers (Web signature):**
```typescript
// src/routes/auth.ts
import { wristbandAuth } from '../wristband';

// Login Endpoint - Route path can be whatever you prefer
export async function loginEndpoint(request: Request): Promise<Response> {
  return wristbandAuth.login(request);
}
```

#### Callback Endpoint

The goal of the Callback Endpoint is to receive incoming calls from Wristband after the user has authenticated and ensure that the Login State cookie contains all auth request state in order to complete the Login Workflow. From there, it will call the [Wristband Token Endpoint](https://docs.wristband.dev/reference/tokenv1) to fetch necessary JWTs, call the [Wristband Userinfo Endpoint](https://docs.wristband.dev/reference/userinfov1) to get the user's data, and create a session for the application containing the JWTs and user data.

**Express (Node.js signature):**
```typescript
// src/routes/auth-routes.ts (continued)

...

// Callback Endpoint - Route path can be whatever you prefer
app.get('/auth/callback', async (req, res) => {
  const callbackResult = await wristbandAuth.callback(req, res);
  const { callbackData, reason, redirectUrl, type } = callbackResult;

  // Certain edge cases may require you to redirect back to the Login Endpoint
  if (type === 'redirect_required') {
    console.debug(reason); // <- Optional debugging info
    res.redirect(redirectUrl);
    return;
  }

  // Save authentication data in the session
  req.session.fromCallback(callbackData);
  await req.session.save();

  // Send the user back to your application
  res.redirect(callbackData.returnUrl || `<your_app_home_url>`);
});
```

**Cloudflare Workers (Web signature):**
```typescript
// src/routes/auth.ts (continued)
import { getRequestSession } from '../wristband';

...

// Callback Endpoint - Route path can be whatever you prefer
export async function callbackEndpoint(request: Request): Promise<Response> {
  // Send the user back to your application after the session is created
  const callbackResult = await wristbandAuth.callback(request, (req, callbackData) => {
    return callbackData.returnUrl || `<your_app_home_url>`;
  });
  const { callbackData, reason, response, type } = callbackResult;

  // Certain edge cases may require you to redirect back to the Login Endpoint
  if (type === 'redirect_required') {
    console.debug(reason); // <- Optional debugging info
    return response;
  }

  // Save authentication data in the session, and add the session cookie to the redirect
  const session = await getRequestSession(request);
  session.fromCallback(callbackData);
  return await session.saveToResponse(response);
}
```

#### Logout Endpoint

The goal of the Logout Endpoint is to destroy the application's session that was established during the Callback Endpoint execution. If refresh tokens were requested during the Login Workflow, then a call to the [Wristband Revoke Token Endpoint](https://docs.wristband.dev/reference/revokev1) will occur. It then will redirect to the [Wristband Logout Endpoint](https://docs.wristband.dev/reference/logoutv1) in order to destroy the user's authentication session within the Wristband platform. From there, Wristband will send the user to your Login Endpoint (unless configured otherwise).

**Express (Node.js signature):**
```typescript
// src/routes/auth-routes.ts (continued)

...

// Logout Endpoint - Route path can be whatever you prefer
app.get('/auth/logout', async (req, res) => {
  const { refreshToken, tenantCustomDomain, tenantName } = req.session;

  // Always destroy your application's session.
  req.session.destroy();

  const logoutUrl = await wristbandAuth.logout(req, res, { refreshToken, tenantCustomDomain, tenantName });
  res.redirect(logoutUrl);
});
```

**Cloudflare Workers (Web signature):**
```typescript
// src/routes/auth.ts (continued)

...

// Logout Endpoint - Route path can be whatever you prefer
export async function logoutEndpoint(request: Request): Promise<Response> {
  const session = await getRequestSession(request);
  const { refreshToken, tenantCustomDomain, tenantName } = session;

  const response = await wristbandAuth.logout(request, { refreshToken, tenantCustomDomain, tenantName });

  // Always destroy your application's session.
  return session.destroyToResponse(response);
}
```

<br>

#### Session Endpoint

> [!NOTE]
> This endpoint is required for Wristband frontend SDKs to function. For more details, see the [Wristband Session Management documentation](https://docs.wristband.dev/docs/session-management-backend-server).

Wristband frontend SDKs require a Session Endpoint in your backend to verify authentication status and retrieve session metadata. Create a protected session endpoint that uses `session.getSessionResponse()` to return the session response format expected by Wristband's frontend SDKs. The response type will always have a `userId` and a `tenantId` in it. You can include any additional data for your frontend by customizing the `metadata` parameter (optional), which requires JSON-serializable values.

> [!WARNING]
> **Protect This Endpoint**
>
> This endpoint must be protected with authentication middleware, which is shown in [4) Protect Your Routes](#4-protect-your-routes).

> [!WARNING]
> **Don't Cache the Response**
>
> The response must not be cached. typescript-session sets the `Cache-Control: no-store` and `Pragma: no-cache` headers for you when it saves the session. If you use a different session library, you must set them yourself.

**Express (Node.js signature):**
```typescript
// src/routes/auth-routes.ts (continued)

...

// Session Endpoint - Route path can be whatever you prefer
app.get('/auth/session', (req, res) => {
  const sessionResponse = req.session.getSessionResponse({ foo: 'bar' });
  return res.status(200).json(sessionResponse);
});
```

**Cloudflare Workers (Web signature):**
```typescript
// src/routes/auth.ts (continued)

...

// Session Endpoint - Route path can be whatever you prefer
export async function sessionEndpoint(request: Request): Promise<Response> {
  const session = await getRequestSession(request);
  const sessionResponse = session.getSessionResponse({ foo: 'bar' });
  return session.saveToResponse(Response.json(sessionResponse));
}
```

The Session Endpoint returns the `SessionResponse` type to your frontend:

```json
{
  "tenantId": "tenant_abc123",
  "userId": "user_xyz789",
  "metadata": {
    "foo": "bar",
    // Any other optional data you provide...
  }
}
```

<br>

#### Token Endpoint (Optional)

> [!NOTE]
> This endpoint is required when your frontend needs to make authenticated API requests directly to Wristband or other protected services. For more details, see the [Wristband documentation on using access tokens from the frontend](https://docs.wristband.dev/docs/backend-server-integration#using-access-tokens-from-the-frontend).
>
> If your application doesn't need frontend access to tokens (e.g., all API calls go through your backend), you can skip this endpoint.

Some applications require the frontend to make direct API calls to Wristband or other protected services using the user's access token. The Token Endpoint provides a secure way for your frontend to retrieve the current access token and its expiration time without exposing it in the session cookie or in browser storage. Create a protected token endpoint that uses `session.getTokenResponse()` to return the token data expected by Wristband's frontend SDKs.

> [!WARNING]
> **Protect This Endpoint**
>
> This endpoint must be protected with authentication middleware, which is shown in [4) Protect Your Routes](#4-protect-your-routes).

> [!WARNING]
> **Don't Cache the Response**
>
> The response must not be cached. typescript-session sets the `Cache-Control: no-store` and `Pragma: no-cache` headers for you when it saves the session. If you use a different session library, you must set them yourself.

**Express (Node.js signature):**
```typescript
// src/routes/auth-routes.ts (continued)

...

// Token Endpoint - Route path can be whatever you prefer
app.get('/auth/token', (req, res) => {
  const tokenResponse = req.session.getTokenResponse();
  return res.status(200).json(tokenResponse);
});
```

**Cloudflare Workers (Web signature):**
```typescript
// src/routes/auth.ts (continued)

...

// Token Endpoint - Route path can be whatever you prefer
export async function tokenEndpoint(request: Request): Promise<Response> {
  const session = await getRequestSession(request);
  const tokenResponse = session.getTokenResponse();
  return session.saveToResponse(Response.json(tokenResponse));
}
```

The Token Endpoint returns the `TokenResponse` type to your frontend:

```json
{
  "accessToken": "eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9...",
  "expiresAt": 1735689600000
}
```

Your frontend can then use the `accessToken` in the Authorization header when making API requests:

```typescript
const tokenResponse = await fetch('/auth/token');
const { accessToken } = await tokenResponse.json();

// Use token to call Wristband API
const userResponse = await fetch('https://<your-wristband-app-vanity_domain>/api/v1/users/123', {
  headers: {
    'Authorization': `Bearer ${accessToken}`
  }
});
```

<br>

### 4) Protect Your Routes

#### Session-Based Authentication for APIs

Once your auth endpoints are set up, protect the routes that require authentication. This SDK doesn't include auth middleware, so write a small one for your framework. It should reject requests without an authenticated session, and refresh the access token when it has expired by calling `refreshTokenIfExpired()`. At minimum, you'll need it for protecting your Session Endpoint (and optionally your Token Endpoint if you created it). Then apply it to all of your protected routes. To add optional CSRF protection, see [CSRF Protection](#csrf-protection).

**Express (Node.js signature):**
```typescript
// src/wristband.ts (continued)

/**
 * Authentication middleware that protects routes.
 */
export async function requireWristbandAuth(req, res, next) {
  if (!req.session.isAuthenticated) {
    return res.status(401).send();
  }

  // Refresh tokens are only present when the `offline_access` scope was requested.
  const { refreshToken, expiresAt } = req.session;
  if (refreshToken && expiresAt) {
    try {
      // Returns null when the access token has not expired yet.
      const tokenData = await wristbandAuth.refreshTokenIfExpired(refreshToken, expiresAt);
      if (tokenData) {
        req.session.accessToken = tokenData.accessToken;
        req.session.refreshToken = tokenData.refreshToken;
        req.session.expiresAt = tokenData.expiresAt;
      }
    } catch (error) {
      // The refresh token is no longer valid, so the user must log in again.
      return res.status(401).send();
    }
  }

  // Save the session on every request. This keeps it alive (rolling session), keeps any refreshed tokens,
  // and sets the no-cache headers.
  await req.session.save();
  next();
}
```

```typescript
// src/routes/protected-routes.ts
import express from 'express';
import { requireWristbandAuth } from '../wristband';

const router = express.Router();

// Protect any routes that require an authenticated session.
router.get('/api/hello-world', requireWristbandAuth, (req, res) => {
  res.status(200).json({ message: 'Hello World!' });
});

export default router;
```

**Cloudflare Workers (Web signature):**
```typescript
// src/wristband.ts (continued)

/** Result of an auth check: either the authenticated session, or the response to return instead. */
type WristbandSession = Awaited<ReturnType<typeof getRequestSession>>;
export type AuthResult = { session: WristbandSession; failureResponse?: never } | { session?: never; failureResponse: Response };

/**
 * Authentication guard that protects routes. Call it at the top of each protected handler.
 */
export async function requireWristbandAuth(request: Request): Promise<AuthResult> {
  const session = await getRequestSession(request);
  if (!session.isAuthenticated) {
    return { failureResponse: new Response(null, { status: 401 }) };
  }

  // Refresh tokens are only present when the `offline_access` scope was requested.
  const { refreshToken, expiresAt } = session;
  if (refreshToken && expiresAt) {
    try {
      // Returns null when the access token has not expired yet.
      const tokenData = await wristbandAuth.refreshTokenIfExpired(refreshToken, expiresAt);
      if (tokenData) {
        session.accessToken = tokenData.accessToken;
        session.refreshToken = tokenData.refreshToken;
        session.expiresAt = tokenData.expiresAt;
      }
    } catch (error) {
      // The refresh token is no longer valid, so the user must log in again.
      return { failureResponse: new Response(null, { status: 401 }) };
    }
  }

  return { session };
}
```

```typescript
// src/routes/protected.ts
import { requireWristbandAuth } from '../wristband';

// Protect any routes that require an authenticated session.
export async function helloWorldEndpoint(request: Request): Promise<Response> {
  const { session, failureResponse } = await requireWristbandAuth(request);
  if (failureResponse) {
    return failureResponse;
  }
  return session.saveToResponse(Response.json({ message: 'Hello World!' }));
}
```

#### Session-Based Authentication for Pages

The middleware above returns a 401, which works for API calls made from your frontend. When the browser loads a page directly, a 401 just shows the user an error. For server-rendered pages, add a second middleware that sends logged-out users to your Login Endpoint instead. After they log in, your Callback Endpoint sends them back to the page.

It does the same checks and token refresh as the API middleware. When the user isn't logged in, it redirects to your Login Endpoint with a `return_url` query parameter. That's the page's path and query, such as `/dashboard?tab=2`.

A logged-out user has no session, so the middleware has no tenant to pass along. The redirect goes to a path, which keeps the user on the same host. With tenant subdomains, your Login Endpoint reads the tenant from that host. Otherwise, the user picks their tenant during login.

> [!NOTE]
> Redirect to your Login Endpoint rather than calling `login()` from the middleware. Your Login Endpoint keeps any `LoginConfig` you pass there, and `login()` would read the page's own query parameters as login parameters.

**Express (Node.js signature):**
```typescript
// src/wristband.ts (continued)

/**
 * Sends the user to your Login Endpoint, returning them to the current page after login.
 */
function redirectToLogin(req, res) {
  const params = new URLSearchParams({ return_url: req.originalUrl });
  // Use your Login Endpoint's path. A path keeps the user on the same host, including any tenant subdomain.
  res.redirect(`/auth/login?${params}`);
}

/**
 * Authentication middleware that protects pages.
 */
export async function requireWristbandPageAuth(req, res, next) {
  if (!req.session.isAuthenticated) {
    return redirectToLogin(req, res);
  }

  // Refresh tokens are only present when the `offline_access` scope was requested.
  const { refreshToken, expiresAt } = req.session;
  if (refreshToken && expiresAt) {
    try {
      // Returns null when the access token has not expired yet.
      const tokenData = await wristbandAuth.refreshTokenIfExpired(refreshToken, expiresAt);
      if (tokenData) {
        req.session.accessToken = tokenData.accessToken;
        req.session.refreshToken = tokenData.refreshToken;
        req.session.expiresAt = tokenData.expiresAt;
      }
    } catch (error) {
      // The refresh token is no longer valid, so the user must log in again.
      return redirectToLogin(req, res);
    }
  }

  // Save the session on every request. This keeps it alive (rolling session), keeps any refreshed tokens,
  // and sets the no-cache headers.
  await req.session.save();
  next();
}
```

```typescript
// src/routes/protected-routes.ts (continued)
import { requireWristbandPageAuth } from '../wristband';

...

// Protect any pages that require an authenticated session.
router.get('/dashboard', requireWristbandPageAuth, (req, res) => {
  res.send('<h1>Dashboard</h1>');
});
```

**Cloudflare Workers (Web signature):**
```typescript
// src/wristband.ts (continued)

/**
 * Sends the user to your Login Endpoint, returning them to the current page after login.
 */
function redirectToLogin(request: Request): Response {
  const { pathname, search } = new URL(request.url);
  const params = new URLSearchParams({ return_url: `${pathname}${search}` });
  // Use your Login Endpoint's path. A path keeps the user on the same host, including any tenant subdomain.
  return new Response(null, { status: 302, headers: { Location: `/auth/login?${params}` } });
}

/**
 * Authentication guard that protects pages. Call it at the top of each protected page handler.
 */
export async function requireWristbandPageAuth(request: Request): Promise<AuthResult> {
  const session = await getRequestSession(request);
  if (!session.isAuthenticated) {
    return { failureResponse: redirectToLogin(request) };
  }

  // Refresh tokens are only present when the `offline_access` scope was requested.
  const { refreshToken, expiresAt } = session;
  if (refreshToken && expiresAt) {
    try {
      // Returns null when the access token has not expired yet.
      const tokenData = await wristbandAuth.refreshTokenIfExpired(refreshToken, expiresAt);
      if (tokenData) {
        session.accessToken = tokenData.accessToken;
        session.refreshToken = tokenData.refreshToken;
        session.expiresAt = tokenData.expiresAt;
      }
    } catch (error) {
      // The refresh token is no longer valid, so the user must log in again.
      return { failureResponse: redirectToLogin(request) };
    }
  }

  return { session };
}
```

```typescript
// src/routes/protected.ts (continued)
import { requireWristbandPageAuth } from '../wristband';

...

// Protect any pages that require an authenticated session.
export async function dashboardPage(request: Request): Promise<Response> {
  const { session, failureResponse } = await requireWristbandPageAuth(request);
  if (failureResponse) {
    return failureResponse;
  }
  const page = new Response('<h1>Dashboard</h1>', { headers: { 'Content-Type': 'text/html' } });
  return session.saveToResponse(page);
}
```

If your app runs behind a reverse proxy, also see [Running Behind a Reverse Proxy](#running-behind-a-reverse-proxy). Pass `return_url` as a path, not a full URL. A full URL built from the request can carry your server's internal host, and the callback drops it. On the Web signature, the Callback Endpoint turns the path into a full URL using the request's host. Without the right proxy config, that's also your server's internal host.

> [!NOTE]
> **Next.js**
>
> Next.js Server Components can't write cookies, so a refreshed token can't be saved from a page. Protect Next.js pages in middleware instead. See [Framework-Specific SDKs](#framework-specific-sdks).

#### JWT Bearer Token Authentication for APIs

Bearer tokens only protect API routes. A browser doesn't send an `Authorization` header when it loads a page, so a page request never carries a Bearer token. Protect pages with session-based authentication instead.

To protect API routes that receive a Wristband access token as a Bearer token, use [@wristband/typescript-jwt](https://github.com/wristband-dev/typescript-jwt). It validates the token's signature and claims. First, create a validator next to your `WristbandAuth` instance:

```typescript
// src/wristband.ts (continued)
import { createWristbandJwtValidator } from '@wristband/typescript-jwt';

// Validates Wristband access tokens sent as Bearer tokens.
export const wristbandJwtValidator = createWristbandJwtValidator({
  wristbandApplicationVanityDomain: "replace-me-with-your-vanity-domain",
});
```

Then write a middleware that rejects requests without a valid Bearer token, and apply it to the routes that receive Bearer tokens:

**Express (Node.js signature):**
```typescript
// src/wristband.ts (continued)

/**
 * Authentication middleware that protects routes with Bearer tokens.
 */
export async function requireWristbandJwt(req, res, next) {
  try {
    const token = wristbandJwtValidator.extractBearerToken(req.headers.authorization);
    const result = await wristbandJwtValidator.validate(token);
    if (!result.isValid) {
      return res.status(401).send();
    }

    // Make the decoded payload and the raw token available to the route handler.
    req.auth = { ...result.payload, jwt: token };
    next();
  } catch (error) {
    // extractBearerToken() throws when the Authorization header is missing or malformed.
    return res.status(401).send();
  }
}
```

```typescript
// src/routes/protected-routes.ts (continued)
import { requireWristbandJwt } from '../wristband';

...

// Protect any routes that receive a Bearer token.
router.get('/api/hello-jwt', requireWristbandJwt, (req, res) => {
  res.status(200).json({ message: 'Hello World!' });
});
```

**Cloudflare Workers (Web signature):**
```typescript
// src/wristband.ts (continued)

/** Result of a Bearer token check: either the token and its claims, or the response to return instead. */
type JwtPayload = NonNullable<Awaited<ReturnType<typeof wristbandJwtValidator.validate>>['payload']>;
export type JwtAuthResult =
  | { payload: JwtPayload; jwt: string; failureResponse?: never }
  | { payload?: never; jwt?: never; failureResponse: Response };

/**
 * Authentication guard that protects routes with Bearer tokens. Call it at the top of each protected handler.
 */
export async function requireWristbandJwt(request: Request): Promise<JwtAuthResult> {
  try {
    const jwt = wristbandJwtValidator.extractBearerToken(request.headers.get('Authorization'));
    const result = await wristbandJwtValidator.validate(jwt);
    if (!result.isValid || !result.payload) {
      return { failureResponse: new Response(null, { status: 401 }) };
    }
    return { payload: result.payload, jwt };
  } catch (error) {
    // extractBearerToken() throws when the Authorization header is missing or malformed.
    return { failureResponse: new Response(null, { status: 401 }) };
  }
}
```

```typescript
// src/routes/protected.ts (continued)
import { requireWristbandJwt } from '../wristband';

...

// Protect any routes that receive a Bearer token.
export async function helloJwtEndpoint(request: Request): Promise<Response> {
  const { failureResponse } = await requireWristbandJwt(request);
  if (failureResponse) {
    return failureResponse;
  }
  return Response.json({ message: 'Hello World!' });
}
```

<br>

### 5) Use Your Access Token with APIs

> [!NOTE]
> This section is only applicable if you need to call Wristband APIs or protect your own backend services with Wristband tokens.

If you intend to utilize Wristband APIs within your application or secure any backend APIs or downstream services using the access token provided by Wristband, you must include your access token in the `Authorization` HTTP request header.

```bash
Authorization: Bearer <your_access_token>
```

The access token is available in different ways depending on your authentication strategy.

#### Session-Based Authentication

When using session-based authentication, the access token is stored in the session's `accessToken` field:

**Express (Node.js signature):**
```typescript
app.post('/api/orders', requireWristbandAuth, async (req, res) => {
  try {
    const newOrder = { ...req.body };
    db.save(newOrder)
    await axios.post('https://api.example.com/email-receipt', newOrder, {
      // Pass your access token to downstream API
      headers: {
        Authorization: `Bearer ${req.session.accessToken}`
      }
    });
    res.status(201).send();
  } catch (error) {
    res.status(500).send('Internal Server Error');
  }
});
```

**Cloudflare Workers (Web signature):**
```typescript
export async function createOrderEndpoint(request: Request): Promise<Response> {
  const { session, failureResponse } = await requireWristbandAuth(request);
  if (failureResponse) {
    return failureResponse;
  }

  try {
    const newOrder = await request.json();
    db.save(newOrder);
    await fetch('https://api.example.com/email-receipt', {
      method: 'POST',
      // Pass your access token to downstream API
      headers: {
        Authorization: `Bearer ${session.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(newOrder),
    });
    return session.saveToResponse(new Response(null, { status: 201 }));
  } catch (error) {
    return new Response('Internal Server Error', { status: 500 });
  }
}
```

#### JWT Bearer Token Authentication

When using JWT Bearer Token authentication, the raw JWT string is available from your JWT middleware:

**Express (Node.js signature):**
```typescript
app.post('/api/orders', requireWristbandJwt, async (req, res) => {
  try {
    const newOrder = { ...req.body };
    db.save(newOrder)
    await axios.post('https://api.example.com/email-receipt', newOrder, {
      // Pass your access token to downstream API
      headers: {
        Authorization: `Bearer ${req.auth.jwt}`
      }
    });
    res.status(201).send();
  } catch (error) {
    res.status(500).send('Internal Server Error');
  }
});
```

**Cloudflare Workers (Web signature):**
```typescript
export async function createOrderEndpoint(request: Request): Promise<Response> {
  const { jwt, failureResponse } = await requireWristbandJwt(request);
  if (failureResponse) {
    return failureResponse;
  }

  try {
    const newOrder = await request.json();
    db.save(newOrder);
    await fetch('https://api.example.com/email-receipt', {
      method: 'POST',
      // Pass your access token to downstream API
      headers: {
        Authorization: `Bearer ${jwt}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(newOrder),
    });
    return new Response(null, { status: 201 });
  } catch (error) {
    return new Response('Internal Server Error', { status: 500 });
  }
}
```

#### Using Access Tokens from the Frontend

For scenarios where your frontend needs to make direct API calls with the user's access token, use the [Token Endpoint](#token-endpoint-optional) to securely retrieve the current access token.

<br>

## Node.js vs. Web Signatures

Each request-handling method has two signatures, declared as TypeScript overloads:

| Aspect | Node.js | Web Standard |
| ------ | ------- | ------------ |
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

There are two functions you can use for initializing the SDK in your application: `createWristbandAuth()` and `discoverWristbandAuth()`.

| Method | When Config is Fetched | Use When |
| ------ | ---------------------- | -------- |
| `createWristbandAuth()` (default) | Lazily, on first auth method call (login, callback, etc.) | Standard usage - allows your app to start without waiting for config |
| `discoverWristbandAuth()` | Eagerly, immediately when called | You want to fail fast at startup if auto-config is unavailable |

Both functions accept an `AuthConfig` object containing the settings required to integrate Wristband authentication.

| AuthConfig Field | Type | Required | Auto-Configurable | Description |
| ---------------- | ---- | -------- | ----------------- | ----------- |
| applicationAuthorizationRequestsEnabled | boolean | No | Yes | Flag indicating whether application-level authorization requests are enabled. Defaults to `true`. This setting applies when a user lands on your Login Endpoint with an Application-Level domain that has no tenant information (e.g. `https://yourapp.io/auth/login`), and the SDK is unable to resolve that into a Tenant-Level domain. When `true`, the SDK returns a Wristband Authorize Endpoint URL using the Application-Level domain that your Login Endpoint should redirect to. This starts the authorization code flow and creates a Login State Cookie, and Wristband completes tenant discovery as part of that flow. When `false`, the SDK returns the Application-Level Login (Tenant Discovery) Page URL, and no authorization request is started yet. |
| autoConfigureEnabled | boolean | No | _N/A_ | Flag that tells the SDK to automatically set some of the SDK configuration values by calling to Wristband's SDK Auto-Configuration Endpoint. Any manually provided configurations will take precedence over the configs returned from the endpoint. Auto-configure is enabled by default. When disabled, `loginUrl` and `redirectUri` must be provided manually, or an error will be thrown. |
| clientId | string | Yes | No | The ID of the Wristband client. |
| clientSecret | string | Yes | No | The client's secret. |
| customApplicationLoginPageUrl | string | No | Yes | Custom Application-Level Login Page URL (i.e. Tenant Discovery Page URL), for when you self-host that page. It must be an absolute URL. Only used when `applicationAuthorizationRequestsEnabled` is set to `false`. In that case, whenever `login()` or `logout()` cannot resolve a Tenant-Level domain, the SDK returns this URL instead of your Wristband-hosted Application-Level Login Page URL. |
| dangerouslyDisableSecureCookies | boolean | No | No | **USE WITH CAUTION:** If set to `true`, the "Secure" attribute will not be included in any cookie settings. This should only be done when testing in local development environments that don't have HTTPS enabled. If not provided, this value defaults to `false`. |
| isApplicationCustomDomainActive | boolean | No | Yes | Indicates whether your Wristband application is configured with an Application-Level custom domain that is active. Defaults to `false`. This tells the SDK which URL format to use when constructing the Wristband Authorize and Logout Endpoint URLs. This has no effect on any tenant custom domains passed to your Login Endpoint either via the `tenant_custom_domain` query parameter or via the `defaultTenantCustomDomain` config. |
| loginStateSecret | string | No | No | A 32 character (or longer) secret used for encryption and decryption of login state cookies. If not provided, it will default to using the client secret. For enhanced security, it is recommended to provide a value that is unique from the client secret. You can generate a secure secret key at [https://securepassword.dev](https://securepassword.dev/?type=secret_key). |
| loginUrl | string | Yes | Yes | The URL of your application's login endpoint. This is the endpoint within your application that redirects to Wristband to initialize the login flow. It must be an absolute URL. If you intend to use tenant subdomains in your Login Endpoint URL, then this value must contain the `{tenant_name}` placeholder exactly once, as the leftmost part of the hostname. For example: `https://{tenant_name}.yourapp.io/auth/login`. The SDK uses this value to determine your application's root domain for parsing tenant subdomains (e.g. `yourapp.io`), and to determine a non-tenant-specific Login Endpoint URL by removing the `{tenant_name}` subdomain (e.g. `https://yourapp.io/auth/login`). |
| redirectUri | string | Yes | Yes | The URI that Wristband will redirect to after authenticating a user. This should point to your application's callback endpoint. It must be an absolute URL. If you intend to use tenant subdomains in your Callback Endpoint URL, then this value must contain the `{tenant_name}` placeholder exactly once, as the leftmost part of the hostname. For example: `https://{tenant_name}.yourapp.io/auth/callback`. The `redirectUri` must contain the `{tenant_name}` placeholder if the `loginUrl` contains it, and must not contain it otherwise. |
| resolveRequestOrigin | function | No | No | A function that returns the host and protocol the browser used, as `{ host, protocol }`. Use it when your application runs behind a reverse proxy, load balancer or CDN and `trustProxyHeaders` doesn't fit your setup. When set, the SDK reads no `Host`, `X-Forwarded-Host` or `X-Forwarded-Proto` headers. Can't be combined with `trustProxyHeaders`. See [Running Behind a Reverse Proxy](#running-behind-a-reverse-proxy). |
| scopes | string[] | No | No | The scopes required for authentication. Refer to the [UserInfo API docs](https://docs.wristband.dev/reference/userinfov1) for currently supported scopes. The default value is `[openid, offline_access, email]`. |
| tokenExpirationBuffer | number | No | No | Buffer time (in seconds) to subtract from the access token's expiration time. This causes the token to be treated as expired before its actual expiration, helping to avoid token expiration during API calls. Defaults to 60 seconds. |
| trustProxyHeaders | boolean | No | No | Flag indicating whether to trust the `X-Forwarded-Host` header when determining the host of an incoming request. Defaults to `false`. When `false`, the host is read from the `Host` header only. When `true`, the first value of the `X-Forwarded-Host` header is used, falling back to the `Host` header. The host is used to resolve tenant subdomains, to validate return URLs, and to resolve relative redirect URLs in the Web callback. Only enable this when your application runs behind a reverse proxy that sets or overwrites the `X-Forwarded-Host` header. Can't be combined with `resolveRequestOrigin`. |
| wristbandApplicationVanityDomain | string | Yes | No | The vanity domain of the Wristband application. |

<br>

### createWristbandAuth()

```ts
function createWristbandAuth(authConfig: AuthConfig): WristbandAuth {}
```

This function creates an instance of `WristbandAuth` using lazy auto-configuration. Auto-configuration is enabled by default and will fetch any missing configuration values from the Wristband SDK Configuration Endpoint when any auth function is first called (i.e. `login`, `callback`, etc.). Set `autoConfigureEnabled` to `false` to prevent the SDK from making an API request to the Wristband SDK Configuration Endpoint. In the event auto-configuration is disabled, you must manually configure all required values. Manual configuration values take precedence over auto-configured values.

**Minimal config with auto-configure (default behavior)**
```ts
const auth = createWristbandAuth({
  clientId: "your-client-id",
  clientSecret: "your-secret",
  wristbandApplicationVanityDomain: "auth.yourapp.io"
});
```

**Manual override with partial auto-configure for some fields**
```ts
const auth = createWristbandAuth({
  clientId: "your-client-id",
  clientSecret: "your-secret",
  wristbandApplicationVanityDomain: "auth.yourapp.io",
  loginUrl: "https://yourapp.io/auth/login", // Manually override "loginUrl"
  // "redirectUri" will be auto-configured
});
```

**Auto-configure disabled**
```ts
const auth = createWristbandAuth({
  autoConfigureEnabled: false,
  clientId: "your-client-id",
  clientSecret: "your-secret",
  wristbandApplicationVanityDomain: "auth.custom.com",
  // Must manually configure non-auto-configurable fields
  applicationAuthorizationRequestsEnabled: true,
  isApplicationCustomDomainActive: true,
  loginUrl: "https://{tenant_name}.custom.com/auth/login",
  redirectUri: "https://{tenant_name}.custom.com/auth/callback",
});
```

<br>

### discoverWristbandAuth()

This function creates an instance of `WristbandAuth` with eager auto-configuration. Unlike `createWristbandAuth()`, this function immediately fetches and resolves all auto-configuration values from the Wristband SDK Configuration Endpoint during initialization. This is useful when you want to fail fast when auto-configuration is unavailable, or when you need configuration values resolved before making any auth function calls. Manual configuration values take precedence over auto-configured values. It requires auto-configuration, and throws a `WristbandError` with code `auto_configure_disabled` when `autoConfigureEnabled` is `false`.

> [!WARNING]
> NOTE: For CommonJS environments, createWristbandAuth() provides simpler integration since it doesn't require async module initialization patterns.

**Eager auto-configure with error handling**
```ts
try {
  const wristbandAuth = await discoverWristbandAuth({
    clientId: "your-client-id",
    clientSecret: "your-secret",
    wristbandApplicationVanityDomain: "auth.yourapp.io"
  });

  //
  // ...Configuration is now resolved and validated...
  //
} catch (error) {
  console.error('Auto-configuration failed:', error.message);
}
```

<br>

### Running Behind a Reverse Proxy

> [!NOTE]
> Most apps don't need `resolveRequestOrigin`. If you aren't behind a proxy, or your proxy keeps the original `Host` header, there's nothing to set. If your proxy always sets `X-Forwarded-Host`, use `trustProxyHeaders`. Use `resolveRequestOrigin` only when neither fits.

The SDK needs the host and protocol the browser used. It uses them to parse tenant subdomains, to validate return URLs, and to resolve relative redirect URLs in the Web callback.

Behind a reverse proxy, load balancer or CDN, your app receives requests with the proxy's internal host. You have three options:

| Setup | Config |
| ----- | ------ |
| No proxy, or the proxy keeps the original `Host` header | Nothing to set. The SDK reads the `Host` header. |
| The proxy always sets or overwrites `X-Forwarded-Host` | `trustProxyHeaders: true` |
| Any other setup | `resolveRequestOrigin` |

`trustProxyHeaders` has two limits:

- It trusts `X-Forwarded-Host` from any client. If your proxy doesn't overwrite that header, a client can send its own value.
- It only reads `X-Forwarded-Host` and `X-Forwarded-Proto`. It doesn't support the standard `Forwarded` header or a proxy's own headers.

`resolveRequestOrigin` lets you supply the host and protocol yourself. A common case is reusing what your framework already works out. For example, Express reads proxy headers only from the proxy addresses you list in its `trust proxy` setting:

```ts
import express from 'express';
import { createWristbandAuth } from '@wristband/typescript-auth';

const app = express();
// Only trust proxy headers from your proxy's address.
app.set('trust proxy', '10.0.0.1');

export const wristbandAuth = createWristbandAuth({
  clientId: "your-client-id",
  clientSecret: "your-secret",
  wristbandApplicationVanityDomain: "auth.yourapp.io",
  resolveRequestOrigin: (req) => {
    const expressReq = req as express.Request;
    // Express's req.host includes the port; req.hostname doesn't.
    return { host: expressReq.host, protocol: expressReq.protocol };
  },
});
```

The function receives the same request object you pass to `login()`, `callback()` or `logout()`. It's called once per call. It must return:

- `host`: a hostname with an optional port, such as `acme.yourapp.io` or `localhost:3000`.
- `protocol`: `http` or `https`.

Any other value throws a `TypeError`. Setting both `resolveRequestOrigin` and `trustProxyHeaders: true` throws a `TypeError` when the SDK is created.

<br>

## Auth API

> [!NOTE]
> **Example Frameworks**
>
> The examples below use Express for the Node.js signature and Cloudflare Workers for the Web signature. Examples shown only once use Express. See [Framework Examples](#framework-examples) for other frameworks.

### login()

```typescript
// Definition
login(req: NodeRequest, res: NodeResponse, config?: LoginConfig): Promise<string>;
login(request: Request, config?: LoginConfig): Promise<Response>;
// Usage
const loginUrl = await login(req, res); // Node.js signature
const response = await login(request); // Web signature
```

The `login()` function starts the login flow. It determines which domain to use for the Wristband Authorize Endpoint, creates a Login State Cookie, and returns the URL that your Login Endpoint should redirect the user to. The Web signature returns a ready-made 302 `Response` to that URL instead. The same applies to every URL that `login()` and `logout()` return below.

The domain depends on what tenant information is in the request. The tenant can be identified by a tenant custom domain (`tenant_custom_domain` query parameter), a tenant subdomain, or a tenant name (`tenant_name` query parameter). If no tenant can be identified, the SDK falls back to an Application-Level flow by default. See [Which Domains Are Used in the Authorize URL?](#which-domains-are-used-in-the-authorize-url) and [Application-Level Authorization Requests](#application-level-authorization-requests) below for the full details.

The `login()` function can also take optional configuration if your application needs custom behavior:

| LoginConfig Field | Type | Required | Description |
| ----------------- | ---- | -------- | ----------- |
| customState | `Record<string, unknown>` | No | Additional state to save in the Login State Cookie during login. When the callback completes successfully, `callback()` returns this custom state unmodified as `customState` in the callback data. This is useful for carrying application-specific context through the login redirect, such as which flow or action started the login. It must be JSON-serializable. Empty objects are ignored. |
| defaultTenantCustomDomain | string | No | An optional default tenant custom domain to use for the login request in the event the tenant custom domain cannot be found in the query parameters. Useful when most or all users of your application log in through the same tenant custom domain, so they skip tenant discovery. Because it always resolves a tenant, `login()` never starts an Application-Level authorization request or redirects to the Tenant Discovery Page itself. Users can still reach tenant discovery from the Tenant-Level Login Page if that tenant's workflow policies enable the "Change Tenant" link. This value must come from your application, not from the incoming request. The SDK doesn't validate it against your Wristband application. |
| defaultTenantName | string | No | An optional default tenant name to use for the login request in the event the tenant name cannot be found in either the subdomain or query parameters (depending on your subdomain configuration). Useful when most or all users of your application belong to the same tenant, so they skip tenant discovery. Because it always resolves a tenant, `login()` never starts an Application-Level authorization request or redirects to the Tenant Discovery Page itself. Users can still reach tenant discovery from the Tenant-Level Login Page if that tenant's workflow policies enable the "Change Tenant" link. |
| returnUrl | string | No | A URL to send the user to after authentication is completed. This is useful for returning users to the page they were trying to reach before being asked to log in, so they land back where they started instead of on a default page. It is stored in the Login State Cookie and returned as `returnUrl` in the callback data, where your Callback Endpoint can redirect to it. If provided, it takes precedence over the `return_url` query parameter. The value is validated during the callback: relative URLs are resolved against the callback request, and URLs that do not match your application's domain are dropped. See [Return URLs](#return-urls) for more details. |

> [!NOTE]
> Tenant names must be a valid DNS label (letters, digits, and inner hyphens), and tenant custom domains a valid hostname. Other values are ignored, as if they were not provided, so a crafted link like `?tenant_name=evil.com%23` can't redirect users away from Wristband. The same rule applies to `LoginConfig` and `LogoutConfig` values.

#### Which Domains Are Used in the Authorize URL?

The SDK automatically determines the appropriate domain configuration when constructing the Wristband Authorize URL, which your login endpoint will redirect users to during the login flow. The selection follows this precedence order, where the first five options all resolve to a Tenant-Level domain:

1. `tenant_custom_domain` query parameter: If provided, this takes top priority.
2. Tenant subdomain in the URL: Used if your `loginUrl` contains the `{tenant_name}` placeholder and there is a subdomain present in the host.
3. `tenant_name` query parameter: Used if your `loginUrl` does not contain the `{tenant_name}` placeholder.
4. `defaultTenantCustomDomain` in LoginConfig: Used if none of the above are present.
5. `defaultTenantName` in LoginConfig: Used as the final fallback.

If none of these resolve a Tenant-Level domain, what happens next depends on your `applicationAuthorizationRequestsEnabled` configuration:

- **Enabled (default):** The SDK returns a Wristband Authorize Endpoint URL using your application's vanity domain, letting Wristband handle tenant discovery as part of the same authorization flow. See [Application-Level Authorization Requests](#application-level-authorization-requests) below.
- **Disabled:** Instead of the Wristband Authorize Endpoint, the SDK returns the appropriate Application-Level Login (Tenant Discovery) Page URL. This is either the Wristband-hosted page (the default), or the `customApplicationLoginPageUrl` if you configured a URL for self-hosting that page. No Login State Cookie is set in this case.

> [!NOTE]
> The `tenant_custom_domain` query parameter (#1) is validated against the Wristband Tenant Custom Domain Validation API. If the value is not a valid tenant custom domain for your application, it is ignored and skipped over during evaluation, and the SDK continues on to the next entry in the precedence order above.

#### Application-Level Authorization Requests

Wristband accepts OIDC authorization requests through tenant vanity domains (e.g. `https://tenantA-yourapp-yourcompany.us.wristband.dev/api/v1/oauth2/authorize`) and, when Application-Level Authorization Requests are enabled, through your application's vanity domain as well (e.g. `https://yourapp-yourcompany.us.wristband.dev/api/v1/oauth2/authorize`). This gives your application one fixed, static Authorization Endpoint URL, which some third-party platforms and SDKs (e.g. Supabase) require because they can't accommodate dynamic, per-tenant URLs.

This is enabled by default on your Application in the Wristband Dashboard, and the SDK picks up that setting through the `applicationAuthorizationRequestsEnabled` config. In the SDK, it only changes behavior in the one case where `login()` cannot resolve a Tenant-Level domain from the request, such as when a user lands on your Login Endpoint at your application's domain without any tenant information. Instead of returning the Application-Level Login (Tenant Discovery) Page URL, `login()` returns a Wristband Authorize Endpoint URL that uses your application's vanity domain. Your Login Endpoint redirects the user there, and Wristband handles tenant discovery as part of that same authorization flow.

To disable this behavior, set `applicationAuthorizationRequestsEnabled` to `false`. When a Tenant-Level domain cannot be resolved, `login()` will then return the Application-Level Login (Tenant Discovery) Page URL instead, where the user identifies their tenant before being sent back to your Login Endpoint to start a Tenant-Level authorization request.

**Without tenant subdomains**

If your application doesn't use tenant subdomains (i.e., your `loginUrl` does not contain the `{tenant_name}` placeholder), no additional configuration is needed beyond `applicationAuthorizationRequestsEnabled` being `true` (the default). It is set explicitly below for clarity:

```ts
const wristbandAuth = createWristbandAuth({
  wristbandApplicationVanityDomain: "yourapp-yourcompany.us.wristband.dev",
  clientId: "ic6saso5hzdvbnof3bwgccejxy",
  clientSecret: "30e9977124b13037d035be10d727806f",
  loginUrl: "https://yourapp.io/auth/login",
  redirectUri: "https://yourapp.io/auth/callback",
  applicationAuthorizationRequestsEnabled: true,
});
```

**With tenant subdomains**

If your application uses tenant subdomains (i.e., your `loginUrl` contains the `{tenant_name}` placeholder), no additional configuration is needed either. When the SDK needs a non-tenant-specific Login Endpoint URL (see [logout()](#logout) for when this happens), it removes the `{tenant_name}` subdomain from your `loginUrl`. For example, `https://{tenant_name}.yourapp.io/auth/login` becomes `https://yourapp.io/auth/login`. The Login State Cookie is scoped to your root domain (e.g. `.yourapp.io`) in this case, since login and callback can run on different subdomains:

```ts
const wristbandAuth = createWristbandAuth({
  wristbandApplicationVanityDomain: "yourapp-yourcompany.us.wristband.dev",
  clientId: "ic6saso5hzdvbnof3bwgccejxy",
  clientSecret: "30e9977124b13037d035be10d727806f",
  loginUrl: "https://{tenant_name}.yourapp.io/auth/login",
  redirectUri: "https://{tenant_name}.yourapp.io/auth/callback",
  applicationAuthorizationRequestsEnabled: true,
});
```

When a tenant can be resolved, such as when a user navigates directly to a Tenant-Level Login URL (e.g. a bookmarked link), `login()` always proceeds with the standard Tenant-Level flow. This is especially relevant for [Global and Standalone tenants](https://docs.wristband.dev/docs/tenants), which are either excluded from tenant discovery results entirely (Global Tenants) or intended to bypass Application-Level branding altogether (Standalone Tenants). Users of these tenant types should always reach your Login Endpoint with their tenant already resolvable, so this setting has no bearing on their experience.

#### Tenant Name Query Param

If your application does not use tenant subdomains, you can pass the `tenant_name` query parameter to your Login Endpoint, and `login()` will return the appropriate Wristband Authorize Endpoint URL for that tenant.

```sh
GET https://yourapp.io/auth/login?tenant_name=customer01
```

Your AuthConfig would look like the following when creating an SDK instance without any subdomains:

```ts
const wristbandAuth = createWristbandAuth({
  clientId: "ic6saso5hzdvbnof3bwgccejxy",
  clientSecret: "30e9977124b13037d035be10d727806f",
  loginUrl: "https://yourapp.io/auth/login",
  redirectUri: "https://yourapp.io/auth/callback",
  wristbandApplicationVanityDomain: "yourapp-yourcompany.us.wristband.dev",
});
```

#### Tenant Subdomains

If your application uses tenant subdomains, you do not need to pass a query parameter to your Login Endpoint. `login()` parses the tenant subdomain from the host and returns the appropriate Wristband Authorize Endpoint URL for that tenant. To parse the subdomain correctly, the SDK determines your application's root domain from your `loginUrl` by removing the `{tenant_name}` subdomain (e.g. `https://{tenant_name}.yourapp.io/auth/login` gives a root domain of `yourapp.io`).

```sh
GET https://customer01.yourapp.io/auth/login
```

Your AuthConfig would look like the following when creating an SDK instance when using subdomains:

```ts
const wristbandAuth = createWristbandAuth({
  clientId: "ic6saso5hzdvbnof3bwgccejxy",
  clientSecret: "30e9977124b13037d035be10d727806f",
  loginUrl: "https://{tenant_name}.yourapp.io/auth/login",
  redirectUri: "https://{tenant_name}.yourapp.io/auth/callback",
  wristbandApplicationVanityDomain: "yourapp-yourcompany.us.wristband.dev",
});
```

#### Default Tenant Name

For certain use cases, it may be useful to specify a default tenant name in the event that the `login()` function cannot find a tenant name in either the query parameters or in the URL subdomain. You can specify a fallback default tenant name via a `LoginConfig` object:

**Express (Node.js signature):**
```ts
const loginUrl = await wristbandAuth.login(req, res, { defaultTenantName: 'default' });
res.redirect(loginUrl);
```

**Cloudflare Workers (Web signature):**
```ts
return wristbandAuth.login(request, { defaultTenantName: 'default' });
```

#### Tenant Custom Domain Query Param

If your application uses tenant custom domains, you can pass the `tenant_custom_domain` query parameter to your Login Endpoint, and `login()` will return the appropriate Wristband Authorize Endpoint URL using that tenant custom domain.

```sh
GET https://yourapp.io/auth/login?tenant_custom_domain=mytenant.com
```

The tenant custom domain takes precedence over all other possible domains when present. The value is validated against the Wristband Tenant Custom Domain Validation API. If it is not a valid tenant custom domain for your application, it is ignored, and the SDK continues on to the next entry in the precedence order.

#### Default Tenant Custom Domain

For certain use cases, it may be useful to specify a default tenant custom domain in the event that the `login()` function cannot find a tenant custom domain in the query parameters. You can specify a fallback default tenant custom domain via a `LoginConfig` object:

**Express (Node.js signature):**
```ts
const loginUrl = await wristbandAuth.login(req, res, { defaultTenantCustomDomain: 'mytenant.com' });
res.redirect(loginUrl);
```

**Cloudflare Workers (Web signature):**
```ts
return wristbandAuth.login(request, { defaultTenantCustomDomain: 'mytenant.com' });
```

The default tenant custom domain takes precedence over all other possible domain configurations when present except for the case where the `tenant_custom_domain` query parameter exists in the request.

#### Custom State

Before your Login Endpoint redirects to Wristband, it will create a Login State Cookie to cache all necessary data required in the Callback Endpoint to complete any auth requests. You can inject additional state into that cookie via a `LoginConfig` object:

**Express (Node.js signature):**
```ts
const loginUrl = await wristbandAuth.login(req, res, { customState: { test: 'abc' } });
res.redirect(loginUrl);
```

**Cloudflare Workers (Web signature):**
```ts
return wristbandAuth.login(request, { customState: { test: 'abc' } });
```

> [!WARNING]
> Injecting custom state is an advanced feature, and it is recommended to use `customState` sparingly. Most applications may not need it at all. The max cookie size is 4kB, including the cookie's name and attributes. `login()` throws a `TypeError` if the Login State Cookie would exceed it, or if `customState` is not JSON-serializable.

#### Login Hints

Wristband will redirect to your Login Endpoint for workflows like Application-Level Login (Tenant Discovery) and can pass the `login_hint` query parameter as part of the redirect request:

```sh
GET https://customer01.yourapp.io/auth/login?login_hint=user@wristband.dev
```

If Wristband passes this parameter, it will be appended as part of the redirect request to the Wristband Authorize Endpoint. Typically, the email form field on the Tenant-Level Login page is pre-filled when a user has previously entered their email on the Wristband-hosted Application-Level Login Page. If you self-host that page, your page must pass the `login_hint` query parameter to your Login Endpoint itself.

#### IDP Hints

If you want to bypass the Wristband-hosted Tenant Login Page entirely and send users directly to a specific identity provider's login page, you can pass the `idp_hint` query parameter to your Login Endpoint:

```sh
GET https://customer01.yourapp.io/auth/login?idp_hint=google
```

The value should be the `name` field of an identity provider that is currently enabled for the tenant. When Wristband receives this hint, it checks if the provided IdP name matches an enabled identity provider for that tenant:

- **Matching external IdP (e.g. `google`):** Wristband skips the Tenant Login Page entirely and redirects the user straight to that external IdP's login page (e.g. Google's login page).
- **Wristband IdP name:** Wristband displays the Tenant Login Page but shows only the Wristband email-based login form, hiding any external IdP buttons.
- **Unrecognized or invalid value:** Wristband ignores the hint and displays the Tenant Login Page as normal.

This is useful when your application already knows which identity provider a user should authenticate with, allowing you to skip the IdP selection step entirely and provide a more seamless login experience.

#### Return URLs

It is possible that users will try to access a location within your application that is not some default landing page. In those cases, they would expect to immediately land back at that desired location after logging in. This is a better experience for the user, especially in cases where they have application URLs bookmarked for convenience.

Given that your frontend will redirect users to your Login Endpoint, you can either include it in your Login Config:

**Express (Node.js signature):**
```ts
const loginUrl = await wristbandAuth.login(req, res, { returnUrl: 'https://customer01.yourapp.io/settings/profile' });
res.redirect(loginUrl);
```

**Cloudflare Workers (Web signature):**
```ts
return wristbandAuth.login(request, { returnUrl: 'https://customer01.yourapp.io/settings/profile' });
```

...or you can pass a `return_url` query parameter when redirecting to your Login Endpoint:

```sh
GET https://customer01.yourapp.io/auth/login?return_url=https://customer01.yourapp.io/settings/profile
```

The return URL is stored in the Login State Cookie, and it is available to you in your Callback Endpoint after the SDK's `callback()` method is done executing. You can choose to send users to that return URL (if necessary). The Login Config takes precedence over the query parameter in the event a value is provided for both.

##### Return URL Validation

Return URLs are validated in `callback()` before they reach `callbackData.returnUrl`, which prevents open redirects. A return URL is kept only when:

- it resolves (relative paths against the request origin) to the same protocol as the request, and
- its hostname is the request's hostname, or your root domain when using tenant subdomains.

When using tenant subdomains with application-level authorization requests enabled, a return URL on the bare root domain (`https://yourapp.io/settings`) is rewritten to the tenant's subdomain (`https://acme.yourapp.io/settings`). Invalid values are dropped silently, so always have a default destination. Valid values are returned as they were given, so a relative path stays relative and the browser resolves it against your public origin, even behind a reverse proxy.

##### Return URL Preservation During Tenant Discovery

When the `login()` method cannot resolve a Tenant-Level domain from the request (via subdomain, query parameters, or defaults), what happens next depends on your `applicationAuthorizationRequestsEnabled` configuration:

- **Enabled (default):** The SDK returns a Wristband Authorize Endpoint URL, and the return URL is preserved as part of the Login State Cookie for that request, the same way it is for a resolvable Tenant-Level login. No additional propagation step through a Tenant Discovery Page is required.
- **Disabled:** The SDK returns the `customApplicationLoginPageUrl` if one is set, or the Application-Level Login (Tenant Discovery) Page URL otherwise. Any return URL is passed along in the `state` query parameter of that redirect. After the user completes Tenant Discovery, Wristband redirects back to your Login Endpoint with the same `state` query parameter. To preserve the return URL, read it from `state` and pass it to `login()` through `LoginConfig`:

**Express (Node.js signature):**
```ts
app.get('/auth/login', async (req, res) => {
  // After Tenant Discovery, Wristband sends the return URL back in the `state` query parameter, if set.
  const returnUrl = typeof req.query.state === 'string' ? req.query.state : undefined;
  const loginUrl = await wristbandAuth.login(req, res, { returnUrl });
  res.redirect(loginUrl);
});
```

**Cloudflare Workers (Web signature):**
```ts
// Login Endpoint - Route path can be whatever you prefer
export async function loginEndpoint(request: Request): Promise<Response> {
  // After Tenant Discovery, Wristband sends the return URL back in the `state` query parameter, if set.
  const returnUrl = new URL(request.url).searchParams.get('state') ?? undefined;
  return wristbandAuth.login(request, { returnUrl });
}
```

> [!NOTE]
> The `state` query parameter is limited to 512 characters. If the return URL is longer than that, it is dropped and the login flow continues without it.

<br>

### callback()

```typescript
// Definition
callback(req: NodeRequest, res: NodeResponse): Promise<NodeCallbackResult>;
callback<R extends Request>(request: R, resolveRedirectUrl: (request: R, data: CallbackData) => string | Promise<string>): Promise<WebCallbackResult>;
// Usage
const callbackResult = await callback(req, res); // Node.js signature
const webCallbackResult = await callback(request, (req, data) => data.returnUrl ?? '/'); // Web signature
```

After a user authenticates on the Tenant-Level Login Page, Wristband will redirect to your Callback Endpoint with an authorization code which can be used to exchange for an access token. It will also pass the state parameter that was generated during the Login Endpoint.

```sh
GET https://customer01.yourapp.io/auth/callback?state=f983yr893hf89ewn0idjw8e9f&code=shcsh90jf9wc09j9w0jewc
```

The SDK will validate that the incoming state matches the Login State Cookie, and then it will call the Wristband Token Endpoint to exchange the authorization code for JWTs. Lastly, it will call the Wristband Userinfo Endpoint to get any user data as specified by the `scopes` in your SDK configuration. The Login State Cookie is cleared on every outcome. On Node this includes errors: the cookie deletion and no-cache headers are written to `res` before the error is thrown.

The Node signature returns a `NodeCallbackResult`:

| NodeCallbackResult Field | Type | Description |
| ------------------------ | ---- | ----------- |
| callbackData | CallbackData or `undefined` | The callback data received after authentication (`'completed'` result only). |
| reason | CallbackFailureReason or `undefined` | The reason why the callback did not complete successfully (`'redirect_required'` only). |
| redirectUrl | string or `undefined` | The URL that the user should be redirected to (`'redirect_required'` only). For some edge cases, the SDK requires a redirect to restart the login flow. When this happens, your Callback Endpoint should immediately redirect the user to this URL as-is, without creating a session or doing any other processing. |
| type | CallbackResultType | String literal representing the end result of callback execution.<br><br> Possible values: `'completed'` or `'redirect_required'`. |

<br>

The Web signature returns a `WebCallbackResult`. Instead of `redirectUrl`, both outcomes include a ready-made 302 `response`:

| WebCallbackResult Field | Type | Description |
| ----------------------- | ---- | ----------- |
| callbackData | CallbackData or `undefined` | The callback data received after authentication (`'completed'` result only). |
| reason | CallbackFailureReason or `undefined` | The reason why the callback did not complete successfully (`'redirect_required'` only). |
| response | `Response` | A 302 redirect with the Login State Cookie already cleared. On `'completed'`, it redirects to the URL returned by `resolveRedirectUrl` (an absolute URL, or a path resolved against the request origin). On `'redirect_required'`, it redirects to your Login Endpoint, and `resolveRedirectUrl` is not called. |
| type | CallbackResultType | String literal representing the end result of callback execution.<br><br> Possible values: `'completed'` or `'redirect_required'`. |

<br>

The `CallbackResultType` can be one of the following string literal values:

| CallbackResultType | Description |
| ------------------ | ----------- |
| `'completed'` | Indicates that the callback is successfully completed and data is available for creating a session. |
| `'redirect_required'` | Indicates that a redirect to the login endpoint is required. |

<br>

When the callback returns a `'redirect_required'` result, the `reason` field indicates why the callback failed:

| CallbackFailureReason | Description |
| --------------------- | ----------- |
| `'missing_login_state'` | Login state cookie was not found (cookie expired or bookmarked callback URL). |
| `'invalid_login_state'` | Login state validation failed (possible CSRF attack or cookie tampering). |
| `'login_required'` | Wristband returned a login_required error (session expired or max_age elapsed). |
| `'invalid_grant'` | Authorization code was invalid, expired, or already used. |

<br>

When the callback returns a `'completed'` result, all of the token and userinfo data also gets returned. This enables your application to create an application session for the user and then redirect them back into your application. The `CallbackData` is defined as follows:

| CallbackData Field | Type | Description |
| ------------------ | ---- | ----------- |
| accessToken | string | The access token that can be used for accessing Wristband APIs as well as protecting your application's backend APIs. |
| customState | `Record<string, unknown>` or `undefined` | If you injected custom state into the Login State Cookie during the Login Endpoint for the current auth request, then that same custom state will be returned in this field. |
| expiresAt | number | The absolute expiration time of the access token in milliseconds since the Unix epoch. The `tokenExpirationBuffer` SDK configuration is accounted for in this value. |
| expiresIn | number | The duration from the current time until the access token is expired (in seconds). The `tokenExpirationBuffer` SDK configuration is accounted for in this value. |
| idToken | string | The ID token uniquely identifies the user that is authenticating and contains claim data about the user. |
| refreshToken | string or `undefined` | The refresh token that renews expired access tokens with Wristband, maintaining continuous access to services. It is `undefined` if the Refresh Token grant type is disabled on your Wristband OAuth2 Client, or if the `offline_access` scope was not requested. |
| returnUrl | string or `undefined` | The return URL that was provided during login, either through the `return_url` query parameter or `LoginConfig.returnUrl`. After creating the session, your Callback Endpoint can redirect the user here so they land back on the page they originally tried to access. The value is validated before being returned (see [Return URL Validation](#return-url-validation)). It is `undefined` if no return URL was provided or if it failed validation, in which case your Callback Endpoint should redirect to a default page instead. |
| tenantCustomDomain | string or `undefined` | The tenant custom domain for the tenant that the user belongs to. It is only present if a tenant custom domain was used during authentication. |
| tenantName | string | The name of the tenant the user belongs to. |
| userinfo | `UserInfo` | Data for the current user retrieved from the Wristband Userinfo Endpoint. The data returned in this object follows the format laid out in the [Wristband Userinfo Endpoint documentation](https://docs.wristband.dev/reference/userinfov1). The exact fields that get returned are based on the scopes you configured in the SDK. |

The `UserInfo` type is defined as follows:

| UserInfo Field | Type | Always Returned | Description |
| -------------- | ---- | --------------- | ----------- |
| userId | string | Yes | ID of the user (mapped from "sub" claim). |
| tenantId | string | Yes | ID of the tenant that the user belongs to (mapped from "tnt_id" claim). |
| applicationId | string | Yes | ID of the application that the user belongs to (mapped from "app_id" claim). |
| identityProviderName | string | Yes | Name of the identity provider (mapped from "idp_name" claim). |
| fullName | string or `undefined` | No | End-User's full name in displayable form (mapped from "name" claim; requires `profile` scope). |
| givenName | string or `undefined` | No | Given name(s) or first name(s) of the End-User (requires `profile` scope). |
| familyName | string or `undefined` | No | Surname(s) or last name(s) of the End-User (requires `profile` scope). |
| middleName | string or `undefined` | No | Middle name(s) of the End-User (requires `profile` scope). |
| nickname | string or `undefined` | No | Casual name of the End-User (requires `profile` scope). |
| displayName | string or `undefined` | No | Shorthand name by which the End-User wishes to be referred (requires `profile` scope). |
| pictureUrl | string or `undefined` | No | URL of the End-User's profile picture (requires `profile` scope). |
| email | string or `undefined` | No | End-User's preferred email address (requires `email` scope). |
| emailVerified | boolean or `undefined` | No | True if the End-User's email address has been verified (requires `email` scope). |
| gender | string or `undefined` | No | End-User's gender (requires `profile` scope). |
| birthdate | string or `undefined` | No | End-User's birthday in YYYY-MM-DD format (requires `profile` scope). |
| timeZone | string or `undefined` | No | End-User's time zone (requires `profile` scope). |
| locale | string or `undefined` | No | End-User's locale as BCP47 language tag, e.g., "en-US" (requires `profile` scope). |
| phoneNumber | string or `undefined` | No | End-User's telephone number in E.164 format (requires `phone` scope). |
| phoneNumberVerified | boolean or `undefined` | No | True if the End-User's phone number has been verified (requires `phone` scope). |
| updatedAt | number or `undefined` | No | Time the End-User's information was last updated as Unix timestamp (requires `profile` scope). |
| roles | `UserInfoRole[]` or `undefined` | No | The roles assigned to the user (requires `roles` scope). |
| customClaims | `Record<string, unknown>` or `undefined` | No | Object containing any configured custom claims. |

The `UserInfoRole` type is defined as follows:

| UserInfoRole Field | Type | Description |
| ------------------ | ---- | ----------- |
| id | string | Globally unique ID of the role. |
| name | string | The role name (e.g., "app:app-name:admin"). |
| displayName | string | The human-readable display name for the role. |

<br>

#### Redirect Responses

There are certain scenarios where, instead of callback data, the SDK returns a redirect URL. The following are edge cases where this occurs:

- The Login State Cookie is missing by the time Wristband redirects back to the Callback Endpoint.
- The `state` query parameter sent from Wristband to your Callback Endpoint does not match the Login State Cookie.
- Wristband sends a `login_required` error to your Callback Endpoint via the `error` query parameter.
- The authorization code is invalid or expired when exchanging it for tokens (`invalid_grant`).

In all of these cases, the redirect URL points back to your Login Endpoint for the same tenant, so a new login can start. If your application uses tenant subdomains, the tenant subdomain is used in the URL. Otherwise, the tenant is passed via the `tenant_name` query parameter. If a tenant custom domain was used, it is included via the `tenant_custom_domain` query parameter. The result also includes a `reason` field indicating which case occurred.

In these events, your application should redirect the user to that location: `redirectUrl` on Node, or return the ready-made `response` on Web.

#### Error Parameters

Certain edge cases are possible where Wristband encounters an error during the processing of an auth request. These are the following query parameters that are sent for those cases to your Callback Endpoint:

| Query Parameter | Description |
| --------------- | ----------- |
| error | Indicates an error that occurred during the Login Workflow. |
| error_description | A human-readable description or explanation of the error to help diagnose and resolve issues more effectively. |

```sh
GET https://customer01.yourapp.io/auth/callback?state=f983yr893hf89ewn0idjw8e9f&error=login_required&error_description=User%20must%20re-authenticate%20because%20the%20specified%20max_age%20value%20has%20elapsed
```

The error types that get automatically resolved in the SDK are:

| Error | Description |
| ----- | ----------- |
| login_required | Indicates that the user needs to log in to continue. This error can occur in scenarios where the user's session has expired, the user is not currently authenticated, or Wristband requires the user to explicitly log in again for security reasons. |

For all other error types, the SDK will throw a `WristbandError` object (containing the error and description) that your application can catch and handle. Typically, errors come from SDK configuration issues during development that should be addressed before release to production.

<br>

### logout()

```typescript
// Definition
logout(req: NodeRequest, res: NodeResponse, config?: LogoutConfig): Promise<string>;
logout(request: Request, config?: LogoutConfig): Promise<Response>;
// Usage
const logoutUrl = await logout(req, res, { refreshToken: '98yht308hf902hc90wh09' }); // Node.js signature
const response = await logout(request, { refreshToken: '98yht308hf902hc90wh09' }); // Web signature
```

When users of your application are ready to log out and/or their application session expires, your frontend should redirect the user to your Logout Endpoint.

```sh
GET https://customer01.yourapp.io/auth/logout
```

If your application created a session, it should destroy it before invoking the `logout()` function. This function can also take an optional `LogoutConfig` argument:

| LogoutConfig Field | Type | Required | Description |
| ------------------ | ---- | -------- | ----------- |
| redirectUrl | string | No | Optional URL that Wristband redirects to after it finishes ending the user's authentication session on Wristband's side. This does not end your application's own session, which your app must clear itself. If a Tenant-Level domain cannot be determined during `logout()`, the SDK returns this URL. If no `redirectUrl` is set in that case, the SDK returns your Login Endpoint URL (with the `{tenant_name}` subdomain removed if your `loginUrl` contains it), or the Application-Level Login Page URL when `applicationAuthorizationRequestsEnabled` is `false`. |
| refreshToken | string | No | The refresh token to revoke during logout. Always pass this if your application uses refresh tokens, so the token can't be used to get new access tokens after the user logs out. A failed revocation doesn't block logout. |
| state | string | No | Optional value that will be appended as a query parameter to the resolved logout URL, if provided. Maximum length of 512 characters; longer values throw a `TypeError`. |
| tenantCustomDomain | string | No | The tenant custom domain of the tenant the user belongs to, if that tenant has one. When set, `logout()` uses it to build the Tenant-Level Logout URL, and it takes priority over every other way of determining the tenant domain. This value must come from your application, not from the incoming request. The SDK doesn't validate it against your Wristband application. |
| tenantName | string | No | The name of the tenant the user belongs to. When set, `logout()` uses it to build the Tenant-Level Logout URL. It takes priority over the `tenant_custom_domain` query parameter and the tenant name resolved from the request, but not over `LogoutConfig.tenantCustomDomain`. |

#### Which Domains Are Used in the Logout URL?

The SDK automatically determines the appropriate domain configuration when constructing the Wristband Logout URL, which your Logout Endpoint will redirect users to during the logout flow. The selection follows this precedence order, where the first five options all resolve to a Tenant-Level domain:

1. `tenantCustomDomain` in LogoutConfig: If provided, this takes top priority.
2. `tenantName` in LogoutConfig: This takes the next priority if `tenantCustomDomain` is not present.
3. `tenant_custom_domain` query parameter: Evaluated if present and there is also no LogoutConfig provided for either `tenantCustomDomain` or `tenantName`.
4. Tenant subdomain in the URL: Used if none of the above are present, your `loginUrl` contains the `{tenant_name}` placeholder, and the subdomain is present in the host.
5. `tenant_name` query parameter: Used if none of the above are present and your `loginUrl` does not contain the `{tenant_name}` placeholder.

If none of these resolve a Tenant-Level domain, the SDK checks whether a `redirectUrl` was provided in `LogoutConfig`. If so, it is returned immediately as the destination, with no Wristband Logout Endpoint URL constructed.

When `redirectUrl` is not provided, what happens depends on your `applicationAuthorizationRequestsEnabled` configuration:

- **Enabled (default):** The SDK returns your application's own Login Endpoint URL to start a new Application-Level authorization flow. If your `loginUrl` contains the `{tenant_name}` placeholder, the SDK removes the `{tenant_name}` subdomain first (e.g. `https://{tenant_name}.yourapp.io/auth/login` becomes `https://yourapp.io/auth/login`). Otherwise, it returns the `loginUrl` as is.
- **Disabled:** The SDK returns the Application-Level Login (Tenant Discovery) Page URL. This is either the Wristband-hosted page (the default), or the `customApplicationLoginPageUrl` if you configured a URL for self-hosting that page.

> [!NOTE]
> The `tenant_custom_domain` query parameter (#3) is validated against the Wristband Tenant Custom Domain Validation API. If the value is not a valid tenant custom domain for your application, it is ignored and skipped over during evaluation, and the SDK continues on to the next entry in the precedence order above.

#### Revoking Refresh Tokens

If your application requested refresh tokens during the Login Workflow (via the `offline_access` scope), it is crucial to revoke the user's access to that refresh token when logging out. Otherwise, the refresh token would still be valid and able to refresh new access tokens. You should pass the refresh token into the LogoutConfig when invoking the `logout()` function, and the SDK will call to the [Wristband Revoke Token Endpoint](https://docs.wristband.dev/reference/revokev1) automatically.

#### Resolving Tenant Domains

Much like the Login Endpoint, Wristband requires your application specify a Tenant-Level domain when redirecting to the [Wristband Logout Endpoint](https://docs.wristband.dev/reference/logoutv1). If your application does not utilize tenant subdomains, then you can either explicitly pass it into the LogoutConfig:

**Express (Node.js signature):**
```ts
const logoutUrl = await wristbandAuth.logout(req, res, { refreshToken: '98yht308hf902hc90wh09', tenantName: 'customer01' });
res.redirect(logoutUrl);
```

**Cloudflare Workers (Web signature):**
```ts
return wristbandAuth.logout(request, { refreshToken: '98yht308hf902hc90wh09', tenantName: 'customer01' });
```

...or you can alternatively pass the `tenant_name` query parameter in your redirect request to Logout Endpoint:

```ts
//
// Logout Request URL -> "https://yourapp.io/auth/logout?tenant_name=customer01"
//
const logoutUrl = await wristbandAuth.logout(req, res, { refreshToken: '98yht308hf902hc90wh09' });
res.redirect(logoutUrl);
```

If your application uses tenant subdomains, then passing the `tenantName` field to the LogoutConfig is not required since the SDK will automatically parse the subdomain from the URL as long as your `loginUrl` contains the `{tenant_name}` placeholder.

#### Tenant Custom Domains

If you have a tenant that relies on a tenant custom domain, then you can either explicitly pass it into the LogoutConfig:

```ts
const logoutUrl = await wristbandAuth.logout(req, res, { refreshToken: '98yht308hf902hc90wh09', tenantCustomDomain: 'mytenant.com' });
res.redirect(logoutUrl);
```

...or you can alternatively pass the `tenant_custom_domain` query parameter in your redirect request to Logout Endpoint:

```ts
//
// Logout Request URL -> "https://yourapp.io/auth/logout?tenant_custom_domain=customer01.com"
//
const logoutUrl = await wristbandAuth.logout(req, res, { refreshToken: '98yht308hf902hc90wh09' });
res.redirect(logoutUrl);
```

If your application supports a mixture of tenants that use tenant subdomains and tenant custom domains, then you should consider passing both the tenant names and tenant custom domains (either via LogoutConfig or by query parameters) to ensure all use cases are handled by the SDK.

**Pass tenant names and custom domains in LogoutConfig**
```ts
const { refreshToken, tenantCustomDomain, tenantName } = session;

const logoutUrl = await wristbandAuth.logout(req, res, { refreshToken, tenantCustomDomain, tenantName });
res.redirect(logoutUrl);
```

**Pass tenant names and custom domains in query params**
```ts
//
// Logout Request URL -> "https://yourapp.io/auth/logout?tenant_custom_domain=customer01.com&tenant_name=customer01"
//
const { refreshToken } = session;

const logoutUrl = await wristbandAuth.logout(req, res, { refreshToken });
res.redirect(logoutUrl);
```

#### Preserving State After Logout

The `state` field in the `LogoutConfig` allows you to preserve application state through the logout flow.

```ts
const logoutUrl = await wristbandAuth.logout(req, res, {
  refreshToken: '98yht308hf902hc90wh09',
  state: 'user_initiated_logout',
  tenantName: 'customer01'
});
res.redirect(logoutUrl);
```

The `state` value gets appended as a query parameter to the Wristband Logout Endpoint URL:

```sh
https://customer01.auth.yourapp.io/api/v1/logout?client_id=123&state=user_initiated_logout
```

After logout completes, Wristband will redirect to your configured redirect URL (either your Login Endpoint by default, or a custom logout redirect URL if configured) with the `state` parameter included:

```sh
https://yourapp.io/auth/login?tenant_name=customer01&state=user_initiated_logout
```

This is useful for tracking logout context, displaying post-logout messages, or handling different logout scenarios. The `state` value is limited to 512 characters and will be URL-encoded automatically.

#### Custom Logout Redirect URL

Some applications might require the ability to land on a different page besides the Login Page after logging a user out. You can add the `redirectUrl` field to the LogoutConfig, and doing so will tell Wristband to redirect to that location after it finishes processing the logout request on Wristband's side. The URL must first be registered in your Wristband application's settings before Wristband will redirect to it.

```ts
const logoutConfig = {
  redirectUrl: 'https://custom-logout.com',
  refreshToken: '98yht308hf902hc90wh09',
  tenantName: 'customer01'
};
const logoutUrl = await wristbandAuth.logout(req, res, logoutConfig);
res.redirect(logoutUrl);
```

<br>

### refreshTokenIfExpired()

```typescript
// Definition
refreshTokenIfExpired(refreshToken: string, expiresAt: number): Promise<TokenData | null>;
// Usage
const tokenData = await refreshTokenIfExpired('98yht308hf902hc90wh09', 1710707503788);
```

If your application is using access tokens generated by Wristband either to make API calls to Wristband or to protect other backend APIs, then your application needs to ensure that access tokens don't expire until the user's session ends. You can use the refresh token to generate new access tokens.

| Argument | Type | Required | Description |
| -------- | ---- | -------- | ----------- |
| expiresAt | number | Yes | Unix timestamp in milliseconds at which the token expires. |
| refreshToken | string | Yes | The refresh token used to send to Wristband when access tokens expire in order to receive new tokens. |

If the `refreshTokenIfExpired()` function finds that your token has not expired yet, it will return `null` as the value, which means your app can simply continue forward as usual.

The `TokenData` is defined as follows:

| TokenData Field | Type | Description |
| --------------- | ---- | ----------- |
| accessToken | string | The access token that can be used for accessing Wristband APIs as well as protecting your application's backend APIs. |
| expiresAt | number | The absolute expiration time of the access token in milliseconds since the Unix epoch. The `tokenExpirationBuffer` SDK configuration is accounted for in this value. |
| expiresIn | number | The duration from the current time until the access token is expired (in seconds). The `tokenExpirationBuffer` SDK configuration is accounted for in this value. |
| idToken | string | The ID token uniquely identifies the user that is authenticating and contains claim data about the user. |
| refreshToken | string or `undefined` | The refresh token that renews expired access tokens with Wristband, maintaining continuous access to services. |

It throws a `WristbandError` with code `invalid_refresh_token` when Wristband rejects the refresh token (the user must log in again), or `unexpected_error` after transient failures are retried.

<br>

### getResolvedConfig()

```typescript
// Definition
getResolvedConfig(): Promise<ResolvedAuthConfig>;
// Usage
const { loginUrl } = await getResolvedConfig();
```

Returns the SDK configuration as the SDK resolved it. It's useful in two cases:

- **Debugging:** see the exact values the SDK is using, including the ones auto-configuration fetched from Wristband. For example, log them at startup to confirm your `loginUrl` and `redirectUri`. The result contains no secrets, so it's safe to log.
- **Your own code that needs config values:** for example, a middleware or framework integration that redirects to your Login Endpoint can read `loginUrl` here, even when it comes from auto-configuration.

Values you set manually come back as you set them. With auto-configuration, the auto-configurable values you didn't set come from Wristband. All other values you didn't set come back with their defaults.

It leaves out `clientSecret` and `loginStateSecret`. It also leaves out `resolveRequestOrigin`, since it's a function. The returned object is frozen, so its fields can't be changed. The `scopes` array is a copy, so changing it doesn't affect the SDK.

| ResolvedAuthConfig Field | Type |
| ------------------------ | ---- |
| applicationAuthorizationRequestsEnabled | boolean |
| autoConfigureEnabled | boolean |
| clientId | string |
| customApplicationLoginPageUrl | string |
| dangerouslyDisableSecureCookies | boolean |
| isApplicationCustomDomainActive | boolean |
| loginUrl | string |
| redirectUri | string |
| scopes | string[] |
| tokenExpirationBuffer | number |
| trustProxyHeaders | boolean |
| wristbandApplicationVanityDomain | string |

See [Auth Configuration Options](#auth-configuration-options) for what each field means.

With auto-configuration, the first call fetches the configuration from Wristband if any auto-configurable value wasn't set manually. It doesn't fetch again if the configuration was already fetched (for example, by `discoverWristbandAuth()`). It throws a `WristbandError` with code `sdk_configuration_failed` or `sdk_configuration_invalid` when auto-configuration fails.

<br>

## Session Management

This SDK doesn't manage sessions. The examples in this README use [@wristband/typescript-session](https://github.com/wristband-dev/typescript-session) for encrypted cookie-based sessions (see [2) Set Up Session Management](#2-set-up-session-management)). Its README covers the full session API.

### CSRF Protection

CSRF (Cross-Site Request Forgery) protection is optional. It checks that a request to a session-protected API came from your own frontend, following the [Synchronizer Token Pattern](https://docs.wristband.dev/docs/csrf-protection-for-backend-servers).

Session cookies use `sameSite: 'Lax'` by default, which is enough in most cases. Turn on CSRF protection if you use `sameSite: 'None'`, or want an extra layer of protection.

When it's on, `@wristband/typescript-session` stores a CSRF token in two places when the session is saved:

- The encrypted session cookie, as `session.csrfToken`.
- A separate `CSRF-TOKEN` cookie that your frontend's JavaScript can read.

Your frontend copies the token from the `CSRF-TOKEN` cookie into an `X-CSRF-TOKEN` request header. Your API middleware compares the header with `session.csrfToken`, and rejects the request with a 403 when they don't match. Another site can't read your cookies, so it can't send a matching header.

#### Enabling CSRF Protection

Turn it on in your session options:

```typescript
// src/wristband.ts
const sessionOptions = {
  secrets: 'dummyval-b5c1-463a-812c-0d8db87c0ec5', // 32+ character secret
  maxAge: 3600, // 1 hour in seconds
  enableCsrfProtection: true,
};
```

Then add the check to your API middleware from [Session-Based Authentication for APIs](#session-based-authentication-for-apis), right after the `isAuthenticated` check. Compare the tokens in constant time, so response timing reveals nothing about the session's token.

**Express (Node.js signature):**
```typescript
// src/wristband.ts (continued)
import { timingSafeEqual } from 'node:crypto';

/**
 * Compares the CSRF header with the session's CSRF token in constant time.
 */
function isValidCsrf(headerToken, sessionToken) {
  if (typeof headerToken !== 'string' || !sessionToken) {
    return false;
  }
  const received = Buffer.from(headerToken);
  const expected = Buffer.from(sessionToken);
  return received.length === expected.length && timingSafeEqual(received, expected);
}

export async function requireWristbandAuth(req, res, next) {
  if (!req.session.isAuthenticated) {
    return res.status(401).send();
  }

  if (sessionOptions.enableCsrfProtection && !isValidCsrf(req.get('X-CSRF-TOKEN'), req.session.csrfToken)) {
    return res.status(403).send();
  }

  // ...token refresh and session save, as in Session-Based Authentication for APIs
}
```

**Cloudflare Workers (Web signature):**
```typescript
// src/wristband.ts (continued)
const textEncoder = new TextEncoder();
let csrfCompareKey: Promise<CryptoKey> | undefined;

/**
 * Compares the CSRF header with the session's CSRF token. Both values are signed with a random key, then the
 * signatures are compared. Response timing then reveals nothing about the session's token. Uses only Web Crypto,
 * so it runs on any runtime with Web Standard APIs.
 */
async function isValidCsrf(headerToken: string | null, sessionToken: string | undefined): Promise<boolean> {
  if (!headerToken || !sessionToken) {
    return false;
  }
  // Created on first use: Workers don't allow generating random values at module scope.
  csrfCompareKey ??= crypto.subtle.generateKey({ name: 'HMAC', hash: 'SHA-256' }, false, ['sign']) as Promise<CryptoKey>;
  const key = await csrfCompareKey;
  const [received, expected] = await Promise.all([
    crypto.subtle.sign('HMAC', key, textEncoder.encode(headerToken)),
    crypto.subtle.sign('HMAC', key, textEncoder.encode(sessionToken)),
  ]);
  const receivedBytes = new Uint8Array(received);
  const expectedBytes = new Uint8Array(expected);
  return receivedBytes.every((byte, i) => byte === expectedBytes[i]);
}

export async function requireWristbandAuth(request: Request): Promise<AuthResult> {
  const session = await getRequestSession(request);
  if (!session.isAuthenticated) {
    return { failureResponse: new Response(null, { status: 401 }) };
  }

  if (sessionOptions.enableCsrfProtection && !(await isValidCsrf(request.headers.get('X-CSRF-TOKEN'), session.csrfToken))) {
    return { failureResponse: new Response(null, { status: 403 }) };
  }

  // ...token refresh, as in Session-Based Authentication for APIs
}
```

> [!NOTE]
> Only add the check to API middleware. A browser loading a page sends no custom headers, so the middleware from [Session-Based Authentication for Pages](#session-based-authentication-for-pages) must not check CSRF.

#### Frontend Implementation

Send the token on every call to a session-protected API:

```typescript
// Read the CSRF token from the CSRF cookie.
const csrfToken = document.cookie
  .split('; ')
  .find((row) => row.startsWith('CSRF-TOKEN='))
  ?.split('=')[1];

fetch('/api/hello-world', {
  method: 'POST',
  headers: { 'X-CSRF-TOKEN': csrfToken ?? '' },
  credentials: 'include',
});
```

<br>

## Login State Cookies

- Named `login#{state}#{createdAt}`, `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` (unless disabled), 1 hour `Max-Age`.
- At most 3 at a time (for concurrent logins in multiple tabs); the oldest is removed.
- Scoped to `.{rootDomain}` when using tenant subdomains with application-level authorization requests enabled, since login and callback can run on different subdomains.
- Encrypted with AES-256-GCM using `loginStateSecret` (or `clientSecret`).

<br>

## Errors

| Error | Description |
| ----- | ----------- |
| `WristbandError` | Wristband or configuration errors. Fields: `code`, `errorDescription`, `originalError`. Codes include `invalid_refresh_token`, `unexpected_error`, `missing_tenant_name`, `missing_tenant_subdomain`, `sdk_configuration_failed`, `sdk_configuration_invalid`, `auto_configure_disabled` (from `discoverWristbandAuth()`), and OAuth error codes returned by Wristband. |
| `TypeError` | Invalid configuration or arguments. See the full list below. |

A `TypeError` is thrown for:

- An invalid config passed to `createWristbandAuth()` or `discoverWristbandAuth()`. For example, a missing required value, a URL that isn't absolute, or a misplaced `{tenant_name}` placeholder.
- An unsupported request object, or a Node.js request passed without a response.
- Duplicate or malformed query parameters, including a missing or invalid `state` or `code` in the callback request.
- A `customState` that isn't JSON-serializable, or that makes the Login State Cookie larger than 4kB.
- A `resolveRedirectUrl` that isn't a function, or that returns an empty URL.
- A `LogoutConfig.state` longer than 512 characters.
- An invalid `refreshToken` or `expiresAt` passed to `refreshTokenIfExpired()`.

Every other failure, including network errors and invalid responses from Wristband, is reported as a `WristbandError` with code `unexpected_error` and the cause in `originalError`. `instanceof WristbandError` works even when your code and an adapter load different builds (ESM and CommonJS) of this package.

Calls to Wristband are made up to 3 times in total on network errors and 5xx responses. The SDK waits 100ms before the first retry, and doubles the wait after each retry. 4xx responses are not retried.

<br>

## Development

Requires Node.js 22.3+.

```bash
npm install
npm test                 # unit and flow tests (every flow runs on both Node and Web)
npm run test:coverage
npm run lint             # ESLint + TypeScript
npm run build            # dist/ (ESM, CJS, type declarations)
node tests/runtime/smoke.js   # smoke test the build (also runs on Deno and Bun)
```

<br>

## Related Wristband SDKs

This SDK works with other Wristband SDKs to provide a complete authentication solution:

**[@wristband/typescript-session](https://github.com/wristband-dev/typescript-session)**

For encrypted cookie-based session management, check out the Wristband TypeScript Session SDK. It provides session infrastructure including encryption, cookie handling, and session lifecycle management, and it can build the Session and Token Endpoint responses for Wristband's frontend SDKs. Refer to that GitHub repository for more information on session configuration options and advanced usage.

**[@wristband/typescript-jwt](https://github.com/wristband-dev/typescript-jwt)**

For protecting API routes with Wristband access tokens, check out the Wristband TypeScript JWT SDK. It handles JWT signature verification, token parsing, and JWKS key management. Refer to that GitHub repository for more information on JWT validation configuration and options.

**[@wristband/react-client-auth](https://github.com/wristband-dev/react-client-auth)**

For handling client-side authentication and session management in your React frontend, check out the Wristband React Client Auth SDK. It integrates with your backend by consuming the Session and Token endpoints you create. Refer to that GitHub repository for more information on frontend authentication patterns.

<br>

## Wristband Multi-Tenant Cloudflare Workers Demo App

You can check out the [Wristband Cloudflare Workers demo app](https://github.com/wristband-dev/cloudflare-workers-demo-app) to see this SDK in action. Refer to that GitHub repository for more information.

<br/>

## Questions

Reach out to the Wristband team at <support@wristband.dev> for any questions regarding this SDK.

<br/>
