const PLAN_STATUS = Object.freeze({
  DRAFT: "Draft",
  RELEASED: "Released",
  IN_PROGRESS: "In Progress",
  RECONCILED: "Reconciled",
  PENDING_APPROVAL: "Pending Approval",
  APPROVED: "Approved",
  POSTED: "Posted",
  CLOSED: "Closed",
});

const PLAN_STATUSES = Object.values(PLAN_STATUS);

const APPROVAL_STATUS = Object.freeze({
  PENDING: "Pending",
  ON_HOLD: "On Hold",
  APPROVED: "Approved",
  REJECTED: "Rejected",
});

const LINE_STATUS = Object.freeze({
  PENDING: "Pending",
  COUNTED: "Counted",
  RECOUNT: "Recount",
  RECOUNTED: "Recounted",
});

const ASSIGNMENT_STATUS = Object.freeze({
  ASSIGNED: "Assigned",
  IN_PROGRESS: "In Progress",
  SUBMITTED: "Submitted",
  CANCELLED: "Cancelled",
});

const COUNT_TYPES = ["Cycle", "Physical"];
const COUNT_MODES = ["Blind", "Non-blind"];
const FREQUENCIES = ["Daily", "Weekly", "Monthly"];
const SCOPE_TYPES = ["BIN", "ITEM", "CATEGORY"];
const ASSIGNMENT_TYPES = ["BIN", "ITEM"];
const COUNT_METHODS = ["Manual", "Barcode", "RFID"];
const RECONCILIATION_ACTIONS = ["Accept", "Adjust", "Reject"];
const APPROVAL_DECISIONS = ["Approve", "Hold", "Reject"];

const ROLES = Object.freeze({
  ADMIN: "Admin",
  WAREHOUSE_MANAGER: "Warehouse Manager",
  SUPERVISOR: "Supervisor",
  OPERATOR: "Operator",
  VIEWER: "Viewer",
});

const PERMISSIONS = Object.freeze({
  manage: [ROLES.ADMIN, ROLES.WAREHOUSE_MANAGER, ROLES.SUPERVISOR],
  count: [ROLES.WAREHOUSE_MANAGER, ROLES.SUPERVISOR, ROLES.OPERATOR],
  reconcile: [ROLES.ADMIN, ROLES.WAREHOUSE_MANAGER, ROLES.SUPERVISOR],
  approve: [ROLES.ADMIN, ROLES.WAREHOUSE_MANAGER],
  post: [ROLES.ADMIN, ROLES.WAREHOUSE_MANAGER],
  settings: [ROLES.ADMIN],
});

const COUNTER_ROLES = PERMISSIONS.count;

const can = (role, permission) =>
  Boolean(PERMISSIONS[permission] && PERMISSIONS[permission].includes(role));

const permissionsFor = (role) =>
  Object.fromEntries(Object.keys(PERMISSIONS).map((key) => [key, can(role, key)]));

const TRANSITIONS = Object.freeze({
  edit: { from: [PLAN_STATUS.DRAFT] },
  delete: { from: [PLAN_STATUS.DRAFT] },
  release: { from: [PLAN_STATUS.DRAFT], to: PLAN_STATUS.RELEASED },
  assign: { from: [PLAN_STATUS.RELEASED, PLAN_STATUS.IN_PROGRESS] },
  count: { from: [PLAN_STATUS.RELEASED, PLAN_STATUS.IN_PROGRESS], to: PLAN_STATUS.IN_PROGRESS },
  recount: { from: [PLAN_STATUS.IN_PROGRESS, PLAN_STATUS.RECONCILED], to: PLAN_STATUS.IN_PROGRESS },
  saveReconciliation: { from: [PLAN_STATUS.IN_PROGRESS] },
  reconcile: { from: [PLAN_STATUS.IN_PROGRESS], to: PLAN_STATUS.RECONCILED },
  reopen: { from: [PLAN_STATUS.RECONCILED], to: PLAN_STATUS.IN_PROGRESS },
  submitApproval: { from: [PLAN_STATUS.RECONCILED], to: PLAN_STATUS.PENDING_APPROVAL },
  approve: { from: [PLAN_STATUS.PENDING_APPROVAL], to: PLAN_STATUS.APPROVED },
  hold: { from: [PLAN_STATUS.PENDING_APPROVAL], to: PLAN_STATUS.PENDING_APPROVAL },
  reject: { from: [PLAN_STATUS.PENDING_APPROVAL], to: PLAN_STATUS.IN_PROGRESS },
  post: { from: [PLAN_STATUS.APPROVED], to: PLAN_STATUS.POSTED },
  close: {
    from: [
      PLAN_STATUS.RELEASED,
      PLAN_STATUS.IN_PROGRESS,
      PLAN_STATUS.RECONCILED,
      PLAN_STATUS.PENDING_APPROVAL,
      PLAN_STATUS.APPROVED,
      PLAN_STATUS.POSTED,
    ],
    to: PLAN_STATUS.CLOSED,
  },
});

