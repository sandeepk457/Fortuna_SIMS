const {
  PLAN_STATUS,
  RECONCILIATION_ACTIONS,
  APPROVAL_DECISIONS,
  COUNTING_STATUSES,
  COUNT_TYPE_LABELS,
  APPROVAL_LIST_STATUSES,
  APPROVAL_LIST_PLAN_STATUSES,
  APPROVAL_DECIDED_STATUSES,
  APPROVAL_DECIDED_PLAN_STATUSES,
  APPROVAL_RISKS,
  APPROVAL_HISTORY_ACTIONS,
  SUBMITTED_HISTORY_ACTION,
  APPROVAL_BLOCK_MESSAGES,
  approvalBlock,
  parseApprovalFilters,
  summarizeApprovals,
  rolesWith,
  scopeSummary,
  parsePaging,
  pagination,
  AppError,
  assertTransition,
  canSeeSystemQty,
  decisionBlock,
  DECISION_BLOCKS,
  isReasonRequired,
  resolveFinalQty,
  isUuid,
  isBlank,
  parseQty,
  cleanText,
  uniqueUuids,
} = require("../utils/cycleCountRules");
const {
  pool,
  sendError,
  withTransaction,
  requireUuidParam,
  lockPlan,
  insertHistory,
  isPlanCounter,
  OPEN_TASK_SQL,
  RECOUNT_DUE_SQL,
  likePattern,
} = require("../utils/cycleCountDb");
const { varianceLinesForPlan } = require("./cycleCountReconciliationController");

const MAX_BATCH_LINES = 500;

const DECISION_BLOCK_MESSAGES = Object.freeze({
  [DECISION_BLOCKS.NOT_COUNTED]: "only counted lines can be reconciled",
  [DECISION_BLOCKS.OPEN_TASK]: "the line is still in an open count task",
  [DECISION_BLOCKS.RECOUNT_DUE]: "a mandatory recount is due; send it for recount first",
});

// ======================================================
// RECONCILIATION
// ======================================================

const parseDecisions = (rawLines) => {
  if (!Array.isArray(rawLines) || rawLines.length === 0) {
    throw new AppError(400, "Send at least one line decision.");
  }
  if (rawLines.length > MAX_BATCH_LINES) {
    throw new AppError(400, `Save at most ${MAX_BATCH_LINES} lines at a time.`);
  }
  uniqueUuids(rawLines.map((entry) => entry && entry.line_id), MAX_BATCH_LINES);

  const seen = new Set();
  return rawLines.map((entry, index) => {
    const line = index + 1;
    if (!entry || !isUuid(entry.line_id) || seen.has(entry.line_id)) {
      throw new AppError(400, `Line ${line}: invalid or repeated line.`);
    }
    seen.add(entry.line_id);
    if (!RECONCILIATION_ACTIONS.includes(entry.action)) {
      throw new AppError(400, `Line ${line}: choose Accept, Adjust or Reject.`);
    }
    const finalQty = entry.action === "Adjust" ? parseQty(entry.final_qty) : null;
    if (entry.action === "Adjust" && (finalQty === null || finalQty === undefined)) {
      throw new AppError(400, `Line ${line}: enter the adjusted quantity (0 or more).`);
    }
    return {
      index: line,
      lineId: entry.line_id,
      action: entry.action,
      finalQty,
      reason: isBlank(entry.variance_reason) ? null : String(entry.variance_reason).slice(0, 30),
      remarks: cleanText(entry.remarks, 500),
    };
  });
};

