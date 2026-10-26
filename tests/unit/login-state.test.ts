import { describe, expect, it } from 'vitest';

import { buildLoginStateCookies } from '../../src/utils/login-state';

describe('buildLoginStateCookies', () => {
  const settings = { domain: '.app.example.com', secure: true };

  it('rejects a cookie whose full Set-Cookie value exceeds 4096 bytes, even if the value alone fits', () => {
    expect(() => buildLoginStateCookies({}, 'a'.repeat(43), 'v'.repeat(4000), settings)).toThrow(
      new TypeError(
        'Login state cookie exceeds 4kB in size. Ensure your [customState] and [returnUrl] values are a reasonable size.'
      )
    );
  });

  it('accepts a cookie just under the limit', () => {
    expect(buildLoginStateCookies({}, 'a'.repeat(43), 'v'.repeat(3900), settings)).toHaveLength(1);
  });
});
