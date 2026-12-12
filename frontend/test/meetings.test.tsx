import { QueryClient, QueryClientProvider, useMutation } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@privy-io/react-auth', () => ({
  getIdentityToken: async () => 'test-token',
  usePrivy: () => ({ authenticated: true }),
}));
vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));
vi.mock('@/components/features/admin/CreateSessionForm', () => ({ default: () => null }));

type Call = { functionName: string; args?: readonly unknown[] };
const sent: Call[] = [];
let sendImpl: (call: Call) => Promise<string>;
vi.mock('@/hooks/useRegistryWrite', () => ({
  useRegistryWrite: () =>
    useMutation({
      mutationFn: async (call: Call) => {
        sent.push(call);
        return sendImpl(call);
      },
    }),
}));

import AdminSessionsPage from '@/app/admin/sessions/page';
import ReviewRow from '@/components/features/admin/ReviewRow';
import type { Meeting } from '@/lib/api/sessions';

const OFFICER_A = '0x1111111111111111111111111111111111111111';
const OFFICER_B = '0x2222222222222222222222222222222222222222';

const open: Meeting = {
  sessionId: '42',
  name: 'Kickoff',
  date: '2026-11-20T18:00:00.000Z',
  semester: 'Fall 2026',
  state: 'open',
  createdBy: OFFICER_A,
  closer: null,
  maxAttendees: 60,
  minted: 3,
  attendeeCount: 3,
};

let meeting: Meeting;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

beforeEach(() => {
  meeting = { ...open };
  sent.length = 0;
  sendImpl = async () => '0xhash';
  vi.stubGlobal('fetch', async () => json(200, { data: [meeting] }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderWith(node: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

async function confirmEnd() {
  fireEvent.click(await screen.findByRole('button', { name: 'End meeting' }));
  fireEvent.click(screen.getByRole('button', { name: 'Yes, end' }));
}

describe('ending a meeting from /admin/sessions', () => {
  it('asks first, and cancel sends nothing', async () => {
    renderWith(<AdminSessionsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'End meeting' }));
    expect(screen.getByText(/second officer must then confirm/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('button', { name: 'End meeting' })).toBeTruthy();
    expect(sent).toEqual([]);
  });

  it('closes onchain, then shows it waiting for a second officer with no QR link', async () => {
    sendImpl = async () => {
      meeting = { ...open, state: 'pending', closer: OFFICER_A };
      return '0xhash';
    };
    renderWith(<AdminSessionsPage />);
    expect(await screen.findByRole('link', { name: 'QR' })).toBeTruthy();

    await confirmEnd();

    expect(await screen.findByText('Awaiting 2nd officer')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'QR' })).toBeNull();
    expect(sent).toEqual([{ functionName: 'closeSession', args: [BigInt(42)] }]);
  });

  it('keeps the meeting open and says why when the chain refuses', async () => {
    sendImpl = async () => {
      throw new Error('execution reverted: SessionNotOpen()');
    };
    renderWith(<AdminSessionsPage />);
    await confirmEnd();

    expect((await screen.findByRole('alert')).textContent).toBe('This meeting is no longer open.');
    expect(screen.getByText('Open')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'QR' })).toBeTruthy();
  });

  it('reloads the list after a failed call, in case the meeting changed anyway', async () => {
    sendImpl = async () => {
      meeting = { ...open, state: 'pending', closer: OFFICER_A };
      throw new Error('network down');
    };
    renderWith(<AdminSessionsPage />);
    await confirmEnd();

    await waitFor(() => expect(screen.getByText('Awaiting 2nd officer')).toBeTruthy());
  });
});

describe('reviewing a meeting', () => {
  const pending: Meeting = { ...open, state: 'pending', closer: OFFICER_A };

  it("confirms another officer's meeting", async () => {
    renderWith(<ReviewRow meeting={pending} me={OFFICER_B} />);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(sent).toEqual([{ functionName: 'confirmSession', args: [BigInt(42)] }]));
  });

  it('will not offer to confirm a meeting you ended, but still lets you reject it', async () => {
    renderWith(<ReviewRow meeting={pending} me={OFFICER_A} />);
    expect((screen.getByRole('button', { name: 'Confirm' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/different officer must confirm/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(sent).toEqual([{ functionName: 'rejectSession', args: [BigInt(42)] }]));
  });
});