exports.saveReconciliation = async (req, res) => {
  try {
    const decisions = parseDecisions(req.body && req.body.lines);
    const result = await withTransaction(async (client) => {
      const plan = await lockPlan(client, req.params.id);
      assertTransition("saveReconciliation", plan.count_status);
      const isCounter = await isPlanCounter(client, plan.cycle_count_id, req.user.id);
      if (!canSeeSystemQty(plan, { permissions: req.permissions, isCounter })) {
        throw new AppError(403, "System quantities of this blind plan are hidden from you while counting is open, so you cannot reconcile it.");
      }

      const reasonCodes = [...new Set(decisions.map((row) => row.reason).filter(Boolean))];
      if (reasonCodes.length) {
        const { rows } = await client.query(
          "SELECT COUNT(*)::int AS found FROM cycle_count_reason_codes WHERE is_active AND reason_code = ANY($1::text[])",
          [reasonCodes]
        );
        if (rows[0].found !== reasonCodes.length) {
          throw new AppError(400, "Choose a valid variance reason.");
        }
      }

      const { rows: lines } = await client.query(
        `SELECT d.cycle_count_dtl_id, d.system_qty, d.counted_qty, d.count_status, ${RECOUNT_DUE_SQL} AS recount_due,
                EXISTS (SELECT 1 FROM cycle_count_task_assignments t
                        WHERE t.assignment_id = d.assignment_id AND t.assignment_status IN (${OPEN_TASK_SQL})) AS in_open_task
         FROM cycle_count_dtl d
         JOIN cycle_count_hdr h ON h.cycle_count_id = d.cycle_count_id
         WHERE d.cycle_count_dtl_id = ANY($1::uuid[]) AND d.cycle_count_id = $2
         FOR UPDATE OF d`,
        [decisions.map((row) => row.lineId), plan.cycle_count_id]
      );
      if (lines.length !== decisions.length) {
        throw new AppError(400, "Some lines are not part of this plan.");
      }
      const byId = new Map(lines.map((line) => [line.cycle_count_dtl_id, line]));

      const updates = decisions.map((decision) => {
        const line = byId.get(decision.lineId);
        const block = decisionBlock({
          canReconcile: true,
          planStatus: plan.count_status,
          showQty: true,
          countStatus: line.count_status,
          inOpenTask: line.in_open_task,
          recountDue: line.recount_due,
        });
        if (block) {
          throw new AppError(409, `Line ${decision.index}: ${DECISION_BLOCK_MESSAGES[block]}.`);
        }
        if (!decision.reason && isReasonRequired({ systemQty: line.system_qty, countedQty: line.counted_qty, action: decision.action })) {
          throw new AppError(400, `Line ${decision.index}: a variance reason is required.`);
        }
        return {
          ...decision,
          final: resolveFinalQty({
            action: decision.action,
            systemQty: line.system_qty,
            countedQty: line.counted_qty,
            finalQty: decision.finalQty,
          }),
        };
      });

      await client.query(
        `UPDATE cycle_count_dtl d SET
           reconciliation_action = v.action, final_qty = v.final_qty, variance_reason = v.reason,
           reconciliation_remarks = v.remarks, reconciled_by = $6, reconciled_at = CURRENT_TIMESTAMP,
           updated_at = CURRENT_TIMESTAMP
         FROM unnest($1::uuid[], $2::text[], $3::numeric[], $4::text[], $5::text[])
           AS v(id, action, final_qty, reason, remarks)
         WHERE d.cycle_count_dtl_id = v.id`,
        [
          updates.map((row) => row.lineId),
          updates.map((row) => row.action),
          updates.map((row) => row.final),
          updates.map((row) => row.reason),
          updates.map((row) => row.remarks),
          req.user.id,
        ]
      );

      const tally = updates.reduce((acc, row) => ({ ...acc, [row.action]: (acc[row.action] || 0) + 1 }), {});
      await insertHistory(client, {
        plan,
        action: "RECONCILIATION_SAVED",
        previousStatus: plan.count_status,
        newStatus: plan.count_status,
        details: { lines: updates.length, ...tally },
        user: req.user,
      });
      return { saved: updates.length };
    });

    return res.json({ success: true, message: `${result.saved} decision(s) saved.`, data: result });
  } catch (error) {
    return sendError(res, error, "Failed to save the reconciliation.");
  }
};

