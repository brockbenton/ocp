'use client';

import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui';
import type { Meeting } from '@/lib/api/sessions';
import { queryKeys } from '@/lib/api/queryKeys';
import { shortenAddress } from '@/lib/address';
import { useRegistryWrite } from '@/hooks/useRegistryWrite';
import { describeContractError } from '@/lib/contractErrors';

interface ReviewRowProps {
  meeting: Meeting;
  /** The signed-in officer's wallet, lowercase. */
  me: string | undefined;
}

export default function ReviewRow({ meeting, me }: ReviewRowProps) {
  const queryClient = useQueryClient();
  const { mutate, isPending, error, variables } = useRegistryWrite();
  // The contract refuses it too; this only saves a doomed wallet prompt.
  const closedByMe = !!me && meeting.closer?.toLowerCase() === me;

  const act = (functionName: 'confirmSession' | 'rejectSession') =>
    mutate(
      { functionName, args: [BigInt(meeting.sessionId)] },
      { onSettled: () => void queryClient.invalidateQueries({ queryKey: queryKeys.meetings() }) },
    );

  return (
    <li className="rounded-xl border border-line bg-surface p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-base font-medium text-content">{meeting.name}</p>
          <p className="mt-1 text-sm text-content-secondary">
            {new Date(meeting.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
            {' · '}
            {meeting.minted} attendee{meeting.minted === 1 ? '' : 's'}
            {meeting.closer && ` · ended by ${shortenAddress(meeting.closer)}`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="primary"
            size="sm"
            disabled={isPending || closedByMe}
            onClick={() => act('confirmSession')}
          >
            {isPending && variables?.functionName === 'confirmSession' ? 'Confirming…' : 'Confirm'}
          </Button>
          <Button
            variant="destructive"
            size="sm"
            disabled={isPending}
            onClick={() => act('rejectSession')}
          >
            {isPending && variables?.functionName === 'rejectSession' ? 'Rejecting…' : 'Reject'}
          </Button>
        </div>
      </div>
      <p className="mt-3 text-xs text-content-secondary">
        Confirming gives each attendee 10 Standing. If another meeting already counted in the last 12 hours,
        this one is confirmed but earns no Standing. Rejecting is permanent.
      </p>
      {closedByMe && (
        <p className="mt-2 text-xs text-status-warn">
          You ended this meeting, so a different officer must confirm it. You can still reject it.
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-xs text-status-neg">
          {describeContractError(error)}
        </p>
      )}
    </li>
  );
}
