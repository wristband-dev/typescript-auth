/**
 * Parses a `Cookie` header into name/value pairs. Values that are not valid percent-encoding are kept as-is rather
 * than throwing, so one malformed cookie set by another app on the domain can't break auth requests.
 *
 * @internal
 */
export function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  // No prototype, so cookie names like `__proto__` or `constructor` are stored as plain keys.
  const cookies = Object.create(null) as Record<string, string>;
  if (!cookieHeader) {
    return cookies;
  }

  for (const pair of cookieHeader.split(';')) {
    const separatorIndex = pair.indexOf('=');
    if (separatorIndex < 0) {
      continue;
    }
    const name = pair.slice(0, separatorIndex).trim();
    const rawValue = pair.slice(separatorIndex + 1).trim();
    if (!name || name in cookies) {
      continue;
    }
    try {
      cookies[name] = decodeURIComponent(rawValue);
    } catch {
      cookies[name] = rawValue;
    }
  }
  return cookies;
}

/** @internal */
export interface LoginStateCookieOptions {
  domain?: string | undefined;
  maxAge: number;
  secure: boolean;
}

/**
 * Serializes a login state `Set-Cookie` value. A `maxAge` of 0 deletes the cookie.
 *
 * @internal
 */
export function serializeLoginStateCookie(name: string, value: string, options: LoginStateCookieOptions): string {
  return [
    `${name}=${value}`,
    'Path=/',
    'HttpOnly',
    ...(options.domain ? [`Domain=${options.domain}`] : []),
    'SameSite=Lax',
    `Max-Age=${options.maxAge}`,
    ...(options.secure ? ['Secure'] : []),
  ].join('; ');
}
