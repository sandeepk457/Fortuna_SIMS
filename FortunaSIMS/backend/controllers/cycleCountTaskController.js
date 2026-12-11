const {
  PLAN_STATUS,
  LINE_STATUS,
  ASSIGNMENT_STATUS,
  OPEN_TASK_STATUSES,
  TASK_CLOSED_STATUS,
  TASK_CLOSED_PLAN_STATUSES,
  TASK_DISPLAY_STATUSES,
  TASK_NUMBER_PREFIX,
  COUNT_TYPE_LABELS,
  ASSIGNMENT_TYPES,
  COUNT_METHODS,
  AppError,
  rolesWith,
  assertTransition,
  isAllowedAction,
  canSeeSystemQty,
  taskDisplayStatus,
  taskProgress,
  taskActions,
  scopeSummary,
  summarizeTasks,
  parseOptionalText,
  parseTaskFilters,
  computeVariance,
  isRecountRequired,
  RECOUNT_QUEUE_STATUSES,
  RECOUNT_SEVERITIES,
  RECOUNT_HIGH_FACTOR,
  RECOUNT_CLOSED_PLAN_STATUSES,
  recountQueueStatus,
  recountSeverity,
  parseRecountQueueFilters,
  summarizeRecountQueue,
  defaultAssignmentType,
  includeEmptyBinsDefault,
  assertDueDate,
  splitTargets,
  isUuid,
  isBlank,
  isValidDate,
  parseQty,
  cleanText,
  parseBoolean,
  parsePaging,
  pagination,
  uniqueUuids,
} = require("../utils/cycleCountRules");
const {
  pool,
  sendError,
  withTransaction,
  requireUuidParam,
  lockPlan,
  getPlan,
  insertHistory,
  getScopeTypes,
  isPlanCounter,
  BIN_LOCATION_JOINS,
  LOCATION_SCOPE_FILTER,
  ITEM_SCOPE_FILTER,
  OPEN_TASK_SQL,
  nextDocumentNumber,
  likePattern,
} = require("../utils/cycleCountDb");

const MAX_BATCH_LINES = 500;
const MAX_TARGETS = 2000;
const MAX_SPLIT_COUNTERS = 50;

// ======================================================
// HELPERS
// ======================================================

const getActiveCounter = async (db, userId, counterRoles) => {
  const id = Number(userId);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError(400, "Choose a counter.");
  }
  const { rows } = await db.query(
    `SELECT id, name, role FROM user_master
     WHERE id = $1 AND role = ANY($2) AND COALESCE(status, 'Active') = 'Active'`,
    [id, counterRoles]
  );
  if (!rows.length) {
    throw new AppError(400, `Choose an active counter (${counterRoles.join(", ")}).`);
  }
  return rows[0];
};

const parseDueDate = (value) => {
  if (isBlank(value)) return null;
  if (!isValidDate(value)) {
    throw new AppError(400, "Due date is not valid.");
  }
  return value;
};

const assertDueDateForPlan = async (client, plan, dueDate) => {
  if (!dueDate) return;
  const { rows } = await client.query(
    "SELECT CURRENT_DATE::text AS today, plan_date::text AS plan_date FROM cycle_count_hdr WHERE cycle_count_id = $1",
    [plan.cycle_count_id]
  );
  assertDueDate(dueDate, { today: rows[0].today, planDate: rows[0].plan_date });
};

const lockTask = async (client, assignmentId) => {
  requireUuidParam(assignmentId, "task");
  const { rows } = await client.query(
    "SELECT cycle_count_id FROM cycle_count_task_assignments WHERE assignment_id = $1",
    [assignmentId]
  );
  if (!rows.length) {
    throw new AppError(404, "Count task not found.");
  }
  const plan = await lockPlan(client, rows[0].cycle_count_id);
  const { rows: tasks } = await client.query(
    "SELECT * FROM cycle_count_task_assignments WHERE assignment_id = $1 FOR UPDATE",
    [assignmentId]
  );
  return { plan, task: tasks[0] };
};

const lockOwnedOpenTask = async (client, assignmentId, user) => {
  const { plan, task } = await lockTask(client, assignmentId);
  if (task.assigned_user_id !== user.id) {
    throw new AppError(403, "This count task is assigned to another user.");
  }
  if (!OPEN_TASK_STATUSES.includes(task.assignment_status)) {
    throw new AppError(409, `This task is already ${task.assignment_status.toLowerCase()}.`);
  }
  assertTransition("count", plan.count_status);
  return { plan, task };
};

const startCounting = async (client, plan, task) => {
  if (task.assignment_status !== ASSIGNMENT_STATUS.IN_PROGRESS) {
    await client.query(
      `UPDATE cycle_count_task_assignments
       SET assignment_status = 'In Progress', started_at = COALESCE(started_at, CURRENT_TIMESTAMP), updated_at = CURRENT_TIMESTAMP
       WHERE assignment_id = $1`,
      [task.assignment_id]
    );
  }
  if (plan.count_status === PLAN_STATUS.RELEASED) {
    await client.query(
      `UPDATE cycle_count_hdr
       SET count_status = 'In Progress', started_at = COALESCE(started_at, CURRENT_TIMESTAMP), updated_at = CURRENT_TIMESTAMP
       WHERE cycle_count_id = $1`,
      [plan.cycle_count_id]
    );
    return PLAN_STATUS.IN_PROGRESS;
  }
  return plan.count_status;
};

const ensureTaskNumber = async (client, task) => {
  if (task.task_number) return task.task_number;
  const taskNumber = await nextDocumentNumber(client, TASK_NUMBER_PREFIX);
  await client.query(
    "UPDATE cycle_count_task_assignments SET task_number = $2 WHERE assignment_id = $1",
    [task.assignment_id, taskNumber]
  );
  return taskNumber;
};

const saveCounterRemarks = async (client, task, counterRemarks) => {
  if (counterRemarks === undefined) return;
  await client.query(
    "UPDATE cycle_count_task_assignments SET counter_remarks = $2, updated_at = CURRENT_TIMESTAMP WHERE assignment_id = $1",
    [task.assignment_id, counterRemarks]
  );
};

const lineResult = (plan, line, countedQty) => {
  const variance = computeVariance({
    systemQty: line.system_qty,
    countedQty,
    unitCost: line.unit_cost,
  });
  return { ...variance, recountRequired: isRecountRequired(variance, plan) };
};

// ======================================================
// ASSIGNMENTS (MANAGER)
// ======================================================

exports.getAssignments = async (req, res) => {
  try {
    const planId = requireUuidParam(req.params.id, "plan");
    const { rows } = await pool.query(
      `SELECT t.assignment_id, t.task_number, t.assigned_user_id, u.name AS assigned_to_name, u.employee_id, u.role, u.phone,
              t.assignment_type, t.recount_round, t.assignment_status, t.due_date::text AS due_date,
              t.target_count_qty, t.assigned_at, t.started_at, t.completed_at, t.remarks, t.allow_reassign,
              ab.name AS assigned_by_name, h.count_status AS plan_status,
              COALESCE(tg.targets, 0) AS targets, COALESCE(tg.labels, '{}') AS target_labels,
              COALESCE(ln.total, 0) AS lines_total, COALESCE(ln.counted, 0) AS lines_counted
       FROM cycle_count_task_assignments t
       JOIN cycle_count_hdr h ON h.cycle_count_id = t.cycle_count_id
       JOIN user_master u ON u.id = t.assigned_user_id
       LEFT JOIN user_master ab ON ab.id = t.assigned_by
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS targets,
                (array_agg(COALESCE(b.bin_code, i.item_code) ORDER BY COALESCE(b.bin_code, i.item_code)))[1:8] AS labels
         FROM cycle_count_assignment_targets x
         LEFT JOIN warehouse_bins b ON b.bin_id = x.bin_id
         LEFT JOIN items i ON i.id = x.item_id
         WHERE x.assignment_id = t.assignment_id
       ) tg ON true
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE d.count_status IN ('Counted', 'Recounted'))::int AS counted
         FROM cycle_count_dtl d
         WHERE d.assignment_id = t.assignment_id
       ) ln ON true
       WHERE t.cycle_count_id = $1
       ORDER BY t.recount_round, (t.assignment_status = 'Cancelled'), u.name`,
      [planId]
    );
    const manage = Boolean(req.permissions.manage);
    return res.json({
      success: true,
      data: rows.map(({ plan_status, ...row }) => {
        const canCancel = manage && isAllowedAction("assign", plan_status) &&
          row.assignment_status !== ASSIGNMENT_STATUS.CANCELLED && !row.started_at && row.lines_counted === 0;
        return {
          ...row,
          phone: manage ? row.phone : null,
          can_cancel: canCancel,
          can_reassign: canCancel && row.allow_reassign && row.assignment_status === ASSIGNMENT_STATUS.ASSIGNED,
        };
      }),
    });
  } catch (error) {
    return sendError(res, error, "Failed to load assignments.");
  }
};

exports.getAssignableBins = async (req, res) => {
  try {
    const plan = await getPlan(pool, req.params.id);
    const { page, limit, offset } = parsePaging(req.query, 50, 200);
    const values = [plan.cycle_count_id];
    const conditions = ["h.cycle_count_id = $1", LOCATION_SCOPE_FILTER];

    if (isUuid(req.query.zone_id)) {
      values.push(req.query.zone_id);
      conditions.push(`z.zone_id = $${values.length}`);
    }
    if (isUuid(req.query.rack_id)) {
      values.push(req.query.rack_id);
      conditions.push(`r.rack_id = $${values.length}`);
    }
    if (!isBlank(req.query.search)) {
      values.push(likePattern(req.query.search));
      conditions.push(`b.bin_code ILIKE $${values.length}`);
    }
    if (req.query.only_unassigned === "true") {
      conditions.push("x.target_id IS NULL");
    }
    if (req.query.with_lines === "true") {
      conditions.push("COALESCE(lc.lines, 0) > 0");
    }

    values.push(limit, offset);
    const { rows } = await pool.query(
      `SELECT b.bin_id, b.bin_code, b.status::text AS bin_status, z.zone_id, z.zone_name, r.rack_id, r.rack_name,
              COALESCE(lc.lines, 0) AS line_count, x.assignment_id, u.name AS assigned_to_name,
              COUNT(*) OVER ()::int AS total_count
       FROM cycle_count_hdr h
       JOIN warehouse_zones z ON z.warehouse_id = h.warehouse_id
       JOIN warehouse_aisles a ON a.zone_id = z.zone_id
       JOIN warehouse_racks r ON r.aisle_id = a.aisle_id
       JOIN warehouse_bins b ON b.rack_id = r.rack_id
       LEFT JOIN cycle_count_assignment_targets x ON x.cycle_count_id = h.cycle_count_id AND x.bin_id = b.bin_id
       LEFT JOIN cycle_count_task_assignments ta ON ta.assignment_id = x.assignment_id
       LEFT JOIN user_master u ON u.id = ta.assigned_user_id
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS lines FROM cycle_count_dtl d
         WHERE d.cycle_count_id = h.cycle_count_id AND d.bin_id = b.bin_id
       ) lc ON true
       WHERE ${conditions.join(" AND ")}
       ORDER BY (COALESCE(lc.lines, 0) > 0) DESC, b.bin_code
       LIMIT $${values.length - 1} OFFSET $${values.length}`,
      values
    );

    const total = rows.length ? rows[0].total_count : 0;
    return res.json({
      success: true,
      data: rows.map(({ total_count, ...row }) => row),
      pagination: pagination(page, limit, total),
    });
  } catch (error) {
    return sendError(res, error, "Failed to load bins for assignment.");
  }
};

