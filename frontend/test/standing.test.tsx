import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import StandingCard from '@/components/features/standing/StandingCard';
import { STANDING_HALF_LIFE_DAYS, STANDING_PER_ATTENDANCE, STANDING_RULE, formatAsOf } from '@/lib/standing';

describe('formatAsOf', () => {
  it('is null before the first read and a readable time after', () => {
    expect(formatAsOf(0)).toBeNull();
    expect(formatAsOf(Date.UTC(2026, 11, 27, 15, 42))).toMatch(/Dec 27/);
  });
});

describe('Standing rule text', () => {
  it('states the numbers the contract uses', () => {
    expect(STANDING_RULE).toContain(`${STANDING_PER_ATTENDANCE} Standing`);
    expect(STANDING_RULE).toContain(`${STANDING_HALF_LIFE_DAYS} days`);
    expect(STANDING_RULE).toMatch(/never decays/);
  });
});

describe('StandingCard', () => {
  it('shows Standing, lifetime attendance, the decay rule and the as-of time separately', () => {
    render(<StandingCard standing="17.5" lifetimeAttendance={4} asOf="Dec 27, 3:42 PM" />);
    expect(screen.getByText('17.5')).toBeTruthy();
    expect(screen.getByText('Lifetime attendance')).toBeTruthy();
    expect(screen.getByText('4')).toBeTruthy();
    expect(screen.getByText(/halves every 180 days/)).toBeTruthy();
    expect(screen.getByText(/As of Dec 27, 3:42 PM/)).toBeTruthy();
  });

  it('never shows zero for a Standing it could not read', () => {
    render(<StandingCard lifetimeAttendance={4} asOf={null} unavailable />);
    expect(screen.queryByText('0')).toBeNull();
    expect(screen.getByText(/could not be read/)).toBeTruthy();
  });
});
