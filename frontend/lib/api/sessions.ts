import { apiRequest } from './client';

/** Onchain state of a meeting, as the backend indexer reports it. */
export type MeetingState = 'open' | 'pending' | 'confirmed' | 'rejected' | 'voided';

/**
 * One meeting from `GET /sessions` (officer only). The backend is still fixing the exact
 * field names; this wrapper is the only place that knows them.
 */
export interface Meeting {
  sessionId: string;
  name: string;
  /** ISO timestamp of the meeting date. */
  date: string;
  semester: string;
  state: MeetingState;
  /** Officer wallet that created it. */
  createdBy: string;
  /** Officer wallet that closed it; null while open. */
  closer: string | null;
  maxAttendees: number;
  /** Tokens minted onchain. */
  minted: number;
  attendeeCount: number;
}

export async function listMeetings(token: string, state?: MeetingState): Promise<Meeting[]> {
  const query = state ? `?state=${encodeURIComponent(state)}` : '';
  return apiRequest<Meeting[]>(`/sessions${query}`, { token });
}