exports.reconcilePlan = async (req, res) => {
  try {
    const plan = await withTransaction(async (client) => {
      const current = await lockPlan(client, req.params.id);
      const nextStatus = assertTransition("reconcile", current.count_status);

      const { rows } = await client.query(
        `SELECT
           (SELECT COUNT(*)::int FROM cycle_count_task_assignments
            WHERE cycle_count_id = $1 AND assignment_status IN (${OPEN_TASK_SQL})) AS open_tasks,
           COUNT(*) FILTER (WHERE d.count_status IN ('Pending', 'Recount'))::int AS uncounted,
           COUNT(*) FILTER (WHERE ${RECOUNT_DUE_SQL})::int AS recount_due,
           COUNT(*) FILTER (WHERE d.variance_qty <> 0 AND d.reconciliation_action IS NULL)::int AS undecided
         FROM cycle_count_hdr h
         LEFT JOIN cycle_count_dtl d ON d.cycle_count_id = h.cycle_count_id
         WHERE h.cycle_count_id = $1`,
        [current.cycle_count_id]
      );
      const check = rows[0];
      const problems = [
        check.open_tasks && `${check.open_tasks} count task(s) are still open`,
        check.uncounted && `${check.uncounted} line(s) are not counted yet`,
        check.recount_due && `${check.recount_due} line(s) are over the tolerance and need a recount`,
        check.undecided && `${check.undecided} variance line(s) need Accept / Adjust / Reject`,
      ].filter(Boolean);
      if (problems.length) {
        throw new AppError(409, `Cannot reconcile yet: ${problems.join("; ")}.`, check);
      }

      await client.query(
        `UPDATE cycle_count_dtl SET
           reconciliation_action = 'Accept', final_qty = counted_qty, reconciled_by = $2,
           reconciled_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
         WHERE cycle_count_id = $1 AND reconciliation_action IS NULL AND variance_qty = 0`,
        [current.cycle_count_id, req.user.id]
      );

      const { rows: updated } = await client.query(
        `UPDATE cycle_count_hdr SET
           count_status = $2, reconciled_at = CURRENT_TIMESTAMP, reconciled_by = $3, updated_at = CURRENT_TIMESTAMP
         WHERE cycle_count_id = $1
         RETURNING *`,
        [current.cycle_count_id, nextStatus, req.user.id]
      );
      await insertHistory(client, {
        plan: updated[0],
        action: "RECONCILED",
        previousStatus: current.count_status,
        newStatus: nextStatus,
        user: req.user,
      });
      return updated[0];
    });

    return res.json({ success: true, message: `Plan ${plan.count_number} reconciled.` });
  } catch (error) {
    return sendError(res, error, "Failed to reconcile the plan.");
  }
};

exports.reopenPlan = async (req, res) => {
  try {
    const remarks = cleanText(req.body && req.body.remarks, 1000);
    const plan = await withTransaction(async (client) => {
      const current = await lockPlan(client, req.params.id);
      const nextStatus = assertTransition("reopen", current.count_status);
      const { rows } = await client.query(
        `UPDATE cycle_count_hdr SET
           count_status = $2, reconciled_at = NULL, reconciled_by = NULL, updated_at = CURRENT_TIMESTAMP
         WHERE cycle_count_id = $1
         RETURNING *`,
        [current.cycle_count_id, nextStatus]
      );
      await insertHistory(client, {
        plan: rows[0],
        action: "REOPENED",
        previousStatus: current.count_status,
        newStatus: nextStatus,
        remarks,
        user: req.user,
      });
      return rows[0];
    });

    return res.json({ success: true, message: `Plan ${plan.count_number} reopened for reconciliation.` });
  } catch (error) {
    return sendError(res, error, "Failed to reopen the plan.");
  }
};

exports.submitForApproval = async (req, res) => {
  try {
    const remarks = cleanText(req.body && req.body.remarks, 1000);
    const plan = await withTransaction(async (client) => {
      const current = await lockPlan(client, req.params.id);
      const nextStatus = assertTransition("submitApproval", current.count_status);
      const { rows } = await client.query(
        `UPDATE cycle_count_hdr SET
           count_status = $2, approval_status = 'Pending', approval_remarks = NULL, approved_by = NULL,
           approved_at = NULL, adjustment_allowed = false, submitted_at = CURRENT_TIMESTAMP,
           updated_at = CURRENT_TIMESTAMP
         WHERE cycle_count_id = $1
         RETURNING *`,
        [current.cycle_count_id, nextStatus]
      );
      await insertHistory(client, {
        plan: rows[0],
        action: SUBMITTED_HISTORY_ACTION,
        previousStatus: current.count_status,
        newStatus: nextStatus,
        remarks,
        user: req.user,
      });
      return rows[0];
    });

    return res.json({ success: true, message: `Plan ${plan.count_number} sent for approval.` });
  } catch (error) {
    return sendError(res, error, "Failed to submit the plan for approval.");
  }
};

