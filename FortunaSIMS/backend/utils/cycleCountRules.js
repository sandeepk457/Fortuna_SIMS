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
  PAUSED: "Paused",
  SUBMITTED: "Submitted",
  CANCELLED: "Cancelled",
});

const OPEN_TASK_STATUSES = [ASSIGNMENT_STATUS.ASSIGNED, ASSIGNMENT_STATUS.IN_PROGRESS, ASSIGNMENT_STATUS.PAUSED];

const TASK_CLOSED_STATUS = "Closed";

const TASK_DISPLAY_STATUSES = [...OPEN_TASK_STATUSES, ASSIGNMENT_STATUS.SUBMITTED, TASK_CLOSED_STATUS];

const TASK_NUMBER_PREFIX = "CCT";

const ASSIGN_STATUS = Object.freeze({
  NOT_ASSIGNED: "Not Assigned",
  PARTIALLY_ASSIGNED: "Partially Assigned",
  FULLY_ASSIGNED: "Fully Assigned",
});

const COUNT_TYPES = ["Cycle", "Physical"];
const COUNT_TYPE_LABELS = Object.freeze({ Cycle: "Cycle Count", Physical: "Physical Audit" });
const COUNT_MODES = ["Blind", "Non-blind"];
const FREQUENCIES = ["Daily", "Weekly", "Monthly"];
const SCOPE_TYPES = ["BIN", "ITEM", "CATEGORY"];
const ASSIGNMENT_TYPES = ["BIN", "ITEM"];
const COUNT_METHODS = ["Manual", "Barcode", "RFID"];
const RECONCILIATION_ACTIONS = ["Accept", "Adjust", "Reject"];
const APPROVAL_DECISIONS = ["Approve", "Hold", "Reject"];

const ROLES = Object.freeze({
  ADMIN: "Admin",
});

const PERMISSION_KEYS = ["manage", "count", "reconcile", "approve", "post", "settings"];

const PERMISSION_LABELS = Object.freeze({
  manage: "Manage plans",
  count: "Count",
  reconcile: "Reconcile",
  approve: "Approve",
  post: "Post adjustments",
  settings: "Settings",
});

const LOCKED_GRANTS = Object.freeze([
  Object.freeze({ role: ROLES.ADMIN, permission: "settings" }),
  Object.freeze({ role: ROLES.ADMIN, permission: "manage" }),
]);

const buildPermissionMap = (rows) => {
  const map = Object.fromEntries(PERMISSION_KEYS.map((key) => [key, []]));
  (Array.isArray(rows) ? rows : []).forEach(({ role, permission }) => {
    if (map[permission] && !map[permission].includes(role)) {
      map[permission].push(role);
    }
  });
  PERMISSION_KEYS.forEach((key) => map[key].sort());
  return map;
};

const can = (map, role, permission) =>
  Boolean(map && map[permission] && map[permission].includes(role));

const permissionsFor = (map, role) =>
  Object.fromEntries(PERMISSION_KEYS.map((key) => [key, can(map, role, key)]));

const rolesWith = (map, permission) => (map && map[permission] ? [...map[permission]] : []);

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

const normalizeGrants = (grants, roles) => {
  if (!Array.isArray(grants)) {
    throw new AppError(400, "Send the permission grants as a list.");
  }
  const seen = new Set();
  const result = [];
  grants.forEach((grant) => {
    const permission = grant && grant.permission;
    if (!PERMISSION_KEYS.includes(permission)) {
      throw new AppError(400, `Unknown permission: ${String(permission).slice(0, 30)}.`);
    }
    const role = grant && typeof grant.role === "string" ? grant.role.trim() : "";
    if (!roles.includes(role)) {
      throw new AppError(400, `Unknown role: ${role.slice(0, 50) || "(blank)"}.`);
    }
    const key = `${role}|${permission}`;
    if (!seen.has(key)) {
      seen.add(key);
      result.push({ role, permission });
    }
  });
  if (LOCKED_GRANTS.some((locked) => !seen.has(`${locked.role}|${locked.permission}`))) {
    throw new AppError(400, "Admin must keep the Settings and Manage permissions.");
  }
  return result;
};

