const pool = require("../config/db");
const { AppError, isUuid, resolveSettings, OPEN_TASK_STATUSES, formatPlanNumber } = require("./cycleCountRules");

const PG_ERROR_MESSAGES = {
  23505: [409, "This record already exists."],
  23503: [409, "A linked record was not found or is still in use."],
  23514: [409, "The values break a data rule."],
  "22P02": [400, "One of the values is not valid."],
  22003: [400, "A number is out of range."],
  "40P01": [409, "The record is busy. Please try again."],
};

const sendError = (res, error, fallback) => {
  if (error instanceof AppError) {
    return res.status(error.status).json({
      success: false,
      message: error.message,
      ...(error.details ? { details: error.details } : {}),
    });
  }

  const mapped = PG_ERROR_MESSAGES[error.code];
  if (mapped) {
    return res.status(mapped[0]).json({ success: false, message: mapped[1] });
  }

  console.error("Cycle Count Error:", error);
  return res.status(500).json({ success: false, message: fallback });
};

const withTransaction = async (work) => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
};

const requireUuidParam = (value, label = "record") => {
  if (!isUuid(value)) {
    throw new AppError(400, `Invalid ${label} id.`);
  }
  return value;
};

const lockPlan = async (client, planId) => {
  requireUuidParam(planId, "plan");
  const { rows } = await client.query(
    "SELECT * FROM cycle_count_hdr WHERE cycle_count_id = $1 FOR UPDATE",
    [planId]
  );
  if (!rows.length) {
    throw new AppError(404, "Count plan not found.");
  }
  return rows[0];
};

const getPlan = async (db, planId) => {
  requireUuidParam(planId, "plan");
  const { rows } = await db.query("SELECT * FROM cycle_count_hdr WHERE cycle_count_id = $1", [planId]);
  if (!rows.length) {
    throw new AppError(404, "Count plan not found.");
  }
  return rows[0];
};

const insertHistory = (client, { plan, lineId = null, action, previousStatus = null, newStatus = null, remarks = null, details = null, user }) =>
  client.query(
    `INSERT INTO cycle_count_history
       (cycle_count_id, count_number, cycle_count_dtl_id, action, previous_status, new_status, remarks, details, action_by, action_by_name)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      plan.cycle_count_id,
      plan.count_number,
      lineId,
      action,
      previousStatus,
      newStatus,
      remarks,
      details ? JSON.stringify(details) : null,
      user.id,
      user.name,
    ]
  );

const SETTINGS_COLUMNS = `
  s.warehouse_id, s.tolerance_percent::float8 AS tolerance_percent,
  s.high_value_threshold::float8 AS high_value_threshold, s.max_recount_rounds, s.default_count_mode,
  s.default_frequency, s.default_include_blocked, s.default_include_expired, s.default_freeze_movements,
  s.updated_at, su.name AS updated_by_name`;

const getEffectiveSettings = async (db, warehouseId) => {
  const { rows } = await db.query(
    `SELECT ${SETTINGS_COLUMNS}
     FROM cycle_count_settings s
     LEFT JOIN user_master su ON su.id = s.updated_by
     WHERE s.is_active AND (s.warehouse_id IS NULL OR s.warehouse_id = $1)`,
    [isUuid(warehouseId) ? warehouseId : null]
  );
  return resolveSettings(
    rows.find((row) => row.warehouse_id === null),
    rows.find((row) => row.warehouse_id !== null)
  );
};

const insertSettingsHistory = (client, { area, warehouseId = null, refKey = null, oldValues = null, newValues = null, user }) =>
  client.query(
    `INSERT INTO cycle_count_settings_history (area, warehouse_id, ref_key, old_values, new_values, changed_by)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      area,
      warehouseId,
      refKey,
      oldValues ? JSON.stringify(oldValues) : null,
      newValues ? JSON.stringify(newValues) : null,
      user.id,
    ]
  );

const getScopeTypes = async (db, planId) => {
  const { rows } = await db.query(
    "SELECT DISTINCT scope_type FROM cycle_count_scope WHERE cycle_count_id = $1",
    [planId]
  );
  return rows.map((row) => row.scope_type);
};