exports.getAssignableItems = async (req, res) => {
  try {
    const plan = await getPlan(pool, req.params.id);
    const { page, limit, offset } = parsePaging(req.query, 50, 200);
    const values = [plan.cycle_count_id];
    const conditions = [
      `(EXISTS (SELECT 1 FROM cycle_count_dtl d WHERE d.cycle_count_id = $1 AND d.item_id = i.id)
        OR EXISTS (SELECT 1 FROM cycle_count_scope s WHERE s.cycle_count_id = $1 AND s.scope_type = 'ITEM' AND s.item_id = i.id))`,
    ];

    if (!isBlank(req.query.search)) {
      values.push(likePattern(req.query.search));
      conditions.push(`(i.item_code ILIKE $${values.length} OR i.item_name ILIKE $${values.length})`);
    }
    if (req.query.only_unassigned === "true") {
      conditions.push("x.target_id IS NULL");
    }

    values.push(limit, offset);
    const { rows } = await pool.query(
      `SELECT i.id AS item_id, i.item_code, i.item_name, i.category, i.uom,
              (SELECT COUNT(*)::int FROM cycle_count_dtl d WHERE d.cycle_count_id = $1 AND d.item_id = i.id) AS line_count,
              x.assignment_id, u.name AS assigned_to_name,
              COUNT(*) OVER ()::int AS total_count
       FROM items i
       LEFT JOIN cycle_count_assignment_targets x ON x.cycle_count_id = $1 AND x.item_id = i.id
       LEFT JOIN cycle_count_task_assignments ta ON ta.assignment_id = x.assignment_id
       LEFT JOIN user_master u ON u.id = ta.assigned_user_id
       WHERE ${conditions.join(" AND ")}
       ORDER BY i.item_name
       LIMIT $${values.length - 1} OFFSET $${values.length}`,
      values
    );

    const total = rows.length ? rows[0].total_count : 0;
    return res.json({
      success: true,
      data: rows.map(({ total_count, ...row }) => row),
      pagination: pagination(page, limit, total),
    });
  } catch (error) {
    return sendError(res, error, "Failed to load items for assignment.");
  }
};

const describeTaken = (rows, label) =>
  rows
    .slice(0, 5)
    .map((row) => row[label])
    .join(", ") + (rows.length > 5 ? ` and ${rows.length - 5} more` : "");

const findUnassignedBins = async (client, plan, body) => {
  const includeEmpty = isBlank(body.include_empty_bins)
    ? includeEmptyBinsDefault({ countType: plan.count_type, scopeTypes: await getScopeTypes(client, plan.cycle_count_id) })
    : parseBoolean(body.include_empty_bins, false);
  const values = [plan.cycle_count_id];
  const conditions = ["h.cycle_count_id = $1", "x.target_id IS NULL", LOCATION_SCOPE_FILTER];
  if (isUuid(body.zone_id)) {
    values.push(body.zone_id);
    conditions.push(`z.zone_id = $${values.length}`);
  }
  if (isUuid(body.rack_id)) {
    values.push(body.rack_id);
    conditions.push(`r.rack_id = $${values.length}`);
  }
  if (!includeEmpty) {
    conditions.push("EXISTS (SELECT 1 FROM cycle_count_dtl d WHERE d.cycle_count_id = h.cycle_count_id AND d.bin_id = b.bin_id)");
  }

  const { rows } = await client.query(
    `SELECT b.bin_id, COUNT(*) OVER ()::int AS total_count
     FROM cycle_count_hdr h
     JOIN warehouse_zones z ON z.warehouse_id = h.warehouse_id
     JOIN warehouse_aisles a ON a.zone_id = z.zone_id
     JOIN warehouse_racks r ON r.aisle_id = a.aisle_id
     JOIN warehouse_bins b ON b.rack_id = r.rack_id
     LEFT JOIN cycle_count_assignment_targets x ON x.cycle_count_id = h.cycle_count_id AND x.bin_id = b.bin_id
     WHERE ${conditions.join(" AND ")}
     ORDER BY b.bin_code
     LIMIT ${MAX_TARGETS}`,
    values
  );
  return { ids: rows.map((row) => row.bin_id), total: rows.length ? rows[0].total_count : 0 };
};

const ITEM_ELIGIBLE = `(EXISTS (SELECT 1 FROM cycle_count_dtl d WHERE d.cycle_count_id = $1 AND d.item_id = i.id)
    OR EXISTS (SELECT 1 FROM cycle_count_scope s WHERE s.cycle_count_id = $1 AND s.scope_type = 'ITEM' AND s.item_id = i.id))`;

const findUnassignedItems = async (client, plan) => {
  const { rows } = await client.query(
    `SELECT i.id, COUNT(*) OVER ()::int AS total_count
     FROM items i
     LEFT JOIN cycle_count_assignment_targets x ON x.cycle_count_id = $1 AND x.item_id = i.id
     WHERE x.target_id IS NULL AND ${ITEM_ELIGIBLE}
     ORDER BY i.item_name, i.id
     LIMIT ${MAX_TARGETS}`,
    [plan.cycle_count_id]
  );
  return { ids: rows.map((row) => row.id), total: rows.length ? rows[0].total_count : 0 };
};

const resolveBinTargets = async (client, plan, body) => {
  const binIds = uniqueUuids(body.bin_ids, MAX_TARGETS);

  if (binIds.length) {
    const { rows } = await client.query(
      `SELECT b.bin_id, b.bin_code, x.target_id IS NOT NULL AS taken, (${LOCATION_SCOPE_FILTER}) AS in_scope
       FROM cycle_count_hdr h
       JOIN warehouse_bins b ON b.bin_id = ANY($2::uuid[])
       ${BIN_LOCATION_JOINS}
       LEFT JOIN cycle_count_assignment_targets x ON x.cycle_count_id = h.cycle_count_id AND x.bin_id = b.bin_id
       WHERE h.cycle_count_id = $1`,
      [plan.cycle_count_id, binIds]
    );
    const outOfScope = rows.filter((row) => !row.in_scope);
    if (rows.length !== binIds.length || outOfScope.length) {
      throw new AppError(400, `Bins outside this plan's scope: ${describeTaken(outOfScope, "bin_code") || "unknown bin"}.`);
    }
    const taken = rows.filter((row) => row.taken);
    if (taken.length) {
      throw new AppError(409, `Already assigned to another counter: ${describeTaken(taken, "bin_code")}.`);
    }
    return binIds;
  }

  const areaMode = isUuid(body.zone_id) || isUuid(body.rack_id) || body.all_unassigned === true;
  if (!areaMode) {
    return [];
  }

  const { ids, total } = await findUnassignedBins(client, plan, body);
  if (total > MAX_TARGETS) {
    throw new AppError(400, `More than ${MAX_TARGETS} bins match. Pick a zone or rack to split the work.`);
  }
  return ids;
};

const resolveItemTargets = async (client, plan, body) => {
  const itemIds = uniqueUuids(body.item_ids, MAX_TARGETS);

  if (itemIds.length) {
    const { rows } = await client.query(
      `SELECT i.id, i.item_code, x.target_id IS NOT NULL AS taken, ${ITEM_ELIGIBLE} AS eligible
       FROM items i
       LEFT JOIN cycle_count_assignment_targets x ON x.cycle_count_id = $1 AND x.item_id = i.id
       WHERE i.id = ANY($2::uuid[])`,
      [plan.cycle_count_id, itemIds]
    );
    const outOfScope = rows.filter((row) => !row.eligible);
    if (rows.length !== itemIds.length || outOfScope.length) {
      throw new AppError(400, `Items not in this plan: ${describeTaken(outOfScope, "item_code") || "unknown item"}.`);
    }
    const taken = rows.filter((row) => row.taken);
    if (taken.length) {
      throw new AppError(409, `Already assigned to another counter: ${describeTaken(taken, "item_code")}.`);
    }
    return itemIds;
  }

  if (body.all_unassigned !== true) {
    return [];
  }

  const { ids, total } = await findUnassignedItems(client, plan);
  if (total > MAX_TARGETS) {
    throw new AppError(400, `More than ${MAX_TARGETS} items match. Select items in smaller groups.`);
  }
  return ids;
};

const parseAssignmentType = (value) => {
  if (!ASSIGNMENT_TYPES.includes(value)) {
    throw new AppError(400, "Assignment type must be BIN or ITEM.");
  }
  return value;
};

const getAssignedType = async (client, plan) => {
  const { rows } = await client.query(
    `SELECT CASE WHEN bin_id IS NOT NULL THEN 'BIN' ELSE 'ITEM' END AS type
     FROM cycle_count_assignment_targets WHERE cycle_count_id = $1 LIMIT 1`,
    [plan.cycle_count_id]
  );
  return rows.length ? rows[0].type : null;
};

const assertAssignmentType = (assignedType, type) => {
  if (assignedType && assignedType !== type) {
    throw new AppError(409, `This plan is already assigned by ${assignedType === "BIN" ? "bin" : "item"}. Use the same assignment type.`);
  }
};

const assignTargets = async (client, plan, { counter, type, targetIds, dueDate, targetQty = null, remarks, allowReassign = null, user }) => {
  const { rows: tasks } = await client.query(
    `INSERT INTO cycle_count_task_assignments
       (cycle_count_id, assigned_user_id, assignment_type, recount_round, assignment_status,
        due_date, target_count_qty, remarks, assigned_by, assigned_at, allow_reassign)
     VALUES ($1, $2, $3, 0, 'Assigned', $4, $5, $6, $7, CURRENT_TIMESTAMP, COALESCE($8::boolean, false))
     ON CONFLICT (cycle_count_id, assigned_user_id, recount_round) DO UPDATE SET
       assignment_type = EXCLUDED.assignment_type,
       assignment_status = CASE cycle_count_task_assignments.assignment_status
         WHEN 'Cancelled' THEN 'Assigned'
         WHEN 'Submitted' THEN 'In Progress'
         ELSE cycle_count_task_assignments.assignment_status
       END,
       completed_at = NULL,
       due_date = COALESCE(EXCLUDED.due_date, cycle_count_task_assignments.due_date),
       target_count_qty = COALESCE(EXCLUDED.target_count_qty, cycle_count_task_assignments.target_count_qty),
       remarks = COALESCE(EXCLUDED.remarks, cycle_count_task_assignments.remarks),
       allow_reassign = COALESCE($8::boolean, cycle_count_task_assignments.allow_reassign),
       assigned_by = EXCLUDED.assigned_by,
       updated_at = CURRENT_TIMESTAMP
     RETURNING *`,
    [plan.cycle_count_id, counter.id, type, dueDate, targetQty, remarks, user.id, allowReassign]
  );
  const task = tasks[0];
  task.task_number = await ensureTaskNumber(client, task);
  const column = type === "BIN" ? "bin_id" : "item_id";

  await client.query(
    `INSERT INTO cycle_count_assignment_targets (cycle_count_id, assignment_id, ${column})
     SELECT $1, $2, unnest($3::uuid[])`,
    [plan.cycle_count_id, task.assignment_id, targetIds]
  );
  const { rowCount: lines } = await client.query(
    `UPDATE cycle_count_dtl SET assignment_id = $2, updated_at = CURRENT_TIMESTAMP
     WHERE cycle_count_id = $1 AND assignment_id IS NULL AND recount_round = 0 AND ${column} = ANY($3::uuid[])`,
    [plan.cycle_count_id, task.assignment_id, targetIds]
  );

  await insertHistory(client, {
    plan,
    action: "ASSIGNED",
    previousStatus: plan.count_status,
    newStatus: plan.count_status,
    remarks,
    details: { assignment_id: task.assignment_id, counter: counter.name, type, targets: targetIds.length, lines },
    user,
  });
  return { task, lines };
};

