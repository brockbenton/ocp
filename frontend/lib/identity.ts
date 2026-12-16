import type { User, WalletWithMetadata } from '@privy-io/react-auth';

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

/**
 * The Privy embedded wallet that signs for the smart wallet, lowercase. It holds the
 * exportable key; the member's identity is the smart wallet above.
 */
export function embeddedAddressOf(user: User | null | undefined): string | undefined {
  return user?.linkedAccounts
    .filter(
      (account): account is WalletWithMetadata =>
        account.type === 'wallet' &&
        account.walletClientType === 'privy' &&
        account.chainType === 'ethereum' &&
        !account.imported,
    )
    .sort((a, b) => (a.walletIndex ?? 0) - (b.walletIndex ?? 0))[0]
    ?.address.toLowerCase();
}
