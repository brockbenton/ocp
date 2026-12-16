'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { usePrivy } from '@privy-io/react-auth';
import { getMyProfile, updateMyProfile, type ProfilePatch } from '@/lib/api/profile';
import { queryKeys } from '@/lib/api/queryKeys';
import { requireIdentityToken, retryUnlessForbidden } from '@/lib/api/client';
import { shortenAddress } from '@/lib/address';
import { smartWalletAddressOf } from '@/lib/identity';

export function useProfile() {
  const { ready, authenticated, user } = usePrivy();
  return useQuery({
    queryKey: queryKeys.myProfile(user?.id),
    queryFn: async () => getMyProfile(await requireIdentityToken()),
    enabled: ready && authenticated,
    retry: retryUnlessForbidden,
  });
}

export function useUpdateProfile() {
  const { user } = usePrivy();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (patch: ProfilePatch) => updateMyProfile(patch, await requireIdentityToken()),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKeys.myProfile(user?.id), data);
    },
  });
}

/**
 * The signed-in member's smart wallet address, the same value before and after the
 * profile loads. The profile's address is only a fallback while Privy has no smart wallet.
 */
export function useMemberAddress(): string | undefined {
  const { user } = usePrivy();
  const { data: profile } = useProfile();
  return smartWalletAddressOf(user) ?? profile?.walletAddress;
}

// Never the raw email: chosen username → shortened wallet → generic fallback.
export function useDisplayName(): string {
  const { data: profile } = useProfile();
  const address = useMemberAddress();
  if (profile?.username) return profile.username;
  if (address) return shortenAddress(address);
  return 'Member';
}
