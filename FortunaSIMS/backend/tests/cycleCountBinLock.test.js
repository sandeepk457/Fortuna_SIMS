const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const { BIN_LOCK_STATUSES } = require("../utils/cycleCountRules");
const lock = require("../utils/cycleCountBinLock");

const BIN_A = "0b7c6f8e-1d2a-4c3b-9e8f-7a6b5c4d3e2f";
const BIN_B = "1b7c6f8e-1d2a-4c3b-9e8f-7a6b5c4d3e2f";
const WAREHOUSE = "2b7c6f8e-1d2a-4c3b-9e8f-7a6b5c4d3e2f";

const fakeDb = (rows = []) => {
  const calls = [];
  return {
    calls,
    query: async (sql, values) => {
      calls.push({ sql, values });
      return { rows };
    },
  };
};

test("bin lock: active only with freeze on and a status from Released to Approved", () => {
  for (const status of ["Released", "In Progress", "Reconciled", "Pending Approval", "Approved"]) {
    assert.equal(lock.isBinLockActive({ freeze_movements: true, count_status: status }), true);
  }
  for (const status of ["Draft", "Posted", "Closed"]) {
    assert.equal(lock.isBinLockActive({ freeze_movements: true, count_status: status }), false);
  }
  assert.equal(lock.isBinLockActive({ freeze_movements: false, count_status: "In Progress" }), false);
  assert.equal(lock.isBinLockActive(null), false);
});

test("bin lock: the view uses the same statuses as BIN_LOCK_STATUSES", () => {
  const file = fs.readFileSync(path.join(__dirname, "..", "..", "database", "fortuna_sims_db_changes.sql"), "utf8");
  const sql = file.slice(file.lastIndexOf("CREATE OR REPLACE VIEW v_cycle_count_locked_bins"));
  const list = sql.match(/count_status IN \(([^)]*)\)/)[1];
  assert.deepEqual(list.split(",").map((value) => value.trim().replace(/^'|'$/g, "")), BIN_LOCK_STATUSES);
});

test("bin lock: bin ids from a comma list or an array, de-duplicated and checked", () => {
  assert.deepEqual(lock.parseBinIds(` ${BIN_A}, ${BIN_B.toUpperCase()},${BIN_A} `), [BIN_A, BIN_B]);
  assert.deepEqual(lock.parseBinIds([BIN_A, BIN_B]), [BIN_A, BIN_B]);
  assert.deepEqual(lock.parseBinIds(""), []);
  assert.deepEqual(lock.parseBinIds(undefined), []);
  assert.throws(() => lock.parseBinIds(`${BIN_A},abc`), (error) => error.status === 400 && error.message === "Invalid bin id.");
  assert.throws(() => lock.parseBinIds([BIN_A, BIN_B], 1), (error) => error.status === 400);
  assert.deepEqual(lock.parseBinIds([BIN_A, BIN_B], Infinity), [BIN_A, BIN_B]);
});

test("bin lock: warehouse filter is optional but must be a valid id", () => {
  assert.deepEqual(lock.parseLockFilter({}), { warehouseId: null, binIds: [] });
  assert.deepEqual(lock.parseLockFilter({ warehouseId: WAREHOUSE, binIds: BIN_A }), { warehouseId: WAREHOUSE, binIds: [BIN_A] });
  assert.throws(() => lock.parseLockFilter({ warehouseId: "1; DROP TABLE items" }), (error) => error.status === 400);
});

test("bin lock: message names the bins and the plans", () => {
  assert.equal(
    lock.lockedBinsMessage([{ bin_code: "A-01", count_number: "CC-2026-0001" }]),
    "Bin A-01 is locked by cycle count CC-2026-0001 until it is posted or closed."
  );
  assert.equal(
    lock.lockedBinsMessage([
      { bin_code: "A-01", count_number: "CC-2026-0001" },
      { bin_code: "A-01", count_number: "PA-2026-0002" },
    ]),
    "Bin A-01 is locked by cycle count CC-2026-0001, PA-2026-0002 until they are posted or closed."
  );
  const rows = ["A-01", "A-02", "A-03", "A-04", "A-05", "A-06", "A-07"].map((code) => ({
    bin_code: code,
    count_number: "CC-2026-0001",
  }));
  assert.equal(
    lock.lockedBinsMessage(rows),
    "Bins A-01, A-02, A-03, A-04, A-05 and 2 more are locked by cycle count CC-2026-0001 until it is posted or closed."
  );
});

test("bin lock: query filters by warehouse and bins with parameters only", async () => {
  const db = fakeDb();
  await lock.getLockedBins(db, { warehouseId: WAREHOUSE, binIds: `${BIN_A},${BIN_B}` });
  assert.match(db.calls[0].sql, /FROM v_cycle_count_locked_bins\s+WHERE warehouse_id = \$1 AND bin_id = ANY\(\$2::uuid\[\]\)/);
  assert.deepEqual(db.calls[0].values, [WAREHOUSE, [BIN_A, BIN_B]]);

  const all = fakeDb();
  await lock.getLockedBins(all, {});
  assert.doesNotMatch(all.calls[0].sql, /WHERE/);
  assert.deepEqual(all.calls[0].values, []);
});

test("bin lock: assertBinsUnlocked passes free bins and stops locked ones with 409", async () => {
  const none = fakeDb();
  await lock.assertBinsUnlocked(none, []);
  assert.equal(none.calls.length, 0);

  await lock.assertBinsUnlocked(fakeDb([]), [BIN_A]);

  await assert.rejects(
    lock.assertBinsUnlocked(fakeDb([{ bin_id: BIN_A, bin_code: "A-01", count_number: "CC-2026-0001" }]), [BIN_A]),
    (error) =>
      error.status === 409 &&
      error.message === "Bin A-01 is locked by cycle count CC-2026-0001 until it is posted or closed."
  );
});