exports.createAssignment = async (req, res) => {
  try {
    const body = req.body || {};
    const result = await withTransaction(async (client) => {
      const plan = await lockPlan(client, req.params.id);
      assertTransition("assign", plan.count_status);

      const type = parseAssignmentType(body.assignment_type);
      const counter = await getActiveCounter(client, body.assigned_user_id, rolesWith(req.permissionMap, "count"));
      const dueDate = parseDueDate(body.due_date);
      await assertDueDateForPlan(client, plan, dueDate);
      const targetQty = isBlank(body.target_count_qty) ? null : Number(body.target_count_qty);
      if (targetQty !== null && (!Number.isInteger(targetQty) || targetQty < 0)) {
        throw new AppError(400, "Target lines must be a whole number.");
      }
      const remarks = cleanText(body.remarks, 500);
      const allowReassign = parseBoolean(body.allow_reassign, null);
      if (allowReassign === undefined) {
        throw new AppError(400, "Allow reassign must be true or false.");
      }

      assertAssignmentType(await getAssignedType(client, plan), type);

      const targetIds = type === "BIN"
        ? await resolveBinTargets(client, plan, body)
        : await resolveItemTargets(client, plan, body);
      if (!targetIds.length) {
        throw new AppError(400, `Select at least one unassigned ${type === "BIN" ? "bin" : "item"}.`);
      }

      const { task, lines } = await assignTargets(client, plan, {
        counter,
        type,
        targetIds,
        dueDate,
        targetQty,
        remarks,
        allowReassign,
        user: req.user,
      });
      return { task, counter, targets: targetIds.length, lines };
    });

    return res.status(201).json({
      success: true,
      message: `${result.targets} ${result.task.assignment_type === "BIN" ? "bin(s)" : "item(s)"} assigned to ${result.counter.name} (${result.lines} count lines).`,
      data: { assignment_id: result.task.assignment_id, task_number: result.task.task_number, targets: result.targets, lines: result.lines },
    });
  } catch (error) {
    return sendError(res, error, "Failed to assign the counter.");
  }
};

const parseCounterIds = (value) => {
  if (!Array.isArray(value) || value.length === 0) {
    throw new AppError(400, "Choose at least one counter.");
  }
  if (value.length > MAX_SPLIT_COUNTERS) {
    throw new AppError(400, `Choose at most ${MAX_SPLIT_COUNTERS} counters.`);
  }
  const ids = value.map((id) => Number(id));
  if (ids.some((id) => !Number.isInteger(id) || id <= 0)) {
    throw new AppError(400, "One or more counters are not valid.");
  }
  if (new Set(ids).size !== ids.length) {
    throw new AppError(400, "Each counter can be chosen only once.");
  }
  return ids;
};

const getActiveCounters = async (db, userIds, counterRoles) => {
  const { rows } = await db.query(
    `SELECT id, name FROM user_master
     WHERE id = ANY($1::int[]) AND role = ANY($2) AND COALESCE(status, 'Active') = 'Active'`,
    [userIds, counterRoles]
  );
  if (rows.length !== userIds.length) {
    throw new AppError(400, `Choose active counters only (${counterRoles.join(", ")}).`);
  }
  const byId = new Map(rows.map((row) => [row.id, row]));
  return userIds.map((id) => byId.get(id));
};

exports.splitAssignments = async (req, res) => {
  try {
    const body = req.body || {};
    const requestedType = isBlank(body.assignment_type) ? null : parseAssignmentType(body.assignment_type);
    const userIds = parseCounterIds(body.assigned_user_ids);
    const dueDate = parseDueDate(body.due_date);
    const remarks = cleanText(body.remarks, 500);
    const maxPerUser = isBlank(body.max_per_user) ? 0 : Number(body.max_per_user);
    if (!Number.isInteger(maxPerUser) || maxPerUser < 0) {
      throw new AppError(400, "Max tasks per user must be a whole number (0 = no limit).");
    }
    const allowReassign = parseBoolean(body.allow_reassign, false);
    if (allowReassign === undefined) {
      throw new AppError(400, "Allow reassign must be true or false.");
    }

    const result = await withTransaction(async (client) => {
      const plan = await lockPlan(client, req.params.id);
      assertTransition("assign", plan.count_status);
      await assertDueDateForPlan(client, plan, dueDate);

      const assignedType = await getAssignedType(client, plan);
      let type = requestedType;
      if (!type) {
        type = defaultAssignmentType({
          existingType: assignedType,
          scopeTypes: await getScopeTypes(client, plan.cycle_count_id),
        });
      }
      assertAssignmentType(assignedType, type);
      const counters = await getActiveCounters(client, userIds, rolesWith(req.permissionMap, "count"));

      const found = type === "BIN"
        ? await findUnassignedBins(client, plan, {
          zone_id: body.zone_id,
          rack_id: body.rack_id,
          include_empty_bins: body.include_empty_bins,
        })
        : await findUnassignedItems(client, plan);
      const targetIds = found.ids;
      if (!targetIds.length) {
        throw new AppError(400, `No ${type === "BIN" ? "bins" : "items"} left to assign in this plan.`);
      }

      const { rows: held } = await client.query(
        `SELECT t.assigned_user_id, COUNT(x.target_id)::int AS held
         FROM cycle_count_task_assignments t
         JOIN cycle_count_assignment_targets x ON x.assignment_id = t.assignment_id
         WHERE t.cycle_count_id = $1 AND t.recount_round = 0 AND t.assigned_user_id = ANY($2::int[])
         GROUP BY t.assigned_user_id`,
        [plan.cycle_count_id, userIds]
      );
      const heldBy = new Map(held.map((row) => [row.assigned_user_id, row.held]));
      const { chunks, leftover } = splitTargets(
        targetIds,
        counters.map((counter) => ({ id: counter.id, held: heldBy.get(counter.id) || 0 })),
        maxPerUser
      );
      if (!chunks.length) {
        throw new AppError(400, `The selected counters already have ${maxPerUser} task(s) each. Raise Max Tasks per User or choose other counters.`);
      }

      const byId = new Map(counters.map((counter) => [counter.id, counter]));
      const assignments = [];
      for (const chunk of chunks) {
        const counter = byId.get(chunk.userId);
        const { task, lines } = await assignTargets(client, plan, {
          counter,
          type,
          targetIds: chunk.targetIds,
          dueDate,
          remarks,
          allowReassign,
          user: req.user,
        });
        assignments.push({
          assignment_id: task.assignment_id,
          task_number: task.task_number,
          assigned_user_id: counter.id,
          counter_name: counter.name,
          targets: chunk.targetIds.length,
          lines,
        });
      }
      return {
        type,
        assignments,
        assigned: targetIds.length - leftover.length,
        capped: leftover.length,
        overflow: found.total - targetIds.length,
      };
    });

    const noun = result.type === "BIN" ? "bin(s)" : "item(s)";
    const cappedNote = result.capped ? ` ${result.capped} ${noun} left unassigned (max ${maxPerUser} per user).` : "";
    const overflowNote = result.overflow
      ? ` ${result.overflow} more ${noun} left unassigned (max ${MAX_TARGETS} per split). Assign again for the rest.`
      : "";
    return res.status(201).json({
      success: true,
      message: `${result.assigned} ${noun} split across ${result.assignments.length} counter(s).${cappedNote}${overflowNote}`,
      data: {
        assignment_type: result.type,
        assignments: result.assignments,
        assigned_targets: result.assigned,
        left_unassigned: result.capped + result.overflow,
      },
    });
  } catch (error) {
    return sendError(res, error, "Failed to split the count work.");
  }
};

exports.cancelAssignment = async (req, res) => {
  try {
    const result = await withTransaction(async (client) => {
      const { plan, task } = await lockTask(client, req.params.assignmentId);
      assertTransition("assign", plan.count_status);
      if (task.assignment_status === ASSIGNMENT_STATUS.CANCELLED) {
        throw new AppError(409, "This task is already cancelled.");
      }
      if (task.started_at) {
        throw new AppError(409, "This task has already started, so it cannot be removed.");
      }

      const round = task.recount_round;
      const { rows: counted } = await client.query(
        `SELECT COUNT(*)::int AS total FROM cycle_count_dtl
         WHERE assignment_id = $1 AND count_status = $2`,
        [task.assignment_id, round === 0 ? LINE_STATUS.COUNTED : LINE_STATUS.RECOUNTED]
      );
      if (counted[0].total > 0) {
        throw new AppError(409, "This task already has counted lines, so it cannot be removed.");
      }

      if (round === 0) {
        await client.query(
          "UPDATE cycle_count_dtl SET assignment_id = NULL, updated_at = CURRENT_TIMESTAMP WHERE assignment_id = $1",
          [task.assignment_id]
        );
        await client.query("DELETE FROM cycle_count_assignment_targets WHERE assignment_id = $1", [task.assignment_id]);
      } else {
        await client.query(
          `UPDATE cycle_count_dtl d SET
             recount_round = $2 - 1,
             count_status = CASE WHEN $2 - 1 = 0 THEN 'Counted' ELSE 'Recounted' END,
             assignment_id = COALESCE(
               (SELECT x.assignment_id FROM cycle_count_recounts x
                WHERE x.cycle_count_dtl_id = d.cycle_count_dtl_id AND x.recount_round = $2 - 1),
               (SELECT t.assignment_id FROM cycle_count_assignment_targets t
                WHERE t.cycle_count_id = d.cycle_count_id AND (t.bin_id = d.bin_id OR t.item_id = d.item_id)
                LIMIT 1)
             ),
             updated_at = CURRENT_TIMESTAMP
           WHERE d.assignment_id = $1 AND d.recount_round = $2`,
          [task.assignment_id, round]
        );
        await client.query(
          "DELETE FROM cycle_count_recounts WHERE assignment_id = $1 AND recount_round = $2",
          [task.assignment_id, round]
        );
      }

      await client.query(
        `UPDATE cycle_count_task_assignments
         SET assignment_status = 'Cancelled', updated_at = CURRENT_TIMESTAMP
         WHERE assignment_id = $1`,
        [task.assignment_id]
      );
      await insertHistory(client, {
        plan,
        action: "TASK_CANCELLED",
        previousStatus: plan.count_status,
        newStatus: plan.count_status,
        details: { assignment_id: task.assignment_id, round },
        user: req.user,
      });
      return task;
    });

    return res.json({ success: true, message: "Count task removed.", data: { assignment_id: result.assignment_id } });
  } catch (error) {
    return sendError(res, error, "Failed to remove the count task.");
  }
};

exports.reassignAssignment = async (req, res) => {
  try {
    const body = req.body || {};
    const result = await withTransaction(async (client) => {
      const { plan, task } = await lockTask(client, req.params.assignmentId);
      assertTransition("assign", plan.count_status);
      if (task.assignment_status === ASSIGNMENT_STATUS.CANCELLED) {
        throw new AppError(409, "This task is already cancelled.");
      }
      if (!task.allow_reassign) {
        throw new AppError(409, "Reassign is off for this task.");
      }
      const { rows: counted } = await client.query(
        `SELECT COUNT(*)::int AS total FROM cycle_count_dtl
         WHERE assignment_id = $1 AND count_status = ANY($2)`,
        [task.assignment_id, [LINE_STATUS.COUNTED, LINE_STATUS.RECOUNTED]]
      );
      if (task.assignment_status !== ASSIGNMENT_STATUS.ASSIGNED || counted[0].total > 0) {
        throw new AppError(409, "This task has started, so it cannot be reassigned.");
      }
      const counter = await getActiveCounter(client, body.assigned_user_id, rolesWith(req.permissionMap, "count"));
      if (counter.id === task.assigned_user_id) {
        throw new AppError(400, `This task is already assigned to ${counter.name}.`);
      }
      const dueDate = parseDueDate(body.due_date);
      await assertDueDateForPlan(client, plan, dueDate);

      const { rows: previous } = await client.query("SELECT name FROM user_master WHERE id = $1", [task.assigned_user_id]);
      const { rows: existing } = await client.query(
        `SELECT assignment_id FROM cycle_count_task_assignments
         WHERE cycle_count_id = $1 AND assigned_user_id = $2 AND recount_round = $3
         FOR UPDATE`,
        [plan.cycle_count_id, counter.id, task.recount_round]
      );

      const assignmentId = existing.length ? existing[0].assignment_id : task.assignment_id;
      if (existing.length) {
        await client.query(
          "UPDATE cycle_count_assignment_targets SET assignment_id = $2 WHERE assignment_id = $1",
          [task.assignment_id, assignmentId]
        );
        await client.query(
          "UPDATE cycle_count_dtl SET assignment_id = $2, updated_at = CURRENT_TIMESTAMP WHERE assignment_id = $1",
          [task.assignment_id, assignmentId]
        );
        await client.query(
          "UPDATE cycle_count_recounts SET assignment_id = $2 WHERE assignment_id = $1",
          [task.assignment_id, assignmentId]
        );
        await client.query(
          `UPDATE cycle_count_task_assignments t SET
             assignment_type = o.assignment_type,
             assignment_status = CASE t.assignment_status
               WHEN 'Cancelled' THEN 'Assigned'
               WHEN 'Submitted' THEN 'In Progress'
               ELSE t.assignment_status
             END,
             completed_at = NULL,
             due_date = COALESCE($4::date, t.due_date, o.due_date),
             remarks = COALESCE(t.remarks, o.remarks),
             allow_reassign = t.allow_reassign AND o.allow_reassign,
             assigned_by = $3,
             updated_at = CURRENT_TIMESTAMP
           FROM cycle_count_task_assignments o
           WHERE t.assignment_id = $1 AND o.assignment_id = $2`,
          [assignmentId, task.assignment_id, req.user.id, dueDate]
        );
        await client.query(
          `UPDATE cycle_count_task_assignments
           SET assignment_status = 'Cancelled', updated_at = CURRENT_TIMESTAMP
           WHERE assignment_id = $1`,
          [task.assignment_id]
        );
      } else {
        await client.query(
          `UPDATE cycle_count_task_assignments
           SET assigned_user_id = $2, assigned_by = $3, assigned_at = CURRENT_TIMESTAMP,
               due_date = COALESCE($4::date, due_date), updated_at = CURRENT_TIMESTAMP
           WHERE assignment_id = $1`,
          [task.assignment_id, counter.id, req.user.id, dueDate]
        );
      }

      await insertHistory(client, {
        plan,
        action: "REASSIGNED",
        previousStatus: plan.count_status,
        newStatus: plan.count_status,
        details: {
          assignment_id: assignmentId,
          from: previous.length ? previous[0].name : null,
          to: counter.name,
          ...(existing.length ? { merged_from: task.assignment_id } : {}),
        },
        user: req.user,
      });
      return { assignmentId, counter };
    });

    return res.json({
      success: true,
      message: `Count task reassigned to ${result.counter.name}.`,
      data: { assignment_id: result.assignmentId },
    });
  } catch (error) {
    return sendError(res, error, "Failed to reassign the count task.");
  }
};

