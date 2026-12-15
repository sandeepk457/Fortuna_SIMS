const {
  PLAN_STATUS,
  APPROVAL_STATUS,
  COUNT_TYPE_LABELS,
  POST_STATUS,
  POST_STATUSES,
  ADJUSTMENT_BATCH_PREFIX,
  ADJUSTMENT_BATCH_TYPE,
  ADJUSTING_ACTIONS,
  ACTIVE_WAREHOUSE_STATUS,
  POSTING_HISTORY_ACTIONS,
  POST_FAILURES,
  POST_FAILURE_MESSAGES,
  REVERSAL_BLOCKS,
  REVERSAL_BLOCK_MESSAGES,
  isAdminRole,
  reversalBlock,
  adjustmentDirection,
  postingTotals,
  parsePostingFilters,
  summarizePosting,
  parsePaging,
  pagination,
  AppError,
  assertTransition,
  isBlank,
  isUuid,
  cleanText,
} = require("../utils/cycleCountRules");
const {
  pool,
  sendError,
  withTransaction,
  requireUuidParam,
  lockPlan,
  insertHistory,
  BIN_LOCATION_JOINS,
  nextDocumentNumber,
  likePattern,
} = require("../utils/cycleCountDb");

const MAX_REMARKS = 500;
const BIN_STOCK_CONSTRAINT = "chk_inventory_bin_stock_qty";

const POSTING_LINES_SQL = `
  WITH pl AS (
    SELECT d.cycle_count_dtl_id AS line_id, h.cycle_count_id AS plan_id, h.count_number AS plan_no, h.count_type,
           h.count_status AS plan_status, h.approval_status, h.posted_at AS plan_posted_at,
           h.warehouse_id, w.warehouse_code, w.warehouse_name, (w.status::text = $1) AS warehouse_active,
           z.zone_name, b.bin_code, i.item_code, i.item_name, i.category, d.uom, d.batch_number,
           d.system_qty::float8 AS system_qty, d.counted_qty::float8 AS counted_qty, d.final_qty::float8 AS final_qty,
           d.variance_qty::float8 AS variance_qty, d.variance_value::float8 AS variance_value,
           d.unit_cost::float8 AS unit_cost, d.reconciliation_action, d.variance_reason,
           adj.delta::float8 AS delta, ABS(adj.delta)::float8 AS adjustment_qty,
           ROUND(adj.delta * d.unit_cost, 2)::float8 AS line_value,
           st.qty::float8 AS current_qty,
           (d.posted_transaction_id IS NULL AND COALESCE(st.qty, 0) <> d.system_qty) AS stock_changed,
           d.posted_transaction_id, pt.transaction_date AS posted_at, pu.name AS posted_by_name,
           pb.batch_id AS post_batch_id, pb.batch_no AS post_batch_no,
           rb.batch_id AS reversal_batch_id, rb.batch_no AS reversal_batch_no,
           CASE WHEN h.count_status = $3 AND adj.delta <> 0 AND d.posted_transaction_id IS NULL THEN
                  CASE WHEN w.status::text <> $1 THEN $9
                       WHEN COALESCE(st.qty, 0) + adj.delta < 0 THEN $10 END
           END AS failed_code
    FROM cycle_count_dtl d
    JOIN cycle_count_hdr h ON h.cycle_count_id = d.cycle_count_id
    JOIN warehouses w ON w.warehouse_id = h.warehouse_id
    JOIN warehouse_bins b ON b.bin_id = d.bin_id
    ${BIN_LOCATION_JOINS}
    JOIN items i ON i.id = d.item_id
    CROSS JOIN LATERAL (
      SELECT CASE WHEN d.reconciliation_action = ANY($2::text[]) AND d.final_qty IS NOT NULL
                  THEN d.final_qty - d.system_qty ELSE 0 END AS delta
    ) adj
    LEFT JOIN inventory_bin_stock st
      ON st.warehouse_id = d.warehouse_id AND st.bin_id = d.bin_id AND st.item_id = d.item_id
     AND st.batch IS NOT DISTINCT FROM d.batch_number
    LEFT JOIN inventory_transactions pt ON pt.inventory_transaction_id = d.posted_transaction_id
    LEFT JOIN user_master pu ON pu.id = pt.performed_by
    LEFT JOIN cycle_count_adjustment_batch_lines bl ON bl.inventory_transaction_id = d.posted_transaction_id
    LEFT JOIN cycle_count_adjustment_batches pb ON pb.batch_id = bl.batch_id
    LEFT JOIN cycle_count_adjustment_batches rb ON rb.reverses_batch_id = pb.batch_id
    WHERE h.count_status = $3 OR h.posted_at IS NOT NULL
  ),
  ps AS (
    SELECT pl.*,
           CASE WHEN pl.reversal_batch_id IS NOT NULL THEN $8
                WHEN pl.posted_transaction_id IS NOT NULL THEN $5
                WHEN pl.failed_code IS NOT NULL THEN $6
                WHEN pl.delta <> 0 AND pl.plan_status = $3 THEN $4
                ELSE $7 END AS post_status
    FROM pl
  ),
  pp AS (
    SELECT ps.*, (ps.plan_status = $3 AND NOT bool_or(ps.failed_code IS NOT NULL) OVER (PARTITION BY ps.plan_id)) AS plan_can_post
    FROM ps
  )`;

