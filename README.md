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

Framework-agnostic, enterprise-ready authentication for multi-tenant TypeScript applications using OAuth 2.1 and OpenID Connect standards. It implements the Authorization Code flow with PKCE, token refresh, logout, and SESSION/JWT request authentication against framework-neutral request and response objects, so framework packages such as [@wristband/express-auth](https://github.com/wristband-dev/express-auth) and [@wristband/nestjs-auth](https://github.com/wristband-dev/nestjs-auth) can stay thin adapters. It supports both CommonJS and ES Modules and includes TypeScript declaration files.

<br>

## Overview

This SDK provides the core of a Wristband backend integration:

- **Login flow** - Build the redirect to Wristband and manage the encrypted login state cookie
- **Callback handling** - Validate state, exchange the authorization code for tokens, and fetch userinfo
- **Token handling** - Refresh expired access tokens
- **Logout flow** - Revoke refresh tokens and build the redirect to the Wristband Logout Endpoint
- **Request authentication** - Evaluate `SESSION` and/or `JWT` strategies for a request and report a structured result
- **Multi-tenancy** - Support for tenant subdomains and tenant custom domains

What this SDK deliberately does **not** provide:

- Session cookie middleware. Sessions come from [@wristband/typescript-session](https://github.com/wristband-dev/typescript-session); framework packages wire it to their request objects.
- Framework middleware or guards. `authenticate()` returns a result, and each framework package decides how to respond (Express sends a JSON error, NestJS throws an exception).

Learn more about Wristband's authentication patterns:

- [Backend Server Integration Pattern](https://docs.wristband.dev/docs/backend-server-integration)
- [Login Workflow In Depth](https://docs.wristband.dev/docs/login-workflow)

> **💡 Using Express or NestJS?**
>
> Use [@wristband/express-auth](https://github.com/wristband-dev/express-auth) or [@wristband/nestjs-auth](https://github.com/wristband-dev/nestjs-auth) directly. They are built on this package and add the framework-specific pieces. This README is for building your own adapter or using the SDK in another runtime.

<br>

---

<br>

## Table of Contents

- [Requirements](#requirements)
- [Installation](#installation)
- [Usage](#usage)
  - [1) Initialize the Auth SDK](#1-initialize-the-auth-sdk)
  - [2) Request and Response Objects](#2-request-and-response-objects)
  - [3) Add Auth Endpoints](#3-add-auth-endpoints)
  - [4) Protect Your API Routes](#4-protect-your-api-routes)
- [Auth Configuration Options](#auth-configuration-options)
  - [createWristbandAuth()](#createwristbandauth)
  - [discoverWristbandAuth()](#discoverwristbandauth)
- [Auth API](#auth-api)
  - [login()](#login)
  - [callback()](#callback)
  - [logout()](#logout)
  - [refreshTokenIfExpired()](#refreshtokenifexpired)
  - [authenticate()](#authenticate)
- [Errors](#errors)
- [Building a Framework Adapter](#building-a-framework-adapter)
- [Related Wristband SDKs](#related-wristband-sdks)
- [Questions](#questions)

<br/>

## Requirements

- Node.js 20 or later, or any runtime that provides Web Crypto (`crypto.subtle`) and `fetch` (Deno, Bun, edge runtimes).
- Request objects that are either Node `http.IncomingMessage` instances (including Express requests) or Web Standard `Request` instances. See [Request and Response Objects](#2-request-and-response-objects).

<br>

## Installation

```sh
npm install @wristband/typescript-auth
```

or

```sh
yarn add @wristband/typescript-auth
```

<br>

## Usage

### 1) Initialize the Auth SDK

Create a single `WristbandAuth` instance for your application. Auto-configuration is enabled by default, so only three values are required.

```typescript
// src/wristband.ts
import { createWristbandAuth } from '@wristband/typescript-auth';

export const wristbandAuth = createWristbandAuth({
  clientId: 'replace-me-with-your-client-id',
  clientSecret: 'replace-me-with-your-client-secret',
  wristbandApplicationVanityDomain: 'auth.yourapp.io',
});
```

See [Auth Configuration Options](#auth-configuration-options) for every available setting.

<br>

### 2) Request and Response Objects

Every request-facing method accepts `request: unknown` and an optional `response: unknown`. The SDK detects the platform at runtime and reads or writes through an internal adapter. There is no public HTTP context type to construct.

| Platform | Request | Response | Notes |
| -------- | ------- | -------- | ----- |
| Node.js / Express | `http.IncomingMessage` (Express `Request`) | `http.ServerResponse` (Express `Response`) | Query parameters are read from `req.query` when a framework has already parsed them, otherwise from `req.url`. Cookies are appended to the `Set-Cookie` header. |
| Web Standard | `Request` | `Response` | Query parameters are read from `request.url`. Cookies are appended to `response.headers` via `set-cookie`. |

Guidelines:

- Pass the response whenever the method writes cookies or headers. `login()` and `callback()` set and clear login state cookies and set `Cache-Control: no-store`; `logout()` sets cache headers. If no response is passed, those writes are skipped silently.
- `refreshTokenIfExpired()` and `authenticate()` never write to the response. `authenticate()` takes only the request.
- Any other object type causes a `TypeError` ("Unsupported request type").
- Duplicate query parameters (for example two `tenant_name` values) cause a `TypeError`, matching Express behavior.

<br>

### 3) Add Auth Endpoints

The example below uses Node's built-in `http` module to show the shape of the three auth endpoints. The same calls work unchanged with Express request/response objects or Web Standard `Request`/`Response` objects.

```typescript
import http from 'http';
import { wristbandAuth } from './wristband';

http.createServer(async (req, res) => {
  const path = (req.url ?? '/').split('?')[0];

  if (path === '/auth/login') {
    const authorizeUrl = await wristbandAuth.login(req, res);
    res.writeHead(302, { location: authorizeUrl });
    return res.end();
  }

  if (path === '/auth/callback') {
    const result = await wristbandAuth.callback(req, res);

    if (result.type === 'redirect_required') {
      res.writeHead(302, { location: result.redirectUrl });
      return res.end();
    }

    // Create your application session from result.callbackData here, then send the user on.
    res.writeHead(302, { location: result.callbackData.returnUrl ?? '/' });
    return res.end();
  }

  if (path === '/auth/logout') {
    // Destroy your application session first, then redirect to Wristband.
    const logoutUrl = await wristbandAuth.logout(req, res, { tenantName: 'customer01' });
    res.writeHead(302, { location: logoutUrl });
    return res.end();
  }

  res.writeHead(404);
  res.end();
}).listen(3000);
```

<br>

### 4) Protect Your API Routes

`authenticate()` evaluates one or more strategies and returns a structured result. Your adapter decides what an authentication failure looks like on the wire.

```typescript
import type { AuthStrategyResult } from '@wristband/typescript-auth';
import { wristbandAuth } from './wristband';

// JWT bearer tokens only (no session required)
const result: AuthStrategyResult = await wristbandAuth.authenticate(req, { authStrategies: ['JWT'] });

if (!result.authenticated) {
  // result.reason is one of: 'not_authenticated' | 'csrf_failed' | 'token_refresh_failed' | 'unexpected_error'
  res.writeHead(result.reason === 'csrf_failed' ? 403 : result.reason === 'unexpected_error' ? 500 : 401);
  return res.end();
}

// result.usedStrategy === 'JWT' here, so result.jwtPayload and result.jwt are available.
const userId = result.jwtPayload.sub;
```

See [authenticate()](#authenticate) for the `SESSION` strategy, which additionally needs a session object from `@wristband/typescript-session`.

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
| autoConfigureEnabled | boolean | No | _N/A_ | Flag that tells the SDK to automatically set some of the SDK configuration values by calling to Wristband's SDK Auto-Configuration Endpoint. Any manually provided configurations will take precedence over the configs returned from the endpoint. Auto-configure is enabled by default. When disabled, if manual configurations are not provided, then an error will be thrown. |
| clientId | string | Yes | No | The ID of the Wristband client. |
| clientSecret | string | Yes | No | The client's secret. |
| customApplicationLoginPageUrl | string | No | Yes | Custom Application-Level Login Page URL (i.e. Tenant Discovery Page URL). This value only needs to be provided if you are self-hosting the application login page. By default, the SDK will use your Wristband-hosted Application-Level Login page URL. If this value is provided, the SDK will redirect to this URL in certain cases where it cannot resolve a proper Tenant-Level Login URL. |
| dangerouslyDisableSecureCookies | boolean | No | No | USE WITH CAUTION: If set to `true`, the "Secure" attribute will not be included in any cookie settings. This should only be done when testing in local development environments that don't have HTTPS enabled. If not provided, this value defaults to `false`. |
| isApplicationCustomDomainActive | boolean | No | Yes | Indicates whether your Wristband application is configured with an application-level custom domain that is active. This tells the SDK which URL format to use when constructing the Wristband Authorize Endpoint URL. This has no effect on any tenant custom domains passed to your Login Endpoint either via the `tenant_custom_domain` query parameter or via the `defaultTenantCustomDomain` config. Defaults to `false`. |
| loginStateSecret | string | No | No | A 32 character (or longer) secret used for encryption and decryption of login state cookies. If not provided, it will default to using the client secret. For enhanced security, it is recommended to provide a value that is unique from the client secret. You can run `openssl rand -base64 32` to create a secret from your CLI. |
| loginUrl | string | Yes | Yes | The URL of your application's login endpoint. This is the endpoint within your application that redirects to Wristband to initialize the login flow. If you intend to use tenant subdomains in your Login Endpoint URL, then this value must contain the `{tenant_domain}` placeholder. For example: `https://{tenant_domain}.yourapp.com/auth/login`. |
| parseTenantFromRootDomain | string | Only if using tenant subdomains in your application | Yes | The root domain for your application. This value only needs to be specified if you intend to use tenant subdomains in your Login and Callback Endpoint URLs. The root domain should be set to the portion of the domain that comes after the tenant subdomain. For example, if your application uses tenant subdomains such as `tenantA.yourapp.com` and `tenantB.yourapp.com`, then the root domain should be set to `yourapp.com`. This has no effect on any tenant custom domains passed to your Login Endpoint either via the `tenant_custom_domain` query parameter or via the `defaultTenantCustomDomain` config. When this configuration is enabled, the SDK extracts the tenant subdomain from the host and uses it to construct the Wristband Authorize URL. |
| redirectUri | string | Yes | Yes | The URI that Wristband will redirect to after authenticating a user. This should point to your application's callback endpoint. If you intend to use tenant subdomains in your Callback Endpoint URL, then this value must contain the `{tenant_domain}` placeholder. For example: `https://{tenant_domain}.yourapp.com/auth/callback`. |
| scopes | string[] | No | No | The scopes required for authentication. Refer to the [UserInfo API docs](https://docs.wristband.dev/reference/userinfov1) for currently supported scopes. The default value is `[openid, offline_access, email]`. |
| tokenExpirationBuffer | number | No | No | Buffer time (in seconds) to subtract from the access token's expiration time. This causes the token to be treated as expired before its actual expiration, helping to avoid token expiration during API calls. Defaults to 60 seconds. |
| wristbandApplicationVanityDomain | string | Yes | No | The vanity domain of the Wristband application. |

<br>

### createWristbandAuth()

```ts
function createWristbandAuth(authConfig: AuthConfig): WristbandAuth {}
```

This function creates an instance of `WristbandAuth` using lazy auto-configuration. Auto-configuration is enabled by default and will fetch any missing configuration values from the Wristband SDK Configuration Endpoint when any auth function is first called (i.e. `login`, `callback`, etc.). Set `autoConfigureEnabled` to `false` to prevent the SDK from making an API request to the Wristband SDK Configuration Endpoint. In the event auto-configuration is disabled, you must manually configure all required values. Manual configuration values take precedence over auto-configured values.

**Minimal config with auto-configure (default behavior)**
```ts
const wristbandAuth = createWristbandAuth({
  clientId: 'your-client-id',
  clientSecret: 'your-secret',
  wristbandApplicationVanityDomain: 'auth.yourapp.io',
});
```

**Auto-configure disabled**
```ts
const wristbandAuth = createWristbandAuth({
  autoConfigureEnabled: false,
  clientId: 'your-client-id',
  clientSecret: 'your-secret',
  wristbandApplicationVanityDomain: 'auth.custom.com',
  // Must manually configure non-auto-configurable fields
  isApplicationCustomDomainActive: true,
  loginUrl: 'https://{tenant_domain}.custom.com/auth/login',
  redirectUri: 'https://{tenant_domain}.custom.com/auth/callback',
  parseTenantFromRootDomain: 'custom.com',
});
```

<br>

### discoverWristbandAuth()

```ts
async function discoverWristbandAuth(authConfig: AuthConfig): Promise<WristbandAuth> {}
```

This function creates an instance of `WristbandAuth` with eager auto-configuration. Unlike `createWristbandAuth()`, this function immediately fetches and resolves all auto-configuration values from the Wristband SDK Configuration Endpoint during initialization. This is useful when you want to fail fast when auto-configuration is unavailable, or when you need configuration values resolved before making any auth function calls. Manual configuration values take precedence over auto-configured values. It throws a `WristbandError` if `autoConfigureEnabled` is `false`.

```ts
try {
  const wristbandAuth = await discoverWristbandAuth({
    clientId: 'your-client-id',
    clientSecret: 'your-secret',
    wristbandApplicationVanityDomain: 'auth.yourapp.io',
  });
} catch (error) {
  console.error('Auto-configuration failed:', error.message);
}
```

<br>

## Auth API

### login()

```typescript
// Definition
login(request: unknown, response?: unknown, config?: LoginConfig): Promise<string>;
// Usage
const authorizeUrl = await wristbandAuth.login(req, res);
```

Wristband requires that your application specify a Tenant-Level domain when redirecting to the Wristband Authorize Endpoint when initiating an auth request. When the frontend of your application redirects the user to your Login Endpoint, there are two ways to accomplish getting the tenant information: passing a query parameter or using tenant subdomains.

The `login()` function sets `Cache-Control: no-store` and `Pragma: no-cache` on the response, writes an encrypted, HttpOnly login state cookie (one hour max age, at most three concurrent), and returns the URL to redirect the user to. It can also take optional configuration if your application needs custom behavior:

| LoginConfig Field | Type | Required | Description |
| ----------------- | ---- | -------- | ----------- |
| customState | JSON | No | Additional state to be saved in the Login State Cookie. Upon successful completion of an auth request/login attempt, your Callback Endpoint will return this custom state (unmodified) as part of the return type. |
| defaultTenantName | string | No | An optional default tenant name to use for the login request in the event the tenant name cannot be found in either the subdomain or query parameters (depending on your subdomain configuration). |
| defaultTenantCustomDomain | string | No | An optional default tenant custom domain to use for the login request in the event the tenant custom domain cannot be found in the query parameters. |
| returnUrl | string | No | The URL to return to after authentication is completed. If a value is provided, then it takes precedence over the `return_url` request query parameter. |

#### Which Domains Are Used in the Authorize URL?

The SDK determines the tenant domain for the Wristband Authorize URL in this precedence order:

1. `tenant_custom_domain` query parameter: If provided, this takes top priority.
2. Tenant subdomain in the URL: Used if `parseTenantFromRootDomain` is specified and there is a subdomain present in the host.
3. `tenant_name` query parameter: Evaluated if no tenant subdomain is found in the host.
4. `defaultTenantCustomDomain` in LoginConfig: Used if none of the above are present.
5. `defaultTenantName` in LoginConfig: Used as the final fallback.

If none of these are specified, the SDK returns the Application-Level Login (Tenant Discovery) Page URL instead, and no login state cookie is written.

> [!NOTE]
> The `tenant_custom_domain` query parameter (#1) is validated against the Wristband tenant custom domain
> validation API. If the value is not a valid tenant custom domain for your application, it is ignored and
> skipped over during evaluation, and the SDK continues on to the next entry in the precedence order above.

#### Supported Query Parameters

| Query Parameter | Description |
| --------------- | ----------- |
| tenant_name | The name of the tenant the user belongs to, when not using tenant subdomains. |
| tenant_custom_domain | The tenant custom domain for the tenant that the user belongs to, if applicable. |
| return_url | The location to send users to after authentication completes. Stored in the login state cookie and returned from `callback()`. `LoginConfig.returnUrl` takes precedence when both are provided. |
| login_hint | Passed by Wristband from the Application-Level Login page; forwarded to the Authorize Endpoint so the email field can be pre-filled. |
| idp_hint | The `name` of an identity provider enabled for the tenant. Forwarded to the Authorize Endpoint so Wristband can skip straight to that provider. |

#### Custom State

Custom state is stored in the encrypted login state cookie and handed back unmodified from `callback()`.

```ts
const authorizeUrl = await wristbandAuth.login(req, res, { customState: { test: 'abc' } });
```

> [!WARNING]
> Injecting custom state is an advanced feature, and it is recommended to use `customState` sparingly. The max cookie size is 4kB, and the SDK throws a `TypeError` if the encrypted login state exceeds 4096 characters. A `customState` JSON of at most 1kB is a safe ceiling.

<br>

### callback()

```typescript
// Definition
callback(request: unknown, response?: unknown): Promise<CallbackResult>;
// Usage
const callbackResult = await wristbandAuth.callback(req, res);
```

After a user authenticates on the Tenant-Level Login Page, Wristband will redirect to your Callback Endpoint with an authorization code and the `state` parameter that was generated during login:

```sh
GET https://customer01.yourapp.io/auth/callback?state=f983yr893hf89ewn0idjw8e9f&code=shcsh90jf9wc09j9w0jewc
```

The SDK validates that the incoming state matches the login state cookie (and clears that cookie), exchanges the authorization code for JWTs at the Wristband Token Endpoint, and calls the Wristband Userinfo Endpoint for the user data allowed by your configured `scopes`. The return type is a `CallbackResult`:

| CallbackResult Field | Type | Description |
| -------------------- | ---- | ----------- |
| callbackData | CallbackData or `undefined` | The callback data received after authentication (`'completed'` result only). |
| reason | CallbackFailureReason or `undefined` | The reason why the callback did not complete successfully (`'redirect_required'` only). |
| redirectUrl | string or `undefined` | The URL that the user should be redirected to (`'redirect_required'` only). For some edge cases, the SDK will require a redirect to restart the login flow. |
| type | CallbackResultType | String literal representing the end result of callback execution.<br><br> Possible values: `'completed'` or `'redirect_required'`. |

When the callback returns a `'redirect_required'` result, the `reason` field indicates why:

| CallbackFailureReason | Description |
| --------------------- | ----------- |
| `'missing_login_state'` | Login state cookie was not found (cookie expired or bookmarked callback URL). |
| `'invalid_login_state'` | Login state validation failed (possible CSRF attack or cookie tampering). |
| `'login_required'` | Wristband returned a login_required error (session expired or max_age elapsed). |
| `'invalid_grant'` | Authorization code was invalid, expired, or already used. |

The `redirectUrl` in those cases is your Login Endpoint for the resolved tenant (using `loginUrl`, with the `{tenant_domain}` placeholder filled in or a `tenant_name` query parameter appended, plus `tenant_custom_domain` when present).

When the callback returns a `'completed'` result, all of the token and userinfo data gets returned so your application can create a session:

| CallbackData Field | Type | Description |
| ------------------ | ---- | ----------- |
| accessToken | string | The access token that can be used for accessing Wristband APIs as well as protecting your application's backend APIs. |
| customState | JSON or `undefined` | If you injected custom state into the Login State Cookie during the Login Endpoint for the current auth request, then that same custom state will be returned in this field. |
| expiresAt | number | The absolute expiration time of the access token in milliseconds since the Unix epoch. The `tokenExpirationBuffer` SDK configuration is accounted for in this value. |
| expiresIn | number | The duration from the current time until the access token is expired (in seconds). The `tokenExpirationBuffer` SDK configuration is accounted for in this value. |
| idToken | string | The ID token uniquely identifies the user that is authenticating and contains claim data about the user. |
| refreshToken | string or `undefined` | The refresh token that renews expired access tokens with Wristband, maintaining continuous access to services. |
| returnUrl | string or `undefined` | The URL to return to after authentication is completed. |
| tenantCustomDomain | string or `undefined` | The tenant custom domain for the tenant that the user belongs to (if applicable). |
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
| customClaims | `Record<string, any>` or `undefined` | No | Object containing any configured custom claims. |

The `UserInfoRole` type is defined as follows:

| UserInfoRole Field | Type | Description |
| ------------------ | ---- | ----------- |
| id | string | Globally unique ID of the role. |
| name | string | The role name (e.g., "app:app-name:admin"). |
| displayName | string | The human-readable display name for the role. |

#### Error Parameters

Wristband may send `error` and `error_description` query parameters to your Callback Endpoint. The SDK resolves `login_required` automatically (as a `'redirect_required'` result). For all other error types, the SDK throws a `WristbandError` whose `code` is the error and whose `errorDescription` is the description. Most such errors come from SDK configuration issues during development that should be addressed before release to production.

The SDK also throws when the request is malformed: a missing or non-string `state`, a missing `code` on a successful callback, or a missing tenant (`missing_tenant_name` / `missing_tenant_subdomain`).

<br>

### logout()

```ts
// Definition
logout(request: unknown, response?: unknown, config?: LogoutConfig): Promise<string>;
// Usage
const logoutUrl = await wristbandAuth.logout(req, res, { refreshToken: '98yht308hf902hc90wh09' });
```

When users of your application are ready to log out and/or their application session expires, your frontend should redirect the user to your Logout Endpoint. If your application created a session, it should destroy it before invoking `logout()`. This function can also take an optional `LogoutConfig` argument:

| LogoutConfig Field | Type | Required | Description |
| ------------------ | ---- | -------- | ----------- |
| redirectUrl | string | No | Optional URL that Wristband will redirect to after the logout operation has completed. This will also take precedence over the `customApplicationLoginPageUrl` (if specified) in the SDK AuthConfig if the tenant domain cannot be determined when attempting to redirect to the Wristband Logout Endpoint. |
| refreshToken | string | No | The refresh token to revoke. Revocation failures never block logout. |
| state | string | No | Optional value that will be appended as a query parameter to the resolved logout URL, if provided. Maximum length of 512 characters. |
| tenantCustomDomain | string | No | The tenant custom domain for the tenant that the user belongs to (if applicable). |
| tenantName | string | No | The name of the tenant the user belongs to. |

#### Which Domains Are Used in the Logout URL?

1. `tenantCustomDomain` in LogoutConfig: If provided, this takes top priority.
2. `tenantName` in LogoutConfig: This takes the next priority if `tenantCustomDomain` is not present.
3. `tenant_custom_domain` query parameter: Evaluated if present and there is also no LogoutConfig provided for either `tenantCustomDomain` or `tenantName`.
4. Tenant subdomain in the URL: Used if none of the above are present, and `parseTenantFromRootDomain` is specified, and the subdomain is present in the host.
5. `tenant_name` query parameter: Used as the final fallback.

If none of these are specified, the SDK returns `redirectUrl` when configured, otherwise the Application-Level Login (Tenant Discovery) Page URL.

> [!NOTE]
> The `tenant_custom_domain` query parameter (#3) is validated against the Wristband tenant custom domain
> validation API. If the value is not a valid tenant custom domain for your application, it is ignored and
> skipped over during evaluation, and the SDK continues on to the next entry in the precedence order above.

<br>

### refreshTokenIfExpired()

```typescript
// Definition
refreshTokenIfExpired(refreshToken: string, expiresAt: number): Promise<TokenData | null>;
// Usage
const tokenData = await wristbandAuth.refreshTokenIfExpired('98yht308hf902hc90wh09', 1710707503788);
```

If your application is using access tokens generated by Wristband either to make API calls to Wristband or to protect other backend APIs, then your application needs to ensure that access tokens don't expire until the user's session ends. You can use the refresh token to generate new access tokens.

| Argument | Type | Required | Description |
| -------- | ---- | -------- | ----------- |
| expiresAt | number | Yes | Unix timestamp in milliseconds at which the token expires. |
| refreshToken | string | Yes | The refresh token used to send to Wristband when access tokens expire in order to receive new tokens. |

If the token has not expired yet, the function returns `null` and your app can simply continue forward. Transient failures (5xx responses, network errors) are retried with exponential backoff before an error surfaces. An invalid refresh token throws a `WristbandError` with code `invalid_refresh_token`; anything else throws `unexpected_error`.

The `TokenData` is defined as follows:

| TokenData Field | Type | Description |
| --------------- | ---- | ----------- |
| accessToken | string | The access token that can be used for accessing Wristband APIs as well as protecting your application's backend APIs. |
| expiresAt | number | The absolute expiration time of the access token in milliseconds since the Unix epoch. The `tokenExpirationBuffer` SDK configuration is accounted for in this value. |
| expiresIn | number | The duration from the current time until the access token is expired (in seconds). The `tokenExpirationBuffer` SDK configuration is accounted for in this value. |
| idToken | string | The ID token uniquely identifies the user that is authenticating and contains claim data about the user. |
| refreshToken | string or `undefined` | The refresh token that renews expired access tokens with Wristband, maintaining continuous access to services. |

<br>

### authenticate()

```typescript
// Definition
authenticate(request: unknown, config: AuthMiddlewareConfig, session?: AuthSession): Promise<AuthStrategyResult>;
// Usage
const result = await wristbandAuth.authenticate(req, { authStrategies: ['SESSION', 'JWT'], sessionConfig }, req.session);
```

Evaluates the configured strategies in order and returns as soon as one succeeds. Nothing is written to the response; framework adapters translate the result into a 401/403/500 or let the request through.

| AuthMiddlewareConfig Field | Type | Required | Description |
| -------------------------- | ---- | -------- | ----------- |
| authStrategies | `('SESSION' \| 'JWT')[]` | Yes | One or more strategies, tried in order. Duplicates and unknown values throw a `TypeError`. |
| sessionConfig | object | When `SESSION` is used | See below. |
| jwtConfig | object | No | See below. |

**Session Configurations:**

| SessionConfig | Type | Required | Default | Description |
| ------------- | ---- | -------- | ------- | ----------- |
| sessionOptions | `SessionOptions` | Yes | N/A | Core session configuration object from `@wristband/typescript-session`. Only `enableCsrfProtection` is read here; the rest documents the session your adapter created. |
| csrfTokenHeaderName | string | No | `x-csrf-token` | HTTP header name containing the CSRF token. Only used when `sessionOptions.enableCsrfProtection` is `true`. Header names are matched case-insensitively. |

**JWT Configurations:**

| JwtConfig | Type | Required | Default | Description |
| --------- | ---- | -------- | ------- | ----------- |
| jwksCacheMaxSize | number | No | 20 | Maximum number of JSON Web Keys (JWKs) to cache in memory. Uses LRU (Least Recently Used) eviction. |
| jwksCacheTtl | number | No | `undefined` (infinite, until LRU eviction) | How long JWKs stay cached, in milliseconds, before refresh. |

#### SESSION Strategy

Pass the session object created by `@wristband/typescript-session` as the third argument. The strategy:

1. Fails with `not_authenticated` unless `session.isAuthenticated` is `true`.
2. Fails with `csrf_failed` when `enableCsrfProtection` is on and the request header does not match `session.csrfToken`.
3. Refreshes the access token when both `refreshToken` and `expiresAt` are present and the token is expired, writing the new `accessToken`, `expiresAt`, and `refreshToken` back onto the session. A refresh failure yields `token_refresh_failed`.
4. Calls `session.save()` so rolling expiration and any refreshed tokens are persisted.

If `SESSION` is configured and no session (or one without a `save()` method) is supplied, `authenticate()` **throws** a `WristbandError` with code `session_not_configured`. This is a configuration error rather than an authentication failure, so adapters should surface it as a 500.

#### JWT Strategy

Reads `Authorization: Bearer <token>`, verifies the signature against Wristband's cached JWKS via [@wristband/typescript-jwt](https://github.com/wristband-dev/typescript-jwt), and validates the claims. A missing, malformed, or non-Bearer header yields `not_authenticated`; JWKS or validation infrastructure errors yield `unexpected_error`. No cookies or refresh are involved.

#### AuthStrategyResult

| Field | Type | Present When | Description |
| ----- | ---- | ------------ | ----------- |
| authenticated | boolean | Always | Whether any strategy succeeded. |
| usedStrategy | `'SESSION'` or `'JWT'` | `authenticated: true` | The strategy that succeeded. |
| jwtPayload | `JWTPayload` | `usedStrategy: 'JWT'` | The decoded JWT claims. |
| jwt | string | `usedStrategy: 'JWT'` | The raw bearer token. |
| reason | AuthFailureReason | `authenticated: false` | Why the last strategy failed. |

| AuthFailureReason | Suggested Status | Description |
| ----------------- | ---------------- | ----------- |
| `'not_authenticated'` | 401 | No session, or no valid bearer token. |
| `'token_refresh_failed'` | 401 | The session's refresh token could not be exchanged. |
| `'csrf_failed'` | 403 | CSRF protection is enabled and the header did not match the session token. |
| `'unexpected_error'` | 500 | An unexpected error occurred while evaluating a strategy. |

<br>

## Errors

Configuration and protocol errors are thrown as `WristbandError`:

| WristbandError Field | Type | Description |
| -------------------- | ---- | ----------- |
| code | string | Machine-readable error code, for example `invalid_refresh_token`, `session_not_configured`, `missing_tenant_name`, or an OAuth error returned by Wristband. |
| errorDescription | string or `undefined` | Human-readable description, when one was supplied. |
| message | string | `errorDescription` when present, otherwise `code`. |
| originalError | Error or `undefined` | The underlying error, when one exists. |

Invalid arguments (empty strategies, duplicate query parameters, oversized custom state, and so on) throw a plain `TypeError`.

<br>

## Building a Framework Adapter

An adapter needs three things: pass the framework's request/response objects through, hand `authenticate()` the framework's session object, and map `AuthStrategyResult` onto the framework's error handling. The Express middleware from `@wristband/express-auth` is a complete example:

```typescript
import type { NextFunction, Request, Response } from 'express';
import { createWristbandAuth, normalizeAuthMiddlewareConfig, type AuthMiddlewareConfig } from '@wristband/typescript-auth';

const wristbandAuth = createWristbandAuth({ /* ... */ });

export function createAuthMiddleware(config: AuthMiddlewareConfig) {
  normalizeAuthMiddlewareConfig(config); // fail fast on bad config at construction time

  return async (req: Request, res: Response, next: NextFunction) => {
    (req as any).auth = {};
    try {
      const result = await wristbandAuth.authenticate(req, config, req.session);

      if (!result.authenticated) {
        const status = result.reason === 'csrf_failed' ? 403 : result.reason === 'unexpected_error' ? 500 : 401;
        return res.status(status).json({ error: status === 401 ? 'Unauthorized' : status === 403 ? 'Forbidden' : 'Internal Server Error' });
      }

      if (result.usedStrategy === 'JWT') {
        (req as any).auth = { ...result.jwtPayload, jwt: result.jwt };
      }

      next();
    } catch (error) {
      next(error); // e.g. WristbandError('session_not_configured')
    }
  };
}
```

Reference implementations:

- [@wristband/express-auth](https://github.com/wristband-dev/express-auth) wraps every method with Express types, adds `createWristbandSession()` middleware, and ships the middleware above.
- [@wristband/nestjs-auth](https://github.com/wristband-dev/nestjs-auth) exposes the same methods through an injectable service and maps `authenticate()` results onto NestJS exceptions in a guard.

<br>

## Related Wristband SDKs

**[@wristband/typescript-session](https://github.com/wristband-dev/typescript-session)**

Encrypted cookie-based session management. `authenticate()` accepts the session objects it creates; framework packages attach them to requests.

**[@wristband/typescript-jwt](https://github.com/wristband-dev/typescript-jwt)**

JWT validation used by the `JWT` authentication strategy. It handles signature verification, token parsing, and JWKS key management.

**[@wristband/express-auth](https://github.com/wristband-dev/express-auth)** and **[@wristband/nestjs-auth](https://github.com/wristband-dev/nestjs-auth)**

Framework adapters built on this package.

<br>

## Questions

Reach out to the Wristband team at <support@wristband.dev> for any questions regarding this SDK.

<br/>
