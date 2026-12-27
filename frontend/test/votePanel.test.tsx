import { QueryClient, QueryClientProvider, useMutation } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseUnits } from 'viem';

vi.mock('@privy-io/react-auth', () => ({ usePrivy: () => ({ authenticated: true, login: vi.fn() }) }));
vi.mock('@/hooks/useGovernance', () => ({ useGovernanceRefresh: () => () => undefined }));

type Call = { functionName: string; args: readonly unknown[]; description: string };
const sent: Call[] = [];
let sendImpl: (call: Call) => Promise<unknown>;
vi.mock('@/hooks/useGovernorWrite', () => ({
  useGovernorWrite: () =>
    useMutation({
      mutationFn: async (call: Call) => {
        sent.push(call);
        return sendImpl(call);
      },
    }),
}));

import VotePanel from '@/components/features/governance/VotePanel';
import type { Proposal, ProposalLive } from '@/lib/governance/types';

const proposal: Proposal = {
  id: BigInt(7),
  proposer: '0x1111111111111111111111111111111111111111',
  targets: ['0x2222222222222222222222222222222222222222'],
  values: [BigInt(0)],
  calldatas: ['0x'],
  voteStart: 1,
  voteEnd: 2,
  description: '# Budget\n\nPizza',
  title: 'Budget',
  body: 'Pizza',
  createdBlock: BigInt(1),
};

const live = (over: Partial<ProposalLive> = {}): ProposalLive => ({
  state: 'Active',
  against: BigInt(0),
  for: BigInt(0),
  abstain: BigInt(0),
  quorum: null,
  quorumUnavailable: false,
  eta: 0,
  clockSkew: 0,
  hasVoted: false,
  myWeight: parseUnits('123.4', 18),
  ...over,
});

beforeEach(() => {
  sent.length = 0;
  sendImpl = async () => ({});
});
afterEach(cleanup);

function renderPanel(l: ProposalLive) {
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <VotePanel proposal={proposal} live={l} />
    </QueryClientProvider>,
  );
}

describe('VotePanel', () => {
  it('shows exactly what you are signing before anything is sent', () => {
    renderPanel(live());
    fireEvent.click(screen.getByRole('radio', { name: 'Against' }));
    const preview = screen.getByTestId('vote-preview').textContent ?? '';
    expect(preview).toContain('AGAINST');
    expect(preview).toContain('Budget');
    expect(preview).toContain('123.4');
    expect(preview).toContain('cannot be changed');
    expect(sent).toEqual([]);
  });

  it('lists what happens when you vote For', () => {
    renderPanel(live());
    fireEvent.click(screen.getByRole('radio', { name: 'For' }));
    expect(screen.getByTestId('vote-preview').textContent).toContain('Call with no data');
  });

  it('sends the chosen support value for the right proposal', async () => {
    renderPanel(live());
    fireEvent.click(screen.getByRole('radio', { name: 'Abstain' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sign Abstain vote' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ functionName: 'castVote', args: [BigInt(7), 2] });
  });

  it('explains a failed vote in words', async () => {
    sendImpl = async () => {
      throw new Error('User rejected the request.');
    };
    renderPanel(live());
    fireEvent.click(screen.getByRole('radio', { name: 'For' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sign For vote' }));
    expect((await screen.findByRole('alert')).textContent).toBe('You cancelled the request.');
  });

  it('does not offer a vote to someone who already voted or had no Standing', () => {
    renderPanel(live({ hasVoted: true }));
    expect(screen.getByText(/You voted on this proposal/)).toBeTruthy();
    expect(screen.queryByRole('radio')).toBeNull();
    cleanup();
    renderPanel(live({ myWeight: BigInt(0) }));
    expect(screen.getByText(/no Standing when voting opened/)).toBeTruthy();
    expect(screen.queryByRole('radio')).toBeNull();
  });

  it('renders nothing once voting is not open', () => {
    renderPanel(live({ state: 'Succeeded' }));
    expect(screen.queryByText('Your vote')).toBeNull();
  });
});