const resolveSettings = (globalSettings, warehouseSettings) => {
  const settings = warehouseSettings || globalSettings;
  if (!settings) {
    throw new AppError(503, "Cycle Count settings are missing. Ask the Admin to save them.");
  }
  return { ...settings, source: warehouseSettings ? "Warehouse" : "Global" };
};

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

const ASSIGNABLE_STATUSES = TRANSITIONS.assign.from;

const BIN_LOCK_STATUSES = [
  PLAN_STATUS.RELEASED,
  PLAN_STATUS.IN_PROGRESS,
  PLAN_STATUS.RECONCILED,
  PLAN_STATUS.PENDING_APPROVAL,
  PLAN_STATUS.APPROVED,
];

const canSeeSystemQty = (plan, { permissions, isCounter }) =>
  plan.count_mode !== "Blind" ||
  !COUNTING_STATUSES.includes(plan.count_status) ||
  (Boolean(permissions && (permissions.manage || permissions.reconcile || permissions.approve)) && !isCounter);

const TASK_CLOSED_PLAN_STATUSES = [PLAN_STATUS.POSTED, PLAN_STATUS.CLOSED];

const taskDisplayStatus = (assignmentStatus, planStatus) =>
  TASK_CLOSED_PLAN_STATUSES.includes(planStatus) ? TASK_CLOSED_STATUS : assignmentStatus;

const TASK_DONE_STATUSES = [ASSIGNMENT_STATUS.SUBMITTED, TASK_CLOSED_STATUS];

const taskProgress = (linesCounted, linesTotal, displayStatus) => {
  if (linesTotal > 0) return Math.round((linesCounted * 100) / linesTotal);
  return TASK_DONE_STATUSES.includes(displayStatus) ? 100 : 0;
};

const taskActions = ({ isOwner, assignmentStatus, planStatus, recountRound, linesTotal, linesCounted }) => {
  const pending = Math.max((linesTotal || 0) - (linesCounted || 0), 0);
  const canEdit = Boolean(isOwner) && OPEN_TASK_STATUSES.includes(assignmentStatus) && COUNTING_STATUSES.includes(planStatus);
  return {
    pending,
    can_edit: canEdit,
    can_pause: canEdit && assignmentStatus === ASSIGNMENT_STATUS.IN_PROGRESS,
    can_submit: canEdit && pending === 0,
    can_add_found: canEdit && recountRound === 0,
  };
};

const scopeSummary = (from, to) => {
  if (!from) return null;
  return !to || from === to ? from : `${from} → ${to}`;
};

const summarizeTasks = (rows) => {
  const byStatus = Object.fromEntries(TASK_DISPLAY_STATUSES.map((status) => [status, 0]));
  let total = 0;
  let progressSum = 0;
  (rows || []).forEach((row) => {
    byStatus[row.display_status] = (byStatus[row.display_status] || 0) + row.tasks;
    total += row.tasks;
    progressSum += (Number(row.progress_sum) || 0) + taskProgress(0, 0, row.display_status) * (row.empty_tasks || 0);
  });
  return { total, byStatus, avgProgress: total ? round(progressSum / total, 2) : 0 };
};

const parseOptionalText = (value, maxLength) => (value === undefined ? undefined : cleanText(value, maxLength));

