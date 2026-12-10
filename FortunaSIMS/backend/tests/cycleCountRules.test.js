const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const rules = require("../utils/cycleCountRules");
const guard = require("../utils/cycleCountPermissions");

const seedSql = fs.readFileSync(
  path.join(__dirname, "../../database/releases/2026-12-10_cycle-count-assignment/003_settings_permissions.sql"),
  "utf8"
);
const seedBlock = seedSql.slice(seedSql.indexOf("FROM (VALUES"), seedSql.indexOf(") AS v (role, permission)"));
const seedGrants = [...seedBlock.matchAll(/\('([^']+)', '([^']+)'\)/g)].map(([, role, permission]) => ({ role, permission }));
const seedMap = rules.buildPermissionMap(seedGrants);
const access = (role, isCounter) => ({ permissions: rules.permissionsFor(seedMap, role), isCounter });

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

test("permissions per role from the seeded DB grants (003)", () => {
  assert.equal(seedGrants.length, 14);
  assert.equal(rules.can(seedMap, "Viewer", "manage"), false);
  assert.equal(rules.can(seedMap, "Operator", "count"), true);
  assert.equal(rules.can(seedMap, "Operator", "approve"), false);
  assert.equal(rules.can(seedMap, "Warehouse Manager", "approve"), true);
  assert.equal(rules.can(seedMap, "Admin", "count"), false);
  assert.equal(rules.can(seedMap, "Admin", "settings"), true);
  assert.deepEqual(rules.permissionsFor(seedMap, "Viewer"), {
    manage: false,
    count: false,
    reconcile: false,
    approve: false,
    post: false,
    settings: false,
  });
  assert.deepEqual(rules.rolesWith(seedMap, "count"), ["Operator", "Supervisor", "Warehouse Manager"]);
  assert.deepEqual(rules.rolesWith(seedMap, "unknown"), []);
  assert.deepEqual(rules.normalizeGrants(seedGrants, ["Admin", "Operator", "Supervisor", "Viewer", "Warehouse Manager"]), seedGrants);
});

test("permission map: unknown permissions are ignored, roles sorted and unique", () => {
  const map = rules.buildPermissionMap([
    { role: "Supervisor", permission: "count" },
    { role: "Operator", permission: "count" },
    { role: "Operator", permission: "count" },
    { role: "Operator", permission: "delete" },
  ]);
  assert.deepEqual(map.count, ["Operator", "Supervisor"]);
  assert.equal(map.delete, undefined);
  assert.deepEqual(Object.keys(map), rules.PERMISSION_KEYS);
});

test("permissions guard: Admin always keeps Settings and Manage, bad input is refused", () => {
  const roles = ["Admin", "Operator", "Supervisor"];
  const adminOnly = [
    { role: "Admin", permission: "settings" },
    { role: "Admin", permission: "manage" },
  ];
  assert.deepEqual(rules.normalizeGrants([...adminOnly, { role: " Operator ", permission: "count" }, adminOnly[0]], roles), [
    ...adminOnly,
    { role: "Operator", permission: "count" },
  ]);
  const refused = (grants, message) =>
    assert.throws(() => rules.normalizeGrants(grants, roles), (error) => error.status === 400 && error.message === message);
  refused([adminOnly[0]], "Admin must keep the Settings and Manage permissions.");
  refused([adminOnly[1]], "Admin must keep the Settings and Manage permissions.");
  refused([], "Admin must keep the Settings and Manage permissions.");
  refused("all", "Send the permission grants as a list.");
  refused([...adminOnly, { role: "Operator", permission: "delete" }], "Unknown permission: delete.");
  refused([...adminOnly, { role: "Auditor", permission: "count" }], "Unknown role: Auditor.");
  refused([...adminOnly, { role: "", permission: "count" }], "Unknown role: (blank).");
});

const fakeRes = () => {
  const res = { statusCode: 200, body: null };
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (body) => {
    res.body = body;
    return res;
  };
  return res;
};

test("permissions guard middleware: 403 without the permission, next() with it", async () => {
  const blocked = fakeRes();
  let passed = false;
  await guard.requirePermission("settings")(
    { user: { role: "Supervisor" }, permissions: rules.permissionsFor(seedMap, "Supervisor") },
    blocked,
    () => {
      passed = true;
    }
  );
  assert.equal(passed, false);
  assert.equal(blocked.statusCode, 403);
  assert.deepEqual(blocked.body, { success: false, message: "You do not have permission for this action." });

  const allowed = fakeRes();
  await guard.requirePermission("settings")(
    { user: { role: "Admin" }, permissions: rules.permissionsFor(seedMap, "Admin") },
    allowed,
    () => {
      passed = true;
    }
  );
  assert.equal(passed, true);
  assert.equal(allowed.body, null);
});

