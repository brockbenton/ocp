-- Registry values the session list shows, and a cursor for the event indexer.
ALTER TABLE "sessions" ADD COLUMN "closer" TEXT, ADD COLUMN "max_attendees" INTEGER, ADD COLUMN "minted" INTEGER;

CREATE TABLE "indexer_cursors" (
    "registry_address" TEXT NOT NULL,
    "last_block" BIGINT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "indexer_cursors_pkey" PRIMARY KEY ("registry_address")
);