const parseTaskFilters = (query = {}) => {
  const filters = { search: null, warehouseId: null, status: null, assignedUserId: null };
  if (!isBlank(query.search)) {
    filters.search = String(query.search).trim().slice(0, 100);
  }
  if (!isBlank(query.warehouse_id)) {
    if (!isUuid(query.warehouse_id)) {
      throw new AppError(400, "Warehouse is not valid.");
    }
    filters.warehouseId = query.warehouse_id;
  }
  if (!isBlank(query.status) && query.status !== "All") {
    if (!TASK_DISPLAY_STATUSES.includes(query.status)) {
      throw new AppError(400, `Task status must be one of: ${TASK_DISPLAY_STATUSES.join(", ")}.`);
    }
    filters.status = query.status;
  }
  if (!isBlank(query.assigned_user_id)) {
    const id = Number(query.assigned_user_id);
    if (!Number.isInteger(id) || id <= 0) {
      throw new AppError(400, "Assignee is not valid.");
    }
    filters.assignedUserId = id;
  }
  return filters;
};

const actionsFor = (plan, { permissions, isCounter }) => {
  const status = plan.count_status;
  const granted = permissions || {};
  const manage = Boolean(granted.manage);
  const reconcile = Boolean(granted.reconcile);
  return {
    edit: manage && isAllowedAction("edit", status),
    delete: manage && isAllowedAction("delete", status),
    release: manage && isAllowedAction("release", status),
    assign: manage && isAllowedAction("assign", status),
    recount: manage && Boolean(plan.recount_enabled) && isAllowedAction("recount", status),
    reconcile: reconcile && isAllowedAction("reconcile", status),
    reopen: reconcile && isAllowedAction("reopen", status),
    submitApproval: reconcile && isAllowedAction("submitApproval", status),
    approve: Boolean(granted.approve) && !isCounter && isAllowedAction("approve", status),
    post: Boolean(granted.post) && Boolean(plan.adjustment_allowed) && isAllowedAction("post", status),
    close: manage && isAllowedAction("close", status),
  };
};

const QTY_SCALE = 1000;
const MAX_QTY = 999999999;
const MAX_MONEY = 999999999999;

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

const RECOUNT_QUEUE_STATUSES = ["Queued", "Assigned", "In-Recount", "Resolved", "Closed"];
const RECOUNT_SEVERITIES = ["Low", "Medium", "High", "Critical"];
const RECOUNT_HIGH_FACTOR = 2;
const RECOUNT_CLOSED_PLAN_STATUSES = [
  PLAN_STATUS.RECONCILED,
  PLAN_STATUS.PENDING_APPROVAL,
  PLAN_STATUS.APPROVED,
  PLAN_STATUS.POSTED,
  PLAN_STATUS.CLOSED,
];

const recountQueueStatus = (assignmentStatus, planStatus) => {
  if (!assignmentStatus) return "Queued";
  if (RECOUNT_CLOSED_PLAN_STATUSES.includes(planStatus)) return "Closed";
  if (assignmentStatus === ASSIGNMENT_STATUS.ASSIGNED) return "Assigned";
  if ([ASSIGNMENT_STATUS.IN_PROGRESS, ASSIGNMENT_STATUS.PAUSED].includes(assignmentStatus)) return "In-Recount";
  return "Resolved";
};

const recountSeverity = ({ varianceQty, variancePercent, varianceValue }, plan) => {
  if (isHighValueMismatch(varianceQty, varianceValue, plan.high_value_threshold)) return "Critical";
  if (isToleranceBreach(variancePercent, Number(plan.tolerance_percent) * RECOUNT_HIGH_FACTOR)) return "High";
  if (isToleranceBreach(variancePercent, plan.tolerance_percent)) return "Medium";
  return "Low";
};

const parseRecountQueueFilters = (query = {}) => {
  const filters = { search: null, warehouseId: null, status: null, severity: null };
  if (!isBlank(query.search)) {
    filters.search = String(query.search).trim().slice(0, 100);
  }
  if (!isBlank(query.warehouse_id)) {
    if (!isUuid(query.warehouse_id)) {
      throw new AppError(400, "Warehouse is not valid.");
    }
    filters.warehouseId = query.warehouse_id;
  }
  if (!isBlank(query.status) && query.status !== "All") {
    if (!RECOUNT_QUEUE_STATUSES.includes(query.status)) {
      throw new AppError(400, `Queue status must be one of: ${RECOUNT_QUEUE_STATUSES.join(", ")}.`);
    }
    filters.status = query.status;
  }
  if (!isBlank(query.severity) && query.severity !== "All") {
    if (!RECOUNT_SEVERITIES.includes(query.severity)) {
      throw new AppError(400, `Severity must be one of: ${RECOUNT_SEVERITIES.join(", ")}.`);
    }
    filters.severity = query.severity;
  }
  return filters;
};

