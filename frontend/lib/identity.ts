import type { LinkedAccountWithMetadata, User } from '@privy-io/react-auth';

type SmartWalletAccount = Extract<LinkedAccountWithMetadata, { type: 'smart_wallet' }>;

/**
 * The user's Coinbase Smart Wallet, lowercase: the same rule the backend uses to identify a
 * member. It may not be deployed yet, and tokens can be minted to it before it is. The
 * embedded owner key and linked external wallets are never identities.
 */
export function smartWalletOf(user: User | null | undefined): string | undefined {
  return user?.linkedAccounts
    .find(
      (account): account is SmartWalletAccount =>
        account.type === 'smart_wallet' && account.smartWalletType === 'coinbase_smart_wallet',
    )
    ?.address.toLowerCase();
}
