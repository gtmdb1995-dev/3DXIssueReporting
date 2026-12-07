import type { ApiResponse, Transport } from '../../types';

/**
 * Live platform transport. Stub until milestone M6: it will send gateway-approved requests with
 * WAFData.authenticatedRequest. Until then every call is refused.
 */
export function createWafDataTransport(): Transport {
  return {
    name: 'wafdata',
    send(): Promise<ApiResponse> {
      return Promise.reject(new Error('The live platform transport is not enabled yet (PLAN.md M6).'));
    },
  };
}
