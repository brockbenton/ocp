-- Mirror the registry's officer sign-off so attendance stats count only confirmed sessions.
-- Existing rows are legacy sessions, which predate sign-off and were always counted.
CREATE TYPE "SignOffStatus" AS ENUM ('OPEN', 'PENDING', 'CONFIRMED', 'REJECTED');
ALTER TABLE "sessions" ADD COLUMN "sign_off_status" "SignOffStatus" NOT NULL DEFAULT 'CONFIRMED';
