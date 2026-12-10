const {
  PLAN_STATUS,
  LINE_STATUS,
  APPROVAL_STATUS,
  RECONCILIATION_ACTIONS,
  APPROVAL_DECISIONS,
  ROLES,
  AppError,
  assertTransition,
  isReasonRequired,
  resolveFinalQty,
  approvalDocumentType,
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
  lockPlan,
  getPlan,
  insertHistory,
  isPlanCounter,
} = require("../utils/cycleCountDb");

const MAX_BATCH_LINES = 500;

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
        `SELECT cycle_count_dtl_id, system_qty, counted_qty, count_status
         FROM cycle_count_dtl
         WHERE cycle_count_dtl_id = ANY($1::uuid[]) AND cycle_count_id = $2
         FOR UPDATE`,
        [decisions.map((row) => row.lineId), plan.cycle_count_id]
      );
      if (lines.length !== decisions.length) {
        throw new AppError(400, "Some lines are not part of this plan.");
      }
      const byId = new Map(lines.map((line) => [line.cycle_count_dtl_id, line]));

      const updates = decisions.map((decision) => {
        const line = byId.get(decision.lineId);
        if (![LINE_STATUS.COUNTED, LINE_STATUS.RECOUNTED].includes(line.count_status)) {
          throw new AppError(409, `Line ${decision.index}: only counted lines can be reconciled.`);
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
            WHERE cycle_count_id = $1 AND assignment_status IN ('Assigned', 'In Progress')) AS open_tasks,
           COUNT(*) FILTER (WHERE d.count_status IN ('Pending', 'Recount'))::int AS uncounted,
           COUNT(*) FILTER (WHERE d.variance_percent IS NOT NULL AND ABS(d.variance_percent) > h.tolerance_percent
                            AND d.count_status IN ('Counted', 'Recounted')
                            AND h.recount_enabled AND d.recount_round < h.max_recount_rounds)::int AS recount_due,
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
        action: "SUBMITTED_FOR_APPROVAL",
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

      const { rows: config } = await client.query(
        `SELECT approver_role FROM approval_workflow_config
         WHERE document_type = $1 AND level = 1 AND is_active
         ORDER BY created_at
         LIMIT 1`,
        [approvalDocumentType(current.count_type)]
      );
      const approverRole = config.length ? config[0].approver_role : null;
      if (req.user.role !== ROLES.ADMIN && req.user.role !== approverRole) {
        throw new AppError(403, `Only ${approverRole || "an administrator"} can decide on this plan.`);
      }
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
        action: decision === "Approve" ? "APPROVED" : decision === "Hold" ? "ON_HOLD" : "REJECTED",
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

// ======================================================
// STOCK ADJUSTMENT POSTING
// ======================================================

exports.getAdjustments = async (req, res) => {
  try {
    const plan = await getPlan(pool, req.params.id);

    if (plan.posted_at) {
      const { rows } = await pool.query(
        `SELECT t.inventory_transaction_id, b.bin_code, i.item_code, i.item_name, t.batch_number, t.uom,
                t.adjustment_direction, t.transaction_qty::float8 AS adjustment_qty,
                t.before_qty::float8 AS before_qty, t.after_qty::float8 AS after_qty,
                t.transaction_date, u.name AS posted_by_name
         FROM inventory_transactions t
         LEFT JOIN warehouse_bins b ON b.bin_id = t.bin_id
         JOIN items i ON i.id = t.item_id
         LEFT JOIN user_master u ON u.id = t.performed_by
         WHERE t.reference_id = $1 AND t.transaction_type = 'COUNT_ADJUSTMENT'
         ORDER BY b.bin_code, i.item_name`,
        [plan.cycle_count_id]
      );
      return res.json({ success: true, data: { mode: "posted", lines: rows } });
    }

    if (![PLAN_STATUS.RECONCILED, PLAN_STATUS.PENDING_APPROVAL, PLAN_STATUS.APPROVED].includes(plan.count_status)) {
      return res.json({ success: true, data: { mode: "none", lines: [] } });
    }

    const { rows } = await pool.query(
      `SELECT d.cycle_count_dtl_id, b.bin_code, i.item_code, i.item_name, d.batch_number, d.uom,
              d.reconciliation_action, d.variance_reason, d.system_qty::float8 AS system_qty,
              d.final_qty::float8 AS final_qty, (d.final_qty - d.system_qty)::float8 AS delta,
              CASE WHEN d.final_qty > d.system_qty THEN 'IN' ELSE 'OUT' END AS adjustment_direction,
              ABS(d.final_qty - d.system_qty)::float8 AS adjustment_qty,
              ROUND((d.final_qty - d.system_qty) * d.unit_cost, 2)::float8 AS adjustment_value,
              st.qty::float8 AS current_qty,
              (COALESCE(st.qty, 0) <> d.system_qty) AS stock_changed
       FROM cycle_count_dtl d
       JOIN warehouse_bins b ON b.bin_id = d.bin_id
       JOIN items i ON i.id = d.item_id
       LEFT JOIN inventory_bin_stock st
         ON st.warehouse_id = d.warehouse_id AND st.bin_id = d.bin_id AND st.item_id = d.item_id
        AND st.batch IS NOT DISTINCT FROM d.batch_number
       WHERE d.cycle_count_id = $1
         AND d.reconciliation_action IN ('Accept', 'Adjust')
         AND d.final_qty IS NOT NULL AND d.final_qty <> d.system_qty
       ORDER BY b.bin_code, i.item_name`,
      [plan.cycle_count_id]
    );
    return res.json({ success: true, data: { mode: "preview", lines: rows } });
  } catch (error) {
    return sendError(res, error, "Failed to load the stock adjustments.");
  }
};

exports.postAdjustments = async (req, res) => {
  try {
    const result = await withTransaction(async (client) => {
      const plan = await lockPlan(client, req.params.id);
      const nextStatus = assertTransition("post", plan.count_status);
      if (!plan.adjustment_allowed || plan.approval_status !== APPROVAL_STATUS.APPROVED) {
        throw new AppError(409, "Adjustments can be posted only after approval.");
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
               AND d.reconciliation_action IN ('Accept', 'Adjust')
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
           RETURNING tx.transaction_qty::float8 AS qty, tx.adjustment_direction AS direction`,
          [plan.cycle_count_id, plan.count_number, req.user.id, `Count adjustment ${plan.count_number}`]
        );
      } catch (error) {
        if (error.code === "23514" && error.constraint === "chk_inventory_bin_stock_qty") {
          throw new AppError(409, "Current stock in one or more bins is lower than the approved decrease. Recount those bins before posting.");
        }
        throw error;
      }

      const summary = posted.rows.reduce(
        (acc, row) => ({
          adjustments: acc.adjustments + 1,
          qty_in: acc.qty_in + (row.direction === "IN" ? row.qty : 0),
          qty_out: acc.qty_out + (row.direction === "OUT" ? row.qty : 0),
        }),
        { adjustments: 0, qty_in: 0, qty_out: 0 }
      );

      const { rows } = await client.query(
        `UPDATE cycle_count_hdr SET
           count_status = $2, posted_at = CURRENT_TIMESTAMP, posted_by = $3, updated_at = CURRENT_TIMESTAMP
         WHERE cycle_count_id = $1
         RETURNING *`,
        [plan.cycle_count_id, nextStatus, req.user.id]
      );
      await insertHistory(client, {
        plan: rows[0],
        action: "POSTED",
        previousStatus: plan.count_status,
        newStatus: nextStatus,
        details: summary,
        user: req.user,
      });
      return { plan: rows[0], summary };
    });

    return res.json({
      success: true,
      message: `${result.summary.adjustments} stock adjustment(s) posted for ${result.plan.count_number}.`,
      data: result.summary,
    });
  } catch (error) {
    return sendError(res, error, "Failed to post the stock adjustments.");
  }
};
