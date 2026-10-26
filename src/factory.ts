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
  const wristbandService = new WristbandService(
    authConfig.wristbandApplicationVanityDomain,
    authConfig.clientId,
    authConfig.clientSecret
  );
  const configResolver = new ConfigResolver(authConfig, wristbandService);
  return new WristbandAuthImpl(
    new AuthService(configResolver, wristbandService),
    configResolver.getTrustProxyHeaders()
  );
}
