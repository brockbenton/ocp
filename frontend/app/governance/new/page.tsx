'use client';

import Link from 'next/link';
import MemberTopNav from '@/components/shared/MemberTopNav';
import MobileTabBar from '@/components/shared/MobileTabBar';
import PageContainer from '@/components/shared/PageContainer';
import NewProposalForm from '@/components/features/governance/NewProposalForm';
import { GOVERNANCE_READY } from '@/lib/constants';

export default function NewProposalPage() {
  return (
    <div className="min-h-screen bg-canvas">
      <MemberTopNav active="governance" />
      <PageContainer className="pb-24 pt-8 md:py-12">
        <Link href="/governance" className="mb-6 inline-block text-sm text-content-secondary hover:text-content">
          ← All proposals
        </Link>
        <h1 className="mb-8 text-[30px] font-medium leading-9">New proposal</h1>
        {GOVERNANCE_READY ? (
          <NewProposalForm />
        ) : (
          <p className="py-16 text-center text-sm text-content-secondary">Governance is not set up for this deployment yet.</p>
        )}
      </PageContainer>
      <MobileTabBar active="vote" />
    </div>
  );
}
