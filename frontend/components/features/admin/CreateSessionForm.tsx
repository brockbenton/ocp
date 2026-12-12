'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { usePrivy } from '@privy-io/react-auth';
import { listMeetings } from '@/lib/api/sessions';
import { queryKeys } from '@/lib/api/queryKeys';
import { requireIdentityToken } from '@/lib/api/client';
import { useRegistryWrite } from '@/hooks/useRegistryWrite';
import { describeContractError } from '@/lib/contractErrors';
import {
  MAX_ATTENDEES_LIMIT,
  dayAtCurrentTime,
  newMeetingId,
  semesterOf,
  suggestMaxAttendees,
} from '@/lib/meeting';

interface CreateSessionFormProps {
  onSuccess: (sessionId: string) => void;
}

export default function CreateSessionForm({ onSuccess }: CreateSessionFormProps) {
  const { authenticated } = usePrivy();
  const [name, setName] = useState('');
  const [date, setDate] = useState('');
  // Null until the officer edits it, so the suggestion follows the recent meetings.
  const [typedMax, setTypedMax] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState('');
  const write = useRegistryWrite();

  const { data: meetings } = useQuery({
    queryKey: queryKeys.meetings(),
    queryFn: async () => listMeetings(await requireIdentityToken()),
    enabled: authenticated,
  });
  const suggested = suggestMaxAttendees(meetings ?? []);
  const maxAttendees = typedMax ?? String(suggested);
  const maxValue = Number(maxAttendees);
  const maxValid = Number.isInteger(maxValue) && maxValue >= 1 && maxValue <= MAX_ATTENDEES_LIMIT;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !date || !maxValid) return;
    setErrorMessage('');
    const when = dayAtCurrentTime(date);
    const id = newMeetingId();
    write.mutate(
      {
        functionName: 'createSession',
        args: [id, BigInt(Math.floor(when.getTime() / 1000)), name.trim(), semesterOf(when), maxValue, ''],
      },
      {
        onSuccess: () => {
          setName('');
          setDate('');
          setTypedMax(null);
          onSuccess(id.toString());
        },
        onError: (err) => setErrorMessage(describeContractError(err)),
      },
    );
  };

  return (
    <section>
      <h2 className="text-base font-medium text-content mb-4">Start a meeting</h2>
      <form onSubmit={handleSubmit} className="bg-surface border border-line rounded-xl p-6 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="space-y-1">
            <label htmlFor="meeting-name" className="block text-sm font-medium text-content">Meeting name</label>
            <input
              id="meeting-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Kickoff"
              className="w-full border border-line rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green"
              required
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="meeting-date" className="block text-sm font-medium text-content">Date</label>
            <input
              id="meeting-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full border border-line rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green"
              required
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="meeting-max" className="block text-sm font-medium text-content">Max attendees</label>
            <input
              id="meeting-max"
              type="number"
              min={1}
              max={MAX_ATTENDEES_LIMIT}
              value={maxAttendees}
              onChange={(e) => setTypedMax(e.target.value)}
              className="w-full border border-line rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green"
              required
            />
            <p className="text-xs text-content-secondary">
              Suggested from recent meetings. Fixed onchain once the meeting starts.
            </p>
          </div>
        </div>

        {errorMessage && <p role="alert" className="text-status-neg text-sm">{errorMessage}</p>}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={write.isPending || !maxValid}
            className="py-2 px-5 rounded-lg bg-content text-canvas text-sm font-semibold hover:bg-content-secondary disabled:opacity-50 transition-colors"
          >
            {write.isPending ? 'Waiting for your wallet…' : 'Start meeting'}
          </button>
        </div>
      </form>
    </section>
  );
}