// ======================================================
// MY TASKS (COUNTER)
// ======================================================

const TASK_PROGRESS = `
  LEFT JOIN LATERAL (
    SELECT COUNT(*)::int AS lines_total,
           COUNT(*) FILTER (WHERE d.count_status IN ('Counted', 'Recounted'))::int AS lines_counted
    FROM cycle_count_dtl d
    WHERE d.assignment_id = t.assignment_id
  ) ln ON true
  LEFT JOIN LATERAL (
    SELECT COUNT(*)::int AS targets FROM cycle_count_assignment_targets x WHERE x.assignment_id = t.assignment_id
  ) tg ON true`;

const TASK_DISPLAY_SQL = "CASE WHEN h.count_status = ANY($1) THEN $2 ELSE t.assignment_status END";

const TASK_SCOPE = `
  LEFT JOIN LATERAL (
    SELECT MIN(s.label) AS scope_from, MAX(s.label) AS scope_to
    FROM (
      SELECT COALESCE(b.bin_code, i.item_code) AS label
      FROM cycle_count_assignment_targets x
      LEFT JOIN warehouse_bins b ON b.bin_id = x.bin_id
      LEFT JOIN items i ON i.id = x.item_id
      WHERE x.assignment_id = t.assignment_id
      UNION ALL
      SELECT CASE WHEN t.assignment_type = 'ITEM' THEN i.item_code ELSE b.bin_code END
      FROM cycle_count_dtl d
      JOIN warehouse_bins b ON b.bin_id = d.bin_id
      JOIN items i ON i.id = d.item_id
      WHERE d.assignment_id = t.assignment_id
    ) s
  ) sc ON true`;

const TASK_FROM = `
  FROM cycle_count_task_assignments t
  JOIN cycle_count_hdr h ON h.cycle_count_id = t.cycle_count_id
  JOIN warehouses w ON w.warehouse_id = h.warehouse_id
  JOIN user_master u ON u.id = t.assigned_user_id`;

const visibleTaskFilter = (req, values) => {
  values.push(ASSIGNMENT_STATUS.CANCELLED);
  const conditions = [`t.assignment_status <> $${values.length}`];
  if (!req.permissions.manage) {
    values.push(req.user.id);
    conditions.push(`t.assigned_user_id = $${values.length}`);
  }
  return conditions;
};

const buildTaskFilter = (req, filters) => {
  const values = [TASK_CLOSED_PLAN_STATUSES, TASK_CLOSED_STATUS];
  const conditions = visibleTaskFilter(req, values);
  if (filters.assignedUserId && req.permissions.manage) {
    values.push(filters.assignedUserId);
    conditions.push(`t.assigned_user_id = $${values.length}`);
  }
  if (filters.warehouseId) {
    values.push(filters.warehouseId);
    conditions.push(`h.warehouse_id = $${values.length}`);
  }
  if (filters.status === TASK_CLOSED_STATUS) {
    conditions.push("h.count_status = ANY($1)");
  } else if (filters.status) {
    values.push(filters.status);
    conditions.push(`t.assignment_status = $${values.length}`, "NOT (h.count_status = ANY($1))");
  }
  if (filters.search) {
    values.push(likePattern(filters.search));
    const p = `$${values.length}`;
    conditions.push(`(t.task_number ILIKE ${p} OR h.count_number ILIKE ${p} OR u.name ILIKE ${p} OR u.employee_id ILIKE ${p}
      OR EXISTS (SELECT 1 FROM cycle_count_assignment_targets x
                 LEFT JOIN warehouse_bins b ON b.bin_id = x.bin_id
                 LEFT JOIN items i ON i.id = x.item_id
                 WHERE x.assignment_id = t.assignment_id AND (b.bin_code ILIKE ${p} OR i.item_code ILIKE ${p}))
      OR EXISTS (SELECT 1 FROM cycle_count_dtl d
                 JOIN warehouse_bins b ON b.bin_id = d.bin_id
                 JOIN items i ON i.id = d.item_id
                 WHERE d.assignment_id = t.assignment_id AND (b.bin_code ILIKE ${p} OR i.item_code ILIKE ${p})))`);
  }
  return { values, where: conditions.join(" AND ") };
};

