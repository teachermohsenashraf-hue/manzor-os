-- A communication or execution member may serve on more than one active team
-- The existing non-unique (member, active) indexes continue to support lookups
DROP INDEX IF EXISTS "team_one_active_communicator";
DROP INDEX IF EXISTS "team_one_active_executor";
