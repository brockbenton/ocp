-- Sessions are now created on-chain by officer wallets and mirrored from the registry,
-- so the backend no longer knows who created them. Legacy rows keep their value.
ALTER TABLE "sessions" ALTER COLUMN "created_by" DROP NOT NULL;
