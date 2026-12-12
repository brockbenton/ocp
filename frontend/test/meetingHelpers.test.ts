import { describe, expect, it } from 'vitest';
import { encodeErrorResult } from 'viem';
import { REGISTRY_ABI } from '@/lib/contracts/registry';
import { describeContractError } from '@/lib/contractErrors';
import { DEFAULT_MAX_ATTENDEES, semesterOf, suggestMaxAttendees } from '@/lib/meeting';
import type { Meeting } from '@/lib/api/sessions';

const meeting = (over: Partial<Meeting>): Meeting => ({
  sessionId: '1',
  name: 'm',
  date: '2026-09-01T00:00:00.000Z',
  semester: 'Fall 2026',
  state: 'confirmed',
  createdBy: '0x0',
  closer: null,
  maxAttendees: 100,
  minted: 0,
  attendeeCount: 0,
  ...over,
});

describe('suggestMaxAttendees', () => {
  it('falls back to a default for a new club', () => {
    expect(suggestMaxAttendees([])).toBe(DEFAULT_MAX_ATTENDEES);
    expect(suggestMaxAttendees([meeting({ state: 'pending', attendeeCount: 90 })])).toBe(DEFAULT_MAX_ATTENDEES);
  });

  it('adds 25% headroom over the best of the last five counted meetings', () => {
    const dates = ['01', '02', '03', '04', '05', '06'];
    const meetings = dates.map((d, i) =>
      // The oldest meeting (a huge one) falls outside the window.
      meeting({ date: `2026-09-${d}T00:00:00.000Z`, attendeeCount: i === 0 ? 280 : 20 + i }),
    );
    expect(suggestMaxAttendees(meetings)).toBe(Math.ceil(25 * 1.25));
  });

  it('never exceeds the onchain cap', () => {
    expect(suggestMaxAttendees([meeting({ attendeeCount: 299 })])).toBe(300);
  });
});

describe('semesterOf', () => {
  it('names the season from the month', () => {
    expect(semesterOf(new Date(2026, 0, 15))).toBe('Spring 2026');
    expect(semesterOf(new Date(2026, 5, 15))).toBe('Summer 2026');
    expect(semesterOf(new Date(2026, 9, 15))).toBe('Fall 2026');
  });
});

describe('describeContractError', () => {
  it('names the registry error in a revert message', () => {
    expect(describeContractError(new Error('reverted with SameOfficer()'))).toMatch(/different officer/);
  });

  it('decodes raw revert data from a bundler error', () => {
    const data = encodeErrorResult({ abi: REGISTRY_ABI, errorName: 'NotPending' });
    expect(describeContractError(new Error(`UserOperation reverted: ${data}`))).toMatch(/not waiting for review/);
  });

  it('reports a cancelled prompt and never dumps hex for unknown failures', () => {
    expect(describeContractError(new Error('User rejected the request.'))).toBe('You cancelled the request.');
    expect(describeContractError(new Error('boom 0xdeadbeefdeadbeef'))).not.toMatch(/0x/);
  });
});
