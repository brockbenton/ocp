import { describe, expect, it } from 'vitest';
import { suggestCapacity } from '@/lib/capacity';
import { DEFAULT_MAX_ATTENDEES } from '@/lib/registry';
import type { SessionWithCount } from '@/types';

const session = (over: Partial<SessionWithCount>): SessionWithCount =>
  ({
    id: 'r',
    sessionId: '1',
    registryAddress: '0x0',
    legacy: false,
    name: 'm',
    date: '2026-09-01T00:00:00.000Z',
    semester: 'Fall 2026',
    createdBy: null,
    signOffStatus: 'CONFIRMED',
    txHash: null,
    closeTxHash: null,
    onchainStatus: 'CONFIRMED',
    closedAt: null,
    createdAt: '2026-09-01T00:00:00.000Z',
    attendeeCount: 0,
    ...over,
  }) as SessionWithCount;

describe('suggestCapacity', () => {
  it('uses the default for a new club, ignoring unconfirmed and legacy meetings', () => {
    expect(suggestCapacity([])).toBe(DEFAULT_MAX_ATTENDEES);
    expect(suggestCapacity([session({ signOffStatus: 'PENDING', attendeeCount: 90 }), session({ legacy: true, attendeeCount: 90 })])).toBe(
      DEFAULT_MAX_ATTENDEES,
    );
  });

  it('adds 25% headroom over the busiest of the last five confirmed meetings', () => {
    const meetings = ['01', '02', '03', '04', '05', '06'].map((d, i) =>
      session({ date: `2026-09-${d}T00:00:00.000Z`, attendeeCount: i === 0 ? 280 : 20 + i }),
    );
    expect(suggestCapacity(meetings)).toBe(Math.ceil(25 * 1.25));
  });

  it('never exceeds the onchain cap', () => {
    expect(suggestCapacity([session({ attendeeCount: 299 })])).toBe(300);
  });
});