// ======================================================
// APPROVAL
// ======================================================

const DECISION_ACTIONS = { Approve: "approve", Hold: "hold", Reject: "reject" };

exports.decideApproval = async (req, res) => {
  try {
    const body = req.body || {};
    const decision = body.decision;
    if (!APPROVAL_DECISIONS.includes(decision)) {
      throw new AppError(400, "Decision must be Approve, Hold or Reject.");
    }
    const remarks = cleanText(body.remarks, 1000);
    if (decision !== "Approve" && !remarks) {
      throw new AppError(400, `Remarks are required to ${decision === "Hold" ? "put on hold" : "reject"}.`);
    }

    const plan = await withTransaction(async (client) => {
      const current = await lockPlan(client, req.params.id);
      const nextStatus = assertTransition(DECISION_ACTIONS[decision], current.count_status);

      if (await isPlanCounter(client, current.cycle_count_id, req.user.id)) {
        throw new AppError(403, "You counted in this plan, so another approver must decide.");
      }

      let sql;
      if (decision === "Approve") {
        sql = `UPDATE cycle_count_hdr SET
                 count_status = $2, approval_status = 'Approved', approval_remarks = $3, approved_by = $4,
                 approved_at = CURRENT_TIMESTAMP, adjustment_allowed = true, updated_at = CURRENT_TIMESTAMP
               WHERE cycle_count_id = $1 RETURNING *`;
      } else if (decision === "Hold") {
        sql = `UPDATE cycle_count_hdr SET
                 count_status = $2, approval_status = 'On Hold', approval_remarks = $3,
                 approved_by = NULL, approved_at = NULL, adjustment_allowed = false, updated_at = CURRENT_TIMESTAMP
               WHERE cycle_count_id = $1 AND $4::int IS NOT NULL RETURNING *`;
      } else {
        sql = `UPDATE cycle_count_hdr SET
                 count_status = $2, approval_status = 'Rejected', approval_remarks = $3,
                 approved_by = NULL, approved_at = NULL, adjustment_allowed = false,
                 reconciled_at = NULL, reconciled_by = NULL, updated_at = CURRENT_TIMESTAMP
               WHERE cycle_count_id = $1 AND $4::int IS NOT NULL RETURNING *`;
      }
      const { rows } = await client.query(sql, [current.cycle_count_id, nextStatus, remarks, req.user.id]);

      await insertHistory(client, {
        plan: rows[0],
        action: APPROVAL_HISTORY_ACTIONS[decision],
        previousStatus: current.count_status,
        newStatus: nextStatus,
        remarks,
        user: req.user,
      });
      return rows[0];
    });

    const messages = {
      Approve: `Plan ${plan.count_number} approved. Adjustments can now be posted.`,
      Hold: `Plan ${plan.count_number} put on hold.`,
      Reject: `Plan ${plan.count_number} rejected and sent back for recount / reconciliation.`,
    };
    return res.json({ success: true, message: messages[decision] });
  } catch (error) {
    return sendError(res, error, "Failed to save the approval decision.");
  }
};

const MAX_DETAIL_LINES = 500;

const APPROVAL_TIMELINE_ACTIONS = [SUBMITTED_HISTORY_ACTION, ...Object.values(APPROVAL_HISTORY_ACTIONS)];

