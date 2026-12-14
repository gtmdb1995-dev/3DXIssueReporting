/**
 * Offline transport: answers gateway-approved requests from the synthetic data set, no network.
 */
import type { ApiResponse, ApprovedRequest, Transport } from '../../types';
import { interpret } from './interpreter';
import { DataStore } from './store';
import { generateDataSet } from './synthetic/generate';

export interface OfflineOptions {
  /** YYYY-MM-DD reference date of the synthetic data (the app passes today's local date). */
  readonly asOf: string;
  readonly seed?: number;
}

/** Answers gateway-approved requests from the built-in synthetic data set. Never touches the network. */
export function createOfflineTransport(options: OfflineOptions): Transport & { readonly store: () => DataStore } {
  let store: DataStore | undefined;
  const getStore = () => (store ??= new DataStore(generateDataSet({ asOf: options.asOf, seed: options.seed ?? 1 })));
  return {
    name: 'offline',
    store: getStore,
    async send(request: ApprovedRequest): Promise<ApiResponse> {
      const response = interpret(getStore(), request);
      return { ...response, bytes: new TextEncoder().encode(JSON.stringify(response.body)).length };
    },
  };
}
