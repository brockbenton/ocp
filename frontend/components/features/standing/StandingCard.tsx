import { MonoNum } from '@/components/ui';
import StandingNote from './StandingNote';

interface StandingCardProps {
  /** Formatted Standing, or undefined while it loads. */
  standing?: string;
  /** Attendance tokens held on the current registry; does not decay. */
  lifetimeAttendance: number;
  asOf: string | null;
  /** Set when the Standing read failed, so a zero is never shown for an unknown. */
  unavailable?: boolean;
}

/** A member's own Standing, with the decay rule and lifetime attendance kept apart from it. */
export default function StandingCard({ standing, lifetimeAttendance, asOf, unavailable }: StandingCardProps) {
  return (
    <div className="rounded-card border border-line bg-surface p-5">
      <div className="flex items-end justify-between gap-4">
        <div>
          <div className="text-xs font-medium text-content-secondary">Your Standing</div>
          <MonoNum className="mt-1.5 block text-[32px] font-bold leading-none">
            {unavailable ? '—' : (standing ?? '…')}
          </MonoNum>
        </div>
        <div className="text-right">
          <div className="text-xs font-medium text-content-secondary">Lifetime attendance</div>
          <MonoNum className="mt-1.5 block text-xl font-semibold leading-none">{lifetimeAttendance}</MonoNum>
        </div>
      </div>
      <StandingNote asOf={asOf} className="mt-4 border-t border-line pt-3 text-xs leading-[18px] text-content-secondary" />
      {unavailable && <p className="mt-2 text-xs text-status-warn">Standing could not be read right now. Try again shortly.</p>}
    </div>
  );
}
