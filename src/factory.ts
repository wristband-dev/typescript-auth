import { AuthService } from './core/auth-service';
import { ConfigResolver } from './core/config-resolver';
import { WristbandService } from './core/wristband-service';
import type { AuthConfig } from './types';
import type { WristbandAuth } from './wristband-auth';
import { WristbandAuthImpl } from './wristband-auth';

/**
 * Creates a {@link WristbandAuth} instance.
 *
 * Static configuration is validated immediately. When auto-configure is enabled (the default), missing values are
 * fetched from the Wristband SDK Auto-Configuration Endpoint on the first auth call and cached.
 *
 * @throws {TypeError} When the configuration is invalid.
 */
export function createWristbandAuth(authConfig: AuthConfig): WristbandAuth {
  return create(authConfig).auth;
}

/**
 * Creates a {@link WristbandAuth} instance and fetches the SDK configuration from the Wristband SDK Auto-Configuration
 * Endpoint right away, so configuration problems surface at startup instead of on the first auth call.
 *
 * @throws {TypeError} When the configuration is invalid.
 * @throws {WristbandError} `auto_configure_disabled` when `autoConfigureEnabled` is `false`, or
 *   `sdk_configuration_failed` / `sdk_configuration_invalid` when the SDK configuration can't be fetched or is invalid.
 */
export async function discoverWristbandAuth(authConfig: AuthConfig): Promise<WristbandAuth> {
  const { auth, configResolver } = create(authConfig);
  await configResolver.preloadSdkConfig();
  return auth;
}

function create(authConfig: AuthConfig): { auth: WristbandAuth; configResolver: ConfigResolver } {
  const wristbandService = new WristbandService(
    authConfig.wristbandApplicationVanityDomain,
    authConfig.clientId,
    authConfig.clientSecret
  );
  const configResolver = new ConfigResolver(authConfig, wristbandService);
  const auth = new WristbandAuthImpl(
    new AuthService(configResolver, wristbandService),
    configResolver.getTrustProxyHeaders()
  );
  return { auth, configResolver };
}
