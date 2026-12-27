import { describe, expect, it } from 'vitest';
import { encodeFunctionData, parseAbi, parseUnits } from 'viem';
import { scanInChunks } from '@/lib/governance/logs';
import { leadingOutcome, quorumProgress, splitDescription } from '@/lib/governance/proposals';
import { countdown, formatDuration, formatStanding } from '@/lib/governance/format';
import { ADMIN_ROLE, RELAY_ROLE, describeAction } from '@/lib/governance/actions';

const REGISTRY = '0x1111111111111111111111111111111111111111';
const GOVERNOR = '0x2222222222222222222222222222222222222222';
const TIMELOCK = '0x3333333333333333333333333333333333333333';
const ALICE = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const known = { registry: REGISTRY, governor: GOVERNOR, timelock: TIMELOCK };

describe('scanInChunks', () => {
  it('covers the range exactly once, in order, whatever the chunk size', async () => {
    const calls: [bigint, bigint][] = [];
    const out = await scanInChunks(BigInt(5), BigInt(27), BigInt(10), async (from, to) => {
      calls.push([from, to]);
      return [`${from}-${to}`];
    });
    expect(out).toEqual(['5-14', '15-24', '25-27']);
    expect(calls).toHaveLength(3);
  });

  it('returns nothing for an empty range and passes errors up', async () => {
    expect(await scanInChunks(BigInt(9), BigInt(8), BigInt(10), async () => ['x'])).toEqual([]);
    await expect(scanInChunks(BigInt(0), BigInt(5), BigInt(10), async () => { throw new Error('range too large'); })).rejects.toThrow('range too large');
  });
});

describe('splitDescription', () => {
  it('takes the title from the first line and hides the proposer suffix', () => {
    const description = `# Swap officers\n\nAlice replaces Bob.\n#proposer=0x${'ab'.repeat(20)}`;
    expect(splitDescription(description)).toEqual({ title: 'Swap officers', body: 'Alice replaces Bob.' });
  });

  it('copes with a bare one-line description', () => {
    expect(splitDescription('Just a sentence')).toEqual({ title: 'Just a sentence', body: '' });
    expect(splitDescription('').title).toBe('Untitled proposal');
  });
});

describe('quorum and outcome', () => {
  const live = (f: number, a: number, ab: number, quorum: number | null) => ({
    for: parseUnits(String(f), 18),
    against: parseUnits(String(a), 18),
    abstain: parseUnits(String(ab), 18),
    quorum: quorum === null ? null : parseUnits(String(quorum), 18),
  });

  it('is unknown until the snapshot, then counts For plus Abstain', () => {
    expect(quorumProgress(live(10, 0, 0, null))).toBeNull();
    expect(quorumProgress(live(30, 5, 20, 100))).toBe(0.5);
    expect(quorumProgress(live(500, 0, 0, 100))).toBe(1);
  });

  it('needs quorum before it can pass', () => {
    expect(leadingOutcome(live(30, 5, 0, 100))).toBe('needs-quorum');
    expect(leadingOutcome(live(80, 5, 20, 100))).toBe('passing');
    expect(leadingOutcome(live(60, 80, 50, 100))).toBe('failing');
    expect(leadingOutcome(live(1, 0, 0, null))).toBe('passing');
  });
});

describe('formatting', () => {
  it('shows Standing as a plain number', () => {
    expect(formatStanding(parseUnits('1234.56', 18))).toBe('1,234.6');
  });
  it('names durations and counts down', () => {
    expect(formatDuration(3 * 86_400)).toBe('3 days');
    expect(formatDuration(3_600)).toBe('1 hour');
    expect(countdown(1_000 + 2 * 86_400 + 4 * 3_600, 1_000)).toBe('2d 4h');
    expect(countdown(1_000 + 3 * 3_600 + 12 * 60, 1_000)).toBe('3h 12m');
    expect(countdown(1_045, 1_000)).toBe('45s');
    expect(countdown(900, 1_000)).toBe('now');
  });
});

describe('describeAction', () => {
  const roleAbi = parseAbi(['function grantRole(bytes32 role, address account)', 'function revokeRole(bytes32 role, address account)', 'function voidSession(uint256 id)', 'function setVotingPeriod(uint32 p)', 'function mystery(uint256 x)']);

  it('reads an officer grant and revoke on the registry', () => {
    const grant = encodeFunctionData({ abi: roleAbi, functionName: 'grantRole', args: [ADMIN_ROLE, ALICE] });
    const revoke = encodeFunctionData({ abi: roleAbi, functionName: 'revokeRole', args: [ADMIN_ROLE, ALICE] });
    expect(describeAction({ target: REGISTRY, value: BigInt(0), data: grant }, known)).toMatchObject({ recognized: true, text: expect.stringContaining('an officer of the registry') });
    expect(describeAction({ target: REGISTRY, value: BigInt(0), data: revoke }, known).text).toContain('Remove');
  });

  it('reads relay, void and settings changes only on the contract they belong to', () => {
    const relay = encodeFunctionData({ abi: roleAbi, functionName: 'grantRole', args: [RELAY_ROLE, ALICE] });
    expect(describeAction({ target: REGISTRY, value: BigInt(0), data: relay }, known).text).toContain('the relay of the registry');
    const voided = encodeFunctionData({ abi: roleAbi, functionName: 'voidSession', args: [BigInt(42)] });
    expect(describeAction({ target: REGISTRY, value: BigInt(0), data: voided }, known).text).toContain('meeting 42');
    const period = encodeFunctionData({ abi: roleAbi, functionName: 'setVotingPeriod', args: [5 * 86_400] });
    expect(describeAction({ target: GOVERNOR, value: BigInt(0), data: period }, known).text).toContain('5 days');
    // The same call aimed at the wrong contract must not be presented as a known change.
    expect(describeAction({ target: REGISTRY, value: BigInt(0), data: period }, known).recognized).toBe(false);
  });

  it('reads an empty call to the timelock as a statement vote', () => {
    expect(describeAction({ target: TIMELOCK, value: BigInt(0), data: '0x' }, known)).toMatchObject({ recognized: true, text: expect.stringContaining('No onchain change') });
  });

  it('flags anything it cannot read, including ETH transfers and unknown roles', () => {
    const unknown = encodeFunctionData({ abi: roleAbi, functionName: 'mystery', args: [BigInt(1)] });
    expect(describeAction({ target: ALICE, value: BigInt(0), data: unknown }, known).recognized).toBe(false);
    expect(describeAction({ target: ALICE, value: parseUnits('1', 18), data: '0x' }, known).text).toContain('1 ETH');
    const odd = encodeFunctionData({ abi: roleAbi, functionName: 'grantRole', args: [`0x${'11'.repeat(32)}`, ALICE] });
    expect(describeAction({ target: REGISTRY, value: BigInt(0), data: odd }, known).recognized).toBe(false);
  });
});
