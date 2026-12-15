const test = require("node:test");
const assert = require("node:assert/strict");

const rules = require("../utils/cycleCountRules");

const UUID = "11111111-2222-4333-8444-555555555555";

test("approvalBlock: plan status, then permission, then counter", () => {
  const base = { planStatus: "Pending Approval", canApprove: true, isCounter: false };
  assert.equal(rules.approvalBlock(base), null);
  assert.equal(rules.approvalBlock({ ...base, planStatus: "Approved" }), "plan_status");
  assert.equal(rules.approvalBlock({ ...base, planStatus: "In Progress", canApprove: false, isCounter: true }), "plan_status");
  assert.equal(rules.approvalBlock({ ...base, canApprove: false, isCounter: true }), "no_permission");
  assert.equal(rules.approvalBlock({ ...base, isCounter: true }), "counter");
  Object.values(rules.APPROVAL_BLOCKS).forEach((block) => assert.ok(rules.APPROVAL_BLOCK_MESSAGES[block]));
});

test("parseApprovalFilters: defaults, All, choices and errors", () => {
  assert.deepEqual(rules.parseApprovalFilters({}), { search: null, warehouseId: null, approvalStatus: null, risk: null });
  assert.deepEqual(
    rules.parseApprovalFilters({ search: "  CC-2026 ", warehouse_id: UUID, approval_status: "On Hold", risk: "High Impact" }),
    { search: "CC-2026", warehouseId: UUID, approvalStatus: "On Hold", risk: "High Impact" }
  );
  assert.deepEqual(rules.parseApprovalFilters({ approval_status: "All", risk: "All" }).risk, null);
  for (const query of [{ warehouse_id: "x" }, { approval_status: "Under Review" }, { risk: "Low" }]) {
    assert.throws(() => rules.parseApprovalFilters(query), (error) => error.status === 400);
  }
});

test("approval statuses, risks and history actions", () => {
  assert.deepEqual(rules.APPROVAL_LIST_STATUSES, ["Pending", "On Hold", "Approved", "Rejected"]);
  assert.deepEqual(rules.APPROVAL_RISKS, ["High Impact", "Threshold Exceeded", "Recount Pending"]);
  assert.deepEqual(rules.APPROVAL_LIST_PLAN_STATUSES, ["Pending Approval", "Approved", "Posted"]);
  assert.deepEqual(rules.APPROVAL_DECIDED_STATUSES, ["Approved", "Rejected"]);
  assert.deepEqual(rules.APPROVAL_DECIDED_PLAN_STATUSES, ["In Progress", "Reconciled", "Closed"]);
  assert.deepEqual(Object.keys(rules.APPROVAL_HISTORY_ACTIONS), rules.APPROVAL_DECISIONS);
});

test("summarizeApprovals: every status present, numbers coerced", () => {
  assert.deepEqual(rules.summarizeApprovals({ total: 3, eligible_now: "1", high_impact: 2, by_status: { Pending: "2", Rejected: 1 } }), {
    total: 3,
    eligible_now: 1,
    high_impact: 2,
    byStatus: { Pending: 2, "On Hold": 0, Approved: 0, Rejected: 1 },
  });
  assert.deepEqual(rules.summarizeApprovals(undefined).byStatus, { Pending: 0, "On Hold": 0, Approved: 0, Rejected: 0 });
});
