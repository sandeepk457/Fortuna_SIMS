const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const rules = require("../utils/cycleCountRules");
const guard = require("../utils/cycleCountPermissions");

const releaseSql = fs.readFileSync(
  path.join(__dirname, "../../database/releases/2026-12-10_cycle-count-execution/001_count_execution.sql"),
  "utf8"
);

const fakeRes = () => ({
  statusCode: 200,
  body: null,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(payload) {
    this.body = payload;
    return this;
  },
});

const task = (overrides = {}) => ({
  isOwner: true,
  assignmentStatus: "In Progress",
  planStatus: "In Progress",
  recountRound: 0,
  linesTotal: 4,
  linesCounted: 4,
  ...overrides,
});

test("execution: Paused is an open task status and is allowed by the release check constraint", () => {
  assert.deepEqual(rules.OPEN_TASK_STATUSES, ["Assigned", "In Progress", "Paused"]);
  const check = releaseSql.slice(releaseSql.indexOf("assignment_status IN ("), releaseSql.indexOf("));", releaseSql.indexOf("assignment_status IN (")));
  Object.values(rules.ASSIGNMENT_STATUS).forEach((status) => assert.ok(check.includes(`'${status}'`), status));
  assert.ok(releaseSql.includes(`'${rules.TASK_NUMBER_PREFIX}'`));
});

test("execution: display status shows Closed once the plan is Posted or Closed", () => {
  assert.deepEqual(rules.TASK_DISPLAY_STATUSES, ["Assigned", "In Progress", "Paused", "Submitted", "Closed"]);
  assert.equal(rules.taskDisplayStatus("Submitted", "Posted"), "Closed");
  assert.equal(rules.taskDisplayStatus("Submitted", "Closed"), "Closed");
  assert.equal(rules.taskDisplayStatus("Submitted", "Reconciled"), "Submitted");
  assert.equal(rules.taskDisplayStatus("Paused", "In Progress"), "Paused");
});

test("execution: task numbers are CCT-YYYY-####", () => {
  assert.equal(rules.formatPlanNumber(rules.TASK_NUMBER_PREFIX, 2026, 1), "CCT-2026-0001");
  assert.equal(rules.formatPlanNumber(rules.TASK_NUMBER_PREFIX, 2026, 10001), "CCT-2026-10001");
});

test("execution: progress % rounds counted / total; with no lines 100 once Submitted / Closed, else 0", () => {
  assert.equal(rules.taskProgress(1, 3), 33);
  assert.equal(rules.taskProgress(2, 3), 67);
  assert.equal(rules.taskProgress(3, 3), 100);
  assert.equal(rules.taskProgress(0, 0), 0);
  assert.equal(rules.taskProgress(0, 0, "In Progress"), 0);
  assert.equal(rules.taskProgress(0, 0, "Submitted"), 100);
  assert.equal(rules.taskProgress(0, 0, "Closed"), 100);
  assert.equal(rules.taskProgress(1, 4, "Submitted"), 25);
});

test("execution: task actions for the owner while counting", () => {
  assert.deepEqual(rules.taskActions(task()), {
    pending: 0, can_edit: true, can_pause: true, can_submit: true, can_add_found: true,
  });
  assert.deepEqual(rules.taskActions(task({ linesCounted: 1 })), {
    pending: 3, can_edit: true, can_pause: true, can_submit: false, can_add_found: true,
  });
  const paused = rules.taskActions(task({ assignmentStatus: "Paused" }));
  assert.equal(paused.can_pause, false);
  assert.equal(rules.taskActions(task({ assignmentStatus: "Assigned" })).can_pause, false);
  assert.equal(paused.can_submit, true);
  assert.equal(paused.can_edit, true);
  assert.equal(rules.taskActions(task({ recountRound: 1 })).can_add_found, false);
});

test("execution: no actions for others, submitted tasks or plans that are no longer counting", () => {
  const none = { can_edit: false, can_pause: false, can_submit: false, can_add_found: false };
  [
    task({ isOwner: false }),
    task({ assignmentStatus: "Submitted" }),
    task({ assignmentStatus: "Cancelled" }),
    task({ planStatus: "Reconciled" }),
    task({ planStatus: "Closed" }),
  ].forEach((input) => {
    const { pending, ...actions } = rules.taskActions(input);
    assert.deepEqual(actions, none);
  });
  assert.equal(rules.taskActions(task({ linesTotal: null, linesCounted: null })).pending, 0);
});

