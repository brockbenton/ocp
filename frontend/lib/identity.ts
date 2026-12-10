import type { User } from '@privy-io/react-auth';

/**
 * The member's identity: their Privy smart wallet, lowercase. It owns their
 * attendance tokens and Standing, and signs check-ins and votes. The embedded
 * wallet under it is only its signer, and linked external wallets are never identities.
 */
export function smartWalletAddressOf(user: User | null | undefined): string | undefined {
  return user?.linkedAccounts
    .find((account) => account.type === 'smart_wallet')
    ?.address.toLowerCase();
}
