-- Tiers, founding members and the admin_roles mirror are gone. Officers are read from the
-- registry and Standing comes from the contract, so none of this is stored any more.
ALTER TABLE "members" DROP COLUMN "founding_member";
DROP TABLE "admin_roles";
