'use client';

import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui';
import { queryKeys } from '@/lib/api/queryKeys';
import { publicClient } from '@/lib/chain';
import { CONTRACT_ADDRESS } from '@/lib/constants';
import { REGISTRY_ABI, registryErrorMessage } from '@/lib/registry';
import { shortenAddress } from '@/lib/address';
import { useWalletAddress } from '@/hooks/useProfile';
import { useOfficerActions } from '@/hooks/useOfficerActions';

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const REFRESH_MS = 30_000;
const DATE_TIME: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' };

/** Pause or resume check-ins. Pausing blocks minting only; Standing is untouched. */
export default function PauseControls() {
  const me = useWalletAddress() as `0x${string}` | undefined;
  const send = useOfficerActions();
  // After a call, read at or past its block so a node that is a block behind cannot show old state.
  const [minBlock, setMinBlock] = useState<bigint | undefined>();

  const { data, isError, refetch } = useQuery({
    queryKey: queryKeys.registryPause(me, minBlock?.toString()),
    enabled: !!me,
    refetchInterval: REFRESH_MS,
    queryFn: async () => {
      const read = { address: CONTRACT_ADDRESS, abi: REGISTRY_ABI, blockNumber: minBlock } as const;
      const [pausedUntil, nextPauseAt, approver, block] = await Promise.all([
        publicClient.readContract({ ...read, functionName: 'pausedUntil' }),
        publicClient.readContract({ ...read, functionName: 'nextPauseAt', args: [me!] }),
        publicClient.readContract({ ...read, functionName: 'unpauseApprover' }),
        publicClient.getBlock({ blockNumber: minBlock }),
      ]);
      return { pausedUntil: Number(pausedUntil), nextPauseAt: Number(nextPauseAt), approver, now: Number(block.timestamp) };
    },
  });

  const { mutate, isPending, error } = useMutation({
    mutationFn: async (functionName: 'pauseMinting' | 'unpauseMinting') => {
      const hash = await send({ functionName });
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      if (receipt.status !== 'success') throw new Error('The transaction reverted.');
      setMinBlock(receipt.blockNumber);
    },
  });

  if (isError) {
    return (
      <section className="rounded-xl border border-line bg-surface p-5">
        <h2 className="text-base font-medium text-content">Check-ins</h2>
        <p role="alert" className="mt-1 text-sm text-status-neg">Couldn&apos;t read the pause state from the chain.</p>
        <Button className="mt-3" size="sm" variant="outline" onClick={() => void refetch()}>
          Retry
        </Button>
      </section>
    );
  }
  if (!data) {
    return (
      <section className="rounded-xl border border-line bg-surface p-5">
        <h2 className="text-base font-medium text-content">Check-ins</h2>
        <p className="mt-1 text-sm text-content-secondary">Loading…</p>
      </section>
    );
  }
  const paused = data.pausedUntil > data.now;
  const approvedByMe = data.approver.toLowerCase() === me?.toLowerCase();
  const cooling = data.nextPauseAt > data.now;
  const at = (seconds: number) => new Date(seconds * 1000).toLocaleString('en-US', DATE_TIME);

  return (
    <section className="rounded-xl border border-line bg-surface p-5">
      <h2 className="text-base font-medium text-content">Check-ins</h2>
      {paused ? (
        <>
          <p className="mt-1 text-sm text-status-warn">Paused until {at(data.pausedUntil)}. Nobody can check in.</p>
          <p className="mt-1 text-xs text-content-secondary">
            Resuming needs two officers.
            {data.approver !== ZERO_ADDRESS && ` ${shortenAddress(data.approver)} approved (void if they are no longer an officer).`}
          </p>
          <Button className="mt-3" size="sm" disabled={isPending || approvedByMe} onClick={() => mutate('unpauseMinting')}>
            {approvedByMe ? 'You approved. Waiting for a second officer' : isPending ? 'Waiting for your wallet…' : 'Approve resume'}
          </Button>
        </>
      ) : (
        <>
          <p className="mt-1 text-sm text-content-secondary">
            Open. Pausing stops check-ins for up to 14 days; each officer can pause once every 30 days.
          </p>
          <Button className="mt-3" size="sm" variant="destructive" disabled={isPending || cooling} onClick={() => mutate('pauseMinting')}>
            {isPending ? 'Waiting for your wallet…' : 'Pause check-ins'}
          </Button>
          {cooling && <p className="mt-2 text-xs text-content-secondary">You can pause again {at(data.nextPauseAt)}.</p>}
        </>
      )}
      {error && (
        <p role="alert" className="mt-2 text-xs text-status-neg">
          {registryErrorMessage(error)}
        </p>
      )}
    </section>
  );
}
