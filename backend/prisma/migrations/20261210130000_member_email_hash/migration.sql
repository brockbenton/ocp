-- One account per school inbox (#71). The hash is an HMAC keyed by a backend-only secret.
-- Existing members get no hash: fresh start, they verify with a school email to earn.
ALTER TABLE "members" ADD COLUMN "email_hash" TEXT;
ALTER TABLE "members" ADD COLUMN "verified_at" TIMESTAMP(3);
CREATE UNIQUE INDEX "members_email_hash_key" ON "members"("email_hash");
