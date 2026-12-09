const test = require("node:test");
const assert = require("node:assert/strict");

const rules = require("../utils/cycleCountRules");

const plan = (overrides = {}) => ({
  count_status: "In Progress",
  count_mode: "Blind",
  tolerance_percent: 5,
  high_value_threshold: 25000,
  recount_enabled: true,
  max_recount_rounds: 2,
  adjustment_allowed: false,
  ...overrides,
});

test("variance: shortage, excess, exact and 3-decimal quantities", () => {
  assert.deepEqual(rules.computeVariance({ systemQty: "10.000", countedQty: 9.5, unitCost: "120.50" }), {
    varianceQty: -0.5,
    variancePercent: -5,
    varianceValue: -60.25,
  });
  assert.deepEqual(rules.computeVariance({ systemQty: 40, countedQty: 44, unitCost: 10 }), {
    varianceQty: 4,
    variancePercent: 10,
    varianceValue: 40,
  });
  assert.deepEqual(rules.computeVariance({ systemQty: 7, countedQty: 7 }), {
    varianceQty: 0,
    variancePercent: 0,
    varianceValue: 0,
  });
  assert.equal(rules.computeVariance({ systemQty: 0.1, countedQty: 0.3 }).varianceQty, 0.2);
});

test("variance: system qty 0 gives no percent (LLD: handle system_qty = 0)", () => {
  assert.equal(rules.computeVariance({ systemQty: 0, countedQty: 12 }).variancePercent, null);
  assert.equal(rules.computeVariance({ systemQty: 0, countedQty: 0 }).variancePercent, 0);
});

test("tolerance breach only when |variance %| is above tolerance", () => {
  assert.equal(rules.isToleranceBreach(5, 5), false);
  assert.equal(rules.isToleranceBreach(-5.01, 5), true);
  assert.equal(rules.isToleranceBreach(null, 5), false);
});

test("high value mismatch uses the absolute variance value", () => {
  assert.equal(rules.isHighValueMismatch(-2, -25000, 25000), true);
  assert.equal(rules.isHighValueMismatch(1, 24999.99, 25000), false);
  assert.equal(rules.isHighValueMismatch(0, 0, 25000), false);
  assert.equal(rules.isHighValueMismatch(5, 99999, 0), false);
});

test("recount required on tolerance breach or high value", () => {
  assert.equal(rules.isRecountRequired({ varianceQty: -1, variancePercent: -10, varianceValue: -50 }, plan()), true);
  assert.equal(rules.isRecountRequired({ varianceQty: 3, variancePercent: 2, varianceValue: 30000 }, plan()), true);
  assert.equal(rules.isRecountRequired({ varianceQty: 1, variancePercent: 1, varianceValue: 10 }, plan()), false);
  assert.equal(rules.isRecountRequired({ varianceQty: 5, variancePercent: null, varianceValue: 100 }, plan()), false);
});

test("reason is mandatory for Adjust / Reject and when system qty is 0 but stock is found", () => {
  assert.equal(rules.isReasonRequired({ systemQty: 0, countedQty: 4, action: "Accept" }), true);
  assert.equal(rules.isReasonRequired({ systemQty: 10, countedQty: 8, action: "Adjust" }), true);
  assert.equal(rules.isReasonRequired({ systemQty: 10, countedQty: 8, action: "Reject" }), true);
  assert.equal(rules.isReasonRequired({ systemQty: 10, countedQty: 8, action: "Accept" }), false);
});

test("final quantity per reconciliation action", () => {
  assert.equal(rules.resolveFinalQty({ action: "Accept", systemQty: 10, countedQty: 8 }), 8);
  assert.equal(rules.resolveFinalQty({ action: "Reject", systemQty: 10, countedQty: 8 }), 10);
  assert.equal(rules.resolveFinalQty({ action: "Adjust", systemQty: 10, countedQty: 8, finalQty: 9 }), 9);
});

test("state machine follows LLD 2.9.11 and blocks skipped steps", () => {
  assert.equal(rules.assertTransition("release", "Draft"), "Released");
  assert.equal(rules.assertTransition("count", "Released"), "In Progress");
  assert.equal(rules.assertTransition("reconcile", "In Progress"), "Reconciled");
  assert.equal(rules.assertTransition("submitApproval", "Reconciled"), "Pending Approval");
  assert.equal(rules.assertTransition("approve", "Pending Approval"), "Approved");
  assert.equal(rules.assertTransition("hold", "Pending Approval"), "Pending Approval");
  assert.equal(rules.assertTransition("reject", "Pending Approval"), "In Progress");
  assert.equal(rules.assertTransition("post", "Approved"), "Posted");
  assert.equal(rules.assertTransition("close", "Posted"), "Closed");

  for (const [action, status] of [
    ["post", "Pending Approval"],
    ["approve", "In Progress"],
    ["edit", "Released"],
    ["release", "Released"],
    ["close", "Draft"],
    ["count", "Closed"],
  ]) {
    assert.throws(() => rules.assertTransition(action, status), (error) => error.status === 409);
  }
});