const summarizeRecountQueue = (rows) => {
  const byStatus = Object.fromEntries(RECOUNT_QUEUE_STATUSES.map((status) => [status, 0]));
  let total = 0;
  let highOrCritical = 0;
  let absSum = 0;
  (rows || []).forEach((row) => {
    byStatus[row.queue_status] = (byStatus[row.queue_status] || 0) + row.rows;
    total += row.rows;
    highOrCritical += row.high_or_critical || 0;
    absSum += Number(row.abs_variance_sum) || 0;
  });
  return { total, byStatus, highOrCritical, avgAbsVariance: total ? round(absSum / total, 2) : 0 };
};

const RECON_STATUS_BY_ACTION = Object.freeze({ Accept: "Accepted", Adjust: "Adjusted", Reject: "Rejected" });
const RECON_PENDING = "Pending";
const RECON_STATUSES = [RECON_PENDING, ...Object.values(RECON_STATUS_BY_ACTION)];
const LINE_RECOUNT_NONE = "Not Required";
const LINE_RECOUNT_STATUSES = [LINE_RECOUNT_NONE, ...RECOUNT_QUEUE_STATUSES];
const RECONCILIATION_PLAN_STATUSES = [PLAN_STATUS.IN_PROGRESS, PLAN_STATUS.RECONCILED];

const parseChoice = (value, choices, label) => {
  if (isBlank(value) || value === "All") return null;
  if (!choices.includes(value)) {
    throw new AppError(400, `${label} must be one of: ${choices.join(", ")}.`);
  }
  return value;
};

const parseFlag = (value, label) => {
  const flag = parseBoolean(value, false);
  if (flag === undefined) {
    throw new AppError(400, `${label} must be true or false.`);
  }
  return flag;
};

const parseVarianceFilters = (query = {}) => {
  const ids = {};
  [["warehouse_id", "Warehouse"], ["plan_id", "Plan"]].forEach(([key, label]) => {
    if (!isBlank(query[key]) && !isUuid(query[key])) {
      throw new AppError(400, `${label} is not valid.`);
    }
    ids[key] = isBlank(query[key]) ? null : query[key];
  });
  return {
    search: isBlank(query.search) ? null : String(query.search).trim().slice(0, 100),
    warehouseId: ids.warehouse_id,
    planId: ids.plan_id,
    planStatus: parseChoice(query.plan_status, PLAN_STATUSES, "Plan status"),
    reconStatus: parseChoice(query.recon_status, RECON_STATUSES, "Recon status"),
    recountStatus: parseChoice(query.recount_status, LINE_RECOUNT_STATUSES, "Recount status"),
    onlyVariance: parseFlag(query.only_variance, "Only Variance"),
    breach: parseFlag(query.breach, "Tolerance Breach"),
    recountOnly: parseFlag(query.recount_only, "Recount only"),
  };
};

const summarizeVariance = (row = {}) => {
  const pick = (keys) => Object.fromEntries(keys.map((key) => [key, Number(row[key]) || 0]));
  return {
    total: Number(row.total) || 0,
    ...pick(["variance_lines", "breach_lines", "high_value_lines", "found_stock_lines", "undecided_lines", "recount_due_lines", "hidden_lines"]),
    net_variance_qty: round(Number(row.net_variance_qty) || 0, 3),
    net_variance_value: round(Number(row.net_variance_value) || 0, 2),
    abs_variance_value: round(Number(row.abs_variance_value) || 0, 2),
    byReconStatus: Object.fromEntries(RECON_STATUSES.map((status) => [status, Number((row.by_recon || {})[status]) || 0])),
    byRecountStatus: Object.fromEntries(LINE_RECOUNT_STATUSES.map((status) => [status, Number((row.by_recount || {})[status]) || 0])),
  };
};