test("permission cache: loads once, reloads after it is cleared", async () => {
  let calls = 0;
  const db = (rows) => ({
    query: async () => {
      calls += 1;
      return { rows };
    },
  });
  guard.clearPermissionCache();
  const first = await guard.loadPermissionMap(db([{ role: "Operator", permission: "count" }]));
  const cached = await guard.loadPermissionMap(db([{ role: "Viewer", permission: "count" }]));
  assert.equal(calls, 1);
  assert.deepEqual(cached.count, ["Operator"]);
  assert.equal(first, cached);
  guard.clearPermissionCache();
  const reloaded = await guard.loadPermissionMap(db([{ role: "Viewer", permission: "count" }]));
  assert.equal(calls, 2);
  assert.deepEqual(reloaded.count, ["Viewer"]);
  guard.clearPermissionCache();
});

test("blind count hides system qty from counters while counting", () => {
  assert.equal(rules.canSeeSystemQty(plan(), access("Operator", true)), false);
  assert.equal(rules.canSeeSystemQty(plan(), access("Supervisor", true)), false);
  assert.equal(rules.canSeeSystemQty(plan(), access("Warehouse Manager", false)), true);
  assert.equal(rules.canSeeSystemQty(plan(), access("Viewer", false)), false);
  assert.equal(rules.canSeeSystemQty(plan({ count_mode: "Non-blind" }), access("Operator", true)), true);
  assert.equal(rules.canSeeSystemQty(plan({ count_status: "Reconciled" }), access("Operator", true)), true);
});

test("actions: approver cannot be a counter, post needs approval", () => {
  const pending = plan({ count_status: "Pending Approval" });
  assert.equal(rules.actionsFor(pending, access("Warehouse Manager", false)).approve, true);
  assert.equal(rules.actionsFor(pending, access("Warehouse Manager", true)).approve, false);
  assert.equal(rules.actionsFor(plan({ count_status: "Approved" }), access("Admin", false)).post, false);
  assert.equal(rules.actionsFor(plan({ count_status: "Approved", adjustment_allowed: true }), access("Admin", false)).post, true);
  assert.equal(rules.actionsFor(plan({ count_status: "Draft" }), access("Viewer", false)).edit, false);
  assert.equal(rules.actionsFor(plan({ count_status: "Draft" }), { permissions: undefined, isCounter: false }).edit, false);
});

test("resolve settings: warehouse override wins, else global, else 503", () => {
  const globalSettings = { warehouse_id: null, tolerance_percent: 5, default_freeze_movements: true };
  const warehouseSettings = { warehouse_id: "w1", tolerance_percent: 2, default_freeze_movements: false };
  assert.deepEqual(rules.resolveSettings(globalSettings, warehouseSettings), { ...warehouseSettings, source: "Warehouse" });
  assert.deepEqual(rules.resolveSettings(globalSettings, undefined), { ...globalSettings, source: "Global" });
  assert.deepEqual(rules.resolveSettings(undefined, warehouseSettings), { ...warehouseSettings, source: "Warehouse" });
  assert.throws(
    () => rules.resolveSettings(undefined, undefined),
    (error) => error.status === 503 && error.message === "Cycle Count settings are missing. Ask the Admin to save them."
  );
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
  assert.deepEqual(rules.parsePaging({ page: "2", page_size: "10", limit: "50" }), { page: 2, limit: 10, offset: 10 });
  assert.deepEqual(rules.parsePaging({ page: "2", page_size: "", limit: "50" }), { page: 2, limit: 50, offset: 50 });
  const id = "0b7c6f8e-1d2a-4c3b-9e8f-7a6b5c4d3e2f";
  assert.deepEqual(rules.uniqueUuids([id, id.toUpperCase(), "bad"], 5), [id]);
  assert.throws(() => rules.uniqueUuids([id, "1b7c6f8e-1d2a-4c3b-9e8f-7a6b5c4d3e2f"], 1), (error) => error.status === 400);
  assert.deepEqual(rules.pagination(2, 20, 41), { page: 2, limit: 20, total: 41, totalPages: 3 });
});

const ids = (count) => Array.from({ length: count }, (_, index) => `t${index + 1}`);
const users = (...held) => held.map((value, index) => ({ id: index + 1, held: value }));

