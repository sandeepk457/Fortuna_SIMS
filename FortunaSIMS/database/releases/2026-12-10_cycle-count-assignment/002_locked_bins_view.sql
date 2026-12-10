-- Fortuna SIMS | Cycle Count & Physical Audit (LLD 2.9) | bins locked by an active count with freeze movements
-- Release: 2026-12-10_cycle-count-assignment | Script 002 | Re-runnable | Run after 001

BEGIN;

CREATE OR REPLACE VIEW v_cycle_count_locked_bins AS
SELECT DISTINCT h.warehouse_id, b.bin_id, b.bin_code, h.cycle_count_id, h.count_number, h.count_status
FROM cycle_count_hdr h
JOIN warehouse_zones z ON z.warehouse_id = h.warehouse_id
JOIN warehouse_aisles a ON a.zone_id = z.zone_id
JOIN warehouse_racks r ON r.aisle_id = a.aisle_id
JOIN warehouse_bins b ON b.rack_id = r.rack_id
WHERE h.freeze_movements
  AND h.count_status IN ('Released', 'In Progress', 'Reconciled', 'Pending Approval', 'Approved')
  AND (
    h.count_type = 'Physical'
    OR EXISTS (
      SELECT 1 FROM cycle_count_scope s
      WHERE s.cycle_count_id = h.cycle_count_id AND s.scope_type = 'BIN'
        AND (
          s.bin_id = b.bin_id
          OR (s.bin_id IS NULL AND s.rack_id = r.rack_id)
          OR (s.bin_id IS NULL AND s.rack_id IS NULL AND s.zone_id = z.zone_id)
        )
    )
    OR EXISTS (
      SELECT 1 FROM cycle_count_dtl d
      WHERE d.cycle_count_id = h.cycle_count_id AND d.bin_id = b.bin_id
    )
  );

COMMIT;