test("permissions per role", () => {
  assert.equal(rules.can("Viewer", "manage"), false);
  assert.equal(rules.can("Operator", "count"), true);
  assert.equal(rules.can("Operator", "approve"), false);
  assert.equal(rules.can("Warehouse Manager", "approve"), true);
  assert.equal(rules.can("Admin", "count"), false);
  assert.equal(rules.can("Admin", "settings"), true);
  assert.deepEqual(rules.permissionsFor("Viewer"), {
    manage: false,
    count: false,
    reconcile: false,
    approve: false,
    post: false,
    settings: false,
  });
});

test("blind count hides system qty from counters while counting", () => {
  assert.equal(rules.canSeeSystemQty(plan(), { role: "Operator", isCounter: true }), false);
  assert.equal(rules.canSeeSystemQty(plan(), { role: "Supervisor", isCounter: true }), false);
  assert.equal(rules.canSeeSystemQty(plan(), { role: "Warehouse Manager", isCounter: false }), true);
  assert.equal(rules.canSeeSystemQty(plan(), { role: "Viewer", isCounter: false }), false);
  assert.equal(rules.canSeeSystemQty(plan({ count_mode: "Non-blind" }), { role: "Operator", isCounter: true }), true);
  assert.equal(rules.canSeeSystemQty(plan({ count_status: "Reconciled" }), { role: "Operator", isCounter: true }), true);
});

test("actions: approver cannot be a counter, post needs approval", () => {
  const pending = plan({ count_status: "Pending Approval" });
  assert.equal(rules.actionsFor(pending, { role: "Warehouse Manager", isCounter: false }).approve, true);
  assert.equal(rules.actionsFor(pending, { role: "Warehouse Manager", isCounter: true }).approve, false);
  assert.equal(rules.actionsFor(plan({ count_status: "Approved" }), { role: "Admin", isCounter: false }).post, false);
  assert.equal(
    rules.actionsFor(plan({ count_status: "Approved", adjustment_allowed: true }), { role: "Admin", isCounter: false }).post,
    true
  );
  assert.equal(rules.actionsFor(plan({ count_status: "Draft" }), { role: "Viewer", isCounter: false }).edit, false);
});

test("plan numbers: CC-YYYY-#### and PA-YYYY-####", () => {
  assert.equal(rules.formatPlanNumber(rules.planPrefix("Cycle"), 2026, 7), "CC-2026-0007");
  assert.equal(rules.formatPlanNumber(rules.planPrefix("Physical"), 2026, 12345), "PA-2026-12345");
  assert.equal(rules.approvalDocumentType("Physical"), "PHYSICAL_AUDIT");
  assert.equal(rules.approvalDocumentType("Cycle"), "CYCLE_COUNT");
});

test("input validation helpers", () => {
  assert.equal(rules.parseQty("12.125"), 12.125);
  assert.equal(rules.parseQty("0"), 0);
  assert.equal(rules.parseQty(""), null);
  assert.equal(rules.parseQty("-1"), undefined);
  assert.equal(rules.parseQty("1.2345"), undefined);
  assert.equal(rules.parseQty("abc"), undefined);
  assert.equal(rules.parseQty(1e12), undefined);

  assert.equal(rules.isValidDate("2026-12-31"), true);
  assert.equal(rules.isValidDate("2026-02-30"), false);
  assert.equal(rules.isValidDate("31-12-2026"), false);

  assert.equal(rules.isUuid("0b7c6f8e-1d2a-4c3b-9e8f-7a6b5c4d3e2f"), true);
  assert.equal(rules.isUuid("1; DROP TABLE items"), false);

  assert.equal(rules.cleanText("  hello  ", 3), "hel");
  assert.equal(rules.cleanText("   ", 10), null);
  assert.equal(rules.parseBoolean("false", true), false);
  assert.equal(rules.parseBoolean(undefined, true), true);
  assert.equal(rules.parseBoolean("yes", true), undefined);
});

test("paging is capped and uuid lists are de-duplicated and limited", () => {
  assert.deepEqual(rules.parsePaging({ page: "3", limit: "500" }), { page: 3, limit: 100, offset: 200 });
  assert.deepEqual(rules.parsePaging({ page: "-2", limit: "abc" }), { page: 1, limit: 20, offset: 0 });
  const id = "0b7c6f8e-1d2a-4c3b-9e8f-7a6b5c4d3e2f";
  assert.deepEqual(rules.uniqueUuids([id, id.toUpperCase(), "bad"], 5), [id]);
  assert.throws(() => rules.uniqueUuids([id, "1b7c6f8e-1d2a-4c3b-9e8f-7a6b5c4d3e2f"], 1), (error) => error.status === 400);
  assert.deepEqual(rules.pagination(2, 20, 41), { page: 2, limit: 20, total: 41, totalPages: 3 });
});
