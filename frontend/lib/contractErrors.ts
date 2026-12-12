import { decodeErrorResult, type Abi } from 'viem';
import { REGISTRY_ABI, REGISTRY_ERROR_TEXT } from '@/lib/contracts/registry';

const FALLBACK = 'The transaction did not go through. Check your connection and try again.';
const USER_REJECTED = /user rejected|rejected the request|denied/i;

/** A readable message for a failed onchain call; never a hex dump. */
export function describeContractError(error: unknown, abi: Abi = REGISTRY_ABI): string {
  const text = error instanceof Error ? `${error.message} ${String((error as { details?: unknown }).details ?? '')}` : '';
  if (USER_REJECTED.test(text)) return 'You cancelled the request.';

  for (const name of Object.keys(REGISTRY_ERROR_TEXT)) {
    if (new RegExp(`\\b${name}\\b`).test(text)) return REGISTRY_ERROR_TEXT[name];
  }
  for (const data of text.match(/0x[0-9a-fA-F]{8,}/g) ?? []) {
    try {
      const { errorName } = decodeErrorResult({ abi, data: data as `0x${string}` });
      if (REGISTRY_ERROR_TEXT[errorName]) return REGISTRY_ERROR_TEXT[errorName];
    } catch {
      // Not an error from this ABI; keep looking.
    }
  }
  return FALLBACK;
}