exports.getTasks = async (req, res) => {
  try {
    const filters = parseTaskFilters(req.query);
    const { page, limit, offset } = parsePaging(req.query, 10, 100);
    const { values, where } = buildTaskFilter(req, filters);

    const [list, summary] = await Promise.all([
      pool.query(
        `SELECT t.assignment_id, t.task_number, t.cycle_count_id, h.count_number, h.count_type, h.count_mode,
                h.count_status AS plan_status, h.warehouse_id, w.warehouse_code, w.warehouse_name,
                t.assignment_type AS scope_type, t.recount_round, t.assignment_status,
                ${TASK_DISPLAY_SQL} AS display_status, t.due_date::text AS due_date,
                t.assigned_user_id, u.name AS assignee_name, u.employee_id AS assignee_employee_id,
                t.assigned_at, t.started_at, t.completed_at, ln.lines_total, ln.lines_counted, tg.targets,
                sc.scope_from, sc.scope_to, COUNT(*) OVER ()::int AS total_count
         ${TASK_FROM}
         ${TASK_PROGRESS}
         ${TASK_SCOPE}
         WHERE ${where}
         ORDER BY (t.assignment_status IN (${OPEN_TASK_SQL}) AND NOT (h.count_status = ANY($1))) DESC,
                  t.due_date NULLS LAST, t.assigned_at DESC, t.task_number
         LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
        [...values, limit, offset]
      ),
      pool.query(
        `SELECT ${TASK_DISPLAY_SQL} AS display_status, COUNT(*)::int AS tasks,
                COALESCE(SUM(CASE WHEN ln.lines_total > 0 THEN ln.lines_counted * 100.0 / ln.lines_total ELSE 0 END), 0)::float8 AS progress_sum,
                COUNT(*) FILTER (WHERE COALESCE(ln.lines_total, 0) = 0)::int AS empty_tasks
         ${TASK_FROM}
         ${TASK_PROGRESS}
         WHERE ${where}
         GROUP BY 1`,
        values
      ),
    ]);

    const total = list.rows.length ? list.rows[0].total_count : 0;
    return res.json({
      success: true,
      data: list.rows.map(({ total_count, scope_from, scope_to, ...row }) => {
        const isOwner = row.assigned_user_id === req.user.id;
        return {
          ...row,
          plan_type: COUNT_TYPE_LABELS[row.count_type] || row.count_type,
          scope_summary: scopeSummary(scope_from, scope_to),
          progress_pct: taskProgress(row.lines_counted, row.lines_total, row.display_status),
          is_owner: isOwner,
          ...taskActions({
            isOwner,
            assignmentStatus: row.assignment_status,
            planStatus: row.plan_status,
            recountRound: row.recount_round,
            linesTotal: row.lines_total,
            linesCounted: row.lines_counted,
          }),
        };
      }),
      summary: summarizeTasks(summary.rows),
      pagination: pagination(page, limit, total),
    });
  } catch (error) {
    return sendError(res, error, "Failed to load the count tasks.");
  }
};

exports.getTaskOptions = async (req, res) => {
  try {
    const values = [];
    const where = visibleTaskFilter(req, values).join(" AND ");
    const manage = Boolean(req.permissions.manage);
    const [warehouses, assignees] = await Promise.all([
      pool.query(
        `SELECT DISTINCT w.warehouse_id, w.warehouse_code, w.warehouse_name
         ${TASK_FROM}
         WHERE ${where}
         ORDER BY w.warehouse_name`,
        values
      ),
      manage
        ? pool.query(
          `SELECT DISTINCT u.id, u.name, u.employee_id
           ${TASK_FROM}
           WHERE ${where}
           ORDER BY u.name`,
          values
        )
        : Promise.resolve({ rows: [] }),
    ]);
    return res.json({
      success: true,
      data: {
        statuses: TASK_DISPLAY_STATUSES,
        countMethods: COUNT_METHODS,
        warehouses: warehouses.rows,
        assignees: assignees.rows,
        can_view_all: manage,
      },
    });
  } catch (error) {
    return sendError(res, error, "Failed to load the task filters.");
  }
};

exports.getMyTasks = async (req, res) => {
  try {
    const { page, limit, offset } = parsePaging(req.query, 20, 100);
    const values = [req.user.id];
    const conditions = ["t.assigned_user_id = $1", "t.assignment_status <> 'Cancelled'"];
    if (req.query.status === "open") {
      conditions.push(`t.assignment_status IN (${OPEN_TASK_SQL})`, "h.count_status IN ('Released', 'In Progress')");
    } else if (req.query.status === "done") {
      conditions.push("(t.assignment_status = 'Submitted' OR h.count_status NOT IN ('Released', 'In Progress'))");
    }

    values.push(limit, offset);
    const { rows } = await pool.query(
      `SELECT t.assignment_id, t.cycle_count_id, h.count_number, h.count_type, h.count_mode,
              h.count_status AS plan_status, h.plan_date::text AS plan_date, w.warehouse_code, w.warehouse_name,
              t.assignment_type, t.recount_round, t.assignment_status, t.due_date::text AS due_date,
              t.target_count_qty, t.assigned_at, t.started_at, t.completed_at, t.remarks,
              ab.name AS assigned_by_name, ln.lines_total, ln.lines_counted, tg.targets,
              COUNT(*) OVER ()::int AS total_count
       FROM cycle_count_task_assignments t
       JOIN cycle_count_hdr h ON h.cycle_count_id = t.cycle_count_id
       JOIN warehouses w ON w.warehouse_id = h.warehouse_id
       LEFT JOIN user_master ab ON ab.id = t.assigned_by
       ${TASK_PROGRESS}
       WHERE ${conditions.join(" AND ")}
       ORDER BY (t.assignment_status IN (${OPEN_TASK_SQL})) DESC, t.due_date NULLS LAST, t.assigned_at DESC
       LIMIT $2 OFFSET $3`,
      values
    );

    const total = rows.length ? rows[0].total_count : 0;
    return res.json({
      success: true,
      data: rows.map(({ total_count, ...row }) => row),
      pagination: pagination(page, limit, total),
    });
  } catch (error) {
    return sendError(res, error, "Failed to load your count tasks.");
  }
};

const loadTaskForUser = async (assignmentId, user, permissions) => {
  requireUuidParam(assignmentId, "task");
  const { rows } = await pool.query(
    `SELECT t.*, t.due_date::text AS due_date, h.count_number, h.count_type, h.count_mode, h.count_status,
            h.plan_date::text AS plan_date, h.warehouse_id, w.warehouse_code, w.warehouse_name,
            u.name AS assignee_name, u.employee_id AS assignee_employee_id,
            ab.name AS assigned_by_name, ln.lines_total, ln.lines_counted, tg.targets, sc.scope_from, sc.scope_to
     ${TASK_FROM}
     LEFT JOIN user_master ab ON ab.id = t.assigned_by
     ${TASK_PROGRESS}
     ${TASK_SCOPE}
     WHERE t.assignment_id = $1`,
    [assignmentId]
  );
  if (!rows.length) {
    throw new AppError(404, "Count task not found.");
  }
  const task = rows[0];
  const isOwner = task.assigned_user_id === user.id;
  if (!isOwner && !permissions.manage) {
    throw new AppError(403, "This count task is assigned to another user.");
  }
  return { task, isOwner };
};

const taskState = (task, isOwner) => ({
  task_number: task.task_number,
  counter_remarks: task.counter_remarks,
  assignment_status: task.assignment_status,
  display_status: taskDisplayStatus(task.assignment_status, task.count_status),
  lines_total: task.lines_total,
  lines_counted: task.lines_counted,
  progress_pct: taskProgress(task.lines_counted, task.lines_total, taskDisplayStatus(task.assignment_status, task.count_status)),
  is_owner: isOwner,
  ...taskActions({
    isOwner,
    assignmentStatus: task.assignment_status,
    planStatus: task.count_status,
    recountRound: task.recount_round,
    linesTotal: task.lines_total,
    linesCounted: task.lines_counted,
  }),
});

exports.getMyTask = async (req, res) => {
  try {
    const { task, isOwner } = await loadTaskForUser(req.params.assignmentId, req.user, req.permissions);
    const { rows: targets } = await pool.query(
      `SELECT x.bin_id, b.bin_code, z.zone_name, r.rack_name, x.item_id, i.item_code, i.item_name, i.uom
       FROM cycle_count_assignment_targets x
       LEFT JOIN warehouse_bins b ON b.bin_id = x.bin_id
       LEFT JOIN warehouse_racks r ON r.rack_id = b.rack_id
       LEFT JOIN warehouse_aisles a ON a.aisle_id = r.aisle_id
       LEFT JOIN warehouse_zones z ON z.zone_id = a.zone_id
       LEFT JOIN items i ON i.id = x.item_id
       WHERE x.assignment_id = $1
       ORDER BY b.bin_code, i.item_name`,
      [task.assignment_id]
    );
    const { scope_from, scope_to, targets: targetCount, ...rest } = task;
    return res.json({
      success: true,
      data: {
        ...rest,
        target_count: targetCount,
        plan_type: COUNT_TYPE_LABELS[task.count_type] || task.count_type,
        scope_summary: scopeSummary(scope_from, scope_to),
        targets,
        ...taskState(task, isOwner),
      },
    });
  } catch (error) {
    return sendError(res, error, "Failed to load the count task.");
  }
};

exports.getMyTaskLines = async (req, res) => {
  try {
    const { task, isOwner } = await loadTaskForUser(req.params.assignmentId, req.user, req.permissions);
    const showSystemQty = canSeeSystemQty(task, { permissions: req.permissions, isCounter: isOwner });
    const { page, limit, offset } = parsePaging(req.query, 50, 200);
    const values = [task.assignment_id];
    const conditions = ["d.assignment_id = $1"];

    if (req.query.status === "pending") {
      conditions.push("d.count_status IN ('Pending', 'Recount')");
    } else if (req.query.status === "counted") {
      conditions.push("d.count_status IN ('Counted', 'Recounted')");
    }
    if (!isBlank(req.query.search)) {
      values.push(likePattern(req.query.search));
      conditions.push(
        `(b.bin_code ILIKE $${values.length} OR i.item_code ILIKE $${values.length} OR i.item_name ILIKE $${values.length} OR i.barcode ILIKE $${values.length})`
      );
    }

    values.push(limit, offset);
    const { rows } = await pool.query(
      `SELECT d.cycle_count_dtl_id, d.bin_id, b.bin_code, z.zone_name, r.rack_name,
              d.item_id, i.item_code, i.item_name, i.barcode, d.uom, d.batch_number,
              d.expiry_date::text AS expiry_date, d.stock_status, d.is_found_item, d.count_status,
              d.recount_round, d.count_method, d.counted_at, d.remarks,
              CASE WHEN d.count_status = 'Recount' THEN NULL ELSE d.counted_qty::float8 END AS counted_qty,
              d.system_qty::float8 AS system_qty,
              CASE WHEN d.count_status = 'Recount' THEN NULL ELSE d.variance_qty::float8 END AS variance_qty,
              COUNT(*) OVER ()::int AS total_count
       FROM cycle_count_dtl d
       JOIN warehouse_bins b ON b.bin_id = d.bin_id
       ${BIN_LOCATION_JOINS}
       JOIN items i ON i.id = d.item_id
       WHERE ${conditions.join(" AND ")}
       ORDER BY b.bin_code, i.item_name, d.batch_number NULLS FIRST
       LIMIT $${values.length - 1} OFFSET $${values.length}`,
      values
    );

    const total = rows.length ? rows[0].total_count : 0;
    return res.json({
      success: true,
      data: rows.map(({ total_count, system_qty, variance_qty, ...line }) => ({
        ...line,
        system_qty: showSystemQty ? system_qty : null,
        variance_qty: showSystemQty ? variance_qty : null,
      })),
      can_see_system_qty: showSystemQty,
      task: taskState(task, isOwner),
      pagination: pagination(page, limit, total),
    });
  } catch (error) {
    return sendError(res, error, "Failed to load the count lines.");
  }
};

const parseCountEntries = (rawLines, allowEmpty) => {
  if (allowEmpty && (rawLines === undefined || rawLines === null)) return [];
  if (!Array.isArray(rawLines) || (rawLines.length === 0 && !allowEmpty)) {
    throw new AppError(400, allowEmpty ? "Send the count lines as a list." : "Enter at least one count or the counter remarks.");
  }
  if (rawLines.length > MAX_BATCH_LINES) {
    throw new AppError(400, `Save at most ${MAX_BATCH_LINES} lines at a time.`);
  }

  const seen = new Set();
  return rawLines.map((entry, index) => {
    const line = index + 1;
    if (!entry || !isUuid(entry.line_id)) {
      throw new AppError(400, `Line ${line}: invalid line.`);
    }
    if (seen.has(entry.line_id)) {
      throw new AppError(400, `Line ${line}: the same line is sent twice.`);
    }
    seen.add(entry.line_id);

    const qty = parseQty(entry.counted_qty);
    if (qty === null || qty === undefined) {
      throw new AppError(400, `Line ${line}: counted quantity must be 0 or more (up to 3 decimals).`);
    }
    const method = isBlank(entry.count_method) ? "Manual" : entry.count_method;
    if (!COUNT_METHODS.includes(method)) {
      throw new AppError(400, `Line ${line}: count method must be Manual, Barcode or RFID.`);
    }
    return { lineId: entry.line_id, qty, method, remarks: cleanText(entry.remarks, 500) };
  });
};

exports.saveCounts = async (req, res) => {
  try {
    const body = req.body || {};
    const counterRemarks = parseOptionalText(body.counter_remarks, 500);
    const entries = parseCountEntries(body.lines, counterRemarks !== undefined);
    const result = await withTransaction(async (client) => {
      const { plan, task } = await lockOwnedOpenTask(client, req.params.assignmentId, req.user);
      await saveCounterRemarks(client, task, counterRemarks);
      if (!entries.length) {
        await insertHistory(client, {
          plan,
          action: "COUNTER_REMARKS_SAVED",
          previousStatus: plan.count_status,
          newStatus: plan.count_status,
          remarks: counterRemarks,
          details: { assignment_id: task.assignment_id },
          user: req.user,
        });
        return { saved: 0, assignment_status: task.assignment_status };
      }
      const round = task.recount_round;

      const { rows: lines } = await client.query(
        `SELECT cycle_count_dtl_id, system_qty, unit_cost, count_status, recount_round
         FROM cycle_count_dtl
         WHERE cycle_count_dtl_id = ANY($1::uuid[]) AND assignment_id = $2
         FOR UPDATE`,
        [entries.map((entry) => entry.lineId), task.assignment_id]
      );
      if (lines.length !== entries.length) {
        throw new AppError(400, "Some lines are not part of your task.");
      }

      const allowed = round === 0
        ? [LINE_STATUS.PENDING, LINE_STATUS.COUNTED]
        : [LINE_STATUS.RECOUNT, LINE_STATUS.RECOUNTED];
      const byId = new Map(lines.map((line) => [line.cycle_count_dtl_id, line]));
      const updates = entries.map((entry) => {
        const line = byId.get(entry.lineId);
        if (line.recount_round !== round || !allowed.includes(line.count_status)) {
          throw new AppError(409, "One or more lines can no longer be changed.");
        }
        return { ...entry, ...lineResult(plan, line, entry.qty) };
      });

      const newLineStatus = round === 0 ? LINE_STATUS.COUNTED : LINE_STATUS.RECOUNTED;
      await client.query(
        `UPDATE cycle_count_dtl d SET
           counted_qty = v.qty, variance_qty = v.variance_qty, variance_percent = v.variance_percent,
           variance_value = v.variance_value, recount_required = v.recount_required,
           count_method = v.method, remarks = v.remarks, counted_by = $7,
           counted_at = CURRENT_TIMESTAMP, count_status = $8, updated_at = CURRENT_TIMESTAMP
         FROM unnest($1::uuid[], $2::numeric[], $3::numeric[], $4::numeric[], $5::numeric[], $6::boolean[], $9::text[], $10::text[])
           AS v(id, qty, variance_qty, variance_percent, variance_value, recount_required, method, remarks)
         WHERE d.cycle_count_dtl_id = v.id`,
        [
          updates.map((row) => row.lineId),
          updates.map((row) => row.qty),
          updates.map((row) => row.varianceQty),
          updates.map((row) => row.variancePercent),
          updates.map((row) => row.varianceValue),
          updates.map((row) => row.recountRequired),
          req.user.id,
          newLineStatus,
          updates.map((row) => row.method),
          updates.map((row) => row.remarks),
        ]
      );

      if (round > 0) {
        await client.query(
          `UPDATE cycle_count_recounts x SET
             recount_qty = v.qty, recount_by = $3, recount_at = CURRENT_TIMESTAMP, remarks = v.remarks
           FROM unnest($1::uuid[], $2::numeric[], $5::text[]) AS v(id, qty, remarks)
           WHERE x.cycle_count_dtl_id = v.id AND x.recount_round = $4`,
          [updates.map((row) => row.lineId), updates.map((row) => row.qty), req.user.id, round, updates.map((row) => row.remarks)]
        );
      }

      const newPlanStatus = await startCounting(client, plan, task);
      await insertHistory(client, {
        plan,
        action: round === 0 ? "COUNT_SAVED" : "RECOUNT_SAVED",
        previousStatus: plan.count_status,
        newStatus: newPlanStatus,
        remarks: counterRemarks || null,
        details: { assignment_id: task.assignment_id, round, lines: updates.length },
        user: req.user,
      });
      return { saved: updates.length, assignment_status: ASSIGNMENT_STATUS.IN_PROGRESS };
    });

    const message = result.saved ? `${result.saved} count(s) saved.` : "Counter remarks saved.";
    return res.json({ success: true, message, data: result });
  } catch (error) {
    return sendError(res, error, "Failed to save the counts.");
  }
};

const resolveFoundBin = async (client, plan, body) => {
  const byId = isUuid(body.bin_id);
  const code = cleanText(body.bin_code, 100);
  if (!byId && !code) {
    throw new AppError(400, "Bin is required.");
  }
  const { rows } = await client.query(
    `SELECT b.bin_id, b.bin_code, b.status::text AS bin_status, (${LOCATION_SCOPE_FILTER}) AS in_scope
     FROM cycle_count_hdr h
     JOIN warehouse_bins b ON ${byId ? "b.bin_id = $2" : "upper(b.bin_code) = upper($2)"}
     ${BIN_LOCATION_JOINS}
     WHERE h.cycle_count_id = $1`,
    [plan.cycle_count_id, byId ? body.bin_id : code]
  );
  if (!rows.length || !rows[0].in_scope) {
    throw new AppError(400, "This bin is not part of the plan's warehouse or scope.");
  }
  return rows[0];
};

const resolveFoundItem = async (client, plan, body) => {
  const byId = isUuid(body.item_id);
  const code = cleanText(body.item_code, 100);
  if (!byId && !code) {
    throw new AppError(400, "Item is required.");
  }
  const { rows } = await client.query(
    `SELECT i.id, i.item_code, i.item_name, i.uom, (${ITEM_SCOPE_FILTER}) AS in_scope
     FROM cycle_count_hdr h
     JOIN items i ON ${byId ? "i.id = $2" : "(upper(i.item_code) = upper($2) OR i.barcode = $2)"}
     WHERE h.cycle_count_id = $1 AND COALESCE(i.status, 'Active') = 'Active'
     LIMIT 1`,
    [plan.cycle_count_id, byId ? body.item_id : code]
  );
  if (!rows.length) {
    throw new AppError(400, "Item not found or not active.");
  }
  if (!rows[0].in_scope) {
    throw new AppError(400, "This item is not part of the plan's scope.");
  }
  return rows[0];
};

exports.addFoundItem = async (req, res) => {
  try {
    const body = req.body || {};
    const qty = parseQty(body.counted_qty);
    if (qty === null || qty === undefined) {
      throw new AppError(400, "Counted quantity must be 0 or more (up to 3 decimals).");
    }
    const method = isBlank(body.count_method) ? "Manual" : body.count_method;
    if (!COUNT_METHODS.includes(method)) {
      throw new AppError(400, "Count method must be Manual, Barcode or RFID.");
    }
    if (!isBlank(body.expiry_date) && !isValidDate(body.expiry_date)) {
      throw new AppError(400, "Expiry date is not valid.");
    }
    const batch = cleanText(body.batch_number, 100);
    const expiry = isBlank(body.expiry_date) ? null : body.expiry_date;
    const remarks = cleanText(body.remarks, 500);

    const line = await withTransaction(async (client) => {
      const { plan, task } = await lockOwnedOpenTask(client, req.params.assignmentId, req.user);
      if (task.recount_round !== 0) {
        throw new AppError(409, "Found items can be added in first-round count tasks only.");
      }

      const bin = await resolveFoundBin(client, plan, body);
      const item = await resolveFoundItem(client, plan, body);

      const { rows: target } = await client.query(
        `SELECT 1 FROM cycle_count_assignment_targets
         WHERE assignment_id = $1 AND (bin_id = $2 OR item_id = $3)`,
        [task.assignment_id, bin.bin_id, item.id]
      );
      if (!target.length) {
        throw new AppError(403, task.assignment_type === "BIN"
          ? "This bin is not in your count task."
          : "This item is not in your count task.");
      }

      const { rows: duplicate } = await client.query(
        `SELECT 1 FROM cycle_count_dtl
         WHERE cycle_count_id = $1 AND bin_id = $2 AND item_id = $3 AND batch_number IS NOT DISTINCT FROM $4`,
        [plan.cycle_count_id, bin.bin_id, item.id, batch]
      );
      if (duplicate.length) {
        throw new AppError(409, "This item is already in the count list for that bin. Enter the count on that line.");
      }

      const { rows: stock } = await client.query(
        `SELECT
           (SELECT qty FROM inventory_bin_stock
            WHERE warehouse_id = $1 AND bin_id = $2 AND item_id = $3 AND batch IS NOT DISTINCT FROM $4) AS system_qty,
           (SELECT COALESCE(standard_cost, last_purchase_price, 0) FROM item_valuation WHERE item_id = $3 LIMIT 1) AS unit_cost,
           $5::date < (SELECT plan_date FROM cycle_count_hdr WHERE cycle_count_id = $6) AS expired`,
        [plan.warehouse_id, bin.bin_id, item.id, batch, expiry, plan.cycle_count_id]
      );
      const systemQty = Number(stock[0].system_qty || 0);
      const unitCost = Number(stock[0].unit_cost || 0);
      const result = lineResult(plan, { system_qty: systemQty, unit_cost: unitCost }, qty);
      const stockStatus = bin.bin_status === "Blocked" ? "Blocked" : stock[0].expired ? "Expired" : "Normal";

      const { rows } = await client.query(
        `INSERT INTO cycle_count_dtl
           (cycle_count_id, warehouse_id, item_id, bin_id, batch_number, expiry_date, uom, system_qty, unit_cost,
            counted_qty, variance_qty, variance_percent, variance_value, recount_required, count_method,
            counted_by, counted_at, count_status, assignment_id, is_found_item, stock_status, remarks)
         VALUES ($1, $2, $3, $4, $5, $6, left($7, 20), $8, $9, $10, $11, $12, $13, $14, $15, $16,
                 CURRENT_TIMESTAMP, 'Counted', $17, true, $18, $19)
         RETURNING cycle_count_dtl_id`,
        [
          plan.cycle_count_id,
          plan.warehouse_id,
          item.id,
          bin.bin_id,
          batch,
          expiry,
          item.uom,
          systemQty,
          unitCost,
          qty,
          result.varianceQty,
          result.variancePercent,
          result.varianceValue,
          result.recountRequired,
          method,
          req.user.id,
          task.assignment_id,
          stockStatus,
          remarks,
        ]
      );

      const newPlanStatus = await startCounting(client, plan, task);
      await insertHistory(client, {
        plan,
        lineId: rows[0].cycle_count_dtl_id,
        action: "FOUND_ITEM_ADDED",
        previousStatus: plan.count_status,
        newStatus: newPlanStatus,
        details: { assignment_id: task.assignment_id, bin: bin.bin_code, item: item.item_code, qty },
        user: req.user,
      });
      return { cycle_count_dtl_id: rows[0].cycle_count_dtl_id, bin_code: bin.bin_code, item_code: item.item_code };
    });

    return res.status(201).json({
      success: true,
      message: `${line.item_code} added in bin ${line.bin_code}.`,
      data: line,
    });
  } catch (error) {
    return sendError(res, error, "Failed to add the found item.");
  }
};

exports.pauseTask = async (req, res) => {
  try {
    const counterRemarks = parseOptionalText((req.body || {}).counter_remarks, 500);
    const result = await withTransaction(async (client) => {
      const { plan, task } = await lockOwnedOpenTask(client, req.params.assignmentId, req.user);
      if (task.assignment_status !== ASSIGNMENT_STATUS.IN_PROGRESS) {
        throw new AppError(409, task.assignment_status === ASSIGNMENT_STATUS.PAUSED
          ? "This task is already paused."
          : "Only a task in progress can be paused. Save a count first.");
      }
      await saveCounterRemarks(client, task, counterRemarks);
      await client.query(
        `UPDATE cycle_count_task_assignments SET
           assignment_status = $2, updated_at = CURRENT_TIMESTAMP
         WHERE assignment_id = $1`,
        [task.assignment_id, ASSIGNMENT_STATUS.PAUSED]
      );
      await insertHistory(client, {
        plan,
        action: "TASK_PAUSED",
        previousStatus: plan.count_status,
        newStatus: plan.count_status,
        remarks: counterRemarks || null,
        details: { assignment_id: task.assignment_id, from: task.assignment_status },
        user: req.user,
      });
      return task;
    });

    return res.json({
      success: true,
      message: `Count task ${result.task_number} paused.`,
      data: { assignment_id: result.assignment_id, assignment_status: ASSIGNMENT_STATUS.PAUSED },
    });
  } catch (error) {
    return sendError(res, error, "Failed to pause the count task.");
  }
};

exports.submitTask = async (req, res) => {
  try {
    const counterRemarks = parseOptionalText((req.body || {}).counter_remarks, 500);
    const result = await withTransaction(async (client) => {
      const { plan, task } = await lockOwnedOpenTask(client, req.params.assignmentId, req.user);
      const { rows } = await client.query(
        `SELECT COUNT(*)::int AS pending FROM cycle_count_dtl
         WHERE assignment_id = $1 AND count_status IN ('Pending', 'Recount')`,
        [task.assignment_id]
      );
      if (rows[0].pending > 0) {
        throw new AppError(409, `${rows[0].pending} line(s) are not counted yet.`, { pending: rows[0].pending });
      }
      await saveCounterRemarks(client, task, counterRemarks);

      const newPlanStatus = await startCounting(client, plan, task);
      await client.query(
        `UPDATE cycle_count_task_assignments SET
           assignment_status = 'Submitted', started_at = COALESCE(started_at, CURRENT_TIMESTAMP),
           completed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
         WHERE assignment_id = $1`,
        [task.assignment_id]
      );
      await insertHistory(client, {
        plan,
        action: "TASK_SUBMITTED",
        previousStatus: plan.count_status,
        newStatus: newPlanStatus,
        remarks: counterRemarks || null,
        details: { assignment_id: task.assignment_id, round: task.recount_round },
        user: req.user,
      });
      return { plan, task };
    });

    return res.json({
      success: true,
      message: `Count task ${result.task.task_number} for ${result.plan.count_number} submitted.`,
      data: { assignment_id: result.task.assignment_id, assignment_status: ASSIGNMENT_STATUS.SUBMITTED },
    });
  } catch (error) {
    return sendError(res, error, "Failed to submit the count task.");
  }
};

// ======================================================
// RECOUNT
// ======================================================

const RECOUNT_LINE_RANK = (qty, pct, value) => `CASE
    WHEN ${qty} <> 0 AND h.high_value_threshold > 0 AND ABS(${value}) >= h.high_value_threshold THEN 4
    WHEN ${pct} IS NOT NULL AND ABS(${pct}) > h.tolerance_percent * $3 THEN 3
    WHEN ${pct} IS NOT NULL AND ABS(${pct}) > h.tolerance_percent THEN 2
    ELSE 1 END`;

const SENT_LINE_JOINS = `
  JOIN cycle_count_dtl d ON d.cycle_count_dtl_id = x.cycle_count_dtl_id
  CROSS JOIN LATERAL (SELECT x.previous_qty - d.system_qty AS qty) sv
  LEFT JOIN cycle_count_recounts px ON px.cycle_count_dtl_id = x.cycle_count_dtl_id AND px.recount_round = x.recount_round - 1
  LEFT JOIN LATERAL (
    SELECT t0.assigned_user_id
    FROM cycle_count_assignment_targets g
    JOIN cycle_count_task_assignments t0 ON t0.assignment_id = g.assignment_id
    WHERE g.cycle_count_id = d.cycle_count_id AND (g.bin_id = d.bin_id OR g.item_id = d.item_id)
    LIMIT 1
  ) fc ON px.recount_id IS NULL`;

const SENT_LINE_COLUMNS = `
  COALESCE(px.recount_by, fc.assigned_user_id) AS first_counter_id, sv.qty AS var_qty,
  CASE WHEN d.system_qty = 0 THEN CASE WHEN sv.qty = 0 THEN 0 END ELSE ROUND(sv.qty * 100 / d.system_qty, 2) END AS var_pct,
  ROUND(sv.qty * COALESCE(d.unit_cost, 0), 2) AS var_value`;

const RECOUNT_QUEUE_SQL = `
  WITH queue_lines AS (
    SELECT d.cycle_count_id, NULL::uuid AS assignment_id, d.bin_id, d.item_id, d.counted_by AS first_counter_id,
           d.variance_qty AS var_qty, d.variance_percent AS var_pct, d.variance_value AS var_value,
           d.recount_round, d.counted_at AS activity_at
    FROM cycle_count_dtl d
    JOIN cycle_count_hdr h ON h.cycle_count_id = d.cycle_count_id
    WHERE h.count_status = $4 AND h.recount_enabled AND d.recount_required
      AND d.count_status IN ('Counted', 'Recounted') AND d.recount_round < h.max_recount_rounds
      AND NOT EXISTS (
        SELECT 1 FROM cycle_count_task_assignments ot
        WHERE ot.assignment_id = d.assignment_id AND ot.assignment_status IN (${OPEN_TASK_SQL})
      )
    UNION ALL
    SELECT t.cycle_count_id, t.assignment_id, d.bin_id, d.item_id, ${SENT_LINE_COLUMNS},
           x.recount_round, x.recount_at
    FROM cycle_count_task_assignments t
    JOIN cycle_count_recounts x ON x.assignment_id = t.assignment_id AND x.recount_round = t.recount_round
    ${SENT_LINE_JOINS}
    WHERE t.recount_round > 0 AND t.assignment_status <> 'Cancelled'
  ),
  queue_rows AS (
    SELECT l.cycle_count_id, l.assignment_id,
           COUNT(*)::int AS line_count, COUNT(DISTINCT l.item_id)::int AS sku_count,
           COALESCE(SUM(l.var_qty), 0)::float8 AS variance_qty, COALESCE(SUM(ABS(l.var_qty)), 0)::float8 AS abs_variance,
           COALESCE(SUM(l.var_value), 0)::float8 AS variance_value, COALESCE(SUM(ABS(l.var_value)), 0)::float8 AS abs_variance_value,
           MAX(${RECOUNT_LINE_RANK("l.var_qty", "l.var_pct", "l.var_value")}) AS severity_rank,
           MIN(l.recount_round) AS min_round, MAX(l.recount_round) AS max_round,
           MIN(b.bin_code) AS bin_from, MAX(b.bin_code) AS bin_to, MIN(i.item_code) AS item_from, MAX(i.item_code) AS item_to,
           COALESCE(array_agg(DISTINCT fu.name) FILTER (WHERE fu.name IS NOT NULL), '{}') AS first_counters,
           MAX(l.activity_at) AS line_activity,
           string_agg(concat_ws(' ', b.bin_code, i.item_code, i.item_name, fu.name), ' ') AS search_text
    FROM queue_lines l
    JOIN cycle_count_hdr h ON h.cycle_count_id = l.cycle_count_id
    JOIN warehouse_bins b ON b.bin_id = l.bin_id
    JOIN items i ON i.id = l.item_id
    LEFT JOIN user_master fu ON fu.id = l.first_counter_id
    GROUP BY l.cycle_count_id, l.assignment_id
  ),
  queue AS (
    SELECT r.*, ($2::text[])[r.severity_rank] AS severity,
           CASE WHEN r.assignment_id IS NULL THEN 'Queued'
                WHEN h.count_status = ANY($1) THEN 'Closed'
                WHEN t.assignment_status = 'Assigned' THEN 'Assigned'
                WHEN t.assignment_status IN ('In Progress', 'Paused') THEN 'In-Recount'
                ELSE 'Resolved' END AS queue_status,
           h.count_number, h.count_type, h.count_mode, h.count_status AS plan_status,
           h.warehouse_id, w.warehouse_code, w.warehouse_name,
           h.tolerance_percent::float8 AS tolerance_percent, h.high_value_threshold::float8 AS high_value_threshold,
           h.max_recount_rounds, t.task_number, t.recount_round, t.assignment_type, t.assignment_status,
           t.assigned_user_id, u.name AS assignee_name, u.employee_id AS assignee_employee_id,
           t.due_date::text AS due_date, t.remarks, t.counter_remarks,
           GREATEST(r.line_activity, t.assigned_at, t.started_at, t.completed_at) AS last_activity,
           sc.scope_types, tg.assigned_type
    FROM queue_rows r
    JOIN cycle_count_hdr h ON h.cycle_count_id = r.cycle_count_id
    JOIN warehouses w ON w.warehouse_id = h.warehouse_id
    LEFT JOIN cycle_count_task_assignments t ON t.assignment_id = r.assignment_id
    LEFT JOIN user_master u ON u.id = t.assigned_user_id
    LEFT JOIN LATERAL (
      SELECT array_agg(DISTINCT s.scope_type) AS scope_types FROM cycle_count_scope s WHERE s.cycle_count_id = r.cycle_count_id
    ) sc ON true
    LEFT JOIN LATERAL (
      SELECT CASE WHEN g.bin_id IS NOT NULL THEN 'BIN' ELSE 'ITEM' END AS assigned_type
      FROM cycle_count_assignment_targets g WHERE g.cycle_count_id = r.cycle_count_id LIMIT 1
    ) tg ON true
  )`;

const recountQueueValues = () => [
  RECOUNT_CLOSED_PLAN_STATUSES,
  RECOUNT_SEVERITIES,
  RECOUNT_HIGH_FACTOR,
  PLAN_STATUS.IN_PROGRESS,
  RECOUNT_QUEUE_STATUSES,
];

const buildRecountQueueFilter = (filters) => {
  const values = recountQueueValues();
  const conditions = ["q.queue_status = ANY($5)"];
  if (filters.warehouseId) {
    values.push(filters.warehouseId);
    conditions.push(`q.warehouse_id = $${values.length}`);
  }
  if (filters.status) {
    values.push(filters.status);
    conditions.push(`q.queue_status = $${values.length}`);
  }
  if (filters.severity) {
    values.push(filters.severity);
    conditions.push(`q.severity = $${values.length}`);
  }
  if (filters.search) {
    values.push(likePattern(filters.search));
    const p = `$${values.length}`;
    conditions.push(`(q.count_number ILIKE ${p} OR q.task_number ILIKE ${p} OR q.warehouse_code ILIKE ${p}
      OR q.warehouse_name ILIKE ${p} OR q.assignee_name ILIKE ${p} OR q.search_text ILIKE ${p})`);
  }
  return { values, where: conditions.join(" AND ") };
};

const queueScopeType = (row) =>
  row.assignment_type || defaultAssignmentType({ existingType: row.assigned_type, scopeTypes: row.scope_types });

const planIdsCountedBy = async (rows, userId) => {
  const planIds = [...new Set(rows.map((row) => row.cycle_count_id))];
  if (!planIds.length) return new Set();
  const { rows: plans } = await pool.query(
    `SELECT cycle_count_id FROM cycle_count_task_assignments
     WHERE cycle_count_id = ANY($1::uuid[]) AND assigned_user_id = $2 AND assignment_status <> 'Cancelled'
     UNION
     SELECT cycle_count_id FROM cycle_count_dtl WHERE cycle_count_id = ANY($1::uuid[]) AND counted_by = $2`,
    [planIds, userId]
  );
  return new Set(plans.map((plan) => plan.cycle_count_id));
};

exports.getRecountQueue = async (req, res) => {
  try {
    const filters = parseRecountQueueFilters(req.query);
    const { page, limit, offset } = parsePaging(req.query, 10, 100);
    const { values, where } = buildRecountQueueFilter(filters);

    const [list, summary] = await Promise.all([
      pool.query(
        `${RECOUNT_QUEUE_SQL}
         SELECT q.*, COUNT(*) OVER ()::int AS total_count
         FROM queue q
         WHERE ${where}
         ORDER BY array_position($5::text[], q.queue_status), q.severity_rank DESC, q.last_activity DESC NULLS LAST,
                  q.count_number, q.task_number NULLS FIRST
         LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
        [...values, limit, offset]
      ),
      pool.query(
        `${RECOUNT_QUEUE_SQL}
         SELECT q.queue_status, COUNT(*)::int AS rows,
                COUNT(*) FILTER (WHERE q.severity_rank >= 3)::int AS high_or_critical,
                COALESCE(SUM(q.abs_variance), 0)::float8 AS abs_variance_sum
         FROM queue q
         WHERE ${where}
         GROUP BY q.queue_status`,
        values
      ),
    ]);

    const total = list.rows.length ? list.rows[0].total_count : 0;
    const counterPlans = await planIdsCountedBy(
      list.rows.filter((row) => !canSeeSystemQty({ count_mode: row.count_mode, count_status: row.plan_status }, { permissions: req.permissions, isCounter: true })),
      req.user.id
    );
    return res.json({
      success: true,
      data: list.rows.map(({
        total_count, search_text, scope_types, assigned_type, severity_rank, line_activity,
        bin_from, bin_to, item_from, item_to, min_round, max_round, ...row
      }) => {
        const scopeType = queueScopeType({ ...row, scope_types, assigned_type });
        const queued = !row.assignment_id;
        const showQty = canSeeSystemQty(
          { count_mode: row.count_mode, count_status: row.plan_status },
          { permissions: req.permissions, isCounter: counterPlans.has(row.cycle_count_id) }
        );
        return {
          row_type: queued ? "plan" : "task",
          row_id: row.assignment_id || row.cycle_count_id,
          ...hideQty(showQty, row, ["variance_qty", "abs_variance", "variance_value", "abs_variance_value"]),
          show_system_qty: showQty,
          plan_type: COUNT_TYPE_LABELS[row.count_type] || row.count_type,
          scope_type: scopeType,
          scope_summary: scopeType === "ITEM" ? scopeSummary(item_from, item_to) : scopeSummary(bin_from, bin_to),
          next_round: queued ? min_round + 1 : null,
          mixed_rounds: min_round !== max_round,
        };
      }),
      summary: summarizeRecountQueue(summary.rows),
      pagination: pagination(page, limit, total),
    });
  } catch (error) {
    return sendError(res, error, "Failed to load the recount queue.");
  }
};