test("execution: scope summary shows first and last label", () => {
  assert.equal(rules.scopeSummary("Z-A-01-01", "Z-A-01-10"), "Z-A-01-01 → Z-A-01-10");
  assert.equal(rules.scopeSummary("Z-A-01-01", "Z-A-01-01"), "Z-A-01-01");
  assert.equal(rules.scopeSummary(null, null), null);
});

test("execution: summary counts every display status and averages progress", () => {
  assert.deepEqual(rules.summarizeTasks([
    { display_status: "Assigned", tasks: 2, progress_sum: 0 },
    { display_status: "In Progress", tasks: 1, progress_sum: 50 },
    { display_status: "Closed", tasks: 1, progress_sum: 100 },
  ]), {
    total: 4,
    byStatus: { Assigned: 2, "In Progress": 1, Paused: 0, Submitted: 0, Closed: 1 },
    avgProgress: 37.5,
  });
  assert.deepEqual(rules.summarizeTasks([
    { display_status: "Submitted", tasks: 2, progress_sum: 50, empty_tasks: 1 },
    { display_status: "Assigned", tasks: 2, progress_sum: 0, empty_tasks: 2 },
  ]).avgProgress, 37.5);
  assert.deepEqual(rules.summarizeTasks([]), {
    total: 0,
    byStatus: { Assigned: 0, "In Progress": 0, Paused: 0, Submitted: 0, Closed: 0 },
    avgProgress: 0,
  });
});

test("execution: list filters are validated", () => {
  assert.deepEqual(rules.parseTaskFilters({}), { search: null, warehouseId: null, status: null, assignedUserId: null });
  assert.deepEqual(
    rules.parseTaskFilters({
      search: "  CCT-2026  ",
      warehouse_id: "0b6f2c1e-1111-4a2b-9c3d-123456789abc",
      status: "Paused",
      assigned_user_id: "7",
    }),
    { search: "CCT-2026", warehouseId: "0b6f2c1e-1111-4a2b-9c3d-123456789abc", status: "Paused", assignedUserId: 7 }
  );
  assert.equal(rules.parseTaskFilters({ status: "All" }).status, null);
  assert.throws(() => rules.parseTaskFilters({ status: "Cancelled" }), { status: 400 });
  assert.throws(() => rules.parseTaskFilters({ warehouse_id: "WH-001" }), { status: 400 });
  assert.throws(() => rules.parseTaskFilters({ assigned_user_id: "abc" }), { status: 400 });
  assert.throws(() => rules.parseTaskFilters({ assigned_user_id: "-1" }), { status: 400 });
});

test("execution: counter remarks are optional, trimmed and capped", () => {
  assert.equal(rules.parseOptionalText(undefined, 500), undefined);
  assert.equal(rules.parseOptionalText("", 500), null);
  assert.equal(rules.parseOptionalText(null, 500), null);
  assert.equal(rules.parseOptionalText("  bin label torn  ", 500), "bin label torn");
  assert.equal(rules.parseOptionalText("x".repeat(600), 500).length, 500);
});

test("execution: count method must be Manual, Barcode or RFID", () => {
  assert.deepEqual(rules.COUNT_METHODS, ["Manual", "Barcode", "RFID"]);
});

test("execution: blind count hides system qty (and so variance) from the counter while counting", () => {
  const blind = { count_mode: "Blind", count_status: "In Progress" };
  assert.equal(rules.canSeeSystemQty(blind, { permissions: { count: true }, isCounter: true }), false);
  assert.equal(rules.canSeeSystemQty(blind, { permissions: { manage: true, count: true }, isCounter: true }), false);
  assert.equal(rules.canSeeSystemQty(blind, { permissions: { manage: true }, isCounter: false }), true);
  assert.equal(rules.canSeeSystemQty(blind, { permissions: { reconcile: true }, isCounter: false }), true);
  assert.equal(rules.canSeeSystemQty(blind, { permissions: { approve: true }, isCounter: true }), false);
  assert.equal(rules.canSeeSystemQty({ ...blind, count_mode: "Non-blind" }, { permissions: {}, isCounter: true }), true);
});

test("execution: permission guard passes when any of the listed permissions is granted", async () => {
  const run = async (permissions) => {
    const res = fakeRes();
    let passed = false;
    await guard.requirePermission("count", "manage")({ user: { role: "X" }, permissions }, res, () => {
      passed = true;
    });
    return { passed, status: res.statusCode };
  };
  assert.deepEqual(await run({ count: true }), { passed: true, status: 200 });
  assert.deepEqual(await run({ manage: true }), { passed: true, status: 200 });
  assert.deepEqual(await run({ reconcile: true }), { passed: false, status: 403 });
});
