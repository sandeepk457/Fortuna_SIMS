-- Fortuna SIMS | Cycle Count & Physical Audit (LLD 2.9) | schema
-- Release: 2026-12-08_cycle-count | Script 001 | Re-runnable (safe to run more than once)

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Plan number counter: CC-YYYY-#### (Cycle) / PA-YYYY-#### (Physical)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS cycle_count_number_counters (
  prefix      varchar(2) NOT NULL,
  year        smallint   NOT NULL,
  last_seq    integer    NOT NULL DEFAULT 0,
  CONSTRAINT pk_cycle_count_number_counters PRIMARY KEY (prefix, year),
  CONSTRAINT chk_cc_counter_prefix CHECK (prefix IN ('CC', 'PA')),
  CONSTRAINT chk_cc_counter_seq CHECK (last_seq >= 0)
);

-- ---------------------------------------------------------------------------
-- 2. Settings (global row has warehouse_id NULL; optional row per warehouse)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS cycle_count_settings (
  setting_id           uuid          NOT NULL DEFAULT gen_random_uuid(),
  warehouse_id         uuid,
  tolerance_percent    numeric(5,2)  NOT NULL DEFAULT 5,
  high_value_threshold numeric(14,2) NOT NULL DEFAULT 25000,
  max_recount_rounds   smallint      NOT NULL DEFAULT 2,
  default_count_mode   varchar(10)   NOT NULL DEFAULT 'Blind',
  is_active            boolean       NOT NULL DEFAULT true,
  updated_by           integer,
  created_at           timestamp     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at           timestamp     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT pk_cycle_count_settings PRIMARY KEY (setting_id),
  CONSTRAINT uq_cc_settings_warehouse UNIQUE NULLS NOT DISTINCT (warehouse_id),
  CONSTRAINT fk_cc_settings_warehouse FOREIGN KEY (warehouse_id) REFERENCES warehouses (warehouse_id),
  CONSTRAINT fk_cc_settings_updated_by FOREIGN KEY (updated_by) REFERENCES user_master (id),
  CONSTRAINT chk_cc_settings_tolerance CHECK (tolerance_percent BETWEEN 0 AND 100),
  CONSTRAINT chk_cc_settings_high_value CHECK (high_value_threshold >= 0),
  CONSTRAINT chk_cc_settings_rounds CHECK (max_recount_rounds BETWEEN 0 AND 2),
  CONSTRAINT chk_cc_settings_mode CHECK (default_count_mode IN ('Blind', 'Non-blind'))
);

-- 2b. Variance reason codes (configuration list)
CREATE TABLE IF NOT EXISTS cycle_count_reason_codes (
  reason_code varchar(30)  NOT NULL,
  reason_name varchar(100) NOT NULL,
  sort_order  smallint     NOT NULL DEFAULT 0,
  is_active   boolean      NOT NULL DEFAULT true,
  created_at  timestamp    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT pk_cycle_count_reason_codes PRIMARY KEY (reason_code)
);

-- ---------------------------------------------------------------------------
-- 3. Plan header: cycle_count_hdr
-- ---------------------------------------------------------------------------
ALTER TABLE cycle_count_hdr ALTER COLUMN task_id DROP NOT NULL;

DO $$
BEGIN
  IF (SELECT data_type FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'cycle_count_hdr' AND column_name = 'count_status') = 'USER-DEFINED' THEN
    ALTER TABLE cycle_count_hdr ALTER COLUMN count_status DROP DEFAULT;
    ALTER TABLE cycle_count_hdr ALTER COLUMN count_status TYPE varchar(30) USING (
      CASE count_status::text
        WHEN 'PENDING' THEN 'Draft'
        WHEN 'IN_PROGRESS' THEN 'In Progress'
        WHEN 'RECOUNT' THEN 'In Progress'
        WHEN 'SUBMITTED' THEN 'Pending Approval'
        WHEN 'APPROVED' THEN 'Approved'
        WHEN 'COMPLETED' THEN 'Closed'
        ELSE 'Draft'
      END);
  END IF;
END $$;

UPDATE cycle_count_hdr SET count_status = 'Draft' WHERE count_status IS NULL;
ALTER TABLE cycle_count_hdr ALTER COLUMN count_status SET DEFAULT 'Draft';
ALTER TABLE cycle_count_hdr ALTER COLUMN count_status SET NOT NULL;

