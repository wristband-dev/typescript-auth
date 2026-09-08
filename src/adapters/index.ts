import { BaseAdapter, PlatformDetector } from './base';
import { NodeAdapter } from './node';
import { WebStandardAdapter } from './web-standard';

/**
 * Creates the appropriate adapter based on the runtime environment.
 * Tries Node first, then Web Standard.
 *
 * @internal
 */
export function createAdapter(request: unknown, response?: unknown): BaseAdapter {
  if (PlatformDetector.isNodeRequest(request)) {
    return new NodeAdapter(request, response);
  }
  if (PlatformDetector.isWebRequest(request)) {
    return new WebStandardAdapter(request, response);
  }
  throw new TypeError('Unsupported request type. Expected Web Standard Request or Node.js IncomingMessage');
}

export { BaseAdapter, PlatformDetector } from './base';
export type { LoginCookieOptions } from './base';
export { NodeAdapter } from './node';
export { WebStandardAdapter } from './web-standard';
