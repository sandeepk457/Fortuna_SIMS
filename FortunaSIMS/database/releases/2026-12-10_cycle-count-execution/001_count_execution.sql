-- Fortuna SIMS | Cycle Count & Physical Audit (LLD 2.9.8) | Count Execution: Paused status, task number, counter remarks
-- Release: 2026-12-10_cycle-count-execution | Script 001 | Re-runnable (safe to run more than once)

BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_name = 'cycle_count_number_counters' AND column_name = 'prefix'
               AND character_maximum_length < 3) THEN
    ALTER TABLE cycle_count_number_counters ALTER COLUMN prefix TYPE varchar(3);
  END IF;
  IF EXISTS (SELECT 1 FROM pg_constraint
             WHERE conname = 'chk_cc_counter_prefix' AND pg_get_constraintdef(oid) NOT LIKE '%CCT%') THEN
    ALTER TABLE cycle_count_number_counters DROP CONSTRAINT chk_cc_counter_prefix;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_cc_counter_prefix') THEN
    ALTER TABLE cycle_count_number_counters ADD CONSTRAINT chk_cc_counter_prefix CHECK (prefix IN ('CC', 'PA', 'CCT'));
  END IF;

  IF EXISTS (SELECT 1 FROM pg_constraint
             WHERE conname = 'chk_cc_assignment_status' AND pg_get_constraintdef(oid) NOT LIKE '%Paused%') THEN
    ALTER TABLE cycle_count_task_assignments DROP CONSTRAINT chk_cc_assignment_status;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_cc_assignment_status') THEN
    ALTER TABLE cycle_count_task_assignments ADD CONSTRAINT chk_cc_assignment_status CHECK (
      assignment_status IN ('Assigned', 'In Progress', 'Paused', 'Submitted', 'Cancelled'));
  END IF;
END $$;

ALTER TABLE cycle_count_task_assignments
  ADD COLUMN IF NOT EXISTS task_number varchar(20),
  ADD COLUMN IF NOT EXISTS counter_remarks varchar(500);

WITH base AS (
  SELECT assignment_id,
         COALESCE(assigned_at, created_at, CURRENT_TIMESTAMP) AS at,
         EXTRACT(YEAR FROM COALESCE(assigned_at, created_at, CURRENT_TIMESTAMP))::smallint AS yr
  FROM cycle_count_task_assignments
  WHERE task_number IS NULL
), numbered AS (
  SELECT b.assignment_id, b.yr,
         COALESCE(c.last_seq, 0) + ROW_NUMBER() OVER (PARTITION BY b.yr ORDER BY b.at, b.assignment_id) AS seq
  FROM base b
  LEFT JOIN cycle_count_number_counters c ON c.prefix = 'CCT' AND c.year = b.yr
)
UPDATE cycle_count_task_assignments t
SET task_number = 'CCT-' || n.yr || '-' || lpad(n.seq::text, GREATEST(4, length(n.seq::text)), '0')
FROM numbered n
WHERE t.assignment_id = n.assignment_id;

INSERT INTO cycle_count_number_counters (prefix, year, last_seq)
SELECT 'CCT', split_part(task_number, '-', 2)::smallint, MAX(split_part(task_number, '-', 3)::int)
FROM cycle_count_task_assignments
WHERE task_number LIKE 'CCT-%'
GROUP BY split_part(task_number, '-', 2)
ON CONFLICT (prefix, year) DO UPDATE
  SET last_seq = GREATEST(cycle_count_number_counters.last_seq, EXCLUDED.last_seq);

CREATE UNIQUE INDEX IF NOT EXISTS uq_cc_assignment_task_number
  ON cycle_count_task_assignments (task_number);

COMMIT;
