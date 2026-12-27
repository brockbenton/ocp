import { describe, it, expect } from 'vitest';
import { normalizeEmail, isSchoolDomain, hashEmail, schoolEmailHash } from '../src/lib/email';

const email = (address: string) => ({ type: 'email' as const, address });
const user = (...linkedAccounts: object[]) => ({ linkedAccounts }) as Parameters<typeof schoolEmailHash>[0];

describe('normalizeEmail', () => {
  it('lowercases, trims and drops a plus tag', () => {
    expect(normalizeEmail('  Buff+Club@Colorado.EDU ')).toBe('buff@colorado.edu');
    expect(normalizeEmail('a+b+c@colorado.edu')).toBe('a@colorado.edu');
  });

  it.each(['', 'nobody', '@colorado.edu', 'a@', '+tag@colorado.edu', 'a b@colorado.edu', 'a@b@c.edu'])(
    'rejects %j',
    (raw) => expect(normalizeEmail(raw)).toBeNull(),
  );
});

describe('isSchoolDomain', () => {
  it.each(['colorado.edu', 'cs.colorado.edu', 'a.b.colorado.edu'])('accepts %s', (d) =>
    expect(isSchoolDomain(d)).toBe(true),
  );

  it.each(['colorado.edu.evil.com', 'notcolorado.edu', 'xcolorado.edu', 'colorado.edux', 'edu', 'colorado.com', '.colorado.edu.'])(
    'rejects the lookalike %s',
    (d) => expect(isSchoolDomain(d)).toBe(false),
  );
});

describe('hashEmail', () => {
  it('is stable, keyed, and does not contain the address', () => {
    const hash = hashEmail('a@colorado.edu');
    expect(hash).toBe(hashEmail('a@colorado.edu'));
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toBe(hashEmail('b@colorado.edu'));

    const original = process.env.EMAIL_HASH_SECRET;
    process.env.EMAIL_HASH_SECRET = 'another-secret';
    expect(hashEmail('a@colorado.edu')).not.toBe(hash);
    process.env.EMAIL_HASH_SECRET = original;
  });

  it('refuses to hash without a secret', () => {
    const original = process.env.EMAIL_HASH_SECRET;
    delete process.env.EMAIL_HASH_SECRET;
    expect(() => hashEmail('a@colorado.edu')).toThrow('EMAIL_HASH_SECRET');
    process.env.EMAIL_HASH_SECRET = original;
  });
});

describe('schoolEmailHash', () => {
  it('treats a plus-address and a subdomain-free alias as the same inbox', () => {
    expect(schoolEmailHash(user(email('a+club@colorado.edu')))).toBe(schoolEmailHash(user(email('A@colorado.edu'))));
  });

  it('accepts a school subdomain and a school Google address', () => {
    expect(schoolEmailHash(user(email('a@cs.colorado.edu')))).not.toBeNull();
    expect(schoolEmailHash(user({ type: 'google_oauth', email: 'a@colorado.edu' }))).not.toBeNull();
  });

  it('is null for other domains, lookalikes and users with no email', () => {
    expect(schoolEmailHash(user(email('a@gmail.com'), email('a@colorado.edu.evil.com')))).toBeNull();
    expect(schoolEmailHash(user())).toBeNull();
  });

  it('picks the same hash whatever order the emails are linked in', () => {
    const a = email('a@colorado.edu');
    const b = email('b@colorado.edu');
    expect(schoolEmailHash(user(a, b))).toBe(schoolEmailHash(user(b, a)));
  });
});
