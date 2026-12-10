const {
  PLAN_STATUS,
  PLAN_STATUSES,
  APPROVAL_STATUS,
  COUNT_TYPES,
  COUNT_MODES,
  FREQUENCIES,
  SCOPE_TYPES,
  ASSIGNMENT_TYPES,
  COUNT_METHODS,
  RECONCILIATION_ACTIONS,
  APPROVAL_DECISIONS,
  COUNTING_STATUSES,
  ASSIGNABLE_STATUSES,
  MAX_MONEY,
  AppError,
  rolesWith,
  assertTransition,
  actionsFor,
  canSeeSystemQty,
  accuracyPercent,
  assignStatusFor,
  defaultAssignmentType,
  includeEmptyBinsDefault,
  isReleaseWithoutStockRefused,
  countTypesMatching,
  planPrefix,
  formatPlanNumber,
  isUuid,
  isBlank,
  isValidDate,
  cleanText,
  parseBoolean,
  parsePaging,
  pagination,
} = require("../utils/cycleCountRules");
const {
  pool,
  sendError,
  withTransaction,
  requireUuidParam,
  lockPlan,
  getPlan,
  insertHistory,
  getEffectiveSettings,
  getScopeTypes,
  isPlanCounter,
  BIN_LOCATION_JOINS,
  LOCATION_SCOPE_FILTER,
  ITEM_SCOPE_FILTER,
  UNIT_COST_JOIN,
  likePattern,
} = require("../utils/cycleCountDb");
const { isBinLockActive, getLockedBins, countPlanLockedBins } = require("../utils/cycleCountBinLock");

const MAX_SCOPE_LINES = 200;

exports.getMe = (req, res) =>
  res.json({
    success: true,
    data: { ...req.user, permissions: req.permissions },
  });

exports.getOptions = async (req, res) => {
  try {
    const { rows: reasons } = await pool.query(
      `SELECT reason_code AS code, reason_name AS name
       FROM cycle_count_reason_codes
       WHERE is_active
       ORDER BY sort_order, reason_name`
    );
    return res.json({
      success: true,
      data: {
        planStatuses: PLAN_STATUSES,
        approvalStatuses: Object.values(APPROVAL_STATUS),
        countTypes: COUNT_TYPES,
        countModes: COUNT_MODES,
        frequencies: FREQUENCIES,
        scopeTypes: SCOPE_TYPES,
        assignmentTypes: ASSIGNMENT_TYPES,
        countMethods: COUNT_METHODS,
        reconciliationActions: RECONCILIATION_ACTIONS,
        approvalDecisions: APPROVAL_DECISIONS,
        varianceReasons: reasons,
      },
    });
  } catch (error) {
    return sendError(res, error, "Failed to load options.");
  }
};

// ======================================================
// LOOKUPS
// ======================================================

exports.getWarehouses = async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT warehouse_id, warehouse_code, warehouse_name, city
       FROM warehouses
       WHERE status = 'Active'
       ORDER BY warehouse_name`
    );
    return res.json({ success: true, data: rows });
  } catch (error) {
    return sendError(res, error, "Failed to load warehouses.");
  }
};

exports.getZones = async (req, res) => {
  try {
    const warehouseId = requireUuidParam(req.query.warehouse_id, "warehouse");
    const { rows } = await pool.query(
      `SELECT zone_id, zone_name, zone_type::text AS zone_type
       FROM warehouse_zones
       WHERE warehouse_id = $1
       ORDER BY zone_name`,
      [warehouseId]
    );
    return res.json({ success: true, data: rows });
  } catch (error) {
    return sendError(res, error, "Failed to load zones.");
  }
};

exports.getRacks = async (req, res) => {
  try {
    const zoneId = requireUuidParam(req.query.zone_id, "zone");
    const { rows } = await pool.query(
      `SELECT r.rack_id, r.rack_name, a.aisle_name
       FROM warehouse_racks r
       JOIN warehouse_aisles a ON a.aisle_id = r.aisle_id
       WHERE a.zone_id = $1
       ORDER BY a.aisle_name, r.rack_name`,
      [zoneId]
    );
    return res.json({ success: true, data: rows });
  } catch (error) {
    return sendError(res, error, "Failed to load racks.");
  }
};

exports.getBins = async (req, res) => {
  try {
    const warehouseId = requireUuidParam(req.query.warehouse_id, "warehouse");
    const { page, limit, offset } = parsePaging(req.query, 50, 100);
    const values = [warehouseId];
    const conditions = ["z.warehouse_id = $1"];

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

    values.push(limit, offset);
    const { rows } = await pool.query(
      `SELECT b.bin_id, b.bin_code, b.status::text AS status, r.rack_name, z.zone_name,
              COUNT(*) OVER ()::int AS total_count
       FROM warehouse_bins b
       ${BIN_LOCATION_JOINS}
       WHERE ${conditions.join(" AND ")}
       ORDER BY b.bin_code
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
    return sendError(res, error, "Failed to load bins.");
  }
};

exports.getItems = async (req, res) => {
  try {
    const values = [];
    const conditions = ["COALESCE(i.status, 'Active') = 'Active'"];

    if (!isBlank(req.query.search)) {
      values.push(likePattern(req.query.search));
      conditions.push(
        `(i.item_code ILIKE $${values.length} OR i.item_name ILIKE $${values.length} OR i.barcode ILIKE $${values.length})`
      );
    }
    if (!isBlank(req.query.category)) {
      values.push(String(req.query.category).slice(0, 100));
      conditions.push(`i.category = $${values.length}`);
    }

    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 20, 1), 50);
    values.push(limit);
    const { rows } = await pool.query(
      `SELECT i.id AS item_id, i.item_code, i.item_name, i.category, i.uom, i.barcode
       FROM items i
       WHERE ${conditions.join(" AND ")}
       ORDER BY i.item_name
       LIMIT $${values.length}`,
      values
    );
    return res.json({ success: true, data: rows });
  } catch (error) {
    return sendError(res, error, "Failed to load items.");
  }
};

