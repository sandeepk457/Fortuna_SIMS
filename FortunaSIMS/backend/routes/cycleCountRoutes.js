const express = require("express");
const router = express.Router();

const { requireAuth } = require("../middleware/auth");
const { attachPermissions, requirePermission } = require("../utils/cycleCountPermissions");
const plans = require("../controllers/cycleCountPlanController");
const tasks = require("../controllers/cycleCountTaskController");
const approvals = require("../controllers/cycleCountApprovalController");
const configuration = require("../controllers/cycleCountSettingsController");
const reconciliation = require("../controllers/cycleCountReconciliationController");
const posting = require("../controllers/cycleCountPostingController");

const manage = requirePermission("manage");
const count = requirePermission("count");
const reconcile = requirePermission("reconcile");
const approve = requirePermission("approve");
const post = requirePermission("post");
const settings = requirePermission("settings");
const countOrManage = requirePermission("count", "manage");
const reviewVariance = requirePermission("manage", "reconcile", "approve");
const viewPosting = requirePermission("manage", "reconcile", "approve", "post");

router.use(requireAuth, attachPermissions);

// Session + lookups
router.get("/me", plans.getMe);
router.get("/options", plans.getOptions);
router.get("/lookups/warehouses", plans.getWarehouses);
router.get("/lookups/zones", plans.getZones);
router.get("/lookups/racks", plans.getRacks);
router.get("/lookups/bins", plans.getBins);
router.get("/lookups/items", plans.getItems);
router.get("/lookups/categories", plans.getCategories);
router.get("/lookups/counters", manage, plans.getCounters);
router.get("/locked-bins", plans.getLockedBins);
router.get("/settings", configuration.getSettings);
router.put("/settings", settings, configuration.updateSettings);
router.get("/settings/effective", configuration.getResolvedSettings);
router.get("/settings/warehouses", settings, configuration.getWarehouseSettings);
router.put("/settings/warehouses/:warehouseId", settings, configuration.saveWarehouseSettings);
router.delete("/settings/warehouses/:warehouseId", settings, configuration.deleteWarehouseSettings);
router.get("/settings/history", settings, configuration.getSettingsHistory);
router.get("/permissions", settings, configuration.getPermissions);
router.put("/permissions", settings, configuration.updatePermissions);
router.get("/reason-codes", configuration.getReasonCodes);
router.post("/reason-codes", settings, configuration.createReasonCode);
router.put("/reason-codes/:code", settings, configuration.updateReasonCode);

// Reports + queues
router.get("/reports/audit", plans.getAuditReport);
router.get("/recount-queue", manage, tasks.getRecountQueue);
router.get("/recount-queue/options", manage, tasks.getRecountQueueOptions);
router.get("/recount-queue/plans/:id", manage, tasks.getRecountPlan);
router.get("/recount-queue/tasks/:assignmentId", manage, tasks.getRecountTask);
router.get("/reconciliation/lines", reviewVariance, reconciliation.getVarianceLines);
router.get("/reconciliation/options", reviewVariance, reconciliation.getVarianceOptions);
router.get("/reconciliation/plans", reviewVariance, reconciliation.getReconciliationPlans);
router.get("/reconciliation/plans/:id", reviewVariance, reconciliation.getReconciliationPlan);
router.get("/approvals", reviewVariance, approvals.getApprovalPlans);
router.get("/approvals/options", reviewVariance, approvals.getApprovalOptions);
router.get("/approvals/plans/:id", reviewVariance, approvals.getApprovalPlan);
router.get("/posting/lines", viewPosting, posting.getPostingLines);
router.get("/posting/options", viewPosting, posting.getPostingOptions);
router.get("/posting/batches", viewPosting, posting.getBatches);
router.get("/posting/batches/:id", viewPosting, posting.getBatch);
router.post("/posting/batches/:id/reverse", post, posting.reverseBatch);

// Counter tasks
router.get("/tasks", countOrManage, tasks.getTasks);
router.get("/tasks/options", countOrManage, tasks.getTaskOptions);
router.get("/my-tasks", tasks.getMyTasks);
router.get("/my-tasks/:assignmentId", tasks.getMyTask);
router.get("/my-tasks/:assignmentId/lines", tasks.getMyTaskLines);
router.put("/my-tasks/:assignmentId/counts", count, tasks.saveCounts);
router.post("/my-tasks/:assignmentId/found-items", count, tasks.addFoundItem);
router.post("/my-tasks/:assignmentId/pause", count, tasks.pauseTask);
router.post("/my-tasks/:assignmentId/submit", count, tasks.submitTask);
router.delete("/assignments/:assignmentId", manage, tasks.cancelAssignment);
router.post("/assignments/:assignmentId/reassign", manage, tasks.reassignAssignment);

// Plans
router.get("/plans", plans.getPlans);
router.post("/plans", manage, plans.createPlan);
router.get("/plans/:id", plans.getPlanById);
router.put("/plans/:id", manage, plans.updatePlan);
router.delete("/plans/:id", manage, plans.deletePlan);
router.get("/plans/:id/lines", plans.getPlanLines);
router.get("/plans/:id/history", plans.getPlanHistory);
router.post("/plans/:id/release", manage, plans.releasePlan);
router.post("/plans/:id/close", manage, plans.closePlan);

// Assignment + recount
router.get("/plans/:id/assignments", tasks.getAssignments);
router.get("/plans/:id/assignable-bins", manage, tasks.getAssignableBins);
router.get("/plans/:id/assignable-items", manage, tasks.getAssignableItems);
router.post("/plans/:id/assignments", manage, tasks.createAssignment);
router.post("/plans/:id/assignments/split", manage, tasks.splitAssignments);
router.post("/plans/:id/recounts", manage, tasks.createRecount);

// Reconciliation, approval, posting
router.put("/plans/:id/reconciliation", reconcile, approvals.saveReconciliation);
router.post("/plans/:id/reconcile", reconcile, approvals.reconcilePlan);
router.post("/plans/:id/reopen", reconcile, approvals.reopenPlan);
router.post("/plans/:id/submit-approval", reconcile, approvals.submitForApproval);
router.post("/plans/:id/approval", approve, approvals.decideApproval);
router.post("/plans/:id/post", post, posting.postAdjustments);

module.exports = router;