const DECISION_BLOCKS = Object.freeze({
  NO_PERMISSION: "no_permission",
  PLAN_STATUS: "plan_status",
  HIDDEN: "hidden",
  NOT_COUNTED: "not_counted",
  OPEN_TASK: "open_task",
  RECOUNT_DUE: "recount_due",
});

const planDecisionBlock = ({ canReconcile, planStatus, showQty }) => {
  if (!canReconcile) return DECISION_BLOCKS.NO_PERMISSION;
  if (!isAllowedAction("saveReconciliation", planStatus)) return DECISION_BLOCKS.PLAN_STATUS;
  if (!showQty) return DECISION_BLOCKS.HIDDEN;
  return null;
};

const decisionBlock = ({ canReconcile, planStatus, showQty, countStatus, inOpenTask, recountDue }) => {
  const planBlock = planDecisionBlock({ canReconcile, planStatus, showQty });
  if (planBlock) return planBlock;
  if (inOpenTask) return DECISION_BLOCKS.OPEN_TASK;
  if (![LINE_STATUS.COUNTED, LINE_STATUS.RECOUNTED].includes(countStatus)) return DECISION_BLOCKS.NOT_COUNTED;
  if (recountDue) return DECISION_BLOCKS.RECOUNT_DUE;
  return null;
};

const APPROVAL_LIST_STATUSES = Object.values(APPROVAL_STATUS);
const APPROVAL_LIST_PLAN_STATUSES = [PLAN_STATUS.PENDING_APPROVAL, PLAN_STATUS.APPROVED, PLAN_STATUS.POSTED];
const APPROVAL_DECIDED_STATUSES = [APPROVAL_STATUS.APPROVED, APPROVAL_STATUS.REJECTED];
const APPROVAL_DECIDED_PLAN_STATUSES = [PLAN_STATUS.IN_PROGRESS, PLAN_STATUS.RECONCILED, PLAN_STATUS.CLOSED];
const APPROVAL_RISKS = ["High Impact", "Threshold Exceeded", "Recount Pending"];
const APPROVAL_HISTORY_ACTIONS = Object.freeze({ Approve: "APPROVED", Hold: "ON_HOLD", Reject: "REJECTED" });
const SUBMITTED_HISTORY_ACTION = "SUBMITTED_FOR_APPROVAL";

const APPROVAL_BLOCKS = Object.freeze({
  PLAN_STATUS: "plan_status",
  NO_PERMISSION: "no_permission",
  COUNTER: "counter",
});

const APPROVAL_BLOCK_MESSAGES = Object.freeze({
  [APPROVAL_BLOCKS.PLAN_STATUS]: "The plan is not Pending Approval.",
  [APPROVAL_BLOCKS.NO_PERMISSION]: "You do not have the approve permission.",
  [APPROVAL_BLOCKS.COUNTER]: "You counted in this plan, so another approver must decide.",
});

const approvalBlock = ({ planStatus, canApprove, isCounter }) => {
  if (!isAllowedAction("approve", planStatus)) return APPROVAL_BLOCKS.PLAN_STATUS;
  if (!canApprove) return APPROVAL_BLOCKS.NO_PERMISSION;
  if (isCounter) return APPROVAL_BLOCKS.COUNTER;
  return null;
};