const postingValues = () => [
  ACTIVE_WAREHOUSE_STATUS,
  ADJUSTING_ACTIONS,
  PLAN_STATUS.APPROVED,
  POST_STATUS.READY,
  POST_STATUS.POSTED,
  POST_STATUS.FAILED,
  POST_STATUS.SKIPPED,
  POST_STATUS.REVERSED,
  POST_FAILURES.WAREHOUSE_INACTIVE,
  POST_FAILURES.STOCK_LOW,
];

const buildPostingFilter = (filters, values) => {
  const conditions = [];
  const add = (sql, value) => {
    values.push(value);
    conditions.push(sql.replace(/\?/g, `$${values.length}`));
  };
  if (filters.warehouseId) add("l.warehouse_id = ?", filters.warehouseId);
  if (filters.planId) add("l.plan_id = ?", filters.planId);
  if (filters.postStatus) add("l.post_status = ?", filters.postStatus);
  if (filters.search) {
    add(
      `(l.plan_no ILIKE ? OR l.warehouse_code ILIKE ? OR l.warehouse_name ILIKE ? OR l.bin_code ILIKE ? OR l.item_code ILIKE ?
        OR l.item_name ILIKE ? OR l.batch_number ILIKE ? OR l.post_batch_no ILIKE ? OR l.reversal_batch_no ILIKE ?)`,
      likePattern(filters.search)
    );
  }
  if (filters.onlyAdjust) conditions.push("l.delta <> 0");
  return conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
};

const mapPostingLine = ({ total_count, delta, failed_code, posted_transaction_id, zone_name, bin_code, plan_no, ...line }) => ({
  ...line,
  plan_no,
  plan_type: COUNT_TYPE_LABELS[line.count_type] || line.count_type,
  zone_name,
  bin_code,
  scope_ref: [zone_name, bin_code].filter(Boolean).join(" / "),
  adjustment_type: adjustmentDirection(delta),
  adjustment_delta: delta,
  failed_reason: line.post_status === POST_STATUS.FAILED ? POST_FAILURE_MESSAGES[failed_code] : null,
  reference: plan_no,
});