exports.getCategories = async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT DISTINCT category
       FROM items
       WHERE category IS NOT NULL AND btrim(category) <> '' AND COALESCE(status, 'Active') = 'Active'
       ORDER BY category`
    );
    return res.json({ success: true, data: rows.map((row) => row.category) });
  } catch (error) {
    return sendError(res, error, "Failed to load categories.");
  }
};

exports.getCounters = async (req, res) => {
  try {
    const counterRoles = rolesWith(req.permissionMap, "count");
    const values = [counterRoles];
    const conditions = ["role = ANY($1)", "COALESCE(status, 'Active') = 'Active'"];

    if (counterRoles.includes(req.query.role)) {
      values.push(req.query.role);
      conditions.push(`role = $${values.length}`);
    }
    if (!isBlank(req.query.search)) {
      values.push(likePattern(req.query.search));
      conditions.push(
        `(name ILIKE $${values.length} OR employee_id ILIKE $${values.length} OR phone ILIKE $${values.length})`
      );
    }

    const [counters, roles] = await Promise.all([
      pool.query(
        `SELECT id, employee_id, name, role, department, phone
         FROM user_master
         WHERE ${conditions.join(" AND ")}
         ORDER BY name`,
        values
      ),
      pool.query(
        `SELECT DISTINCT role
         FROM user_master
         WHERE role = ANY($1) AND COALESCE(status, 'Active') = 'Active'
         ORDER BY role`,
        [counterRoles]
      ),
    ]);
    return res.json({ success: true, data: counters.rows, roles: roles.rows.map((row) => row.role) });
  } catch (error) {
    return sendError(res, error, "Failed to load counters.");
  }
};

exports.getLockedBins = async (req, res) => {
  try {
    const rows = await getLockedBins(pool, { warehouseId: req.query.warehouse_id, binIds: req.query.bin_ids });
    return res.json({ success: true, data: rows });
  } catch (error) {
    return sendError(res, error, "Failed to load locked bins.");
  }
};

// ======================================================
// PLAN INPUT
// ======================================================

const parseScope = (rawScope) => {
  if (!Array.isArray(rawScope) || rawScope.length === 0) {
    throw new AppError(400, "Add at least one scope line (bin area, item or category).");
  }
  if (rawScope.length > MAX_SCOPE_LINES) {
    throw new AppError(400, `A plan can have at most ${MAX_SCOPE_LINES} scope lines.`);
  }

  const seen = new Set();
  const scope = [];

  rawScope.forEach((row, index) => {
    const line = index + 1;
    const type = row && row.scope_type;
    if (!SCOPE_TYPES.includes(type)) {
      throw new AppError(400, `Scope line ${line}: choose Bin, Item or Category.`);
    }

    const entry = { scope_type: type, zone_id: null, rack_id: null, bin_id: null, item_id: null, category: null };

    if (type === "BIN") {
      if (!isUuid(row.zone_id)) {
        throw new AppError(400, `Scope line ${line}: zone is required.`);
      }
      entry.zone_id = row.zone_id;
      entry.rack_id = isUuid(row.rack_id) ? row.rack_id : null;
      entry.bin_id = isUuid(row.bin_id) ? row.bin_id : null;
    } else if (type === "ITEM") {
      if (!isUuid(row.item_id)) {
        throw new AppError(400, `Scope line ${line}: item is required.`);
      }
      entry.item_id = row.item_id;
    } else {
      entry.category = cleanText(row.category, 100);
      if (!entry.category) {
        throw new AppError(400, `Scope line ${line}: category is required.`);
      }
    }

    const key = [type, entry.zone_id, entry.rack_id, entry.bin_id, entry.item_id, entry.category].join("|");
    if (!seen.has(key)) {
      seen.add(key);
      scope.push(entry);
    }
  });

  return scope;
};

const parsePlanInput = (body, settings) => {
  if (!COUNT_TYPES.includes(body.count_type)) {
    throw new AppError(400, "Plan type must be Cycle or Physical.");
  }
  if (!isUuid(body.warehouse_id)) {
    throw new AppError(400, "Warehouse is required.");
  }
  if (!isValidDate(body.plan_date)) {
    throw new AppError(400, "Plan date is required.");
  }

  let frequency = isBlank(body.frequency) ? null : body.frequency;
  if (body.frequency === undefined) {
    frequency = body.count_type === "Cycle" ? settings.default_frequency || null : null;
  }
  if (frequency && !FREQUENCIES.includes(frequency)) {
    throw new AppError(400, "Frequency must be Daily, Weekly or Monthly.");
  }
  if (frequency && body.count_type !== "Cycle") {
    throw new AppError(400, "Frequency applies to Cycle Count plans only.");
  }

  const countMode = isBlank(body.count_mode) ? settings.default_count_mode : body.count_mode;
  if (!COUNT_MODES.includes(countMode)) {
    throw new AppError(400, "Count mode must be Blind or Non-blind.");
  }

  const includeBlocked = parseBoolean(body.include_blocked_stock, settings.default_include_blocked);
  const includeExpired = parseBoolean(body.include_expired_stock, settings.default_include_expired);
  const recountEnabled = parseBoolean(body.recount_enabled, true);
  if ([includeBlocked, includeExpired, recountEnabled].includes(undefined)) {
    throw new AppError(400, "Include and recount options must be true or false.");
  }
  const freezeMovements = parseBoolean(body.freeze_movements, settings.default_freeze_movements);
  if (freezeMovements === undefined) {
    throw new AppError(400, "Freeze movements must be true or false.");
  }

  const tolerance = isBlank(body.tolerance_percent) ? settings.tolerance_percent : Number(body.tolerance_percent);
  if (!Number.isFinite(tolerance) || tolerance < 0 || tolerance > 100) {
    throw new AppError(400, "Tolerance must be between 0 and 100 %.");
  }

  const highValue = isBlank(body.high_value_threshold) ? settings.high_value_threshold : Number(body.high_value_threshold);
  if (!Number.isFinite(highValue) || highValue < 0 || highValue > MAX_MONEY) {
    throw new AppError(400, "High value threshold must be 0 or more.");
  }

  const maxRounds = isBlank(body.max_recount_rounds) ? settings.max_recount_rounds : Number(body.max_recount_rounds);
  if (!Number.isInteger(maxRounds) || maxRounds < 0 || maxRounds > 2) {
    throw new AppError(400, "Maximum recount rounds must be 0, 1 or 2.");
  }

  return {
    header: {
      count_type: body.count_type,
      warehouse_id: body.warehouse_id,
      plan_date: body.plan_date,
      frequency,
      count_mode: countMode,
      include_blocked_stock: includeBlocked,
      include_expired_stock: includeExpired,
      tolerance_percent: tolerance,
      high_value_threshold: highValue,
      recount_enabled: recountEnabled,
      max_recount_rounds: recountEnabled ? maxRounds : 0,
      freeze_movements: freezeMovements,
      remarks: cleanText(body.remarks, 1000),
    },
    scope: body.count_type === "Physical" ? [] : parseScope(body.scope),
  };
};

const validatePlanReferences = async (client, header, scope) => {
  const { rows: checks } = await client.query(
    `SELECT
       (SELECT status::text FROM warehouses WHERE warehouse_id = $1) AS warehouse_status,
       $2::date >= CURRENT_DATE AS date_ok`,
    [header.warehouse_id, header.plan_date]
  );
  if (checks[0].warehouse_status !== "Active") {
    throw new AppError(400, "Select an active warehouse.");
  }
  if (!checks[0].date_ok) {
    throw new AppError(400, "Plan date cannot be in the past.");
  }

  const bins = scope.filter((row) => row.scope_type === "BIN");
  if (bins.length) {
    const { rows } = await client.query(
      `SELECT v.idx
       FROM unnest($1::uuid[], $2::uuid[], $3::uuid[]) WITH ORDINALITY AS v(zone_id, rack_id, bin_id, idx)
       WHERE NOT EXISTS (
         SELECT 1
         FROM warehouse_zones z
         LEFT JOIN warehouse_aisles a ON a.zone_id = z.zone_id
         LEFT JOIN warehouse_racks r ON r.aisle_id = a.aisle_id
         LEFT JOIN warehouse_bins b ON b.rack_id = r.rack_id
         WHERE z.zone_id = v.zone_id
           AND z.warehouse_id = $4
           AND (v.rack_id IS NULL OR r.rack_id = v.rack_id)
           AND (v.bin_id IS NULL OR b.bin_id = v.bin_id)
       )
       LIMIT 1`,
      [bins.map((row) => row.zone_id), bins.map((row) => row.rack_id), bins.map((row) => row.bin_id), header.warehouse_id]
    );
    if (rows.length) {
      throw new AppError(400, "A bin scope line does not belong to the selected warehouse.");
    }
  }

  const itemIds = scope.filter((row) => row.scope_type === "ITEM").map((row) => row.item_id);
  if (itemIds.length) {
    const { rows } = await client.query(
      `SELECT COUNT(*)::int AS found FROM items WHERE id = ANY($1::uuid[]) AND COALESCE(status, 'Active') = 'Active'`,
      [itemIds]
    );
    if (rows[0].found !== new Set(itemIds).size) {
      throw new AppError(400, "One or more scope items are not active.");
    }
  }

  const categories = scope.filter((row) => row.scope_type === "CATEGORY").map((row) => row.category);
  if (categories.length) {
    const { rows } = await client.query(
      `SELECT COUNT(DISTINCT category)::int AS found FROM items WHERE category = ANY($1::text[])`,
      [categories]
    );
    if (rows[0].found !== new Set(categories).size) {
      throw new AppError(400, "One or more scope categories do not exist.");
    }
  }
};

const insertScope = async (client, planId, countType, scope) => {
  if (countType === "Physical") {
    await client.query(
      `INSERT INTO cycle_count_scope (cycle_count_id, scope_type) VALUES ($1, 'WAREHOUSE')`,
      [planId]
    );
    return;
  }

  await client.query(
    `INSERT INTO cycle_count_scope (cycle_count_id, scope_type, zone_id, rack_id, bin_id, item_id, category)
     SELECT $1, v.scope_type, v.zone_id, v.rack_id, v.bin_id, v.item_id, v.category
     FROM unnest($2::text[], $3::uuid[], $4::uuid[], $5::uuid[], $6::uuid[], $7::text[])
       AS v(scope_type, zone_id, rack_id, bin_id, item_id, category)`,
    [
      planId,
      scope.map((row) => row.scope_type),
      scope.map((row) => row.zone_id),
      scope.map((row) => row.rack_id),
      scope.map((row) => row.bin_id),
      scope.map((row) => row.item_id),
      scope.map((row) => row.category),
    ]
  );
};

const nextPlanNumber = async (client, countType) => {
  const prefix = planPrefix(countType);
  const { rows } = await client.query(
    `INSERT INTO cycle_count_number_counters (prefix, year, last_seq)
     VALUES ($1, EXTRACT(YEAR FROM CURRENT_DATE)::smallint, 1)
     ON CONFLICT (prefix, year) DO UPDATE SET last_seq = cycle_count_number_counters.last_seq + 1
     RETURNING year, last_seq`,
    [prefix]
  );
  return formatPlanNumber(prefix, rows[0].year, rows[0].last_seq);
};

// ======================================================
// PLANS: CREATE / UPDATE / DELETE
// ======================================================

exports.createPlan = async (req, res) => {
  try {
    const body = req.body || {};
    const plan = await withTransaction(async (client) => {
      const settings = await getEffectiveSettings(client, body.warehouse_id);
      const { header, scope } = parsePlanInput(body, settings);
      await validatePlanReferences(client, header, scope);
      const countNumber = await nextPlanNumber(client, header.count_type);

      const { rows } = await client.query(
        `INSERT INTO cycle_count_hdr
           (count_number, warehouse_id, count_type, count_status, plan_date, frequency, count_mode,
            include_blocked_stock, include_expired_stock, tolerance_percent, high_value_threshold,
            recount_enabled, max_recount_rounds, remarks, created_by, freeze_movements)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
         RETURNING *`,
        [
          countNumber,
          header.warehouse_id,
          header.count_type,
          PLAN_STATUS.DRAFT,
          header.plan_date,
          header.frequency,
          header.count_mode,
          header.include_blocked_stock,
          header.include_expired_stock,
          header.tolerance_percent,
          header.high_value_threshold,
          header.recount_enabled,
          header.max_recount_rounds,
          header.remarks,
          req.user.id,
          header.freeze_movements,
        ]
      );

      await insertScope(client, rows[0].cycle_count_id, header.count_type, scope);
      await insertHistory(client, {
        plan: rows[0],
        action: "CREATED",
        newStatus: PLAN_STATUS.DRAFT,
        details: { scope_lines: scope.length },
        user: req.user,
      });
      return rows[0];
    });

    return res.status(201).json({
      success: true,
      message: `Count plan ${plan.count_number} created.`,
      data: { cycle_count_id: plan.cycle_count_id, count_number: plan.count_number },
    });
  } catch (error) {
    return sendError(res, error, "Failed to create the count plan.");
  }
};

exports.updatePlan = async (req, res) => {
  try {
    const body = req.body || {};
    const plan = await withTransaction(async (client) => {
      const current = await lockPlan(client, req.params.id);
      assertTransition("edit", current.count_status);
      if (body.count_type !== current.count_type) {
        throw new AppError(400, "Plan type cannot be changed. Create a new plan instead.");
      }

      const settings = await getEffectiveSettings(client, body.warehouse_id);
      const { header, scope } = parsePlanInput(body, settings);
      await validatePlanReferences(client, header, scope);

      const { rows } = await client.query(
        `UPDATE cycle_count_hdr SET
           warehouse_id = $2, plan_date = $3, frequency = $4, count_mode = $5,
           include_blocked_stock = $6, include_expired_stock = $7, tolerance_percent = $8,
           high_value_threshold = $9, recount_enabled = $10, max_recount_rounds = $11,
           remarks = $12, freeze_movements = $13, updated_at = CURRENT_TIMESTAMP
         WHERE cycle_count_id = $1
         RETURNING *`,
        [
          current.cycle_count_id,
          header.warehouse_id,
          header.plan_date,
          header.frequency,
          header.count_mode,
          header.include_blocked_stock,
          header.include_expired_stock,
          header.tolerance_percent,
          header.high_value_threshold,
          header.recount_enabled,
          header.max_recount_rounds,
          header.remarks,
          header.freeze_movements,
        ]
      );

      await client.query("DELETE FROM cycle_count_scope WHERE cycle_count_id = $1", [current.cycle_count_id]);
      await insertScope(client, current.cycle_count_id, header.count_type, scope);
      await insertHistory(client, {
        plan: rows[0],
        action: "UPDATED",
        previousStatus: current.count_status,
        newStatus: current.count_status,
        details: { scope_lines: scope.length },
        user: req.user,
      });
      return rows[0];
    });

    return res.json({
      success: true,
      message: `Count plan ${plan.count_number} updated.`,
      data: { cycle_count_id: plan.cycle_count_id, count_number: plan.count_number },
    });
  } catch (error) {
    return sendError(res, error, "Failed to update the count plan.");
  }
};

exports.deletePlan = async (req, res) => {
  try {
    const plan = await withTransaction(async (client) => {
      const current = await lockPlan(client, req.params.id);
      assertTransition("delete", current.count_status);
      await insertHistory(client, {
        plan: current,
        action: "DELETED",
        previousStatus: current.count_status,
        user: req.user,
      });
      await client.query("DELETE FROM cycle_count_hdr WHERE cycle_count_id = $1", [current.cycle_count_id]);
      return current;
    });

    return res.json({ success: true, message: `Draft plan ${plan.count_number} deleted.` });
  } catch (error) {
    return sendError(res, error, "Failed to delete the count plan.");
  }
};

// ======================================================
// PLANS: RELEASE / CLOSE
// ======================================================

exports.releasePlan = async (req, res) => {
  try {
    const result = await withTransaction(async (client) => {
      const current = await lockPlan(client, req.params.id);
      const nextStatus = assertTransition("release", current.count_status);

      const { rows: warehouse } = await client.query(
        "SELECT warehouse_name, status::text AS status FROM warehouses WHERE warehouse_id = $1",
        [current.warehouse_id]
      );
      if (!warehouse.length || warehouse[0].status !== "Active") {
        throw new AppError(409, "The warehouse is not active. Edit the plan before releasing.");
      }

      const { rowCount: lines } = await client.query(
        `INSERT INTO cycle_count_dtl
           (cycle_count_id, warehouse_id, item_id, bin_id, batch_number, system_qty, uom, unit_cost,
            stock_status, expiry_date, count_status)
         SELECT h.cycle_count_id, h.warehouse_id, st.item_id, st.bin_id, st.batch, st.qty,
                left(COALESCE(NULLIF(st.uom, ''), i.uom), 20), cost.unit_cost,
                CASE
                  WHEN b.status = 'Blocked' THEN 'Blocked'
                  WHEN st.expiry < h.plan_date THEN 'Expired'
                  ELSE 'Normal'
                END,
                st.expiry, 'Pending'
         FROM cycle_count_hdr h
         JOIN inventory_bin_stock st ON st.warehouse_id = h.warehouse_id
         JOIN warehouse_bins b ON b.bin_id = st.bin_id
         ${BIN_LOCATION_JOINS}
         JOIN items i ON i.id = st.item_id
         ${UNIT_COST_JOIN}
         WHERE h.cycle_count_id = $1
           AND st.qty > 0
           AND (h.include_blocked_stock OR b.status IS DISTINCT FROM 'Blocked')
           AND (h.include_expired_stock OR st.expiry IS NULL OR st.expiry >= h.plan_date)
           AND ${LOCATION_SCOPE_FILTER}
           AND ${ITEM_SCOPE_FILTER}`,
        [current.cycle_count_id]
      );

      const scopeTypes = await getScopeTypes(client, current.cycle_count_id);
      if (isReleaseWithoutStockRefused({ countType: current.count_type, scopeTypes, lines })) {
        throw new AppError(400, `No stock for this scope in ${warehouse[0].warehouse_name}; nothing to count.`);
      }

      const { rows } = await client.query(
        `UPDATE cycle_count_hdr h SET
           count_status = $2,
           total_bins = s.bins,
           total_items = s.items,
           released_at = CURRENT_TIMESTAMP,
           released_by = $3,
           updated_at = CURRENT_TIMESTAMP
         FROM (
           SELECT COUNT(*)::int AS lines, COUNT(DISTINCT bin_id)::int AS bins, COUNT(DISTINCT item_id)::int AS items
           FROM cycle_count_dtl WHERE cycle_count_id = $1
         ) s
         WHERE h.cycle_count_id = $1
         RETURNING h.*, s.lines`,
        [current.cycle_count_id, nextStatus, req.user.id]
      );

      const plan = rows[0];
      await insertHistory(client, {
        plan,
        action: "RELEASED",
        previousStatus: current.count_status,
        newStatus: nextStatus,
        details: { lines: plan.lines, bins: plan.total_bins, items: plan.total_items },
        user: req.user,
      });
      return plan;
    });

    const message = result.lines
      ? `Plan ${result.count_number} released with ${result.lines} count lines.`
      : `Plan ${result.count_number} released. No stock in scope yet, so counters will record what they find.`;
    return res.json({
      success: true,
      message,
      data: { cycle_count_id: result.cycle_count_id, lines: result.lines },
    });
  } catch (error) {
    return sendError(res, error, "Failed to release the count plan.");
  }
};

exports.closePlan = async (req, res) => {
  try {
    const remarks = cleanText(req.body && req.body.remarks, 1000);
    const plan = await withTransaction(async (client) => {
      const current = await lockPlan(client, req.params.id);
      const nextStatus = assertTransition("close", current.count_status);
      if (current.count_status !== PLAN_STATUS.POSTED && !remarks) {
        throw new AppError(400, "Remarks are required to close a plan that was not posted.");
      }

      await client.query(
        `UPDATE cycle_count_task_assignments
         SET assignment_status = 'Cancelled', updated_at = CURRENT_TIMESTAMP
         WHERE cycle_count_id = $1 AND assignment_status IN ('Assigned', 'In Progress')`,
        [current.cycle_count_id]
      );

      const { rows } = await client.query(
        `UPDATE cycle_count_hdr SET
           count_status = $2, closed_at = CURRENT_TIMESTAMP, closed_by = $3, updated_at = CURRENT_TIMESTAMP
         WHERE cycle_count_id = $1
         RETURNING *`,
        [current.cycle_count_id, nextStatus, req.user.id]
      );

      await insertHistory(client, {
        plan: rows[0],
        action: current.count_status === PLAN_STATUS.POSTED ? "CLOSED" : "CLOSED_WITHOUT_POSTING",
        previousStatus: current.count_status,
        newStatus: nextStatus,
        remarks,
        user: req.user,
      });
      return rows[0];
    });

    return res.json({ success: true, message: `Plan ${plan.count_number} closed.` });
  } catch (error) {
    return sendError(res, error, "Failed to close the count plan.");
  }
};

// ======================================================
// PLANS: READ
// ======================================================

const planListStats = (assignableParam) => `
  LEFT JOIN LATERAL (
    SELECT COUNT(*)::int AS line_count,
           COUNT(*) FILTER (WHERE d.counted_qty IS NOT NULL AND d.count_status <> 'Recount')::int AS counted_lines,
           COUNT(*) FILTER (WHERE d.counted_qty IS NOT NULL AND d.count_status <> 'Recount' AND d.variance_qty = 0)::int AS matched_lines,
           COUNT(*) FILTER (WHERE d.variance_qty <> 0)::int AS variance_lines,
           COUNT(*) FILTER (WHERE d.recount_required)::int AS breach_lines,
           COUNT(*) FILTER (WHERE d.recount_round = 0 AND d.assignment_id IS NULL)::int AS unassigned_lines,
           CASE WHEN COUNT(*) = 0 THEN NULL ELSE COUNT(DISTINCT d.item_id)::int END AS sku_count,
           COALESCE(SUM(d.variance_value), 0)::float8 AS net_variance_value,
           COALESCE(SUM(ABS(d.variance_value)), 0)::float8 AS abs_variance_value,
           SUM(d.variance_qty)::float8 AS variance_qty,
           SUM(d.variance_value)::float8 AS variance_value
    FROM cycle_count_dtl d
    WHERE d.cycle_count_id = h.cycle_count_id
  ) stats ON true
  LEFT JOIN LATERAL (
    SELECT COUNT(*) FILTER (WHERE t.recount_round = 0)::int AS counters,
           COUNT(*) FILTER (WHERE t.assignment_status IN ('Assigned', 'In Progress'))::int AS open_tasks,
           COALESCE(
             array_agg(tu.name ORDER BY tu.name) FILTER (WHERE t.recount_round = 0 AND tu.name IS NOT NULL),
             '{}'
           ) AS assigned_user_names
    FROM cycle_count_task_assignments t
    LEFT JOIN user_master tu ON tu.id = t.assigned_user_id
    WHERE t.cycle_count_id = h.cycle_count_id AND t.assignment_status <> 'Cancelled'
  ) tasks ON true
  LEFT JOIN LATERAL (
    SELECT COUNT(*)::int AS scope_count,
           CASE WHEN COUNT(DISTINCT s.scope_type) > 1 THEN 'MIXED' ELSE MIN(s.scope_type) END AS scope_kind,
           COALESCE(
             (array_agg(sl.label ORDER BY s.scope_type, sl.label) FILTER (WHERE sl.label IS NOT NULL))[1:3],
             '{}'
           ) AS scope_labels,
           COALESCE(array_agg(DISTINCT s.scope_type), '{}') AS scope_types
    FROM cycle_count_scope s
    LEFT JOIN warehouse_zones z ON z.zone_id = s.zone_id
    LEFT JOIN warehouse_racks r ON r.rack_id = s.rack_id
    LEFT JOIN warehouse_bins b ON b.bin_id = s.bin_id
    LEFT JOIN items i ON i.id = s.item_id
    CROSS JOIN LATERAL (SELECT COALESCE(b.bin_code, r.rack_name, z.zone_name, i.item_code, s.category) AS label) sl
    WHERE s.cycle_count_id = h.cycle_count_id
  ) sc ON true
  LEFT JOIN LATERAL (
    SELECT CASE WHEN x.bin_id IS NOT NULL THEN 'BIN' ELSE 'ITEM' END AS assigned_type
    FROM cycle_count_assignment_targets x
    WHERE x.cycle_count_id = h.cycle_count_id
    LIMIT 1
  ) asg ON true
  LEFT JOIN LATERAL (
    SELECT COUNT(*)::int AS unassigned_bins,
           COUNT(*) FILTER (
             WHERE EXISTS (SELECT 1 FROM cycle_count_dtl d WHERE d.cycle_count_id = h.cycle_count_id AND d.bin_id = b.bin_id)
           )::int AS unassigned_bins_with_lines
    FROM warehouse_zones z
    JOIN warehouse_aisles a ON a.zone_id = z.zone_id
    JOIN warehouse_racks r ON r.aisle_id = a.aisle_id
    JOIN warehouse_bins b ON b.rack_id = r.rack_id
    WHERE h.count_status = ANY(${assignableParam})
      AND ${LOCATION_SCOPE_FILTER}
      AND NOT EXISTS (
        SELECT 1 FROM cycle_count_assignment_targets x WHERE x.cycle_count_id = h.cycle_count_id AND x.bin_id = b.bin_id
      )
  ) ub ON true
  LEFT JOIN LATERAL (
    SELECT COUNT(*)::int AS unassigned_items
    FROM (
      SELECT d.item_id FROM cycle_count_dtl d WHERE d.cycle_count_id = h.cycle_count_id
      UNION
      SELECT s.item_id FROM cycle_count_scope s WHERE s.cycle_count_id = h.cycle_count_id AND s.scope_type = 'ITEM'
    ) e
    WHERE h.count_status = ANY(${assignableParam})
      AND NOT EXISTS (
        SELECT 1 FROM cycle_count_assignment_targets x WHERE x.cycle_count_id = h.cycle_count_id AND x.item_id = e.item_id
      )
  ) ui ON true`;

const PLAN_VISIBLE_STATS = `
  LEFT JOIN LATERAL (
    SELECT COUNT(*) FILTER (WHERE d.counted_qty IS NOT NULL AND d.count_status <> 'Recount')::int AS counted_lines,
           COUNT(*) FILTER (WHERE d.counted_qty IS NOT NULL AND d.count_status <> 'Recount' AND d.variance_qty = 0)::int AS matched_lines,
           SUM(d.variance_qty) AS variance_qty,
           SUM(d.variance_value) AS variance_value
    FROM cycle_count_dtl d
    WHERE d.cycle_count_id = h.cycle_count_id
  ) vs ON true`;

const buildPlanFilters = (query, { includeStatus }) => {
  const values = [];
  const conditions = [];

  if (includeStatus && PLAN_STATUSES.includes(query.status)) {
    values.push(query.status);
    conditions.push(`h.count_status = $${values.length}`);
  }
  if (Object.values(APPROVAL_STATUS).includes(query.approval_status)) {
    values.push(query.approval_status);
    conditions.push(`h.approval_status = $${values.length}`);
  }
  if (COUNT_TYPES.includes(query.count_type)) {
    values.push(query.count_type);
    conditions.push(`h.count_type = $${values.length}`);
  }
  if (isUuid(query.warehouse_id)) {
    values.push(query.warehouse_id);
    conditions.push(`h.warehouse_id = $${values.length}`);
  }
  if (isValidDate(query.date_from)) {
    values.push(query.date_from);
    conditions.push(`h.plan_date >= $${values.length}`);
  }
  if (isValidDate(query.date_to)) {
    values.push(query.date_to);
    conditions.push(`h.plan_date <= $${values.length}`);
  }
  if (!isBlank(query.search)) {
    values.push(likePattern(query.search));
    const param = `$${values.length}`;
    values.push(countTypesMatching(query.search));
    const typeParam = `$${values.length}`;
    conditions.push(
      `(h.count_number ILIKE ${param} OR w.warehouse_name ILIKE ${param} OR w.warehouse_code ILIKE ${param}
        OR h.count_type ILIKE ${param}
        OR h.count_type = ANY(${typeParam}::text[])
        OR EXISTS (
          SELECT 1
          FROM cycle_count_task_assignments st
          JOIN user_master su ON su.id = st.assigned_user_id
          WHERE st.cycle_count_id = h.cycle_count_id AND st.recount_round = 0
            AND st.assignment_status <> 'Cancelled' AND su.name ILIKE ${param}
        )
        OR EXISTS (
          SELECT 1
          FROM cycle_count_scope ss
          LEFT JOIN warehouse_zones sz ON sz.zone_id = ss.zone_id
          LEFT JOIN warehouse_racks sr ON sr.rack_id = ss.rack_id
          LEFT JOIN warehouse_bins sb ON sb.bin_id = ss.bin_id
          LEFT JOIN items si ON si.id = ss.item_id
          WHERE ss.cycle_count_id = h.cycle_count_id
            AND (sz.zone_name ILIKE ${param} OR sr.rack_name ILIKE ${param} OR sb.bin_code ILIKE ${param}
              OR si.item_code ILIKE ${param} OR si.item_name ILIKE ${param} OR ss.category ILIKE ${param})
        ))`
    );
  }

  return { values, where: conditions.length ? `WHERE ${conditions.join(" AND ")}` : "" };
};

exports.getPlans = async (req, res) => {
  try {
    const { page, limit, offset } = parsePaging(req.query);
    const counts = buildPlanFilters(req.query, { includeStatus: false });
    const list = buildPlanFilters(req.query, { includeStatus: true });

    const visibleValues = [...list.values, COUNTING_STATUSES, Boolean(req.permissions.manage), req.user.id];
    const [{ rows: statusRows }, { rows: visibleRows }] = await Promise.all([
      pool.query(
        `SELECT h.count_status, COUNT(*)::int AS total
         FROM cycle_count_hdr h
         JOIN warehouses w ON w.warehouse_id = h.warehouse_id
         ${counts.where}
         GROUP BY h.count_status`,
        counts.values
      ),
      pool.query(
        `SELECT ROUND(AVG(vs.matched_lines * 100.0 / vs.counted_lines) FILTER (WHERE vs.counted_lines > 0), 2)::float8
                  AS avg_accuracy_percent,
                COALESCE(SUM(vs.variance_qty), 0)::float8 AS total_variance_qty,
                COALESCE(SUM(vs.variance_value), 0)::float8 AS total_variance_value
         FROM cycle_count_hdr h
         JOIN warehouses w ON w.warehouse_id = h.warehouse_id
         ${PLAN_VISIBLE_STATS}
         ${list.where ? `${list.where} AND` : "WHERE"} (
           h.count_mode <> 'Blind'
           OR NOT (h.count_status = ANY($${visibleValues.length - 2}))
           OR ($${visibleValues.length - 1} AND NOT EXISTS (
             SELECT 1 FROM cycle_count_task_assignments vt
             WHERE vt.cycle_count_id = h.cycle_count_id AND vt.assigned_user_id = $${visibleValues.length}
               AND vt.assignment_status <> 'Cancelled'
           ))
         )`,
        visibleValues
      ),
    ]);
    const byStatus = Object.fromEntries(PLAN_STATUSES.map((status) => [status, 0]));
    statusRows.forEach((row) => {
      byStatus[row.count_status] = row.total;
    });
    const allTotal = statusRows.reduce((sum, row) => sum + row.total, 0);
    const total = PLAN_STATUSES.includes(req.query.status) ? byStatus[req.query.status] : allTotal;

    const values = [...list.values, limit, offset, req.user.id, ASSIGNABLE_STATUSES];
    const { rows } = await pool.query(
      `WITH page AS (
         SELECT h.cycle_count_id, h.created_at
         FROM cycle_count_hdr h
         JOIN warehouses w ON w.warehouse_id = h.warehouse_id
         ${list.where}
         ORDER BY h.created_at DESC, h.cycle_count_id
         LIMIT $${values.length - 3} OFFSET $${values.length - 2}
       )
       SELECT h.cycle_count_id, h.count_number, h.count_type, h.count_status, h.approval_status,
              h.plan_date::text AS plan_date, h.frequency, h.count_mode, h.warehouse_id,
              w.warehouse_code, w.warehouse_name, h.total_bins, h.total_items,
              h.tolerance_percent::float8 AS tolerance_percent, h.created_at, h.updated_at,
              h.released_at, h.submitted_at, h.approved_at, h.posted_at, h.closed_at,
              h.approval_remarks, h.recount_enabled, h.adjustment_allowed, h.freeze_movements, cu.name AS created_by_name,
              stats.line_count, stats.counted_lines, stats.matched_lines, stats.variance_lines, stats.breach_lines,
              stats.unassigned_lines, stats.sku_count, stats.net_variance_value, stats.abs_variance_value,
              stats.variance_qty, stats.variance_value,
              tasks.counters, tasks.open_tasks, tasks.assigned_user_names,
              sc.scope_kind, sc.scope_labels, sc.scope_count, sc.scope_types, asg.assigned_type,
              ub.unassigned_bins, ub.unassigned_bins_with_lines, ui.unassigned_items,
              EXISTS (
                SELECT 1 FROM cycle_count_task_assignments ut
                WHERE ut.cycle_count_id = h.cycle_count_id AND ut.assigned_user_id = $${values.length - 1}
                  AND ut.assignment_status <> 'Cancelled'
              ) AS is_counter
       FROM page p
       JOIN cycle_count_hdr h ON h.cycle_count_id = p.cycle_count_id
       JOIN warehouses w ON w.warehouse_id = h.warehouse_id
       LEFT JOIN user_master cu ON cu.id = h.created_by
       ${planListStats(`$${values.length}`)}
       ORDER BY p.created_at DESC, p.cycle_count_id`,
      values
    );

    return res.json({
      success: true,
      data: rows.map(({ matched_lines, scope_types, assigned_type, unassigned_bins, unassigned_bins_with_lines, unassigned_items, ...plan }) => {
        const access = { permissions: req.permissions, isCounter: plan.is_counter };
        const assignmentType = defaultAssignmentType({ existingType: assigned_type, scopeTypes: scope_types });
        let unassignedTargets = unassigned_items;
        if (assignmentType === "BIN") {
          unassignedTargets = includeEmptyBinsDefault({ countType: plan.count_type, scopeTypes: scope_types })
            ? unassigned_bins
            : unassigned_bins_with_lines;
        }
        const row = {
          ...plan,
          accuracy_percent: accuracyPercent(matched_lines, plan.counted_lines),
          assignment_type: assignmentType,
          unassigned_targets: unassignedTargets,
          assign_status: assignStatusFor({
            unassignedLines: plan.unassigned_lines,
            unassignedTargets,
            hasTask: plan.counters > 0,
          }),
          actions: actionsFor(plan, access),
        };
        return canSeeSystemQty(plan, access)
          ? row
          : {
              ...row,
              variance_lines: null,
              breach_lines: null,
              net_variance_value: null,
              abs_variance_value: null,
              variance_qty: null,
              variance_value: null,
              accuracy_percent: null,
            };
      }),
      summary: { total: allTotal, byStatus, ...visibleRows[0] },
      pagination: pagination(page, limit, total),
    });
  } catch (error) {
    return sendError(res, error, "Failed to load count plans.");
  }
};

exports.getPlanById = async (req, res) => {
  try {
    const planId = requireUuidParam(req.params.id, "plan");
    const { rows } = await pool.query(
      `SELECT h.*, h.plan_date::text AS plan_date,
              h.tolerance_percent::float8 AS tolerance_percent,
              h.high_value_threshold::float8 AS high_value_threshold,
              w.warehouse_code, w.warehouse_name,
              cu.name AS created_by_name, ru.name AS released_by_name, rc.name AS reconciled_by_name,
              au.name AS approved_by_name, pu.name AS posted_by_name, cl.name AS closed_by_name
       FROM cycle_count_hdr h
       JOIN warehouses w ON w.warehouse_id = h.warehouse_id
       LEFT JOIN user_master cu ON cu.id = h.created_by
       LEFT JOIN user_master ru ON ru.id = h.released_by
       LEFT JOIN user_master rc ON rc.id = h.reconciled_by
       LEFT JOIN user_master au ON au.id = h.approved_by
       LEFT JOIN user_master pu ON pu.id = h.posted_by
       LEFT JOIN user_master cl ON cl.id = h.closed_by
       WHERE h.cycle_count_id = $1`,
      [planId]
    );
    if (!rows.length) {
      throw new AppError(404, "Count plan not found.");
    }
    const plan = rows[0];

    const [scope, stats, tasks, isCounter, lockedBins] = await Promise.all([
      pool.query(
        `SELECT s.scope_id, s.scope_type, s.zone_id, z.zone_name, s.rack_id, r.rack_name, s.bin_id, b.bin_code,
                s.item_id, i.item_code, i.item_name, s.category
         FROM cycle_count_scope s
         LEFT JOIN warehouse_zones z ON z.zone_id = s.zone_id
         LEFT JOIN warehouse_racks r ON r.rack_id = s.rack_id
         LEFT JOIN warehouse_bins b ON b.bin_id = s.bin_id
         LEFT JOIN items i ON i.id = s.item_id
         WHERE s.cycle_count_id = $1
         ORDER BY s.scope_type, z.zone_name, r.rack_name, b.bin_code, i.item_name, s.category`,
        [planId]
      ),
      pool.query(
        `SELECT COUNT(*)::int AS total_lines,
                COUNT(*) FILTER (WHERE count_status = 'Pending')::int AS pending_lines,
                COUNT(*) FILTER (WHERE counted_qty IS NOT NULL AND count_status <> 'Recount')::int AS counted_lines,
                COUNT(*) FILTER (WHERE count_status = 'Recount')::int AS recount_open_lines,
                COUNT(*) FILTER (WHERE assignment_id IS NULL)::int AS unassigned_lines,
                COUNT(*) FILTER (WHERE is_found_item)::int AS found_lines,
                COUNT(*) FILTER (WHERE counted_qty IS NOT NULL AND variance_qty = 0)::int AS matched_lines,
                COUNT(*) FILTER (WHERE variance_qty <> 0)::int AS variance_lines,
                COUNT(*) FILTER (WHERE recount_required)::int AS breach_lines,
                COUNT(*) FILTER (WHERE variance_qty <> 0 AND reconciliation_action IS NULL)::int AS undecided_lines,
                COALESCE(SUM(variance_value) FILTER (WHERE variance_value > 0), 0)::float8 AS gain_value,
                COALESCE(SUM(variance_value) FILTER (WHERE variance_value < 0), 0)::float8 AS loss_value,
                COALESCE(SUM(variance_value), 0)::float8 AS net_value
         FROM cycle_count_dtl
         WHERE cycle_count_id = $1`,
        [planId]
      ),
      pool.query(
        `SELECT COUNT(*) FILTER (WHERE recount_round = 0)::int AS counters,
                COUNT(*) FILTER (WHERE recount_round > 0)::int AS recount_tasks,
                COUNT(*) FILTER (WHERE assignment_status IN ('Assigned', 'In Progress'))::int AS open_tasks,
                COUNT(*) FILTER (WHERE assignment_status = 'Submitted')::int AS submitted_tasks
         FROM cycle_count_task_assignments
         WHERE cycle_count_id = $1 AND assignment_status <> 'Cancelled'`,
        [planId]
      ),
      isPlanCounter(pool, planId, req.user.id),
      isBinLockActive(plan) ? countPlanLockedBins(pool, planId) : 0,
    ]);

    const access = { permissions: req.permissions, isCounter };
    const showSystemQty = canSeeSystemQty(plan, access);
    const lineStats = stats.rows[0];
    if (!showSystemQty) {
      ["matched_lines", "variance_lines", "breach_lines", "undecided_lines", "gain_value", "loss_value", "net_value"].forEach(
        (key) => {
          lineStats[key] = null;
        }
      );
    }

    return res.json({
      success: true,
      data: {
        ...plan,
        scope: scope.rows,
        stats: { ...lineStats, ...tasks.rows[0] },
        locked_bins: lockedBins,
        can_see_system_qty: showSystemQty,
        is_counter: isCounter,
        actions: actionsFor(plan, access),
      },
    });
  } catch (error) {
    return sendError(res, error, "Failed to load the count plan.");
  }
};

const LINE_FILTERS = {
  pending: "d.count_status = 'Pending'",
  counted: "d.counted_qty IS NOT NULL AND d.count_status <> 'Recount'",
  variance: "d.variance_qty <> 0",
  breach: "d.recount_required",
  recount: "d.count_status = 'Recount'",
  found: "d.is_found_item",
  undecided: "d.variance_qty <> 0 AND d.reconciliation_action IS NULL",
  unassigned: "d.assignment_id IS NULL",
};

const VALUE_FILTERS = ["variance", "breach", "undecided"];

exports.getPlanLines = async (req, res) => {
  try {
    const plan = await getPlan(pool, req.params.id);
    const isCounter = await isPlanCounter(pool, plan.cycle_count_id, req.user.id);
    const showSystemQty = canSeeSystemQty(plan, { permissions: req.permissions, isCounter });
    const { page, limit, offset } = parsePaging(req.query, 50, 200);

    const values = [plan.cycle_count_id];
    const conditions = ["d.cycle_count_id = $1"];
    const filter = LINE_FILTERS[req.query.filter] ? req.query.filter : null;
    if (filter && (showSystemQty || !VALUE_FILTERS.includes(filter))) {
      conditions.push(LINE_FILTERS[filter]);
    }
    if (isUuid(req.query.assignment_id)) {
      values.push(req.query.assignment_id);
      conditions.push(`d.assignment_id = $${values.length}`);
    }
    if (!isBlank(req.query.search)) {
      values.push(likePattern(req.query.search));
      conditions.push(
        `(b.bin_code ILIKE $${values.length} OR i.item_code ILIKE $${values.length} OR i.item_name ILIKE $${values.length} OR d.batch_number ILIKE $${values.length})`
      );
    }

    values.push(limit, offset);
    const { rows } = await pool.query(
      `SELECT d.cycle_count_dtl_id, d.bin_id, b.bin_code, z.zone_name, r.rack_name,
              d.item_id, i.item_code, i.item_name, i.category, d.uom, d.batch_number,
              d.expiry_date::text AS expiry_date, d.stock_status,
              d.system_qty::float8 AS system_qty, d.counted_qty::float8 AS counted_qty,
              d.variance_qty::float8 AS variance_qty, d.variance_percent::float8 AS variance_percent,
              d.variance_value::float8 AS variance_value, d.unit_cost::float8 AS unit_cost,
              d.recount_required, d.recount_round, d.count_status, d.count_method, d.counted_at,
              cb.name AS counted_by_name, d.assignment_id, au.name AS assigned_to_name, d.is_found_item,
              d.variance_reason, d.reconciliation_action, d.final_qty::float8 AS final_qty,
              d.reconciliation_remarks, d.remarks, d.posted_transaction_id,
              (d.variance_percent IS NOT NULL AND ABS(d.variance_percent) > h.tolerance_percent
                AND d.count_status IN ('Counted', 'Recounted')
                AND h.recount_enabled AND d.recount_round < h.max_recount_rounds) AS recount_due,
              COALESCE(rc.recounts, '[]'::json) AS recounts,
              COUNT(*) OVER ()::int AS total_count
       FROM cycle_count_dtl d
       JOIN cycle_count_hdr h ON h.cycle_count_id = d.cycle_count_id
       JOIN warehouse_bins b ON b.bin_id = d.bin_id
       ${BIN_LOCATION_JOINS}
       JOIN items i ON i.id = d.item_id
       LEFT JOIN user_master cb ON cb.id = d.counted_by
       LEFT JOIN cycle_count_task_assignments ta ON ta.assignment_id = d.assignment_id
       LEFT JOIN user_master au ON au.id = ta.assigned_user_id
       LEFT JOIN LATERAL (
         SELECT json_agg(json_build_object(
                  'round', x.recount_round, 'previous_qty', x.previous_qty::float8,
                  'recount_qty', x.recount_qty::float8, 'recount_by', ru.name, 'recount_at', x.recount_at
                ) ORDER BY x.recount_round) AS recounts
         FROM cycle_count_recounts x
         LEFT JOIN user_master ru ON ru.id = x.recount_by
         WHERE x.cycle_count_dtl_id = d.cycle_count_dtl_id
       ) rc ON true
       WHERE ${conditions.join(" AND ")}
       ORDER BY b.bin_code, i.item_name, d.batch_number NULLS FIRST
       LIMIT $${values.length - 1} OFFSET $${values.length}`,
      values
    );

    const total = rows.length ? rows[0].total_count : 0;
    const hidden = ["system_qty", "variance_qty", "variance_percent", "variance_value", "recount_required", "recount_due", "recounts"];
    const data = rows.map(({ total_count, ...line }) => {
      if (showSystemQty) return line;
      const masked = { ...line };
      hidden.forEach((key) => {
        masked[key] = null;
      });
      return masked;
    });

    return res.json({
      success: true,
      data,
      can_see_system_qty: showSystemQty,
      pagination: pagination(page, limit, total),
    });
  } catch (error) {
    return sendError(res, error, "Failed to load count lines.");
  }
};

exports.getPlanHistory = async (req, res) => {
  try {
    const planId = requireUuidParam(req.params.id, "plan");
    const { page, limit, offset } = parsePaging(req.query, 20, 200);
    const { rows } = await pool.query(
      `SELECT history_id, action, previous_status, new_status, remarks, details,
              action_by, action_by_name, action_at, cycle_count_dtl_id,
              COUNT(*) OVER ()::int AS total_count
       FROM cycle_count_history
       WHERE cycle_count_id = $1
       ORDER BY action_at DESC, history_id DESC
       LIMIT $2 OFFSET $3`,
      [planId, limit, offset]
    );
    const total = rows.length ? rows[0].total_count : 0;
    return res.json({
      success: true,
      data: rows.map(({ total_count, ...row }) => row),
      pagination: pagination(page, limit, total),
    });
  } catch (error) {
    return sendError(res, error, "Failed to load the plan history.");
  }
};

// ======================================================
// AUDIT REPORT
// ======================================================

exports.getAuditReport = async (req, res) => {
  try {
    const { page, limit, offset } = parsePaging(req.query);
    const filters = buildPlanFilters(req.query, { includeStatus: true });
    const base = `
      FROM cycle_count_hdr h
      JOIN warehouses w ON w.warehouse_id = h.warehouse_id
      LEFT JOIN LATERAL (
        SELECT COUNT(*)::int AS line_count,
               COUNT(*) FILTER (WHERE d.counted_qty IS NOT NULL AND d.count_status <> 'Recount')::int AS counted_lines,
               COUNT(*) FILTER (WHERE d.counted_qty IS NOT NULL AND d.variance_qty = 0)::int AS matched_lines,
               COUNT(*) FILTER (WHERE d.variance_qty <> 0)::int AS variance_lines,
               COUNT(*) FILTER (WHERE d.recount_round > 0)::int AS recounted_lines,
               COUNT(*) FILTER (WHERE d.is_found_item)::int AS found_lines,
               COALESCE(SUM(d.variance_value) FILTER (WHERE d.variance_value > 0), 0)::float8 AS gain_value,
               COALESCE(SUM(d.variance_value) FILTER (WHERE d.variance_value < 0), 0)::float8 AS loss_value
        FROM cycle_count_dtl d
        WHERE d.cycle_count_id = h.cycle_count_id
      ) s ON true
      LEFT JOIN LATERAL (
        SELECT COUNT(*)::int AS adjustments,
               COALESCE(SUM(t.transaction_qty) FILTER (WHERE t.adjustment_direction = 'IN'), 0)::float8 AS qty_in,
               COALESCE(SUM(t.transaction_qty) FILTER (WHERE t.adjustment_direction = 'OUT'), 0)::float8 AS qty_out
        FROM inventory_transactions t
        WHERE t.reference_id = h.cycle_count_id AND t.transaction_type = 'COUNT_ADJUSTMENT'
      ) adj ON true
      ${filters.where ? `${filters.where} AND` : "WHERE"} h.count_status NOT IN ('Draft', 'Released', 'In Progress')`;

    const { rows: totals } = await pool.query(
      `SELECT COUNT(*)::int AS plans,
              COALESCE(SUM(s.line_count), 0)::int AS lines,
              COALESCE(SUM(s.counted_lines), 0)::int AS counted_lines,
              COALESCE(SUM(s.matched_lines), 0)::int AS matched_lines,
              COALESCE(SUM(s.variance_lines), 0)::int AS variance_lines,
              COALESCE(SUM(s.gain_value), 0)::float8 AS gain_value,
              COALESCE(SUM(s.loss_value), 0)::float8 AS loss_value,
              COALESCE(SUM(adj.adjustments), 0)::int AS adjustments
       ${base}`,
      filters.values
    );

    const values = [...filters.values, limit, offset];
    const { rows } = await pool.query(
      `SELECT h.cycle_count_id, h.count_number, h.count_type, h.count_status, h.approval_status,
              h.plan_date::text AS plan_date, h.count_mode, w.warehouse_code, w.warehouse_name,
              h.released_at, h.approved_at, h.posted_at, h.closed_at,
              s.line_count, s.counted_lines, s.matched_lines, s.variance_lines, s.recounted_lines, s.found_lines,
              s.gain_value, s.loss_value, adj.adjustments, adj.qty_in, adj.qty_out
       ${base}
       ORDER BY h.plan_date DESC, h.created_at DESC
       LIMIT $${values.length - 1} OFFSET $${values.length}`,
      values
    );

    const summary = totals[0];
    summary.accuracy_percent = summary.counted_lines
      ? Math.round((summary.matched_lines / summary.counted_lines) * 10000) / 100
      : null;

    return res.json({
      success: true,
      data: rows.map((row) => ({
        ...row,
        accuracy_percent: row.counted_lines
          ? Math.round((row.matched_lines / row.counted_lines) * 10000) / 100
          : null,
      })),
      summary,
      pagination: pagination(page, limit, summary.plans),
    });
  } catch (error) {
    return sendError(res, error, "Failed to load the audit report.");
  }
};