exports.getRecountQueueOptions = async (req, res) => {
  try {
    const { rows } = await pool.query(
      `${RECOUNT_QUEUE_SQL}
       SELECT DISTINCT q.warehouse_id, q.warehouse_code, q.warehouse_name
       FROM queue q
       WHERE q.queue_status = ANY($5)
       ORDER BY q.warehouse_name`,
      recountQueueValues()
    );
    return res.json({
      success: true,
      data: { statuses: RECOUNT_QUEUE_STATUSES, severities: RECOUNT_SEVERITIES, warehouses: rows },
    });
  } catch (error) {
    return sendError(res, error, "Failed to load the recount queue filters.");
  }
};

const hideQty = (show, line, keys) => (show ? line : { ...line, ...Object.fromEntries(keys.map((key) => [key, null])) });

exports.getRecountPlan = async (req, res) => {
  try {
    const planId = requireUuidParam(req.params.id, "plan");
    const { rows: plans } = await pool.query(
      `SELECT h.cycle_count_id, h.count_number, h.count_type, h.count_mode, h.count_status, h.plan_date::text AS plan_date,
              h.warehouse_id, w.warehouse_code, w.warehouse_name, h.tolerance_percent::float8 AS tolerance_percent,
              h.high_value_threshold::float8 AS high_value_threshold, h.recount_enabled, h.max_recount_rounds,
              GREATEST(CURRENT_DATE, h.plan_date)::text AS min_due_date
       FROM cycle_count_hdr h
       JOIN warehouses w ON w.warehouse_id = h.warehouse_id
       WHERE h.cycle_count_id = $1`,
      [planId]
    );
    if (!plans.length) {
      throw new AppError(404, "Count plan not found.");
    }
    const plan = plans[0];
    const [lines, counters, scopeTypes, assignedType, isCounter] = await Promise.all([
      pool.query(
        `SELECT d.cycle_count_dtl_id, b.bin_code, z.zone_name, i.item_code, i.item_name, d.uom, d.batch_number,
                d.system_qty::float8 AS system_qty, d.counted_qty::float8 AS counted_qty,
                d.variance_qty::float8 AS variance_qty, d.variance_percent::float8 AS variance_percent,
                d.variance_value::float8 AS variance_value, d.recount_required, d.recount_round, d.count_status,
                d.counted_by, cb.name AS counted_by_name, d.counted_at,
                COALESCE(lt.assignment_status IN (${OPEN_TASK_SQL}), false) AS in_open_task
         FROM cycle_count_dtl d
         JOIN warehouse_bins b ON b.bin_id = d.bin_id
         ${BIN_LOCATION_JOINS}
         JOIN items i ON i.id = d.item_id
         LEFT JOIN user_master cb ON cb.id = d.counted_by
         LEFT JOIN cycle_count_task_assignments lt ON lt.assignment_id = d.assignment_id
         WHERE d.cycle_count_id = $1 AND d.count_status IN ('Counted', 'Recounted')
         ORDER BY d.recount_required DESC, ABS(COALESCE(d.variance_value, 0)) DESC, b.bin_code, i.item_code`,
        [planId]
      ),
      pool.query(
        `SELECT id, employee_id, name, role FROM user_master
         WHERE role = ANY($1) AND COALESCE(status, 'Active') = 'Active'
         ORDER BY name`,
        [rolesWith(req.permissionMap, "count")]
      ),
      getScopeTypes(pool, planId),
      getAssignedType(pool, plan),
      isPlanCounter(pool, planId, req.user.id),
    ]);

    const canRecount = isAllowedAction("recount", plan.count_status) && plan.recount_enabled;
    const showQty = canSeeSystemQty(plan, { permissions: req.permissions, isCounter });
    const firstCounters = new Set(lines.rows.map((line) => line.counted_by));
    const data = lines.rows.map(({ in_open_task, ...line }) => {
      const selectable = canRecount && !in_open_task && line.recount_round < plan.max_recount_rounds;
      const severity = recountSeverity({
        varianceQty: line.variance_qty,
        variancePercent: line.variance_percent,
        varianceValue: line.variance_value,
      }, plan);
      return {
        ...hideQty(showQty, line, ["system_qty", "variance_qty", "variance_percent", "variance_value"]),
        severity,
        due: selectable && line.recount_required,
        selectable,
        next_round: selectable ? line.recount_round + 1 : null,
      };
    });

    return res.json({
      success: true,
      data: {
        plan: {
          ...plan,
          plan_type: COUNT_TYPE_LABELS[plan.count_type] || plan.count_type,
          scope_type: defaultAssignmentType({ existingType: assignedType, scopeTypes }),
          can_recount: canRecount,
          show_system_qty: showQty,
          due_lines: data.filter((line) => line.due).length,
        },
        lines: data,
        counters: counters.rows.map((counter) => ({ ...counter, is_first_counter: firstCounters.has(counter.id) })),
      },
    });
  } catch (error) {
    return sendError(res, error, "Failed to load the plan's recount lines.");
  }
};