const APPROVAL_PLANS_SQL = `
  WITH ap AS (
    SELECT h.cycle_count_id, h.count_number, h.count_type, h.count_mode, h.count_status, h.approval_status,
           h.plan_date::text AS plan_date, h.warehouse_id, w.warehouse_code, w.warehouse_name,
           h.tolerance_percent::float8 AS tolerance_percent, h.high_value_threshold::float8 AS high_value_threshold,
           h.recount_enabled, h.max_recount_rounds, h.adjustment_allowed, h.approval_remarks,
           h.reconciled_at, ru.name AS reconciled_by_name, h.submitted_at, sb.action_by_name AS submitted_by_name,
           h.approved_at, au.name AS approved_by_name, h.posted_at, h.created_at,
           ld.action AS last_decision, ld.action_by_name AS last_decision_by_name, ld.action_at AS last_decision_at,
           ld.remarks AS last_decision_remarks,
           sc.scope_kind, sc.scope_count, sc.scope_from, sc.scope_to,
           s.line_count, s.sku_count, s.counted_lines, s.variance_lines, s.pending_recon_lines, s.recount_required_lines,
           s.recount_pending_lines, s.high_impact_lines, s.threshold_lines, s.net_variance_qty, s.net_variance_value,
           s.abs_variance_value, s.adjustment_lines, s.net_adjustment_qty, s.net_adjustment_value,
           cnt.is_counter,
           (h.count_mode = 'Blind' AND h.count_status = ANY($2::text[]) AND (NOT $3::boolean OR cnt.is_counter)) AS qty_hidden
    FROM cycle_count_hdr h
    JOIN warehouses w ON w.warehouse_id = h.warehouse_id
    LEFT JOIN user_master ru ON ru.id = h.reconciled_by
    LEFT JOIN user_master au ON au.id = h.approved_by
    CROSS JOIN LATERAL (
      SELECT (EXISTS (SELECT 1 FROM cycle_count_task_assignments ct
                      WHERE ct.cycle_count_id = h.cycle_count_id AND ct.assigned_user_id = $1 AND ct.assignment_status <> 'Cancelled')
              OR EXISTS (SELECT 1 FROM cycle_count_dtl cd WHERE cd.cycle_count_id = h.cycle_count_id AND cd.counted_by = $1)) AS is_counter
    ) cnt
    LEFT JOIN LATERAL (
      SELECT x.action, x.action_by_name, x.action_at, x.remarks FROM cycle_count_history x
      WHERE x.cycle_count_id = h.cycle_count_id AND x.action = ANY($4::text[])
      ORDER BY x.action_at DESC, x.history_id DESC
      LIMIT 1
    ) ld ON true
    LEFT JOIN LATERAL (
      SELECT x.action_by_name FROM cycle_count_history x
      WHERE x.cycle_count_id = h.cycle_count_id AND x.action = $5
      ORDER BY x.action_at DESC, x.history_id DESC
      LIMIT 1
    ) sb ON true
    LEFT JOIN LATERAL (
      SELECT CASE WHEN COUNT(DISTINCT s.scope_type) > 1 THEN 'MIXED' ELSE MIN(s.scope_type) END AS scope_kind,
             COUNT(*)::int AS scope_count, MIN(sl.label) AS scope_from, MAX(sl.label) AS scope_to
      FROM cycle_count_scope s
      LEFT JOIN warehouse_zones z ON z.zone_id = s.zone_id
      LEFT JOIN warehouse_racks r ON r.rack_id = s.rack_id
      LEFT JOIN warehouse_bins b ON b.bin_id = s.bin_id
      LEFT JOIN items i ON i.id = s.item_id
      CROSS JOIN LATERAL (SELECT COALESCE(b.bin_code, r.rack_name, z.zone_name, i.item_code, s.category) AS label) sl
      WHERE s.cycle_count_id = h.cycle_count_id
    ) sc ON true
    CROSS JOIN LATERAL (
      SELECT COUNT(*)::int AS line_count,
             COUNT(DISTINCT d.item_id)::int AS sku_count,
             COUNT(*) FILTER (WHERE d.counted_qty IS NOT NULL)::int AS counted_lines,
             COUNT(*) FILTER (WHERE d.variance_qty <> 0)::int AS variance_lines,
             COUNT(*) FILTER (WHERE d.counted_qty IS NOT NULL AND d.reconciliation_action IS NULL)::int AS pending_recon_lines,
             COUNT(*) FILTER (WHERE d.recount_required AND h.recount_enabled)::int AS recount_required_lines,
             COUNT(*) FILTER (WHERE (d.recount_round > 0 AND t.assignment_status IN (${OPEN_TASK_SQL}))
                                 OR (h.count_status = $6 AND ${RECOUNT_DUE_SQL}))::int AS recount_pending_lines,
             COUNT(*) FILTER (WHERE d.variance_qty <> 0 AND h.high_value_threshold > 0
                                AND ABS(d.variance_value) >= h.high_value_threshold)::int AS high_impact_lines,
             COUNT(*) FILTER (WHERE d.variance_percent IS NOT NULL AND ABS(d.variance_percent) > h.tolerance_percent)::int AS threshold_lines,
             COALESCE(SUM(d.variance_qty), 0)::float8 AS net_variance_qty,
             COALESCE(SUM(d.variance_value), 0)::float8 AS net_variance_value,
             COALESCE(SUM(ABS(d.variance_value)), 0)::float8 AS abs_variance_value,
             COUNT(*) FILTER (WHERE a.adjusts)::int AS adjustment_lines,
             COALESCE(SUM(d.final_qty - d.system_qty) FILTER (WHERE a.adjusts), 0)::float8 AS net_adjustment_qty,
             COALESCE(SUM(ROUND((d.final_qty - d.system_qty) * d.unit_cost, 2)) FILTER (WHERE a.adjusts), 0)::float8 AS net_adjustment_value
      FROM cycle_count_dtl d
      LEFT JOIN cycle_count_task_assignments t ON t.assignment_id = d.assignment_id
      CROSS JOIN LATERAL (
        SELECT (d.reconciliation_action IN ('Accept', 'Adjust') AND d.final_qty IS NOT NULL AND d.final_qty <> d.system_qty) AS adjusts
      ) a
      WHERE d.cycle_count_id = h.cycle_count_id
    ) s
    WHERE h.count_status = ANY($7::text[])
       OR (h.approval_status = ANY($8::text[]) AND h.count_status = ANY($9::text[]))
  )`;

