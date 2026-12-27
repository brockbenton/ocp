import { describe, expect, it } from 'vitest';
import { encodeErrorResult, keccak256, parseAbi, parseUnits, toBytes } from 'viem';
import { describeAction } from '@/lib/governance/actions';
import { buildDescription, descriptionHash } from '@/lib/governance/description';
import { governanceErrorMessage } from '@/lib/governance/errors';
import { splitDescription } from '@/lib/governance/proposals';
import { TEMPLATES, buildActions } from '@/lib/governance/templates';
import { GOVERNOR_ABI } from '@/lib/governor';

const REGISTRY = '0x1111111111111111111111111111111111111111' as const;
const TIMELOCK = '0x3333333333333333333333333333333333333333' as const;
const OLD = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const NEW = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const targets = { registry: REGISTRY, timelock: TIMELOCK };
const known = { registry: REGISTRY, timelock: TIMELOCK };

describe('buildActions', () => {
  it('grants the new officer before it revokes the old one, so the floor never dips', () => {
    const result = buildActions('swap-officer', { oldOfficer: OLD, newOfficer: NEW }, targets);
    if (!('actions' in result)) throw new Error(result.error);
    const [first, second] = result.actions.map((a) => describeAction(a, known).text);
    expect(result.actions).toHaveLength(2);
    expect(first).toMatch(/^Make 0xbbbb…bbbb an officer/i);
    expect(second).toMatch(/^Remove 0xaaaa…aaaa as an officer/i);
  });

  it('builds each single-step template on the registry', () => {
    const add = buildActions('add-officer', { newOfficer: NEW }, targets);
    const remove = buildActions('remove-officer', { oldOfficer: OLD }, targets);
    const voided = buildActions('void-meeting', { meetingId: '42' }, targets);
    const relay = buildActions('rotate-relay', { oldRelay: OLD, newRelay: NEW }, targets);
    for (const r of [add, remove, voided, relay]) {
      if (!('actions' in r)) throw new Error(r.error);
      expect(r.actions.every((a) => a.target === REGISTRY && a.value === BigInt(0))).toBe(true);
    }
    expect((voided as { actions: { data: string }[] }).actions).toHaveLength(1);
    expect((relay as { actions: unknown[] }).actions).toHaveLength(2);
  });

  it('makes a statement vote an empty call to the timelock, and refuses without one', () => {
    expect(buildActions('statement', {}, targets)).toEqual({ actions: [{ target: TIMELOCK, value: BigInt(0), data: '0x' }] });
    expect(buildActions('statement', {}, { registry: REGISTRY })).toHaveProperty('error');
  });

  it('rejects bad input in plain words', () => {
    expect(buildActions('swap-officer', { oldOfficer: OLD, newOfficer: OLD }, targets)).toEqual({ error: 'The two wallets must be different.' });
    expect(buildActions('add-officer', { newOfficer: 'alice' }, targets)).toMatchObject({ error: expect.stringContaining('wallet address') });
    expect(buildActions('void-meeting', { meetingId: 'abc' }, targets)).toMatchObject({ error: expect.stringContaining('number') });
  });

  it('refuses addresses the registry would reject when the proposal runs', () => {
    const zero = '0x0000000000000000000000000000000000000000';
    expect(buildActions('add-officer', { newOfficer: zero }, targets)).toMatchObject({ error: expect.stringContaining('cannot be') });
    expect(buildActions('add-officer', { newOfficer: TIMELOCK }, targets)).toMatchObject({ error: expect.stringContaining('cannot be') });
    expect(buildActions('swap-officer', { oldOfficer: OLD, newOfficer: REGISTRY }, targets)).toMatchObject({ error: expect.stringContaining('cannot be') });
    expect(buildActions('rotate-relay', { oldRelay: OLD, newRelay: zero }, targets)).toMatchObject({ error: expect.stringContaining('cannot be') });
    // The wallet being removed is not restricted: it may be anything.
    expect(buildActions('remove-officer', { oldOfficer: TIMELOCK }, targets)).toHaveProperty('actions');
  });

  it('has a form for every kind', () => {
    for (const template of Object.values(TEMPLATES)) expect(template.title).toBeTruthy();
  });
});

describe('proposal descriptions', () => {
  const proposer = '0xABCDEFabcdefABCDEFabcdefABCDEFabcdefABCD' as const;

  it('binds the proposal to its proposer and still reads back as a title and body', () => {
    const description = buildDescription('Replace\nan officer', 'Alice steps in.', proposer);
    expect(description.endsWith(`#proposer=${proposer.toLowerCase()}`)).toBe(true);
    expect(splitDescription(description)).toEqual({ title: 'Replace an officer', body: 'Alice steps in.' });
  });

  it('hashes the exact text, which is what queue and execute need', () => {
    const description = buildDescription('T', '', proposer);
    expect(descriptionHash(description)).toBe(keccak256(toBytes(description)));
  });
});

describe('governanceErrorMessage', () => {
  it('tells a member what they are short of', () => {
    const data = encodeErrorResult({
      abi: GOVERNOR_ABI,
      errorName: 'GovernorInsufficientProposerVotes',
      args: [OLD, parseUnits('12', 18), parseUnits('25', 18)],
    });
    expect(governanceErrorMessage(new Error(`reverted ${data}`))).toBe('You need 25 Standing to propose and have 12.');
  });

  it('decodes the errors a passed proposal can hit when it runs', () => {
    const floor = encodeErrorResult({ abi: parseAbi(['error OfficerFloor()']), errorName: 'OfficerFloor' });
    expect(governanceErrorMessage(new Error(`reverted ${floor}`))).toMatch(/fewer than two officers/);
    const timelock = encodeErrorResult({
      abi: parseAbi(['error TimelockUnexpectedOperationState(bytes32 operationId, bytes32 expectedStates)']),
      errorName: 'TimelockUnexpectedOperationState',
      args: [`0x${'11'.repeat(32)}`, `0x${'22'.repeat(32)}`],
    });
    expect(governanceErrorMessage(new Error(timelock))).toMatch(/Timelock is not ready/);
  });

  it('names a double vote, a cancelled prompt, and never dumps hex', () => {
    const data = encodeErrorResult({ abi: GOVERNOR_ABI, errorName: 'GovernorAlreadyCastVote', args: [OLD] });
    expect(governanceErrorMessage(new Error(data))).toMatch(/already voted/);
    expect(governanceErrorMessage(new Error('User rejected the request.'))).toBe('You cancelled the request.');
    expect(governanceErrorMessage(new Error('boom 0xdeadbeefdeadbeef'))).not.toMatch(/0x/);
  });
});
