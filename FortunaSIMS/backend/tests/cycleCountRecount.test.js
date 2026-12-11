const test = require("node:test");
const assert = require("node:assert/strict");

const rules = require("../utils/cycleCountRules");

const plan = { tolerance_percent: 5, high_value_threshold: 1000 };
const line = (variancePercent, varianceValue = 10, varianceQty = -1) => ({ varianceQty, variancePercent, varianceValue });

test("recountSeverity: Critical for a high-value mismatch, even within tolerance", () => {
  assert.equal(rules.recountSeverity(line(1, -1000), plan), "Critical");
  assert.equal(rules.recountSeverity(line(-50, 1500), plan), "Critical");
});

test("recountSeverity: High over 2x tolerance, Medium over tolerance, Low otherwise", () => {
  assert.equal(rules.recountSeverity(line(-10.01), plan), "High");
  assert.equal(rules.recountSeverity(line(-10), plan), "Medium");
  assert.equal(rules.recountSeverity(line(5.01), plan), "Medium");
  assert.equal(rules.recountSeverity(line(5), plan), "Low");
  assert.equal(rules.recountSeverity(line(null), plan), "Low");
});

test("recountSeverity: no high-value rule when the limit is 0 or the qty matches", () => {
  assert.equal(rules.recountSeverity(line(3, 5000), { tolerance_percent: 5, high_value_threshold: 0 }), "Low");
  assert.equal(rules.recountSeverity(line(0, 5000, 0), plan), "Low");
});

test("recountQueueStatus maps task and plan status to the queue status", () => {
  assert.equal(rules.recountQueueStatus(null, "In Progress"), "Queued");
  assert.equal(rules.recountQueueStatus("Assigned", "In Progress"), "Assigned");
  assert.equal(rules.recountQueueStatus("In Progress", "In Progress"), "In-Recount");
  assert.equal(rules.recountQueueStatus("Paused", "In Progress"), "In-Recount");
  assert.equal(rules.recountQueueStatus("Submitted", "In Progress"), "Resolved");
  ["Reconciled", "Pending Approval", "Approved", "Posted", "Closed"].forEach((status) => {
    assert.equal(rules.recountQueueStatus("Submitted", status), "Closed");
  });
});

test("parseRecountQueueFilters validates status, severity and warehouse; All = no filter", () => {
  assert.deepEqual(rules.parseRecountQueueFilters({}), { search: null, warehouseId: null, status: null, severity: null });
  assert.deepEqual(
    rules.parseRecountQueueFilters({ search: "  CC-2026 ", status: "In-Recount", severity: "High" }),
    { search: "CC-2026", warehouseId: null, status: "In-Recount", severity: "High" }
  );
  assert.deepEqual(rules.parseRecountQueueFilters({ status: "All", severity: "All" }).status, null);
  assert.throws(() => rules.parseRecountQueueFilters({ status: "Waived" }), { status: 400 });
  assert.throws(() => rules.parseRecountQueueFilters({ severity: "Huge" }), { status: 400 });
  assert.throws(() => rules.parseRecountQueueFilters({ warehouse_id: "abc" }), { status: 400 });
});

test("summarizeRecountQueue: totals, every status present, high/critical and average abs variance", () => {
  const summary = rules.summarizeRecountQueue([
    { queue_status: "Queued", rows: 2, high_or_critical: 1, abs_variance_sum: 30 },
    { queue_status: "Resolved", rows: 1, high_or_critical: 1, abs_variance_sum: 5 },
  ]);
  assert.deepEqual(summary, {
    total: 3,
    byStatus: { Queued: 2, Assigned: 0, "In-Recount": 0, Resolved: 1, Closed: 0 },
    highOrCritical: 2,
    avgAbsVariance: 11.67,
  });
  assert.deepEqual(rules.summarizeRecountQueue([]).avgAbsVariance, 0);
});

test("recount task type follows the plan scope (PENDING row 12)", () => {
  assert.equal(rules.defaultAssignmentType({ existingType: null, scopeTypes: ["ITEM"] }), "ITEM");
  assert.equal(rules.defaultAssignmentType({ existingType: null, scopeTypes: ["CATEGORY", "ITEM"] }), "ITEM");
  assert.equal(rules.defaultAssignmentType({ existingType: null, scopeTypes: ["WAREHOUSE"] }), "BIN");
  assert.equal(rules.defaultAssignmentType({ existingType: "ITEM", scopeTypes: ["BIN"] }), "ITEM");
});
