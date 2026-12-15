const test = require("node:test");
const assert = require("node:assert/strict");

const rules = require("../utils/cycleCountRules");

const UUID = "11111111-2222-4333-8444-555555555555";

test("posting statuses, batch prefix and types, history actions", () => {
  assert.deepEqual(rules.POST_STATUSES, ["Ready", "Posted", "Failed", "Skipped", "Reversed"]);
  assert.equal(rules.ADJUSTMENT_BATCH_PREFIX, "ADJ");
  assert.equal(rules.formatPlanNumber(rules.ADJUSTMENT_BATCH_PREFIX, 2026, 7), "ADJ-2026-0007");
  assert.deepEqual(Object.values(rules.ADJUSTMENT_BATCH_TYPE), ["POST", "REVERSAL"]);
  assert.deepEqual(rules.ADJUSTING_ACTIONS, ["Accept", "Adjust"]);
  assert.ok(rules.ADJUSTING_ACTIONS.every((action) => rules.RECONCILIATION_ACTIONS.includes(action)));
  assert.deepEqual(rules.POSTING_HISTORY_ACTIONS, { POST: "POSTED", REVERSE: "ADJUSTMENT_REVERSED" });
  Object.values(rules.POST_FAILURES).forEach((code) => assert.ok(rules.POST_FAILURE_MESSAGES[code]));
  Object.values(rules.REVERSAL_BLOCKS).forEach((code) => assert.ok(rules.REVERSAL_BLOCK_MESSAGES[code]));
});

test("adjustmentDirection: IN, OUT or none at 3 decimals", () => {
  assert.equal(rules.adjustmentDirection(2.5), "IN");
  assert.equal(rules.adjustmentDirection(-0.001), "OUT");
  assert.equal(rules.adjustmentDirection(0), null);
  assert.equal(rules.adjustmentDirection(0.0004), null);
  assert.equal(rules.adjustmentDirection(null), null);
});

test("postingTotals: line count, qty in / out, signed net value without float drift", () => {
  assert.deepEqual(
    rules.postingTotals([
      { direction: "IN", qty: 0.1, line_value: "0.10" },
      { direction: "IN", qty: 0.2, line_value: 0.2 },
      { direction: "OUT", qty: 3, line_value: "-30.55" },
    ]),
    { line_count: 3, qty_in: 0.3, qty_out: 3, net_value: -30.25 }
  );
  assert.deepEqual(rules.postingTotals([]), { line_count: 0, qty_in: 0, qty_out: 0, net_value: 0 });
});

test("reversalBlock: Admin only, POST batch only, once", () => {
  const base = { role: "Admin", batchType: "POST", reversed: false };
  assert.equal(rules.reversalBlock(base), null);
  assert.equal(rules.reversalBlock({ ...base, role: "Warehouse Manager", reversed: true }), "not_admin");
  assert.equal(rules.reversalBlock({ ...base, role: null }), "not_admin");
  assert.equal(rules.reversalBlock({ ...base, batchType: "REVERSAL" }), "batch_type");
  assert.equal(rules.reversalBlock({ ...base, reversed: true }), "reversed");
  assert.equal(rules.isAdminRole("Admin"), true);
  assert.equal(rules.isAdminRole("admin"), false);
});

test("parsePostingFilters: defaults, values, All and errors", () => {
  assert.deepEqual(rules.parsePostingFilters({}), { search: null, warehouseId: null, planId: null, postStatus: null, onlyAdjust: false });
  assert.deepEqual(
    rules.parsePostingFilters({ search: " ADJ-2026 ", warehouse_id: UUID, plan_id: UUID, post_status: "Reversed", only_adjust: "true" }),
    { search: "ADJ-2026", warehouseId: UUID, planId: UUID, postStatus: "Reversed", onlyAdjust: true }
  );
  assert.equal(rules.parsePostingFilters({ post_status: "All" }).postStatus, null);
  for (const query of [{ warehouse_id: "x" }, { plan_id: "1" }, { post_status: "Draft" }, { only_adjust: "yes" }]) {
    assert.throws(() => rules.parsePostingFilters(query), (error) => error.status === 400);
  }
});

test("summarizePosting: every status present, numbers rounded", () => {
  assert.deepEqual(
    rules.summarizePosting({ total: 4, by_status: { Ready: "2", Failed: 1, Skipped: 1 }, net_qty_to_post: -1.23456, net_value_to_post: "12.345", plans_ready: "1" }),
    { total: 4, byStatus: { Ready: 2, Posted: 0, Failed: 1, Skipped: 1, Reversed: 0 }, net_qty_to_post: -1.235, net_value_to_post: 12.35, plans_ready: 1 }
  );
  assert.deepEqual(rules.summarizePosting(undefined).byStatus, { Ready: 0, Posted: 0, Failed: 0, Skipped: 0, Reversed: 0 });
});
