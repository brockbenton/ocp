import { Fragment } from 'react';
import EnterButton from '@/components/features/marketing/EnterButton';
import TokenFan from '@/components/features/marketing/TokenFan';
import Brand from '@/components/shared/Brand';
import Footer from '@/components/shared/Footer';
import PageContainer from '@/components/shared/PageContainer';
import { APP_NAME, DOC_SECTIONS, STANDING_ELIGIBILITY_NOTE } from '@/lib/constants';

// Text between asterisks is italic, e.g. "*Standing*".
function withEmphasis(text: string) {
  return text.split(/(\*[^*]+\*)/).map((part, index) =>
    part.startsWith('*') && part.endsWith('*') ? (
      <em key={index}>{part.slice(1, -1)}</em>
    ) : (
      <Fragment key={index}>{part}</Fragment>
    ),
  );
}

export default function Landing() {
  return (
    <div className="overflow-x-hidden bg-canvas">
      <section className="flex min-h-screen flex-col">
        <PageContainer className="flex h-16 shrink-0 items-center">
          <Brand href="/" />
        </PageContainer>
        <PageContainer className="grid flex-1 items-center gap-8 pb-16 md:grid-cols-2">
          <div>
            <p className="mb-4 font-mono text-sm text-content-secondary">{APP_NAME}</p>
            <h1 className="mb-10 text-[48px] leading-[52px] tracking-[-0.03em] sm:text-[72px] sm:leading-[76px]">
              Your club,
              <br />
              onchain
            </h1>
            <EnterButton size="lg" />
            <p className="mt-4 text-sm text-content-secondary">{STANDING_ELIGIBILITY_NOTE}</p>
          </div>
          <TokenFan />
        </PageContainer>
      </section>

      <section className="border-t border-line bg-surface">
        <PageContainer className="py-16 md:py-24">
          <h2 className="mb-6 text-sm text-content-secondary">Docs</h2>
          <ul className="border-b border-line">
            {DOC_SECTIONS.map((section) => (
              <li key={section.id} className="border-t border-line">
                <details className="group">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-5 text-lg font-semibold leading-7 transition-colors hover:text-green sm:text-xl [&::-webkit-details-marker]:hidden">
                    <span>{withEmphasis(section.title)}</span>
                    <span
                      aria-hidden="true"
                      className="shrink-0 text-content-secondary transition-transform duration-200 group-open:rotate-45 group-open:text-green"
                    >
                      +
                    </span>
                  </summary>
                  <p className="max-w-[60ch] animate-fade-in pb-6 text-base leading-7 text-content-secondary">
                    {withEmphasis(section.body ?? 'Coming soon')}
                  </p>
                </details>
              </li>
            ))}
          </ul>
        </PageContainer>
      </section>

      <Footer />
    </div>
  );
}
