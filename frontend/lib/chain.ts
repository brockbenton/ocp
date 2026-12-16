import { createPublicClient, http } from 'viem';
import { CHAIN } from '@/lib/constants';

// Reads and receipts only; every write goes through the member's smart wallet.
// An RPC override keeps the public default from being rate limited in production.
export const publicClient = createPublicClient({
  chain: CHAIN,
  transport: http(process.env.NEXT_PUBLIC_RPC_URL || undefined),
});
