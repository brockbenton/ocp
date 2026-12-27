-- Governance can void a Confirmed session; it stops counting from then on.
ALTER TYPE "SignOffStatus" ADD VALUE 'VOIDED';
