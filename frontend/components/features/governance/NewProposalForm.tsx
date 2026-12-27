'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { parseEventLogs } from 'viem';
import { usePrivy } from '@privy-io/react-auth';
import { Button, Card, Eyebrow, Input } from '@/components/ui';
import { useGovernanceRefresh, useProposerEligibility } from '@/hooks/useGovernance';
import { useGovernorWrite } from '@/hooks/useGovernorWrite';
import { useHoldsRole } from '@/hooks/useHoldsRole';
import { useWalletAddress } from '@/hooks/useProfile';
import { CONTRACT_ADDRESS, GOVERNOR_ADDRESS, TIMELOCK_ADDRESS } from '@/lib/constants';
import { GOVERNOR_ABI } from '@/lib/governor';
import { ADMIN_ROLE, RELAY_ROLE, describeAction } from '@/lib/governance/actions';
import { MAX_TITLE, buildDescription } from '@/lib/governance/description';
import { governanceErrorMessage } from '@/lib/governance/errors';
import { formatStanding } from '@/lib/governance/format';
import { rememberProposal, toProposal } from '@/lib/governance/read';
import { TEMPLATES, buildActions, type TemplateKind } from '@/lib/governance/templates';

const KINDS = Object.keys(TEMPLATES) as TemplateKind[];

