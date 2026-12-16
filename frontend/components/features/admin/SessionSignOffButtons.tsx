'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { getSession } from '@/lib/api/admin';
import { queryKeys } from '@/lib/api/queryKeys';
import { requireIdentityToken } from '@/lib/api/client';
import { useOfficerActions } from '@/hooks/useOfficerActions';
import { registryErrorMessage } from '@/lib/registry';

type SignOffAction = 'closeSession' | 'confirmSession' | 'rejectSession';

interface SignOffButtonsProps {
  sessionId: string;
  sessionName: string;
  /** What the officer can do next: close an open session, or confirm or reject a pending one. */
  actions: SignOffAction[];
}

const LABELS: Record<SignOffAction, { button: string; question: string; yes: string; busy: string; danger: boolean }> = {
  closeSession: { button: 'Close', question: 'Close for good?', yes: 'Yes, close', busy: 'Closing…', danger: true },
  confirmSession: { button: 'Confirm', question: 'Confirm the attendee list?', yes: 'Yes, confirm', busy: 'Confirming…', danger: false },
  rejectSession: { button: 'Reject', question: 'Reject this session?', yes: 'Yes, reject', busy: 'Rejecting…', danger: true },
};

/**
 * Officer sign-off controls. Each one is a transaction from the officer's own wallet: one
 * officer closes, a different officer confirms or rejects. The registry enforces both.
 */
export default function SessionSignOffButtons({ sessionId, sessionName, actions }: SignOffButtonsProps) {
  const queryClient = useQueryClient();
  const send = useOfficerActions();
  const [pending, setPending] = useState<SignOffAction | null>(null);

  const refreshSessions = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.adminSessions() }),
      queryClient.invalidateQueries({ queryKey: queryKeys.session(sessionId) }),
    ]);

  const { mutate, isPending, variables, error, reset } = useMutation({
    mutationFn: async (action: SignOffAction) => {
      await send({ functionName: action, args: [BigInt(sessionId)] });
      // Have the backend re-read the registry so the list shows the new status right away.
      await getSession(sessionId, await requireIdentityToken());
    },
    onSuccess: refreshSessions,
    onError: () => {
      setPending(null);
      // The session may have changed even though the call failed, so reload the truth.
      void refreshSessions();
    },
  });

  if (isPending && variables) {
    return <span className="text-content-secondary text-xs">{LABELS[variables].busy}</span>;
  }

  if (pending) {
    const label = LABELS[pending];
    return (
      <span role="group" aria-label={`${label.button} ${sessionName}`} className="flex items-center gap-2 text-xs">
        <span className="text-content-secondary">{label.question}</span>
        <button
          type="button"
          onClick={() => mutate(pending)}
          className={`${label.danger ? 'text-status-neg' : 'text-status-pos'} font-medium`}
        >
          {label.yes}
        </button>
        <button type="button" onClick={() => setPending(null)} className="text-content-secondary hover:text-content font-medium">
          Cancel
        </button>
      </span>
    );
  }

  return (
    <span className="flex items-center gap-3">
      {error && (
        <span role="alert" className="text-status-neg text-xs max-w-[220px] text-left">
          {registryErrorMessage(error)}
        </span>
      )}
      {actions.map((action) => (
        <button
          key={action}
          type="button"
          onClick={() => {
            reset();
            setPending(action);
          }}
          className={`${LABELS[action].danger ? 'text-status-neg' : 'text-status-pos'} text-xs font-medium`}
        >
          {LABELS[action].button}
        </button>
      ))}
    </span>
  );
}
