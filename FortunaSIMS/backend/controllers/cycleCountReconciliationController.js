const {
  PLAN_STATUS,
  PLAN_STATUSES,
  COUNTING_STATUSES,
  COUNT_TYPE_LABELS,
  RECOUNT_CLOSED_PLAN_STATUSES,
  RECON_STATUS_BY_ACTION,
  RECON_PENDING,
  RECON_STATUSES,
  LINE_RECOUNT_NONE,
  LINE_RECOUNT_STATUSES,
  RECONCILIATION_PLAN_STATUSES,
  AppError,
  actionsFor,
  isAllowedAction,
  canSeeSystemQty,
  recountSeverity,
  isReasonRequired,
  parseVarianceFilters,
  summarizeVariance,
  planDecisionBlock,
  decisionBlock,
  isUuid,
  isBlank,
  parsePaging,
  pagination,
} = require("../utils/cycleCountRules");
const {
  pool,
  sendError,
  requireUuidParam,
  BIN_LOCATION_JOINS,
  OPEN_TASK_SQL,
  RECOUNT_DUE_SQL,
  likePattern,
} = require("../utils/cycleCountDb");

const LINE_HIDDEN_KEYS = [
  "system_qty",
  "variance_qty",
  "variance_percent",
  "variance_value",
  "final_qty",
  "tolerance_breach",
  "high_value",
  "found_stock",
  "recount_due",
];

const VARIANCE_LINES_SQL = `
  WITH vp AS (
    SELECT h.*, w.warehouse_code, w.warehouse_name,
           (h.count_mode = 'Blind' AND h.count_status = ANY($1::text[]) AND (NOT $2::boolean
             OR EXISTS (SELECT 1 FROM cycle_count_task_assignments ct
                        WHERE ct.cycle_count_id = h.cycle_count_id AND ct.assigned_user_id = $3 AND ct.assignment_status <> 'Cancelled')
             OR EXISTS (SELECT 1 FROM cycle_count_dtl cd WHERE cd.cycle_count_id = h.cycle_count_id AND cd.counted_by = $3))) AS qty_hidden
    FROM cycle_count_hdr h
    JOIN warehouses w ON w.warehouse_id = h.warehouse_id
  ),
  vl AS (
    SELECT d.cycle_count_dtl_id, d.cycle_count_id, h.count_number, h.count_type, h.count_mode, h.count_status AS plan_status,
           h.warehouse_id, h.warehouse_code, h.warehouse_name, h.tolerance_percent::float8 AS tolerance_percent,
           h.high_value_threshold::float8 AS high_value_threshold, h.recount_enabled, h.max_recount_rounds,
           h.created_at AS plan_created_at, b.bin_code, z.zone_name, i.item_code, i.item_name, i.category, d.uom, d.batch_number,
           d.system_qty::float8 AS system_qty, d.counted_qty::float8 AS counted_qty, d.variance_qty::float8 AS variance_qty,
           d.variance_percent::float8 AS variance_percent, d.variance_value::float8 AS variance_value,
           d.unit_cost::float8 AS unit_cost, d.count_status, d.recount_round, d.recount_required, d.is_found_item,
           cb.name AS counted_by_name, d.counted_at, d.reconciliation_action,
           COALESCE($4::jsonb ->> d.reconciliation_action, $5) AS recon_status,
           d.final_qty::float8 AS final_qty, d.variance_reason, rc.reason_name AS variance_reason_name,
           d.reconciliation_remarks, rb.name AS reconciled_by_name, d.reconciled_at, d.updated_at AS last_activity,
           h.qty_hidden,
           (NOT h.qty_hidden AND d.variance_percent IS NOT NULL AND ABS(d.variance_percent) > h.tolerance_percent) AS tolerance_breach,
           (NOT h.qty_hidden AND d.variance_qty <> 0 AND h.high_value_threshold > 0
             AND ABS(d.variance_value) >= h.high_value_threshold) AS high_value,
           (NOT h.qty_hidden AND d.system_qty = 0 AND d.counted_qty > 0) AS found_stock,
           ${RECOUNT_DUE_SQL} AS recount_due,
           COALESCE(t.assignment_status IN (${OPEN_TASK_SQL}), false) AS in_open_task,
           CASE WHEN d.recount_round > 0 AND t.assignment_status IN (${OPEN_TASK_SQL}) THEN
                  CASE WHEN h.count_status = ANY($6::text[]) THEN 'Closed'
                       WHEN t.assignment_status = 'Assigned' THEN 'Assigned' ELSE 'In-Recount' END
                WHEN d.recount_required AND h.recount_enabled AND h.count_status = $8 AND d.count_status IN ('Counted', 'Recounted')
                  AND d.recount_round < h.max_recount_rounds AND NOT COALESCE(t.assignment_status IN (${OPEN_TASK_SQL}), false) THEN 'Queued'
                WHEN d.recount_round > 0 THEN CASE WHEN h.count_status = ANY($6::text[]) THEN 'Closed' ELSE 'Resolved' END
                ELSE $7 END AS recount_status,
           CASE WHEN d.recount_round > 0 THEN t.task_number END AS recount_task_number,
           CASE WHEN d.recount_round > 0 THEN t.assignment_status END AS recount_task_status,
           CASE WHEN d.recount_round > 0 THEN tu.name END AS recount_assignee_name,
           CASE WHEN d.recount_round > 0 THEN t.due_date::text END AS recount_due_date,
           x.previous_qty::float8 AS previous_qty, x.recount_qty::float8 AS recount_qty
    FROM cycle_count_dtl d
    JOIN vp h ON h.cycle_count_id = d.cycle_count_id
    JOIN warehouse_bins b ON b.bin_id = d.bin_id
    ${BIN_LOCATION_JOINS}
    JOIN items i ON i.id = d.item_id
    LEFT JOIN user_master cb ON cb.id = d.counted_by
    LEFT JOIN user_master rb ON rb.id = d.reconciled_by
    LEFT JOIN cycle_count_reason_codes rc ON rc.reason_code = d.variance_reason
    LEFT JOIN cycle_count_task_assignments t ON t.assignment_id = d.assignment_id
    LEFT JOIN user_master tu ON tu.id = t.assigned_user_id
    LEFT JOIN cycle_count_recounts x ON x.cycle_count_dtl_id = d.cycle_count_dtl_id AND x.recount_round = d.recount_round
    WHERE d.counted_qty IS NOT NULL
  )`;

