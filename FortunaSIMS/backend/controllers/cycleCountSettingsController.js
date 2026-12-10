const {
  ROLES,
  COUNT_MODES,
  FREQUENCIES,
  PERMISSION_KEYS,
  PERMISSION_LABELS,
  LOCKED_GRANTS,
  MAX_MONEY,
  AppError,
  buildPermissionMap,
  normalizeGrants,
  isBlank,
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
  SETTINGS_COLUMNS,
  getEffectiveSettings,
  insertSettingsHistory,
} = require("../utils/cycleCountDb");
const { clearPermissionCache } = require("../utils/cycleCountPermissions");

const SETTINGS_HISTORY_AREAS = ["Settings", "Warehouse", "Permissions", "ReasonCode"];
const REASON_CODE_PATTERN = /^[A-Z0-9_]{2,30}$/;
const MAX_SORT_ORDER = 9999;
const SETTINGS_FLAGS = [
  ["default_include_blocked", "Include blocked stock"],
  ["default_include_expired", "Include expired stock"],
  ["default_freeze_movements", "Freeze movements"],
];

const settingsValues = (row) => ({
  tolerance_percent: Number(row.tolerance_percent),
  high_value_threshold: Number(row.high_value_threshold),
  max_recount_rounds: Number(row.max_recount_rounds),
  default_count_mode: row.default_count_mode,
  default_frequency: row.default_frequency || null,
  default_include_blocked: row.default_include_blocked,
  default_include_expired: row.default_include_expired,
  default_freeze_movements: row.default_freeze_movements,
});

const parseSettingsInput = (body, base) => {
  const value = (key) => (isBlank(body[key]) ? base[key] : body[key]);
  const tolerance = Number(value("tolerance_percent"));
  const highValue = Number(value("high_value_threshold"));
  const maxRounds = Number(value("max_recount_rounds"));
  const mode = value("default_count_mode");

  if (!Number.isFinite(tolerance) || tolerance < 0 || tolerance > 100) {
    throw new AppError(400, "Tolerance must be between 0 and 100 %.");
  }
  if (!Number.isFinite(highValue) || highValue < 0 || highValue > MAX_MONEY) {
    throw new AppError(400, "High value threshold must be 0 or more.");
  }
  if (!Number.isInteger(maxRounds) || maxRounds < 0 || maxRounds > 2) {
    throw new AppError(400, "Maximum recount rounds must be 0, 1 or 2.");
  }
  if (!COUNT_MODES.includes(mode)) {
    throw new AppError(400, "Default count mode must be Blind or Non-blind.");
  }

  let frequency = base.default_frequency || null;
  if (body.default_frequency !== undefined) {
    frequency = isBlank(body.default_frequency) ? null : body.default_frequency;
  }
  if (frequency && !FREQUENCIES.includes(frequency)) {
    throw new AppError(400, "Default frequency must be Daily, Weekly or Monthly.");
  }

  const flags = SETTINGS_FLAGS.map(([key, label]) => {
    const flag = parseBoolean(body[key], base[key]);
    if (typeof flag !== "boolean") {
      throw new AppError(400, `${label} must be true or false.`);
    }
    return [key, flag];
  });

  return {
    tolerance_percent: tolerance,
    high_value_threshold: highValue,
    max_recount_rounds: maxRounds,
    default_count_mode: mode,
    default_frequency: frequency,
    ...Object.fromEntries(flags),
  };
};

const findSettings = async (db, warehouseId, lock = false) => {
  const { rows } = await db.query(
    `SELECT ${SETTINGS_COLUMNS}
     FROM cycle_count_settings s
     LEFT JOIN user_master su ON su.id = s.updated_by
     WHERE s.warehouse_id IS NOT DISTINCT FROM $1::uuid
     ${lock ? "FOR UPDATE OF s" : ""}`,
    [warehouseId]
  );
  return rows[0] || null;
};

const requireActiveWarehouse = async (db, warehouseId) => {
  const { rows } = await db.query(
    "SELECT warehouse_name, status::text AS status FROM warehouses WHERE warehouse_id = $1",
    [warehouseId]
  );
  if (!rows.length) {
    throw new AppError(404, "Warehouse not found.");
  }
  if (rows[0].status !== "Active") {
    throw new AppError(400, "Select an active warehouse.");
  }
  return rows[0];
};

