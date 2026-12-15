const test = require("node:test");
const assert = require("node:assert/strict");

const rules = require("../utils/cycleCountRules");

const UUID = "11111111-2222-4333-8444-555555555555";

test("parseVarianceFilters: defaults, All and booleans", () => {
  assert.deepEqual(rules.parseVarianceFilters({}), {
    search: null,
    warehouseId: null,
    planId: null,
    planStatus: null,
    reconStatus: null,
    recountStatus: null,
    onlyVariance: false,
    breach: false,
    recountOnly: false,
  });
  const filters = rules.parseVarianceFilters({
    search: "  TEST-BIN  ",
    warehouse_id: UUID,
    plan_id: UUID,
    plan_status: "In Progress",
    recon_status: "All",
    recount_status: "Queued",
    only_variance: "true",
    breach: "false",
    recount_only: "true",
  });
  assert.equal(filters.search, "TEST-BIN");
  assert.equal(filters.planStatus, "In Progress");
  assert.equal(filters.reconStatus, null);
  assert.equal(filters.recountStatus, "Queued");
  assert.equal(filters.onlyVariance, true);
  assert.equal(filters.breach, false);
  assert.equal(filters.recountOnly, true);
});

test("parseVarianceFilters: rejects bad ids, statuses and flags with 400", () => {
  const bad = [
    { warehouse_id: "x" },
    { plan_id: "1" },
    { plan_status: "Open" },
    { recon_status: "Done" },
    { recount_status: "Waiting" },
    { only_variance: "yes" },
    { breach: "1" },
  ];
  bad.forEach((query) => {
    assert.throws(() => rules.parseVarianceFilters(query), (error) => error.status === 400);
  });
});

test("recon statuses come from the reconciliation actions", () => {
  assert.deepEqual(rules.RECON_STATUSES, ["Pending", "Accepted", "Adjusted", "Rejected"]);
  assert.deepEqual(Object.keys(rules.RECON_STATUS_BY_ACTION), rules.RECONCILIATION_ACTIONS);
  assert.deepEqual(rules.LINE_RECOUNT_STATUSES, ["Not Required", ...rules.RECOUNT_QUEUE_STATUSES]);
});

test("summarizeVariance fills every status and rounds the sums", () => {
  const summary = rules.summarizeVariance({
    total: 4,
    variance_lines: 3,
    breach_lines: 2,
    net_variance_qty: -1.23456,
    net_variance_value: 10.005,
    by_recon: { Pending: 3, Adjusted: 1 },
    by_recount: { Queued: 1, "Not Required": 3 },
  });
  assert.equal(summary.total, 4);
  assert.equal(summary.high_value_lines, 0);
  assert.equal(summary.net_variance_qty, -1.235);
  assert.equal(summary.net_variance_value, 10.01);
  assert.deepEqual(summary.byReconStatus, { Pending: 3, Accepted: 0, Adjusted: 1, Rejected: 0 });
  assert.equal(summary.byRecountStatus.Queued, 1);
  assert.equal(summary.byRecountStatus["In-Recount"], 0);
  assert.equal(rules.summarizeVariance(undefined).total, 0);
});

const open = { canReconcile: true, planStatus: "In Progress", showQty: true, countStatus: "Counted", inOpenTask: false, recountDue: false };

test("decisionBlock: plan level blocks come first", () => {
  assert.equal(rules.decisionBlock({ ...open, canReconcile: false }), "no_permission");
  assert.equal(rules.decisionBlock({ ...open, planStatus: "Reconciled" }), "plan_status");
  assert.equal(rules.decisionBlock({ ...open, showQty: false, recountDue: true }), "hidden");
  assert.equal(rules.planDecisionBlock(open), null);
});

test("decisionBlock: line blocks for not counted, open task and recount due", () => {
  assert.equal(rules.decisionBlock({ ...open, countStatus: "Recount" }), "not_counted");
  assert.equal(rules.decisionBlock({ ...open, countStatus: "Recount", inOpenTask: true }), "open_task");
  assert.equal(rules.decisionBlock({ ...open, countStatus: "Pending" }), "not_counted");
  assert.equal(rules.decisionBlock({ ...open, inOpenTask: true, recountDue: true }), "open_task");
  assert.equal(rules.decisionBlock({ ...open, recountDue: true }), "recount_due");
  assert.equal(rules.decisionBlock(open), null);
  assert.equal(rules.decisionBlock({ ...open, countStatus: "Recounted" }), null);
});

test("isReasonRequired without an action flags found stock only", () => {
  assert.equal(rules.isReasonRequired({ systemQty: 0, countedQty: 2 }), true);
  assert.equal(rules.isReasonRequired({ systemQty: 5, countedQty: 2 }), false);
  assert.equal(rules.isReasonRequired({ systemQty: 0, countedQty: 0 }), false);
});
