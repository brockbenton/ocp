'use client';

export const dynamic = 'force-dynamic';

import { usePrivy } from '@privy-io/react-auth';
import { useQuery } from '@tanstack/react-query';
import AdminPageHeader from '@/components/features/admin/AdminPageHeader';
import ReviewRow from '@/components/features/admin/ReviewRow';
import { listMeetings } from '@/lib/api/sessions';
import { queryKeys } from '@/lib/api/queryKeys';
import { requireIdentityToken, retryUnlessForbidden } from '@/lib/api/client';
import { useMemberAddress } from '@/hooks/useProfile';

export default function AdminReviewPage() {
  const { authenticated } = usePrivy();
  const me = useMemberAddress();

  const { data: pending, isLoading, error } = useQuery({
    queryKey: queryKeys.meetings('pending'),
    queryFn: async () => listMeetings(await requireIdentityToken(), 'pending'),
    enabled: authenticated,
    retry: retryUnlessForbidden,
  });

  return (
    <div className="space-y-8">
      <AdminPageHeader
        title="Review"
        caption="Meetings ended by another officer. Nothing counts toward Standing until a different officer confirms it."
      />
      {isLoading ? (
        <div className="flex justify-center py-12">
          <div className="w-8 h-8 border-4 border-green border-t-transparent rounded-full animate-spin" />
        </div>
      ) : error ? (
        <p role="alert" className="text-status-neg text-sm text-center py-12">
          Couldn&apos;t load meetings waiting for review.
        </p>
      ) : !pending?.length ? (
        <p className="text-content-secondary text-sm text-center py-12">Nothing waiting for review.</p>
      ) : (
        <ul className="space-y-3">
          {pending.map((meeting) => (
            <ReviewRow key={meeting.sessionId} meeting={meeting} me={me} />
          ))}
        </ul>
      )}
    </div>
  );
}
