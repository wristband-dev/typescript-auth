# Live E2E Testing Against Wristband

Status: requirements only. The harness itself is not built yet.

The live suite runs the real SDK against a real Wristband application. A browser automation tool (Playwright) signs in through the Wristband-hosted login page. Each scenario runs twice: once through a Node app (Express, Node signature) and once through a Web app (Hono on Node, Web signature).

## What you need to provide

### 1. A dedicated Wristband test application

Create it in the Wristband Dashboard. Don't reuse a production or demo app, because the suite logs in, refreshes tokens, and revokes them.

| Item | Setting | Used by |
|---|---|---|
| Application | A new app; note its **application vanity domain** | All |
| OAuth2 client | Type **Backend Server**; note the **client ID** and **client secret** | All |
| Login URL (on the application) | `http://localhost:6001/auth/login` (query param mode) | L1, L3–L13 |
| Redirect URIs (on the client) | `http://localhost:6001/auth/callback` and `http://localhost:6002/auth/callback` | Node app (6001), Web app (6002) |
| Application-level authorization requests | Enabled (the default) | L3; L4 overrides it to disabled in SDK config |
| Tenants | Two tenants, e.g. `e2e-a` and `e2e-b` | L1, L3 (tenant discovery) |
| Users | One email/password user in each tenant. MFA **off** so Playwright can sign in | All login scenarios |
| Tenant custom domain (optional) | One verified custom domain on `e2e-a` | L5 (otherwise only the "unverified → skipped" half runs) |

### 2. Answers to two open questions

1. **Can we register tenant subdomain URLs for local testing?** Scenario L2 (tenant subdomains) needs a Login URL like `http://{tenant_name}.lvh.me:6001/auth/login`. `lvh.me` and its subdomains resolve to 127.0.0.1. The plan draft notes that the Dashboard blocks `localhost` tenant subdomains, so we need to confirm whether `lvh.me` (or a similar wildcard domain) is accepted. If it isn't, L2 needs a deployed preview with a real wildcard DNS record.
2. **Is HTTP allowed for localhost redirect URIs?** If the Dashboard requires HTTPS, the harness will need a local TLS proxy (or a tunnel), and `dangerouslyDisableSecureCookies` will not be needed.

### 3. Secrets

Copy `.env.e2e.example` to `.env.e2e.local` (gitignored) and fill it in. For CI, add the same keys as GitHub Actions secrets. The live job will run on manual dispatch and nightly only, never on pull requests from forks.

### 4. Local tooling

- Node.js 22+
- Playwright browsers: `npx playwright install chromium` (Playwright will be a dev dependency of the harness only)

## Scenarios

Each scenario runs on the Node app and the Web app unless noted.

| ID | Scenario | Expect |
|---|---|---|
| L1 | Login with `?tenant_name=e2e-a` → hosted login → callback | `completed`; `userinfo.tenantId` matches; tokens present; login state cookie cleared |
| L2 | Subdomain mode (`{tenant_name}` in `loginUrl`) | Tenant parsed from the host; the cookie carries `Domain=.{root}` |
| L3 | No tenant, app-level auth requests on | App-level authorize → tenant chosen → `completed` |
| L4 | No tenant, app-level auth requests off, with `return_url` | Redirect to the app login page, with `state` = return URL |
| L5 | `tenant_custom_domain` valid / unverified | Authorize URL uses the custom domain / falls back to the next precedence |
| L6 | `return_url`: relative, same host, root domain, external, http downgrade | Kept / kept / rewritten to the tenant subdomain / dropped / dropped |
| L7 | Replay the callback URL after success | `missing_login_state` (cookie gone) or `invalid_grant` |
| L8 | Tamper with the login state cookie before callback | `invalid_login_state`; cookie cleared |
| L9 | Different `loginStateSecret` between login and callback | `invalid_login_state` |
| L10 | Three parallel login tabs, then a fourth | The oldest cookie is evicted; the latest callback succeeds |
| L11 | `refreshTokenIfExpired(rt, Date.now() - 1)` | New token data; the new access token works on `/oauth2/userinfo` |
| L12 | Logout with the refresh token, then refresh | Wristband logout redirect correct; refresh → `invalid_refresh_token` |
| L13 | Auto-config on vs off with equivalent manual config | Identical redirect URLs |
| L14 | Next.js App Router callback where the app also calls `cookies().set()` (Web only) | Login state cookie deleted in the browser with `Max-Age=0` only (no `Expires`, as in v5) |

L14 runs in the nextjs-auth integration branch, not in this repo.

## Not needed

- No Wristband API tokens or admin credentials beyond the OAuth2 client above.
- No changes to production Wristband settings.
