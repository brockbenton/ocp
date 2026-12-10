'use client';

import { PrivyProvider } from '@privy-io/react-auth';
import { SmartWalletsProvider } from '@privy-io/react-auth/smart-wallets';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CHAIN, STANDING_ELIGIBILITY_NOTE } from '@/lib/constants';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
    },
  },
});

interface AppProvidersProps {
  children: React.ReactNode;
}

export default function AppProviders({ children }: AppProvidersProps) {
  // No `typeof window` gate on purpose: it would fork server vs. first client
  // paint, forcing a hydration mismatch that re-mounts the (SSR-safe) provider.
  // next.config.mjs fails the build when this env var is missing.
  return (
    <QueryClientProvider client={queryClient}>
      <PrivyProvider
        appId={process.env.NEXT_PUBLIC_PRIVY_APP_ID as string}
        config={{
          defaultChain: CHAIN,
          supportedChains: [CHAIN],
          appearance: {
            theme: 'dark',
            accentColor: '#22D974',
            loginMessage: STANDING_ELIGIBILITY_NOTE,
          },
          embeddedWallets: {
            ethereum: {
              createOnLogin: 'users-without-wallets',
            },
          },
          loginMethods: ['email', 'google', 'passkey'],
        }}
      >
        {/* Members act through a Coinbase smart wallet whose gas the club's paymaster
            sponsors (set in the Privy dashboard), so nobody needs ETH. Delegated
            actions and session signers stay off: the app can never sign for a member. */}
        <SmartWalletsProvider>{children}</SmartWalletsProvider>
      </PrivyProvider>
    </QueryClientProvider>
  );
}