const parseApprovalFilters = (query = {}) => {
  if (!isBlank(query.warehouse_id) && !isUuid(query.warehouse_id)) {
    throw new AppError(400, "Warehouse is not valid.");
  }
  return {
    search: isBlank(query.search) ? null : String(query.search).trim().slice(0, 100),
    warehouseId: isBlank(query.warehouse_id) ? null : query.warehouse_id,
    approvalStatus: parseChoice(query.approval_status, APPROVAL_LIST_STATUSES, "Approval status"),
    risk: parseChoice(query.risk, APPROVAL_RISKS, "Risk"),
  };
};

const summarizeApprovals = (row = {}) => ({
  total: Number(row.total) || 0,
  eligible_now: Number(row.eligible_now) || 0,
  high_impact: Number(row.high_impact) || 0,
  byStatus: Object.fromEntries(APPROVAL_LIST_STATUSES.map((status) => [status, Number((row.by_status || {})[status]) || 0])),
});

const POST_STATUS = Object.freeze({
  READY: "Ready",
  POSTED: "Posted",
  FAILED: "Failed",
  SKIPPED: "Skipped",
  REVERSED: "Reversed",
});
const POST_STATUSES = Object.values(POST_STATUS);
const ADJUSTMENT_BATCH_PREFIX = "ADJ";
const ADJUSTMENT_BATCH_TYPE = Object.freeze({ POST: "POST", REVERSAL: "REVERSAL" });
const ADJUSTING_ACTIONS = ["Accept", "Adjust"];
const ACTIVE_WAREHOUSE_STATUS = "Active";
const POSTING_HISTORY_ACTIONS = Object.freeze({ POST: "POSTED", REVERSE: "ADJUSTMENT_REVERSED" });

const POST_FAILURES = Object.freeze({
  WAREHOUSE_INACTIVE: "warehouse_inactive",
  STOCK_LOW: "stock_low",
});

const POST_FAILURE_MESSAGES = Object.freeze({
  [POST_FAILURES.WAREHOUSE_INACTIVE]: "The warehouse is not Active.",
  [POST_FAILURES.STOCK_LOW]: "Current bin stock is lower than the approved decrease.",
});

const REVERSAL_BLOCKS = Object.freeze({
  NOT_ADMIN: "not_admin",
  BATCH_TYPE: "batch_type",
  REVERSED: "reversed",
});

const REVERSAL_BLOCK_MESSAGES = Object.freeze({
  [REVERSAL_BLOCKS.NOT_ADMIN]: "Only the Admin role can reverse a posted batch.",
  [REVERSAL_BLOCKS.BATCH_TYPE]: "Only a posting batch can be reversed.",
  [REVERSAL_BLOCKS.REVERSED]: "This batch has already been reversed.",
});

const isAdminRole = (role) => role === ROLES.ADMIN;

const reversalBlock = ({ role, batchType, reversed }) => {
  if (!isAdminRole(role)) return REVERSAL_BLOCKS.NOT_ADMIN;
  if (batchType !== ADJUSTMENT_BATCH_TYPE.POST) return REVERSAL_BLOCKS.BATCH_TYPE;
  if (reversed) return REVERSAL_BLOCKS.REVERSED;
  return null;
};

const adjustmentDirection = (delta) => {
  const milli = toMilli(Number(delta) || 0);
  if (milli > 0) return "IN";
  if (milli < 0) return "OUT";
  return null;
};

const postingTotals = (rows = []) => {
  const totals = rows.reduce(
    (acc, row) => ({
      line_count: acc.line_count + 1,
      qty_in: acc.qty_in + (row.direction === "IN" ? toMilli(row.qty) : 0),
      qty_out: acc.qty_out + (row.direction === "OUT" ? toMilli(row.qty) : 0),
      net_value: acc.net_value + Math.round(Number(row.line_value || 0) * 100),
    }),
    { line_count: 0, qty_in: 0, qty_out: 0, net_value: 0 }
  );
  return {
    line_count: totals.line_count,
    qty_in: totals.qty_in / QTY_SCALE,
    qty_out: totals.qty_out / QTY_SCALE,
    net_value: totals.net_value / 100,
  };
};

