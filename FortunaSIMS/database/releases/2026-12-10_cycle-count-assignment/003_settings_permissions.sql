-- Fortuna SIMS | Cycle Count & Physical Audit (LLD 2.9) | settings defaults, role permissions, settings history, reason code audit
-- Release: 2026-12-10_cycle-count-assignment | Script 003 | Re-runnable (safe to run more than once) | Run after 002

BEGIN;

ALTER TABLE cycle_count_settings
  ADD COLUMN IF NOT EXISTS default_frequency varchar(10),
  ADD COLUMN IF NOT EXISTS default_include_blocked boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS default_include_expired boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS default_freeze_movements boolean NOT NULL DEFAULT true;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_cc_settings_frequency') THEN
    ALTER TABLE cycle_count_settings ADD CONSTRAINT chk_cc_settings_frequency CHECK (
      default_frequency IS NULL OR default_frequency IN ('Daily', 'Weekly', 'Monthly'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS cycle_count_role_permissions (
  role       varchar(50) NOT NULL,
  permission varchar(20) NOT NULL,
  CONSTRAINT pk_cycle_count_role_permissions PRIMARY KEY (role, permission),
  CONSTRAINT chk_cc_role_permission CHECK (permission IN ('manage', 'count', 'reconcile', 'approve', 'post', 'settings'))
);

INSERT INTO cycle_count_role_permissions (role, permission)
SELECT v.role, v.permission
FROM (VALUES
  ('Admin', 'manage'),
  ('Warehouse Manager', 'manage'),
  ('Supervisor', 'manage'),
  ('Warehouse Manager', 'count'),
  ('Supervisor', 'count'),
  ('Operator', 'count'),
  ('Admin', 'reconcile'),
  ('Warehouse Manager', 'reconcile'),
  ('Supervisor', 'reconcile'),
  ('Admin', 'approve'),
  ('Warehouse Manager', 'approve'),
  ('Admin', 'post'),
  ('Warehouse Manager', 'post'),
  ('Admin', 'settings')
) AS v (role, permission)
WHERE NOT EXISTS (SELECT 1 FROM cycle_count_role_permissions)
ON CONFLICT (role, permission) DO NOTHING;

CREATE TABLE IF NOT EXISTS cycle_count_settings_history (
  history_id   uuid        NOT NULL DEFAULT gen_random_uuid(),
  area         varchar(20) NOT NULL,
  warehouse_id uuid,
  ref_key      varchar(50),
  old_values   jsonb,
  new_values   jsonb,
  changed_by   integer,
  changed_at   timestamp   NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT pk_cycle_count_settings_history PRIMARY KEY (history_id),
  CONSTRAINT fk_cc_settings_history_warehouse FOREIGN KEY (warehouse_id) REFERENCES warehouses (warehouse_id),
  CONSTRAINT fk_cc_settings_history_changed_by FOREIGN KEY (changed_by) REFERENCES user_master (id),
  CONSTRAINT chk_cc_settings_history_area CHECK (area IN ('Settings', 'Warehouse', 'Permissions', 'ReasonCode'))
);

CREATE INDEX IF NOT EXISTS idx_cc_settings_history_changed_at ON cycle_count_settings_history (changed_at DESC);

ALTER TABLE cycle_count_reason_codes
  ADD COLUMN IF NOT EXISTS updated_at timestamp,
  ADD COLUMN IF NOT EXISTS updated_by integer;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_cc_reason_codes_updated_by') THEN
    ALTER TABLE cycle_count_reason_codes ADD CONSTRAINT fk_cc_reason_codes_updated_by
      FOREIGN KEY (updated_by) REFERENCES user_master (id);
  END IF;
END $$;

COMMIT;