const varianceValues = (req) => [
  COUNTING_STATUSES,
  Boolean(req.permissions.manage || req.permissions.reconcile || req.permissions.approve),
  req.user.id,
  JSON.stringify(RECON_STATUS_BY_ACTION),
  RECON_PENDING,
  RECOUNT_CLOSED_PLAN_STATUSES,
  LINE_RECOUNT_NONE,
  PLAN_STATUS.IN_PROGRESS,
];

const buildVarianceFilter = (filters, values) => {
  const conditions = [];
  const add = (sql, value) => {
    values.push(value);
    conditions.push(sql.replace(/\?/g, `$${values.length}`));
  };
  if (filters.warehouseId) add("l.warehouse_id = ?", filters.warehouseId);
  if (filters.planId) add("l.cycle_count_id = ?", filters.planId);
  if (filters.planStatus) add("l.plan_status = ?", filters.planStatus);
  if (filters.reconStatus) add("l.recon_status = ?", filters.reconStatus);
  if (filters.recountStatus) add("l.recount_status = ?", filters.recountStatus);
  if (filters.search) {
    add(
      `(l.count_number ILIKE ? OR l.warehouse_code ILIKE ? OR l.warehouse_name ILIKE ? OR l.bin_code ILIKE ?
        OR l.item_code ILIKE ? OR l.item_name ILIKE ? OR l.category ILIKE ? OR l.batch_number ILIKE ?)`,
      likePattern(filters.search)
    );
  }
  if (filters.onlyVariance) conditions.push("NOT l.qty_hidden AND l.variance_qty <> 0");
  if (filters.breach) conditions.push("l.tolerance_breach");
  if (filters.recountOnly) conditions.push("(l.recount_round > 0 OR l.recount_required)");
  return conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
};

const hideKeys = (show, row, keys) => (show ? row : { ...row, ...Object.fromEntries(keys.map((key) => [key, null])) });