export default function NewProposalForm() {
  const router = useRouter();
  const { authenticated, login } = usePrivy();
  const me = useWalletAddress() as `0x${string}` | undefined;
  const { data: eligibility } = useProposerEligibility();
  const write = useGovernorWrite();
  const refresh = useGovernanceRefresh();

  const [kind, setKind] = useState<TemplateKind>('swap-officer');
  const [values, setValues] = useState<Record<string, string>>({});
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');

  const template = TEMPLATES[kind];
  const known = { registry: CONTRACT_ADDRESS, governor: GOVERNOR_ADDRESS, timelock: TIMELOCK_ADDRESS };
  const built = buildActions(kind, values, { registry: CONTRACT_ADDRESS, timelock: TIMELOCK_ADDRESS });
  // The wallet being removed has to hold the role now, or the proposal would do nothing (or add a third holder).
  const removal = {
    'swap-officer': { field: 'oldOfficer', role: ADMIN_ROLE, what: 'an officer' },
    'remove-officer': { field: 'oldOfficer', role: ADMIN_ROLE, what: 'an officer' },
    'rotate-relay': { field: 'oldRelay', role: RELAY_ROLE, what: 'the relay' },
  }[kind as 'swap-officer' | 'remove-officer' | 'rotate-relay'];
  const holds = useHoldsRole(removal?.role ?? ADMIN_ROLE, removal ? values[removal.field] : undefined);
  const notHolder = removal && holds.data === false ? `That wallet is not ${removal.what} right now.` : null;

  const filled = template.fields.every((f) => (values[f.name] ?? '').trim() !== '');
  // Surface a field mistake only once everything is filled in, so it does not nag while typing.
  const fieldError = ('error' in built && filled ? built.error : null) ?? notHolder;
  const needsBody = kind === 'statement';
  const eligible = !eligibility || eligibility.standing >= eligibility.threshold;
  const canSubmit =
    authenticated && !!me && 'actions' in built && filled && !notHolder && title.trim() !== '' && (!needsBody || body.trim() !== '') && eligible && !write.isPending;

  const choose = (next: TemplateKind) => {
    setKind(next);
    setValues({});
  };

  const submit = () => {
    if (!canSubmit || !me || !('actions' in built)) return;
    const description = buildDescription(title, body, me);
    write.mutate(
      {
        functionName: 'propose',
        args: [built.actions.map((a) => a.target), built.actions.map((a) => a.value), built.actions.map((a) => a.data), description],
        description: `Create proposal: ${title.trim()}`,
      },
      {
        onSuccess: (receipt) => {
          // A bundle can carry several members' operations, so take the log for this wallet's proposal.
          const created = parseEventLogs({ abi: GOVERNOR_ABI, logs: receipt.logs, eventName: 'ProposalCreated' }).find(
            (log) => log.address.toLowerCase() === GOVERNOR_ADDRESS?.toLowerCase() && log.args.proposer?.toLowerCase() === me.toLowerCase(),
          );
          refresh();
          if (!created) return router.push('/governance');
          const proposal = toProposal(created);
          rememberProposal(proposal);
          router.push(`/governance/${proposal.id.toString()}`);
        },
      },
    );
  };

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_340px]">
      <div className="space-y-6">
        <fieldset>
          <legend className="mb-3 text-base font-medium">What do you want the club to decide?</legend>
          <div className="grid gap-2 sm:grid-cols-2" role="radiogroup">
            {KINDS.map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={kind === k}
                onClick={() => choose(k)}
                className={`rounded border p-3 text-left text-sm transition-colors ${kind === k ? 'border-green bg-raised' : 'border-line hover:bg-raised'}`}
              >
                {TEMPLATES[k].title}
              </button>
            ))}
          </div>
          <p className="mt-3 text-sm text-content-secondary">{template.summary}</p>
          {template.note && <p className="mt-2 text-sm text-status-warn">{template.note}</p>}
        </fieldset>

        {template.fields.map((field) => (
          <div key={field.name} className="space-y-1">
            <label htmlFor={field.name} className="block text-sm font-medium">{field.label}</label>
            <Input
              id={field.name}
              value={values[field.name] ?? ''}
              onChange={(e) => setValues((v) => ({ ...v, [field.name]: e.target.value }))}
              placeholder={field.type === 'address' ? '0x…' : '42'}
              inputMode={field.type === 'number' ? 'numeric' : undefined}
              autoComplete="off"
              spellCheck={false}
            />
          </div>
        ))}
        {fieldError && <p role="alert" className="text-sm text-status-neg">{fieldError}</p>}

        <div className="space-y-1">
          <label htmlFor="title" className="block text-sm font-medium">Title</label>
          <Input id="title" value={title} maxLength={MAX_TITLE} onChange={(e) => setTitle(e.target.value)} placeholder="A short headline members will see" />
        </div>
        <div className="space-y-1">
          <label htmlFor="body" className="block text-sm font-medium">{needsBody ? 'The question' : 'Why (optional)'}</label>
          <textarea
            id="body"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={6}
            className="w-full rounded border border-line bg-surface px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green"
          />
        </div>
      </div>

      <aside className="space-y-4">
        <Card className="p-5">
          <Eyebrow className="mb-3">If it passes</Eyebrow>
          {'actions' in built && filled ? (
            <ol className="space-y-2 text-sm leading-5">
              {built.actions.map((action, i) => (
                <li key={i} className="flex gap-2">
                  <span className="font-mono text-xs text-content-secondary">{i + 1}</span>
                  <span>{describeAction(action, known).text}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-content-secondary">Fill in the details to see exactly what this would do.</p>
          )}
        </Card>

        <Card className="p-5">
          <Eyebrow className="mb-3">Who can propose</Eyebrow>
          {eligibility ? (
            <p className="text-sm leading-5">
              It takes <span className="font-mono">{formatStanding(eligibility.threshold)}</span> Standing. You have{' '}
              <span className="font-mono">{formatStanding(eligibility.standing)}</span>.
            </p>
          ) : (
            <p className="text-sm text-content-secondary">Checking your Standing…</p>
          )}
          {!eligible && <p className="mt-2 text-sm text-status-warn">Keep attending meetings to earn enough Standing to propose.</p>}
        </Card>

        {!authenticated ? (
          <Button className="w-full" onClick={() => login()}>Sign in to propose</Button>
        ) : (
          <Button className="w-full" disabled={!canSubmit} onClick={submit}>
            {write.isPending ? 'Waiting for your wallet…' : 'Create proposal'}
          </Button>
        )}
        <p className="text-xs text-content-secondary">Voting opens one hour after you create it and stays open for three days.</p>
        {write.error && (
          <p role="alert" className="text-sm text-status-neg">
            {governanceErrorMessage(write.error)}
          </p>
        )}
      </aside>
    </div>
  );
}
