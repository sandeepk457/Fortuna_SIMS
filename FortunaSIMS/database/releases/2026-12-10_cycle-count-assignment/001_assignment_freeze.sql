-- Fortuna SIMS | Cycle Count & Physical Audit (LLD 2.9) | CCP Assignment + freeze switch
-- Release: 2026-12-10_cycle-count-assignment | Script 001 | Re-runnable (safe to run more than once)

BEGIN;

ALTER TABLE cycle_count_hdr
  ADD COLUMN IF NOT EXISTS freeze_movements boolean NOT NULL DEFAULT false;
ALTER TABLE cycle_count_hdr ALTER COLUMN freeze_movements SET DEFAULT true;

ALTER TABLE cycle_count_task_assignments
  ADD COLUMN IF NOT EXISTS allow_reassign boolean NOT NULL DEFAULT false;

COMMIT;
