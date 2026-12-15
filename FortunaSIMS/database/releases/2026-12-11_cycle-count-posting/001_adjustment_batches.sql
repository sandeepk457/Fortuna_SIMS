-- Fortuna SIMS | Cycle Count & Physical Audit (LLD 2.9.12) | Stock Adjustment Posting: adjustment batches + reversal
-- Release: 2026-12-11_cycle-count-posting | Script 001 | Re-runnable (safe to run more than once)

BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint
             WHERE conname = 'chk_cc_counter_prefix' AND pg_get_constraintdef(oid) NOT LIKE '%ADJ%') THEN
    ALTER TABLE cycle_count_number_counters DROP CONSTRAINT chk_cc_counter_prefix;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_cc_counter_prefix') THEN
    ALTER TABLE cycle_count_number_counters ADD CONSTRAINT chk_cc_counter_prefix CHECK (prefix IN ('CC', 'PA', 'CCT', 'ADJ'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS cycle_count_adjustment_batches (
  batch_id uuid NOT NULL DEFAULT gen_random_uuid(),
  batch_no varchar(20) NOT NULL,
  cycle_count_id uuid NOT NULL,
  batch_type varchar(10) NOT NULL,
  reverses_batch_id uuid,
  line_count integer NOT NULL DEFAULT 0,
  qty_in numeric(18,3) NOT NULL DEFAULT 0,
  qty_out numeric(18,3) NOT NULL DEFAULT 0,
  net_value numeric(18,2) NOT NULL DEFAULT 0,
  remarks varchar(500),
  posted_by integer NOT NULL,
  posted_at timestamp without time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT pk_cc_adjustment_batches PRIMARY KEY (batch_id),
  CONSTRAINT uq_cc_adjustment_batch_no UNIQUE (batch_no),
  CONSTRAINT uq_cc_adjustment_batch_reverses UNIQUE (reverses_batch_id),
  CONSTRAINT fk_cc_adj_batch_plan FOREIGN KEY (cycle_count_id) REFERENCES cycle_count_hdr(cycle_count_id),
  CONSTRAINT fk_cc_adj_batch_reverses FOREIGN KEY (reverses_batch_id) REFERENCES cycle_count_adjustment_batches(batch_id),
  CONSTRAINT fk_cc_adj_batch_posted_by FOREIGN KEY (posted_by) REFERENCES user_master(id),
  CONSTRAINT chk_cc_adj_batch_type CHECK (batch_type IN ('POST', 'REVERSAL')),
  CONSTRAINT chk_cc_adj_batch_reversal CHECK ((batch_type = 'REVERSAL') = (reverses_batch_id IS NOT NULL)),
  CONSTRAINT chk_cc_adj_batch_totals CHECK (line_count >= 0 AND qty_in >= 0 AND qty_out >= 0)
);

CREATE INDEX IF NOT EXISTS idx_cc_adj_batch_plan ON cycle_count_adjustment_batches (cycle_count_id);
CREATE INDEX IF NOT EXISTS idx_cc_adj_batch_posted_at ON cycle_count_adjustment_batches (posted_at DESC);

CREATE TABLE IF NOT EXISTS cycle_count_adjustment_batch_lines (
  batch_id uuid NOT NULL,
  inventory_transaction_id uuid NOT NULL,
  cycle_count_dtl_id uuid NOT NULL,
  unit_cost numeric(18,4) NOT NULL DEFAULT 0,
  line_value numeric(18,2) NOT NULL DEFAULT 0,
  CONSTRAINT pk_cc_adjustment_batch_lines PRIMARY KEY (batch_id, inventory_transaction_id),
  CONSTRAINT uq_cc_adj_line_transaction UNIQUE (inventory_transaction_id),
  CONSTRAINT fk_cc_adj_line_batch FOREIGN KEY (batch_id) REFERENCES cycle_count_adjustment_batches(batch_id),
  CONSTRAINT fk_cc_adj_line_transaction FOREIGN KEY (inventory_transaction_id) REFERENCES inventory_transactions(inventory_transaction_id),
  CONSTRAINT fk_cc_adj_line_dtl FOREIGN KEY (cycle_count_dtl_id) REFERENCES cycle_count_dtl(cycle_count_dtl_id)
);

CREATE INDEX IF NOT EXISTS idx_cc_adj_line_dtl ON cycle_count_adjustment_batch_lines (cycle_count_dtl_id);

COMMIT;
