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

# Wristband Auth SDK for TypeScript

[![npm package](https://img.shields.io/badge/npm%20i-typescript--auth-brightgreen)](https://www.npmjs.com/package/@wristband/typescript-auth)
[![License](https://img.shields.io/github/license/wristband-dev/typescript-auth)](https://github.com/wristband-dev/typescript-auth/blob/main/LICENSE)

Framework-agnostic TypeScript SDK for Wristband user authentication. It implements the OAuth 2 / OIDC Authorization Code flow with PKCE, token refresh, logout, and SESSION+JWT `authenticate()` so Express, Nest, Next.js, and other runtimes can stay thin adapters.

Public methods take `unknown` request/response objects (Node `IncomingMessage`/`ServerResponse` or Web Standard `Request`/`Response`). There is no public HTTP context type.

## Requirements

Node.js 20+, Deno, Bun, and other runtimes with Web Crypto and `fetch`.

## Installation

```bash
npm install @wristband/typescript-auth
```

## Usage

```ts
import { createWristbandAuth } from '@wristband/typescript-auth';

const wristbandAuth = createWristbandAuth({
  clientId: process.env.WRISTBAND_CLIENT_ID,
  clientSecret: process.env.WRISTBAND_CLIENT_SECRET,
  wristbandApplicationVanityDomain: process.env.WRISTBAND_APPLICATION_VANITY_DOMAIN,
});

const authorizeUrl = await wristbandAuth.login(request, response);
const callbackResult = await wristbandAuth.callback(request, response);
const logoutUrl = await wristbandAuth.logout(request, response);
const tokens = await wristbandAuth.refreshTokenIfExpired(refreshToken, expiresAt);

const result = await wristbandAuth.authenticate(request, { authStrategies: ['JWT'] });
```

Framework adapters (Express middleware, Nest guards) wrap `authenticate()`. This package does not export `createAuthMiddleware`.

## License

MIT
