import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@privy-io/react-auth', () => ({
  getIdentityToken: async () => 'test-token',
  usePrivy: () => ({ authenticated: true }),
}));
vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock('@/components/features/admin/CreateSessionForm', () => ({ default: () => null }));

const send = vi.fn();
vi.mock('@/hooks/useOfficerActions', () => ({ useOfficerActions: () => send }));

import AdminSessionsPage from '@/app/admin/sessions/page';

const base = {
  id: 'row-1',
  sessionId: '42',
  registryAddress: '0x0000000000000000000000000000000000000001',
  legacy: false,
  name: 'Kickoff',
  date: '2026-11-20T18:00:00.000Z',
  semester: 'Fall 2026',
  createdBy: null,
  txHash: null,
  closeTxHash: null,
  onchainStatus: 'CONFIRMED',
  signOffStatus: 'OPEN',
  closedAt: null,
  createdAt: '2026-11-20T18:00:00.000Z',
  attendeeCount: 3,
};

let session = { ...base };
const requests: string[] = [];

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

beforeEach(() => {
  session = { ...base };
  requests.length = 0;
  send.mockReset();
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    requests.push(`${init?.method ?? 'GET'} ${url}`);
    return url.includes('/admin/sessions') ? json(200, { data: [session] }) : json(200, { data: session });
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AdminSessionsPage />
    </QueryClientProvider>,
  );
}

describe('officer sign-off from /admin/sessions', () => {
  it('asks for confirmation, and cancel sends nothing', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Close' }));
    expect(screen.getByText('Close for good?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy();
    expect(send).not.toHaveBeenCalled();
  });

  it('closes on-chain from the officer wallet, then asks for a second officer', async () => {
    send.mockImplementation(async () => {
      session = { ...base, signOffStatus: 'PENDING' };
      return '0xhash';
    });
    renderPage();
    expect(await screen.findByRole('link', { name: 'QR' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, close' }));

    expect(await screen.findByText('Needs confirmation')).toBeTruthy();
    expect(send).toHaveBeenCalledWith({ functionName: 'closeSession', args: [BigInt(42)] });
    // The backend is asked to re-read the registry, and nothing is POSTed to it.
    expect(requests).toContain('GET /api/v1/sessions/42');
    expect(requests.some((r) => r.startsWith('POST'))).toBe(false);
    expect(screen.queryByRole('link', { name: 'QR' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reject' })).toBeTruthy();
  });

  it('confirms a pending session on-chain', async () => {
    session = { ...base, signOffStatus: 'PENDING' };
    send.mockImplementation(async () => {
      session = { ...base, signOffStatus: 'CONFIRMED' };
      return '0xhash';
    });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, confirm' }));

    expect(await screen.findByText('Confirmed')).toBeTruthy();
    expect(send).toHaveBeenCalledWith({ functionName: 'confirmSession', args: [BigInt(42)] });
    expect(screen.queryByRole('button', { name: 'Confirm' })).toBeNull();
  });

  it('explains a revert, and keeps the session as it is', async () => {
    session = { ...base, signOffStatus: 'PENDING' };
    send.mockRejectedValue(new Error('execution reverted: SameOfficer()'));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, confirm' }));

    expect((await screen.findByRole('alert')).textContent).toContain('different officer');
    expect(screen.getByText('Needs confirmation')).toBeTruthy();
  });

  it('shows no officer actions on a legacy session', async () => {
    session = { ...base, legacy: true };
    renderPage();
    await waitFor(() => expect(screen.getByText('Legacy')).toBeTruthy());
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'QR' })).toBeNull();
  });
});