const saveSettings = async (client, warehouseId, body, user) => {
  const current = await findSettings(client, warehouseId, true);
  const base = current || (warehouseId ? await findSettings(client, null) : null) || {};
  const values = parseSettingsInput(body, base);

  await client.query(
    `INSERT INTO cycle_count_settings
       (warehouse_id, tolerance_percent, high_value_threshold, max_recount_rounds, default_count_mode,
        default_frequency, default_include_blocked, default_include_expired, default_freeze_movements, updated_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     ON CONFLICT (warehouse_id) DO UPDATE SET
       tolerance_percent = EXCLUDED.tolerance_percent,
       high_value_threshold = EXCLUDED.high_value_threshold,
       max_recount_rounds = EXCLUDED.max_recount_rounds,
       default_count_mode = EXCLUDED.default_count_mode,
       default_frequency = EXCLUDED.default_frequency,
       default_include_blocked = EXCLUDED.default_include_blocked,
       default_include_expired = EXCLUDED.default_include_expired,
       default_freeze_movements = EXCLUDED.default_freeze_movements,
       is_active = true,
       updated_by = EXCLUDED.updated_by,
       updated_at = CURRENT_TIMESTAMP`,
    [
      warehouseId,
      values.tolerance_percent,
      values.high_value_threshold,
      values.max_recount_rounds,
      values.default_count_mode,
      values.default_frequency,
      values.default_include_blocked,
      values.default_include_expired,
      values.default_freeze_movements,
      user.id,
    ]
  );

  const oldValues = current ? settingsValues(current) : null;
  if (!oldValues || JSON.stringify(oldValues) !== JSON.stringify(values)) {
    await insertSettingsHistory(client, {
      area: warehouseId ? "Warehouse" : "Settings",
      warehouseId,
      oldValues,
      newValues: values,
      user,
    });
  }

  const saved = await findSettings(client, warehouseId);
  return { ...saved, source: warehouseId ? "Warehouse" : "Global" };
};

exports.getSettings = async (req, res) => {
  try {
    const settings = await getEffectiveSettings(pool, req.query.warehouse_id);
    return res.json({ success: true, data: settings });
  } catch (error) {
    return sendError(res, error, "Failed to load settings.");
  }
};

exports.getResolvedSettings = async (req, res) => {
  try {
    const warehouseId = isBlank(req.query.warehouse_id) ? null : requireUuidParam(req.query.warehouse_id, "warehouse");
    const settings = await getEffectiveSettings(pool, warehouseId);
    return res.json({ success: true, data: settings });
  } catch (error) {
    return sendError(res, error, "Failed to load settings.");
  }
};

exports.updateSettings = async (req, res) => {
  try {
    const body = req.body || {};
    const warehouseId = isBlank(body.warehouse_id) ? null : requireUuidParam(body.warehouse_id, "warehouse");
    const settings = await withTransaction(async (client) => {
      if (warehouseId) {
        await requireActiveWarehouse(client, warehouseId);
      }
      return saveSettings(client, warehouseId, body, req.user);
    });
    return res.json({ success: true, message: "Settings saved.", data: settings });
  } catch (error) {
    return sendError(res, error, "Failed to save settings.");
  }
};