ALTER TABLE cycle_count_hdr
  ADD COLUMN IF NOT EXISTS plan_date             date          NOT NULL DEFAULT CURRENT_DATE,
  ADD COLUMN IF NOT EXISTS frequency             varchar(10),
  ADD COLUMN IF NOT EXISTS count_mode            varchar(10)   NOT NULL DEFAULT 'Blind',
  ADD COLUMN IF NOT EXISTS include_blocked_stock boolean       NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS include_expired_stock boolean       NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS tolerance_percent     numeric(5,2)  NOT NULL DEFAULT 5,
  ADD COLUMN IF NOT EXISTS high_value_threshold  numeric(14,2) NOT NULL DEFAULT 25000,
  ADD COLUMN IF NOT EXISTS recount_enabled       boolean       NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS max_recount_rounds    smallint      NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS approval_status       varchar(10),
  ADD COLUMN IF NOT EXISTS approved_by           integer,
  ADD COLUMN IF NOT EXISTS approval_remarks      text,
  ADD COLUMN IF NOT EXISTS adjustment_allowed    boolean       NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS released_at           timestamp,
  ADD COLUMN IF NOT EXISTS released_by           integer,
  ADD COLUMN IF NOT EXISTS reconciled_at         timestamp,
  ADD COLUMN IF NOT EXISTS reconciled_by         integer,
  ADD COLUMN IF NOT EXISTS posted_at             timestamp,
  ADD COLUMN IF NOT EXISTS posted_by             integer,
  ADD COLUMN IF NOT EXISTS closed_at             timestamp,
  ADD COLUMN IF NOT EXISTS closed_by             integer,
  ADD COLUMN IF NOT EXISTS created_by            integer,
  ADD COLUMN IF NOT EXISTS updated_at            timestamp     NOT NULL DEFAULT CURRENT_TIMESTAMP;