const approvalValues = (req) => [
  req.user.id,
  COUNTING_STATUSES,
  Boolean(req.permissions.manage || req.permissions.reconcile || req.permissions.approve),
  Object.values(APPROVAL_HISTORY_ACTIONS),
  SUBMITTED_HISTORY_ACTION,
  PLAN_STATUS.IN_PROGRESS,
  APPROVAL_LIST_PLAN_STATUSES,
  APPROVAL_DECIDED_STATUSES,
  APPROVAL_DECIDED_PLAN_STATUSES,
];

const RISK_CONDITIONS = Object.freeze({
  "High Impact": "NOT a.qty_hidden AND a.high_impact_lines > 0",
  "Threshold Exceeded": "NOT a.qty_hidden AND a.threshold_lines > 0",
  "Recount Pending": "NOT a.qty_hidden AND a.recount_pending_lines > 0",
});

const buildApprovalFilter = (filters, values) => {
  const conditions = [];
  const add = (sql, value) => {
    values.push(value);
    conditions.push(sql.replace(/\?/g, `$${values.length}`));
  };
  if (filters.warehouseId) add("a.warehouse_id = ?", filters.warehouseId);
  if (filters.approvalStatus) add("a.approval_status = ?", filters.approvalStatus);
  if (filters.search) {
    add(
      `(a.count_number ILIKE ? OR a.warehouse_code ILIKE ? OR a.warehouse_name ILIKE ?
        OR a.scope_from ILIKE ? OR a.scope_to ILIKE ? OR a.approval_remarks ILIKE ?)`,
      likePattern(filters.search)
    );
  }
  if (filters.risk) conditions.push(RISK_CONDITIONS[filters.risk]);
  return conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
};

const APPROVAL_HIDDEN_KEYS = [
  "variance_lines",
  "recount_pending_lines",
  "high_impact_lines",
  "threshold_lines",
  "net_variance_qty",
  "net_variance_value",
  "abs_variance_value",
  "adjustment_lines",
  "net_adjustment_qty",
  "net_adjustment_value",
];

const mapApprovalPlan = ({ total_count, scope_from, scope_to, qty_hidden, ...plan }, permissions) => {
  const block = approvalBlock({
    planStatus: plan.count_status,
    canApprove: Boolean(permissions.approve),
    isCounter: plan.is_counter,
  });
  const shown = qty_hidden ? { ...plan, ...Object.fromEntries(APPROVAL_HIDDEN_KEYS.map((key) => [key, null])) } : plan;
  return {
    ...shown,
    plan_type: COUNT_TYPE_LABELS[plan.count_type] || plan.count_type,
    scope_summary: scopeSummary(scope_from, scope_to),
    show_system_qty: !qty_hidden,
    can_decide: !block,
    decision_block: block,
    decision_reason: block ? APPROVAL_BLOCK_MESSAGES[block] : null,
  };
};