const parsePostingFilters = (query = {}) => {
  const ids = {};
  [["warehouse_id", "Warehouse"], ["plan_id", "Plan"]].forEach(([key, label]) => {
    if (!isBlank(query[key]) && !isUuid(query[key])) {
      throw new AppError(400, `${label} is not valid.`);
    }
    ids[key] = isBlank(query[key]) ? null : query[key];
  });
  return {
    search: isBlank(query.search) ? null : String(query.search).trim().slice(0, 100),
    warehouseId: ids.warehouse_id,
    planId: ids.plan_id,
    postStatus: parseChoice(query.post_status, POST_STATUSES, "Post status"),
    onlyAdjust: parseFlag(query.only_adjust, "Only Adjust Stock"),
  };
};

const summarizePosting = (row = {}) => ({
  total: Number(row.total) || 0,
  byStatus: Object.fromEntries(POST_STATUSES.map((status) => [status, Number((row.by_status || {})[status]) || 0])),
  net_qty_to_post: round(Number(row.net_qty_to_post) || 0, 3),
  net_value_to_post: round(Number(row.net_value_to_post) || 0, 2),
  plans_ready: Number(row.plans_ready) || 0,
});

const isReasonRequired = ({ systemQty, countedQty, action }) =>
  action === "Adjust" ||
  action === "Reject" ||
  (toMilli(systemQty || 0) === 0 && toMilli(countedQty || 0) > 0);

const resolveFinalQty = ({ action, systemQty, countedQty, finalQty }) => {
  if (action === "Accept") return Number(countedQty);
  if (action === "Reject") return Number(systemQty);
  return Number(finalQty);
};

const accuracyPercent = (matchedLines, countedLines) =>
  Number(countedLines) > 0 ? round((Number(matchedLines) / Number(countedLines)) * 100, 2) : null;

const assignStatusFor = ({ unassignedLines, unassignedTargets, hasTask }) => {
  if (!hasTask) return ASSIGN_STATUS.NOT_ASSIGNED;
  return Number(unassignedLines) > 0 || Number(unassignedTargets) > 0
    ? ASSIGN_STATUS.PARTIALLY_ASSIGNED
    : ASSIGN_STATUS.FULLY_ASSIGNED;
};

const defaultAssignmentType = ({ existingType, scopeTypes }) => {
  if (ASSIGNMENT_TYPES.includes(existingType)) return existingType;
  const types = Array.isArray(scopeTypes) ? scopeTypes : [];
  return types.length && types.every((type) => type === "ITEM" || type === "CATEGORY") ? "ITEM" : "BIN";
};

const includeEmptyBinsDefault = ({ countType, scopeTypes }) =>
  countType === "Physical" || (Array.isArray(scopeTypes) && scopeTypes.includes("BIN"));

const isReleaseWithoutStockRefused = ({ countType, scopeTypes, lines }) =>
  countType === "Cycle" && Number(lines) === 0 && !(Array.isArray(scopeTypes) && scopeTypes.includes("BIN"));

const assertDueDate = (dueDate, { today, planDate }) => {
  if (!dueDate) return;
  if (dueDate < today) {
    throw new AppError(400, "Due date cannot be in the past.");
  }
  if (planDate && dueDate < planDate) {
    throw new AppError(400, `Due date can't be before the plan date (${planDate}).`);
  }
};

const countTypesMatching = (search) => {
  const term = String(search || "").trim().toLowerCase();
  return term ? COUNT_TYPES.filter((type) => COUNT_TYPE_LABELS[type].toLowerCase().includes(term)) : [];
};

