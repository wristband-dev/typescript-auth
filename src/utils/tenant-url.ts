import { LEADING_TENANT_PLACEHOLDER_REGEX, TENANT_NAME_PLACEHOLDER, TENANT_PLACEHOLDER_REGEX } from './constants';

/**
 * Derives the fallback login URL by removing the leading `{tenant_name}.` label from the login URL, e.g.
 * `https://{tenant_name}.example.com/auth/login` → `https://example.com/auth/login`. Returns `''` when the login URL
 * has no placeholder.
 *
 * @internal
 */
export function deriveFallbackLoginUrl(loginUrl: string): string {
  if (!loginUrl || !TENANT_PLACEHOLDER_REGEX.test(loginUrl)) {
    return '';
  }
  return loginUrl.replace(`${TENANT_NAME_PLACEHOLDER}.`, '');
}

/**
 * Derives the root domain used to parse tenant subdomains, e.g. `https://{tenant_name}.example.com:3000/login` →
 * `example.com`. Returns `''` when the login URL has no placeholder.
 *
 * @internal
 */
export function deriveTenantRootDomain(loginUrl: string): string {
  const fallbackLoginUrl = deriveFallbackLoginUrl(loginUrl);
  return fallbackLoginUrl ? new URL(fallbackLoginUrl).hostname : '';
}

/**
 * Checks that a URL contains the `{tenant_name}` placeholder at most once, as the leftmost hostname label.
 *
 * @internal
 */
export function isTenantPlaceholderPositionValid(url: string): boolean {
  if (!TENANT_PLACEHOLDER_REGEX.test(url)) {
    return true;
  }
  return (
    LEADING_TENANT_PLACEHOLDER_REGEX.test(url) &&
    !TENANT_PLACEHOLDER_REGEX.test(url.replace(`${TENANT_NAME_PLACEHOLDER}.`, ''))
  );
}