exports.getWarehouseSettings = async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT w.warehouse_id AS target_warehouse_id, w.warehouse_code, w.warehouse_name, ${SETTINGS_COLUMNS}
       FROM warehouses w
       LEFT JOIN cycle_count_settings s ON s.warehouse_id = w.warehouse_id AND s.is_active
       LEFT JOIN user_master su ON su.id = s.updated_by
       WHERE w.status = 'Active' OR s.setting_id IS NOT NULL
       ORDER BY w.warehouse_name`
    );
    return res.json({
      success: true,
      data: rows.map(({ target_warehouse_id, warehouse_code, warehouse_name, ...settings }) => ({
        warehouse_id: target_warehouse_id,
        warehouse_code,
        warehouse_name,
        override: settings.warehouse_id ? { ...settings, source: "Warehouse" } : null,
      })),
    });
  } catch (error) {
    return sendError(res, error, "Failed to load warehouse settings.");
  }
};

exports.saveWarehouseSettings = async (req, res) => {
  try {
    const warehouseId = requireUuidParam(req.params.warehouseId, "warehouse");
    const result = await withTransaction(async (client) => {
      const warehouse = await requireActiveWarehouse(client, warehouseId);
      const settings = await saveSettings(client, warehouseId, req.body || {}, req.user);
      return { warehouse, settings };
    });
    return res.json({
      success: true,
      message: `Settings for ${result.warehouse.warehouse_name} saved.`,
      data: result.settings,
    });
  } catch (error) {
    return sendError(res, error, "Failed to save warehouse settings.");
  }
};

exports.deleteWarehouseSettings = async (req, res) => {
  try {
    const warehouseId = requireUuidParam(req.params.warehouseId, "warehouse");
    const result = await withTransaction(async (client) => {
      const { rows: warehouse } = await client.query(
        "SELECT warehouse_name FROM warehouses WHERE warehouse_id = $1",
        [warehouseId]
      );
      if (!warehouse.length) {
        throw new AppError(404, "Warehouse not found.");
      }
      const current = await findSettings(client, warehouseId, true);
      if (!current) {
        throw new AppError(404, "This warehouse has no own settings.");
      }
      await client.query("DELETE FROM cycle_count_settings WHERE warehouse_id = $1", [warehouseId]);
      await insertSettingsHistory(client, {
        area: "Warehouse",
        warehouseId,
        oldValues: settingsValues(current),
        user: req.user,
      });
      return { name: warehouse[0].warehouse_name, settings: await getEffectiveSettings(client, null) };
    });
    return res.json({
      success: true,
      message: `${result.name} now uses the global settings.`,
      data: result.settings,
    });
  } catch (error) {
    return sendError(res, error, "Failed to remove the warehouse settings.");
  }
};

exports.getSettingsHistory = async (req, res) => {
  try {
    const { page, limit, offset } = parsePaging(req.query, 20, 100);
    const values = [];
    const conditions = [];
    if (SETTINGS_HISTORY_AREAS.includes(req.query.area)) {
      values.push(req.query.area);
      conditions.push(`hh.area = $${values.length}`);
    }

    values.push(limit, offset);
    const { rows } = await pool.query(
      `SELECT hh.history_id, hh.area, hh.warehouse_id, w.warehouse_code, w.warehouse_name, hh.ref_key,
              hh.old_values, hh.new_values, hh.changed_by, u.name AS changed_by_name, hh.changed_at,
              COUNT(*) OVER ()::int AS total_count
       FROM cycle_count_settings_history hh
       LEFT JOIN warehouses w ON w.warehouse_id = hh.warehouse_id
       LEFT JOIN user_master u ON u.id = hh.changed_by
       ${conditions.length ? `WHERE ${conditions.join(" AND ")}` : ""}
       ORDER BY hh.changed_at DESC, hh.history_id DESC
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
    return sendError(res, error, "Failed to load the settings history.");
  }
};

const getPermissionRoles = async (db) => {
  const { rows } = await db.query(
    `SELECT role FROM user_master WHERE role IS NOT NULL AND btrim(role) <> ''
     UNION
     SELECT role FROM cycle_count_role_permissions
     UNION
     SELECT $1::varchar
     ORDER BY role`,
    [ROLES.ADMIN]
  );
  return rows.map((row) => row.role);
};

const permissionView = async (db) => {
  const roles = await getPermissionRoles(db);
  const { rows: grants } = await db.query(
    "SELECT role, permission FROM cycle_count_role_permissions ORDER BY role, permission"
  );
  return {
    roles,
    permissions: PERMISSION_KEYS.map((key) => ({ key, label: PERMISSION_LABELS[key] })),
    grants,
    locked: LOCKED_GRANTS,
  };
};

exports.getPermissions = async (req, res) => {
  try {
    return res.json({ success: true, data: await permissionView(pool) });
  } catch (error) {
    return sendError(res, error, "Failed to load permissions.");
  }
};

exports.updatePermissions = async (req, res) => {
  try {
    const body = req.body || {};
    await withTransaction(async (client) => {
      await client.query("LOCK TABLE cycle_count_role_permissions IN SHARE ROW EXCLUSIVE MODE");
      const grants = normalizeGrants(body.grants, await getPermissionRoles(client));
      const { rows: before } = await client.query("SELECT role, permission FROM cycle_count_role_permissions");
      const oldMap = buildPermissionMap(before);
      const newMap = buildPermissionMap(grants);
      if (JSON.stringify(oldMap) === JSON.stringify(newMap)) {
        return;
      }
      await client.query("DELETE FROM cycle_count_role_permissions");
      await client.query(
        `INSERT INTO cycle_count_role_permissions (role, permission)
         SELECT v.role, v.permission FROM unnest($1::varchar[], $2::varchar[]) AS v (role, permission)`,
        [grants.map((grant) => grant.role), grants.map((grant) => grant.permission)]
      );
      await insertSettingsHistory(client, { area: "Permissions", oldValues: oldMap, newValues: newMap, user: req.user });
    });
    clearPermissionCache();
    return res.json({ success: true, message: "Permissions saved.", data: await permissionView(pool) });
  } catch (error) {
    return sendError(res, error, "Failed to save permissions.");
  }
};

const REASON_COLUMNS = `
  rc.reason_code, rc.reason_name, rc.sort_order, rc.is_active, rc.created_at, rc.updated_at,
  ru.name AS updated_by_name`;

