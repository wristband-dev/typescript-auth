import { AuthConfig } from './types';
import { WristbandAuth, WristbandAuthImpl } from './wristband-auth';

/**
 * Create an instance of WristbandAuth with lazy auto-configuration.
 *
 * Auto-configuration is enabled by default and will fetch missing configuration values from the
 * Wristband SDK Configuration Endpoint when any auth method is first called.
 */
export function createWristbandAuth(authConfig: AuthConfig): WristbandAuth {
  return new WristbandAuthImpl(authConfig);
}

/**
 * Create an instance of WristbandAuth with eager auto-configuration.
 *
 * Unlike `createWristbandAuth`, this function immediately fetches and resolves all auto-configuration
 * values from the Wristband SDK Configuration Endpoint during initialization.
 */
export async function discoverWristbandAuth(authConfig: AuthConfig): Promise<WristbandAuth> {
  return WristbandAuthImpl.createWithDiscovery(authConfig);
}
