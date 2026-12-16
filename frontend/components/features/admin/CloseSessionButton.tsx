'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useRegistryWrite } from '@/hooks/useRegistryWrite';
import { describeContractError } from '@/lib/contractErrors';
import { queryKeys } from '@/lib/api/queryKeys';

interface CloseSessionButtonProps {
  sessionId: string;
  sessionName: string;
}

export default function CloseSessionButton({ sessionId, sessionName }: CloseSessionButtonProps) {
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);

  const refreshSessions = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.meetings() }),
      queryClient.invalidateQueries({ queryKey: queryKeys.session(sessionId) }),
    ]);

  const { mutate, isPending, error, reset } = useRegistryWrite();
  const close = () =>
    mutate(
      { functionName: 'closeSession', args: [BigInt(sessionId)] },
      {
        onSuccess: refreshSessions,
        onError: () => {
          setConfirming(false);
          // The meeting may have changed even though the call failed, so reload the truth.
          void refreshSessions();
        },
      },
    );

  if (isPending) {
    return <span className="text-content-secondary text-xs">Closing&hellip;</span>;
  }

  if (confirming) {
    return (
      <span role="group" aria-label={`Close ${sessionName}`} className="flex items-center gap-2 text-xs">
        <span className="text-content-secondary">End meeting? A second officer must then confirm it.</span>
        <button type="button" onClick={close} className="text-status-neg font-medium">
          Yes, end
        </button>
        <button
          type="button"
          onClick={() => setConfirming(false)}
          className="text-content-secondary hover:text-content font-medium"
        >
          Cancel
        </button>
      </span>
    );
  }

  return (
    <span className="flex items-center gap-2">
      {error && (
        <span role="alert" className="text-status-neg text-xs max-w-[220px] text-left">
          {describeContractError(error)}
        </span>
      )}
      <button
        type="button"
        onClick={() => {
          reset();
          setConfirming(true);
        }}
        className="text-status-neg text-xs font-medium"
      >
        End meeting
      </button>
    </span>
  );
}
