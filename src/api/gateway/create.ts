import app from '../../../config/app.json';
import { createOfflineTransport } from '../transports/offline';
import { createWafDataTransport } from '../transports/wafdata';
import { endpointConfig } from './endpoints';
import { ReadOnlyGateway } from './read-only-gateway';

export interface CreateGatewayOptions {
  /** YYYY-MM-DD reference date for the offline data. */
  readonly asOf: string;
  readonly seed?: number;
  /** Overrides config/app.json, for tests. */
  readonly transport?: 'offline' | 'wafdata';
}

/** Builds the gateway with the transport chosen in config/app.json. The only place transports are created. */
export function createGateway(options: CreateGatewayOptions): ReadOnlyGateway {
  const kind = options.transport ?? app.transport;
  const transport =
    kind === 'offline'
      ? createOfflineTransport({ asOf: options.asOf, ...(options.seed === undefined ? {} : { seed: options.seed }) })
      : kind === 'wafdata'
        ? createWafDataTransport()
        : (() => {
            throw new Error(`unknown transport "${kind}" in config/app.json`);
          })();
  return new ReadOnlyGateway({ config: endpointConfig, transport });
}