class AppError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

const assertTransition = (action, status) => {
  const rule = TRANSITIONS[action];
  if (!rule) {
    throw new AppError(500, `Unknown action ${action}.`);
  }
  if (!rule.from.includes(status)) {
    throw new AppError(409, `This action is not allowed when the plan is ${status}.`);
  }
  return rule.to || status;
};

const isAllowedAction = (action, status) =>
  Boolean(TRANSITIONS[action] && TRANSITIONS[action].from.includes(status));

const COUNTING_STATUSES = [PLAN_STATUS.RELEASED, PLAN_STATUS.IN_PROGRESS];

const canSeeSystemQty = (plan, { role, isCounter }) =>
  plan.count_mode !== "Blind" ||
  !COUNTING_STATUSES.includes(plan.count_status) ||
  (can(role, "manage") && !isCounter);

const actionsFor = (plan, { role, isCounter }) => {
  const status = plan.count_status;
  const manage = can(role, "manage");
  const reconcile = can(role, "reconcile");
  return {
    edit: manage && isAllowedAction("edit", status),
    delete: manage && isAllowedAction("delete", status),
    release: manage && isAllowedAction("release", status),
    assign: manage && isAllowedAction("assign", status),
    recount: manage && Boolean(plan.recount_enabled) && isAllowedAction("recount", status),
    reconcile: reconcile && isAllowedAction("reconcile", status),
    reopen: reconcile && isAllowedAction("reopen", status),
    submitApproval: reconcile && isAllowedAction("submitApproval", status),
    approve: can(role, "approve") && !isCounter && isAllowedAction("approve", status),
    post: can(role, "post") && Boolean(plan.adjustment_allowed) && isAllowedAction("post", status),
    close: manage && isAllowedAction("close", status),
  };
};

const QTY_SCALE = 1000;
const MAX_QTY = 999999999;

const toMilli = (value) => Math.round(Number(value) * QTY_SCALE);
const round = (value, digits) => {
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON * Math.sign(value)) * factor) / factor;
};

const computeVariance = ({ systemQty, countedQty, unitCost = 0 }) => {
  const systemMilli = toMilli(systemQty || 0);
  const countedMilli = toMilli(countedQty);
  const varianceMilli = countedMilli - systemMilli;
  const varianceQty = varianceMilli / QTY_SCALE;

  let variancePercent;
  if (systemMilli === 0) {
    variancePercent = varianceMilli === 0 ? 0 : null;
  } else {
    variancePercent = round((varianceMilli / systemMilli) * 100, 2);
  }

  const varianceValue = round(varianceQty * Number(unitCost || 0), 2);

  return { varianceQty, variancePercent, varianceValue };
};

const isToleranceBreach = (variancePercent, tolerancePercent) =>
  variancePercent !== null &&
  variancePercent !== undefined &&
  Math.abs(Number(variancePercent)) > Number(tolerancePercent);

const isHighValueMismatch = (varianceQty, varianceValue, highValueThreshold) =>
  Number(varianceQty) !== 0 &&
  Number(highValueThreshold) > 0 &&
  Math.abs(Number(varianceValue)) >= Number(highValueThreshold);