exports.getApprovalPlans = async (req, res) => {
  try {
    const filters = parseApprovalFilters(req.query);
    const { page, limit, offset } = parsePaging(req.query, 10, 100);
    const values = approvalValues(req);
    const where = buildApprovalFilter(filters, values);

    const [list, stats] = await Promise.all([
      pool.query(
        `${APPROVAL_PLANS_SQL}
         SELECT a.*, COUNT(*) OVER ()::int AS total_count
         FROM ap a
         ${where}
         ORDER BY (a.count_status = $${values.length + 1}) DESC, a.submitted_at DESC NULLS LAST, a.count_number DESC
         LIMIT $${values.length + 2} OFFSET $${values.length + 3}`,
        [...values, PLAN_STATUS.PENDING_APPROVAL, limit, offset]
      ),
      pool.query(
        `${APPROVAL_PLANS_SQL},
         f AS (SELECT a.* FROM ap a ${where})
         SELECT COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE count_status = $${values.length + 1} AND $${values.length + 2}::boolean AND NOT is_counter)::int AS eligible_now,
                COUNT(*) FILTER (WHERE NOT qty_hidden AND high_impact_lines > 0)::int AS high_impact,
                (SELECT json_object_agg(g.approval_status, g.n)
                 FROM (SELECT approval_status, COUNT(*) AS n FROM f GROUP BY 1) g) AS by_status
         FROM f`,
        [...values, PLAN_STATUS.PENDING_APPROVAL, Boolean(req.permissions.approve)]
      ),
    ]);

    const total = list.rows.length ? list.rows[0].total_count : 0;
    return res.json({
      success: true,
      data: list.rows.map((row) => mapApprovalPlan(row, req.permissions)),
      summary: summarizeApprovals(stats.rows[0]),
      pagination: pagination(page, limit, total),
    });
  } catch (error) {
    return sendError(res, error, "Failed to load the approval list.");
  }
};

exports.getApprovalOptions = async (req, res) => {
  try {
    const values = approvalValues(req);
    const { rows } = await pool.query(
      `${APPROVAL_PLANS_SQL}
       SELECT DISTINCT a.warehouse_id, a.warehouse_code, a.warehouse_name
       FROM ap a
       ORDER BY a.warehouse_name`,
      values
    );
    return res.json({
      success: true,
      data: {
        warehouses: rows,
        approval_statuses: APPROVAL_LIST_STATUSES,
        risks: APPROVAL_RISKS,
        decisions: APPROVAL_DECISIONS.map((decision) => ({ decision, remarks_required: decision !== "Approve" })),
        approver_roles: rolesWith(req.permissionMap, "approve"),
        can_approve: Boolean(req.permissions.approve),
      },
    });
  } catch (error) {
    return sendError(res, error, "Failed to load the approval filters.");
  }
};

exports.getApprovalPlan = async (req, res) => {
  try {
    const planId = requireUuidParam(req.params.id, "plan");
    const values = approvalValues(req);
    values.push(planId);
    const { rows } = await pool.query(
      `${APPROVAL_PLANS_SQL}
       SELECT a.* FROM ap a WHERE a.cycle_count_id = $${values.length}`,
      values
    );
    if (!rows.length) {
      throw new AppError(404, "No approval record for this plan.");
    }
    const [variance, history] = await Promise.all([
      varianceLinesForPlan(req, planId, MAX_DETAIL_LINES),
      pool.query(
        `SELECT history_id, action, previous_status, new_status, remarks, action_by_name, action_at
         FROM cycle_count_history
         WHERE cycle_count_id = $1 AND action = ANY($2::text[])
         ORDER BY action_at DESC, history_id DESC`,
        [planId, APPROVAL_TIMELINE_ACTIONS]
      ),
    ]);
    return res.json({
      success: true,
      data: {
        plan: mapApprovalPlan(rows[0], req.permissions),
        lines: variance.lines,
        lines_total: variance.total,
        history: history.rows,
      },
    });
  } catch (error) {
    return sendError(res, error, "Failed to load the plan for approval.");
  }
};
