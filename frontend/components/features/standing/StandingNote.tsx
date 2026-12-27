import { STANDING_RULE } from '@/lib/standing';

interface StandingNoteProps {
  /** Formatted time of the read this page shows, or null while loading. */
  asOf: string | null;
  className?: string;
}

/** How Standing works and when the numbers on this page were read. */
export default function StandingNote({ asOf, className }: StandingNoteProps) {
  return (
    <p className={className ?? 'text-sm leading-5 text-content-secondary'}>
      {STANDING_RULE}
      {asOf && <span className="mt-1 block font-mono text-xs">As of {asOf}</span>}
    </p>
  );
}