test("split: even contiguous chunks in the order the users are given", () => {
  assert.deepEqual(rules.splitTargets(ids(6), users(0, 0, 0), 0), {
    chunks: [
      { userId: 1, targetIds: ["t1", "t2"] },
      { userId: 2, targetIds: ["t3", "t4"] },
      { userId: 3, targetIds: ["t5", "t6"] },
    ],
    leftover: [],
  });
  assert.deepEqual(rules.splitTargets(ids(7), users(0, 0, 0), 0).chunks.map((chunk) => chunk.targetIds.length), [3, 2, 2]);
  const reversed = rules.splitTargets(ids(4), [{ id: 9, held: 0 }, { id: 4, held: 0 }], 0);
  assert.deepEqual(reversed.chunks, [
    { userId: 9, targetIds: ["t1", "t2"] },
    { userId: 4, targetIds: ["t3", "t4"] },
  ]);
});

test("split: cap per user counts targets already held in round 0", () => {
  const result = rules.splitTargets(ids(10), users(3, 0, 1), 5);
  assert.deepEqual(result.chunks, [
    { userId: 1, targetIds: ["t1", "t2"] },
    { userId: 2, targetIds: ["t3", "t4", "t5", "t6"] },
    { userId: 3, targetIds: ["t7", "t8", "t9", "t10"] },
  ]);
  assert.deepEqual(result.leftover, []);
  assert.deepEqual(rules.splitTargets(ids(3), users(5, 2), 5).chunks, [{ userId: 2, targetIds: ["t1", "t2", "t3"] }]);
});

test("split: leftover stays unassigned when every user reaches the cap", () => {
  assert.deepEqual(rules.splitTargets(ids(10), users(3, 0), 4), {
    chunks: [
      { userId: 1, targetIds: ["t1"] },
      { userId: 2, targetIds: ["t2", "t3", "t4", "t5"] },
    ],
    leftover: ["t6", "t7", "t8", "t9", "t10"],
  });
  assert.deepEqual(rules.splitTargets(ids(2), users(4, 6), 4), { chunks: [], leftover: ["t1", "t2"] });
});

test("split: single user, more users than targets, no targets", () => {
  assert.deepEqual(rules.splitTargets(ids(3), users(0), 0), {
    chunks: [{ userId: 1, targetIds: ["t1", "t2", "t3"] }],
    leftover: [],
  });
  assert.deepEqual(rules.splitTargets(ids(2), users(0, 0, 0, 0), 0), {
    chunks: [
      { userId: 1, targetIds: ["t1"] },
      { userId: 2, targetIds: ["t2"] },
    ],
    leftover: [],
  });
  assert.deepEqual(rules.splitTargets([], users(0, 0), 3), { chunks: [], leftover: [] });
});

test("split: max 0 means no limit, even when targets are already held", () => {
  assert.deepEqual(rules.splitTargets(ids(5), users(100), 0).chunks, [{ userId: 1, targetIds: ids(5) }]);
  assert.deepEqual(rules.splitTargets(ids(5), users(100), null).leftover, []);
});

test("split: chunks plus leftover keep every target once, in order", () => {
  const all = ids(23);
  for (const [held, max] of [[[0, 0, 0], 0], [[1, 4, 0, 2], 5], [[0, 7], 6], [[2, 2, 2], 3]]) {
    const { chunks, leftover } = rules.splitTargets(all, users(...held), max);
    assert.deepEqual([...chunks.flatMap((chunk) => chunk.targetIds), ...leftover], all);
    const sizes = chunks.map((chunk) => chunk.targetIds.length);
    if (max === 0) {
      assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1);
    }
    chunks.forEach((chunk) => {
      const user = held[chunk.userId - 1];
      assert.ok(max === 0 || chunk.targetIds.length + user <= max);
    });
  }
});

test("accuracy % uses matched / counted lines with 2 decimals", () => {
  assert.equal(rules.accuracyPercent(943, 1000), 94.3);
  assert.equal(rules.accuracyPercent(2, 3), 66.67);
  assert.equal(rules.accuracyPercent(5, 5), 100);
  assert.equal(rules.accuracyPercent(0, 4), 0);
  assert.equal(rules.accuracyPercent(0, 0), null);
});

test("assign status: no open task, work left (lines or targets incl. empty bins), or nothing left", () => {
  assert.equal(rules.assignStatusFor({ unassignedLines: 0, unassignedTargets: 0, hasTask: true }), "Fully Assigned");
  assert.equal(rules.assignStatusFor({ unassignedLines: 4, unassignedTargets: 2, hasTask: true }), "Partially Assigned");
  assert.equal(rules.assignStatusFor({ unassignedLines: 0, unassignedTargets: 3, hasTask: true }), "Partially Assigned");
  assert.equal(rules.assignStatusFor({ unassignedLines: 10, unassignedTargets: 5, hasTask: false }), "Not Assigned");
  assert.equal(rules.assignStatusFor({ unassignedLines: 0, unassignedTargets: 0, hasTask: false }), "Not Assigned");
});

