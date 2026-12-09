const express = require("express");
const router = express.Router();

const { requireAuth, requireRole } = require("../middleware/auth");
const { PERMISSIONS } = require("../utils/cycleCountRules");
const plans = require("../controllers/cycleCountPlanController");
const tasks = require("../controllers/cycleCountTaskController");
const approvals = require("../controllers/cycleCountApprovalController");

const manage = requireRole(...PERMISSIONS.manage);
const count = requireRole(...PERMISSIONS.count);
const reconcile = requireRole(...PERMISSIONS.reconcile);
const approve = requireRole(...PERMISSIONS.approve);
const post = requireRole(...PERMISSIONS.post);
const settings = requireRole(...PERMISSIONS.settings);

router.use(requireAuth);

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
router.get("/settings", plans.getSettings);
router.put("/settings", settings, plans.updateSettings);

// Reports + queues
router.get("/reports/audit", plans.getAuditReport);
router.get("/recount-queue", manage, tasks.getRecountQueue);

// Counter tasks
router.get("/my-tasks", tasks.getMyTasks);
router.get("/my-tasks/:assignmentId", tasks.getMyTask);
router.get("/my-tasks/:assignmentId/lines", tasks.getMyTaskLines);
router.put("/my-tasks/:assignmentId/counts", count, tasks.saveCounts);
router.post("/my-tasks/:assignmentId/found-items", count, tasks.addFoundItem);
router.post("/my-tasks/:assignmentId/submit", count, tasks.submitTask);
router.delete("/assignments/:assignmentId", manage, tasks.cancelAssignment);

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
router.post("/plans/:id/recounts", manage, tasks.createRecount);

// Reconciliation, approval, posting
router.put("/plans/:id/reconciliation", reconcile, approvals.saveReconciliation);
router.post("/plans/:id/reconcile", reconcile, approvals.reconcilePlan);
router.post("/plans/:id/reopen", reconcile, approvals.reopenPlan);
router.post("/plans/:id/submit-approval", reconcile, approvals.submitForApproval);
router.post("/plans/:id/approval", approve, approvals.decideApproval);
router.get("/plans/:id/adjustments", approvals.getAdjustments);
router.post("/plans/:id/post", post, approvals.postAdjustments);

module.exports = router;