const findReasonCode = async (db, code, lock = false) => {
  const { rows } = await db.query(
    `SELECT ${REASON_COLUMNS}
     FROM cycle_count_reason_codes rc
     LEFT JOIN user_master ru ON ru.id = rc.updated_by
     WHERE rc.reason_code = $1
     ${lock ? "FOR UPDATE OF rc" : ""}`,
    [code]
  );
  return rows[0] || null;
};

const reasonValues = (row) => ({
  reason_name: row.reason_name,
  sort_order: Number(row.sort_order),
  is_active: row.is_active,
});

const parseSortOrder = (value, fallback) => {
  if (isBlank(value)) return fallback;
  const order = Number(value);
  if (!Number.isInteger(order) || order < 0 || order > MAX_SORT_ORDER) {
    throw new AppError(400, `Sort order must be a whole number from 0 to ${MAX_SORT_ORDER}.`);
  }
  return order;
};

const parseReasonCode = (value) => (typeof value === "string" ? value.trim().toUpperCase() : "");

exports.getReasonCodes = async (req, res) => {
  try {
    const includeInactive = ["1", "true"].includes(String(req.query.include_inactive));
    if (includeInactive && !req.permissions.settings) {
      throw new AppError(403, "You do not have permission for this action.");
    }
    const { rows } = await pool.query(
      `SELECT ${REASON_COLUMNS}
       FROM cycle_count_reason_codes rc
       LEFT JOIN user_master ru ON ru.id = rc.updated_by
       ${includeInactive ? "" : "WHERE rc.is_active"}
       ORDER BY rc.sort_order, rc.reason_name`
    );
    return res.json({ success: true, data: rows });
  } catch (error) {
    return sendError(res, error, "Failed to load reason codes.");
  }
};

exports.createReasonCode = async (req, res) => {
  try {
    const body = req.body || {};
    const code = parseReasonCode(body.reason_code);
    if (!REASON_CODE_PATTERN.test(code)) {
      throw new AppError(400, "Reason code must be 2-30 characters: A-Z, 0-9 or _.");
    }
    const name = cleanText(body.reason_name, 100);
    if (!name) {
      throw new AppError(400, "Reason name is required.");
    }
    const sortOrder = parseSortOrder(body.sort_order, 0);

    const reason = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `INSERT INTO cycle_count_reason_codes (reason_code, reason_name, sort_order, is_active, updated_at, updated_by)
         VALUES ($1, $2, $3, true, CURRENT_TIMESTAMP, $4)
         ON CONFLICT (reason_code) DO NOTHING
         RETURNING reason_code`,
        [code, name, sortOrder, req.user.id]
      );
      if (!rows.length) {
        throw new AppError(409, `Reason code ${code} already exists.`);
      }
      await insertSettingsHistory(client, {
        area: "ReasonCode",
        refKey: code,
        newValues: { reason_name: name, sort_order: sortOrder, is_active: true },
        user: req.user,
      });
      return findReasonCode(client, code);
    });

    return res.status(201).json({ success: true, message: `Reason code ${code} added.`, data: reason });
  } catch (error) {
    return sendError(res, error, "Failed to add the reason code.");
  }
};

exports.updateReasonCode = async (req, res) => {
  try {
    const body = req.body || {};
    const code = parseReasonCode(req.params.code);
    if (!REASON_CODE_PATTERN.test(code)) {
      throw new AppError(404, "Reason code not found.");
    }

    const reason = await withTransaction(async (client) => {
      const current = await findReasonCode(client, code, true);
      if (!current) {
        throw new AppError(404, "Reason code not found.");
      }
      const name = body.reason_name === undefined ? current.reason_name : cleanText(body.reason_name, 100);
      if (!name) {
        throw new AppError(400, "Reason name is required.");
      }
      const isActive = parseBoolean(body.is_active, current.is_active);
      if (typeof isActive !== "boolean") {
        throw new AppError(400, "Active must be true or false.");
      }
      const values = { reason_name: name, sort_order: parseSortOrder(body.sort_order, Number(current.sort_order)), is_active: isActive };
      const oldValues = reasonValues(current);
      if (JSON.stringify(oldValues) === JSON.stringify(values)) {
        return current;
      }

      await client.query(
        `UPDATE cycle_count_reason_codes SET
           reason_name = $2, sort_order = $3, is_active = $4, updated_at = CURRENT_TIMESTAMP, updated_by = $5
         WHERE reason_code = $1`,
        [code, values.reason_name, values.sort_order, values.is_active, req.user.id]
      );
      await insertSettingsHistory(client, {
        area: "ReasonCode",
        refKey: code,
        oldValues,
        newValues: values,
        user: req.user,
      });
      return findReasonCode(client, code);
    });

    return res.json({ success: true, message: `Reason code ${code} saved.`, data: reason });
  } catch (error) {
    return sendError(res, error, "Failed to save the reason code.");
  }
};