const splitTargets = (targetIds, users, maxPerUser) => {
  const ids = Array.isArray(targetIds) ? targetIds : [];
  const list = Array.isArray(users) ? users : [];
  const limit = Number(maxPerUser) > 0 ? Number(maxPerUser) : Infinity;
  const room = list.map((user) => Math.max(limit - (Number(user.held) || 0), 0));
  const counts = list.map(() => 0);

  let remaining = ids.length;
  let open = list.map((_, index) => index).filter((index) => room[index] > 0);
  while (remaining > 0 && open.length) {
    const share = Math.max(Math.floor(remaining / open.length), 1);
    for (const index of open) {
      if (remaining === 0) break;
      const take = Math.min(share, room[index] - counts[index], remaining);
      counts[index] += take;
      remaining -= take;
    }
    open = open.filter((index) => counts[index] < room[index]);
  }

  let offset = 0;
  const chunks = [];
  list.forEach((user, index) => {
    if (counts[index] > 0) {
      chunks.push({ userId: user.id, targetIds: ids.slice(offset, offset + counts[index]) });
      offset += counts[index];
    }
  });
  return { chunks, leftover: ids.slice(offset) };
};

const planPrefix = (countType) => (countType === "Physical" ? "PA" : "CC");

const formatPlanNumber = (prefix, year, seq) =>
  `${prefix}-${year}-${String(seq).padStart(4, "0")}`;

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
  const size = isBlank(query.page_size) ? query.limit : query.page_size;
  const limit = Math.min(Math.max(Number.parseInt(size, 10) || defaultLimit, 1), maxLimit);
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
  OPEN_TASK_STATUSES,
  TASK_CLOSED_STATUS,
  TASK_CLOSED_PLAN_STATUSES,
  TASK_DISPLAY_STATUSES,
  TASK_NUMBER_PREFIX,
  COUNT_TYPES,
  COUNT_TYPE_LABELS,
  COUNT_MODES,
  FREQUENCIES,
  SCOPE_TYPES,
  ASSIGNMENT_TYPES,
  COUNT_METHODS,
  RECONCILIATION_ACTIONS,
  APPROVAL_DECISIONS,
  ROLES,
  PERMISSION_KEYS,
  PERMISSION_LABELS,
  LOCKED_GRANTS,
  COUNTING_STATUSES,
  ASSIGNABLE_STATUSES,
  BIN_LOCK_STATUSES,
  MAX_MONEY,
  AppError,
  buildPermissionMap,
  can,
  permissionsFor,
  rolesWith,
  normalizeGrants,
  resolveSettings,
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
  actionsFor,
  computeVariance,
  isToleranceBreach,
  isHighValueMismatch,
  isRecountRequired,
  RECOUNT_QUEUE_STATUSES,
  RECOUNT_SEVERITIES,
  RECOUNT_HIGH_FACTOR,
  RECOUNT_CLOSED_PLAN_STATUSES,
  recountQueueStatus,
  recountSeverity,
  parseRecountQueueFilters,
  summarizeRecountQueue,
  RECON_STATUS_BY_ACTION,
  RECON_PENDING,
  RECON_STATUSES,
  LINE_RECOUNT_NONE,
  LINE_RECOUNT_STATUSES,
  RECONCILIATION_PLAN_STATUSES,
  parseVarianceFilters,
  summarizeVariance,
  DECISION_BLOCKS,
  planDecisionBlock,
  decisionBlock,
  APPROVAL_LIST_STATUSES,
  APPROVAL_LIST_PLAN_STATUSES,
  APPROVAL_DECIDED_STATUSES,
  APPROVAL_DECIDED_PLAN_STATUSES,
  APPROVAL_RISKS,
  APPROVAL_HISTORY_ACTIONS,
  SUBMITTED_HISTORY_ACTION,
  APPROVAL_BLOCKS,
  APPROVAL_BLOCK_MESSAGES,
  approvalBlock,
  parseApprovalFilters,
  summarizeApprovals,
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
  isReasonRequired,
  resolveFinalQty,
  accuracyPercent,
  assignStatusFor,
  defaultAssignmentType,
  includeEmptyBinsDefault,
  isReleaseWithoutStockRefused,
  assertDueDate,
  countTypesMatching,
  splitTargets,
  planPrefix,
  formatPlanNumber,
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