const isRecountRequired = ({ varianceQty, variancePercent, varianceValue }, plan) =>
  isToleranceBreach(variancePercent, plan.tolerance_percent) ||
  isHighValueMismatch(varianceQty, varianceValue, plan.high_value_threshold);

const isReasonRequired = ({ systemQty, countedQty, action }) =>
  action === "Adjust" ||
  action === "Reject" ||
  (toMilli(systemQty || 0) === 0 && toMilli(countedQty || 0) > 0);

const resolveFinalQty = ({ action, systemQty, countedQty, finalQty }) => {
  if (action === "Accept") return Number(countedQty);
  if (action === "Reject") return Number(systemQty);
  return Number(finalQty);
};

const planPrefix = (countType) => (countType === "Physical" ? "PA" : "CC");

const formatPlanNumber = (prefix, year, seq) =>
  `${prefix}-${year}-${String(seq).padStart(4, "0")}`;

const approvalDocumentType = (countType) =>
  countType === "Physical" ? "PHYSICAL_AUDIT" : "CYCLE_COUNT";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const isUuid = (value) => typeof value === "string" && UUID_PATTERN.test(value);

const isBlank = (value) =>
  value === undefined || value === null || (typeof value === "string" && value.trim() === "");

const isValidDate = (value) => {
  if (typeof value !== "string" || !DATE_PATTERN.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

const parseQty = (value) => {
  if (isBlank(value)) return null;
  const qty = Number(value);
  if (!Number.isFinite(qty) || qty < 0 || qty > MAX_QTY) return undefined;
  if (Math.abs(toMilli(qty) / QTY_SCALE - qty) > 1e-9) return undefined;
  return qty;
};

const cleanText = (value, maxLength) => {
  if (isBlank(value)) return null;
  return String(value).trim().slice(0, maxLength);
};

const parseBoolean = (value, fallback) => {
  if (value === undefined || value === null || value === "") return fallback;
  if (typeof value === "boolean") return value;
  if (value === "true") return true;
  if (value === "false") return false;
  return undefined;
};

const parsePaging = (query = {}, defaultLimit = 20, maxLimit = 100) => {
  const page = Math.max(Number.parseInt(query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(Number.parseInt(query.limit, 10) || defaultLimit, 1), maxLimit);
  return { page, limit, offset: (page - 1) * limit };
};

const pagination = (page, limit, total) => ({
  page,
  limit,
  total,
  totalPages: Math.ceil(total / limit),
});

const uniqueUuids = (values, max) => {
  if (!Array.isArray(values)) return [];
  const result = [...new Set(values.filter(isUuid).map((value) => value.toLowerCase()))];
  if (result.length > max) {
    throw new AppError(400, `A maximum of ${max} entries can be sent at once.`);
  }
  return result;
};

module.exports = {
  PLAN_STATUS,
  PLAN_STATUSES,
  APPROVAL_STATUS,
  LINE_STATUS,
  ASSIGNMENT_STATUS,
  COUNT_TYPES,
  COUNT_MODES,
  FREQUENCIES,
  SCOPE_TYPES,
  ASSIGNMENT_TYPES,
  COUNT_METHODS,
  RECONCILIATION_ACTIONS,
  APPROVAL_DECISIONS,
  ROLES,
  PERMISSIONS,
  COUNTER_ROLES,
  TRANSITIONS,
  AppError,
  can,
  permissionsFor,
  assertTransition,
  isAllowedAction,
  canSeeSystemQty,
  actionsFor,
  computeVariance,
  isToleranceBreach,
  isHighValueMismatch,
  isRecountRequired,
  isReasonRequired,
  resolveFinalQty,
  planPrefix,
  formatPlanNumber,
  approvalDocumentType,
  isUuid,
  isBlank,
  isValidDate,
  parseQty,
  cleanText,
  parseBoolean,
  parsePaging,
  pagination,
  uniqueUuids,
};