exports.getRecountTask = async (req, res) => {
  try {
    const assignmentId = requireUuidParam(req.params.assignmentId, "task");
    const { rows: tasks } = await pool.query(
      `SELECT t.assignment_id, t.task_number, t.cycle_count_id, t.recount_round, t.assignment_type, t.assignment_status,
              t.due_date::text AS due_date, t.remarks, t.counter_remarks, t.assigned_user_id, u.name AS assignee_name,
              u.employee_id AS assignee_employee_id, t.assigned_at, t.started_at, t.completed_at,
              h.count_number, h.count_type, h.count_mode, h.count_status, h.warehouse_id, w.warehouse_code, w.warehouse_name,
              h.tolerance_percent::float8 AS tolerance_percent, h.high_value_threshold::float8 AS high_value_threshold,
              h.max_recount_rounds
       FROM cycle_count_task_assignments t
       JOIN cycle_count_hdr h ON h.cycle_count_id = t.cycle_count_id
       JOIN warehouses w ON w.warehouse_id = h.warehouse_id
       JOIN user_master u ON u.id = t.assigned_user_id
       WHERE t.assignment_id = $1 AND t.recount_round > 0`,
      [assignmentId]
    );
    if (!tasks.length) {
      throw new AppError(404, "Recount task not found.");
    }
    const task = tasks[0];
    const [lines, isCounter] = await Promise.all([
      pool.query(
        `SELECT d.cycle_count_dtl_id, b.bin_code, z.zone_name, i.item_code, i.item_name, d.uom, d.batch_number,
                d.system_qty::float8 AS system_qty, x.previous_qty::float8 AS previous_qty, x.recount_qty::float8 AS recount_qty,
                ru.name AS recount_by_name, x.recount_at, d.count_status, fu.name AS first_counter_name,
                v.var_qty::float8 AS variance_qty, v.var_pct::float8 AS variance_percent, v.var_value::float8 AS variance_value
         FROM cycle_count_recounts x
         ${SENT_LINE_JOINS}
         CROSS JOIN LATERAL (SELECT ${SENT_LINE_COLUMNS}) v
         JOIN warehouse_bins b ON b.bin_id = d.bin_id
         ${BIN_LOCATION_JOINS}
         JOIN items i ON i.id = d.item_id
         LEFT JOIN user_master ru ON ru.id = x.recount_by
         LEFT JOIN user_master fu ON fu.id = v.first_counter_id
         WHERE x.assignment_id = $1 AND x.recount_round = $2
         ORDER BY b.bin_code, i.item_code`,
        [assignmentId, task.recount_round]
      ),
      isPlanCounter(pool, task.cycle_count_id, req.user.id),
    ]);

    const showQty = canSeeSystemQty(task, { permissions: req.permissions, isCounter });
    return res.json({
      success: true,
      data: {
        task: {
          ...task,
          plan_type: COUNT_TYPE_LABELS[task.count_type] || task.count_type,
          queue_status: recountQueueStatus(task.assignment_status, task.count_status),
          show_system_qty: showQty,
        },
        lines: lines.rows.map((line) => ({
          ...hideQty(showQty, line, ["system_qty", "previous_qty", "recount_qty", "variance_qty", "variance_percent", "variance_value"]),
          severity: recountSeverity({
            varianceQty: line.variance_qty,
            variancePercent: line.variance_percent,
            varianceValue: line.variance_value,
          }, task),
        })),
      },
    });
  } catch (error) {
    return sendError(res, error, "Failed to load the recount task.");
  }
};