UPDATE cycle_count_hdr
SET count_type = CASE WHEN upper(count_type) LIKE 'PHYS%' THEN 'Physical' ELSE 'Cycle' END
WHERE count_type IS NULL OR count_type NOT IN ('Cycle', 'Physical');
ALTER TABLE cycle_count_hdr ALTER COLUMN count_type SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_cc_hdr_status') THEN
    ALTER TABLE cycle_count_hdr ADD CONSTRAINT chk_cc_hdr_status CHECK (count_status IN (
      'Draft', 'Released', 'In Progress', 'Reconciled', 'Pending Approval', 'Approved', 'Posted', 'Closed'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_cc_hdr_type') THEN
    ALTER TABLE cycle_count_hdr ADD CONSTRAINT chk_cc_hdr_type CHECK (count_type IN ('Cycle', 'Physical'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_cc_hdr_frequency') THEN
    ALTER TABLE cycle_count_hdr ADD CONSTRAINT chk_cc_hdr_frequency CHECK (
      frequency IS NULL OR (frequency IN ('Daily', 'Weekly', 'Monthly') AND count_type = 'Cycle'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_cc_hdr_mode') THEN
    ALTER TABLE cycle_count_hdr ADD CONSTRAINT chk_cc_hdr_mode CHECK (count_mode IN ('Blind', 'Non-blind'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_cc_hdr_tolerance') THEN
    ALTER TABLE cycle_count_hdr ADD CONSTRAINT chk_cc_hdr_tolerance CHECK (tolerance_percent BETWEEN 0 AND 100);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_cc_hdr_high_value') THEN
    ALTER TABLE cycle_count_hdr ADD CONSTRAINT chk_cc_hdr_high_value CHECK (high_value_threshold >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_cc_hdr_rounds') THEN
    ALTER TABLE cycle_count_hdr ADD CONSTRAINT chk_cc_hdr_rounds CHECK (max_recount_rounds BETWEEN 0 AND 2);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_cc_hdr_approval') THEN
    ALTER TABLE cycle_count_hdr ADD CONSTRAINT chk_cc_hdr_approval CHECK (
      approval_status IS NULL OR approval_status IN ('Pending', 'On Hold', 'Approved', 'Rejected'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_cc_hdr_decision_remarks') THEN
    ALTER TABLE cycle_count_hdr ADD CONSTRAINT chk_cc_hdr_decision_remarks CHECK (
      approval_status IS NULL OR approval_status NOT IN ('Rejected', 'On Hold')
      OR (approval_remarks IS NOT NULL AND btrim(approval_remarks) <> ''));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_cc_hdr_adjustment_allowed') THEN
    ALTER TABLE cycle_count_hdr ADD CONSTRAINT chk_cc_hdr_adjustment_allowed CHECK (
      adjustment_allowed = false OR approval_status = 'Approved');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_cc_hdr_approved_by') THEN
    ALTER TABLE cycle_count_hdr ADD CONSTRAINT fk_cc_hdr_approved_by FOREIGN KEY (approved_by) REFERENCES user_master (id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_cc_hdr_released_by') THEN
    ALTER TABLE cycle_count_hdr ADD CONSTRAINT fk_cc_hdr_released_by FOREIGN KEY (released_by) REFERENCES user_master (id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_cc_hdr_reconciled_by') THEN
    ALTER TABLE cycle_count_hdr ADD CONSTRAINT fk_cc_hdr_reconciled_by FOREIGN KEY (reconciled_by) REFERENCES user_master (id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_cc_hdr_posted_by') THEN
    ALTER TABLE cycle_count_hdr ADD CONSTRAINT fk_cc_hdr_posted_by FOREIGN KEY (posted_by) REFERENCES user_master (id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_cc_hdr_closed_by') THEN
    ALTER TABLE cycle_count_hdr ADD CONSTRAINT fk_cc_hdr_closed_by FOREIGN KEY (closed_by) REFERENCES user_master (id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_cc_hdr_created_by') THEN
    ALTER TABLE cycle_count_hdr ADD CONSTRAINT fk_cc_hdr_created_by FOREIGN KEY (created_by) REFERENCES user_master (id);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_cc_hdr_warehouse ON cycle_count_hdr (warehouse_id);
CREATE INDEX IF NOT EXISTS idx_cc_hdr_plan_date ON cycle_count_hdr (plan_date);
CREATE INDEX IF NOT EXISTS idx_cc_hdr_created_at ON cycle_count_hdr (created_at DESC);

-- ---------------------------------------------------------------------------
-- 4. Scope: cycle_count_scope (WAREHOUSE / BIN / ITEM / CATEGORY)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS cycle_count_scope (
  scope_id       uuid         NOT NULL DEFAULT gen_random_uuid(),
  cycle_count_id uuid         NOT NULL,
  scope_type     varchar(10)  NOT NULL,
  zone_id        uuid,
  rack_id        uuid,
  bin_id         uuid,
  item_id        uuid,
  category       varchar(100),
  created_at     timestamp    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT pk_cycle_count_scope PRIMARY KEY (scope_id),
  CONSTRAINT fk_cc_scope_plan FOREIGN KEY (cycle_count_id) REFERENCES cycle_count_hdr (cycle_count_id) ON DELETE CASCADE,
  CONSTRAINT fk_cc_scope_zone FOREIGN KEY (zone_id) REFERENCES warehouse_zones (zone_id),
  CONSTRAINT fk_cc_scope_rack FOREIGN KEY (rack_id) REFERENCES warehouse_racks (rack_id),
  CONSTRAINT fk_cc_scope_bin FOREIGN KEY (bin_id) REFERENCES warehouse_bins (bin_id),
  CONSTRAINT fk_cc_scope_item FOREIGN KEY (item_id) REFERENCES items (id),
  CONSTRAINT chk_cc_scope_type CHECK (scope_type IN ('WAREHOUSE', 'BIN', 'ITEM', 'CATEGORY')),
  CONSTRAINT chk_cc_scope_bin CHECK (scope_type <> 'BIN' OR zone_id IS NOT NULL OR rack_id IS NOT NULL OR bin_id IS NOT NULL),
  CONSTRAINT chk_cc_scope_item CHECK (scope_type <> 'ITEM' OR item_id IS NOT NULL),
  CONSTRAINT chk_cc_scope_category CHECK (scope_type <> 'CATEGORY' OR (category IS NOT NULL AND btrim(category) <> ''))
);

CREATE INDEX IF NOT EXISTS idx_cc_scope_plan ON cycle_count_scope (cycle_count_id);

-- ---------------------------------------------------------------------------
-- 5. Counter tasks: cycle_count_task_assignments (one per counter per round)
-- ---------------------------------------------------------------------------
ALTER TABLE cycle_count_task_assignments ALTER COLUMN task_id DROP NOT NULL;

UPDATE cycle_count_task_assignments
SET assignment_status = CASE upper(assignment_status)
    WHEN 'ASSIGNED' THEN 'Assigned'
    WHEN 'IN_PROGRESS' THEN 'In Progress'
    WHEN 'COMPLETED' THEN 'Submitted'
    WHEN 'SUBMITTED' THEN 'Submitted'
    WHEN 'CANCELLED' THEN 'Cancelled'
    ELSE 'Assigned'
  END
WHERE assignment_status IS NULL
   OR assignment_status NOT IN ('Assigned', 'In Progress', 'Submitted', 'Cancelled');

ALTER TABLE cycle_count_task_assignments ALTER COLUMN assignment_status SET DEFAULT 'Assigned';
ALTER TABLE cycle_count_task_assignments ALTER COLUMN assignment_status SET NOT NULL;

ALTER TABLE cycle_count_task_assignments
  ADD COLUMN IF NOT EXISTS recount_round    smallint    NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS assignment_type  varchar(10) NOT NULL DEFAULT 'BIN',
  ADD COLUMN IF NOT EXISTS due_date         date,
  ADD COLUMN IF NOT EXISTS target_count_qty integer,
  ADD COLUMN IF NOT EXISTS assigned_by      integer,
  ADD COLUMN IF NOT EXISTS updated_at       timestamp   NOT NULL DEFAULT CURRENT_TIMESTAMP;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_cc_assignment_status') THEN
    ALTER TABLE cycle_count_task_assignments ADD CONSTRAINT chk_cc_assignment_status CHECK (
      assignment_status IN ('Assigned', 'In Progress', 'Submitted', 'Cancelled'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_cc_assignment_round') THEN
    ALTER TABLE cycle_count_task_assignments ADD CONSTRAINT chk_cc_assignment_round CHECK (recount_round BETWEEN 0 AND 2);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_cc_assignment_type') THEN
    ALTER TABLE cycle_count_task_assignments ADD CONSTRAINT chk_cc_assignment_type CHECK (assignment_type IN ('BIN', 'ITEM'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_cc_assignment_target') THEN
    ALTER TABLE cycle_count_task_assignments ADD CONSTRAINT chk_cc_assignment_target CHECK (target_count_qty IS NULL OR target_count_qty >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_cc_assignment_user_round') THEN
    ALTER TABLE cycle_count_task_assignments ADD CONSTRAINT uq_cc_assignment_user_round UNIQUE (cycle_count_id, assigned_user_id, recount_round);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_cc_assignment_assigned_by') THEN
    ALTER TABLE cycle_count_task_assignments ADD CONSTRAINT fk_cc_assignment_assigned_by FOREIGN KEY (assigned_by) REFERENCES user_master (id);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_cc_assignment_plan ON cycle_count_task_assignments (cycle_count_id, recount_round);

-- 5b. Assigned bins / items per counter task (a bin or item belongs to one counter per plan)
CREATE TABLE IF NOT EXISTS cycle_count_assignment_targets (
  target_id      uuid      NOT NULL DEFAULT gen_random_uuid(),
  cycle_count_id uuid      NOT NULL,
  assignment_id  uuid      NOT NULL,
  bin_id         uuid,
  item_id        uuid,
  created_at     timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT pk_cycle_count_assignment_targets PRIMARY KEY (target_id),
  CONSTRAINT uq_cc_target_plan_bin_item UNIQUE NULLS NOT DISTINCT (cycle_count_id, bin_id, item_id),
  CONSTRAINT fk_cc_target_plan FOREIGN KEY (cycle_count_id) REFERENCES cycle_count_hdr (cycle_count_id) ON DELETE CASCADE,
  CONSTRAINT fk_cc_target_assignment FOREIGN KEY (assignment_id) REFERENCES cycle_count_task_assignments (assignment_id) ON DELETE CASCADE,
  CONSTRAINT fk_cc_target_bin FOREIGN KEY (bin_id) REFERENCES warehouse_bins (bin_id),
  CONSTRAINT fk_cc_target_item FOREIGN KEY (item_id) REFERENCES items (id),
  CONSTRAINT chk_cc_target_one CHECK ((bin_id IS NULL) <> (item_id IS NULL))
);

CREATE INDEX IF NOT EXISTS idx_cc_target_assignment ON cycle_count_assignment_targets (assignment_id);

-- ---------------------------------------------------------------------------
-- 6. Count lines: cycle_count_dtl (one per plan + bin + item + batch)
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF (SELECT data_type FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'cycle_count_dtl' AND column_name = 'count_status') = 'USER-DEFINED' THEN
    ALTER TABLE cycle_count_dtl ALTER COLUMN count_status DROP DEFAULT;
    ALTER TABLE cycle_count_dtl ALTER COLUMN count_status TYPE varchar(20) USING (
      CASE count_status::text
        WHEN 'RECOUNT' THEN 'Recount'
        WHEN 'SUBMITTED' THEN 'Counted'
        WHEN 'APPROVED' THEN 'Counted'
        WHEN 'COMPLETED' THEN 'Counted'
        ELSE 'Pending'
      END);
  END IF;
END $$;

UPDATE cycle_count_dtl SET count_status = 'Pending' WHERE count_status IS NULL;
ALTER TABLE cycle_count_dtl ALTER COLUMN count_status SET DEFAULT 'Pending';
ALTER TABLE cycle_count_dtl ALTER COLUMN count_status SET NOT NULL;
ALTER TABLE cycle_count_dtl ALTER COLUMN counted_qty DROP DEFAULT;
ALTER TABLE cycle_count_dtl ALTER COLUMN variance_qty DROP DEFAULT;
UPDATE cycle_count_dtl SET system_qty = 0 WHERE system_qty IS NULL;
ALTER TABLE cycle_count_dtl ALTER COLUMN system_qty SET NOT NULL;

ALTER TABLE cycle_count_dtl
  ADD COLUMN IF NOT EXISTS warehouse_id           uuid,
  ADD COLUMN IF NOT EXISTS uom                    varchar(20),
  ADD COLUMN IF NOT EXISTS unit_cost              numeric(18,4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS assignment_id          uuid,
  ADD COLUMN IF NOT EXISTS count_method           varchar(10),
  ADD COLUMN IF NOT EXISTS counted_by             integer,
  ADD COLUMN IF NOT EXISTS counted_at             timestamp,
  ADD COLUMN IF NOT EXISTS variance_percent       numeric(9,2),
  ADD COLUMN IF NOT EXISTS variance_value         numeric(18,2),
  ADD COLUMN IF NOT EXISTS variance_reason        varchar(50),
  ADD COLUMN IF NOT EXISTS recount_round          smallint      NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS is_found_item          boolean       NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS stock_status           varchar(10)   NOT NULL DEFAULT 'Normal',
  ADD COLUMN IF NOT EXISTS expiry_date            date,
  ADD COLUMN IF NOT EXISTS reconciliation_action  varchar(10),
  ADD COLUMN IF NOT EXISTS final_qty              numeric(18,3),
  ADD COLUMN IF NOT EXISTS reconciliation_remarks text,
  ADD COLUMN IF NOT EXISTS reconciled_by          integer,
  ADD COLUMN IF NOT EXISTS reconciled_at          timestamp,
  ADD COLUMN IF NOT EXISTS posted_transaction_id  uuid,
  ADD COLUMN IF NOT EXISTS updated_at             timestamp     NOT NULL DEFAULT CURRENT_TIMESTAMP;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_cc_dtl_status') THEN
    ALTER TABLE cycle_count_dtl ADD CONSTRAINT chk_cc_dtl_status CHECK (count_status IN ('Pending', 'Counted', 'Recount', 'Recounted'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_cc_dtl_qty') THEN
    ALTER TABLE cycle_count_dtl ADD CONSTRAINT chk_cc_dtl_qty CHECK (
      system_qty >= 0 AND (counted_qty IS NULL OR counted_qty >= 0) AND (final_qty IS NULL OR final_qty >= 0));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_cc_dtl_method') THEN
    ALTER TABLE cycle_count_dtl ADD CONSTRAINT chk_cc_dtl_method CHECK (count_method IS NULL OR count_method IN ('Manual', 'Barcode', 'RFID'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_cc_dtl_stock_status') THEN
    ALTER TABLE cycle_count_dtl ADD CONSTRAINT chk_cc_dtl_stock_status CHECK (stock_status IN ('Normal', 'Blocked', 'Expired'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_cc_dtl_reconciliation') THEN
    ALTER TABLE cycle_count_dtl ADD CONSTRAINT chk_cc_dtl_reconciliation CHECK (
      reconciliation_action IS NULL OR reconciliation_action IN ('Accept', 'Adjust', 'Reject'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_cc_dtl_round') THEN
    ALTER TABLE cycle_count_dtl ADD CONSTRAINT chk_cc_dtl_round CHECK (recount_round BETWEEN 0 AND 2);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_cc_dtl_line') THEN
    ALTER TABLE cycle_count_dtl ADD CONSTRAINT uq_cc_dtl_line UNIQUE NULLS NOT DISTINCT (cycle_count_id, bin_id, item_id, batch_number);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_cc_dtl_warehouse') THEN
    ALTER TABLE cycle_count_dtl ADD CONSTRAINT fk_cc_dtl_warehouse FOREIGN KEY (warehouse_id) REFERENCES warehouses (warehouse_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_cc_dtl_assignment') THEN
    ALTER TABLE cycle_count_dtl ADD CONSTRAINT fk_cc_dtl_assignment FOREIGN KEY (assignment_id)
      REFERENCES cycle_count_task_assignments (assignment_id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_cc_dtl_counted_by') THEN
    ALTER TABLE cycle_count_dtl ADD CONSTRAINT fk_cc_dtl_counted_by FOREIGN KEY (counted_by) REFERENCES user_master (id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_cc_dtl_reconciled_by') THEN
    ALTER TABLE cycle_count_dtl ADD CONSTRAINT fk_cc_dtl_reconciled_by FOREIGN KEY (reconciled_by) REFERENCES user_master (id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_cc_dtl_reason') THEN
    ALTER TABLE cycle_count_dtl ADD CONSTRAINT fk_cc_dtl_reason FOREIGN KEY (variance_reason)
      REFERENCES cycle_count_reason_codes (reason_code);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_cc_dtl_posted_transaction') THEN
    ALTER TABLE cycle_count_dtl ADD CONSTRAINT fk_cc_dtl_posted_transaction FOREIGN KEY (posted_transaction_id)
      REFERENCES inventory_transactions (inventory_transaction_id);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_cc_dtl_plan_status ON cycle_count_dtl (cycle_count_id, count_status);
CREATE INDEX IF NOT EXISTS idx_cc_dtl_assignment ON cycle_count_dtl (assignment_id);
CREATE INDEX IF NOT EXISTS idx_cc_dtl_bin ON cycle_count_dtl (bin_id);

DROP TYPE IF EXISTS count_status_enum;

-- ---------------------------------------------------------------------------
-- 7. Recount history: cycle_count_recounts (round 1 / 2 per line)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS cycle_count_recounts (
  recount_id         uuid          NOT NULL DEFAULT gen_random_uuid(),
  cycle_count_dtl_id uuid          NOT NULL,
  recount_round      smallint      NOT NULL,
  assignment_id      uuid,
  previous_qty       numeric(18,3),
  recount_qty        numeric(18,3),
  recount_by         integer,
  recount_at         timestamp,
  remarks            text,
  created_at         timestamp     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT pk_cycle_count_recounts PRIMARY KEY (recount_id),
  CONSTRAINT uq_cc_recount_line_round UNIQUE (cycle_count_dtl_id, recount_round),
  CONSTRAINT fk_cc_recount_line FOREIGN KEY (cycle_count_dtl_id) REFERENCES cycle_count_dtl (cycle_count_dtl_id) ON DELETE CASCADE,
  CONSTRAINT fk_cc_recount_assignment FOREIGN KEY (assignment_id) REFERENCES cycle_count_task_assignments (assignment_id) ON DELETE SET NULL,
  CONSTRAINT fk_cc_recount_by FOREIGN KEY (recount_by) REFERENCES user_master (id),
  CONSTRAINT chk_cc_recount_round CHECK (recount_round BETWEEN 1 AND 2),
  CONSTRAINT chk_cc_recount_qty CHECK (recount_qty IS NULL OR recount_qty >= 0)
);

CREATE INDEX IF NOT EXISTS idx_cc_recount_assignment ON cycle_count_recounts (assignment_id);

-- ---------------------------------------------------------------------------
-- 8. Audit trail: cycle_count_history (kept even if a Draft plan is deleted)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS cycle_count_history (
  history_id         bigint        GENERATED ALWAYS AS IDENTITY,
  cycle_count_id     uuid,
  count_number       varchar(50)   NOT NULL,
  cycle_count_dtl_id uuid,
  action             varchar(40)   NOT NULL,
  previous_status    varchar(30),
  new_status         varchar(30),
  remarks            text,
  details            jsonb,
  action_by          integer,
  action_by_name     varchar(150),
  action_at          timestamp     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT pk_cycle_count_history PRIMARY KEY (history_id),
  CONSTRAINT fk_cc_history_plan FOREIGN KEY (cycle_count_id) REFERENCES cycle_count_hdr (cycle_count_id) ON DELETE SET NULL,
  CONSTRAINT fk_cc_history_line FOREIGN KEY (cycle_count_dtl_id) REFERENCES cycle_count_dtl (cycle_count_dtl_id) ON DELETE SET NULL,
  CONSTRAINT fk_cc_history_user FOREIGN KEY (action_by) REFERENCES user_master (id)
);

CREATE INDEX IF NOT EXISTS idx_cc_history_plan ON cycle_count_history (cycle_count_id, action_at DESC);
CREATE INDEX IF NOT EXISTS idx_cc_history_action_at ON cycle_count_history (action_at DESC);
CREATE INDEX IF NOT EXISTS idx_cc_history_user ON cycle_count_history (action_by);

-- ---------------------------------------------------------------------------
-- 9. On-hand stock: inventory_bin_stock (item link + one row per wh/bin/item/batch)
-- ---------------------------------------------------------------------------
ALTER TABLE inventory_bin_stock ADD COLUMN IF NOT EXISTS item_id uuid;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_inventory_bin_stock_item') THEN
    ALTER TABLE inventory_bin_stock ADD CONSTRAINT fk_inventory_bin_stock_item FOREIGN KEY (item_id) REFERENCES items (id);
  END IF;
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_inventory_bin_stock_bin' AND NOT convalidated) THEN
    ALTER TABLE inventory_bin_stock VALIDATE CONSTRAINT fk_inventory_bin_stock_bin;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_inventory_bin_stock_warehouse' AND NOT convalidated) THEN
    ALTER TABLE inventory_bin_stock VALIDATE CONSTRAINT fk_inventory_bin_stock_warehouse;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_inventory_bin_stock_qty') THEN
    ALTER TABLE inventory_bin_stock ADD CONSTRAINT chk_inventory_bin_stock_qty CHECK (qty IS NULL OR qty >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_inventory_bin_stock_line') THEN
    ALTER TABLE inventory_bin_stock ADD CONSTRAINT uq_inventory_bin_stock_line UNIQUE NULLS NOT DISTINCT (warehouse_id, bin_id, item_id, batch);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_bin_stock_item_id ON inventory_bin_stock (item_id);

-- ---------------------------------------------------------------------------
-- 10. Stock ledger: inventory_transactions (IN/OUT + immutable count adjustments)
-- ---------------------------------------------------------------------------
ALTER TABLE inventory_transactions ADD COLUMN IF NOT EXISTS adjustment_direction varchar(3);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_inventory_transactions_direction') THEN
    ALTER TABLE inventory_transactions ADD CONSTRAINT chk_inventory_transactions_direction CHECK (
      adjustment_direction IS NULL OR adjustment_direction IN ('IN', 'OUT'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_inventory_transactions_reference ON inventory_transactions (reference_id);

CREATE OR REPLACE FUNCTION fn_block_count_adjustment_change()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.transaction_type = 'COUNT_ADJUSTMENT' THEN
    RAISE EXCEPTION 'Posted count adjustments are immutable; post a new reversing adjustment instead.'
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_block_count_adjustment_change ON inventory_transactions;
CREATE TRIGGER trg_block_count_adjustment_change
  BEFORE UPDATE OR DELETE ON inventory_transactions
  FOR EACH ROW
  EXECUTE FUNCTION fn_block_count_adjustment_change();

-- ---------------------------------------------------------------------------
-- 11. Unused legacy cycle-count tables (empty, no code references; replaced above)
-- ---------------------------------------------------------------------------
DROP TABLE IF EXISTS cycle_counts;
DROP TABLE IF EXISTS cycle_count_summary_reports;

COMMIT;
