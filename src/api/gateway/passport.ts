/**
 * Node.js entry to the platform with a 3DPassport user-name/password login.
 * Not exported from ./index on purpose: the widget pages never load this code (or axios).
 */
import app from '../../../config/app.json';
import { createPassportTransport, passportUnverified, ThreeDXClient, type IXConfig, type ThreeDXClientOptions } from '../transports/passport';
import { LiveDisabledError } from './create';
import { endpointConfig } from './endpoints';
import { ReadOnlyGateway } from './read-only-gateway';
import type { EndpointConfig } from '../types';

export { loadConfigFromEnv, describeConfig, PassportAuthError, SecurityContextError, ProxyTimeoutError, type IXConfig } from '../transports/passport';

export interface PassportGatewayOptions extends ThreeDXClientOptions {
  readonly config: IXConfig;
  /** For tests only; defaults to config/app.json and config/endpoints.json. */
  readonly enabled?: boolean;
  readonly endpoints?: EndpointConfig;
}

/** Why data calls through the passport login cannot be made now, or an empty list. */
export function passportProblems(enabled: boolean = app.liveTransportEnabled, endpoints: EndpointConfig = endpointConfig): string[] {
  if (!enabled) return ['The live connection is switched off ("liveTransportEnabled": false in config/app.json)'];
  return passportUnverified(endpoints);
}

/**
 * The read-only gateway over a 3DPassport session. Behind the same two locks as the live widget
 * gateway: the flag in config/app.json, and every endpoint path verified (no TODO_VERIFY).
 * The client logs in on the first request; call client.logout() (or use withSession) at the end.
 */
export function createPassportGateway(options: PassportGatewayOptions): { gateway: ReadOnlyGateway; client: ThreeDXClient } {
  const endpoints = options.endpoints ?? endpointConfig;
  const problems = passportProblems(options.enabled ?? app.liveTransportEnabled, endpoints);
  if (problems.length) throw new LiveDisabledError(problems.join('; '));
  const client = new ThreeDXClient(options.config, options);
  return { gateway: new ReadOnlyGateway({ config: endpoints, transport: createPassportTransport({ client, endpoints }) }), client };
}

/**
 * Tests the login only: logs in through 3DPassport and logs out again. Reads no data, so it
 * works before the endpoints are verified. Throws PassportAuthError when the login fails.
 */
export async function checkPassportLogin(config: IXConfig, options: ThreeDXClientOptions = {}): Promise<void> {
  const client = new ThreeDXClient(config, options);
  await client.withSession(async () => undefined);
}
