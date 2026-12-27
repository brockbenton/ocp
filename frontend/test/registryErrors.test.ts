import { describe, expect, it } from 'vitest';
import { encodeErrorResult } from 'viem';
import { PendingMintsError, REGISTRY_ABI, registryErrorMessage, semesterForDay } from '@/lib/registry';

describe('registryErrorMessage', () => {
  it('does not read the function name rejectSession as a cancelled prompt', () => {
    const err = new Error('rejectSession reverted with SameOfficer()');
    expect(registryErrorMessage(err)).toMatch(/different officer/);
  });

  it('reports a cancelled prompt', () => {
    expect(registryErrorMessage(new Error('User rejected the request.'))).toBe('The request was cancelled.');
  });

  it('decodes raw revert data from a bundler error', () => {
    const data = encodeErrorResult({ abi: REGISTRY_ABI, errorName: 'NotPending' });
    expect(registryErrorMessage(new Error(`UserOperation reverted: ${data}`))).toMatch(/not waiting for confirmation/);
  });

  it('explains queued check-ins before closing', () => {
    expect(registryErrorMessage(new PendingMintsError(2))).toContain('still being recorded');
  });
});

describe('semesterForDay', () => {
  it('uses the picked calendar day, not the timezone it is read in', () => {
    expect(semesterForDay('2026-12-31')).toBe('Fall 2026');
    expect(semesterForDay('2026-07-31')).toBe('Spring 2026');
    expect(semesterForDay('2027-01-01')).toBe('Spring 2027');
  });
});