exports.createRecount = async (req, res) => {
  try {
    const body = req.body || {};
    const lineIds = uniqueUuids(body.line_ids, MAX_BATCH_LINES);
    if (!lineIds.length) {
      throw new AppError(400, "Select at least one line to recount.");
    }

    const result = await withTransaction(async (client) => {
      const plan = await lockPlan(client, req.params.id);
      const nextStatus = assertTransition("recount", plan.count_status);
      if (!plan.recount_enabled) {
        throw new AppError(409, "Recount is turned off for this plan.");
      }
      const counter = await getActiveCounter(client, body.assigned_user_id, rolesWith(req.permissionMap, "count"));
      const dueDate = parseDueDate(body.due_date);
      await assertDueDateForPlan(client, plan, dueDate);
      const remarks = cleanText(body.remarks, 500);
      const allowReassign = parseBoolean(body.allow_reassign, true);
      if (allowReassign === undefined) {
        throw new AppError(400, "Allow reassign must be true or false.");
      }
      const type = defaultAssignmentType({
        existingType: await getAssignedType(client, plan),
        scopeTypes: await getScopeTypes(client, plan.cycle_count_id),
      });

      const { rows: lines } = await client.query(
        `SELECT d.cycle_count_dtl_id, d.count_status, d.recount_round, d.counted_qty, d.counted_by,
                EXISTS (SELECT 1 FROM cycle_count_task_assignments t
                        WHERE t.assignment_id = d.assignment_id AND t.assignment_status IN (${OPEN_TASK_SQL})) AS in_open_task
         FROM cycle_count_dtl d
         WHERE d.cycle_count_dtl_id = ANY($1::uuid[]) AND d.cycle_count_id = $2
         FOR UPDATE OF d`,
        [lineIds, plan.cycle_count_id]
      );
      if (lines.length !== lineIds.length) {
        throw new AppError(400, "Some lines are not part of this plan.");
      }
      if (lines.some((line) => ![LINE_STATUS.COUNTED, LINE_STATUS.RECOUNTED].includes(line.count_status))) {
        throw new AppError(409, "Only counted lines can be sent for recount.");
      }
      if (lines.some((line) => line.in_open_task)) {
        throw new AppError(409, "Some lines are still in an open count task. Send them for recount after that task is submitted.");
      }
      const rounds = new Set(lines.map((line) => line.recount_round + 1));
      if (rounds.size > 1) {
        throw new AppError(400, "Select lines from the same recount round.");
      }
      const round = [...rounds][0];
      if (round > plan.max_recount_rounds) {
        throw new AppError(409, `These lines already used all ${plan.max_recount_rounds} recount round(s).`);
      }

      const { rows: tasks } = await client.query(
        `INSERT INTO cycle_count_task_assignments
           (cycle_count_id, assigned_user_id, assignment_type, recount_round, assignment_status,
            due_date, remarks, assigned_by, assigned_at, allow_reassign)
         VALUES ($1, $2, $7, $3, 'Assigned', $4, $5, $6, CURRENT_TIMESTAMP, $8)
         ON CONFLICT (cycle_count_id, assigned_user_id, recount_round) DO UPDATE SET
           assignment_status = CASE cycle_count_task_assignments.assignment_status
             WHEN 'Cancelled' THEN 'Assigned'
             WHEN 'Submitted' THEN 'In Progress'
             ELSE cycle_count_task_assignments.assignment_status
           END,
           completed_at = NULL,
           due_date = COALESCE(EXCLUDED.due_date, cycle_count_task_assignments.due_date),
           remarks = COALESCE(EXCLUDED.remarks, cycle_count_task_assignments.remarks),
           assigned_by = EXCLUDED.assigned_by,
           allow_reassign = EXCLUDED.allow_reassign,
           updated_at = CURRENT_TIMESTAMP
         RETURNING assignment_id, task_number, assignment_type`,
        [plan.cycle_count_id, counter.id, round, dueDate, remarks, req.user.id, type, allowReassign]
      );
      const assignmentId = tasks[0].assignment_id;
      const taskNumber = await ensureTaskNumber(client, tasks[0]);

      await client.query(
        `INSERT INTO cycle_count_recounts (cycle_count_dtl_id, recount_round, assignment_id, previous_qty)
         SELECT d.cycle_count_dtl_id, $2, $3, d.counted_qty
         FROM cycle_count_dtl d
         WHERE d.cycle_count_dtl_id = ANY($1::uuid[])`,
        [lineIds, round, assignmentId]
      );
      await client.query(
        `UPDATE cycle_count_dtl SET
           count_status = 'Recount', recount_round = $2, assignment_id = $3,
           reconciliation_action = NULL, final_qty = NULL, reconciled_by = NULL, reconciled_at = NULL,
           updated_at = CURRENT_TIMESTAMP
         WHERE cycle_count_dtl_id = ANY($1::uuid[])`,
        [lineIds, round, assignmentId]
      );
      if (plan.count_status !== nextStatus) {
        await client.query(
          `UPDATE cycle_count_hdr SET count_status = $2, reconciled_at = NULL, reconciled_by = NULL, updated_at = CURRENT_TIMESTAMP
           WHERE cycle_count_id = $1`,
          [plan.cycle_count_id, nextStatus]
        );
      }

      await insertHistory(client, {
        plan,
        action: "RECOUNT_ASSIGNED",
        previousStatus: plan.count_status,
        newStatus: nextStatus,
        remarks,
        details: { assignment_id: assignmentId, counter: counter.name, round, lines: lineIds.length },
        user: req.user,
      });
      return {
        counter,
        assignmentId,
        taskNumber,
        type: tasks[0].assignment_type,
        round,
        lines: lineIds.length,
        sameCounter: lines.some((line) => line.counted_by === counter.id),
      };
    });

    const warning = result.sameCounter ? " Tip: a different counter is recommended for recounts." : "";
    return res.status(201).json({
      success: true,
      message: `${result.lines} line(s) sent to ${result.counter.name} for recount round ${result.round}.${warning}`,
      data: {
        assignment_id: result.assignmentId,
        task_number: result.taskNumber,
        assignment_type: result.type,
        round: result.round,
        lines: result.lines,
        same_counter: result.sameCounter,
      },
    });
  } catch (error) {
    return sendError(res, error, "Failed to create the recount.");
  }
};
