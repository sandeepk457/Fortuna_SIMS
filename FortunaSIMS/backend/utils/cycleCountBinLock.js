const { BIN_LOCK_STATUSES, AppError, isUuid, isBlank } = require("./cycleCountRules");

const MAX_QUERY_BINS = 400;
const MAX_LISTED = 5;

const isBinLockActive = (plan) =>
  Boolean(plan && plan.freeze_movements && BIN_LOCK_STATUSES.includes(plan.count_status));

const parseBinIds = (value, max = MAX_QUERY_BINS) => {
  if (isBlank(value)) return [];
  const raw = Array.isArray(value) ? value : String(value).split(",");
  const ids = raw.map((id) => String(id).trim()).filter((id) => id !== "");
  if (ids.some((id) => !isUuid(id))) {
    throw new AppError(400, "Invalid bin id.");
  }
  const unique = [...new Set(ids.map((id) => id.toLowerCase()))];
  if (unique.length > max) {
    throw new AppError(400, `A maximum of ${max} bins can be checked at once.`);
  }
  return unique;
};

const parseLockFilter = ({ warehouseId, binIds } = {}) => {
  if (!isBlank(warehouseId) && !isUuid(warehouseId)) {
    throw new AppError(400, "Invalid warehouse id.");
  }
  return { warehouseId: isBlank(warehouseId) ? null : warehouseId, binIds: parseBinIds(binIds) };
};

const listText = (values) =>
  values.slice(0, MAX_LISTED).join(", ") + (values.length > MAX_LISTED ? ` and ${values.length - MAX_LISTED} more` : "");

const lockedBinsMessage = (rows) => {
  const bins = [...new Set(rows.map((row) => row.bin_code))];
  const plans = [...new Set(rows.map((row) => row.count_number))];
  const one = bins.length === 1;
  return `${one ? "Bin" : "Bins"} ${listText(bins)} ${one ? "is" : "are"} locked by cycle count ${listText(plans)} until ${
    plans.length === 1 ? "it is" : "they are"
  } posted or closed.`;
};

const queryLockedBins = async (db, { warehouseId, binIds }) => {
  const values = [];
  const conditions = [];
  if (warehouseId) {
    values.push(warehouseId);
    conditions.push(`warehouse_id = $${values.length}`);
  }
  if (binIds.length) {
    values.push(binIds);
    conditions.push(`bin_id = ANY($${values.length}::uuid[])`);
  }
  const { rows } = await db.query(
    `SELECT bin_id, bin_code, warehouse_id, cycle_count_id, count_number, count_status
     FROM v_cycle_count_locked_bins
     ${conditions.length ? `WHERE ${conditions.join(" AND ")}` : ""}
     ORDER BY bin_code, count_number`,
    values
  );
  return rows;
};

const getLockedBins = (db, filter) => queryLockedBins(db, parseLockFilter(filter));

const assertBinsUnlocked = async (db, binIds) => {
  const ids = parseBinIds(binIds, Infinity);
  if (!ids.length) return;
  const rows = await queryLockedBins(db, { warehouseId: null, binIds: ids });
  if (rows.length) {
    throw new AppError(409, lockedBinsMessage(rows));
  }
};

const countPlanLockedBins = async (db, planId) => {
  const { rows } = await db.query(
    "SELECT COUNT(*)::int AS total FROM v_cycle_count_locked_bins WHERE cycle_count_id = $1",
    [planId]
  );
  return rows[0].total;
};

module.exports = {
  isBinLockActive,
  parseBinIds,
  parseLockFilter,
  lockedBinsMessage,
  getLockedBins,
  assertBinsUnlocked,
  countPlanLockedBins,
};
