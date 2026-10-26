import { beforeEach, describe, expect, it } from 'vitest';

import { createWristbandAuth } from '../../src';
import { queryParamConfig } from '../helpers/config';
import { CLIENT_ID, mockWristband } from '../helpers/mock-wristband';
import { PLATFORMS, runCallback, runLogin, runLogout } from '../helpers/platform';

// loginUrl and customApplicationLoginPageUrl are only used as browser redirect targets, so like nextjs-auth v5 they
// may be a path on the app's own origin. The redirects keep them relative.
describe.each(PLATFORMS)('relative redirect URLs [%s]', (platform) => {
  beforeEach(() => {
    mockWristband({ validCustomDomains: ['auth.acme.com'] });
  });

  it('redirects a failed callback to a relative loginUrl with the tenant params', async () => {
    const auth = createWristbandAuth(queryParamConfig({ loginUrl: '/auth/login?src=sdk' }));
    const result = await runCallback(auth, platform, {
      url: 'https://app.example.com/auth/callback?state=abc&tenant_name=acme&tenant_custom_domain=auth.acme.com',
    });
    expect(result).toMatchObject({
      type: 'redirect_required',
      reason: 'missing_login_state',
      location: '/auth/login?src=sdk&tenant_name=acme&tenant_custom_domain=auth.acme.com',
    });
  });

  it('redirects logout to a relative loginUrl when the tenant is unknown', async () => {
    const auth = createWristbandAuth(queryParamConfig({ loginUrl: '/auth/login' }));
    const { location } = await runLogout(auth, platform, { url: 'https://app.example.com/auth/logout' });
    expect(location).toBe('/auth/login');
  });

  it('redirects to a relative custom application login page', async () => {
    const auth = createWristbandAuth(
      queryParamConfig({ applicationAuthorizationRequestsEnabled: false, customApplicationLoginPageUrl: '/discover' })
    );
    const { location } = await runLogin(auth, platform, {
      url: 'https://app.example.com/auth/login?return_url=%2Fhome',
    });
    expect(location).toBe(`/discover?client_id=${CLIENT_ID}&state=%2Fhome`);
  });
});
