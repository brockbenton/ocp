'use client';

import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { getSession, listAdminSessions } from '@/lib/api/admin';
import { queryKeys } from '@/lib/api/queryKeys';
import { suggestCapacity } from '@/lib/capacity';
import { requireIdentityToken } from '@/lib/api/client';
import { useOfficerActions } from '@/hooks/useOfficerActions';
import { MAX_ATTENDEES, registryErrorMessage, semesterForDay } from '@/lib/registry';

interface CreateSessionFormProps {
  onSuccess: () => void;
}

// Keeps the picked day in local time, and the meeting timer starts from this time of day.
function dayAtCurrentTime(day: string): Date {
  const [year, month, date] = day.split('-').map(Number);
  const at = new Date();
  at.setFullYear(year, month - 1, date);
  return at;
}

export default function CreateSessionForm({ onSuccess }: CreateSessionFormProps) {
  const [name, setName] = useState('');
  const [date, setDate] = useState('');
  // Null until the officer types, so the suggestion follows the recent meetings once they load.
  const [typedCapacity, setTypedCapacity] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState('');
  const send = useOfficerActions();

  const { data: sessions } = useQuery({
    queryKey: queryKeys.adminSessions(),
    queryFn: async () => listAdminSessions(await requireIdentityToken()),
  });
  const suggested = suggestCapacity(sessions ?? []);
  const maxAttendees = typedCapacity ?? suggested;
  const hasHistory = (sessions ?? []).some((s) => !s.legacy && s.signOffStatus === 'CONFIRMED');

  const { mutate, isPending } = useMutation({
    mutationFn: async () => {
      // The officer's own wallet creates the session on-chain; the id is a timestamp, unique per call.
      const sessionId = Date.now().toString();
      const when = dayAtCurrentTime(date);
      await send({
        functionName: 'createSession',
        args: [BigInt(sessionId), BigInt(Math.floor(when.getTime() / 1000)), name.trim(), semesterForDay(date), maxAttendees, ''],
      });
      // The transaction is the success point. Asking the backend to mirror it now is only a
      // shortcut: if it fails, the indexer picks the session up, and a retry would duplicate it.
      try {
        await getSession(sessionId, await requireIdentityToken());
      } catch {
        // Fine: the list refresh below catches up.
      }
    },
    onSuccess: () => {
      setName('');
      setDate('');
      setTypedCapacity(null);
      setErrorMessage('');
      onSuccess();
    },
    onError: (err) => {
      setErrorMessage(registryErrorMessage(err));
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !date) return;
    setErrorMessage('');
    mutate();
  };

  return (
    <section>
      <h2 className="text-base font-medium text-content mb-4">Create Session</h2>
      <form
        onSubmit={handleSubmit}
        className="bg-surface border border-line rounded-xl p-6 space-y-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1">
            <label className="block text-sm font-medium text-content">Meeting Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Kickoff"
              className="w-full border border-line rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green"
              required
            />
          </div>
          <div className="space-y-1">
            <label className="block text-sm font-medium text-content">Date</label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full border border-line rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green"
              required
            />
          </div>
          <div className="space-y-1">
            <label className="block text-sm font-medium text-content">Capacity</label>
            <input
              type="number"
              min={1}
              max={MAX_ATTENDEES}
              value={maxAttendees}
              onChange={(e) => setTypedCapacity(Number(e.target.value))}
              className="w-full border border-line rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green"
              required
            />
            <p className="text-xs text-content-secondary">
              {hasHistory ? 'Suggested from recent meetings.' : 'Default capacity.'} Fixed once the meeting starts.
            </p>
          </div>
        </div>

        {errorMessage && <p className="text-status-neg text-sm">{errorMessage}</p>}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={isPending}
            className="py-2 px-5 rounded-lg bg-content text-canvas text-sm font-semibold hover:bg-content-secondary disabled:opacity-50 transition-colors"
          >
            {isPending ? 'Waiting for your wallet…' : 'Create Session'}
          </button>
        </div>
      </form>
    </section>
  );
}