exports.getPostingLines = async (req, res) => {
  try {
    const filters = parsePostingFilters(req.query);
    const { page, limit, offset } = parsePaging(req.query, 25, 200);
    const values = postingValues();
    const where = buildPostingFilter(filters, values);

    const [list, stats] = await Promise.all([
      pool.query(
        `${POSTING_LINES_SQL}
         SELECT l.*, COUNT(*) OVER ()::int AS total_count
         FROM pp l
         ${where}
         ORDER BY (l.plan_status = $3) DESC, l.plan_posted_at DESC NULLS FIRST, l.plan_no DESC, l.bin_code, l.item_code, l.line_id
         LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
        [...values, limit, offset]
      ),
      pool.query(
        `${POSTING_LINES_SQL},
         f AS (SELECT l.* FROM pp l ${where})
         SELECT COUNT(*)::int AS total,
                COALESCE(SUM(delta) FILTER (WHERE post_status = $4), 0)::float8 AS net_qty_to_post,
                COALESCE(SUM(line_value) FILTER (WHERE post_status = $4), 0)::float8 AS net_value_to_post,
                COUNT(DISTINCT plan_id) FILTER (WHERE plan_can_post)::int AS plans_ready,
                (SELECT json_object_agg(g.post_status, g.n)
                 FROM (SELECT post_status, COUNT(*) AS n FROM f GROUP BY 1) g) AS by_status
         FROM f`,
        values
      ),
    ]);

    const total = list.rows.length ? list.rows[0].total_count : 0;
    return res.json({
      success: true,
      data: list.rows.map(mapPostingLine),
      summary: summarizePosting(stats.rows[0]),
      pagination: pagination(page, limit, total),
    });
  } catch (error) {
    return sendError(res, error, "Failed to load the posting lines.");
  }
};

exports.getPostingOptions = async (req, res) => {
  try {
    const { rows } = await pool.query(
      `${POSTING_LINES_SQL}
       SELECT l.plan_id, l.plan_no, l.count_type, l.plan_status, l.approval_status, l.plan_posted_at,
              l.warehouse_id, l.warehouse_code, l.warehouse_name, l.warehouse_active,
              bool_and(l.plan_can_post) AS can_post,
              COUNT(*) FILTER (WHERE l.post_status = $4)::int AS ready_lines,
              COUNT(*) FILTER (WHERE l.post_status = $6)::int AS failed_lines
       FROM pp l
       GROUP BY 1, 2, 3, 4, 5, 6, 7, 8, 9, 10
       ORDER BY l.plan_no DESC`,
      postingValues()
    );
    const warehouses = [...new Map(rows.map((row) => [row.warehouse_id, {
      warehouse_id: row.warehouse_id,
      warehouse_code: row.warehouse_code,
      warehouse_name: row.warehouse_name,
      is_active: row.warehouse_active,
    }])).values()].sort((a, b) => a.warehouse_name.localeCompare(b.warehouse_name));
    return res.json({
      success: true,
      data: {
        warehouses,
        plans: rows.map(({ warehouse_code, warehouse_name, warehouse_active, ...plan }) => ({
          ...plan,
          plan_type: COUNT_TYPE_LABELS[plan.count_type] || plan.count_type,
        })),
        post_statuses: POST_STATUSES,
        can_post: Boolean(req.permissions.post),
        can_reverse: Boolean(req.permissions.post) && isAdminRole(req.user.role),
      },
    });
  } catch (error) {
    return sendError(res, error, "Failed to load the posting filters.");
  }
};

const BATCH_SQL = `
  SELECT ab.batch_id, ab.batch_no, ab.batch_type, ab.cycle_count_id AS plan_id, h.count_number AS plan_no,
         h.count_status AS plan_status, h.warehouse_id, w.warehouse_code, w.warehouse_name,
         ab.line_count, ab.qty_in::float8 AS qty_in, ab.qty_out::float8 AS qty_out,
         (ab.qty_in - ab.qty_out)::float8 AS net_qty, ab.net_value::float8 AS net_value,
         ab.remarks, ab.posted_by, u.name AS posted_by_name, ab.posted_at,
         ab.reverses_batch_id, ob.batch_no AS reverses_batch_no,
         rv.batch_id AS reversed_by_batch_id, rv.batch_no AS reversed_by_batch_no, rv.posted_at AS reversed_at,
         COUNT(*) OVER ()::int AS total_count
  FROM cycle_count_adjustment_batches ab
  JOIN cycle_count_hdr h ON h.cycle_count_id = ab.cycle_count_id
  JOIN warehouses w ON w.warehouse_id = h.warehouse_id
  LEFT JOIN user_master u ON u.id = ab.posted_by
  LEFT JOIN cycle_count_adjustment_batches ob ON ob.batch_id = ab.reverses_batch_id
  LEFT JOIN cycle_count_adjustment_batches rv ON rv.reverses_batch_id = ab.batch_id`;

const mapBatch = (req) => ({ total_count, ...batch }) => {
  const block = reversalBlock({
    role: req.permissions.post ? req.user.role : null,
    batchType: batch.batch_type,
    reversed: Boolean(batch.reversed_by_batch_id),
  });
  return { ...batch, can_reverse: !block, reverse_block: block, reverse_reason: block ? REVERSAL_BLOCK_MESSAGES[block] : null };
};

const parseBatchFilters = (query = {}) => {
  [["warehouse_id", "Warehouse"], ["plan_id", "Plan"]].forEach(([key, label]) => {
    if (!isBlank(query[key]) && !isUuid(query[key])) {
      throw new AppError(400, `${label} is not valid.`);
    }
  });
  return {
    warehouseId: isBlank(query.warehouse_id) ? null : query.warehouse_id,
    planId: isBlank(query.plan_id) ? null : query.plan_id,
  };
};

exports.getBatches = async (req, res) => {
  try {
    const filters = parseBatchFilters(req.query);
    const { page, limit, offset } = parsePaging(req.query, 10, 100);
    const values = [filters.warehouseId, filters.planId, limit, offset];
    const { rows } = await pool.query(
      `${BATCH_SQL}
       WHERE ($1::uuid IS NULL OR h.warehouse_id = $1) AND ($2::uuid IS NULL OR ab.cycle_count_id = $2)
       ORDER BY ab.posted_at DESC, ab.batch_no DESC
       LIMIT $3 OFFSET $4`,
      values
    );
    const total = rows.length ? rows[0].total_count : 0;
    return res.json({ success: true, data: rows.map(mapBatch(req)), pagination: pagination(page, limit, total) });
  } catch (error) {
    return sendError(res, error, "Failed to load the posted batches.");
  }
};

exports.getBatch = async (req, res) => {
  try {
    const batchId = requireUuidParam(req.params.id, "batch");
    const [header, lines] = await Promise.all([
      pool.query(`${BATCH_SQL} WHERE ab.batch_id = $1`, [batchId]),
      pool.query(
        `SELECT bl.inventory_transaction_id, bl.cycle_count_dtl_id AS line_id, z.zone_name, b.bin_code,
                i.item_code, i.item_name, t.uom, t.batch_number, t.adjustment_direction AS adjustment_type,
                t.transaction_qty::float8 AS adjustment_qty, t.before_qty::float8 AS before_qty, t.after_qty::float8 AS after_qty,
                bl.unit_cost::float8 AS unit_cost, bl.line_value::float8 AS line_value,
                t.reference_number AS reference, t.remarks, t.transaction_date
         FROM cycle_count_adjustment_batch_lines bl
         JOIN inventory_transactions t ON t.inventory_transaction_id = bl.inventory_transaction_id
         JOIN warehouse_bins b ON b.bin_id = t.bin_id
         ${BIN_LOCATION_JOINS}
         JOIN items i ON i.id = t.item_id
         WHERE bl.batch_id = $1
         ORDER BY b.bin_code, i.item_code, t.batch_number`,
        [batchId]
      ),
    ]);
    if (!header.rows.length) {
      throw new AppError(404, "Adjustment batch not found.");
    }
    return res.json({
      success: true,
      data: {
        batch: mapBatch(req)(header.rows[0]),
        lines: lines.rows.map((line) => ({ ...line, scope_ref: [line.zone_name, line.bin_code].filter(Boolean).join(" / ") })),
      },
    });
  } catch (error) {
    return sendError(res, error, "Failed to load the adjustment batch.");
  }
};

const insertBatch = async (client, { plan, batchType, reversesBatchId = null, totals, remarks = null, user, lines }) => {
  const batchNo = await nextDocumentNumber(client, ADJUSTMENT_BATCH_PREFIX);
  const { rows } = await client.query(
    `INSERT INTO cycle_count_adjustment_batches
       (batch_no, cycle_count_id, batch_type, reverses_batch_id, line_count, qty_in, qty_out, net_value, remarks, posted_by, posted_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, CURRENT_TIMESTAMP)
     RETURNING batch_id, batch_no, posted_at`,
    [batchNo, plan.cycle_count_id, batchType, reversesBatchId, totals.line_count, totals.qty_in, totals.qty_out,
      totals.net_value, remarks, user.id]
  );
  if (lines.length) {
    await client.query(
      `INSERT INTO cycle_count_adjustment_batch_lines (batch_id, inventory_transaction_id, cycle_count_dtl_id, unit_cost, line_value)
       SELECT $1, x.transaction_id, x.line_id, x.unit_cost, x.line_value
       FROM unnest($2::uuid[], $3::uuid[], $4::numeric[], $5::numeric[]) AS x(transaction_id, line_id, unit_cost, line_value)`,
      [
        rows[0].batch_id,
        lines.map((line) => line.transaction_id),
        lines.map((line) => line.line_id),
        lines.map((line) => line.unit_cost),
        lines.map((line) => line.line_value),
      ]
    );
  }
  return rows[0];
};

const stockTooLow = (error) => error.code === "23514" && error.constraint === BIN_STOCK_CONSTRAINT;

exports.postAdjustments = async (req, res) => {
  try {
    const result = await withTransaction(async (client) => {
      const plan = await lockPlan(client, req.params.id);
      const nextStatus = assertTransition("post", plan.count_status);
      if (!plan.adjustment_allowed || plan.approval_status !== APPROVAL_STATUS.APPROVED) {
        throw new AppError(409, "Adjustments can be posted only after approval.");
      }
      const { rows: warehouse } = await client.query(
        "SELECT warehouse_code, status::text AS status FROM warehouses WHERE warehouse_id = $1",
        [plan.warehouse_id]
      );
      if (!warehouse.length || warehouse[0].status !== ACTIVE_WAREHOUSE_STATUS) {
        throw new AppError(409, "Stock can be posted only for an Active warehouse.");
      }

      let posted;
      try {
        posted = await client.query(
          `WITH adj AS (
             SELECT d.warehouse_id, d.bin_id, d.item_id, d.batch_number, d.expiry_date, d.uom,
                    (d.final_qty - d.system_qty) AS delta, b.bin_code, i.item_code, i.item_name
             FROM cycle_count_dtl d
             JOIN warehouse_bins b ON b.bin_id = d.bin_id
             JOIN items i ON i.id = d.item_id
             WHERE d.cycle_count_id = $1
               AND d.reconciliation_action = ANY($5::text[])
               AND d.final_qty IS NOT NULL AND d.final_qty <> d.system_qty
           ),
           upd AS (
             UPDATE inventory_bin_stock s SET
               qty = COALESCE(s.qty, 0) + a.delta,
               bin_code = COALESCE(s.bin_code, a.bin_code),
               sku = COALESCE(s.sku, a.item_code),
               item_name = COALESCE(s.item_name, a.item_name),
               uom = COALESCE(s.uom, a.uom),
               expiry = COALESCE(s.expiry, a.expiry_date),
               updated_at = CURRENT_TIMESTAMP
             FROM adj a
             WHERE s.warehouse_id = a.warehouse_id AND s.bin_id = a.bin_id AND s.item_id = a.item_id
               AND s.batch IS NOT DISTINCT FROM a.batch_number
             RETURNING s.warehouse_id, s.bin_id, s.item_id, s.batch, s.qty
           ),
           ins AS (
             INSERT INTO inventory_bin_stock (warehouse_id, bin_id, item_id, batch, qty, bin_code, sku, item_name, uom, expiry, updated_at)
             SELECT a.warehouse_id, a.bin_id, a.item_id, a.batch_number, a.delta, a.bin_code, a.item_code, a.item_name, a.uom,
                    a.expiry_date, CURRENT_TIMESTAMP
             FROM adj a
             WHERE NOT EXISTS (
               SELECT 1 FROM inventory_bin_stock s
               WHERE s.warehouse_id = a.warehouse_id AND s.bin_id = a.bin_id AND s.item_id = a.item_id
                 AND s.batch IS NOT DISTINCT FROM a.batch_number
             )
             RETURNING warehouse_id, bin_id, item_id, batch, qty
           ),
           stock AS (
             SELECT * FROM upd
             UNION ALL
             SELECT * FROM ins
           ),
           tx AS (
             INSERT INTO inventory_transactions
               (transaction_type, reference_id, reference_number, warehouse_id, bin_id, item_id, batch_number,
                transaction_qty, before_qty, after_qty, uom, transaction_date, performed_by, remarks, adjustment_direction)
             SELECT 'COUNT_ADJUSTMENT', $1, $2, a.warehouse_id, a.bin_id, a.item_id, a.batch_number,
                    ABS(a.delta), s.qty - a.delta, s.qty, a.uom, CURRENT_TIMESTAMP, $3, $4,
                    CASE WHEN a.delta > 0 THEN 'IN' ELSE 'OUT' END
             FROM adj a
             JOIN stock s ON s.warehouse_id = a.warehouse_id AND s.bin_id = a.bin_id AND s.item_id = a.item_id
                         AND s.batch IS NOT DISTINCT FROM a.batch_number
             RETURNING inventory_transaction_id, bin_id, item_id, batch_number, transaction_qty, adjustment_direction
           )
           UPDATE cycle_count_dtl d SET posted_transaction_id = tx.inventory_transaction_id, updated_at = CURRENT_TIMESTAMP
           FROM tx
           WHERE d.cycle_count_id = $1 AND d.bin_id = tx.bin_id AND d.item_id = tx.item_id
             AND d.batch_number IS NOT DISTINCT FROM tx.batch_number
           RETURNING tx.inventory_transaction_id AS transaction_id, d.cycle_count_dtl_id AS line_id,
                     tx.transaction_qty::float8 AS qty, tx.adjustment_direction AS direction, d.unit_cost,
                     ROUND((d.final_qty - d.system_qty) * d.unit_cost, 2) AS line_value`,
          [plan.cycle_count_id, plan.count_number, req.user.id, `Count adjustment ${plan.count_number}`, ADJUSTING_ACTIONS]
        );
      } catch (error) {
        if (stockTooLow(error)) {
          throw new AppError(409, "Current stock in one or more bins is lower than the approved decrease. Recount those bins before posting.");
        }
        throw error;
      }

      const totals = postingTotals(posted.rows);
      const batch = posted.rows.length
        ? await insertBatch(client, { plan, batchType: ADJUSTMENT_BATCH_TYPE.POST, totals, user: req.user, lines: posted.rows })
        : null;

      const { rows } = await client.query(
        `UPDATE cycle_count_hdr SET
           count_status = $2, posted_at = CURRENT_TIMESTAMP, posted_by = $3, updated_at = CURRENT_TIMESTAMP
         WHERE cycle_count_id = $1
         RETURNING *`,
        [plan.cycle_count_id, nextStatus, req.user.id]
      );
      const summary = { batch_id: batch && batch.batch_id, batch_no: batch && batch.batch_no, adjustments: totals.line_count, ...totals };
      await insertHistory(client, {
        plan: rows[0],
        action: POSTING_HISTORY_ACTIONS.POST,
        previousStatus: plan.count_status,
        newStatus: nextStatus,
        details: summary,
        user: req.user,
      });
      return { plan: rows[0], summary };
    });

    return res.json({
      success: true,
      message: result.summary.batch_no
        ? `${result.summary.adjustments} stock adjustment(s) posted for ${result.plan.count_number} in batch ${result.summary.batch_no}.`
        : `No stock change to post for ${result.plan.count_number}. The plan is marked Posted.`,
      data: result.summary,
    });
  } catch (error) {
    return sendError(res, error, "Failed to post the stock adjustments.");
  }
};

exports.reverseBatch = async (req, res) => {
  try {
    const batchId = requireUuidParam(req.params.id, "batch");
    if (!isAdminRole(req.user.role)) {
      throw new AppError(403, REVERSAL_BLOCK_MESSAGES[REVERSAL_BLOCKS.NOT_ADMIN]);
    }
    const remarks = cleanText(req.body && req.body.remarks, MAX_REMARKS);
    if (!remarks) {
      throw new AppError(400, "Remarks are required to reverse a batch.");
    }

    const result = await withTransaction(async (client) => {
      const { rows: found } = await client.query(
        "SELECT cycle_count_id FROM cycle_count_adjustment_batches WHERE batch_id = $1",
        [batchId]
      );
      if (!found.length) {
        throw new AppError(404, "Adjustment batch not found.");
      }
      const plan = await lockPlan(client, found[0].cycle_count_id);
      const { rows: locked } = await client.query(
        `SELECT ab.*, rv.batch_no AS reversed_by_batch_no
         FROM cycle_count_adjustment_batches ab
         LEFT JOIN cycle_count_adjustment_batches rv ON rv.reverses_batch_id = ab.batch_id
         WHERE ab.batch_id = $1
         FOR UPDATE OF ab`,
        [batchId]
      );
      const batch = locked[0];
      const block = reversalBlock({
        role: req.user.role,
        batchType: batch.batch_type,
        reversed: Boolean(batch.reversed_by_batch_no),
      });
      if (block) {
        const suffix = block === REVERSAL_BLOCKS.REVERSED ? ` Reversal batch: ${batch.reversed_by_batch_no}.` : "";
        throw new AppError(409, `${REVERSAL_BLOCK_MESSAGES[block]}${suffix}`);
      }

      let reversed;
      try {
        reversed = await client.query(
          `WITH src AS (
             SELECT bl.cycle_count_dtl_id AS line_id, bl.unit_cost, t.warehouse_id, t.bin_id, t.item_id, t.batch_number, t.uom,
                    CASE WHEN t.adjustment_direction = 'IN' THEN -t.transaction_qty ELSE t.transaction_qty END AS delta
             FROM cycle_count_adjustment_batch_lines bl
             JOIN inventory_transactions t ON t.inventory_transaction_id = bl.inventory_transaction_id
             WHERE bl.batch_id = $1
           ),
           upd AS (
             UPDATE inventory_bin_stock s SET qty = s.qty + x.delta, updated_at = CURRENT_TIMESTAMP
             FROM src x
             WHERE s.warehouse_id = x.warehouse_id AND s.bin_id = x.bin_id AND s.item_id = x.item_id
               AND s.batch IS NOT DISTINCT FROM x.batch_number
             RETURNING s.warehouse_id, s.bin_id, s.item_id, s.batch, s.qty
           ),
           tx AS (
             INSERT INTO inventory_transactions
               (transaction_type, reference_id, reference_number, warehouse_id, bin_id, item_id, batch_number,
                transaction_qty, before_qty, after_qty, uom, transaction_date, performed_by, remarks, adjustment_direction)
             SELECT 'COUNT_ADJUSTMENT', $2, $3, x.warehouse_id, x.bin_id, x.item_id, x.batch_number,
                    ABS(x.delta), u.qty - x.delta, u.qty, x.uom, CURRENT_TIMESTAMP, $4, $5,
                    CASE WHEN x.delta > 0 THEN 'IN' ELSE 'OUT' END
             FROM src x
             JOIN upd u ON u.warehouse_id = x.warehouse_id AND u.bin_id = x.bin_id AND u.item_id = x.item_id
                       AND u.batch IS NOT DISTINCT FROM x.batch_number
             RETURNING inventory_transaction_id, bin_id, item_id, batch_number, transaction_qty, adjustment_direction
           )
           SELECT tx.inventory_transaction_id AS transaction_id, x.line_id, tx.transaction_qty::float8 AS qty,
                  tx.adjustment_direction AS direction, x.unit_cost, ROUND(x.delta * x.unit_cost, 2) AS line_value
           FROM tx
           JOIN src x ON x.bin_id = tx.bin_id AND x.item_id = tx.item_id AND x.batch_number IS NOT DISTINCT FROM tx.batch_number`,
          [batch.batch_id, plan.cycle_count_id, plan.count_number, req.user.id, `Reversal of ${batch.batch_no}: ${remarks}`]
        );
      } catch (error) {
        if (stockTooLow(error)) {
          throw new AppError(409, "Current stock in one or more bins is lower than the reversal needs. The batch was not reversed.");
        }
        throw error;
      }
      if (reversed.rows.length !== batch.line_count) {
        throw new AppError(409, "A bin stock record of this batch is missing. The batch was not reversed.");
      }

      const totals = postingTotals(reversed.rows);
      const reversal = await insertBatch(client, {
        plan,
        batchType: ADJUSTMENT_BATCH_TYPE.REVERSAL,
        reversesBatchId: batch.batch_id,
        totals,
        remarks,
        user: req.user,
        lines: reversed.rows,
      });
      const summary = {
        batch_id: reversal.batch_id,
        batch_no: reversal.batch_no,
        reverses_batch_id: batch.batch_id,
        reverses_batch_no: batch.batch_no,
        adjustments: totals.line_count,
        ...totals,
      };
      await insertHistory(client, {
        plan,
        action: POSTING_HISTORY_ACTIONS.REVERSE,
        remarks,
        details: summary,
        user: req.user,
      });
      return summary;
    });

    return res.json({
      success: true,
      message: `Batch ${result.reverses_batch_no} reversed by ${result.batch_no} (${result.adjustments} adjustment(s)).`,
      data: result,
    });
  } catch (error) {
    return sendError(res, error, "Failed to reverse the adjustment batch.");
  }
};