const isPlanCounter = async (db, planId, userId) => {
  const { rows } = await db.query(
    `SELECT EXISTS (
       SELECT 1 FROM cycle_count_task_assignments
       WHERE cycle_count_id = $1 AND assigned_user_id = $2 AND assignment_status <> 'Cancelled'
     ) OR EXISTS (
       SELECT 1 FROM cycle_count_dtl WHERE cycle_count_id = $1 AND counted_by = $2
     ) AS is_counter`,
    [planId, userId]
  );
  return rows[0].is_counter;
};

const BIN_LOCATION_JOINS = `
  JOIN warehouse_racks r ON r.rack_id = b.rack_id
  JOIN warehouse_aisles a ON a.aisle_id = r.aisle_id
  JOIN warehouse_zones z ON z.zone_id = a.zone_id`;

const LOCATION_SCOPE_FILTER = `
  z.warehouse_id = h.warehouse_id
  AND (
    NOT EXISTS (SELECT 1 FROM cycle_count_scope s WHERE s.cycle_count_id = h.cycle_count_id AND s.scope_type = 'BIN')
    OR EXISTS (
      SELECT 1 FROM cycle_count_scope s
      WHERE s.cycle_count_id = h.cycle_count_id AND s.scope_type = 'BIN'
        AND (
          s.bin_id = b.bin_id
          OR (s.bin_id IS NULL AND s.rack_id = r.rack_id)
          OR (s.bin_id IS NULL AND s.rack_id IS NULL AND s.zone_id = z.zone_id)
        )
    )
  )`;

const ITEM_SCOPE_FILTER = `
  (
    NOT EXISTS (SELECT 1 FROM cycle_count_scope s WHERE s.cycle_count_id = h.cycle_count_id AND s.scope_type IN ('ITEM', 'CATEGORY'))
    OR EXISTS (
      SELECT 1 FROM cycle_count_scope s
      WHERE s.cycle_count_id = h.cycle_count_id
        AND ((s.scope_type = 'ITEM' AND s.item_id = i.id) OR (s.scope_type = 'CATEGORY' AND s.category = i.category))
    )
  )`;

const UNIT_COST_JOIN = `
  LEFT JOIN LATERAL (
    SELECT COALESCE(iv.standard_cost, iv.last_purchase_price, 0) AS unit_cost
    FROM item_valuation iv
    WHERE iv.item_id = i.id
    LIMIT 1
  ) cost ON true`;

const OPEN_TASK_SQL = OPEN_TASK_STATUSES.map((status) => `'${status}'`).join(", ");

const RECOUNT_DUE_SQL = `(d.variance_percent IS NOT NULL AND ABS(d.variance_percent) > h.tolerance_percent
  AND d.count_status IN ('Counted', 'Recounted') AND h.recount_enabled AND d.recount_round < h.max_recount_rounds)`;

const nextDocumentNumber = async (client, prefix) => {
  const { rows } = await client.query(
    `INSERT INTO cycle_count_number_counters (prefix, year, last_seq)
     VALUES ($1, EXTRACT(YEAR FROM CURRENT_DATE)::smallint, 1)
     ON CONFLICT (prefix, year) DO UPDATE SET last_seq = cycle_count_number_counters.last_seq + 1
     RETURNING year, last_seq`,
    [prefix]
  );
  return formatPlanNumber(prefix, rows[0].year, rows[0].last_seq);
};

const likePattern = (value) => `%${String(value).trim().slice(0, 100).replace(/[\\%_]/g, "\\$&")}%`;

module.exports = {
  pool,
  sendError,
  withTransaction,
  requireUuidParam,
  lockPlan,
  getPlan,
  insertHistory,
  SETTINGS_COLUMNS,
  getEffectiveSettings,
  insertSettingsHistory,
  getScopeTypes,
  isPlanCounter,
  BIN_LOCATION_JOINS,
  LOCATION_SCOPE_FILTER,
  ITEM_SCOPE_FILTER,
  UNIT_COST_JOIN,
  OPEN_TASK_SQL,
  RECOUNT_DUE_SQL,
  nextDocumentNumber,
  likePattern,
};