const mapVarianceLine = ({ total_count, plan_created_at, qty_hidden, recount_required, ...line }, permissions) => {
  const showQty = !qty_hidden;
  const block = decisionBlock({
    canReconcile: Boolean(permissions.reconcile),
    planStatus: line.plan_status,
    showQty,
    countStatus: line.count_status,
    inOpenTask: line.in_open_task,
    recountDue: line.recount_due,
  });
  return {
    ...hideKeys(showQty, line, LINE_HIDDEN_KEYS),
    plan_type: COUNT_TYPE_LABELS[line.count_type] || line.count_type,
    show_system_qty: showQty,
    severity: showQty && line.variance_qty !== 0
      ? recountSeverity({
          varianceQty: line.variance_qty,
          variancePercent: line.variance_percent,
          varianceValue: line.variance_value,
        }, line)
      : null,
    reason_required: showQty ? isReasonRequired({ systemQty: line.system_qty, countedQty: line.counted_qty }) : null,
    can_decide: !block,
    decision_block: block,
  };
};

exports.getVarianceLines = async (req, res) => {
  try {
    const filters = parseVarianceFilters(req.query);
    const { page, limit, offset } = parsePaging(req.query, 10, 200);
    const values = varianceValues(req);
    const where = buildVarianceFilter(filters, values);

    const [list, stats] = await Promise.all([
      pool.query(
        `${VARIANCE_LINES_SQL}
         SELECT l.*, COUNT(*) OVER ()::int AS total_count
         FROM vl l
         ${where}
         ORDER BY l.plan_created_at DESC, l.count_number, l.bin_code, l.item_code, l.batch_number NULLS FIRST, l.cycle_count_dtl_id
         LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
        [...values, limit, offset]
      ),
      pool.query(
        `${VARIANCE_LINES_SQL},
         f AS (SELECT l.* FROM vl l ${where})
         SELECT COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE NOT qty_hidden AND variance_qty <> 0)::int AS variance_lines,
                COUNT(*) FILTER (WHERE tolerance_breach)::int AS breach_lines,
                COUNT(*) FILTER (WHERE high_value)::int AS high_value_lines,
                COUNT(*) FILTER (WHERE found_stock)::int AS found_stock_lines,
                COUNT(*) FILTER (WHERE NOT qty_hidden AND variance_qty <> 0 AND reconciliation_action IS NULL)::int AS undecided_lines,
                COUNT(*) FILTER (WHERE NOT qty_hidden AND recount_due)::int AS recount_due_lines,
                COUNT(*) FILTER (WHERE qty_hidden)::int AS hidden_lines,
                COALESCE(SUM(variance_qty) FILTER (WHERE NOT qty_hidden), 0)::float8 AS net_variance_qty,
                COALESCE(SUM(variance_value) FILTER (WHERE NOT qty_hidden), 0)::float8 AS net_variance_value,
                COALESCE(SUM(ABS(variance_value)) FILTER (WHERE NOT qty_hidden), 0)::float8 AS abs_variance_value,
                (SELECT json_object_agg(g.recon_status, g.n) FROM (SELECT recon_status, COUNT(*) AS n FROM f GROUP BY 1) g) AS by_recon,
                (SELECT json_object_agg(g.recount_status, g.n) FROM (SELECT recount_status, COUNT(*) AS n FROM f GROUP BY 1) g) AS by_recount
         FROM f`,
        values
      ),
    ]);

    const total = list.rows.length ? list.rows[0].total_count : 0;
    return res.json({
      success: true,
      data: list.rows.map((row) => mapVarianceLine(row, req.permissions)),
      summary: summarizeVariance(stats.rows[0]),
      pagination: pagination(page, limit, total),
    });
  } catch (error) {
    return sendError(res, error, "Failed to load the variance lines.");
  }
};

exports.varianceLinesForPlan = async (req, planId, limit) => {
  const values = varianceValues(req);
  values.push(planId, limit);
  const { rows } = await pool.query(
    `${VARIANCE_LINES_SQL}
     SELECT l.*, COUNT(*) OVER ()::int AS total_count
     FROM vl l
     WHERE l.cycle_count_id = $${values.length - 1} AND (l.qty_hidden OR l.variance_qty <> 0)
     ORDER BY CASE WHEN l.qty_hidden THEN NULL ELSE ABS(l.variance_value) END DESC NULLS LAST,
              l.bin_code, l.item_code, l.batch_number NULLS FIRST, l.cycle_count_dtl_id
     LIMIT $${values.length}`,
    values
  );
  return {
    total: rows.length ? rows[0].total_count : 0,
    lines: rows.map((row) => mapVarianceLine(row, req.permissions)),
  };
};

exports.getVarianceOptions = async (req, res) => {
  try {
    const [plans, reasons] = await Promise.all([
      pool.query(
        `SELECT h.cycle_count_id, h.count_number, h.count_type, h.count_status, h.warehouse_id, w.warehouse_code, w.warehouse_name
         FROM cycle_count_hdr h
         JOIN warehouses w ON w.warehouse_id = h.warehouse_id
         WHERE EXISTS (SELECT 1 FROM cycle_count_dtl d WHERE d.cycle_count_id = h.cycle_count_id AND d.counted_qty IS NOT NULL)
         ORDER BY h.created_at DESC`
      ),
      pool.query(
        "SELECT reason_code, reason_name FROM cycle_count_reason_codes WHERE is_active ORDER BY sort_order, reason_name"
      ),
    ]);
    const warehouses = new Map();
    plans.rows.forEach((plan) => {
      warehouses.set(plan.warehouse_id, {
        warehouse_id: plan.warehouse_id,
        warehouse_code: plan.warehouse_code,
        warehouse_name: plan.warehouse_name,
      });
    });
    const statuses = new Set(plans.rows.map((plan) => plan.count_status));
    return res.json({
      success: true,
      data: {
        warehouses: [...warehouses.values()].sort((a, b) => a.warehouse_name.localeCompare(b.warehouse_name)),
        plans: plans.rows.map(({ warehouse_code, warehouse_name, ...plan }) => ({
          ...plan,
          plan_type: COUNT_TYPE_LABELS[plan.count_type] || plan.count_type,
        })),
        plan_statuses: PLAN_STATUSES.filter((status) => statuses.has(status)),
        recon_statuses: RECON_STATUSES,
        recount_statuses: LINE_RECOUNT_STATUSES,
        reason_codes: reasons.rows,
      },
    });
  } catch (error) {
    return sendError(res, error, "Failed to load the variance filters.");
  }
};

const PLAN_CARD_SQL = `
  SELECT h.cycle_count_id, h.count_number, h.count_type, h.count_mode, h.count_status, h.approval_status,
         h.plan_date::text AS plan_date, h.warehouse_id, w.warehouse_code, w.warehouse_name,
         h.tolerance_percent::float8 AS tolerance_percent, h.high_value_threshold::float8 AS high_value_threshold,
         h.recount_enabled, h.max_recount_rounds, h.adjustment_allowed, h.reconciled_at, ru.name AS reconciled_by_name,
         h.submitted_at, h.approval_remarks,
         s.line_count, s.counted_lines, s.uncounted_lines, s.variance_lines, s.undecided_lines, s.recount_due_lines,
         s.pending_lines, s.net_variance_qty, s.net_variance_value,
         (SELECT json_object_agg(a.reconciliation_action, a.n)
          FROM (SELECT reconciliation_action, COUNT(*)::int AS n FROM cycle_count_dtl
                WHERE cycle_count_id = h.cycle_count_id AND reconciliation_action IS NOT NULL GROUP BY 1) a) AS by_action,
         (SELECT COUNT(*)::int FROM cycle_count_task_assignments ot
          WHERE ot.cycle_count_id = h.cycle_count_id AND ot.assignment_status IN (${OPEN_TASK_SQL})) AS open_tasks,
         (EXISTS (SELECT 1 FROM cycle_count_task_assignments ct
                  WHERE ct.cycle_count_id = h.cycle_count_id AND ct.assigned_user_id = $1 AND ct.assignment_status <> 'Cancelled')
          OR EXISTS (SELECT 1 FROM cycle_count_dtl cd WHERE cd.cycle_count_id = h.cycle_count_id AND cd.counted_by = $1)) AS is_counter
  FROM cycle_count_hdr h
  JOIN warehouses w ON w.warehouse_id = h.warehouse_id
  LEFT JOIN user_master ru ON ru.id = h.reconciled_by
  CROSS JOIN LATERAL (
    SELECT COUNT(*)::int AS line_count,
           COUNT(*) FILTER (WHERE d.count_status IN ('Counted', 'Recounted'))::int AS counted_lines,
           COUNT(*) FILTER (WHERE d.count_status IN ('Pending', 'Recount'))::int AS uncounted_lines,
           COUNT(*) FILTER (WHERE d.variance_qty <> 0)::int AS variance_lines,
           COUNT(*) FILTER (WHERE d.variance_qty <> 0 AND d.reconciliation_action IS NULL)::int AS undecided_lines,
           COUNT(*) FILTER (WHERE ${RECOUNT_DUE_SQL})::int AS recount_due_lines,
           COUNT(*) FILTER (WHERE d.counted_qty IS NOT NULL AND d.reconciliation_action IS NULL)::int AS pending_lines,
           COALESCE(SUM(d.variance_qty), 0)::float8 AS net_variance_qty,
           COALESCE(SUM(d.variance_value), 0)::float8 AS net_variance_value
    FROM cycle_count_dtl d
    WHERE d.cycle_count_id = h.cycle_count_id
  ) s`;

const mapPlanCard = ({ is_counter, by_action, pending_lines, ...plan }, permissions) => {
  const access = { permissions, isCounter: is_counter };
  const showQty = canSeeSystemQty(plan, access);
  const block = planDecisionBlock({
    canReconcile: Boolean(permissions.reconcile),
    planStatus: plan.count_status,
    showQty,
  });
  const byReconStatus = { [RECON_PENDING]: pending_lines };
  Object.entries(RECON_STATUS_BY_ACTION).forEach(([action, status]) => {
    byReconStatus[status] = Number((by_action || {})[action]) || 0;
  });
  return {
    ...hideKeys(showQty, plan, ["variance_lines", "undecided_lines", "recount_due_lines", "net_variance_qty", "net_variance_value"]),
    plan_type: COUNT_TYPE_LABELS[plan.count_type] || plan.count_type,
    show_system_qty: showQty,
    by_recon_status: byReconStatus,
    ready_to_reconcile:
      isAllowedAction("reconcile", plan.count_status) &&
      plan.open_tasks === 0 && plan.uncounted_lines === 0 && plan.recount_due_lines === 0 && plan.undecided_lines === 0,
    can_decide: !block,
    decision_block: block,
    actions: actionsFor(plan, access),
  };
};

exports.getReconciliationPlans = async (req, res) => {
  try {
    const values = [req.user.id, RECONCILIATION_PLAN_STATUSES];
    const conditions = ["h.count_status = ANY($2::text[])"];
    if (!isBlank(req.query.warehouse_id)) {
      if (!isUuid(req.query.warehouse_id)) {
        throw new AppError(400, "Warehouse is not valid.");
      }
      values.push(req.query.warehouse_id);
      conditions.push(`h.warehouse_id = $${values.length}`);
    }
    if (!isBlank(req.query.search)) {
      values.push(likePattern(req.query.search));
      conditions.push(`(h.count_number ILIKE $${values.length} OR w.warehouse_code ILIKE $${values.length} OR w.warehouse_name ILIKE $${values.length})`);
    }
    const { rows } = await pool.query(
      `${PLAN_CARD_SQL}
       WHERE ${conditions.join(" AND ")}
       ORDER BY array_position($2::text[], h.count_status), h.created_at DESC`,
      values
    );
    return res.json({ success: true, data: rows.map((row) => mapPlanCard(row, req.permissions)) });
  } catch (error) {
    return sendError(res, error, "Failed to load the plans to reconcile.");
  }
};

exports.getReconciliationPlan = async (req, res) => {
  try {
    const planId = requireUuidParam(req.params.id, "plan");
    const { rows } = await pool.query(`${PLAN_CARD_SQL} WHERE h.cycle_count_id = $2`, [req.user.id, planId]);
    if (!rows.length) {
      throw new AppError(404, "Count plan not found.");
    }
    return res.json({ success: true, data: mapPlanCard(rows[0], req.permissions) });
  } catch (error) {
    return sendError(res, error, "Failed to load the plan.");
  }
};