test("B1: empty bins are assignable for Physical and for Cycle plans with a BIN scope", () => {
  assert.equal(rules.includeEmptyBinsDefault({ countType: "Physical", scopeTypes: ["WAREHOUSE"] }), true);
  assert.equal(rules.includeEmptyBinsDefault({ countType: "Cycle", scopeTypes: ["BIN"] }), true);
  assert.equal(rules.includeEmptyBinsDefault({ countType: "Cycle", scopeTypes: ["BIN", "ITEM"] }), true);
  assert.equal(rules.includeEmptyBinsDefault({ countType: "Cycle", scopeTypes: ["ITEM", "CATEGORY"] }), false);
  assert.equal(rules.includeEmptyBinsDefault({ countType: "Cycle", scopeTypes: [] }), false);
  assert.equal(rules.includeEmptyBinsDefault({ countType: "Cycle", scopeTypes: undefined }), false);
});

test("B1: a Cycle item / category plan with 0 lines cannot be released; bin scope and Physical can", () => {
  assert.equal(rules.isReleaseWithoutStockRefused({ countType: "Cycle", scopeTypes: ["ITEM"], lines: 0 }), true);
  assert.equal(rules.isReleaseWithoutStockRefused({ countType: "Cycle", scopeTypes: ["CATEGORY", "ITEM"], lines: 0 }), true);
  assert.equal(rules.isReleaseWithoutStockRefused({ countType: "Cycle", scopeTypes: ["ITEM"], lines: 3 }), false);
  assert.equal(rules.isReleaseWithoutStockRefused({ countType: "Cycle", scopeTypes: ["BIN"], lines: 0 }), false);
  assert.equal(rules.isReleaseWithoutStockRefused({ countType: "Cycle", scopeTypes: ["BIN", "ITEM"], lines: 0 }), false);
  assert.equal(rules.isReleaseWithoutStockRefused({ countType: "Physical", scopeTypes: ["WAREHOUSE"], lines: 0 }), false);
});

test("due date: not in the past and not before the plan date", () => {
  const dates = { today: "2026-12-10", planDate: "2026-12-20" };
  assert.doesNotThrow(() => rules.assertDueDate(null, dates));
  assert.doesNotThrow(() => rules.assertDueDate("2026-12-20", dates));
  assert.doesNotThrow(() => rules.assertDueDate("2027-01-05", dates));
  assert.throws(
    () => rules.assertDueDate("2026-12-15", dates),
    (error) => error.status === 400 && error.message === "Due date can't be before the plan date (2026-12-20)."
  );
  assert.throws(
    () => rules.assertDueDate("2026-12-09", dates),
    (error) => error.status === 400 && error.message === "Due date cannot be in the past."
  );
  assert.doesNotThrow(() => rules.assertDueDate("2026-12-10", { today: "2026-12-10", planDate: "2026-12-08" }));
});

test("search matches the plan type labels", () => {
  assert.deepEqual(rules.countTypesMatching("physical audit"), ["Physical"]);
  assert.deepEqual(rules.countTypesMatching(" Audit "), ["Physical"]);
  assert.deepEqual(rules.countTypesMatching("cycle"), ["Cycle"]);
  assert.deepEqual(rules.countTypesMatching("count"), ["Cycle"]);
  assert.deepEqual(rules.countTypesMatching("WH-HYD"), []);
  assert.deepEqual(rules.countTypesMatching(""), []);
});

test("split assignment type: existing targets, then ITEM / CATEGORY scope, else BIN", () => {
  assert.equal(rules.defaultAssignmentType({ existingType: "ITEM", scopeTypes: ["BIN"] }), "ITEM");
  assert.equal(rules.defaultAssignmentType({ existingType: "BIN", scopeTypes: ["ITEM"] }), "BIN");
  assert.equal(rules.defaultAssignmentType({ existingType: null, scopeTypes: ["ITEM", "CATEGORY"] }), "ITEM");
  assert.equal(rules.defaultAssignmentType({ existingType: null, scopeTypes: ["CATEGORY"] }), "ITEM");
  assert.equal(rules.defaultAssignmentType({ existingType: null, scopeTypes: ["BIN", "ITEM"] }), "BIN");
  assert.equal(rules.defaultAssignmentType({ existingType: null, scopeTypes: ["WAREHOUSE"] }), "BIN");
  assert.equal(rules.defaultAssignmentType({ existingType: null, scopeTypes: [] }), "BIN");
});
