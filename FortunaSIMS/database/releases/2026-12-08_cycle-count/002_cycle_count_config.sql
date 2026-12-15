-- Fortuna SIMS | Cycle Count & Physical Audit (LLD 2.9) | configuration rows
-- Release: 2026-12-08_cycle-count | Script 002 | Re-runnable | Run after 001

BEGIN;

INSERT INTO cycle_count_settings (warehouse_id, tolerance_percent, high_value_threshold, max_recount_rounds, default_count_mode)
VALUES (NULL, 5, 25000, 2, 'Blind')
ON CONFLICT (warehouse_id) DO NOTHING;

INSERT INTO cycle_count_reason_codes (reason_code, reason_name, sort_order)
VALUES
  ('COUNT_ERROR', 'Counting error', 10),
  ('DAMAGED', 'Damaged', 20),
  ('EXPIRED', 'Expired', 30),
  ('FOUND', 'Found stock', 40),
  ('MISPLACED', 'Misplaced', 50),
  ('OPENING', 'Opening stock', 60),
  ('PICK_ERROR', 'Picking error', 70),
  ('RECEIPT_ERROR', 'Receiving error', 80),
  ('THEFT_LOSS', 'Theft / loss', 90),
  ('UOM_ERROR', 'Unit of measure error', 100),
  ('OTHER', 'Other', 999)
ON CONFLICT (reason_code) DO NOTHING;

INSERT INTO approval_workflow_config (document_type, level, approver_role, min_amount)
SELECT v.document_type, 1, 'Warehouse Manager', 0
FROM (VALUES ('CYCLE_COUNT'), ('PHYSICAL_AUDIT')) AS v (document_type)
WHERE NOT EXISTS (
  SELECT 1 FROM approval_workflow_config c
  WHERE c.document_type = v.document_type AND c.level = 1
);

COMMIT;
